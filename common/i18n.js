/* 다국어 표시 · 영어
 * - 원문 데이터·저장값·선택값(value)은 한국어 그대로 두고, 화면의 텍스트 노드와 표시용 속성만 번역한다.
 * - 사전(common/i18n-en.js)은 영어를 선택했을 때만 불러온다.
 * - 사전에 없는 문장은 window.nexusI18n.missing()으로 확인할 수 있다.
 */
(function(){
    'use strict';
    var STORAGE_KEY = 'nexusLanguage';
    var DICTIONARY_SRC = './common/i18n-en.js';
    var HANGUL = /[가-힣ㄱ-ㆎ]/;
    var ATTRS = ['aria-label', 'title', 'placeholder', 'alt', 'aria-description', 'aria-roledescription', 'aria-valuetext', 'data-nexus-tooltip', 'data-admin-tooltip', 'label'];
    var LABEL_TAGS = { OPTION:1, OPTGROUP:1, TRACK:1 };
    var SKIP = 'script,style,textarea,noscript,template,[contenteditable=""],[contenteditable="true"],[translate="no"],[data-i18n-skip]';
    var PARTICLES = ['으로', '에서', '에게', '까지', '부터', '이나', '은', '는', '이', '가', '을', '를', '의', '에', '로', '와', '과', '도', '만'];
    // 한국식 큰 수 단위(만·억·조)는 영어 축약 표기로 바꾼다.
    var KOREAN_NUMBER = /(-?\d[\d,]*(?:\.\d+)?)\s?(조|억|만)(?![가-힣])/g;
    var NUMBER_UNITS = { '만': 1e4, '억': 1e8, '조': 1e12 };

    var lang = readLanguage();
    var text = null;          // Map: 원문 → 번역
    var patterns = [];        // [{ re, out, anchor }]
    var words = null;         // Map: 단어 원문 → 번역 (짧은 용어만)
    var maxWordSpan = 1;
    var cache = new Map();
    var misses = new Set();
    var textRecords = new WeakMap();   // Text → { src, out }
    var attrRecords = new WeakMap();   // Element → { name: { src, out } }
    var pinnedOptions = new WeakMap(); // Option → value 속성으로 고정한 한국어 원문
    var observer = null;
    var dictionaryRequest = null;
    var compactFormat = null;

    function readLanguage(){
        try { return localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'ko'; } catch (e) { return 'ko'; }
    }
    function writeLanguage(value){
        try { localStorage.setItem(STORAGE_KEY, value); } catch (e) {}
    }
    function escapeRegExp(value){ return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

    /* 사전 준비 */
    function useDictionary(data){
        if (text || !data) return !!text;
        text = new Map();
        words = new Map();
        Object.keys(data.text || {}).forEach(function(key){
            var value = data.text[key];
            text.set(key, value);
            var span = key.split(' ').length;
            if (span <= 4 && key.length <= 16 && /^[가-힣ㄱ-ㆎ ]+$/.test(key)) {
                words.set(key, value);
                if (span > maxWordSpan) maxWordSpan = span;
            }
        });
        patterns = (data.patterns || []).map(function(pair){
            var order = [];
            var literal = '';
            var anchor = '';
            var parts = pair[0].split(/(\{\d+\})/);
            var source = parts.map(function(part, index){
                var slot = part.match(/^\{(\d+)\}$/);
                if (slot) {
                    order.push(+slot[1]);
                    // 자리 값이 한글 문구에 바로 붙으면(예: "{0}개") 경계 글자는 한글이 아니어야 한다.
                    // "개인전"처럼 한 단어 중간에서 잘리는 오인식을 막는다.
                    var before = /[가-힣]$/.test(parts[index - 1] || '');
                    var after = /^[가-힣]/.test(parts[index + 1] || '');
                    if (before && after) return '([^\\uAC00-\\uD7A3](?:.*?[^\\uAC00-\\uD7A3])?)';
                    if (after) return '(.*?[^\\uAC00-\\uD7A3])';
                    if (before) return '([^\\uAC00-\\uD7A3].*?)';
                    return '(.+?)';
                }
                literal += part;
                part.split(/[^가-힣ㄱ-ㆎ]+/).forEach(function(piece){ if (piece.length > anchor.length) anchor = piece; });
                return escapeRegExp(part);
            }).join('');
            return { re: new RegExp('^' + source + '$'), out: pair[1], order: order, anchor: anchor, weight: literal.length, joined: pair[0].indexOf(' · ') !== -1 };
        }).sort(function(a, b){ return b.weight - a.weight; });
        cache.clear();
        return true;
    }

    function loadDictionary(){
        if (text) return Promise.resolve(true);
        if (useDictionary(window.NEXUS_I18N_EN)) return Promise.resolve(true);
        if (!dictionaryRequest) {
            dictionaryRequest = new Promise(function(resolve){
                var script = document.createElement('script');
                script.src = assetUrl(DICTIONARY_SRC);
                script.charset = 'UTF-8';
                script.onload = function(){ resolve(useDictionary(window.NEXUS_I18N_EN)); };
                script.onerror = function(){ dictionaryRequest = null; resolve(false); };
                document.head.appendChild(script);
            });
        }
        return dictionaryRequest;
    }
    function assetUrl(src){ return window.nexusAssetUrl ? window.nexusAssetUrl(src) : src; }

    /* 문자열 번역 */
    function formatKoreanNumbers(value){
        return value.replace(KOREAN_NUMBER, function(match, number, unit){
            var amount = parseFloat(number.replace(/,/g, '')) * NUMBER_UNITS[unit];
            if (!isFinite(amount)) return match;
            compactFormat = compactFormat || new Intl.NumberFormat('en-US', { notation:'compact', maximumFractionDigits:2 });
            return compactFormat.format(amount);
        });
    }

    function matchPattern(value, depth){
        var joined = value.indexOf(' · ') !== -1;
        for (var i = 0; i < patterns.length; i++) {
            var pattern = patterns[i];
            // " · "로 이어진 문장은 같은 구분자를 가진 문구만 통째로 맞추고, 나머지는 나눠서 번역한다.
            if (joined && !pattern.joined) continue;
            if (pattern.anchor && value.indexOf(pattern.anchor) === -1) continue;
            var match = pattern.re.exec(value);
            if (!match) continue;
            return pattern.out.replace(/\{(\d+)\}/g, function(token, index){
                var position = pattern.order.indexOf(+index);
                return position === -1 ? token : translateCore(match[position + 1], depth + 1);
            });
        }
        return null;
    }

    // 사전에 없는 문장: 큰 구분자부터 차례로 나눠 각 조각을 다시 번역하고,
    // 더 나눌 수 없으면 알려진 용어만 단어 단위로 바꾼다.
    // 문장 경계: 마침표는 앞 문장에 남겨야 사전의 "…합니다." 문구와 맞는다.
    function splitSentences(value){
        var parts = [], boundary = /[.!?](\s+)/g, last = 0, match;
        while ((match = boundary.exec(value))) {
            var end = match.index + 1;
            parts.push(value.slice(last, end), match[1]);
            last = end + match[1].length;
        }
        if (!parts.length) return [value];
        parts.push(value.slice(last));
        return parts;
    }
    var SPLITTERS = [
        /( · |\n)/,
        splitSentences,
        /( \| | \/ | → | ⇄ | - )/,
        /(,\s*|:\s+)/,
        /(\s*[·|/→⇄~:()\[\]<>{}「」『』"“”'‘’]+\s*)/
    ];
    var EDGE_NUMBER = /^(.*\S)(\s+[\d.,%×+\-]+)$|^([\d.,%×+\-]+\s+)(\S.*)$/;
    function translatePieces(value, depth){
        for (var level = 0; level < SPLITTERS.length; level++) {
            var splitter = SPLITTERS[level];
            var parts = typeof splitter === 'function' ? splitter(value) : value.split(splitter);
            if (parts.length < 2) continue;
            return parts.map(function(part, index){
                if (index % 2 === 1 || !HANGUL.test(part)) return part;
                return translateCore(part, depth + 1);
            }).join('');
        }
        // 앞뒤에 붙은 수치("공격력 증가3 10")는 떼고 문구만 번역한다.
        var edge = EDGE_NUMBER.exec(value);
        if (edge) return edge[1] !== undefined
            ? translateCore(edge[1], depth + 1) + edge[2]
            : edge[3] + translateCore(edge[4], depth + 1);
        return translateWords(value);
    }

    function lookupWord(word){
        var hit = words.get(word);
        if (hit !== undefined) return hit;
        for (var i = 0; i < PARTICLES.length; i++) {
            var particle = PARTICLES[i];
            if (word.length > particle.length + 1 && word.slice(-particle.length) === particle) {
                hit = words.get(word.slice(0, -particle.length));
                if (hit !== undefined) return hit;
            }
        }
        return undefined;
    }

    function translateWords(value){
        var tokens = value.split(/([가-힣ㄱ-ㆎ]+)/);
        var out = '';
        for (var i = 0; i < tokens.length; i++) {
            var token = tokens[i];
            if (i % 2 === 0) { out += token; continue; }
            var replaced = false;
            // 공백으로 이어진 여러 단어를 가장 긴 것부터 맞춘다.
            for (var span = maxWordSpan; span >= 1 && !replaced; span--) {
                var end = i + (span - 1) * 2;
                if (end >= tokens.length) continue;
                var ok = true;
                for (var k = i + 1; k < end; k += 2) if (tokens[k] !== ' ') { ok = false; break; }
                if (!ok) continue;
                var phrase = tokens.slice(i, end + 1).join('');
                var hit = span === 1 ? lookupWord(phrase) : words.get(phrase);
                if (hit === undefined) continue;
                var before = out.slice(-1);
                var after = (tokens[end + 1] || '').charAt(0);
                if (hit && /[A-Za-z0-9%)]/.test(before) && /^[A-Za-z]/.test(hit)) hit = ' ' + hit;
                if (hit && /[A-Za-z0-9(]/.test(after) && /[A-Za-z]$/.test(hit)) hit += ' ';
                out += hit;
                i = end;
                replaced = true;
            }
            if (!replaced) out += token;
        }
        return out;
    }

    function translateCore(value, depth){
        if (!HANGUL.test(value)) return value;
        var hit = text.get(value);
        if (hit !== undefined) return hit;
        if (depth > 8) return translateWords(value);
        var numeric = formatKoreanNumbers(value);
        if (numeric !== value) return translateCore(numeric, depth + 1);
        hit = matchPattern(value, depth);
        if (hit !== null) return hit;
        return translatePieces(value, depth);
    }

    function translate(value){
        if (!text || typeof value !== 'string' || !HANGUL.test(value)) return value;
        var edges = /^(\s*)([\s\S]*?)(\s*)$/.exec(value);
        var core = edges[2].replace(/\s+/g, ' ');
        var out = cache.get(core);
        if (out === undefined) {
            out = translateCore(core, 0);
            if (cache.size > 20000) cache.clear();
            cache.set(core, out);
            if (out === core || HANGUL.test(out)) misses.add(core);
        }
        return edges[1] + out + edges[3];
    }

    /* 화면 반영 */
    function skipped(element){ return !element || !!element.closest(SKIP); }

    // value 속성이 없는 <option>은 글자가 곧 값이다. 글자를 번역하기 전에 한국어 원문을 value로
    // 고정해 select.value(계산·저장에 쓰는 값)가 영어 표시 중에도 한국어로 남게 한다.
    function pinOptionValue(option){
        var current = option.getAttribute('value');
        if (current !== null && pinnedOptions.get(option) !== current) return;   // 원래 있던 value
        var source = sourceText(option).replace(/[\t\n\f\r ]+/g, ' ').trim();
        if (current !== source) option.setAttribute('value', source);
        pinnedOptions.set(option, source);
    }
    function unpinOptionValue(option){
        if (pinnedOptions.get(option) === option.getAttribute('value')) option.removeAttribute('value');
    }

    function applyText(node){
        var data = node.data;
        if (!HANGUL.test(data)) return;
        var record = textRecords.get(node);
        if (record && record.out === data) return;
        var out = translate(data);
        if (out === data) return;
        var option = node.parentElement && node.parentElement.closest('option');
        if (option) pinOptionValue(option);
        textRecords.set(node, { src:data, out:out });
        node.data = out;
    }

    function applyAttribute(element, name){
        if (name === 'label' && !LABEL_TAGS[element.tagName]) return;
        var value = element.getAttribute(name);
        if (!value || !HANGUL.test(value)) return;
        var records = attrRecords.get(element);
        if (records && records[name] && records[name].out === value) return;
        var out = translate(value);
        if (out === value) return;
        if (!records) attrRecords.set(element, records = {});
        records[name] = { src:value, out:out };
        element.setAttribute(name, out);
    }

    function applyElement(element){
        for (var i = 0; i < ATTRS.length; i++) if (element.hasAttribute(ATTRS[i])) applyAttribute(element, ATTRS[i]);
    }

    function walk(root, visitText, visitElement){
        if (root.nodeType === 3) { if (!skipped(root.parentElement)) visitText(root); return; }
        if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
        if (root.nodeType === 1) {
            if (skipped(root)) return;
            visitElement(root);
        }
        var walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
            acceptNode: function(node){
                if (node.nodeType === 1 && node.matches(SKIP)) return NodeFilter.FILTER_REJECT;
                return NodeFilter.FILTER_ACCEPT;
            }
        });
        var node;
        while ((node = walker.nextNode())) {
            if (node.nodeType === 3) visitText(node);
            else visitElement(node);
        }
    }

    function translateTree(root){ walk(root, applyText, applyElement); }

    function restoreTree(root){
        var walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
        var node = root;
        do {
            if (node.nodeType === 3) {
                var record = textRecords.get(node);
                if (record && node.data === record.out) node.data = record.src;
            } else if (node.nodeType === 1) {
                if (node.tagName === 'OPTION') unpinOptionValue(node);
                var records = attrRecords.get(node);
                if (records) Object.keys(records).forEach(function(name){
                    if (node.getAttribute(name) === records[name].out) node.setAttribute(name, records[name].src);
                });
            }
        } while ((node = walker.nextNode()));
        textRecords = new WeakMap();
        attrRecords = new WeakMap();
        pinnedOptions = new WeakMap();
    }

    function onMutations(records){
        for (var i = 0; i < records.length; i++) {
            var record = records[i];
            if (record.type === 'characterData') {
                if (!skipped(record.target.parentElement)) applyText(record.target);
            } else if (record.type === 'attributes') {
                if (!skipped(record.target)) applyAttribute(record.target, record.attributeName);
            } else {
                for (var j = 0; j < record.addedNodes.length; j++) {
                    var added = record.addedNodes[j];
                    if (added.isConnected) translateTree(added);
                }
            }
        }
    }

    function startObserver(){
        if (observer) return;
        observer = new MutationObserver(onMutations);
        observer.observe(document.documentElement, { subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:ATTRS });
    }
    function stopObserver(){
        if (!observer) return;
        observer.disconnect();
        observer = null;
    }

    /* 언어 전환 */
    function syncDocumentLanguage(){
        document.documentElement.lang = lang;
        document.documentElement.classList.toggle('nexus-lang-en', lang === 'en');
        var button = document.getElementById('btnLanguage');
        if (!button) return;
        var english = lang === 'en';
        var label = english ? '한국어로 보기' : 'View in English';
        button.lang = english ? 'ko' : 'en';
        button.setAttribute('aria-label', label);
        button.setAttribute('data-nexus-tooltip', label);
        var code = button.querySelector('.gh-lang-code');
        if (code) code.textContent = english ? 'KO' : 'EN';
    }

    function notify(){
        window.dispatchEvent(new CustomEvent('nexus-language-change', { detail:{ lang:lang } }));
        // 텍스트 길이가 바뀌므로 크기 측정에 의존하는 배치를 다시 계산한다.
        window.dispatchEvent(new Event('resize'));
    }

    function setLanguage(next, options){
        next = next === 'en' ? 'en' : 'ko';
        options = options || {};
        if (!options.skipStore) writeLanguage(next);
        if (next === 'ko') {
            if (lang === 'ko') return Promise.resolve('ko');
            lang = 'ko';
            stopObserver();
            restoreTree(document.documentElement);
            syncDocumentLanguage();
            notify();
            return Promise.resolve('ko');
        }
        return loadDictionary().then(function(ready){
            // 사전을 받지 못하면 이번 방문만 한국어로 표시한다(저장된 선택은 유지).
            if (!ready) { lang = 'ko'; syncDocumentLanguage(); return lang; }
            if (readLanguage() !== 'en' && !options.skipStore) return lang;
            var changed = lang !== 'en';
            lang = 'en';
            syncDocumentLanguage();
            translateTree(document.documentElement);
            startObserver();
            if (changed) notify();
            return 'en';
        });
    }

    // 외부 렌더 코드가 innerHTML 문자열 비교로 갱신을 건너뛸 때 사용한다.
    // 영어 표시 중에는 DOM이 번역되어 원문 HTML과 항상 달라지므로 마지막 원문 HTML을 기준으로 비교한다.
    function htmlChanged(element, html){
        if (lang !== 'en') return element.innerHTML !== html;
        return element.__nexusI18nSource !== html || element.innerHTML !== element.__nexusI18nOutput;
    }
    function setHtml(element, html){
        element.innerHTML = html;
        if (lang !== 'en' || !text) return;
        translateTree(element);
        element.__nexusI18nSource = html;
        element.__nexusI18nOutput = element.innerHTML;
    }

    // 브라우저 기본 대화상자 문구도 함께 번역한다.
    ['alert', 'confirm', 'prompt'].forEach(function(name){
        var native = window[name];
        if (typeof native !== 'function') return;
        window[name] = function(message){
            var args = Array.prototype.slice.call(arguments);
            if (lang === 'en' && typeof message === 'string') args[0] = translate(message);
            return native.apply(window, args);
        };
    });

    function bindButton(){
        var button = document.getElementById('btnLanguage');
        if (!button || button.__nexusI18nBound) return;
        button.__nexusI18nBound = true;
        button.hidden = false;
        button.addEventListener('click', function(){
            button.disabled = true;
            setLanguage(lang === 'en' ? 'ko' : 'en').then(function(){ button.disabled = false; });
        });
        syncDocumentLanguage();
    }

    // 독립창 등 다른 창에서 언어를 바꾸면 함께 전환한다.
    window.addEventListener('storage', function(event){
        if (event.key === STORAGE_KEY) setLanguage(event.newValue === 'en' ? 'en' : 'ko', { skipStore:true });
    });

    // 요소의 원문(한국어) 텍스트: 번역 전 문구를 기억해 두었다가 다시 쓰는 코드용.
    function sourceText(element){
        if (!element) return '';
        var out = '';
        var walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        var node;
        while ((node = walker.nextNode())) {
            var record = textRecords.get(node);
            out += record && node.data === record.out ? record.src : node.data;
        }
        return out;
    }

    window.nexusI18n = {
        get lang(){ return lang; },
        setLanguage: setLanguage,
        translate: function(value){ return lang === 'en' ? translate(value) : value; },
        sourceText: sourceText,
        htmlChanged: htmlChanged,
        setHtml: setHtml,
        missing: function(){ return Array.from(misses).sort(); }
    };

    /* 시작 */
    if (lang === 'en') {
        document.documentElement.lang = 'en';
        document.documentElement.classList.add('nexus-lang-en');
        if (!useDictionary(window.NEXUS_I18N_EN) && document.readyState === 'loading') {
            // 첫 화면부터 영어로 그리도록 사전을 파싱 단계에서 동기 로드한다.
            document.write('<script src="' + assetUrl(DICTIONARY_SRC) + '" charset="UTF-8"><\/script>');
            document.write('<script>window.nexusI18n.setLanguage("en",{skipStore:true});<\/script>');
        } else {
            setLanguage('en', { skipStore:true });
        }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindButton, { once:true });
    else bindButton();
})();
