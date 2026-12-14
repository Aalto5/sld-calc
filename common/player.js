/* 공통 플레이어 정보 및 핸들 조회 */
(() => {
  'use strict';
  if(window.NexusPlayer)return;
  const API_URL='https://nexus-hall-api.nexus-db.workers.dev/api/hof';
  const OWNER_KEY='nexus.hall.owner.v1', PLAYER_KEY='nexus.hall.player', LOOKUP_KEY='nexus.hall.handle-lookup.v1';
  const HANDLE_PREFIX='3-S2-1-', HANDLE_SUFFIX=/^\d{6,8}$/, OWNER_TOKEN_PATTERN=/^[a-f0-9]{64}$/;
  const TEMP_HANDLE='TEMP',TEMP_PLAYER='임시 사용자';
  let authState=null,authFetchedAt=0,authPending=null,authKey='';
  const restrictions=new Map();
  let ipBlock=null;

  /* API 상태·비상 인증 */
  function authStatus(){return authState;}
  function restrictionFor(profile=playerProfile()){return profile?restrictions.get(profile.handle)||null:null;}
  function restrictionMessage(restriction){if(restriction.endsAt===undefined)return '현재 서비스 이용이 제한되었습니다.';return `제한 사유: ${restriction.reason||'입력 없음'}\n만료: ${restriction.endsAt===null?'영구':new Date(restriction.endsAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})}`;}
  function applyRestriction(handle,restriction){
    const previous=restrictions.get(handle);
    restrictions.set(handle,restriction);
    return previous===undefined||JSON.stringify(previous)!==JSON.stringify(restriction);
  }
  function ipRestriction(){return ipBlock;}
  function applyIpBlock(value){
    const next=value&&typeof value==='object'?value:null;
    if(JSON.stringify(next)===JSON.stringify(ipBlock))return false;
    ipBlock=next;return true;
  }
  function restrictionResponse(data,handle=playerProfile()?.handle){
    if(data?.code==='ip_restricted'&&data.restriction){if(applyIpBlock(data.restriction))notifyProfile();return;}
    if(data?.code!=='upload_restricted'||!data.restriction)return;
    const key=handle===TEMP_HANDLE?handle:data.restriction.handle;
    if(key&&applyRestriction(key,data.restriction))notifyProfile();
  }
  async function refreshAuthStatus(force=false){
    const token=owner(),lookup=token?storedLookup():null,handle=lookup?.handle,key=handle?token+'|'+handle:'';
    if(authPending){await authPending;if(key!==authKey)return refreshAuthStatus(force);return authState;}
    if(!force&&key===authKey&&authFetchedAt&&Date.now()-authFetchedAt<60000)return authState;
    authKey=key;
    const previousRestriction=restrictions.get(handle);
    authPending=(async()=>{
      let next=null,restrictionChanged=false;
      try{
        const response=await fetch(API_URL+'/auth-status',{...(handle?{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({handle,player:lookup.player,checkedAt:lookup.proofCheckedAt,proof:lookup.proof})}:{}),cache:'no-store',signal:AbortSignal.timeout(5000)});
        if(response.ok){const data=await response.json();if(['up','down','unknown'].includes(data.state)&&typeof data.emergency==='boolean'&&Number.isSafeInteger(data.outageSince)&&Number.isSafeInteger(data.checkedAt)){next=data;if(applyIpBlock(data.ipRestriction))restrictionChanged=true;if(handle&&Object.hasOwn(data,'restriction')&&owner()===token&&playerProfile()?.handle===handle&&restrictions.get(handle)===previousRestriction)restrictionChanged=applyRestriction(handle,data.restriction);}}
      }catch{}
      const changed=restrictionChanged||JSON.stringify(authState&&[authState.state,authState.emergency,authState.outageSince,authState.ip])!==JSON.stringify(next&&[next.state,next.emergency,next.outageSince,next.ip])||!!(next?.emergency&&Date.now()-authFetchedAt>=120000);
      authState=next;authFetchedAt=Date.now();if(changed)notifyProfile();return authState;
    })();
    try{return await authPending;}finally{authPending=null;}
  }
  function localProfileUsable(profile=playerProfile()){
    return !!profile&&(profile.handle!==TEMP_HANDLE||!!(authState?.emergency&&Date.now()-authFetchedAt<120000&&profile.checkedAt>=authState.outageSince));
  }
  function profileUsable(profile=playerProfile()){return localProfileUsable(profile)&&restrictions.has(profile.handle)&&!restrictionFor(profile);}
  function validInput(value){const text=value.trim(),suffix=text.replace(/^3-S2-1-/i,'');return authState?.state==='down' ? !!(authState.emergency&&text.length>0&&text.length<=128) : HANDLE_SUFFIX.test(suffix);}

  /* 플레이어 정보·인증 증명 */
  function owner(create=false){
    let token=localStorage.getItem(OWNER_KEY);
    if(!token&&create){token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');localStorage.setItem(OWNER_KEY,token);}
    return OWNER_TOKEN_PATTERN.test(token||'')?token:'';
  }
  function validLookup(data){
    return !!data&&typeof data.handle==='string'&&(data.handle.startsWith(HANDLE_PREFIX)&&HANDLE_SUFFIX.test(data.handle.slice(HANDLE_PREFIX.length))||data.handle===TEMP_HANDLE&&data.player===TEMP_PLAYER)&&
      typeof data.player==='string'&&data.player.length>0&&data.player.length<=40&&data.player.trim()===data.player&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(data.player)&&
      Number.isSafeInteger(data.checkedAt)&&data.checkedAt>0;
  }
  function nicknameHistory(...sources){
    const previous=new Map();
    return sources.flat().filter(entry=>validLookup(entry)&&entry.handle!==TEMP_HANDLE).sort((a,b)=>a.checkedAt-b.checkedAt).filter(entry=>{
      if(previous.get(entry.handle)===entry.player)return false;
      previous.set(entry.handle,entry.player);
      return true;
    }).map(({handle,player,checkedAt})=>({handle,player,checkedAt}));
  }
  function storedLookup(){
    try{
      const data=JSON.parse(localStorage.getItem(LOOKUP_KEY));
      return validLookup(data)?{...data,nicknameHistory:nicknameHistory(Array.isArray(data.nicknameHistory)?data.nicknameHistory:[],data)}:null;
    }catch{return null;}
  }
  async function requestHandleLookup(handle,ownerToken,signal,emergencyCode){
    const timeout=AbortSignal.timeout(9000);
    const token=ownerToken||owner(true);
    if(!token)throw Error('기록 소유권을 확인할 수 없습니다.');
    const res=await fetch(API_URL+'/handle-lookup',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({handle,...(typeof emergencyCode==='string'?{emergencyCode}:{})}),cache:'no-store',signal:signal?AbortSignal.any([signal,timeout]):timeout});
    const data=await res.json().catch(()=>null);
    if(!res.ok||!data){const error=Error(data?.error||'닉네임 조회에 실패했습니다. 다시 시도해 주세요.');error.status=res.status;if(data?.code)error.code=data.code;if(data?.code==='ip_restricted'&&data.restriction&&applyIpBlock(data.restriction))notifyProfile();if(data?.code==='upload_restricted'&&handle===playerProfile()?.handle&&owner()===token)await refreshAuthStatus(true);throw error;}
    if((data.handle!==handle&&!(typeof emergencyCode==='string'&&data.handle===TEMP_HANDLE))||!validLookup(data)||!OWNER_TOKEN_PATTERN.test(data.proof||''))throw Error('핸들 조회 응답이 올바르지 않습니다.');
    applyRestriction(data.handle,null);
    return data;
  }
  function playerProfile(){
    const lookup=owner()?storedLookup():null;
    return lookup?{player:lookup.player,handle:lookup.handle,...(lookup.handle===TEMP_HANDLE?{checkedAt:lookup.checkedAt}: {})}:null;
  }
  async function confirmPlayerHandle(handle,signal){
    const token=owner(true);
    const data=await requestHandleLookup(handle,token,signal);
    signal?.throwIfAborted();
    if(owner()!==token)throw Error('기록 소유권이 변경되었습니다. 다시 조회해 주세요.');
    return storeLookup(data);
  }
  function storeLookup(data){
    const {handle,player,checkedAt}=data;
    const current=storedLookup(),history=current?.nicknameHistory||[];
    const latest=current?.handle===handle?current:history.findLast(entry=>entry.handle===handle);
    if(latest?.player!==player&&latest?.checkedAt>checkedAt){
      const error=Error('이전 조회 결과입니다. 잠시 후 다시 조회해 주세요.');
      error.status=409;
      throw error;
    }
    const observed={handle,player,checkedAt};
    localStorage.setItem(LOOKUP_KEY,JSON.stringify({...observed,checkedAt:Math.max(checkedAt,latest?.checkedAt||0),proof:data.proof,proofCheckedAt:checkedAt,nicknameHistory:nicknameHistory(history,current,observed)}));
    localStorage.setItem(PLAYER_KEY,player);
    notifyProfile();
    return {...data,previousPlayer:latest?.player};
  }
  async function requestEnteredHandle(value,ownerToken,signal){
    const text=value.trim(),suffix=text.replace(/^3-S2-1-/i,'');
    if(!validInput(text))throw Error(authState?.emergency?'비상 인증키를 입력해 주세요.':authState?.state==='down'?'Blizzard API 인증 장애 상태입니다.':'핸들 뒷자리 숫자 6~8개를 입력해 주세요.');
    try{return await requestHandleLookup(authState?.emergency?'':HANDLE_PREFIX+suffix,ownerToken,signal,authState?.emergency?text:undefined);}catch(error){if(!signal?.aborted&&!(error.status===403&&restrictionFor()))await refreshAuthStatus(true);throw error;}
  }
  async function savePlayerHandle(value,signal){
    const token=owner(true),data=await requestEnteredHandle(value,token,signal);signal?.throwIfAborted();
    if(owner()!==token)throw Error('기록 소유권이 변경되었습니다. 다시 조회해 주세요.');
    return storeLookup(data);
  }
  function confirmedLookup(){
    const data=owner()?storedLookup():null;
    if(!data||!profileUsable(data)||!OWNER_TOKEN_PATTERN.test(data.proof||'')||!Number.isSafeInteger(data.proofCheckedAt)||Date.now()-data.proofCheckedAt>=29*60*1000||data.proofCheckedAt>Date.now())return null;
    return {handle:data.handle,player:data.player,checkedAt:data.proofCheckedAt,proof:data.proof};
  }
  async function ensureLookup(signal){
    const profile=playerProfile(),token=owner();if(profile?.handle===TEMP_HANDLE)await refreshAuthStatus(true);
    if(ipBlock||restrictionFor(profile))throw Error('현재 서비스 이용이 제한되었습니다.');
    if(!profileUsable(profile)||!token)throw Error(profile?'플레이어 이용 상태를 확인해 주세요.':'실제 플레이어 핸들을 등록해 주세요.');
    const confirmed=confirmedLookup();if(confirmed)return confirmed;
    const data=await requestHandleLookup(profile.handle,token,signal);
    signal?.throwIfAborted();
    if(owner()!==token||playerProfile()?.handle!==profile.handle)throw Error('플레이어 정보가 변경되었습니다. 다시 시도해 주세요.');
    storeLookup(data);return confirmedLookup();
  }
  function notifyProfile(){window.dispatchEvent(new Event('nexus-player-change'));}

  /* 공통 인증 입력 UI */
  function bindProfileEditor(root,onChange=()=>{},{getProfile=playerProfile,saveHandle=savePlayerHandle,prefill=()=>''}={}){
    const find=name=>root.querySelector(`[data-player-${name}]`);
    const summary=find('summary'),editor=find('editor'),name=find('name'),suffix=find('suffix'),ipLine=find('ip'),edit=find('edit'),input=find('handle'),lookup=find('lookup'),cancel=find('cancel'),status=find('status');
    // 영어 표시 중에 연결되어도 원문 문구를 기억해야 한국어로 돌아갈 때 그대로 복원된다.
    const lookupLabel=(window.nexusI18n ? window.nexusI18n.sourceText(lookup) : lookup.textContent).trim();
    let request,editing=false,shownKey='',lastWidth=-1,inputMode='';
    // 번호 전체를 먼저 확보한 뒤 이름을 가용 너비에 맞춘다. 긴 이름은 최소 크기와 title을 유지한다.
    function fit(){
      if(summary.hidden||!summary.getClientRects().length)return;
      const texts=[suffix.querySelector('strong'),name.querySelector('span')];
      for(const text of texts)text?.style.removeProperty('font-size');
      for(const [i,text] of texts.entries()){
        if(!text)continue;
        const natural=parseFloat(getComputedStyle(text).fontSize),minimum=i===0?1:Math.min(10,natural);
        if(!Number.isFinite(natural)||!text.clientWidth||text.scrollWidth<=text.clientWidth||natural<=minimum)continue;
        let low=minimum,high=natural;
        while(high-low>.25){const size=(low+high)/2;text.style.fontSize=size+'px';if(text.scrollWidth>text.clientWidth)high=size;else low=size;}
        text.style.fontSize=Math.floor(low*4)/4+'px';
      }
    }
    const observer=new ResizeObserver(entries=>{const width=entries[0]?.contentRect.width;if(width!==lastWidth){lastWidth=width;fit();}});observer.observe(summary);
    function layout(){requestAnimationFrame(fit);}
    function updateInputMode(){const mode=authState?.emergency?'emergency':authState?.state==='down'?'down':'handle';if(inputMode&&inputMode!==mode)input.value='';inputMode=mode;input.type=mode==='emergency'?'password':'text';input.inputMode=mode==='emergency'?'text':'numeric';input.maxLength=mode==='emergency'?128:15;input.placeholder=mode==='emergency'?'비상 인증키 입력':mode==='down'?'인증 서비스 장애':'핸들 뒷자리를 입력하세요.';input.setAttribute('aria-label',mode==='emergency'?'비상 인증키':'핸들 고유번호 뒷자리');}
    function profileKey(profile){return profile?profile.handle+'|'+profile.player+'|'+(profile.checkedAt||0):'';}
    function message(text='',error=false){const profile=getProfile(),restriction=restrictionFor(profile);if(restriction){text='';error=false;}const guidance=authState?.emergency?'Blizzard API 장애 · 제작자에게 비상 인증키를 받아 입력해 주세요.':authState?.state==='down'?'Blizzard API 장애 · 제작자 안내를 확인해 주세요.':profile?.handle===TEMP_HANDLE&&!profileUsable(profile)?'핸들을 다시 인증해 주세요.':'';status.textContent=text||(editing?guidance:'');status.hidden=!status.textContent;status.toggleAttribute('data-error',error);}
    function lookupState(busy=false){updateInputMode();lookup.textContent=busy?'인증 중…':lookupLabel;if(busy)lookup.setAttribute('aria-busy','true');else lookup.removeAttribute('aria-busy');input.disabled=busy||inputMode==='down';lookup.disabled=busy||!validInput(input.value);}
    function refresh(change=false){
      request?.abort();request=null;
      const profile=getProfile(),temporary=profile?.handle===TEMP_HANDLE,usable=localProfileUsable(profile),restriction=restrictionFor(profile);editing=!restriction&&(change||!profile||(temporary&&!usable));shownKey=profileKey(profile);
      summary.hidden=editing;editor.hidden=!editing;summary.dataset.auth=temporary?(usable?'temporary':'reauth'):'normal';edit.textContent=temporary&&!usable?'재인증':'인증\n변경';edit.disabled=!!restriction;
      name.replaceChildren();suffix.replaceChildren();
      if(profile){
        const text=document.createElement('span'),value=document.createElement('strong');
        text.textContent=temporary&&!usable?'재인증 필요':profile.player;text.title=profile.player;name.append(text);
        value.textContent=temporary?(usable?'임시 인증':authState?.state==='up'?'API 복구':'확인 필요'):profile.handle;value.title=value.textContent;suffix.append(value);
      }
      if(ipLine){ipLine.replaceChildren();if(authState?.ip)ipLine.append(Object.assign(document.createElement('b'),{textContent:'IP'}),authState.ip);ipLine.hidden=!authState?.ip;}
      cancel.hidden=!profile||temporary&&!usable;input.value=!authState?.emergency?(change&&profile&&!temporary?profile.handle.slice(HANDLE_PREFIX.length):!profile?prefill():''):'';lookupState();message();onChange();layout();void refreshAuthStatus();
    }
    input.addEventListener('input',()=>{if(!authState?.emergency)input.value=input.value.trim().replace(/^3-S2-1-/i,'');lookup.disabled=!!request||!validInput(input.value);message();});
    input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();if(!lookup.disabled)lookup.click();}});
    edit.addEventListener('click',()=>{if(restrictionFor(getProfile()))return;refresh(true);input.focus();input.select();});
    cancel.addEventListener('click',()=>{refresh();edit.focus();});
    lookup.addEventListener('click',async()=>{
      if(request||!validInput(input.value))return;
      const pending=new AbortController();request=pending;message();lookupState(true);
      try{const result=await saveHandle(input.value,pending.signal);if(request!==pending)return;request=null;refresh();edit.focus();window.showToast?.(result.handle===TEMP_HANDLE||result.handleLookup?.handle===TEMP_HANDLE?'비상 임시 인증 완료':`플레이어 ${result.player}님 확인됨`,'ok',undefined,'플레이어 확인');}
      catch(error){if(request===pending){message(error.message||'닉네임 조회에 실패했습니다.',true);}}
      finally{if(request===pending){request=null;const mode=inputMode;lookupState();if(mode!==inputMode)message();}}
    });
    refresh();
    return {refresh,sync(){if(restrictionFor(getProfile())){refresh();return;}if(request){onChange();return;}if(editing&&shownKey===profileKey(getProfile())){lookupState();message();onChange();return;}refresh();},get editing(){return editing;},dispose(){request?.abort();request=null;observer.disconnect();lookupState();},message};
  }

  /* 소유권 검증·백업·복원 */
  function validateOwnership(data){
    if(!data||typeof data!=='object'||Array.isArray(data)||typeof data.ownerToken!=='string'||!OWNER_TOKEN_PATTERN.test(data.ownerToken)||typeof data.player!=='string'||data.player.length>40||Object.keys(data).some(key=>!['ownerToken','player','handleLookup','nicknameHistory'].includes(key)))throw Error('명예의 전당 소유권 정보가 올바르지 않습니다. 기존 저장값은 유지됩니다.');
    const {ownerToken,player,handleLookup,nicknameHistory:history}=data;
    const hasHistory=Object.hasOwn(data,'nicknameHistory');
    if(!Object.hasOwn(data,'handleLookup')&&!hasHistory)return {ownerToken,player};
    if(!validLookup({...handleLookup,player})||Object.keys(handleLookup).some(key=>!['handle','checkedAt'].includes(key))||
      hasHistory&&(!Array.isArray(history)||history.some(entry=>!validLookup(entry)||Object.keys(entry).some(key=>!['handle','player','checkedAt'].includes(key)))))throw Error('명예의 전당 핸들 조회 정보가 올바르지 않습니다. 기존 저장값은 유지됩니다.');
    return {ownerToken,player,handleLookup:{handle:handleLookup.handle,checkedAt:handleLookup.checkedAt},...(hasHistory?{nicknameHistory:nicknameHistory(history)}:{})};
  }
  function backupOwnership(){
    const token=owner();
    if(!token)return null;
    const lookup=storedLookup();
    if(!lookup)return validateOwnership({ownerToken:token,player:localStorage.getItem(PLAYER_KEY)||''});
    const {player,handle,checkedAt,nicknameHistory}=lookup;
    return validateOwnership({ownerToken:token,player,handleLookup:{handle,checkedAt},...(nicknameHistory.length>(handle===TEMP_HANDLE?0:1)?{nicknameHistory}:{})});
  }
  function restoreOwnership(data,verified){
    const {ownerToken,player,handleLookup,nicknameHistory:history=[]}=validateOwnership(data);
    if(!validLookup(verified)||verified.handle!==handleLookup?.handle||verified.player!==player||verified.checkedAt!==handleLookup.checkedAt||!OWNER_TOKEN_PATTERN.test(verified.proof||'')||verified.checkedAt>Date.now()||Date.now()-verified.checkedAt>=29*60*1000||!profileUsable(verified))throw Error('플레이어 인증이 유효하지 않습니다. 다시 인증해 주세요.');
    const current=owner()===ownerToken?storedLookup():null;
    const observed={handle:verified.handle,player,checkedAt:verified.checkedAt};
    const merged=nicknameHistory(history,current?.nicknameHistory||[],current,observed).filter(entry=>entry.checkedAt<=verified.checkedAt);
    localStorage.setItem(OWNER_KEY,ownerToken);
    localStorage.setItem(PLAYER_KEY,player);
    localStorage.setItem(LOOKUP_KEY,JSON.stringify({...observed,proof:verified.proof,proofCheckedAt:verified.checkedAt,nicknameHistory:merged}));
    if(owner()!==ownerToken||localStorage.getItem(PLAYER_KEY)!==player||!confirmedLookup())throw Error('플레이어 인증 및 소유권을 저장하지 못했습니다.');
    notifyProfile();
  }
  async function linkBackupHandle(suffix,ownership,signal){
    const verified=await requestEnteredHandle(suffix,ownership.ownerToken,signal);
    const {handle,player,checkedAt}=verified;
    const history=nicknameHistory(ownership.nicknameHistory||[],ownership.handleLookup?{...ownership.handleLookup,player:ownership.player}:null,verified).filter(entry=>entry.checkedAt<=checkedAt);
    return {ownership:validateOwnership({ownerToken:ownership.ownerToken,player,handleLookup:{handle,checkedAt},...(history.length>(handle===TEMP_HANDLE?0:1)?{nicknameHistory:history}:{})}),verified};
  }

  /* 이벤트 연결 및 공통 인터페이스 */
  window.setInterval(()=>{if(!document.hidden&&(playerProfile()||gate?.isConnected||Array.from(document.querySelectorAll('[data-player-editor-root]')).some(root=>root.getClientRects().length)))void refreshAuthStatus(true);},60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&playerProfile())void refreshAuthStatus(true);});
  window.addEventListener('storage',event=>{if(event.key===null||[OWNER_KEY,LOOKUP_KEY,PLAYER_KEY].includes(event.key)){restrictions.delete(TEMP_HANDLE);notifyProfile();void refreshAuthStatus(true);}});
  /* 입장 인증·이용 제한 화면: 인증 전·제한 중에는 사이트 전체를 차단 */
  const DAY_MS=86400000,KST={timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false};
  const GATE_CSS=`
#nexusGate{position:fixed;inset:0;z-index:1000000;display:flex;align-items:center;justify-content:center;padding:20px;overflow:auto;background:radial-gradient(ellipse 70% 55% at 50% 38%,rgba(239,211,164,.10),transparent 70%),#000;color:#f0f1f5;font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Apple SD Gothic Neo","Noto Sans KR",sans-serif;-webkit-font-smoothing:antialiased;text-align:center}
#nexusGate[data-mode=blocked],#nexusGate[data-mode=rejected]{background:radial-gradient(ellipse 70% 55% at 50% 38%,rgba(227,148,155,.07),transparent 70%),#000}
#nexusGate *{box-sizing:border-box}
#nexusGate .ng-card{width:100%;max-width:380px;margin:auto;padding:30px 28px 22px;border:1px solid #2c2820;border-radius:16px;background:linear-gradient(180deg,#14120f,#0c0b0a);box-shadow:0 24px 60px rgba(0,0,0,.6),inset 0 1px 0 rgba(239,211,164,.06)}
#nexusGate .ng-card.ng-block{border-color:#3a1d1d;background:linear-gradient(180deg,#151010,#0c0a0a)}
#nexusGate .ng-brand{display:flex;flex-direction:column;align-items:center;gap:10px;margin-bottom:22px}
#nexusGate .ng-brand img{width:58px;height:58px;border-radius:14px;box-shadow:0 0 0 1px #3a3226,0 8px 24px rgba(239,211,164,.12)}
#nexusGate h2{margin:0;font-size:20px;font-weight:700;color:#f4ead1;letter-spacing:-.2px}
#nexusGate .ng-brand p{margin:-6px 0 0;color:#8f96a6;font-size:12.5px}
#nexusGate .ng-label{display:block;margin:0 0 7px;text-align:left;font-size:12px;color:#c1c6d1}
#nexusGate .ng-field{display:flex;align-items:stretch;height:46px;border:1px solid #514738;border-radius:9px;background:#211e19;overflow:hidden}
#nexusGate .ng-field:focus-within{border-color:#efd3a4;box-shadow:0 0 0 3px rgba(239,211,164,.12)}
#nexusGate .ng-field[data-error]{border-color:#8a4b52;box-shadow:0 0 0 3px rgba(227,148,155,.10)}
#nexusGate .ng-prefix{display:flex;align-items:center;padding:0 2px 0 14px;color:#8c7f66;font:600 14px/1 ui-monospace,Menlo,monospace}
#nexusGate .ng-prefix[hidden]{display:none}
#nexusGate .ng-field input{flex:1;min-width:0;padding:0 12px 0 4px;border:0;outline:0;background:transparent;color:#f4ead1;font:600 15px/1 ui-monospace,Menlo,monospace;letter-spacing:.5px}
#nexusGate .ng-field input::placeholder{color:#9c8c6c;font:14px/1 inherit;font-family:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Noto Sans KR",sans-serif;letter-spacing:0}
#nexusGate .ng-field input:disabled{opacity:.6}
#nexusGate .ng-btn{display:flex;align-items:center;justify-content:center;gap:7px;width:100%;height:44px;margin-top:12px;border:0;border-radius:9px;background:linear-gradient(180deg,#f1d6a8,#d9b77c);color:#1d170e;font:700 14px/1 inherit;cursor:pointer}
#nexusGate .ng-btn:disabled{opacity:.45;cursor:default}
#nexusGate .ng-btn.ng-ghost{background:transparent;border:1px solid #514738;color:#e6c89e;font-weight:600}
#nexusGate .ng-btn:focus-visible{outline:2px solid #efd3a4;outline-offset:2px}
#nexusGate .ng-spin{width:14px;height:14px;border:2px solid rgba(29,23,14,.25);border-top-color:#1d170e;border-radius:50%;animation:ngSpin .8s linear infinite}
@keyframes ngSpin{to{transform:rotate(360deg)}}
#nexusGate .ng-hint{margin:12px 0 0;color:#8f96a6;font-size:11.5px;line-height:1.55;text-align:left}
#nexusGate .ng-msg{display:flex;gap:8px;align-items:flex-start;margin:10px 0 0;padding:9px 11px;border-radius:8px;font-size:12px;line-height:1.5;text-align:left}
#nexusGate .ng-msg[hidden]{display:none}
#nexusGate .ng-msg::before{content:'!';font-weight:700;flex:none}
#nexusGate .ng-msg.ng-err{background:rgba(227,148,155,.08);border:1px solid rgba(227,148,155,.25);color:#f0b9be}
#nexusGate .ng-msg.ng-warn{margin:0 0 14px;background:rgba(233,185,110,.08);border:1px solid rgba(233,185,110,.28);color:#f2cf98}
#nexusGate .ng-player{display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid rgba(159,201,180,.3);border-radius:10px;background:rgba(159,201,180,.06);text-align:left}
#nexusGate .ng-player i{width:9px;height:9px;border-radius:50%;background:#9fc9b4;flex:none}
#nexusGate .ng-player b{display:block;font-size:15px;color:#f4ead1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#nexusGate .ng-player span{font:12px ui-monospace,Menlo,monospace;color:#8f96a6}
#nexusGate .ng-icon{width:52px;height:52px;margin:0 auto 14px;border-radius:50%;display:grid;place-items:center;background:rgba(227,148,155,.1);border:1px solid rgba(227,148,155,.3);color:#e3949b;font-size:24px;font-weight:700}
#nexusGate .ng-block h2{font-size:19px;color:#ff9a9a;margin-bottom:6px}
#nexusGate .ng-sub{margin:0 0 16px;color:#c1c6d1;font-size:12.5px}
#nexusGate .ng-who{margin:0 0 16px;color:#c1c6d1;font-size:12.5px;overflow-wrap:anywhere}
#nexusGate .ng-rows{border:1px solid #2a1c1c;border-radius:10px;overflow:hidden;text-align:left}
#nexusGate .ng-rows div{display:flex;justify-content:space-between;gap:12px;padding:10px 14px;font-size:12.5px}
#nexusGate .ng-rows div+div{border-top:1px solid #2a1c1c}
#nexusGate .ng-rows span{color:#8f96a6;flex:none}
#nexusGate .ng-rows b{font-weight:600;text-align:right;overflow-wrap:anywhere}
#nexusGate .ng-rows b[data-permanent]{color:#ff9a9a}
#nexusGate .ng-rows b[data-ip]{font-family:ui-monospace,Menlo,monospace}
#nexusGate .ng-note{margin:14px 0 0;color:#8f96a6;font-size:11.5px;line-height:1.55}
#nexusGate .ng-foot{margin:20px 0 0;padding-top:14px;border-top:1px solid #221f1a;color:#6f6a60;font-size:11px}
#nexusGate .ng-block .ng-foot{border-color:#2a1c1c}
@media(max-width:420px){#nexusGate{padding:14px}#nexusGate .ng-card{padding:26px 20px 18px}}
@media(prefers-reduced-motion:reduce){#nexusGate .ng-spin{animation:none}}
.gh-right .nx-player-chip{position:relative;width:auto;flex:0 0 auto;gap:7px;padding:0 10px 0 11px;font:600 12px var(--font-sans,sans-serif);white-space:nowrap}
.gh-right .nx-player-chip[hidden]{display:none!important}
.nx-player-chip .nx-chip-dot{width:8px;height:8px;border-radius:50%;background:#9fc9b4;box-shadow:0 0 0 3px rgba(159,201,180,.16);flex:none}
.nx-player-chip[data-state=temp] .nx-chip-dot{background:#e9b96e;box-shadow:0 0 0 3px rgba(233,185,110,.16)}
.nx-player-chip[data-state=reauth] .nx-chip-dot{background:#e3949b;box-shadow:0 0 0 3px rgba(227,148,155,.16)}
.nx-player-chip[data-state=none] .nx-chip-dot{background:#8f96a6;box-shadow:0 0 0 3px rgba(143,150,166,.16)}
.nx-player-chip .nx-chip-name{max-width:120px;overflow:hidden;text-overflow:ellipsis}
.gh-right .nx-player-chip>svg{pointer-events:none}
.gh-right .nx-player-chip>svg.nx-chip-chev{width:12px;height:12px;opacity:.7}
.gh-right .nx-player-chip>svg.nx-chip-person{display:none;width:18px;height:18px}
@media(max-width:767px){.gh-right .nx-player-chip{flex-basis:32px;width:32px;padding:0;gap:0}.nx-player-chip :is(.nx-chip-name,.nx-chip-chev){display:none}.gh-right .nx-player-chip>svg.nx-chip-person{display:block}.nx-player-chip .nx-chip-dot{position:absolute;top:5px;right:5px;width:7px;height:7px;box-shadow:0 0 0 2px #000}}
.nx-player-pop{position:fixed;z-index:9000;width:min(380px,calc(100vw - 20px));padding:14px;border:1px solid #514738;border-radius:12px;background:linear-gradient(180deg,#17140f,#0f0d0a);box-shadow:0 18px 50px rgba(0,0,0,.65);color:#f0f1f5;text-align:left}
.nx-player-pop[hidden]{display:none}
.nx-player-pop::before{content:'';position:absolute;top:-6px;right:var(--nx-arrow,20px);width:10px;height:10px;transform:rotate(45deg);background:#17140f;border-left:1px solid #514738;border-top:1px solid #514738}
.nx-player-pop-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}
.nx-player-pop-head b{font-size:13px;font-weight:700;color:#f4ead1}
.nx-player-pop-pill{font-size:11px;padding:2px 8px;border-radius:999px;color:#bfe0cf;background:rgba(159,201,180,.1);border:1px solid rgba(159,201,180,.3)}
.nx-player-pop-pill[data-state=temp]{color:#f2cf98;background:rgba(233,185,110,.08);border-color:rgba(233,185,110,.3)}
.nx-player-pop-pill[data-state=reauth]{color:#f0b9be;background:rgba(227,148,155,.08);border-color:rgba(227,148,155,.3)}
.nx-player-pop-pill[data-state=none]{color:#c1c6d1;background:rgba(143,150,166,.08);border-color:rgba(143,150,166,.3)}
.nx-player-pop-note{margin:10px 0 0;color:#8f96a6;font-size:11.5px;line-height:1.5}
.nx-player-pop [data-player-editor-root] [data-player-summary]:not([hidden]){height:auto;min-height:88px}
.nx-player-pop .nx-auth-lines{display:grid;flex:1 1 auto;justify-items:center;align-content:center;gap:4px;min-width:0;padding:10px 12px;text-align:center}
.nx-player-pop [data-player-editor-root] .nx-auth-lines [data-player-name]{display:block;flex:none;max-width:100%;padding:0;font-size:15px;font-weight:700;color:#f4ead1}
.nx-player-pop [data-player-editor-root] .nx-auth-lines [data-player-suffix]{display:block;flex:none;max-width:100%;padding:0 0 7px;border-left:0;border-bottom:1px solid #2f2a22;width:100%}
.nx-player-pop [data-player-editor-root] .nx-auth-lines [data-player-suffix]>strong{font:500 12.5px ui-monospace,Menlo,monospace;color:#c9bfae;text-overflow:ellipsis}
.nx-player-pop .nx-auth-ip{display:flex;align-items:center;gap:7px;max-width:100%;color:#d8cfbf;font:500 12.5px ui-monospace,Menlo,monospace;white-space:nowrap}
.nx-player-pop .nx-auth-ip[hidden]{display:none}
.nx-player-pop .nx-auth-ip b{padding:1px 5px;border:1px solid #514738;border-radius:4px;color:#a99e8b;font:600 10px/1.3 -apple-system,BlinkMacSystemFont,sans-serif}
.nx-player-pop [data-player-editor-root] [data-player-summary] button[data-player-edit]{flex:0 0 58px;width:58px;height:auto;min-height:86px;white-space:pre-line}
@media(max-width:767px){.nx-player-pop{width:min(300px,calc(100vw - 20px));padding:12px}.nx-player-pop-head{margin-bottom:8px}.nx-player-pop-note{margin-top:8px;font-size:11px}}
`;
  function kstTime(value){return new Date(value).toLocaleString('ko-KR',KST);}
  function addMonths(start,amount){const end=new Date(start),day=end.getUTCDate();end.setUTCDate(1);end.setUTCMonth(end.getUTCMonth()+amount);end.setUTCDate(Math.min(day,new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()+1,0)).getUTCDate()));return +end;}
  function restrictionPeriod(restriction){
    if(restriction.endsAt===null)return '영구';
    if(!Number.isSafeInteger(restriction.createdAt)||!Number.isSafeInteger(restriction.endsAt))return '';
    for(let months=1;months<=120;months++){const end=addMonths(restriction.createdAt,months);if(end===restriction.endsAt)return months+'개월';if(end>restriction.endsAt)break;}
    const days=Math.round((restriction.endsAt-restriction.createdAt)/DAY_MS);return days>0?days+'일':'';
  }
  // 입장 인증은 API가 요청을 받아 주는 출처에서만 건다. 다른 출처(포크 배포 등)에서는 핸들 인증이 불가능해
  // 사이트 전체가 막히므로 생략하고, 상단 플레이어 칩에서 인증할 수 있게 둔다. window.NEXUS_ENTRY_GATE로 강제할 수 있다.
  const GATE_ORIGINS=['https://nxsweb.github.io'];
  function gateEnabled(){return typeof window.NEXUS_ENTRY_GATE==='boolean'?window.NEXUS_ENTRY_GATE:GATE_ORIGINS.includes(location.origin);}
  let gate=null,gateKey='',gateTimer=0,gateRequest=null,gateEntered=null,gateRejected=null,gateEnterTimer=0,gateObserver=null;
  function gateStyle(){if(!document.getElementById('nexusGateStyle')){const style=document.createElement('style');style.id='nexusGateStyle';style.textContent=GATE_CSS;document.head.append(style);}}
  function gateMode(){
    const profile=playerProfile();
    if(ipBlock||restrictionFor(profile))return 'blocked';
    if(gateRejected)return 'rejected';
    if(gateEntered)return 'done';
    return localProfileUsable(profile)||!gateEnabled()?'':'auth';
  }
  function gateInputMode(){return authState?.emergency?'emergency':authState?.state==='down'?'down':'handle';}
  function element(tag,props={},...children){const node=Object.assign(document.createElement(tag),props);node.append(...children.filter(child=>child!=null));return node;}
  function gateBrand(sub){return element('div',{className:'ng-brand'},element('img',{src:'./asset/brand/android-chrome-512.png',alt:'',width:58,height:58}),element('h2',{id:'nexusGateTitle',textContent:'개복디 넥서스'}),element('p',{textContent:sub}));}
  function gateFoot(){return element('p',{className:'ng-foot',textContent:'by VAERON'});}
  function gateAuthCard(){
    const mode=gateInputMode(),profile=playerProfile(),emergency=mode==='emergency';
    const warn=element('p',{className:'ng-msg ng-warn',hidden:mode==='handle'&&profile?.handle!==TEMP_HANDLE,textContent:emergency?'Blizzard 인증 서비스 장애 중입니다. 제작자에게 받은 비상 인증키로 입장할 수 있습니다.':mode==='down'?'Blizzard 인증 서비스 장애 중입니다. 복구되거나 제작자가 비상 인증을 열 때까지 기다려 주세요.':'비상 인증이 종료되었습니다. 핸들로 다시 인증해 주세요.'});
    const input=element('input',{id:'nexusGateInput',autocomplete:'off',spellcheck:false,type:emergency?'password':'text',inputMode:emergency?'text':'numeric',maxLength:emergency?128:15,placeholder:emergency?'비상 인증키 입력':mode==='down'?'인증 서비스 장애':'뒷자리 숫자 6~8자리',disabled:mode==='down'});
    const field=element('div',{className:'ng-field'},element('span',{className:'ng-prefix',textContent:HANDLE_PREFIX,hidden:emergency}),input);
    const error=element('p',{className:'ng-msg ng-err',hidden:true});error.setAttribute('role','alert');
    const label=emergency?'비상 인증하고 입장':'인증하고 입장';
    const button=element('button',{type:'submit',className:'ng-btn',textContent:label,disabled:true});
    const hint=element('p',{className:'ng-hint',textContent:emergency?'비상 인증은 장애가 끝나면 종료되며, 그 뒤에는 핸들로 다시 인증해야 합니다.':'배틀넷 프로필의 핸들 뒷자리 숫자 6~8자리를 입력하세요. 인증은 이 브라우저에 저장되어 다음부터는 바로 입장합니다.'});
    const form=element('form',{className:'ng-card',noValidate:true},gateBrand('입장하려면 플레이어 인증이 필요합니다'),warn,element('label',{className:'ng-label',htmlFor:'nexusGateInput',textContent:emergency?'비상 인증키':'스타크래프트 II 핸들'}),field,error,button,hint,gateFoot());
    const showError=text=>{error.textContent=text||'';error.hidden=!text;field.toggleAttribute('data-error',!!text);};
    input.addEventListener('input',()=>{if(!emergency)input.value=input.value.trim().replace(/^3-S2-1-/i,'');showError('');button.disabled=!!gateRequest||!validInput(input.value);});
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(gateRequest||!validInput(input.value))return;
      const pending=new AbortController(),entered=input.value.trim();gateRequest=pending;showError('');input.disabled=true;button.disabled=true;button.replaceChildren(element('span',{className:'ng-spin'}),'인증 중…');
      try{
        const result=await savePlayerHandle(entered,pending.signal);
        if(gateRequest!==pending)return;
        gateRequest=null;gateEntered={player:result.player,handle:result.handle};renderGate();
      }catch(error){
        if(gateRequest!==pending)return;
        gateRequest=null;
        if(error.code==='ip_restricted'&&ipBlock){renderGate();return;}
        if(error.status===403&&error.code==='upload_restricted'){gateRejected={handle:emergency?'':HANDLE_PREFIX+entered.replace(/^3-S2-1-/i,'')};renderGate();return;}
        if(gateKey!==gateCurrentKey()){renderGate();return;}
        input.disabled=gateInputMode()==='down';button.replaceChildren(label);button.disabled=!validInput(input.value);showError(error.message||'인증에 실패했습니다. 다시 시도해 주세요.');input.focus();
      }
    });
    return form;
  }
  function gateDoneCard(){
    const {player,handle}=gateEntered,temporary=handle===TEMP_HANDLE;
    const enter=element('button',{type:'button',className:'ng-btn',textContent:'입장하기'});
    enter.addEventListener('click',enterSite);
    return element('div',{className:'ng-card'},gateBrand('인증되었습니다'),element('div',{className:'ng-player'},element('i'),element('div',{},element('b',{textContent:player}),element('span',{textContent:temporary?'비상 임시 인증':handle}))),enter,element('p',{className:'ng-hint',textContent:'잠시 후 자동으로 입장합니다.',style:'text-align:center'}),gateFoot());
  }
  function gateBlockedCard(){
    const profile=playerProfile(),restriction=ipBlock||restrictionFor(profile),rows=element('div',{className:'ng-rows'}),detailed=restriction.endsAt!==undefined,auto=!!restriction.auto;
    const row=(name,value,permanent,ip)=>{const b=element('b',{textContent:value});if(permanent)b.dataset.permanent='';if(ip)b.dataset.ip='';rows.append(element('div',{},element('span',{textContent:name}),b));};
    if(detailed){row('제한 사유',restriction.reason||'입력 없음');const period=restriction.endsAt===null&&(auto||ipBlock)?'무기한':restrictionPeriod(restriction);if(period)row('정지 기간',period,restriction.endsAt===null);row('만료일',restriction.endsAt===null?'없음':kstTime(restriction.endsAt));}
    const ip=restriction.ip||authState?.ip;if(detailed&&ip)row('접속 IP',ip,false,true);
    const who=auto?element('p',{className:'ng-sub',textContent:'부정 행위가 감지되어 서비스 이용이 제한되었습니다.'}):profile?element('p',{className:'ng-who',textContent:profile.handle===TEMP_HANDLE?profile.player:profile.player+' · '+profile.handle}):null;
    return element('div',{className:'ng-card ng-block'},element('div',{className:'ng-icon',textContent:'!'}),element('h2',{id:'nexusGateTitle',textContent:'서비스 이용이 제한되었습니다'}),who,detailed?rows:null,element('p',{className:'ng-note',textContent:restriction.endsAt===null||!detailed?'제작자 Discord로 문의해 주세요.':'만료일이 지나면 자동으로 풀립니다.'}),gateFoot());
  }
  function gateRejectedCard(){
    const retry=element('button',{type:'button',className:'ng-btn ng-ghost',textContent:'다시 인증'});
    retry.addEventListener('click',()=>{gateRejected=null;renderGate();});
    return element('div',{className:'ng-card ng-block'},element('div',{className:'ng-icon',textContent:'!'}),element('h2',{id:'nexusGateTitle',textContent:'이용이 제한된 핸들입니다'}),gateRejected.handle?element('p',{className:'ng-who',textContent:gateRejected.handle}):null,element('p',{className:'ng-note',style:'margin-top:0',textContent:'이 핸들은 현재 서비스 이용이 제한되어 입장할 수 없습니다.'}),retry,gateFoot());
  }
  function gateCurrentKey(){const mode=gateMode(),profile=playerProfile();return mode+'|'+(mode==='auth'?gateInputMode()+'|'+(profile?.handle===TEMP_HANDLE):mode==='blocked'?JSON.stringify([profile?.player,profile?.handle,ipBlock||restrictionFor(profile),authState?.ip]):'');}
  function lockPage(locked){
    document.documentElement.style.overflow=locked?'hidden':'';
    for(const node of document.body.children)node.inert=locked&&node!==gate;
    if(locked&&!gateObserver){gateObserver=new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1&&node!==gate)node.inert=true;});gateObserver.observe(document.body,{childList:true});}
    if(!locked&&gateObserver){gateObserver.disconnect();gateObserver=null;}
  }
  function enterSite(){clearTimeout(gateEnterTimer);gateEntered=null;renderGate();}
  function renderGate(){
    const mode=gateMode(),profile=playerProfile(),restriction=ipBlock||restrictionFor(profile);
    clearTimeout(gateTimer);
    if(restriction&&Number.isSafeInteger(restriction.endsAt))gateTimer=setTimeout(()=>void refreshAuthStatus(true),Math.min(Math.max(restriction.endsAt-Date.now()+1000,1000),2147483647));
    if(!mode&&!gateRequest){
      if(gate){gateRequest?.abort();gateRequest=null;gate.remove();gate=null;gateKey='';lockPage(false);}
      renderChip();return;
    }
    if(gateRequest&&mode!=='blocked')return;
    const key=gateCurrentKey();
    if(gate?.isConnected&&key===gateKey){renderChip();return;}
    gateRequest?.abort();gateRequest=null;
    gateStyle();
    if(!gate){gate=element('div',{id:'nexusGate'});gate.setAttribute('role','dialog');gate.setAttribute('aria-modal','true');gate.setAttribute('aria-labelledby','nexusGateTitle');}
    const previous=gate.querySelector('#nexusGateInput'),keepValue=mode==='auth'&&gateKey.split('|')[1]===gateInputMode()&&previous?previous.value:'';
    gate.dataset.mode=mode;gateKey=key;
    gate.replaceChildren(mode==='auth'?gateAuthCard():mode==='done'?gateDoneCard():mode==='blocked'?gateBlockedCard():gateRejectedCard());
    if(!gate.isConnected)document.body.append(gate);
    lockPage(true);closePlayerPop();renderChip();
    const input=gate.querySelector('#nexusGateInput');
    if(input){if(keepValue){input.value=keepValue;input.dispatchEvent(new Event('input'));}if(!input.disabled)input.focus();}
    else gate.querySelector('button')?.focus();
    clearTimeout(gateEnterTimer);if(mode==='done')gateEnterTimer=setTimeout(enterSite,1200);
  }

  /* 상단 플레이어 칩: 기존 인증 칸(bindProfileEditor)을 작은 창에 연결 */
  let chip=null,playerPop=null,playerPopEditor=null;
  function chipState(profile=playerProfile()){if(!profile)return gateEnabled()?'':'none';if(restrictionFor(profile))return '';if(profile.handle!==TEMP_HANDLE)return 'ok';return localProfileUsable(profile)?'temp':'reauth';}
  function svg(className,body){const node=document.createElementNS('http://www.w3.org/2000/svg','svg');node.setAttribute('class',className);node.setAttribute('viewBox','0 0 24 24');node.setAttribute('fill','none');node.setAttribute('stroke','currentColor');node.setAttribute('stroke-width',className==='nx-chip-chev'?'2':'1.7');node.setAttribute('stroke-linecap','round');node.setAttribute('aria-hidden','true');node.innerHTML=body;return node;}
  function mountChip(){
    if(chip?.isConnected)return chip;
    const right=document.querySelector('#globalHeader .gh-right');
    if(!right)return null;
    gateStyle();
    chip=element('button',{type:'button',className:'gh-tool-btn nx-player-chip',id:'btnGlobalPlayer',hidden:true},svg('nx-chip-person','<circle cx="12" cy="8" r="3.6"/><path d="M5 20c1.2-3.6 4-5.4 7-5.4s5.8 1.8 7 5.4"/>'),element('span',{className:'nx-chip-dot'}),element('span',{className:'nx-chip-name'}),svg('nx-chip-chev','<path d="M6 9l6 6 6-6"/>'));
    chip.setAttribute('aria-haspopup','dialog');chip.setAttribute('aria-expanded','false');
    const feedback=document.getElementById('btnGlobalFeedback');
    right.insertBefore(chip,feedback?.parentElement===right?feedback:right.firstChild);
    chip.addEventListener('click',()=>playerPop&&!playerPop.hidden?closePlayerPop():openPlayerPop());
    return chip;
  }
  function renderChip(){
    if(!mountChip())return;
    const profile=playerProfile(),state=chipState(profile);
    chip.hidden=!state;chip.dataset.state=state;
    const label=state==='temp'?'임시 인증':state==='reauth'?'재인증 필요':state==='none'?'플레이어 인증':profile?.player||'';
    chip.querySelector('.nx-chip-name').textContent=label;
    chip.setAttribute('aria-label','플레이어 인증: '+label);chip.title=state==='ok'?profile.player+' · '+profile.handle:label;
    if(!state)closePlayerPop();
    if(playerPop){const pill=playerPop.querySelector('.nx-player-pop-pill');pill.dataset.state=state;pill.textContent=state==='temp'?'임시 인증':state==='reauth'?'재인증 필요':state==='none'?'미인증':'인증됨';}
  }
  function buildPlayerPop(){
    playerPop=element('div',{className:'nx-player-pop',id:'nexusPlayerPop',hidden:true});
    playerPop.setAttribute('role','dialog');playerPop.setAttribute('aria-label','플레이어 인증');
    playerPop.innerHTML='<div class="nx-player-pop-head"><b>플레이어 인증</b><span class="nx-player-pop-pill"></span></div><section class="gh-feedback-identity" data-player-editor-root><div class="gh-feedback-lookup" data-player-summary hidden><div class="nx-auth-lines"><strong data-player-name></strong><small data-player-suffix></small><small class="nx-auth-ip" data-player-ip hidden></small></div><button type="button" data-player-edit>인증 변경</button></div><div class="gh-feedback-lookup" data-player-editor><div class="player-input-group"><input data-player-handle inputmode="numeric" autocomplete="off" maxlength="15" aria-label="핸들 고유번호 뒷자리" placeholder="핸들 뒷자리 6~8자리"><button type="button" data-player-lookup>인증</button></div><button type="button" data-player-cancel hidden>취소</button></div><p data-player-status role="status" aria-live="polite" hidden></p></section><p class="nx-player-pop-note">서비스 보호와 부정 이용 방지를 위해 접속 IP를 수집합니다.</p>';
    document.body.append(playerPop);
    playerPopEditor=bindProfileEditor(playerPop.querySelector('[data-player-editor-root]'),placePlayerPop);
    document.addEventListener('pointerdown',event=>{if(playerPop&&!playerPop.hidden&&!playerPop.contains(event.target)&&!chip?.contains(event.target))closePlayerPop();},true);
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&playerPop&&!playerPop.hidden){closePlayerPop();chip?.focus();}});
    window.addEventListener('resize',placePlayerPop);
    renderChip();
  }
  function placePlayerPop(){
    if(!playerPop||playerPop.hidden||!chip)return;
    const r=chip.getBoundingClientRect(),width=playerPop.offsetWidth,right=Math.max(10,Math.min(innerWidth-r.right,innerWidth-width-10));
    playerPop.style.top=Math.round(r.bottom+10)+'px';playerPop.style.right=Math.round(right)+'px';
    playerPop.style.setProperty('--nx-arrow',Math.round(Math.max(12,Math.min(width-22,innerWidth-right-r.right+r.width/2-5)))+'px');
  }
  function openPlayerPop(){
    if(!chip||chip.hidden||gate)return;
    if(!playerPop)buildPlayerPop();
    playerPop.hidden=false;chip.setAttribute('aria-expanded','true');playerPopEditor.refresh();placePlayerPop();
  }
  function closePlayerPop(){if(!playerPop||playerPop.hidden)return;playerPop.hidden=true;chip?.setAttribute('aria-expanded','false');}
  window.addEventListener('nexus-player-change',()=>{renderGate();if(playerPop&&!playerPop.hidden)playerPopEditor.sync();});
  if(document.body)renderGate();else document.addEventListener('DOMContentLoaded',renderGate,{once:true});
  window.NexusPlayer=Object.freeze({validateOwnership,backupOwnership,restoreOwnership,linkBackupHandle,ownershipKeys:Object.freeze([OWNER_KEY,PLAYER_KEY,LOOKUP_KEY]),API_URL,OWNER_KEY,PLAYER_KEY,LOOKUP_KEY,HANDLE_PREFIX,HANDLE_SUFFIX,OWNER_TOKEN_PATTERN,owner,validLookup,nicknameHistory,storedLookup,requestHandleLookup,requestEnteredHandle,playerProfile,localProfileUsable,profileUsable,restrictionFor,restrictionMessage,restrictionResponse,ipRestriction,authStatus,refreshAuthStatus,TEMP_HANDLE,confirmPlayerHandle,savePlayerHandle,confirmedLookup,ensureLookup,notifyProfile,bindProfileEditor});
  void refreshAuthStatus();
})();
