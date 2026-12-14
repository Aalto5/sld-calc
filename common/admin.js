/* NEXUS ADMIN web console. Credentials and event contents live in this dialog session. */
(() => {
  'use strict';
  if (window.NexusAdmin) return;
  const get = id => document.getElementById(id), dialog = get('adminDialog'), form = get('adminLogin'), panel = get('adminPanel');
  const tabs = Array.from(dialog.querySelectorAll('[data-admin-tab]')), panes = dialog.querySelectorAll('[data-admin-pane]');
  const authButtons = dialog.querySelectorAll('[data-admin-action="logout"],[data-admin-action="status"],#nxAdminBarStatus'), refreshButtons = dialog.querySelectorAll('[data-admin-action="status"]');
  const scroll = panel.querySelector('.nx-admin-scroll');
  const countFields = dialog.querySelectorAll('[data-admin-count]'), badges = dialog.querySelectorAll('[data-admin-badge]');
  const lockedControls = dialog.querySelectorAll('button[data-admin-check],button[data-admin-test],button[data-admin-action="emergency"]');
  const eventKinds = {record:'기록 등록',deletion:'삭제 요청',feedback:'건의사항',outage:'시스템 장애',recovery:'시스템 복구',error:'시스템 오류','restriction-add':'제한 등록','restriction-release':'제한 해제','restriction-auto':'자동 제한'};
  const deletionLabels = {pending:'승인 대기',approve:'승인 완료',reject:'반려',cancel:'취소',unknown:'상태 미확인'};
  const serviceIcons = {"Worker":"server","D1":"database","Blizzard":"globe","Discord":"feedback","Cron":"clock","비상 인증":"key"};
  const eventIcons = {"record":"record","deletion":"deletion","feedback":"feedback","outage":"outage","recovery":"recovery","error":"error","restriction-add":"lock","restriction-release":"unlock","restriction-auto":"shield","restriction":"lock","system":"activity"};
  const systemKinds = new Set(["error","outage","recovery"]);
  const eventOptions = [
    ['all','전체 알림'],['record',eventKinds.record],['deletion',eventKinds.deletion],
    ...Object.entries(deletionLabels).map(([key,label])=>['deletion:'+key,'삭제 요청 · '+label]),
    ['feedback',eventKinds.feedback],['restriction','이용 제한'],['restriction-add',eventKinds['restriction-add']],['restriction-release',eventKinds['restriction-release']],['restriction-auto',eventKinds['restriction-auto']],
    ['system','시스템 상태'],...Array.from(systemKinds,key=>[key,eventKinds[key]])
  ];
  const glyphPaths = {
    "shield":"M 12 3 L 19 6 L 19 11 C 19 15.5 16 19 12 21 C 8 19 5 15.5 5 11 L 5 6 Z M 12 8 L 12 12.5 M 12 15.5 L 12 15.6",
    "close":"M 6 6 L 18 18 M 18 6 L 6 18",
    "lock":"M 7 11 L 17 11 L 17 11 C 18.1 11 19 11.9 19 13 L 19 19 L 19 19 C 19 20.1 18.1 21 17 21 L 7 21 L 7 21 C 5.9 21 5 20.1 5 19 L 5 13 L 5 13 C 5 11.9 5.9 11 7 11 Z M 8 11 L 8 8 L 8 8 C 8 5.79 9.79 4 12 4 C 14.21 4 16 5.79 16 8 L 16 11 M 12 15 L 12 17",
    "unlock":"M 7 11 L 17 11 L 17 11 C 18.1 11 19 11.9 19 13 L 19 19 L 19 19 C 19 20.1 18.1 21 17 21 L 7 21 L 7 21 C 5.9 21 5 20.1 5 19 L 5 13 L 5 13 C 5 11.9 5.9 11 7 11 Z M 8 11 L 8 8 L 8 8 C 8 6.19 9.22 4.6 10.96 4.14 C 12.71 3.67 14.56 4.43 15.46 6 M 12 15 L 12 17",
    "arrow":"M 4 12 L 20 12 M 14 6 L 20 12 L 14 18",
    "back":"M 20 12 L 4 12 M 10 6 L 4 12 L 10 18",
    "spinner":"M 21 12 C 21 16.97 16.97 21 12 21 C 7.03 21 3 16.97 3 12 C 3 7.03 7.03 3 12 3",
    "previous":"M 15 5.5 L 8.5 12 L 15 18.5",
    "next":"M 9 5.5 L 15.5 12 L 9 18.5",
    "first":"M 18 6 L 12 12 L 18 18 M 12 6 L 6 12 L 12 18",
    "last":"M 6 6 L 12 12 L 6 18 M 12 6 L 18 12 L 12 18",
    "sort-desc":"M 7 4 L 7 20 M 3.5 16.5 L 7 20 L 10.5 16.5 M 13 6 L 21 6 M 13 11 L 19 11 M 13 16 L 17 16",
    "sort-asc":"M 7 20 L 7 4 M 3.5 7.5 L 7 4 L 10.5 7.5 M 13 6 L 17 6 M 13 11 L 19 11 M 13 16 L 21 16",
    "list":"M 9 6 L 20 6 M 9 12 L 20 12 M 9 18 L 20 18 M 4.5 6 L 4.51 6 M 4.5 12 L 4.51 12 M 4.5 18 L 4.51 18",
    "inbox":"M 3 13 L 5.6 5.8 C 5.75 5.32 6.2 5 6.7 5 L 17.3 5 C 17.8 5 18.25 5.32 18.4 5.8 L 21 13 L 21 18 C 21 19.1 20.1 20 19 20 L 5 20 C 3.9 20 3 19.1 3 18 Z M 3 13 L 8 13 L 9.5 15.5 L 14.5 15.5 L 16 13 L 21 13",
    "chevron":"M 5.5 9 L 12 15.5 L 18.5 9",
    "double-check":"M 2.5 12.5 L 7 17 L 16.5 7.5 M 12 16 L 13 17 L 22 7.5",
    "unread":"M 5 17.5 L 6.5 15.5 L 6.5 10.5 L 6.5 10.5 C 6.5 7.46 8.96 5 12 5 C 15.04 5 17.5 7.46 17.5 10.5 L 17.5 15.5 L 19 17.5 Z M 10 20.5 L 14 20.5 M 21.3 4.5 C 21.3 5.49 20.49 6.3 19.5 6.3 C 18.51 6.3 17.7 5.49 17.7 4.5 C 17.7 3.51 18.51 2.7 19.5 2.7 C 20.49 2.7 21.3 3.51 21.3 4.5 Z",
    "sync":"M 3 12 C 3 16.97 7.03 21 12 21 C 16.97 21 21 16.97 21 12 C 21 7.03 16.97 3 12 3 C 9.33 3 6.93 4.16 5.28 6 M 4.5 2.5 L 4.5 6.5 L 8.5 6.5 M 12 7.5 L 12 12 L 15 14",
    "activity":"M 3 12 L 7 12 L 9.5 6 L 14.5 18 L 17 12 L 21 12",
    "check":"M 5 12.5 L 9.5 17 L 19 7.5",
    "bell":"M 5 17.5 L 6.5 15.5 L 6.5 10.5 L 6.5 10.5 C 6.5 7.46 8.96 5 12 5 C 15.04 5 17.5 7.46 17.5 10.5 L 17.5 15.5 L 19 17.5 Z M 10 20.5 L 14 20.5",
    "clock":"M 21 12 C 21 16.97 16.97 21 12 21 C 7.03 21 3 16.97 3 12 C 3 7.03 7.03 3 12 3 C 16.97 3 21 7.03 21 12 Z M 12 7 L 12 12 L 15.5 14",
    "database":"M 4 6 C 4 4.34 7.58 3 12 3 C 16.42 3 20 4.34 20 6 C 20 7.66 16.42 9 12 9 C 7.58 9 4 7.66 4 6 Z M 4 6 L 4 18 C 4 19.66 7.58 21 12 21 C 16.42 21 20 19.66 20 18 L 20 6 M 4 12 C 4 13.66 7.58 15 12 15 C 16.42 15 20 13.66 20 12",
    "deletion":"M 4 7 L 20 7 M 9.5 7 L 9.5 4 L 14.5 4 L 14.5 7 M 6 7 L 6.85 19.15 C 6.93 20.2 7.8 21 8.85 21 L 15.15 21 C 16.2 21 17.07 20.2 17.15 19.15 L 18 7 M 10 11 L 10 17 M 14 11 L 14 17",
    "error":"M 10.27 4.5 C 11.04 3.17 12.96 3.17 13.73 4.5 L 20.9 17 C 21.67 18.33 20.71 20 19.17 20 L 4.83 20 C 3.29 20 2.33 18.33 3.1 17 Z M 12 9.5 L 12 13.5 M 12 16.5 L 12.01 16.5",
    "feedback":"M 6 4 L 18 4 C 19.1 4 20 4.9 20 6 L 20 15 C 20 16.1 19.1 17 18 17 L 9.5 17 L 5 20.5 L 5 17 C 4.45 17 4 16.55 4 16 L 4 6 C 4 4.9 4.9 4 6 4 Z M 8 9 L 16 9 M 8 12.5 L 13 12.5",
    "globe":"M 21 12 C 21 16.97 16.97 21 12 21 C 7.03 21 3 16.97 3 12 C 3 7.03 7.03 3 12 3 C 16.97 3 21 7.03 21 12 Z M 3 12 L 21 12 M 11.71 2.99 C 14.65 5.05 16.4 8.41 16.4 12 C 16.4 15.59 14.65 18.95 11.71 21.01 M 12.29 21.01 C 9.35 18.95 7.6 15.59 7.6 12 C 7.6 8.41 9.35 5.05 12.29 2.99",
    "key":"M 7 11 L 17 11 L 17 11 C 18.1 11 19 11.9 19 13 L 19 19 L 19 19 C 19 20.1 18.1 21 17 21 L 7 21 L 7 21 C 5.9 21 5 20.1 5 19 L 5 13 L 5 13 C 5 11.9 5.9 11 7 11 Z M 8 11 L 8 8 L 8 8 C 8 5.79 9.79 4 12 4 C 14.21 4 16 5.79 16 8 L 16 11 M 12 15 L 12 17",
    "outage":"M 5.5 4 L 18.5 4 L 18.5 4 C 19.6 4 20.5 4.9 20.5 6 L 20.5 14 L 20.5 14 C 20.5 15.1 19.6 16 18.5 16 L 5.5 16 L 5.5 16 C 4.4 16 3.5 15.1 3.5 14 L 3.5 6 L 3.5 6 C 3.5 4.9 4.4 4 5.5 4 Z M 12 16 L 12 20 M 8 20 L 16 20 M 10 8 L 14 12 M 14 8 L 10 12",
    "file-text":"M 14 3 L 7 3 C 5.9 3 5 3.9 5 5 L 5 19 C 5 20.1 5.9 21 7 21 L 17 21 C 18.1 21 19 20.1 19 19 L 19 8 Z M 14 3 L 14 8 L 19 8 M 9 13 L 15 13 M 9 17 L 15 17",
    "record":"M 8 4 L 16 4 L 16 9 C 16 11.21 14.21 13 12 13 C 9.79 13 8 11.21 8 9 Z M 8 6 L 5 6 L 5 7 C 5 8.66 6.34 10 8 10 M 16 6 L 19 6 L 19 7 C 19 8.66 17.66 10 16 10 M 12 13 L 12 17 M 8.5 20.5 L 15.5 20.5 M 9.5 20.5 L 9.5 17 L 14.5 17 L 14.5 20.5",
    "recovery":"M 21 12 C 21 16.97 16.97 21 12 21 C 7.03 21 3 16.97 3 12 C 3 7.03 7.03 3 12 3 C 16.97 3 21 7.03 21 12 Z M 8 12.5 L 10.8 15.2 L 16 9.5",
    "server":"M 6 4 L 18 4 L 18 4 C 19.1 4 20 4.9 20 6 L 20 9 L 20 9 C 20 10.1 19.1 11 18 11 L 6 11 L 6 11 C 4.9 11 4 10.1 4 9 L 4 6 L 4 6 C 4 4.9 4.9 4 6 4 Z M 6 13 L 18 13 L 18 13 C 19.1 13 20 13.9 20 15 L 20 18 L 20 18 C 20 19.1 19.1 20 18 20 L 6 20 L 6 20 C 4.9 20 4 19.1 4 18 L 4 15 L 4 15 C 4 13.9 4.9 13 6 13 Z M 8 7.5 L 8.01 7.5 M 8 16.5 L 8.01 16.5 M 12 7.5 L 16 7.5 M 12 16.5 L 16 16.5",
    "settings":"M 4 7 L 11 7 M 17 7 L 20 7 M 16.5 7 C 16.5 8.38 15.38 9.5 14 9.5 C 12.62 9.5 11.5 8.38 11.5 7 C 11.5 5.62 12.62 4.5 14 4.5 C 15.38 4.5 16.5 5.62 16.5 7 Z M 4 17 L 7 17 M 13 17 L 20 17 M 12.5 17 C 12.5 18.38 11.38 19.5 10 19.5 C 8.62 19.5 7.5 18.38 7.5 17 C 7.5 15.62 8.62 14.5 10 14.5 C 11.38 14.5 12.5 15.62 12.5 17 Z",
    "dashboard":"M 5.5 4 L 9.5 4 L 9.5 4 C 10.33 4 11 4.67 11 5.5 L 11 10.5 L 11 10.5 C 11 11.33 10.33 12 9.5 12 L 5.5 12 L 5.5 12 C 4.67 12 4 11.33 4 10.5 L 4 5.5 L 4 5.5 C 4 4.67 4.67 4 5.5 4 Z M 14.5 4 L 18.5 4 L 18.5 4 C 19.33 4 20 4.67 20 5.5 L 20 7.5 L 20 7.5 C 20 8.33 19.33 9 18.5 9 L 14.5 9 L 14.5 9 C 13.67 9 13 8.33 13 7.5 L 13 5.5 L 13 5.5 C 13 4.67 13.67 4 14.5 4 Z M 14.5 11 L 18.5 11 L 18.5 11 C 19.33 11 20 11.67 20 12.5 L 20 18.5 L 20 18.5 C 20 19.33 19.33 20 18.5 20 L 14.5 20 L 14.5 20 C 13.67 20 13 19.33 13 18.5 L 13 12.5 L 13 12.5 C 13 11.67 13.67 11 14.5 11 Z M 5.5 14 L 9.5 14 L 9.5 14 C 10.33 14 11 14.67 11 15.5 L 11 18.5 L 11 18.5 C 11 19.33 10.33 20 9.5 20 L 5.5 20 L 5.5 20 C 4.67 20 4 19.33 4 18.5 L 4 15.5 L 4 15.5 C 4 14.67 4.67 14 5.5 14 Z",
    "logout":"M 10 4 L 7 4 C 5.34 4 4 5.34 4 7 L 4 17 C 4 18.66 5.34 20 7 20 L 10 20 M 10 12 L 20.5 12 M 16.5 8 L 20.5 12 L 16.5 16",
    "pencil":"M 4 20 L 8.5 19 L 19 8.5 L 15.5 5 L 5 15.5 Z M 13.5 7 L 17 10.5",
    "copy":"M 10.5 8.5 L 18.5 8.5 L 18.5 8.5 C 19.6 8.5 20.5 9.4 20.5 10.5 L 20.5 18.5 L 20.5 18.5 C 20.5 19.6 19.6 20.5 18.5 20.5 L 10.5 20.5 L 10.5 20.5 C 9.4 20.5 8.5 19.6 8.5 18.5 L 8.5 10.5 L 8.5 10.5 C 8.5 9.4 9.4 8.5 10.5 8.5 Z M 15.5 5.5 L 15.5 5 C 15.5 3.9 14.6 3 13.5 3 L 5.5 3 C 4.4 3 3.5 3.9 3.5 5 L 3.5 13.5 C 3.5 14.6 4.4 15.5 5.5 15.5 L 5.5 15.5"
  };
  const services = ['Worker','D1','Blizzard','Discord','Cron','비상 인증'];
  const serviceStates = {ok:'정상',warn:'주의',error:'오류',unknown:'미확인'};
  const dateFormat = new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'2-digit',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const tokenPattern = /^\d{13}\.[a-f0-9]{32}\.[a-f0-9]{64}$/;
  const idleMs = 10 * 60 * 1000;
  const summaryIntervalMs = 60 * 1000;
  const fmt = new Intl.NumberFormat('ko-KR');
  const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
  let authToken = '', generation = 0, expires = 0, idle = 0, expiryTimer, pollTimer, busy = false, polling = false;
  let pendingPush=null, pushSerial=0;
  const systemSection='checks';
  const moderationTabs=['records','restrictions'];
  const moderationViews={records:['nxRecordRows','nxRecordNote','nxMoreRecords'],restrictions:['nxRestrictionRows','nxRestrictionNote','nxMoreRestrictions']};
  let tab, state = initialState();
  const pollIntervalMs = 30_000;

  function initialState() {
    return {counts:null,activity:null,summaryAt:null,feedAt:0,kind:"all",unreadOnly:false,statuses:[],statusAt:0,cursor:null,unread:new Set(),checks:new Map(),
      management:'records',lists:{},listCache:new Map(),requestHistory:false,feedbackHistory:false,feedbackFocus:null,decision:null,historyRemoval:null,showingChecks:false,activeCheck:false,openedEvent:null,recent:[],moderation:moderationState()};
  }
  function element(tag, value, className) {
    const el = document.createElement(tag);
    if (value !== undefined) el.textContent = value;
    if (className) el.className = className;
    return el;
  }
  function icon(name) {
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('class','nx-admin-icon');
    svg.setAttribute('aria-hidden','true');
    path.setAttribute('d',glyphPaths[name]||glyphPaths.bell);
    path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.75');
    path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');
    svg.append(path);
    return svg;
  }
  function button(title, fn, className) {
    const el = element('button',title,className);
    el.type = 'button';
    el.addEventListener('click',fn);
    return el;
  }
  const toastNotes=new Set(['nxRecordNote','nxRestrictionNote','nxAdminRequestNote','nxFeedbackNote','nxAdminEventNote']),toastTimers=new Map();
  function note(id,text = '',status='') {
    const el=get(id);
    if(el.textContent!==text)el.textContent=text;
    if(status)el.dataset.state=status;else delete el.dataset.state;
    el.hidden=!text;
    if(toastNotes.has(id)){clearTimeout(toastTimers.get(id));if(text)toastTimers.set(id,setTimeout(()=>{el.hidden=true;},status==='error'?6000:3500));}
  }
  function emptyMessage(text) {
    const el=element('div',undefined,'nx-admin-empty');
    el.append(icon(text==='조회 중…'?'spinner':'inbox'),element('p',text));
    return el;
  }
  function statusText(state) {
    const el=element('span',serviceStates[state] || serviceStates.unknown,'nx-admin-service-state');
    el.dataset.state=state;
    return el;
  }
  function formatDate(value,seconds=false) {
    if(value===null||value===undefined||value==='')return '—';
    const date=new Date(value);
    if(!Number.isFinite(+date))return '—';
    const parts=Object.fromEntries(dateFormat.formatToParts(date).map(({type,value})=>[type,value]));
    return `${parts.year}.${parts.month}.${parts.day} ${parts.hour}:${parts.minute}${seconds===true?':'+parts.second:''}`;
  }
  function discordSummary(item){
    if(item.name!=='Discord')return '';
    const parts=detailText(item.detail).split(/ \/ | · /);
    return parts.length>1&&parts.every(part=>/: ?정상$/.test(part))?'알림 채널 '+parts.length+'개 정상':'';
  }
  function detailText(text) {
    return String(text || '').replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g,formatDate);
  }
  function eventDetail(event) {
    const detail=String(event.detail || '');
    return event.kind==='deletion' ? detail.replace(' · 삭제 승인 대기',' · 삭제 요청 접수') : detail;
  }
  function eventPresentation(event) {
    const original=eventDetail(event).trim();
    if(event.kind==='feedback'){
      const newline=original.indexOf('\n');
      const heading=newline<0?original:original.slice(0,newline),body=newline<0?'':original.slice(newline+1).trim();
      const divider=heading.indexOf(' · '),title=(divider<0?heading:heading.slice(divider+3))||'건의사항';
      const author=divider<0?'':heading.slice(0,divider);
      const handle=event.feedbackHandle==='TEMP'?'임시 인증':event.feedbackHandle||'기록 없음';
      const actualTitle=event.subject??title,actualAuthor=event.player??author,actualBody=event.content??body;
      const detail=[actualAuthor?'작성자 '+actualAuthor:'',event.feedbackHandle?'핸들 '+handle:'',actualBody].filter(Boolean).join('\n\n');
      return {title:actualTitle,author:actualAuthor,handle,body:actualBody,detail};
    }
    if(event.kind==='error'){
      const divider=original.lastIndexOf(' · ');
      if(divider>=0){
        const type=original.slice(divider+3);
        const cause={'HTTP 503':'설정 또는 외부 서비스 연결 오류','HTTP 502':'외부 서비스 응답 오류','처리 예외':'Worker 또는 데이터베이스 처리 예외'}[type];
        return {title:original.slice(0,divider)||'시스템 오류',detail:cause?type+'\n'+cause:type};
      }
    }
    if(systemKinds.has(event.kind)){
      const [heading,...lines]=original.split('\n'),detail=lines.join('\n').trim();
      if(heading&&detail)return {title:heading,detail};
    }
    if(event.kind==='deletion'&&original.endsWith(' · 삭제 요청 접수'))return {title:original.slice(0,-' · 삭제 요청 접수'.length),detail:''};
    return {title:original,detail:''};
  }
  function eventCanExpand(event,presentation=eventPresentation(event)) {
    return Boolean(event.id)&&(event.kind==='feedback'?Boolean(presentation.body?.trim()):systemKinds.has(event.kind)&&Boolean(presentation.detail?.trim()));
  }
  function loginNotice(text='') {
    get('nxAdminLoginError').hidden=!text;
    get('adminLoginStatus').textContent=text;
  }
  function emergencyResult(message='검사 결과 —',result='unknown') {
    const output=get('nxAdminEmergencyNote');
    output.value=message;
    output.dataset.state=result;
  }
  // Session and request lifecycle
  function token() {
    if (authToken && (!dialog.open || Date.now() >= Math.min(expires,idle))) logout(dialog.open);
    return authToken;
  }
  function active(epoch) { return epoch===generation && Boolean(token()); }
  function updateAuth() {
    form.hidden=Boolean(authToken);
    panel.hidden=!authToken;
    for(const button of authButtons) button.hidden=!authToken;
    dialog.classList.toggle('is-authenticated',Boolean(authToken));
  }
  function scheduleExpiry() {
    clearTimeout(expiryTimer);
    if(authToken) expiryTimer=setTimeout(()=>logout(true),Math.max(0,Math.min(expires,idle)-Date.now()));
  }
  function schedulePoll() {
    clearTimeout(pollTimer);
    if(authToken&&dialog.open&&!document.hidden)pollTimer=setTimeout(()=>void refresh(false),pollIntervalMs);
  }
  function setBusy(value) {
    busy=value;
    for(const control of lockedControls) control.disabled=value;
    const submit=form.querySelector('button'),loading=value&&!authToken;
    submit.disabled=value||!form.elements.password.value;
    submit.classList.toggle('is-loading',loading);
    submit.setAttribute('aria-busy',String(loading));
    submit.replaceChildren(icon(loading?'spinner':'arrow'),element('span',loading?'확인 중':'로그인'));
    if(tab==='records'&&state.management==='deletions')renderRequests();
  }
  function logout(expired=false) {
    authToken=''; expires=idle=0; generation++; polling=false;
    clearTimeout(expiryTimer); clearTimeout(pollTimer);
    state=initialState(); form.reset();
    dialog.querySelector('#nxAdminEmergencyForm').reset();
    get('nxAdminEventSearch').value='';
    for(const id of ['nxAdminStatusNote','nxAdminFeedNote','nxAdminEventNote','nxAdminCheckNote','nxAdminTestNote','nxAdminRequestNote','nxFeedbackNote']) note(id);
    loginNotice(expired?'관리자 인증이 만료되었습니다. 다시 로그인해 주세요.':'');
    emergencyResult();
    for(const control of refreshButtons)control.disabled=false;
    clearTimeout(searchTimer);setBusy(false); selectTab('dashboard'); renderCounts(); renderDashboard(); renderEvents(); renderChecks(); renderEmergency(); resetModeration(); renderManagement(); renderRequests(); renderFeedback(); updateAuth();
  }
  async function api(path,body,auth=true) {
    const current=token(),epoch=generation;
    if(auth&&!current) throw Error('제작자 인증이 필요합니다.');
    const response=await fetch(window.NexusPlayer.API_URL+'/admin/'+path,{
      method:body===undefined?'GET':'POST',headers:{Accept:'application/json',...(auth?{Authorization:'Bearer '+current}:{}),
        ...(body===undefined?{}:{'Content-Type':'application/json'})},
      body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(35000)
    });
    const data=await response.json().catch(()=>null);
    if(response.status===401&&auth&&epoch===generation) logout(true);
    if(!response.ok||!data) {
      const error=Error(data?.error || '서버 응답 오류');
      error.status=response.status;error.code=data?.code;
      if(data?.code==='ip_restricted')window.NexusPlayer.restrictionResponse(data);
      throw error;
    }
    if(auth&&epoch===generation&&body!==undefined&&/^(?:records\/[^/]+\/remove|feedback\/[^/]+\/remove|deletions\/[^/]+\/(?:approve|reject)|restrictions(?:\/[^/]+\/(?:release|remove))?|ip-restrictions(?:\/[^/]+\/release)?|auto-restrictions\/[^/]+\/release|history\/[^/]+\/remove)$/.test(path))invalidateLists();
    return data;
  }
  // Console views and status
  function selectTab(value,focus=false) {
    closeKindMenu(); hideTooltip();clearTimeout(searchTimer);
    if(tab!==value&&!state.historyRemoval?.committing)state.historyRemoval=null;
    tab=value;
    for(const button of tabs) {
      const selected=button.dataset.adminTab===value;
      button.setAttribute('aria-selected',String(selected));button.tabIndex=selected?0:-1;
      if(selected&&focus) button.focus();
    }
    for(const pane of panes) pane.hidden=pane.dataset.adminPane!==value;
    scroll.scrollTop=0;renderPageHead();
  }
  function renderPageHead(){
    const values={...state.counts,unread:state.unread.size},view=tab==='records'?state.management:tab==='checks'?systemSection:tab;
    const title={dashboard:'대시보드',events:'알림 센터',records:'기록 관리',deletions:'삭제 관리',feedback:'건의사항',restrictions:'이용 제한',checks:'시스템 점검',settings:'환경설정'}[view];
    const sub={events:['미확인 ',values.unread],records:['전체 ',values.total,'건'],deletions:['승인 대기 ',values.pending],restrictions:['제한 중 ',values.restricted]}[view];
    for(const control of dialog.querySelectorAll('.nx-admin-nav [data-native-settings-tab]'))control.setAttribute('aria-pressed',String(tab==='checks'&&control.dataset.nativeSettingsTab===systemSection));
    get('nxAdminPageTitle').textContent=title||'';
    get('nxAdminPageSub').textContent=sub&&Number.isFinite(sub[1])?sub[0]+fmt.format(sub[1])+(sub[2]||''):view==='settings'?'이 Mac에만 적용':'';
  }
  function openTab(value,focus=false) {
    selectTab(value,focus);
    if(value==='events')void loadEvents();
    if(value==='records')selectManagement(state.management);
    if(value==='restrictions')void loadModeration(value);
  }
  function openAlertFilter(category) {
    closeKindMenu();clearTimeout(searchTimer);state.kind=category==='unread'?'all':category;
    get('nxAdminEventSearch').value='';state.unreadOnly=category==='unread';
    if(tab!=='events')selectTab('events',true);
    void loadEvents(1);
  }
  function feedNotice(message='') {
    const display=message&&state.feedAt?message+' · 마지막 확인 '+formatDate(state.feedAt):message;
    note('nxAdminEventNote',display);
    note('nxAdminFeedNote',display);
  }
  function renderCounts() {
    const values={...state.counts,...state.activity,unread:state.cursor===null?null:state.unread.size};
    for(const el of countFields) {
      const value=values[el.dataset.adminCount];
      const text=Number.isFinite(value)?fmt.format(value):'—';
      if(el.textContent!==text)el.textContent=text;
    }
    get('nxAdminMarkAll').disabled=state.unread.size===0;
    for(const badge of badges){
      const value=values[badge.dataset.adminBadge];
      badge.hidden=!Number.isFinite(value)||value===0;
      badge.textContent=badge.hidden?'':value>99?'99+':fmt.format(value);
    }
    get('nxAdminWindowDays').textContent=state.activity ? '최근 '+state.activity.windowDays+'일' : '';
    renderPageHead();renderRecent();
  }
  function renderDashboard() {
    const root=get('adminStatus');
    const statuses=state.statuses.length?state.statuses:services.map(name=>({name,state:'unknown',detail:'미점검'}));
    root.replaceChildren(...statuses.map(item=>{
      const title=item.displayName || (item.name==='Worker'?'NEXUS API':item.name);
      let detail=detailText(item.detail);
      if(detail.startsWith(title+' · '))detail=detail.slice(title.length+3);
      const line=element('div',undefined,'nx-admin-service-row');
      const label=element('strong',title);
      label.prepend(icon(serviceIcons[item.name]));
      const overview=element('small',undefined,'nx-admin-overview');
      if(discordSummary(item))overview.textContent=discordSummary(item);else if(item.name==='Discord'){const parts=detail.split(/ \/ | · /);parts.forEach((part,index)=>{if(index)overview.append(' · ');overview.append(element('span',part));});}else overview.textContent=detail.replaceAll(' / ',' · ');
      line.append(label,overview,statusText(item.state));
      return line;
    }));
    const health=statuses.some(s=>s.state==='error')?'error':statuses.some(s=>s.state!=='ok')?(state.statusAt?'warn':'unknown'):'ok';
    const overall={ok:'모든 시스템 정상',error:'시스템 오류',warn:'주의',unknown:'상태 미확인'}[health];
    const bar=get('nxAdminBarStatus');bar.dataset.state=health;bar.textContent=overall;
    const navStatus=get('nxAdminNavStatus');navStatus.dataset.state=health;navStatus.textContent=overall;
    get('nxAdminStatusTime').textContent=state.statusAt?formatDate(state.statusAt):'';
    get('nxAdminNavTime').textContent=state.statusAt?'확인 '+formatDate(state.statusAt).slice(-5):'';
    const healthy=statuses.filter(item=>item.state==='ok').length,health6=get('nxAdminMetricHealth');
    health6.textContent=state.statusAt?healthy+'/'+statuses.length:'—';health6.dataset.state=health;health6.parentElement.dataset.tone={ok:'green',warn:'gold',error:'red'}[health]||'';
    get('nxAdminMetricHealthSub').textContent=state.statusAt?'확인 '+formatDate(state.statusAt).slice(-5):'';
  }
  function renderRecent(){
    const root=get('nxAdminRecent');
    if(!state.recent.length){root.replaceChildren(emptyMessage('최근 알림이 없습니다.'));return;}
    root.replaceChildren(...state.recent.map(event=>{
      const presentation=eventPresentation(event),row=element('button',undefined,'nx-admin-recent-row');
      row.type='button';row.dataset.adminEvent=event.id;
      const kind=element('small',eventKinds[event.kind]||'운영 알림');kind.dataset.kind=event.kind;
      const text=element('span',undefined,'nx-admin-recent-text');text.append(element('strong',presentation.title),kind);
      const time=element('time',formatDate(event.createdAt).slice(-5));
      const mark=element('span',undefined,'nx-admin-recent-dot');if(state.unread.has(event.id))mark.dataset.unread='true';
      const glyph=icon(eventIcons[event.kind]);glyph.dataset.kind=event.kind;
      row.append(mark,glyph,text,time,icon('next'));
      return row;
    }));
  }
  // Common server list controls and overlay.
  const listSize=20, listCacheMs=15000, listCacheLimit=24;
  const categoryOptions=[['all','전체 분류'],['solo-normal','개인전'],['solo-honor','명예'],['coop','협동전'],['tower','도전의 탑'],['coral','코랄'],['aiur','아이어'],['xerus','제루스']];
  const kindTrigger=get('nxAdminKindFilter'),kindMenu=get('nxAdminKindOptions'),tooltip=get('nxAdminTooltip');
  let menuAnchor=null,searchTimer;
  function listState(key){return state.lists[key]??=( {page:1,size:listSize,q:'',filter:'all',sort:'desc',total:0,overallTotal:0,displayPage:1,rows:[],loading:false,loaded:false,serial:0} );}
  function listKey(view){return view==='records'?(state.moderation.history?'record-removals':'records'):view==='restrictions'?(state.moderation.mode==='history'?'restriction-history':'restrictions'):view==='deletions'?(state.requestHistory?'deletion-history':'deletions'):view==='feedback'?(state.feedbackHistory?'feedback-history':'feedback'):view;}
  function listOptions(key){
    if(['records','record-removals','deletions'].includes(key))return categoryOptions;
    if(key==='deletion-history')return [['all','전체 분류'],['approve','승인 완료'],['reject','반려'],['cancel','취소']];
    if(key==='restrictions')return [['all','전체 분류'],['permanent','영구'],['temporary','기간 제한']];
    if(key==='restriction-history')return [['all','전체 분류'],['active','최근 제한 중'],['released','최근 해제'],['expired','최근 만료']];
    if(['feedback','feedback-history'].includes(key))return [['all','전체 분류'],['unit','유닛조합 관련'],['builder','빌더 관련'],['unknown','분류 미기록']];
    return [];
  }
  function invalidateLists(){state.listCache=new Map();}
  function invalidateList(key){for(const [id] of state.listCache)if(id.startsWith(key+'?'))state.listCache.delete(id);}
  function cachedList(key,params,body,field){
    const cache=state.listCache,id=key+'?'+params+'|'+JSON.stringify(body??null),now=Date.now(),old=cache.get(id);
    if(old&&(old.pending||now-old.at<listCacheMs))return old.promise;
    const item={pending:true,at:now};cache.delete(id);cache.set(id,item);
    while(cache.size>listCacheLimit)cache.delete(cache.keys().next().value);
    item.promise=api('lists/'+key+'?'+params,body).then(result=>{
      if(!Array.isArray(result[field])||!Number.isSafeInteger(result.total)||result.total<0)throw Error('관리 목록 응답 형식 오류');
      item.pending=false;item.at=Date.now();return result;
    }).catch(error=>{if(cache.get(id)===item)cache.delete(id);throw error;});
    return item.promise;
  }
  async function fetchList(key,extra={},body){
    const data=listState(key),epoch=generation,serial=++data.serial;
    const field=key==='record-removals'?'records':['restriction-history','restriction-entries'].includes(key)?'restrictions':key==='deletions'||key==='deletion-history'?'requests':key==='feedback-history'?'feedback':key;
    const signature=JSON.stringify([data.size,data.q,data.filter,data.sort,extra,body??null]);
    if(data.signature!==signature){invalidateList(key);data.signature=signature;}
    for(;;){
      const page=data.page,cache=state.listCache;
      const params=new URLSearchParams({page,size:data.size,q:data.q,filter:data.filter,sort:data.sort,...extra});
      const result=await cachedList(key,params,body,field);
      if(!active(epoch)||serial!==data.serial)return false;
      if(cache!==state.listCache)continue;
      const last=Math.max(1,Math.ceil(result.total/data.size));
      if(page>last){data.page=last;continue;}
      Object.assign(data,{rows:result[field],total:result.total,overallTotal:result.overallTotal,displayPage:page,loaded:true});
      for(const next of [page+1,page-1])if(next>=1&&next<=last){
        const adjacent=new URLSearchParams(params);adjacent.set('page',next);
        void cachedList(key,adjacent,body,field).catch(()=>{});
      }
      return true;
    }
  }
  function listNumber(data,index){return (data.displayPage-1)*data.size+index+1;}
  function numberRow(row,data,index){row.classList.add('nx-admin-numbered');row.prepend(element('span',String(listNumber(data,index)),'nx-admin-row-number'));return row;}
  function numberHeader(root,layout,info,...labels){
    root.dataset.listLayout=layout;
    const header=element('div',undefined,'nx-admin-number-head'),right=element('div',undefined,'nx-admin-list-head-right');
    for(const label of labels)right.append(element('span',label));
    const left=Array.isArray(info)?element('div',undefined,'nx-admin-list-head-left'):element('span',info);
    if(Array.isArray(info))for(const label of info)left.append(element('span',label));
    header.append(element('span','번호'),left,right);root.append(header);
  }
  function renderPagination(root,data,load){
    root.replaceChildren();
    const count=Math.max(1,Math.ceil(data.total/data.size)),currentPage=data.displayPage;
    root.hidden=!data.loaded||count===1;
    if(root.hidden)return;
    const go=page=>{scroll.scrollTop=0;load(page);};
    const bar=element('div',undefined,'nx-admin-page-buttons');
    const add=(title,glyph,page,disabled)=>{const control=moderationButton('',()=>go(page),'nx-admin-control nx-admin-page-arrow',disabled||data.loading);control.setAttribute('aria-label',title);control.dataset.adminTooltip=title;control.append(icon(glyph));bar.append(control);};
    add('첫 페이지','first',1,currentPage===1);add('이전 페이지','previous',currentPage-1,currentPage===1);
    const start=Math.max(1,Math.min(currentPage-2,count-4)),mobileStart=Math.max(1,Math.min(currentPage-1,count-2));
    for(let page=start;page<=Math.min(count,start+4);page++){
      const control=moderationButton(String(page),()=>go(page),'nx-admin-control nx-admin-page-number',data.loading||page===currentPage);
      if(page===currentPage)control.setAttribute('aria-current','page');if(page<mobileStart||page>mobileStart+2)control.dataset.mobileHidden='true';bar.append(control);
    }
    add('다음 페이지','next',currentPage+1,currentPage===count);add('마지막 페이지','last',count,currentPage===count);
    root.append(bar);
  }
  function renderListHeading(id,title){get(id).textContent=title;}
  function historyToggle(id,history,normalLabel='현재 내역'){
    const control=get(id),current=element('span',normalLabel),past=element('span','처리 이력');
    (history?past:current).className='is-on';control.classList.add('nx-admin-segmented');control.replaceChildren(current,past);
    control.setAttribute('aria-pressed',String(history));control.setAttribute('aria-label',normalLabel+' / 처리 이력 전환');
  }
  function restrictionToggle(mode){
    const control=get('nxRestrictionHistoryToggle'),labels={register:'등록',release:'해제',history:'처리 이력',ip:'IP·자동'};
    control.classList.add('nx-admin-segmented');control.replaceChildren(...Object.entries(labels).map(([key,label])=>{const part=element('span',label);part.dataset.restrictionMode=key;if(key===mode)part.className='is-on';return part;}));
    control.setAttribute('aria-pressed',String(mode==='history'));control.setAttribute('aria-label','등록 / 해제 / 처리 이력 / IP·자동 전환');
  }
  const historyViews={records:['nxRecordHistoryToggle','nxRecordNote'],deletions:['nxRequestHistoryToggle','nxAdminRequestNote'],feedback:['nxFeedbackHistoryToggle','nxFeedbackNote'],restrictions:['nxRestrictionHistoryToggle','nxRestrictionNote']};
  function renderHistoryView(view){if(view==='deletions')renderRequests();else if(view==='feedback')renderFeedback();else renderModeration(view);}
  function renderHistoryTools(view,enabled,disabled=false){
    const toggle=get(historyViews[view][0]),toolbar=toggle.closest('.nx-admin-list-toolbar');
    let control=toolbar.querySelector('.nx-admin-history-clear'),confirm=toolbar.nextElementSibling;
    if(!control){
      control=moderationButton('전체 삭제',()=>void previewHistoryRemoval(view,{all:true},'전체 처리 이력'),'nx-admin-control nx-admin-danger nx-admin-history-clear');control.prepend(icon('deletion'));toolbar.append(control);
      confirm=element('div',undefined,'nx-admin-history-confirm');toolbar.after(confirm);
    }
    const pending=state.historyRemoval,selected=enabled&&pending?.view===view&&pending.kind===listKey(view);
    const all=selected&&pending.scope.all;
    toolbar.querySelector('.nx-admin-history-actions')?.remove();
    toggle.hidden=Boolean(all);control.hidden=!enabled||Boolean(all);control.disabled=disabled||Boolean(pending?.busy)||!listState(listKey(view)).loaded||!listState(listKey(view)).overallTotal;
    confirm.hidden=!selected;confirm.replaceChildren();if(!selected)return;
    const actions=element('div',undefined,'nx-admin-row-controls');
    confirm.append(element('h3','삭제 확인'));
    confirm.append(element('p',pending.label+' · '+(pending.count===null?'삭제 대상 확인 중…':fmt.format(pending.count)+'건 · 복구 불가'), 'nx-admin-danger nx-admin-delete-warning'));
    if(pending.scope.all)confirm.append(element('p','검색·분류·페이지와 관계없이 해당 처리 이력 전체를 정리합니다. 현재 운영 데이터는 유지됩니다.','nx-admin-muted'));
    if(view==='restrictions')confirm.append(element('p','현재 적용 중인 이용 제한은 삭제하지 않습니다.','nx-admin-muted'));
    if(pending.error)confirm.append(element('p',pending.error,'nx-admin-danger'));else if(pending.count===0)confirm.append(element('p','삭제할 수 있는 이력이 없습니다.','nx-admin-muted'));
    actions.append(moderationButton('취소',()=>{state.historyRemoval=null;renderHistoryView(view);},undefined,pending.busy),moderationButton(pending.scope.all?'전체 삭제 확정':'삭제 확정',()=>void commitHistoryRemoval(pending),'nx-admin-control nx-admin-danger nx-admin-confirm-danger',pending.busy||!pending.count||Boolean(pending.error)));
    confirm.append(actions);
  }
  async function previewHistoryRemoval(view,scope,label){
    if(!token()||state.historyRemoval?.busy)return;
    const pending={view,kind:listKey(view),scope,label,count:null,busy:true,error:''},epoch=generation;
    state.historyRemoval=pending;renderHistoryView(view);
    const toolbar=get(historyViews[view][0]).closest('.nx-admin-list-toolbar');toolbar.nextElementSibling.scrollIntoView({block:'nearest'});
    try{const result=await api('history/'+pending.kind+'/preview',scope);if(!Number.isSafeInteger(result.count)||result.count<0)throw Error('삭제 대상 응답 오류');pending.count=result.count;}
    catch(error){pending.error=error.message;}
    finally{if(active(epoch)&&state.historyRemoval===pending){pending.busy=false;renderHistoryView(view);}}
  }
  async function commitHistoryRemoval(pending){
    if(!token()||state.historyRemoval!==pending||pending.busy||!pending.count||pending.error)return;
    const {view,kind,scope,count}=pending,epoch=generation;pending.busy=true;pending.committing=true;renderHistoryView(view);
    try{
      const result=await api('history/'+kind+'/remove',{...scope,expectedCount:count});if(!result.ok)throw Error('삭제 결과를 확인하지 못했습니다.');
      if(!active(epoch))return;state.historyRemoval=null;
      const notice=historyViews[view][1];note(notice);
      if(listKey(view)===kind)await loadView(view,listState(kind).page);
      if(active(epoch)){const output=get(notice),error=output.dataset.state==='error'?output.textContent:'';note(notice,result.message+(error?' 목록 갱신 실패: '+error:''),error?'warn':'ok');}
    }catch(error){if(active(epoch))pending.error=error.message;}
    finally{if(active(epoch)){pending.busy=false;pending.committing=false;renderHistoryView(view);}}
  }
  function historyDeleteButton(view,scope,label,disabled=false,target=''){return deleteButton(()=>void previewHistoryRemoval(view,scope,target?label+' · '+target:label),disabled||Boolean(state.historyRemoval?.busy),label);}
  function renderSort(control,data){
    const label=data.sort==='desc'?'최신순':'오래된순';control.replaceChildren(icon(data.sort==='desc'?'sort-desc':'sort-asc'));control.setAttribute('aria-label',label+' 정렬 전환');control.dataset.adminTooltip=label+' 정렬 전환';
  }
  function loadView(view,page=1,query){
    if(view==='events')return loadEvents(page);
    if(view==='deletions')return loadRequests(page,query);
    if(view==='feedback')return loadFeedback(page,query);
    return loadModeration(view,page,query);
  }
  function bindListForm(view,id){
    const form=get(id),input=form.elements.q,submit=form.querySelector('[type=submit]');
    const filter=button('',()=>{const key=listKey(view),data=listState(key);openOptions(filter,listOptions(key),data.filter,value=>{data.filter=value;void loadView(view,1);});},'nx-admin-control nx-admin-select');
    filter.setAttribute('aria-haspopup','listbox');filter.setAttribute('aria-controls','nxAdminKindOptions');filter.setAttribute('aria-expanded','false');filter.addEventListener('keydown',event=>{if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();filter.click();}});
    const sort=button('',()=>{const data=listState(listKey(view));data.sort=data.sort==='desc'?'asc':'desc';void loadView(view,1);},'nx-admin-control nx-admin-sort');
    const refresh=button('',()=>{invalidateLists();void loadView(view,listState(listKey(view)).page,input.value.trim());},'nx-admin-control nx-admin-list-refresh');refresh.append(icon('sync'));refresh.setAttribute('aria-label','목록 새로고침');refresh.dataset.adminTooltip='목록 새로고침';
    const search=element('div',undefined,'nx-admin-search nx-admin-list-input');
    const clear=button('',()=>{input.value='';void loadView(view,1,'');input.focus();},'nx-admin-list-clear');clear.append(icon('close'));clear.setAttribute('aria-label','검색어 지우기');
    search.append(input,clear);form.prepend(filter,search);submit.replaceWith(refresh,sort);form._listControls={filter,sort,clear};
    form.addEventListener('submit',event=>{event.preventDefault();clearTimeout(searchTimer);void loadView(view,1,input.value.trim());});
    input.addEventListener('input',()=>{clear.hidden=!input.value;clearTimeout(searchTimer);searchTimer=setTimeout(()=>{if(token()&&form.isConnected&&!form.closest('[hidden]'))void loadView(view,1,input.value.trim());},300);});
  }
  function renderListForm(view,id,data){
    const form=get(id),{filter,sort,clear}=form._listControls||{};if(!filter)return;
    const options=listOptions(listKey(view));filter.hidden=!options.length;
    filter.replaceChildren(element('span',options.find(([key])=>key===data.filter)?.[1]||'전체 분류'),icon('chevron'));
    filter.setAttribute('aria-label','분류 선택: '+filter.textContent);renderSort(sort,data);
    if(view==='records'){filter.disabled=sort.disabled=state.moderation.busy;}
    clear.hidden=!form.elements.q.value;
  }
  function closeKindMenu(restore=false) {
    kindMenu.hidden=true;const anchor=menuAnchor;menuAnchor=null;anchor?.setAttribute('aria-expanded','false');
    if(restore&&anchor&&!anchor.hidden)anchor.focus();
  }
  function renderKindFilter() {
    const label=eventOptions.find(([key])=>key===state.kind)?.[1]||'전체 알림';
    kindTrigger.replaceChildren(element('span',label),icon('chevron'));
    kindTrigger.setAttribute('aria-label','알림 분류: '+label);
    const chips=get('nxAdminKindChips'),unread=state.unread.size;
    chips.replaceChildren(...[['all','전체','list'],['unread','미확인','bell'],['record',eventKinds.record,eventIcons.record],['deletion',eventKinds.deletion,eventIcons.deletion],['feedback',eventKinds.feedback,eventIcons.feedback],['restriction','이용 제한',eventIcons['restriction-add']],['system','시스템','activity']].map(([key,text,glyph])=>{
      const chip=button(text,()=>openAlertFilter(key),'nx-admin-chip');chip.prepend(icon(glyph));if(key==='unread'&&unread)chip.append(element('b',fmt.format(unread)));
      if(['record','deletion','feedback'].includes(key))chip.dataset.kind=key;else if(key==='restriction')chip.dataset.kind='restriction-add';
      chip.setAttribute('aria-pressed',String(key==='unread'?state.unreadOnly:!state.unreadOnly&&state.kind===key));return chip;
    }));
  }
  function positionOverlay(overlay,anchor,preferAbove=false) {
    const a=anchor.getBoundingClientRect(),d=dialog.getBoundingClientRect();
    const below=a.bottom+5,aboveSpace=a.top-d.top-9,belowSpace=d.bottom-below-4;
    const useAbove=preferAbove&&aboveSpace>=overlay.offsetHeight||belowSpace<overlay.offsetHeight&&aboveSpace>belowSpace;
    if(overlay===kindMenu){
      overlay.style.maxHeight=Math.max(32,Math.min(280,useAbove?aboveSpace:belowSpace))+'px';
    }
    const w=overlay.offsetWidth,h=overlay.offsetHeight;
    const top=useAbove?Math.max(d.top+4,a.top-h-5):Math.max(d.top+4,Math.min(below,d.bottom-h-4));
    overlay.style.left=Math.max(d.left+4,Math.min(a.left,d.right-w-4))+'px';
    overlay.style.top=top+'px';
  }
  function openOptions(anchor,options,selected,onSelect){
    if(menuAnchor===anchor&&!kindMenu.hidden){closeKindMenu(true);return;}
    closeKindMenu();hideTooltip();menuAnchor=anchor;kindMenu.replaceChildren();kindMenu.style.maxHeight='';
    for(const [key,label] of options){
      const option=button('',()=>{closeKindMenu(true);onSelect(key);},'nx-admin-option');
      option.setAttribute('role','option');option.setAttribute('aria-selected',String(key===selected));
      if(eventIcons[key]){option.dataset.kind=key;option.append(icon(eventIcons[key]));}
      option.append(element('span',label));if(key===selected)option.append(icon('check'));kindMenu.append(option);
    }
    kindMenu.hidden=false;anchor.setAttribute('aria-expanded','true');positionOverlay(kindMenu,anchor);
    const item=kindMenu.querySelector('[aria-selected=true]')||kindMenu.firstElementChild;item?.focus({preventScroll:true});
    if(item)kindMenu.scrollTop=Math.max(0,item.offsetTop-kindMenu.clientHeight+item.offsetHeight+4);
  }
  function openKindMenu(){openOptions(kindTrigger,eventOptions,state.kind,value=>{clearTimeout(searchTimer);state.kind=value;void loadEvents(1);});}
  // Alert Center (read-only journal).
  function hideTooltip(){tooltip.hidden=true;}
  function showTooltip(target){
    if(!target?.dataset.adminTooltip||!kindMenu.hidden)return;
    tooltip.textContent=target.dataset.adminTooltip;tooltip.hidden=false;positionOverlay(tooltip,target,true);
  }
  const linkedKinds=new Set(['record','deletion','feedback','restriction-add','restriction-release','restriction-auto']);
  function renderEvents() {
    const data=listState('events');
    renderKindFilter();renderSort(get('nxEventSort'),data);
    get('nxAdminUnreadOnly').setAttribute('aria-pressed',String(state.unreadOnly));
    get('nxAdminClearSearch').hidden=!get('nxAdminEventSearch').value;
    const root=get('nxAdminHistory');root.replaceChildren();
    renderPagination(get('nxEventPages'),data,page=>void loadEvents(page));
    if(!data.rows.length){root.append(emptyMessage(data.loading?'조회 중…':data.loaded?'표시할 알림이 없습니다.':'알림 조회 대기 중'));return;}
    let day='';
    for(const event of data.rows){
      const when=new Date(Number(event.createdAt)),label=Number.isFinite(when.getTime())?when.toLocaleDateString('ko-KR',{month:'long',day:'numeric',weekday:'short'}):'';
      if(label!==day){day=label;root.append(element('div',label,'nx-admin-event-day'));}
      const presentation=eventPresentation(event),expandable=eventCanExpand(event,presentation),expanded=expandable&&state.openedEvent===event.id,unread=state.unread.has(event.id);
      const entry=element('article',undefined,'nx-admin-event-entry'),row=button('',()=>openEvent(event),'nx-admin-event');
      row.dataset.eventId=event.id;row.dataset.kind=event.kind;
      if(linkedKinds.has(event.kind)||systemKinds.has(event.kind)&&!expandable)row.dataset.link='true';
      if(expandable&&!linkedKinds.has(event.kind))row.setAttribute('aria-expanded',String(expanded));
      row.setAttribute('aria-label',(eventKinds[event.kind]||'운영 알림')+' · '+presentation.title+(unread?' · 미확인':''));
      const mark=element('span',undefined,'nx-admin-recent-dot');if(unread)mark.dataset.unread='true';
      const glyph=element('span',undefined,'nx-admin-event-glyph');glyph.append(icon(eventIcons[event.kind]));
      const content=element('span',undefined,'nx-admin-event-content'),title=element('strong',presentation.title,'nx-admin-event-description');
      if(unread)title.dataset.unread='true';
      const sub=element('small',eventKinds[event.kind]||'운영 알림','nx-admin-event-title');sub.dataset.kind=event.kind;
      if(event.kind==='feedback'&&presentation.author)sub.append(' · '+presentation.author);
      content.append(title,sub);
      if(event.kind==='deletion'){const result=event.deletionState||'unknown',state_=element('span',deletionLabels[result],'nx-admin-deletion-state');state_.dataset.result=result;sub.append(state_);}
      const time=element('time',formatDate(event.createdAt).slice(-5));if(Number.isFinite(when.getTime()))time.dateTime=when.toISOString();
      row.append(mark,glyph,content,time);if(row.dataset.link)row.append(icon('next'));entry.append(row);
      if(expanded){const detail=element('div',undefined,'nx-admin-detail');if(presentation.detail)detail.append(element('p',presentation.detail));detail.append(element('p',formatDate(event.createdAt,true),'nx-admin-muted'));entry.append(detail);}
      root.append(entry);
    }
  }
  async function loadEvents(page=listState('events').page,preserve=false){
    if(!token())return;
    const data=listState('events'),epoch=generation;
    const [scope,filter='all']=state.kind.split(':');
    data.page=page;data.q=get('nxAdminEventSearch').value.trim();data.filter=filter;data.loading=true;if(!preserve)state.openedEvent=null;
    const extra={scope},body=state.unreadOnly?{ids:[...state.unread]}:undefined;
    const serial=data.serial+1;if(!preserve)renderEvents();
    try{await fetchList('events',extra,body);}
    catch(error){if(active(epoch)&&data.serial===serial)note('nxAdminEventNote',error.message,'error');}
    finally{if(active(epoch)&&data.serial===serial){data.loading=false;renderEvents();}}
  }
  function openEvent(event){
    const focused=document.activeElement?.dataset.eventId===String(event.id);
    if(linkedKinds.has(event.kind)){state.unread.delete(event.id);pendingPush=event.id;pushSerial++;void revealPush();return;}
    if(!eventCanExpand(event)&&systemKinds.has(event.kind)){state.unread.delete(event.id);renderCounts();selectTab('checks',true);return;}
    state.unread.delete(event.id);state.openedEvent=state.openedEvent===event.id||!eventCanExpand(event)?null:event.id;
    renderCounts();renderEvents();if(focused){const row=get('nxAdminHistory').querySelector('[data-event-id="'+event.id+'"]');if(row){if(row.tagName!=='BUTTON')row.tabIndex=-1;row.focus({preventScroll:true});}}
    if(state.unreadOnly&&!state.openedEvent)void loadEvents();
  }
  // Operations management: records, deletion requests and feedback.
  function renderManagement(){
    for(const control of dialog.querySelectorAll('[data-management-tab]'))control.setAttribute('aria-pressed',String(control.dataset.managementTab===state.management));
    for(const pane of dialog.querySelectorAll('[data-management-pane]'))pane.hidden=pane.dataset.managementPane!==state.management;
    if(state.management==='records')renderModeration('records');else if(state.management==='deletions')renderRequests();else renderFeedback();
    renderPageHead();
  }
  function selectManagement(view,history){
    if(state.moderation.busy||busy||state.feedbackFocus?.busy)return;
    if(!['records','deletions','feedback'].includes(view))return;
    closeKindMenu();clearTimeout(searchTimer);state.management=view;state.decision=null;if(!state.historyRemoval?.committing)state.historyRemoval=null;
    if(history!==undefined){if(view==='records'){state.moderation.history=history;state.moderation.focus.records=null;}else if(view==='deletions')state.requestHistory=history;else{state.feedbackHistory=history;state.feedbackFocus=null;}}
    if(tab!=='records')selectTab('records',true);
    scroll.scrollTop=0;renderManagement();
    const key=listKey(view),data=listState(key);get({records:'nxRecordSearch',deletions:'nxRequestSearch',feedback:'nxFeedbackSearch'}[view]).elements.q.value=data.q;
    if(view==='records'&&state.moderation.focus.records||view==='feedback'&&state.feedbackFocus)return;
    void loadView(view,data.page);
  }
  function renderFeedback(){
    const data=listState(listKey('feedback')),focus=state.feedbackFocus,target=get('nxAdminFeedbackReview');
    renderListHeading('nxFeedbackHeading',state.feedbackHistory?'처리 이력':'접수 내역');historyToggle('nxFeedbackHistoryToggle',state.feedbackHistory,'접수 내역');
    renderListForm('feedback','nxFeedbackSearch',data);get('nxFeedbackHistoryToggle').closest('[data-management-pane]').dataset.focus=focus?'open':'';target.hidden=false;target.replaceChildren();renderHistoryTools('feedback',state.feedbackHistory&&!focus,data.loading);
    renderFeedbackRows(data,focus);
    if(focus){
      const event=focus.event,presentation=eventPresentation(event),toolbar=element('div',undefined,'nx-admin-line nx-admin-focus-bar'),actions=element('div',undefined,'nx-admin-actions nx-admin-focus-actions');
      toolbar.append(backControl(()=>{if(focus.confirm){focus.confirm=false;renderFeedback();}else{state.feedbackFocus=null;renderFeedback();scroll.scrollTop=focus.offset;}},focus.busy),actions);target.append(toolbar);
      if(!state.feedbackHistory){if(focus.confirm){actions.append(moderationButton('삭제 확정',()=>void processFeedback(focus),'nx-admin-control nx-admin-danger nx-admin-confirm-danger',focus.busy));target.append(element('p','접수 내역에서 제거하고 처리 이력에 보존합니다. 알림과 Discord 기록은 유지됩니다.','nx-admin-danger nx-admin-delete-warning'));}else actions.append(deleteButton(()=>{focus.confirm=true;renderFeedback();},focus.busy,'건의사항 삭제',true));}
      const chips=element('div',undefined,'nx-admin-chip-row'),category=[{unit:'유닛조합 관련',builder:'빌더 관련'}[event.category],{unitboard:'유닛도감',checklist:'체크리스트',builder:'빌더'}[event.view],event.version].filter(Boolean).join(' · ');
      const kind=element('span',category||'건의사항','nx-admin-tag');kind.dataset.kind='feedback';kind.prepend(icon('feedback'));chips.append(kind);
      const meta=[presentation.author||'작성자 기록 없음',presentation.handle,formatDate(event.createdAt,true)+' 접수',event.processedAt?'처리 '+formatDate(event.processedAt,true):''].filter(Boolean).join(' · ');
      target.append(chips,element('h2',presentation.title,'nx-admin-inspector-title'),element('small',meta),element('p',presentation.body||'입력 없음','nx-admin-inspector-body'));
      return;
    }
    target.append(emptyMessage('왼쪽에서 건의를 선택하세요.'));
  }
  function renderFeedbackRows(data,focus){
    const root=get('nxFeedbackRows');root.replaceChildren();renderPagination(get('nxFeedbackPages'),data,page=>void loadFeedback(page));
    if(!data.rows.length){root.append(emptyMessage(data.loading?'조회 중…':'표시할 건의사항이 없습니다.'));return;}
    numberHeader(root,'feedback','제목 · 작성자',state.feedbackHistory?'처리 시각':'접수 시각','관리');
    for(const [index,event] of data.rows.entries()){const item=eventPresentation(event),{row,head}=rowHeader(item.title,'',[item.author||'작성자 기록 없음',item.handle,formatDate(event.processedAt||event.createdAt)].filter(Boolean).join(' · ')),actions=element('div',undefined,'nx-admin-actions'),controls=element('div',undefined,'nx-admin-row-controls');const openItem=()=>{if(data.loading)return;state.feedbackFocus={event,offset:scroll.scrollTop};renderFeedback();};controls.append(rowIconButton('건의 보기','file-text',openItem,undefined,data.loading));row.classList.add('nx-admin-row-link');if(focus?.event.id===event.id)row.setAttribute('aria-current','true');row.addEventListener('click',e=>{if(!e.target.closest('button'))openItem();});if(state.feedbackHistory)controls.append(historyDeleteButton('feedback',{id:event.id},'건의 처리 이력 삭제',data.loading,item.author||item.title));actions.append(element('small',formatDate(event.processedAt||event.createdAt)),controls);head.append(actions);root.append(numberRow(row,data,index));}
  }
  async function loadFeedback(page=listState(listKey('feedback')).page,query){
    if(!token())return;const key=listKey('feedback'),data=listState(key),epoch=generation;
    if(query!==undefined)data.q=query;data.page=page;data.loading=true;const serial=data.serial+1;renderFeedback();
    try{await fetchList(key);}
    catch(error){if(active(epoch)&&data.serial===serial)note('nxFeedbackNote',error.message,'error');}
    finally{if(active(epoch)&&data.serial===serial){data.loading=false;if(listKey('feedback')===key)renderFeedback();}}
  }
  async function processFeedback(focus){
    if(focus.busy||!token())return;const epoch=generation;focus.busy=true;renderFeedback();
    try{const result=await api('feedback/'+focus.event.id+'/remove',{});if(!active(epoch))return;if(!result.ok)throw Error('처리 결과를 확인하지 못했습니다.');state.feedbackFocus=null;note('nxFeedbackNote','처리 이력으로 이동했습니다.','ok');await loadFeedback();}
    catch(error){if(active(epoch))note('nxFeedbackNote',error.message,'error');}
    finally{if(active(epoch)){focus.busy=false;renderFeedback();}}
  }
  function requestSummary(request) {
    const level=['tower','coral','aiur','xerus'].includes(request.category)?'층':'라운드';
    return [request.mode,request.difficulty,request.stage==null?'':request.stage+level].filter(Boolean).join(' · ')||'기존 상세 기록 없음';
  }
  function requestActions(request){
    const box=element('div',undefined,'nx-admin-actions nx-admin-request-actions');
    if(state.decision?.request.requestId===request.requestId){
      const decision=state.decision.decision;
      const confirm=moderationButton(decision==='approve'?'영구 삭제 확정':'반려 확정',()=>void resolveRequest(request,decision),'nx-admin-control '+(decision==='approve'?'nx-admin-success':'nx-admin-danger nx-admin-confirm-danger'),busy||listState('deletions').loading);
      confirm.prepend(icon(decision==='approve'?'check':'close'));
      box.append(moderationButton('취소',()=>{state.decision=null;renderRequests();},undefined,busy),confirm,
        element('p',decision==='approve'?'기록을 영구 삭제합니다.':'기록을 유지하고 삭제 요청을 닫습니다.'));
    }else{
      const select=decision=>{state.decision={request,decision};renderRequests();};
      const disabled=busy||listState('deletions').loading;
      const reject=rowIconButton('요청 반려','close',()=>select('reject'),'nx-admin-control nx-admin-danger',disabled,'반려');
      const approve=rowIconButton('삭제 승인','check',()=>select('approve'),'nx-admin-control nx-admin-success',disabled,'승인');
      box.append(reject,approve);
    }
    return box;
  }
  function renderRequests(){
    const key=listKey('deletions'),data=listState(key),root=get('nxAdminRequestRows');root.replaceChildren();
    renderListHeading('nxRequestHeading',state.requestHistory?'처리 이력':'승인 대기');historyToggle('nxRequestHistoryToggle',state.requestHistory,'승인 대기');renderListForm('deletions','nxRequestSearch',data);renderHistoryTools('deletions',state.requestHistory,data.loading||busy);
    if(!data.rows.length)root.append(emptyMessage(data.loading?'조회 중…':state.requestHistory?'처리 이력이 없습니다.':'승인 대기 중인 요청이 없습니다.'));
    if(data.rows.length)numberHeader(root,state.requestHistory?'request-history':'requests','요청 정보',state.requestHistory?'처리 시각':'요청 시각',...(state.requestHistory?['처리 상태','관리']:['관리']));
    for(const [index,request] of data.rows.entries()){
      const row=element('article',undefined,'nx-admin-request'),head=element('div',undefined,'nx-admin-request-main');
      const identity=element('div',undefined,'nx-admin-request-identity');identity.append(element('strong',request.player||'기록 없음','nx-admin-record-name'));if(request.playerHandle)identity.append(element('small',request.playerHandle));
      const info=element('div',undefined,'nx-admin-request-info');info.append(identity,element('p',requestSummary(request),'nx-admin-row-summary'));
      if(!state.requestHistory&&request.reason!==undefined)info.append(element('small','요청 사유 · '+(request.reason||'미입력'),'nx-admin-request-reason'));
      head.append(info,element('time',formatDate(request.processedAt||request.requestedAt)));row.append(head);
      if(state.requestHistory){const result=element('span',deletionLabels[request.outcome]||'상태 미확인','nx-admin-deletion-state');result.dataset.result=request.outcome;const actions=element('div',undefined,'nx-admin-request-history-actions');actions.append(result,historyDeleteButton('deletions',{id:request.requestId},'삭제 요청 처리 이력 삭제',data.loading||busy,request.player));row.append(actions);}
      else row.append(requestActions(request));root.append(numberRow(row,data,index));
    }
    renderPagination(get('nxAdminMoreRequests'),data,page=>void loadRequests(page));
  }
  async function loadRequests(page=listState(listKey('deletions')).page,query){
    if(!token()||busy)return;
    const key=listKey('deletions'),data=listState(key),epoch=generation;
    if(query!==undefined)data.q=query;data.page=page;data.loading=true;state.decision=null;const serial=data.serial+1;renderRequests();
    try{await fetchList(key);}
    catch(error){if(active(epoch)&&data.serial===serial)note('nxAdminRequestNote',error.message,'error');}
    finally{if(active(epoch)&&data.serial===serial){data.loading=false;if(listKey('deletions')===key)renderRequests();}}
  }
  async function resolveRequest(request,decision) {
    if(busy||listState('deletions').loading||!token()||!['approve','reject'].includes(decision)
      ||!listState('deletions').rows.some(r=>r.requestId===request.requestId))return;
    const epoch=generation;
    state.decision=null;setBusy(true);note('nxAdminRequestNote');
    try {
      const result=await api('deletions/'+request.id+'/'+decision,{requestId:request.requestId});
      if(!active(epoch))return;
      if(!result.ok)throw Error('처리 결과를 확인하지 못했습니다.');
      const data=listState('deletions');data.rows=data.rows.filter(r=>r.requestId!==request.requestId);
      note('nxAdminRequestNote',(decision==='approve'?'기록 영구 삭제 완료':'요청 반려 완료')+' · Discord 표시를 갱신합니다.','ok');
    }catch(error){
      if(active(epoch)){
        note('nxAdminRequestNote',[404,409].includes(error.status)?'이미 처리되었거나 취소된 요청입니다.':error.message,'error');
      }
    }finally{if(epoch===generation)setBusy(false);}
    if(active(epoch)){
      await loadRequests();
      if(active(epoch)){state.summaryAt=null;void refresh(false);}
    }
  }
  // System checks
  let copyTimer;
  const checkLabels={all:'전체 점검',d1:'D1',blizzard:'Blizzard',discord:'Discord',config:'CONFIG'};
  function renderChecks() {
    const results=[...state.checks.values()];
    get('nxAdminCheckTools').hidden=false;
    get('nxAdminCheckResults').hidden=!results.length&&!state.activeCheck;
    get('nxAdminOpenResults').hidden=true;renderServiceCards();
    const copy=dialog.querySelector('[data-admin-action="copy"]');
    clearTimeout(copyTimer);copy.disabled=Boolean(state.activeCheck)||!results.length;copy.querySelector('span').textContent='결과 복사';copy.classList.remove('is-copied');
    const log=get('adminLog');
    if(state.activeCheck){
      log.replaceChildren(element('p',`${checkLabels[state.activeCheck]||'시스템'} 진행 중`,'nx-admin-muted nx-admin-check-progress'));
      return;
    }
    if(!results.length){
      log.replaceChildren();
      return;
    }
    log.replaceChildren(...results.map(result=>{
      const row=element('article'),header=element('div',undefined,'nx-admin-result-columns');
      header.append(element('strong',checkLabels[result.name]||result.name),element('small',String(result.ms)+'ms'),statusText(result.ok?'ok':'error'));
      row.append(header);
      const detail=detailText(result.detail),body=element('div',undefined,'nx-admin-check-detail');
      const item=(label,value,description='')=>{
        const line=element('div',undefined,'nx-admin-check-item');line.append(element('span',label),value);
        if(description)line.append(element('small',description,'nx-admin-check-description'));return line;
      };
      const d1=detail.match(/^필수 테이블 확인 · 기록 (\d+) · 대기 (\d+)$/);
      if(result.name==='d1'&&result.ok&&d1){
        body.append(item('필수 테이블',statusText('ok')),item('전체 기록',element('span',d1[1])),item('승인 대기',element('span',d1[2])));
      }else if(result.name==='blizzard'&&result.ok&&detail==='OAuth 발급 및 프로필 조회 확인'){
        for(const label of ['OAuth 발급','프로필 조회'])body.append(item(label,statusText('ok')));
      }else if(['discord','config'].includes(result.name)&&detail.includes(': ')){
        const success=result.name==='discord'?'접근·전송·기록 읽기 권한 확인':'설정 확인';
        const entries=detail.split(' / ').map(part=>{const index=part.indexOf(': ');return index<0?null:[part.slice(0,index),part.slice(index+2)];});
        if(entries.every(Boolean)&&entries.every(([name])=>result.name==='discord'?['삭제관리','삭제 관리','건의 사항','건의사항','기록관리','기록 관리','시스템','이용 제한'].includes(name):/^[A-Z_]+$/.test(name))){
          const make=([name,message])=>item(name,statusText(message===success?'ok':'error'),message===success?'':message);
          if(result.name==='discord'){
            body.append(...entries.map(make));if(entries.some(([,message])=>message===success))body.append(element('small',success));
          }else{
            const groups=[['관리자 인증',/^HOF_/],['Discord 설정',/^DISCORD_/],['Blizzard 설정',/^BLIZZARD_/],['비상 인증',/^EMERGENCY_/]];
            for(const [label,pattern] of groups){
              const members=entries.filter(([name])=>pattern.test(name));if(!members.length)continue;
              const group=element('details',undefined,'nx-admin-check-group'),summary=element('summary');
              summary.append(element('span',label),statusText(members.every(([,message])=>message===success)?'ok':'error'),icon('chevron'));group.append(summary,...members.map(make));group.open=members.some(([,message])=>message!==success);body.append(group);
            }
            body.append(...entries.filter(([name])=>!groups.some(([,pattern])=>pattern.test(name))).map(make));
          }
        }else body.append(element('p',detail));
      }else body.append(element('p',detail));
      row.append(body);return row;
    }));
  }
  function renderServiceCards(){
    const root=get('nxAdminServiceCards'),checkOf={D1:'d1',Blizzard:'blizzard',Discord:'discord'};
    const statuses=state.statuses.length?state.statuses:services.map(name=>({name,state:'unknown',detail:'미점검'}));
    const cards=statuses.filter(item=>item.name!=='비상 인증').map(item=>({title:item.displayName||(item.name==='Worker'?'NEXUS API':item.name),icon:serviceIcons[item.name],state:item.state,detail:discordSummary(item)||detailText(item.detail),check:checkOf[item.name]}));
    cards.push({title:'설정',icon:'settings',state:state.checks.get('config')?(state.checks.get('config').ok?'ok':'error'):'unknown',detail:state.checks.get('config')?'최근 점검 '+state.checks.get('config').ms+'ms':'환경 변수 점검',check:'config'});
    root.replaceChildren(...cards.map(card=>{
      const box=element('article',undefined,'nx-admin-service-card'),head=element('div',undefined,'nx-admin-service-card-head'),glyph=element('span',undefined,'nx-admin-event-glyph'),text=element('div');
      glyph.append(icon(card.icon));const detail=element('small',card.detail.replaceAll(' / ',' · '));detail.title=detail.textContent;text.append(element('strong',card.title),detail);head.append(glyph,text,statusText(card.state));
      const foot=element('div',undefined,'nx-admin-service-card-foot');foot.append(element('small',state.statusAt?formatDate(state.statusAt).slice(-5)+' 확인':'미확인'));
      if(card.check){const run=button('점검',()=>{},'nx-admin-control');run.dataset.adminCheck=card.check;run.prepend(icon('activity'));run.disabled=Boolean(state.activeCheck);foot.append(run);}
      box.append(head,foot);return box;
    }));
  }
  function renderEmergency() {
    const emergency=state.statuses.find(s=>s.name==='비상 인증');
    get('nxAdminEmergencyState').replaceChildren(statusText(emergency?.state||'unknown'));
    get('nxAdminEmergencyDetail').textContent=emergency?.detail||'현재 상태 미확인';
  }
  function moderationState() {
    return {history:false, mode:'release', focus:{},
      verified:null, unit:'days', busy:false, queued:null, ips:new Set(), ipOpen:new Set(), ipData:null, ipQuery:null, ipConfirm:''};
  }
  function resetModeration() {
    for(const id of ['nxRecordSearch','nxRestrictionSearch','nxRestrictionForm','nxRequestSearch','nxFeedbackSearch'])get(id).reset();
    for(const key of moderationTabs){note(moderationViews[key][1]);renderModeration(key);}
  }
  function moderationButton(title,action,style='nx-admin-control',disabled=false) {
    const control=button(title,action,style);
    control.disabled=disabled;
    const glyph={'해제':'unlock','해제 확정':'unlock','제한 해제 확정':'unlock','제한 등록 확정':'lock','취소':'close','삭제 확정':'check','전체 삭제 확정':'check'}[title];
    if(glyph)control.prepend(icon(glyph));
    return control;
  }
  function rowIconButton(title,glyph,action,style='nx-admin-control',disabled=false,touchLabel=''){
    const control=moderationButton('',action,style+' nx-admin-row-icon',disabled);
    control.setAttribute('aria-label',title);
    control.dataset.adminTooltip=title;
    control.append(icon(glyph));
    if(touchLabel)control.append(element('span',touchLabel,'nx-admin-touch-label'));
    return control;
  }
  function rowHeader(title,handle,meta) {
    const row=element('article',undefined,'nx-admin-management-row');
    const head=element('div',undefined,'nx-admin-line');
    const text=element('div'), name=element('strong',title,'nx-admin-record-name');
    text.append(name);
    if(handle)text.append(element('small',handle,'nx-admin-player-handle'));
    if(meta)text.append(element('p',meta,'nx-admin-muted nx-admin-row-summary'));
    head.append(text);row.append(head);
    return {row,head};
  }
  function recordSummary(record) {
    return [record.mode,record.difficulty,record.penance,record.stage].filter(value=>value!==null&&value!==undefined&&value!=='').join(' · ');
  }
  function recordColumns(record) {
    const report=window.NexusRecordReport,floor=report.FLOOR_TIERS[record.category],has=value=>value!==null&&value!==undefined&&value!=='';
    const category=new Map(categoryOptions).get(record.category)||record.mode||'';
    const progress=[!floor&&has(record.penance)?record.penance+' 고행':'',has(record.stage)?record.stage+(Number.isFinite(Number(record.stage))?report.stageUnit(record.category):''):''].filter(Boolean).join(' · ');
    const cells=[category,record.difficulty||'',progress].map(value=>element('span',value||'—','nx-admin-record-cell'));
    if(record.difficulty){const tag=element('span',record.difficulty,'nx-admin-tag');if(/very hard|hall of fame|brutal|hell|명예/i.test(record.difficulty))tag.dataset.tone='gold';cells[1].replaceChildren(tag);}
    return cells;
  }
  function renderManagedRecord(record,current) {
    const {row,head}=rowHeader(record.player,record.playerHandle,recordSummary(record));
    const actions=element('div',undefined,'nx-admin-actions');
    if(!current.history)head.append(...recordColumns(record));
    actions.append(element('small',formatDate(record.createdAt)));
    if(current.history){
      actions.append(historyDeleteButton('records',{id:record.id},'기록 삭제 이력 삭제',current.busy,record.player));
      row.append(element('p',(record.removalType==='approve'?'삭제 요청 승인':'관리자 직접 삭제')+' · 삭제 사유　'+(record.removalReason||'입력 없음'),'nx-admin-muted'));
    }else {
      const controls=element('div',undefined,'nx-admin-row-controls'),open=moderationButton('리포트',()=>void openManagedRecord(record.id),'nx-admin-link',current.busy);
      open.append(icon('next'));open.setAttribute('aria-label',record.player+' 기록 리포트 열기');controls.append(open);
      row.classList.add('nx-admin-row-link');row.addEventListener('click',event=>{if(!event.target.closest('button')&&!current.busy)void openManagedRecord(record.id);});
      actions.append(controls);
    }
    head.append(actions);
    return row;
  }
  function deleteButton(action,disabled,label='기록 삭제',showText=false) {
    const control=moderationButton(showText?'삭제':'',action,'nx-admin-control nx-admin-danger'+(showText?'':' nx-admin-row-icon'),disabled);
    control.setAttribute('aria-label',label);control.dataset.adminTooltip=label;control.prepend(icon('deletion'));
    return control;
  }
  function targetIdentity(entry) {
    const identity=element('div',undefined,'nx-admin-target');
    identity.append(element('strong',entry.player),element('small',entry.handle||entry.playerHandle||''));
    if(entry.isTest||entry.handle==='TEST')identity.append(element('small','테스트 핸들','nx-admin-test-badge'));
    return identity;
  }
  function reasonField(label,value,onInput) {
    const field=element('label',undefined,'nx-admin-reason');
    const input=element('input');
    input.maxLength=250;input.value=value||'';input.setAttribute('aria-label',label);
    input.addEventListener('input',()=>onInput(input.value));
    field.append(element('span',label),input);
    return field;
  }
  function changeFocus(key,focus,offset=0) {
    state.moderation.focus[key]=focus;
    note(moderationViews[key][1]);renderModeration(key);
    if(tab===key)scroll.scrollTop=offset;
  }
  function backControl(fn,disabled) {
    const control=moderationButton('뒤로',fn,'nx-admin-control',disabled);control.prepend(icon('back'));return control;
  }
  function renderRecordFocus(target,focus,current) {
    const row=element('div',undefined,'nx-admin-line nx-admin-focus-bar');
    const entry=focus.entry, actions=element('div',undefined,'nx-admin-actions nx-admin-focus-actions');
    const goBack=()=>{
      if(focus.type==='delete'&&!focus.done&&focus.fromDetail)changeFocus('records',{...focus,type:'detail',reason:''});
      else changeFocus('records',null,focus.offset);
    };
    const back=backControl(goBack,current.busy);back.lastChild.textContent='기록 관리';
    const rows=listState(listKey('records')).rows,index=rows.findIndex(item=>item.id===entry.id);
    for(const [label,glyph,offset] of [['이전 기록','previous',-1],['다음 기록','next',1]]){
      const neighbor=index<0?null:rows[index+offset],step=rowIconButton(label,glyph,()=>void openManagedRecord(neighbor.id),undefined,current.busy||!neighbor||focus.type!=='detail');actions.append(step);
    }
    row.append(back,actions);
    const meta=element('div',undefined,'nx-admin-chip-row nx-admin-focus-meta');
    meta.append(element('span','등록 '+formatDate(entry.createdAt,true),'nx-admin-tag'));
    const request=element('span',entry.deleteRequestId?'삭제 요청 있음':'삭제 요청 없음','nx-admin-tag');request.dataset.tone=entry.deleteRequestId?'gold':'green';meta.append(request);
    target.append(row,meta);
    if(focus.type==='detail'){
      if(entry.deleteRequestId)actions.append(moderationButton('삭제 요청 열기',()=>selectManagement('deletions',false)));
      else actions.append(deleteButton(()=>changeFocus('records',{...focus,type:'delete',fromDetail:true}),current.busy,'기록 삭제',true));
    }else if(focus.done){
      target.append(element('p',focus.done,'nx-admin-note'));
    }else{
      const commit=moderationButton('삭제 확정',()=>void mutateModeration('records','records/'+entry.id+'/remove',
        {reason:focus.reason?.trim()||''},focus),'nx-admin-control nx-admin-danger nx-admin-confirm-danger',current.busy);
      commit.setAttribute('aria-label','기록 삭제 확정');
      actions.append(commit);
      const review=element('div',undefined,'nx-admin-record-delete');
      target.append(element('p','삭제하면 기록을 복구할 수 없습니다.','nx-admin-danger nx-admin-delete-warning'));
      review.append(reasonField('삭제 사유',focus.reason,value=>{focus.reason=value;}));
      target.append(review);
    }
    const report=element('div',undefined,'nx-admin-report');
    report.innerHTML=window.NexusRecordReport.detail(entry);target.append(report);
  }
  function restrictionStatus(entry) {
    if(entry.releasedAt)return '해제';
    return entry.endsAt===null||entry.endsAt>Date.now()?'제한 중':'만료';
  }
  function renderRestriction(entry,current,history=false) {
    const {row,head}=rowHeader(entry.player,entry.handle);
    const focus=current.focus.restrictions, inline=['release','reason'].includes(focus?.type)&&focus.inline, selected=inline&&focus.entry.id===entry.id, editing=selected&&focus.type==='reason';
    if(entry.handle==='TEST')head.firstElementChild.querySelector('.nx-admin-record-name').append(element('small','테스트','nx-admin-test-label'));
    const actions=element('div',undefined,'nx-admin-actions'),summary=element('div',undefined,'nx-admin-restriction-summary');
    const status=restrictionStatus(entry),tag=element('span',status,'nx-admin-tag');tag.dataset.tone={'제한 중':'red','해제':'green'}[status]||'';
    const period=entry.endsAt===null?'영구':Math.max(1,Math.floor((entry.endsAt-entry.createdAt)/86400000))+'일 · '+formatDate(entry.releasedAt||entry.endsAt).slice(3,8)+(entry.releasedAt?' 해제':status==='만료'?' 만료':' 만료 예정');
    const statusCell=element('span',undefined,'nx-admin-record-cell');statusCell.append(tag);head.append(statusCell,element('span',history?(entry.reason||'사유 없음'):period,'nx-admin-record-cell nx-admin-muted'));
    summary.append(element('small',fmt.format(entry.attemptCount||1)+'회'+(entry.ips?.length?' · IP '+entry.ips.length+'개':'')));
    if(entry.autoId)head.firstElementChild.querySelector('.nx-admin-record-name')?.append(element('small','자동','nx-admin-test-label nx-admin-auto-label'));
    actions.append(summary);
    if(history){
      const activeRestriction=status==='제한 중',controls=element('div',undefined,'nx-admin-row-controls');
      const open=rowIconButton(entry.player+' 이력 보기','file-text',()=>void openRestrictionHistory(entry),undefined,current.busy);open.classList.add('nx-admin-history-open');controls.append(open);
      if(activeRestriction)controls.append(rowIconButton('해제','unlock',()=>void releaseFromHistory(entry),'nx-admin-control nx-admin-success',current.busy));
      else controls.append(rowIconButton('재등록','lock',()=>{
        get('nxRestrictionForm').reset();get('nxRestrictionHandle').value=entry.handle;current.unit='days';current.verified=null;current.ips=new Set();current.ipOpen=new Set();
        selectRestrictionTab('register',true);
      },'nx-admin-control nx-admin-warn',current.busy));
      controls.append(historyDeleteButton('restrictions',{handle:entry.handle},'이용자 전체 이력 삭제',current.busy||activeRestriction,entry.player+' · '+entry.handle));actions.append(controls);head.append(actions);
    }else {
      const controls=element('div',undefined,'nx-admin-row-controls');
      if(editing){
        const save=moderationButton('저장',()=>{const reason=focus.reason?.trim()||'';if(reason.length>20){note('nxRestrictionNote','제한 사유는 20자 이내로 입력해 주세요.');return;}void mutateModeration('restrictions','restrictions/'+entry.id+'/reason',{reason},focus);},'nx-admin-control nx-admin-success',current.busy);
        save.setAttribute('aria-label','제한 사유 저장');
        controls.append(moderationButton('취소',()=>changeFocus('restrictions',null,scroll.scrollTop),undefined,current.busy),save);
      }else if(selected){
        const commit=moderationButton('해제 확정',()=>void mutateModeration('restrictions','restrictions/'+entry.id+'/release',{reason:focus.reason?.trim()||''},focus),'nx-admin-control nx-admin-success',current.busy);
        commit.setAttribute('aria-label','제한 해제 확정');
        controls.append(moderationButton('취소',()=>changeFocus('restrictions',null,scroll.scrollTop),undefined,current.busy),commit);
      }else controls.append(rowIconButton('기록 보기','file-text',()=>changeFocus('restrictions',{type:'detail',entry,offset:scroll.scrollTop}),undefined,current.busy||inline),rowIconButton('사유 수정','pencil',()=>changeFocus('restrictions',{type:'reason',entry,inline:true,reason:entry.reason||'',offset:scroll.scrollTop},scroll.scrollTop),undefined,current.busy||inline),rowIconButton('해제','unlock',()=>changeFocus('restrictions',{type:'release',entry,inline:true,offset:scroll.scrollTop},scroll.scrollTop),'nx-admin-control nx-admin-success',current.busy||inline));
      actions.append(controls);head.append(actions);
    }
    if(selected){
      row.classList.add('nx-admin-release-open');
      const field=reasonField(editing?'제한 사유 (20자 이내)':'해제 사유 (선택)',focus.reason,value=>{focus.reason=value;});if(editing)field.querySelector('input').maxLength=20;
      row.append(restrictionDetails(entry,false),field);
    }
    for(const control of actions.querySelectorAll('.nx-admin-row-icon[aria-label=해제],.nx-admin-row-icon[aria-label=재등록]')){
      control.append(element('span',control.getAttribute('aria-label'),'nx-admin-touch-label'));
    }
    return row;
  }
  async function releaseFromHistory(entry){
    const current=state.moderation;
    if(current.busy||!token())return;
    current.mode='release';current.focus.restrictions=null;closeKindMenu();clearTimeout(searchTimer);
    const data=listState('restrictions');data.filter='all';data.q=entry.handle;data.page=1;get('nxRestrictionSearch').elements.q.value=entry.handle;
    invalidateLists();
    await useModeration('restrictions',async(c,epoch)=>{
      await fetchModeration('restrictions',epoch);
      if(!active(epoch)||tab!=='restrictions'||c.mode!=='release')return;
      const target=data.rows.find(row=>row.id===entry.id&&row.handle===entry.handle&&restrictionStatus(row)==='제한 중');
      if(!target){note('nxRestrictionNote','현재 적용 중인 제한이 없습니다.','warn');return;}
      changeFocus('restrictions',{type:'release',entry:target,inline:true,offset:0},0);
      get('nxRestrictionRows').querySelector('.nx-admin-release-open')?.scrollIntoView({block:'nearest'});
    });
  }
  function detailList(fields,style='nx-admin-restriction-detail') {
    const details=element('dl',undefined,style);
    for(const [label,value] of fields)details.append(element('dt',label),element('dd',value));
    return details;
  }
  function restrictionPeriod(entry,status) {
    if(entry.endsAt===null)return [['제한 기간','영구']];
    return [['제한 기간',Math.max(1,Math.floor((entry.endsAt-entry.createdAt)/86400000))+'일'],
      [status==='만료'?'만료 일시':'만료 예정',formatDate(entry.endsAt,true)]];
  }
  function restrictionDetails(entry,includeStatus=true,status=restrictionStatus(entry)) {
    return detailList([['등록 번호','#'+entry.id],...(includeStatus?[['현재 상태',status]]:[]),
      ...restrictionPeriod(entry,status),['등록 일시',formatDate(entry.createdAt,true)],['등록 사유',entry.reason||'입력 없음'],
      ...(entry.releasedAt?[['해제 일시',formatDate(entry.releasedAt,true)],['해제 사유',entry.releaseReason||'입력 없음']]:[]),
      ...(entry.ips?.length?[['정지 IP',entry.ips.join(', ')]]:[]),...(entry.autoId?[['자동 제한','#'+entry.autoId+' · IP·자동 탭에서 해제']]:[]),
      ...(entry.attempts?.length?[['우회 시도',entry.attempts.map(item=>(item.player||'-')+' · '+item.handle).join(', ')]]:[])]);
  }
  function renderRestrictionFocus(target,focus,current) {
    const goBack=()=>changeFocus('restrictions',null,focus.offset);
    const cancel=()=>{
      if(focus.type==='release'&&focus.fromDetail&&!focus.done)changeFocus('restrictions',{...focus,type:'detail',reason:''});
      else goBack();
    };
    const bar=element('div',undefined,'nx-admin-line nx-admin-focus-bar'), controls=element('div',undefined,'nx-admin-actions nx-admin-focus-actions');
    bar.append(backControl(cancel,current.busy),controls);
    target.append(bar,targetIdentity(focus.entry));
    if(focus.type==='history'){
      target.append(element('h3','처리 이력 · 누적 '+fmt.format(focus.entry.attemptCount??focus.rows.length)+'회'));
      if(focus.done)target.append(element('p',focus.done,'nx-admin-note'));
      if(focus.rows.length)numberHeader(target,'restriction-entries','제한 정보','상태','관리');
      for(const [index,entry] of focus.rows.entries()){
        const status=restrictionStatus(entry),{row,head}=rowHeader('#'+entry.id,'');
        const actions=element('div',undefined,'nx-admin-actions');
        actions.append(element('small',status,status==='제한 중'?'nx-admin-restriction-active':undefined));
        if(status!=='제한 중'){
          const buttons=element('div',undefined,'nx-admin-row-controls');
          if(focus.removeId===entry.id)buttons.append(moderationButton('취소',()=>{focus.removeId=null;renderModeration('restrictions');},undefined,current.busy),moderationButton('삭제 확정',()=>void removeRestrictionHistory(focus,entry),'nx-admin-control nx-admin-danger nx-admin-confirm-danger',current.busy));
          else buttons.append(deleteButton(()=>{focus.removeId=entry.id;renderModeration('restrictions');},current.busy,'처리 이력 삭제'));
          actions.append(buttons);
        }
        head.append(actions);
        if(focus.removeId===entry.id)row.append(element('p','삭제하면 복구할 수 없으며 누적 횟수가 감소합니다.','nx-admin-danger nx-admin-delete-warning'));
        row.append(detailList([...restrictionPeriod(entry,status),['등록 일시',formatDate(entry.createdAt,true)],['등록 사유',entry.reason||'입력 없음'],
          ...(entry.releasedAt?[['해제 일시',formatDate(entry.releasedAt,true)],['해제 사유',entry.releaseReason||'입력 없음']]:[])],'nx-admin-restriction-meta'));
        target.append(numberRow(row,listState('restriction-entries'),index));
      }
      renderPagination(get('nxRestrictionEntryPages'),listState('restriction-entries'),page=>void openRestrictionHistory(focus.entry,focus,page));
      return;
    }
    if(focus.type==='detail'){
      const entry=focus.entry;
      target.append(element('h3','제한 상세 · 누적 '+fmt.format(entry.attemptCount||1)+'회'));
      target.append(restrictionDetails(entry));
      controls.append(moderationButton('해제',()=>changeFocus('restrictions',{...focus,type:'release',fromDetail:true}),'nx-admin-control nx-admin-success',current.busy));
      return;
    }
    if(focus.type==='register'){
      target.append(element('h3','최종 등록 정보'),detailList([['정지 핸들',focus.entry.player+' · '+focus.entry.handle],['정지 IP',focus.ips.length?focus.ips.join(', ')+(focus.shared?' · 함께 쓴 '+focus.shared+'명도 막힘':''):'없음'],['제한 기간',focus.period],['등록 사유',focus.reason||'입력 없음']]));
      if(!focus.done)controls.append(moderationButton('제한 등록 확정',()=>void mutateModeration('restrictions','restrictions',
        {handle:focus.entry.handle,player:focus.entry.player,unit:focus.unit,amount:focus.amount,reason:focus.reason,ips:focus.ips},focus),
        'nx-admin-control nx-admin-danger',current.busy));
    }else{
      target.append(element('h3','제한 상세 · 누적 '+fmt.format(focus.entry.attemptCount||1)+'회'),restrictionDetails(focus.entry,true,focus.done?'해제':restrictionStatus(focus.entry)));
      if(!focus.done){
        target.append(reasonField('해제 사유 (선택)',focus.reason,value=>{focus.reason=value;}));
        controls.append(moderationButton('제한 해제 확정',()=>void mutateModeration('restrictions',
          'restrictions/'+focus.entry.id+'/release',{reason:focus.reason?.trim()||''},focus),'nx-admin-control nx-admin-success',current.busy));
      }else target.append(element('p','해제 사유 · '+(focus.reason?.trim()||'미입력')));
    }
    if(focus.done)target.append(element('p',focus.done,'nx-admin-note'));
  }
  function renderModeration(key) {
    const current=state.moderation, focus=current.focus[key], records=key==='records';
    const inline=!records&&['release','reason'].includes(focus?.type)&&focus.inline, fullFocus=Boolean(focus)&&!inline;
    const [rows,,more]=moderationViews[key], root=get(rows);
    if(!records)get('nxRestrictionEntryPages').hidden=true;
    const target=get(records?'nxRecordFocus':'nxRestrictionFocus');
    target.replaceChildren();target.hidden=!fullFocus;
    const data=listState(listKey(key));
    renderPagination(get(more),data,page=>void loadModeration(key,page));
    if(focus)get(more).hidden=true;
    if(records){
      renderListHeading('nxRecordHeading',current.history?'기록 삭제 이력':'전체 기록');historyToggle('nxRecordHistoryToggle',current.history,'전체 기록');
      get('nxRecordHistoryToggle').closest('.nx-admin-list-toolbar').hidden=Boolean(focus);get('nxRecordHistoryToggle').disabled=current.busy;renderListForm('records','nxRecordSearch',data);
      renderHistoryTools('records',current.history&&!focus,current.busy);get('nxRecordSearch').hidden=Boolean(focus);
      get('nxRecordListing').hidden=Boolean(focus);
      if(focus)renderRecordFocus(target,focus,current);
    }else{
      const register=current.mode==='register',release=current.mode==='release',ipMode=current.mode==='ip';
      renderListHeading('nxRestrictionHeading',register?'이용 제한 등록':release?'현재 이용 제한':ipMode?'IP · 자동 제한':'처리 이력');restrictionToggle(current.mode);
      get('nxRestrictionHistoryToggle').closest('.nx-admin-list-toolbar').hidden=Boolean(focus);get('nxRestrictionHistoryToggle').disabled=current.busy;renderListForm('restrictions','nxRestrictionSearch',data);
      renderHistoryTools('restrictions',current.mode==='history'&&!focus,current.busy);get('nxRestrictionForm').hidden=!register||fullFocus;
      get('nxRestrictionListing').hidden=register||ipMode||fullFocus;
      get('nxRestrictionIpPane').hidden=!ipMode;if(ipMode)renderIpPane(current);
      get('nxRestrictionSearch').hidden=Boolean(focus);
      for(const control of dialog.querySelectorAll('#nxRestrictionForm input,#nxRestrictionForm button,#nxRestrictionSearch button'))control.disabled=Boolean(inline)||current.busy;
      get('nxRestrictionSearch').elements.q.disabled=Boolean(inline); // Keep focus and the soft keyboard while results load.
      const player=current.verified;
      get('nxRestrictionFields').hidden=!player;
      get('nxRestrictionIdentity').replaceChildren(...(player?[targetIdentity(player)]:[]));
      renderIpPicks(player,current,Boolean(inline));
      get('nxRestrictionAmount').disabled=Boolean(inline)||current.busy||current.unit==='permanent';
      for(const control of dialog.querySelectorAll('[data-restriction-unit]'))
        control.setAttribute('aria-pressed',String(control.dataset.restrictionUnit===current.unit));
      if(fullFocus)renderRestrictionFocus(target,focus,current);
      get('nxRestrictionReview').disabled=current.busy||!player||Boolean(inline);
    }
    if(!authToken||fullFocus){root.replaceChildren();return;}
    if(!records&&current.mode==='ip'){root.replaceChildren();return;}
    const entries=data.rows;
    const history=!records&&current.mode==='history';
    if(!entries.length){
      root.replaceChildren(emptyMessage(current.busy?'조회 중…':records?'표시할 기록이 없습니다.':
        history?'이용 제한 이력이 없습니다.':'현재 적용 중인 제한이 없습니다.'));
    }else {root.replaceChildren();if(records)numberHeader(root,current.history?'record-history':'records',current.history?'기록 정보':['유저','분류','난이도','진행'],current.history?'삭제 시각':'등록 시각','관리');else numberHeader(root,history?'restriction-history':'restrictions',['유저','상태',history?'최근 사유':'기간'],'누적','관리');root.append(...entries.map((entry,index)=>numberRow(records?renderManagedRecord(entry,current):renderRestriction(entry,current,history),data,index)));}
  }
  async function useModeration(key,work) {
    const current=state.moderation,epoch=generation;
    if(current.busy||!token())return;
    current.busy=true;note(moderationViews[key][1]);renderModeration(key);
    try{await work(current,epoch);}
    catch(error){if(active(epoch))note(moderationViews[key][1],error.message,'error');}
    finally{
      if(epoch===generation){
        current.busy=false;renderModeration(key);
        const queued=current.queued;current.queued=null;
        if(queued&&tab===queued.key&&(queued.key!=='records'||state.management==='records'))void loadModeration(queued.key,queued.page,queued.query);
      }
    }
  }
  async function fetchModeration(key,epoch){
    const list=listKey(key),data=listState(list);data.loading=true;
    try{await fetchList(list);}
    finally{if(active(epoch))data.loading=false;}
  }
  async function loadModeration(key,page=listState(listKey(key)).page,newQuery){
    const current=state.moderation;
    if(current.focus[key])return;
    if(current.busy){current.queued={key,page,query:newQuery};return;}
    const data=listState(listKey(key));data.page=page;if(newQuery!==undefined)data.q=newQuery;
    await useModeration(key,async(_,epoch)=>{await fetchModeration(key,epoch);});
  }
  async function openManagedRecord(id,remove=false) {
    const offset=scroll.scrollTop;
    await useModeration('records',async (_,epoch)=>{
      if(!idPattern.test(id))return;
      const entry=await api('records/'+id);
      if(active(epoch))changeFocus('records',{type:remove&&!entry.deleteRequestId?'delete':'detail',entry,offset});
    });
  }
  async function openRestrictionHistory(entry,focus,page=1){
    const offset=focus?.offset??scroll.scrollTop;
    await useModeration('restrictions',async (_,epoch)=>{
      if(!focus)state.lists['restriction-entries']=undefined;
      const data=listState('restriction-entries');data.page=page;data.loading=true;
      try{await fetchList('restriction-entries',{handle:entry.handle});
        if(active(epoch))changeFocus('restrictions',{type:'history',entry:focus?.entry||entry,rows:data.rows,offset,done:focus?.done},focus?scroll.scrollTop:0);
      }finally{if(active(epoch))data.loading=false;}
    });
  }
  async function removeRestrictionHistory(focus,entry){
    if(restrictionStatus(entry)==='제한 중'||focus.removeId!==entry.id)return;
    await useModeration('restrictions',async(_,epoch)=>{
      const result=await api('restrictions/'+entry.id+'/remove',{});
      if(!active(epoch))return;if(!result.ok)throw Error('삭제 결과를 확인하지 못했습니다.');
      focus.removeId=null;focus.rows=focus.rows.filter(row=>row.id!==entry.id);focus.done=result.message||'처리 이력을 삭제했습니다.';
      await fetchModeration('restrictions',epoch);
      const data=listState('restriction-entries');await fetchList('restriction-entries',{handle:entry.handle});if(!active(epoch))return;
      focus.rows=data.rows;
      if(focus.rows.length)focus.entry=listState('restriction-history').rows.find(row=>row.handle===entry.handle)||{...focus.entry,attemptCount:data.total};else{changeFocus('restrictions',null,focus.offset);note('nxRestrictionNote',focus.done,'ok');}
    });
  }
  async function lookupRestriction() {
    await useModeration('restrictions',async (current,epoch)=>{
      const input=get('nxRestrictionHandle'),handle=input.value.trim();
      if(!handle){input.focus();return;}
      current.verified=null;renderModeration('restrictions');
      const response=await api('restrictions/lookup',{handle});
      if(active(epoch)&&input.value.trim()===handle){current.verified=response;current.ips=new Set(response.ips?.length?[response.ips[0].ip]:[]);current.ipOpen=new Set();}
    });
  }
  function reviewRegistration() {
    const current=state.moderation,{unit,verified:entry}=current;
    if(!entry)return;
    const value=get('nxRestrictionAmount').value.trim(),amount=Number(value);
    if(unit!=='permanent'&&(!/^\d+$/.test(value)||amount<1||amount>({days:3650,months:120,years:10}[unit]||0))){
      note('nxRestrictionNote','지원하는 제한 기간을 선택해 주세요.');get('nxRestrictionAmount').focus();return;
    }
    const reason=get('nxRestrictionReason').value.trim();
    if(reason.length>20){note('nxRestrictionNote','등록 사유는 20자 이내로 입력해 주세요.');get('nxRestrictionReason').focus();return;}
    const period=unit==='permanent'?'영구':amount+({days:'일',months:'개월',years:'년'}[unit]);
    const ips=(entry.ips||[]).filter(item=>current.ips.has(item.ip)),shared=new Set(ips.flatMap(item=>(item.others||[]).map(other=>other.handle))).size;
    changeFocus('restrictions',{type:'register',entry,unit,amount,period,reason,ips:ips.map(item=>item.ip),shared});
  }
  function ipWhen(value){return Number.isFinite(Number(value))&&value?formatDate(Number(value)).slice(3):'';}
  function renderIpPicks(player,current,locked){
    const root=get('nxRestrictionIps'),ips=player?.ips||[];
    root.hidden=!player||player.isTest===true;root.replaceChildren();if(root.hidden)return;
    const label=element('p',undefined,'nx-admin-ip-picks-title');label.append(element('b',player.player),'이 사용한 IP · 체크한 IP를 함께 정지합니다');root.append(label);
    if(!ips.length){root.append(element('p','최근 90일 동안 기록된 IP가 없습니다.','nx-admin-muted'));return;}
    const list=element('div',undefined,'nx-admin-ip-list');
    for(const item of ips){
      const row=element('div',undefined,'nx-admin-ip-row'),check=element('input');check.type='checkbox';check.checked=current.ips.has(item.ip);check.disabled=locked||current.busy;
      check.setAttribute('aria-label',item.ip+' 정지');check.addEventListener('change',()=>{if(check.checked)current.ips.add(item.ip);else current.ips.delete(item.ip);renderModeration('restrictions');});
      const text=element('label',undefined,'nx-admin-ip-text');text.append(element('strong',item.ip),element('small',player.player+' '+fmt.format(item.hits||0)+'회 · 최근 '+ipWhen(item.lastAt)));text.prepend(check);
      const others=item.others||[],open=current.ipOpen.has(item.ip);
      let tag;
      if(others.length){tag=button('함께 쓴 플레이어 '+others.length+'명 '+(open?'▴':'▾'),()=>{if(open)current.ipOpen.delete(item.ip);else current.ipOpen.add(item.ip);renderModeration('restrictions');},'nx-admin-ip-tag is-shared');tag.setAttribute('aria-expanded',String(open));}
      else tag=element('span',player.player+'만 사용','nx-admin-ip-tag is-solo');
      if(item.banned)text.append(element('small','이미 정지된 IP','nx-admin-danger'));
      row.append(text,tag);if(check.checked)row.classList.add('is-checked');list.append(row);
      if(others.length&&open){
        const shared=element('div',undefined,'nx-admin-ip-shared');shared.append(element('p','이 IP를 정지하면 아래 플레이어도 접속이 막힙니다','nx-admin-muted'));
        for(const other of others){const line=element('div',undefined,'nx-admin-ip-other'),who=element('span');who.append(element('b',other.player||'-'),' '+other.handle);line.append(who,element('small',fmt.format(other.hits||0)+'회 · '+ipWhen(other.lastAt)));if(other.restricted)line.append(element('span','제한 중','nx-admin-tag nx-admin-ip-flag'));shared.append(line);}
        list.append(shared);
      }
    }
    root.append(list);
  }
  async function loadIpRestrictions(){
    await useModeration('restrictions',async(current,epoch)=>{
      const data=await api('ip-restrictions');
      if(active(epoch))current.ipData=data;
    });
  }
  async function ipMutation(path,body,done){
    await useModeration('restrictions',async(current,epoch)=>{
      const result=await api(path,body);
      if(!active(epoch))return;
      current.ipConfirm='';state.summaryAt=null;void refresh(false);
      if(done)done(current);
      try{current.ipData=await api('ip-restrictions');}catch{}
      note('nxRestrictionNote',result.message||'처리했습니다.','ok');
    });
  }
  async function ipLookup(value,reason){
    const text=value.trim();
    if(!text)return;
    await useModeration('restrictions',async(current,epoch)=>{
      const ip=/^[0-9a-f:.]+$/i.test(text)&&/[.:]/.test(text);
      const result=ip?await api('ips/lookup',{ip:text}):await api('restrictions/lookup',{handle:text});
      if(active(epoch))current.ipQuery={type:ip?'ip':'handle',value:text,reason,result};
    });
  }
  function ipBadge(text,tone){const tag=element('span',text,'nx-admin-tag');if(tone)tag.dataset.tone=tone;return tag;}
  function ipTree(head,rows){const box=element('div',undefined,'nx-admin-ip-tree');box.append(head);for(const row of rows)box.append(row);return box;}
  function ipLeaf(left,right,...tags){const row=element('div',undefined,'nx-admin-ip-leaf');const l=element('span');l.append(...left);const r=element('span',undefined,'nx-admin-ip-leaf-meta');r.append(...right,...tags);row.append(l,r);return row;}
  function renderIpPane(current){
    const root=get('nxRestrictionIpPane');root.replaceChildren();
    const form=element('form',undefined,'nx-admin-management-form nx-admin-ip-form'),input=element('input'),reason=element('input');
    input.name='q';input.placeholder='핸들 또는 IP 조회';input.maxLength=45;input.setAttribute('aria-label','핸들 또는 IP');input.value=current.ipQuery?.value||'';
    reason.name='reason';reason.placeholder='IP 정지 사유 (선택 · 20자)';reason.maxLength=20;reason.setAttribute('aria-label','IP 정지 사유');reason.value=current.ipQuery?.reason||'';
    const search=element('button','조회','nx-admin-control');search.type='submit';
    form.append(input,reason,search);form.addEventListener('submit',event=>{event.preventDefault();void ipLookup(input.value,reason.value.trim());});
    for(const control of [input,reason,search])control.disabled=current.busy;
    root.append(form);
    const query=current.ipQuery;
    if(query){
      const card=element('section',undefined,'nx-admin-ip-card');
      if(query.type==='ip'){
        const head=element('div',undefined,'nx-admin-ip-head');head.append(element('strong',query.result.ip));
        if(query.result.ban)head.append(ipBadge('정지','red'));
        else{const ban=moderationButton('IP 정지',()=>{if(current.ipConfirm!=='add:'+query.result.ip){current.ipConfirm='add:'+query.result.ip;renderModeration('restrictions');return;}void ipMutation('ip-restrictions',{ip:query.result.ip,reason:query.reason||''},c=>{c.ipQuery={...query,result:{...query.result,ban:{source:'manual'}}};});},'nx-admin-control nx-admin-danger',current.busy);if(current.ipConfirm==='add:'+query.result.ip){ban.textContent='정지 확정';ban.prepend(icon('lock'));}head.append(ban);}
        card.append(element('h3','IP 조회 · 사용한 핸들'),ipTree(head,query.result.handles.map(row=>ipLeaf([element('b',row.player||'-'),' '+row.handle],[fmt.format(row.hits)+'회 · '+ipWhen(row.lastAt)],...(row.restricted?[ipBadge('제한 중','red')]:[])))));
        if(!query.result.handles.length)card.append(element('p','이 IP로 기록된 핸들이 없습니다.','nx-admin-muted'));
      }else{
        const result=query.result,head=element('div',undefined,'nx-admin-ip-head');head.append(element('strong',result.player),element('small',result.handle));
        card.append(element('h3','핸들 조회 · 사용한 IP'),ipTree(head,(result.ips||[]).map(item=>ipLeaf([element('b',item.ip)],[ipWhen(item.lastAt)+' · '+fmt.format(item.hits)+'회'],...(item.banned?[ipBadge('정지','red')]:[]),...(item.others?.length?[ipBadge('공용 '+(item.others.length+1)+'명','gold')]:[])))));
        for(const item of result.ips||[])if(item.others?.length)card.append(ipTree((()=>{const h=element('div',undefined,'nx-admin-ip-head');h.append(element('strong',item.ip),element('small','함께 쓴 플레이어'));return h;})(),item.others.map(other=>ipLeaf([element('b',other.player||'-'),' '+other.handle],[ipWhen(other.lastAt)+' · '+fmt.format(other.hits)+'회'],...(other.restricted?[ipBadge('제한 중','red')]:[])))));
        if(!result.ips?.length)card.append(element('p','최근 90일 동안 기록된 IP가 없습니다.','nx-admin-muted'));
      }
      root.append(card);
    }
    const data=current.ipData;
    if(!data){root.append(emptyMessage(current.busy?'조회 중…':'IP 정지 내역을 불러오지 못했습니다.'));return;}
    for(const auto of data.autos){
      const live=!auto.releasedAt,card=element('section',undefined,'nx-admin-ip-card nx-admin-auto-card'+(live?' is-live':'')),title=element('div',undefined,'nx-admin-line'),name=element('h3');
      name.append(icon('shield'),'자동 임시 제한');title.append(name,live?ipBadge('무기한 · 제작자 해제','red'):ipBadge('해제 · '+ipWhen(auto.releasedAt),'green'));
      card.append(title,element('small',(auto.reason==='admin'?'관리자 비밀번호 3회 오입력':'다른 핸들 반복 인증 · 5분 안에 '+auto.handles.filter(h=>h.source==='attempt').length+'개')+' · '+formatDate(auto.createdAt),'nx-admin-muted'));
      for(const ban of auto.ips.length?auto.ips:[{ip:auto.ip,source:'auto'}]){
        const head=element('div',undefined,'nx-admin-ip-head');head.append(element('strong',ban.ip||'(보관 기간 경과)'));if(live&&!ban.releasedAt)head.append(ipBadge(ban.source==='bypass'?'우회 정지':'정지','red'));
        const rows=ban.source==='auto'?auto.handles.map(h=>ipLeaf([element('b',h.player||'-'),' '+h.handle],[ipWhen(h.at)],ipBadge(h.source==='bypass'?'우회 시도로 추가':'시도',h.source==='bypass'?'gold':'red'))):[];
        card.append(ipTree(head,rows));
      }
      if(live){const key='auto:'+auto.id,release=moderationButton(current.ipConfirm===key?'해제 확정':'해제',()=>{if(current.ipConfirm!==key){current.ipConfirm=key;renderModeration('restrictions');return;}void ipMutation('auto-restrictions/'+auto.id+'/release',{});},'nx-admin-control nx-admin-success',current.busy);const line=element('div',undefined,'nx-admin-row-controls');line.append(release);card.append(line);}
      root.append(card);
    }
    if(data.ips.length){
      const card=element('section',undefined,'nx-admin-ip-card');card.append(element('h3','IP 정지 내역'));
      for(const ban of data.ips){
        const live=!ban.releasedAt,head=element('div',undefined,'nx-admin-ip-head');head.append(element('strong',ban.ip||'(보관 기간 경과)'),element('small',(ban.reason||'사유 없음')+' · '+formatDate(ban.createdAt)));
        head.append(live?ipBadge('정지','red'):ipBadge('해제','green'));
        if(live){const key='ip:'+ban.id,release=rowIconButton(current.ipConfirm===key?'해제 확정':'해제','unlock',()=>{if(current.ipConfirm!==key){current.ipConfirm=key;renderModeration('restrictions');return;}void ipMutation('ip-restrictions/'+ban.id+'/release',{});},'nx-admin-control nx-admin-success'+(current.ipConfirm===key?' is-confirm':''),current.busy);head.append(release);}
        card.append(ipTree(head,ban.handles.map(h=>ipLeaf([element('b',h.player||'-'),' '+h.handle],[ipWhen(h.at)],ipBadge('우회 시도','gold')))));
      }
      root.append(card);
    }
    if(!data.autos.length&&!data.ips.length&&!query)root.append(emptyMessage('IP 정지 내역이 없습니다.'));
  }
  async function mutateModeration(key,path,body,focus) {
    await useModeration(key,async (current,epoch)=>{
      const result=await api(path,body);
      if(!active(epoch))return;
      focus.done=result.message||'처리했습니다.';
      state.summaryAt=null;void refresh(false);
      if(focus.type==='register'){
        get('nxRestrictionForm').reset();current.verified=null;current.unit='days';current.ips=new Set();current.ipOpen=new Set();
      }
      if(focus.type!=='register'){const data=listState(listKey(key));data.rows=data.rows.filter(entry=>entry.id!==focus.entry.id);}
      try{await fetchModeration(key,epoch);}
      catch{focus.done+=' 목록을 다시 조회해 주세요.';}
      if(focus.inline){current.focus[key]=null;note(moderationViews[key][1],focus.done,'ok');}
    });
  }
  function selectRestrictionTab(mode,lookup=false) {
    const current=state.moderation;
    if(current.busy||!['register','release','history','ip'].includes(mode))return;
    clearTimeout(searchTimer);closeKindMenu();if(!state.historyRemoval?.committing)state.historyRemoval=null;
    if(current.mode!==mode){
      current.mode=mode;get('nxRestrictionSearch').elements.q.value=listState(listKey('restrictions')).q;
    }
    changeFocus('restrictions',null);
    if(mode==='ip'){void loadIpRestrictions();return;}
    void loadModeration('restrictions').then(()=>{if(lookup&&state.moderation===current&&current.mode==='register')void lookupRestriction();});
  }
  function bindModeration() {
    for(const [view,id] of [['records','nxRecordSearch'],['restrictions','nxRestrictionSearch'],['deletions','nxRequestSearch'],['feedback','nxFeedbackSearch']])bindListForm(view,id);
    get('nxRecordHistoryToggle').addEventListener('click',event=>event.target.closest('.is-on')||selectManagement('records',!state.moderation.history));
    get('nxRequestHistoryToggle').addEventListener('click',event=>event.target.closest('.is-on')||selectManagement('deletions',!state.requestHistory));
    get('nxFeedbackHistoryToggle').addEventListener('click',event=>event.target.closest('.is-on')||selectManagement('feedback',!state.feedbackHistory));
    get('nxRestrictionHistoryToggle').addEventListener('click',event=>{const modes=['register','release','history','ip'],part=event.target.closest('[data-restriction-mode]');if(part?.classList.contains('is-on'))return;selectRestrictionTab(part?part.dataset.restrictionMode:modes[(modes.indexOf(state.moderation.mode)+1)%modes.length]);});
    get('nxEventSort').addEventListener('click',()=>{const data=listState('events');data.sort=data.sort==='desc'?'asc':'desc';void loadEvents(1);});
    get('nxRestrictionHandle').addEventListener('input',()=>{
      state.moderation.verified=null;note('nxRestrictionNote');renderModeration('restrictions');
    });
    get('nxRestrictionForm').addEventListener('submit',event=>{event.preventDefault();void lookupRestriction();});
    get('nxRestrictionReview').addEventListener('click',reviewRegistration);
  }

  // Scheduled refresh
  async function refresh(force) {
    if(document.hidden||!token()||polling)return;
    if(force)invalidateLists();
    const epoch=generation;
    polling=true;for(const control of refreshButtons)control.disabled=true;clearTimeout(pollTimer);
    try {
      const tasks=[fetchEvents(epoch,force)];
      if(force||Date.now()-state.statusAt>=300000)tasks.push(fetchStatus(epoch));
      if(force&&tab==='records'&&!busy&&!state.moderation.busy&&!(state.management==='feedback'&&state.feedbackFocus)&&!(state.management==='records'&&state.moderation.focus.records))tasks.push(loadView(state.management,listState(listKey(state.management)).page));
      if(force&&tab==='restrictions'&&!state.moderation.focus.restrictions)tasks.push(loadModeration('restrictions'));
      await Promise.all(tasks);
    }finally{
      if(epoch===generation){polling=false;for(const control of refreshButtons)control.disabled=false;schedulePoll();}
    }
  }
  async function fetchStatus(epoch) {
    try {
      const data=await api('status?counts=0');
      if(!active(epoch))return;
      if(!Array.isArray(data.items))throw Error('서비스 상태 응답 형식 오류');
      state.statuses=data.items;state.statusAt=Date.now();
      if(!state.counts) {
        const match=state.statuses.find(item=>item.name==='D1'&&item.state==='ok')?.detail.match(/^기록 (\d+) · 삭제 대기 (\d+) · \d+ms$/);
        if(match){state.counts={total:Number(match[1]),pending:Number(match[2])};renderCounts();}
      }
      note('nxAdminStatusNote');renderDashboard();renderEmergency();renderServiceCards();
    }catch(error){
      if(active(epoch))note('nxAdminStatusNote','서비스 상태 조회 실패 · '+error.message+
        (state.statusAt?' · 마지막 확인 '+formatDate(state.statusAt):''));
    }
  }
  async function fetchEvents(epoch,force){
    const started=Date.now(),summaryDue=force||state.summaryAt===null||started-state.summaryAt>=summaryIntervalMs;
    try{
      let changed=false;
      for(let page=0;page<10;page++){
        const initial=state.cursor===null,withSummary=page===0&&summaryDue,query=new URLSearchParams();
        if(!initial)query.set('after',state.cursor);if(!withSummary)query.set('summary','0');
        const data=await api('events?'+query);if(!active(epoch))return;
        if(!Array.isArray(data.events)||!Number.isSafeInteger(data.latest))throw Error('운영 알림 응답 형식 오류');
        if(!initial&&data.latest>0&&data.latest<state.cursor){feedNotice('서버 알림 번호가 초기화되었습니다. 알림 센터에서 동기화를 눌러 주세요.');return;}
        const valid=data.events.filter(event=>Number.isSafeInteger(event.id)&&event.id>(state.cursor||0));
        if(valid.length){const known=new Set(valid.map(event=>event.id));state.recent=[...valid,...state.recent.filter(event=>!known.has(event.id))].sort((a,b)=>b.id-a.id).slice(0,8);}
        if(!initial)for(const event of valid)state.unread.add(event.id);
        if(data.oldest)for(const id of state.unread)if(id<data.oldest)state.unread.delete(id);
        if(initial)state.cursor=data.latest;else state.cursor=Math.max(state.cursor,...valid.map(event=>event.id),...(!data.hasMore?[data.latest]:[]));
        if(withSummary&&data.counts){state.counts=data.counts;state.activity=data.activity;state.summaryAt=started;}
        changed ||= initial||valid.length>0;state.feedAt=Date.now();feedNotice();renderCounts();
        if(!data.hasMore||!valid.length)break;
      }
      const pending=listState('events').rows.some(event=>event.kind==='deletion'&&['pending','unknown'].includes(event.deletionState));
      if(changed&&!force)invalidateLists();else if(pending&&!force)invalidateList('events');
      if(tab==='events'&&(force||changed||pending)&&!listState('events').loading)await loadEvents(listState('events').page,true);
    }catch(error){if(active(epoch))feedNotice(error.status===404?'Worker에 운영 알림 API를 적용해야 합니다.':'운영 알림 조회 실패 · '+error.message);}
  }
  async function run(path,body) {
    if(busy||!token())return;
    const epoch=generation,messageId={check:'nxAdminCheckNote',test:'nxAdminTestNote',emergency:'nxAdminEmergencyNote'}[path];
    if(path==='check'){
      state.showingChecks=true;state.activeCheck=body.kind;
      scroll.scrollTop=0;
      renderChecks();
    }
    setBusy(true);if(path==='emergency')emergencyResult('검사 중…');else note(messageId);
    try {
      const result=await api(path,body);
      if(!active(epoch))return;
      if(path==='check'){
        if(!Array.isArray(result.results))throw Error('점검 응답 형식 오류');
        for(const entry of result.results)state.checks.set(entry.name,entry);
        renderChecks();
      }else if(path==='emergency')emergencyResult(result.message||'검사 완료',result.ok?'ok':'error');
      else note(messageId,result.message||'완료',result.ok===false?'error':'ok');
    }catch(error){
      if(active(epoch)){
        if(path==='emergency')emergencyResult(error.message,'error');
        else note(messageId,error.message,'error');
      }
    }
    finally{
      if(epoch===generation){
        if(path==='check'){state.activeCheck=false;renderChecks();}
        setBusy(false);
      }
    }
  }
  // UI event handlers
  function open() {
    if(dialog.open||window.DpsPreset?.closeManager()===false)return;
    logout();dialog.showModal();form.elements.password.focus();
  }

  kindTrigger.addEventListener('click',()=>kindMenu.hidden?openKindMenu():closeKindMenu(true));
  kindTrigger.addEventListener('keydown',event=>{if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();openKindMenu();}});
  kindMenu.addEventListener('keydown',event=>{
    const options=Array.from(kindMenu.children),i=options.indexOf(document.activeElement);
    if(!['ArrowDown','ArrowUp','Home','End','Tab'].includes(event.key))return;
    if(event.key==='Tab'){closeKindMenu(true);return;}
    event.preventDefault();options[event.key==='Home'?0:event.key==='End'?options.length-1:(i+(event.key==='ArrowDown'?1:-1)+options.length)%options.length]?.focus();
  });
  dialog.addEventListener('keydown',event=>{if(event.key==='Escape'&&!kindMenu.hidden){event.preventDefault();event.stopPropagation();closeKindMenu(true);}},true);
  const pull=panel.querySelector('.nx-admin-pull'),pullMedia=matchMedia('(max-width:1023px)');let pullStart=null; // Pull down at the top to refresh on narrow screens.
  const pullSet=distance=>{pull.style.setProperty('--admin-pull',distance+'px');pull.classList.toggle('is-pulling',distance>0);pull.classList.toggle('is-ready',distance>=70);};
  const pullEnd=()=>{if(pullStart===null)return;const ready=pull.classList.contains('is-ready');pullStart=null;pullSet(0);if(!ready||polling)return;pull.classList.add('is-refreshing');void refresh(true).finally(()=>pull.classList.remove('is-refreshing'));};
  scroll.addEventListener('touchstart',event=>{pullStart=pullMedia.matches&&!polling&&scroll.scrollTop<=0&&event.touches.length===1?event.touches[0].clientY:null;},{passive:true});
  scroll.addEventListener('touchmove',event=>{if(pullStart===null)return;if(scroll.scrollTop>0){pullStart=null;pullSet(0);return;}pullSet(Math.min(90,Math.max(0,(event.touches[0].clientY-pullStart)*.5)));},{passive:true});
  scroll.addEventListener('touchend',pullEnd);scroll.addEventListener('touchcancel',()=>{pullStart=null;pullSet(0);});
  dialog.addEventListener('pointerdown',event=>{if(!kindMenu.hidden&&!kindMenu.contains(event.target)&&!menuAnchor?.contains(event.target))closeKindMenu();hideTooltip();});
  dialog.addEventListener('pointerover',event=>{if(event.pointerType==='mouse')showTooltip(event.target.closest('[data-admin-tooltip]'));}); // Touch taps keep no hover tooltip.
  dialog.addEventListener('pointerout',event=>{if(!event.target.closest('[data-admin-tooltip]')?.contains(event.relatedTarget))hideTooltip();});
  dialog.addEventListener('focusin',event=>{if(event.target.matches(':focus-visible'))showTooltip(event.target.closest('[data-admin-tooltip]'));});
  dialog.addEventListener('focusout',hideTooltip);
  scroll.addEventListener('scroll',()=>{closeKindMenu();hideTooltip();},{passive:true});
  window.addEventListener('resize',()=>{closeKindMenu();hideTooltip();});
  get('adminOpen').addEventListener('click',open);
  form.elements.password.addEventListener('input',()=>{form.querySelector('button').disabled=busy||!form.elements.password.value;});
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(busy||!dialog.open||token())return;
    const password=form.elements.password.value,epoch=generation;
    if(!password)return;
    form.reset();loginNotice();setBusy(true);
    try {
      const response=await api('login',{password},false);
      if(epoch!==generation||!dialog.open)return;
      if(typeof response.token!=='string'||!tokenPattern.test(response.token)||Number(response.token.split('.')[0])<=Date.now())throw Error('관리자 인증 응답 오류');
      authToken=response.token;expires=Number(authToken.split('.')[0]);idle=Date.now()+idleMs;
      scheduleExpiry();updateAuth();tabs[0].focus();
    }catch(error){
      if(error.code==='ip_restricted'){logout();dialog.close();return;}
      if(error.code==='admin_password_warning')window.showToast?.(error.message,'warn',undefined,'관리자 인증');
      if(epoch===generation&&dialog.open){loginNotice(error.message);form.elements.password.focus();}
    }
    finally{if(epoch===generation)setBusy(false);}
    if(active(epoch))void refresh(true);
  });
  dialog.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(event.target===dialog||button?.hasAttribute('data-admin-close')){logout();dialog.close();return;}
    if(!button||!token())return;
    if(button.dataset.adminFilter){openAlertFilter(button.dataset.adminFilter);return;}
    if(button.dataset.adminEvent){pendingPush=Number(button.dataset.adminEvent);pushSerial++;void revealPush();return;}
    if(button.dataset.adminTab){openTab(button.dataset.adminTab,true);return;}
    if(button.dataset.nativeSettingsTab){openTab('checks',true);return;}
    if(button.dataset.managementTab){selectManagement(button.dataset.managementTab);return;}
    if(button.dataset.restrictionUnit){state.moderation.unit=button.dataset.restrictionUnit;renderModeration('restrictions');return;}
    if(button.dataset.adminCheck) {void run('check',{kind:button.dataset.adminCheck});return;}
    if(button.dataset.adminTest) {void run('test',{kind:button.dataset.adminTest});return;}
    switch(button.dataset.adminAction){
      case 'open-records':selectManagement('records',false);break;
      case 'open-deletions':selectManagement('deletions',false);break;
      case 'open-deletion-history':selectManagement('deletions',true);break;
      case 'open-feedback':selectManagement('feedback',false);break;
      case 'open-restrictions':selectTab('restrictions',true);selectRestrictionTab('release');break;
      case 'logout':logout();break;
      case 'status':void refresh(true);break;
      case 'unread-only':
        state.unreadOnly=!state.unreadOnly;state.openedEvent=null;void loadEvents(1);break;
      case 'clear-search':{
        const search=get('nxAdminEventSearch');
        search.value='';state.openedEvent=null;void loadEvents(1);search.focus();break;
      }
      case 'mark-all':state.unread.clear();renderCounts();if(state.unreadOnly)void loadEvents(1);else renderEvents();break;
      case 'check-results':state.showingChecks=true;renderChecks();break;
      case 'check-back':state.showingChecks=false;scroll.scrollTop=0;renderChecks();break;
      case 'copy':{
        const epoch=generation,text=[...state.checks.values()].map(r=>[r.name,r.ok?'정상':'오류',r.ms+'ms',r.detail].join(' · ')).join('\n');
        if(!navigator.clipboard?.writeText){note('nxAdminCheckNote','복사 기능을 사용할 수 없습니다.');break;}
        navigator.clipboard.writeText(text).then(()=>{if(active(epoch)&&state.showingChecks&&!state.activeCheck){button.querySelector('span').textContent='복사 완료';button.classList.add('is-copied');clearTimeout(copyTimer);copyTimer=setTimeout(()=>{button.querySelector('span').textContent='결과 복사';button.classList.remove('is-copied');},1500);}}).catch(()=>{if(active(epoch))note('nxAdminCheckNote','복사 실패');});
        break;
      }
      case 'reset-feed':
        if(!polling){
          invalidateLists();state.cursor=null;state.summaryAt=null;state.feedAt=0;state.unread.clear();state.openedEvent=null;listState('events').page=1;renderCounts();void refresh(false);
        }
        break;
    }
  });
  dialog.querySelector('nav').addEventListener('keydown',event=>{
    const items=[...event.currentTarget.querySelectorAll('button')].filter(button=>button.offsetParent!==null),index=items.indexOf(event.target);
    if(index<0||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
    event.preventDefault();
    const next=items[event.key==='Home'?0:event.key==='End'?items.length-1:(index+(['ArrowLeft','ArrowUp'].includes(event.key)?-1:1)+items.length)%items.length];
    next.click();next.focus();
  });
  get('nxAdminEmergencyForm').addEventListener('submit',event=>{
    event.preventDefault();
    const input=get('adminEmergencyKey'),code=input.value.trim();input.value='';
    if(code)void run('emergency',{code});
    else emergencyResult('비상 인증키를 입력해 주세요.','error');
  });
  get('nxAdminEventSearch').addEventListener('input',()=>{get('nxAdminClearSearch').hidden=!get('nxAdminEventSearch').value;state.openedEvent=null;clearTimeout(searchTimer);searchTimer=setTimeout(()=>{if(tab==='events')void loadEvents(1);},300);});
  dialog.addEventListener('cancel',()=>logout());
  dialog.addEventListener('close',()=>{if(!dialog.open)logout();});
  for(const type of ['pointerdown','keydown','wheel','input'])dialog.addEventListener(type,event=>{
    if(event.isTrusted&&token()){idle=Date.now()+idleMs;scheduleExpiry();}
  },{passive:true});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)clearTimeout(pollTimer);
    else void refresh(false);
  });
  window.addEventListener('pagehide',()=>logout());
  window.addEventListener('pageshow',event=>{if(event.persisted)logout();});
  try{sessionStorage.removeItem('nexus.hall.admin.v1');}catch{/* Credentials never use web storage. */}
  for(const control of dialog.querySelectorAll('[data-management-tab]'))control.prepend(icon({records:'database',deletions:'deletion',feedback:'feedback'}[control.dataset.managementTab]));
  for(const control of dialog.querySelectorAll('.nx-admin-nav [data-native-settings-tab]'))control.prepend(icon({checks:'activity',settings:'settings'}[control.dataset.nativeSettingsTab]));
  for(const title of dialog.querySelectorAll('[data-test-icon]'))title.prepend(icon(eventIcons[title.dataset.testIcon]||'key'));
  for(const [control,name] of [[get('nxAdminUnreadOnly'),'unread'],[get('nxAdminMarkAll'),'double-check'],[dialog.querySelector('[data-admin-action=reset-feed]'),'sync']])control.append(icon(name));
  get('nxAdminUnreadOnly').append(element('span','미확인','nx-admin-touch-label'));
  bindModeration();
  async function revealPush(){
    if(!token()||!pendingPush)return;
    const id=pendingPush,epoch=generation,serial=pushSerial;
    pendingPush=null;
    try{
      const event=await api('events/'+id);
      if(!active(epoch)||serial!==pushSerial)return;
      state.unread.delete(id);renderCounts();
      const presentation=eventPresentation(event),who=String((event.kind==='feedback'?presentation.author:event.player)||presentation.title.split(' · ')[0]||'').trim();
      const target=(view,id)=>{const data=listState(listKey(view));data.q=who;data.page=1;data.filter='all';get(id).elements.q.value=who;};
      switch(event.kind){
        case 'record': state.moderation.history=false;target('records','nxRecordSearch');selectManagement('records',false); return;
        case 'deletion': state.requestHistory=['approve','reject','cancel'].includes(event.deletionState);target('deletions','nxRequestSearch');selectManagement('deletions',state.requestHistory); return;
        case 'feedback': state.feedbackHistory=false;target('feedback','nxFeedbackSearch');selectManagement('feedback',false); return;
        case 'restriction-auto':
          selectTab('restrictions',true);selectRestrictionTab('ip');
          return;
        case 'restriction-add':
        case 'restriction-release':
          selectTab('restrictions',true);
          state.moderation.mode=event.kind==='restriction-release'?'history':'release';target('restrictions','nxRestrictionSearch');
          selectRestrictionTab(state.moderation.mode);
          return;
        default:
          openAlertFilter(systemKinds.has(event.kind)?event.kind:'all');
      }
    }catch(error){
      if(!active(epoch)||serial!==pushSerial)return;
      openAlertFilter('all');
      note('nxAdminEventNote',error.status===404?'알림이 만료되었거나 삭제되었습니다.':error.message);
    }
  }

  window.NexusAdmin={logout,open};
  logout();
})();
