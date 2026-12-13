/* NEXUS ADMIN web console. Credentials and event contents live in this dialog session. */
(() => {
  'use strict';
  if (window.NexusAdmin) return;
  const get = id => document.getElementById(id), dialog = get('adminDialog'), form = get('adminLogin'), panel = get('adminPanel');
  const tabs = Array.from(dialog.querySelectorAll('[data-admin-tab]')), panes = dialog.querySelectorAll('[data-admin-pane]');
  const authButtons = dialog.querySelectorAll('[data-admin-action="logout"],.nx-admin-bar [data-admin-action="status"]');
  const scroll = panel.querySelector('.nx-admin-scroll');
  const countFields = dialog.querySelectorAll('[data-admin-count]');
  const alertCategories = dialog.querySelectorAll('.nx-admin-scopes [data-admin-category]');
  const lockedControls = dialog.querySelectorAll('button[data-admin-check],button[data-admin-test],button[data-admin-action="emergency"]');
  const eventKinds = {record:'기록 등록',deletion:'삭제 요청',feedback:'건의사항',outage:'시스템 장애',recovery:'시스템 복구',error:'시스템 오류','restriction-add':'제한 등록','restriction-release':'제한 해제'};
  const deletionLabels = {pending:'승인 대기',approve:'승인 완료',reject:'반려',cancel:'취소',unknown:'상태 미확인'};
  const serviceIcons = {"Worker":"server","D1":"database","Blizzard":"globe","Discord":"feedback","Cron":"clock","비상 인증":"key"};
  const eventIcons = {"record":"record","deletion":"deletion","feedback":"feedback","outage":"outage","recovery":"recovery","error":"error","restriction-add":"lock","restriction-release":"unlock"};
  const categoryIcons = {all:"bell",record:"record",deletion:"deletion",feedback:"feedback",restriction:"lock",system:"activity"};
  const systemKinds = new Set(["error","outage","recovery"]);
  const restrictionKinds = new Set(["restriction-add","restriction-release"]);
  const glyphPaths = {
    "close":"M6 6 L18 18 M18 6 L6 18",
    "lock":"M6 11 H18 V21 H6 Z M8 11 V7 A4 4 0 0 1 16 7 V11",
    "unlock":"M6 11 H18 V21 H6 Z M8 11 V7 A4 4 0 0 1 16 7",
    "arrow":"M4 12 H20 M14 6 L20 12 L14 18",
    "back":"M20 12 H4 M10 6 L4 12 L10 18",
    "spinner":"M21 12 A9 9 0 1 1 12 3",
    "previous":"M15 5 L8 12 L15 19",
    "next":"M9 5 L16 12 L9 19",
    "first":"M18 5 L11 12 L18 19 M11 5 L4 12 L11 19",
    "last":"M6 5 L13 12 L6 19 M13 5 L20 12 L13 19",
    "sort-desc":"M7 4 V20 M3 16 L7 20 L11 16 M13 5 H21 M13 10 H19 M13 15 H17",
    "sort-asc":"M7 20 V4 M3 8 L7 4 L11 8 M13 5 H17 M13 10 H19 M13 15 H21",
    "list":"M4 6 H20 M4 12 H20 M4 18 H20",
    "inbox":"M3 12 L6 5 H18 L21 12 V20 H3 Z M3 12 H8 L10 15 H14 L16 12 H21",
    "chevron":"M6 9 L12 15 L18 9",
    "double-check":"M3 12 L8 17 L18 7 M12 17 L22 7",
    "unread":"M5 17 L7 14 V10 C7 3 17 3 17 10 V14 L19 17 Z M10 20 Q12 22 14 20 M21 3 L21.1 3",
    "sync":"M3 5 V11 H9 M3 11 A9 9 0 1 1 5 18 M12 7 V12 L15 14",
    "activity":"M 2 12 L 7 12 L 10 5 L 14 19 L 17 12 L 22 12",
    "check":"M 20 7 L 10 17 L 4 11",
    "bell":"M 5 17 L 7 14 L 7 10 C 7 6 9 4 12 4 C 15 4 17 6 17 10 L 17 14 L 19 17 Z M 10 20 C 11 22 13 22 14 20",
    "clock":"M 21 12 C 21 7 17 3 12 3 C 7 3 3 7 3 12 C 3 17 7 21 12 21 C 17 21 21 17 21 12 Z M 12 6 L 12 12 L 16 14",
    "database":"M 19 6 C 19 4 16 3 12 3 C 8 3 5 4 5 6 C 5 8 8 9 12 9 C 16 9 19 8 19 6 Z M 5 6 L 5 18 C 5 20 8 21 12 21 C 16 21 19 20 19 18 L 19 6 M 5 12 C 5 14 8 15 12 15 C 16 15 19 14 19 12",
    "deletion":"M 4 6 L 20 6 M 9 6 L 9 3 L 15 3 L 15 6 M 6 6 L 7 21 L 17 21 L 18 6 M 10 10 L 10 17 M 14 10 L 14 17",
    "error":"M 12 3 L 22 20 L 2 20 Z M 12 9 L 12 13 M 12 16 L 12.1 16",
    "feedback":"M 4 5 L 20 5 L 20 16 L 10 16 L 5 20 L 5 16 L 4 16 Z M 8 9 L 16 9 M 8 12 L 13 12",
    "globe":"M 21 12 C 21 7 17 3 12 3 C 7 3 3 7 3 12 C 3 17 7 21 12 21 C 17 21 21 17 21 12 Z M 3 12 L 21 12 M 12 3 C 7 8 7 16 12 21 M 12 3 C 17 8 17 16 12 21",
    "key":"M 9 13 C 6 14 3 12 3 9 C 3 6 5 4 8 4 C 12 4 14 8 12 11 L 21 20 L 18 20 L 18 17 L 15 17 L 15 14 M 7 8 L 7.1 8",
    "outage":"M 4 4 L 20 4 L 20 18 L 4 18 Z M 7 21 L 17 21 M 8 11 L 11 11 M 14 11 L 17 11",
    "file-text":"M6 3 H14 L19 8 V21 H6 Z M14 3 V8 H19 M9 12 H16 M9 16 H16",
    "record":"M 4 14 L 4 20 L 20 20 L 20 14 M 12 16 L 12 3 M 7 8 L 12 3 L 17 8",
    "recovery":"M 20 8 C 18 4 13 3 9 5 C 6 6 4 9 4 12 C 4 17 8 21 13 20 C 17 20 20 17 21 14 M 20 3 L 20 8 L 15 8 M 8 12 L 11 15 L 16 10",
    "server":"M 4 5 L 20 5 L 20 11 L 4 11 Z M 4 14 L 20 14 L 20 20 L 4 20 Z M 7 8 L 8 8 M 7 17 L 8 17 M 12 8 L 17 8 M 12 17 L 17 17"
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
  const moderationTabs=['records','restrictions'];
  const moderationViews={records:['nxRecordRows','nxRecordNote','nxMoreRecords'],restrictions:['nxRestrictionRows','nxRestrictionNote','nxMoreRestrictions']};
  let tab, state = initialState();
  const pollIntervalMs = 30_000;

  function initialState() {
    return {counts:null,activity:null,summaryAt:null,feedAt:0,kind:"all",subkind:"all",unreadOnly:false,statuses:[],statusAt:0,cursor:null,unread:new Set(),checks:new Map(),
      management:'records',lists:{},listCache:new Map(),requestHistory:false,feedbackHistory:false,feedbackFocus:null,decision:null,historyRemoval:null,showingChecks:false,activeCheck:false,openedEvent:null,moderation:moderationState()};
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
    path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.8');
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
  function note(id,text = '',status='') {
    const el=get(id);
    if(el.textContent!==text)el.textContent=text;
    if(status)el.dataset.state=status;else delete el.dataset.state;
    el.hidden=!text;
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
    submit.replaceChildren(icon(loading?'spinner':'arrow'));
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
    dialog.querySelector('[data-admin-action="status"]').disabled=false;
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
      error.status=response.status;
      throw error;
    }
    if(auth&&epoch===generation&&body!==undefined&&/^(?:records\/[^/]+\/remove|feedback\/[^/]+\/remove|deletions\/[^/]+\/(?:approve|reject)|restrictions(?:\/[^/]+\/(?:release|remove))?|history\/[^/]+\/remove)$/.test(path))invalidateLists();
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
    scroll.scrollTop=0;
  }
  function openTab(value,focus=false) {
    selectTab(value,focus);
    if(value==='events')void loadEvents();
    if(value==='records')selectManagement(state.management);
    if(value==='restrictions')void loadModeration(value);
  }
  function changeCategory(category,quick=false) {
    const kind=category==='unread'?'all':systemKinds.has(category)?'system':category;
    closeKindMenu();clearTimeout(searchTimer);state.subkind=systemKinds.has(category)?category:'all';state.kind=kind;state.openedEvent=null;
    if(quick||category==='all'){get('nxAdminEventSearch').value='';state.unreadOnly=category==='unread';}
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
    const pending=get('nxAdminPendingBadge');
    pending.hidden=!Number.isFinite(values.pending)||values.pending===0;
    pending.textContent=pending.hidden?'':values.pending>99?'99+':fmt.format(values.pending);
    get('nxAdminWindowDays').textContent=state.activity ? '최근 '+state.activity.windowDays+'일' : '';
  }
  function renderDashboard() {
    const root=get('adminStatus');
    const statuses=state.statuses.length?state.statuses:services.map(name=>({name,state:'unknown',detail:'미점검'}));
    root.replaceChildren(...statuses.map(item=>{
      const title=item.displayName || (item.name==='Worker'?'NEXUS API':item.name);
      let detail=detailText(item.detail);
      if(detail.startsWith(title+' · '))detail=detail.slice(title.length+3);
      const line=element('div',undefined,'nx-admin-service-row');
      line.dataset.adminTooltip=detail;
      const label=element('strong',title);
      label.prepend(icon(serviceIcons[item.name]));
      const overview=element('small',undefined,'nx-admin-overview');
      if(item.name==='Discord'){const parts=detail.split(/ \/ | · /);parts.forEach((part,index)=>{if(index)overview.append(' · ');overview.append(element('span',part));});}else overview.textContent=detail.replaceAll(' / ',' · ');
      line.append(label,overview,statusText(item.state));
      return line;
    }));
    const overall=get('nxAdminOverall');
    const health=statuses.some(s=>s.state==='error')?'error':statuses.some(s=>s.state!=='ok')?(state.statusAt?'warn':'unknown'):'ok';
    overall.dataset.state=health;
    overall.textContent={ok:'모든 시스템 정상',error:'시스템 오류',warn:'주의',unknown:'상태 미확인'}[health];
    get('nxAdminStatusTime').textContent=state.statusAt?formatDate(state.statusAt):'';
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
    header.append(element('span','No'),element('span',info),right);root.append(header);
  }
  function renderPagination(root,data,load){
    root.replaceChildren();root.hidden=!data.loaded||!data.total;
    if(root.hidden)return;
    const count=Math.max(1,Math.ceil(data.total/data.size)),currentPage=data.displayPage;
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
    const control=get(id);control.replaceChildren(icon(history?'list':'clock'),element('span',history?normalLabel:'처리 이력'));
    control.setAttribute('aria-pressed',String(history));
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
    confirm.append(element('p',pending.label+' · '+(pending.count===null?'삭제 대상 확인 중…':fmt.format(pending.count)+'건 · 복구 불가'), 'nx-admin-danger nx-admin-delete-warning'));
    if(pending.scope.all)confirm.append(element('p','검색·분류·페이지와 관계없이 해당 처리 이력 전체를 정리합니다. 현재 운영 데이터는 유지됩니다.','nx-admin-muted'));
    if(view==='restrictions')confirm.append(element('p','현재 적용 중인 이용 제한은 삭제하지 않습니다.','nx-admin-muted'));
    if(pending.error)confirm.append(element('p',pending.error,'nx-admin-danger'));else if(pending.count===0)confirm.append(element('p','삭제할 수 있는 이력이 없습니다.','nx-admin-muted'));
    actions.append(moderationButton('취소',()=>{state.historyRemoval=null;renderHistoryView(view);},undefined,pending.busy),moderationButton(pending.scope.all?'전체 삭제 확정':'삭제 확정',()=>void commitHistoryRemoval(pending),'nx-admin-control nx-admin-danger nx-admin-confirm-danger',pending.busy||!pending.count||Boolean(pending.error)));
    if(all){actions.classList.add('nx-admin-history-actions');toolbar.append(actions);}else confirm.append(actions);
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
  function kindOptions() {
    const kinds=state.kind==='all'?Object.keys(eventKinds):state.kind==='system'?[...systemKinds]:state.kind==='restriction'?[...restrictionKinds]:[];
    const options=state.kind==='deletion'?Object.entries(deletionLabels):kinds.map(key=>[key,eventKinds[key]]);
    return options.length?[['all','전체 분류'],...options]:[];
  }
  function closeKindMenu(restore=false) {
    kindMenu.hidden=true;const anchor=menuAnchor;menuAnchor=null;anchor?.setAttribute('aria-expanded','false');
    if(restore&&anchor&&!anchor.hidden)anchor.focus();
  }
  function renderKindFilter() {
    const options=kindOptions();kindTrigger.hidden=!options.length;
    if(!options.some(([key])=>key===state.subkind))state.subkind='all';
    const label=options.find(([key])=>key===state.subkind)?.[1]||'전체 분류';
    kindTrigger.replaceChildren(element('span',label),icon('chevron'));
    kindTrigger.setAttribute('aria-label','알림 분류: '+label);
    if(!options.length&&menuAnchor===kindTrigger)closeKindMenu();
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
  function openKindMenu(){openOptions(kindTrigger,kindOptions(),state.subkind,value=>{state.subkind=value;state.openedEvent=null;void loadEvents(1);});}
  // Alert Center (read-only journal).
  function hideTooltip(){tooltip.hidden=true;}
  function showTooltip(target){
    if(!target?.dataset.adminTooltip||!kindMenu.hidden)return;
    tooltip.textContent=target.dataset.adminTooltip;tooltip.hidden=false;positionOverlay(tooltip,target,true);
  }
  function renderEvents() {
    const kind=state.kind,data=listState('events');
    for(const control of alertCategories)control.setAttribute('aria-pressed',String(control.dataset.adminCategory===kind));
    renderKindFilter();renderSort(get('nxEventSort'),data);
    get('nxAdminUnreadOnly').setAttribute('aria-pressed',String(state.unreadOnly));
    get('nxAdminClearSearch').hidden=!get('nxAdminEventSearch').value;
    const root=get('nxAdminHistory');root.replaceChildren();
    renderPagination(get('nxEventPages'),data,page=>void loadEvents(page));
    if(!data.rows.length){root.append(emptyMessage(data.loading?'조회 중…':data.loaded?'표시할 알림이 없습니다.':'알림 조회 대기 중'));return;}
    const header=element('div',undefined,'nx-admin-event-head');
    header.append(element('span','No','nx-admin-row-number'),element('span',kind==='feedback'?'작성자':'분류'),element('span',kind==='feedback'?'제목':'내용'),element('span','수신 시각'));root.append(header);
    for(const [index,event] of data.rows.entries()){
      const presentation=eventPresentation(event),expandable=eventCanExpand(event,presentation),expanded=expandable&&state.openedEvent===event.id,unread=state.unread.has(event.id);
      const entry=element('article',undefined,'nx-admin-event-entry'),row=expandable||unread?button('',()=>openEvent(event),'nx-admin-event'):element('div',undefined,'nx-admin-event');
      row.dataset.eventId=event.id;
      if(expandable)row.setAttribute('aria-expanded',String(expanded));
      if(expandable||unread)row.setAttribute('aria-label',(eventKinds[event.kind]||'운영 알림')+' · '+presentation.title+(unread?' · 미확인 · 읽음 처리':''));
      const title=element('strong',eventKinds[event.kind]||'운영 알림','nx-admin-event-title');title.dataset.kind=event.kind;
      if(kind==='feedback'){title.classList.add('nx-admin-event-author');title.textContent=presentation.author||'작성자 기록 없음';title.append(element('small',presentation.handle));}else title.prepend(icon(eventIcons[event.kind]));
      if(state.unread.has(event.id))title.dataset.unread='true';
      const content=element('span',undefined,'nx-admin-event-content');content.append(element('span',presentation.title,'nx-admin-event-description'));
      if(event.kind==='feedback'&&kind!=='feedback'&&!expandable&&presentation.detail)content.append(element('small',presentation.detail.replace(/\n+/g,' · ')));
      if(event.kind==='deletion'){const result=event.deletionState||'unknown',label=element('span',deletionLabels[result],'nx-admin-deletion-state');label.dataset.result=result;content.append(label);}
      const time=element('time',formatDate(event.createdAt));if(Number.isFinite(Number(event.createdAt))&&Number.isFinite(new Date(Number(event.createdAt)).getTime()))time.dateTime=new Date(Number(event.createdAt)).toISOString();
      row.append(element('span',String(listNumber(data,index)),'nx-admin-row-number'),title,content,time);entry.append(row);
      if(expanded){const detail=element('div',undefined,'nx-admin-detail');const text=kind==='feedback'&&event.kind==='feedback'?presentation.body:presentation.detail;if(text)detail.append(element('p',text));detail.append(element('p',formatDate(event.createdAt,true),'nx-admin-muted'));entry.append(detail);}
      root.append(entry);
    }
  }
  async function loadEvents(page=listState('events').page,preserve=false){
    if(!token())return;
    const data=listState('events'),epoch=generation;
    data.page=page;data.q=get('nxAdminEventSearch').value.trim();data.filter=state.subkind;data.loading=true;if(!preserve)state.openedEvent=null;
    const extra={scope:state.kind},body=state.unreadOnly?{ids:[...state.unread]}:undefined;
    const serial=data.serial+1;if(!preserve)renderEvents();
    try{await fetchList('events',extra,body);}
    catch(error){if(active(epoch)&&data.serial===serial)note('nxAdminEventNote',error.message,'error');}
    finally{if(active(epoch)&&data.serial===serial){data.loading=false;renderEvents();}}
  }
  function openEvent(event){
    const focused=document.activeElement?.dataset.eventId===String(event.id);
    state.unread.delete(event.id);state.openedEvent=state.openedEvent===event.id||!eventCanExpand(event)?null:event.id;
    renderCounts();renderEvents();if(focused){const row=get('nxAdminHistory').querySelector('[data-event-id="'+event.id+'"]');if(row){if(row.tagName!=='BUTTON')row.tabIndex=-1;row.focus({preventScroll:true});}}
    if(state.unreadOnly&&!state.openedEvent)void loadEvents();
  }
  // Operations management: records, deletion requests and feedback.
  function renderManagement(){
    for(const control of dialog.querySelectorAll('[data-management-tab]'))control.setAttribute('aria-pressed',String(control.dataset.managementTab===state.management));
    for(const pane of dialog.querySelectorAll('[data-management-pane]'))pane.hidden=pane.dataset.managementPane!==state.management;
    if(state.management==='records')renderModeration('records');else if(state.management==='deletions')renderRequests();else renderFeedback();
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
    renderListForm('feedback','nxFeedbackSearch',data);get('nxFeedbackHistoryToggle').closest('.nx-admin-list-toolbar').hidden=Boolean(focus);get('nxFeedbackListing').hidden=Boolean(focus);target.hidden=!focus;target.replaceChildren();renderHistoryTools('feedback',state.feedbackHistory&&!focus,data.loading);
    if(focus){
      const event=focus.event,presentation=eventPresentation(event),toolbar=element('div',undefined,'nx-admin-line nx-admin-focus-bar'),actions=element('div',undefined,'nx-admin-actions nx-admin-focus-actions');
      toolbar.append(backControl(()=>{if(focus.confirm){focus.confirm=false;renderFeedback();}else{state.feedbackFocus=null;renderFeedback();scroll.scrollTop=focus.offset;}},focus.busy),actions);target.append(toolbar);
      if(!state.feedbackHistory){if(focus.confirm){actions.append(moderationButton('삭제 확정',()=>void processFeedback(focus),'nx-admin-control nx-admin-danger nx-admin-confirm-danger',focus.busy));target.append(element('p','접수 내역에서 제거하고 처리 이력에 보존합니다. 알림과 Discord 기록은 유지됩니다.','nx-admin-danger nx-admin-delete-warning'));}else actions.append(deleteButton(()=>{focus.confirm=true;renderFeedback();},focus.busy,'건의사항 삭제',true));}
      target.append(targetIdentity({player:presentation.author||'작성자 기록 없음',handle:presentation.handle}),element('p',formatDate(event.createdAt,true),'nx-admin-muted nx-admin-centered'));
      if(event.processedAt)target.append(element('p','처리 '+formatDate(event.processedAt,true),'nx-admin-muted nx-admin-centered'));
      if(event.category||event.view||event.version)target.append(element('p',[{unit:'유닛조합 관련',builder:'빌더 관련'}[event.category],{unitboard:'유닛도감',checklist:'체크리스트',builder:'빌더'}[event.view],event.version].filter(Boolean).join(' · '),'nx-admin-muted nx-admin-centered'));
      for(const [title,content] of [['건의 제목',presentation.title],['건의 내용',presentation.body||'입력 없음']]){const section=element('section',undefined,'nx-admin-section');section.append(element('h3',title),element('p',content,'nx-admin-detail'));target.append(section);}
      return;
    }
    const root=get('nxFeedbackRows');root.replaceChildren();renderPagination(get('nxFeedbackPages'),data,page=>void loadFeedback(page));
    if(!data.rows.length){root.append(emptyMessage(data.loading?'조회 중…':'표시할 건의사항이 없습니다.'));return;}
    numberHeader(root,'feedback','작성자 · 제목',state.feedbackHistory?'처리 시각':'접수 시각','관리');
    for(const [index,event] of data.rows.entries()){const item=eventPresentation(event),{row,head}=rowHeader(item.author||'작성자 기록 없음',item.handle,item.title),actions=element('div',undefined,'nx-admin-actions'),controls=element('div',undefined,'nx-admin-row-controls');controls.append(rowIconButton('기록 보기','file-text',()=>{state.feedbackFocus={event,offset:scroll.scrollTop};renderFeedback();scroll.scrollTop=0;},undefined,data.loading));if(state.feedbackHistory)controls.append(historyDeleteButton('feedback',{id:event.id},'건의 처리 이력 삭제',data.loading,item.author||item.title));actions.append(element('small',formatDate(event.processedAt||event.createdAt)),controls);head.append(actions);root.append(numberRow(row,data,index));}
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
      const reject=rowIconButton('요청 반려','close',()=>select('reject'),'nx-admin-control nx-admin-danger'),approve=rowIconButton('삭제 승인','check',()=>select('approve'),'nx-admin-control nx-admin-success');
      reject.disabled=approve.disabled=busy||listState('deletions').loading;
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
      const identity=element('div',undefined,'nx-admin-request-identity');identity.append(element('strong',request.player||'기록 없음'));if(request.playerHandle)identity.append(element('small',request.playerHandle));
      const info=element('div',undefined,'nx-admin-request-info');info.append(identity,element('span',requestSummary(request),'nx-admin-muted'));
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
    get('nxAdminCheckTools').hidden=state.showingChecks;
    get('nxAdminCheckResults').hidden=!state.showingChecks;
    get('nxAdminOpenResults').hidden=!results.length&&!state.activeCheck;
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
  function renderEmergency() {
    const emergency=state.statuses.find(s=>s.name==='비상 인증');
    get('nxAdminEmergencyState').replaceChildren(statusText(emergency?.state||'unknown'));
    get('nxAdminEmergencyDetail').textContent=emergency?.detail||'현재 상태 미확인';
  }
  function moderationState() {
    return {history:false, mode:'release', focus:{},
      verified:null, unit:'days', busy:false, queued:null};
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
  function rowIconButton(title,glyph,action,style='nx-admin-control',disabled=false){
    const control=moderationButton('',action,style+' nx-admin-row-icon',disabled);control.setAttribute('aria-label',title);control.dataset.adminTooltip=title;control.append(icon(glyph));return control;
  }
  function rowHeader(title,handle,meta) {
    const row=element('article',undefined,'nx-admin-management-row');
    const head=element('div',undefined,'nx-admin-line');
    const text=element('div'), name=element('strong',title,'nx-admin-record-name');
    if(handle)name.append(element('small',handle));
    text.append(name);
    if(meta)text.append(element('p',meta,'nx-admin-muted'));
    head.append(text);row.append(head);
    return {row,head};
  }
  function recordSummary(record) {
    return [record.mode,record.difficulty,record.penance,record.stage].filter(value=>value!==null&&value!==undefined&&value!=='').join(' · ');
  }
  function renderManagedRecord(record,current) {
    const {row,head}=rowHeader(record.player,record.playerHandle,recordSummary(record));
    const actions=element('div',undefined,'nx-admin-actions');
    actions.append(element('small',formatDate(record.createdAt)));
    if(current.history){
      actions.append(historyDeleteButton('records',{id:record.id},'기록 삭제 이력 삭제',current.busy,record.player));
      row.append(element('p',(record.removalType==='approve'?'삭제 요청 승인':'관리자 직접 삭제')+' · 삭제 사유　'+(record.removalReason||'입력 없음'),'nx-admin-muted'));
    }else {
      const controls=element('div',undefined,'nx-admin-row-controls');
      controls.append(rowIconButton('기록 보기','file-text',()=>void openManagedRecord(record.id),undefined,current.busy));
      if(!record.deleteRequestId)controls.append(deleteButton(()=>void openManagedRecord(record.id,true),current.busy));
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
    row.append(backControl(goBack,current.busy),actions);
    row.insertBefore(element('time',formatDate(entry.createdAt,true),'nx-admin-muted nx-admin-record-time'),actions);
    target.append(row);
    if(focus.type==='detail'){
      if(entry.deleteRequestId)actions.append(moderationButton('삭제 요청 열기',()=>selectManagement('deletions',false)));
      else actions.append(deleteButton(()=>changeFocus('records',{...focus,type:'delete',fromDetail:true}),current.busy,'기록 삭제',true));
    }else if(focus.done){
      target.append(element('p',focus.done,'nx-admin-note'));
    }else{
      const commit=moderationButton('삭제 확정',()=>void mutateModeration('records','records/'+entry.id+'/remove',
        {reason:focus.reason?.trim()||''},focus),'nx-admin-control nx-admin-danger nx-admin-confirm-danger',current.busy);
      commit.setAttribute('aria-label','기록 삭제 확정');
      actions.append(moderationButton('취소',goBack,undefined,current.busy),commit);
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
    const focus=current.focus.restrictions, inline=focus?.type==='release'&&focus.inline, selected=inline&&focus.entry.id===entry.id;
    if(!history)head.firstElementChild.firstElementChild.append(element('small','누적 '+fmt.format(entry.attemptCount||1)+'회','nx-admin-accent'));
    if(entry.handle==='TEST')head.firstElementChild.append(element('small','[테스트]','nx-admin-accent'));
    const actions=element('div',undefined,'nx-admin-actions');
    actions.append(element('small',history?'누적 '+fmt.format(entry.attemptCount||1)+'회':restrictionStatus(entry),history?'nx-admin-accent':'nx-admin-restriction-active'));
    if(history){
      const activeRestriction=restrictionStatus(entry)==='제한 중',controls=element('div',undefined,'nx-admin-row-controls');
      const open=rowIconButton(entry.player+' 이력 보기','file-text',()=>void openRestrictionHistory(entry),undefined,current.busy);open.classList.add('nx-admin-history-open');controls.append(open);
      if(activeRestriction)controls.append(rowIconButton('해제','unlock',()=>void releaseFromHistory(entry),'nx-admin-control nx-admin-success',current.busy));
      else controls.append(rowIconButton('재등록','lock',()=>{
        get('nxRestrictionForm').reset();get('nxRestrictionHandle').value=entry.handle;current.unit='days';current.verified=null;
        selectRestrictionTab('release',true);
      },'nx-admin-control nx-admin-danger',current.busy));
      controls.append(historyDeleteButton('restrictions',{handle:entry.handle},'이용자 전체 이력 삭제',current.busy||activeRestriction,entry.player+' · '+entry.handle));actions.append(controls);head.append(actions);
    }else {
      const controls=element('div',undefined,'nx-admin-row-controls');
      if(selected){
        const commit=moderationButton('해제 확정',()=>void mutateModeration('restrictions','restrictions/'+entry.id+'/release',{reason:focus.reason?.trim()||''},focus),'nx-admin-control nx-admin-success',current.busy);
        commit.setAttribute('aria-label','제한 해제 확정');
        controls.append(moderationButton('취소',()=>changeFocus('restrictions',null,scroll.scrollTop),undefined,current.busy),commit);
      }else controls.append(rowIconButton('기록 보기','file-text',()=>changeFocus('restrictions',{type:'detail',entry,offset:scroll.scrollTop}),undefined,current.busy||inline),rowIconButton('해제','unlock',()=>changeFocus('restrictions',{type:'release',entry,inline:true,offset:scroll.scrollTop},scroll.scrollTop),'nx-admin-control nx-admin-success',current.busy||inline));
      actions.append(controls);head.append(actions);
    }
    if(selected){
      row.classList.add('nx-admin-release-open');
      row.append(restrictionDetails(entry,false),reasonField('해제 사유 (선택)',focus.reason,value=>{focus.reason=value;}));
    }else if(history)row.append(element('p','최근 상태　'+restrictionStatus(entry)+' · 최근 사유　'+(entry.reason||'입력 없음'),'nx-admin-muted'));
    else {
      const meta=element('div',undefined,'nx-admin-restriction-meta');
      meta.append(element('span','등록 사유　'+(entry.reason||'입력 없음')),element('span','만료　'+(entry.endsAt===null?'영구':formatDate(entry.endsAt))));row.append(meta);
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
  function restrictionDetails(entry,includeStatus=true,status=restrictionStatus(entry)) {
    const details=element('dl',undefined,'nx-admin-restriction-detail');
    for(const [label,value] of [['등록 번호','#'+entry.id],...(includeStatus?[['현재 상태',status]]:[]),['등록 일시',formatDate(entry.createdAt,true)],['제한 기간',entry.endsAt===null?'영구':Math.max(1,Math.floor((entry.endsAt-entry.createdAt)/86400000))+'일'],...(entry.endsAt===null?[]:[['만료 예정',formatDate(entry.endsAt,true)]]),['등록 사유',entry.reason||'미입력']])details.append(element('dt',label),element('dd',value));
    return details;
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
        row.append(element('p','등록 사유　'+(entry.reason||'입력 없음'),'nx-admin-muted'),element('p','등록　'+formatDate(entry.createdAt,true),'nx-admin-muted'),
          element('p','제한 기간　'+(entry.endsAt===null?'영구':Math.max(1,Math.floor((entry.endsAt-entry.createdAt)/86400000))+'일 · '+(status==='만료'?'만료 ':'예정 만료 ')+formatDate(entry.endsAt,true)),'nx-admin-muted'));
        if(entry.releasedAt)row.append(element('p','해제　'+formatDate(entry.releasedAt,true),'nx-admin-muted'),element('p','해제 사유　'+(entry.releaseReason||'입력 없음'),'nx-admin-muted'));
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
      target.append(element('h3','최종 등록 정보'),element('p','제한 기간 · '+focus.period),element('p','등록 사유 · '+(focus.reason||'미입력')));
      if(!focus.done)controls.append(moderationButton('취소',cancel,undefined,current.busy),moderationButton('제한 등록 확정',()=>void mutateModeration('restrictions','restrictions',
        {handle:focus.entry.handle,player:focus.entry.player,unit:focus.unit,amount:focus.amount,reason:focus.reason},focus),
        'nx-admin-control nx-admin-danger',current.busy));
    }else{
      target.append(element('h3','제한 상세 · 누적 '+fmt.format(focus.entry.attemptCount||1)+'회'),restrictionDetails(focus.entry,true,focus.done?'해제':restrictionStatus(focus.entry)));
      if(!focus.done){
        target.append(reasonField('해제 사유 (선택)',focus.reason,value=>{focus.reason=value;}));
        controls.append(moderationButton('취소',cancel,undefined,current.busy),moderationButton('제한 해제 확정',()=>void mutateModeration('restrictions',
          'restrictions/'+focus.entry.id+'/release',{reason:focus.reason?.trim()||''},focus),'nx-admin-control nx-admin-success',current.busy));
      }else target.append(element('p','해제 사유 · '+(focus.reason?.trim()||'미입력')));
    }
    if(focus.done)target.append(element('p',focus.done,'nx-admin-note'));
  }
  function renderModeration(key) {
    const current=state.moderation, focus=current.focus[key], records=key==='records';
    const inline=!records&&focus?.type==='release'&&focus.inline, fullFocus=Boolean(focus)&&!inline;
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
      const register=current.mode==='release';
      renderListHeading('nxRestrictionHeading',register?'등록·해제':'처리 이력');historyToggle('nxRestrictionHistoryToggle',!register,'등록·해제');
      get('nxRestrictionHistoryToggle').closest('.nx-admin-list-toolbar').hidden=Boolean(focus);get('nxRestrictionHistoryToggle').disabled=current.busy;renderListForm('restrictions','nxRestrictionSearch',data);
      renderHistoryTools('restrictions',!register&&!focus,current.busy);get('nxRestrictionForm').hidden=!register||fullFocus;
      get('nxRestrictionListing').hidden=fullFocus;
      get('nxRestrictionActiveTitle').hidden=!register;
      get('nxRestrictionSearch').hidden=fullFocus;
      for(const control of dialog.querySelectorAll('#nxRestrictionForm input,#nxRestrictionForm button,#nxRestrictionSearch input,#nxRestrictionSearch button'))control.disabled=Boolean(inline)||current.busy;
      const player=current.verified;
      get('nxRestrictionFields').hidden=!player;
      get('nxRestrictionIdentity').replaceChildren(...(player?[targetIdentity(player)]:[]));
      get('nxRestrictionAmount').disabled=Boolean(inline)||current.busy||current.unit==='permanent';
      for(const control of dialog.querySelectorAll('[data-restriction-unit]'))
        control.setAttribute('aria-pressed',String(control.dataset.restrictionUnit===current.unit));
      if(fullFocus)renderRestrictionFocus(target,focus,current);
      get('nxRestrictionReview').disabled=current.busy||!player||Boolean(inline);
    }
    if(!authToken||fullFocus){root.replaceChildren();return;}
    const entries=data.rows;
    const history=!records&&current.mode==='history';
    if(!entries.length){
      root.replaceChildren(emptyMessage(current.busy?'조회 중…':records?'표시할 기록이 없습니다.':
        history?'이용 제한 이력이 없습니다.':'현재 적용 중인 제한이 없습니다.'));
    }else {root.replaceChildren();if(records)numberHeader(root,current.history?'record-history':'records','기록 정보',current.history?'삭제 시각':'등록 시각','관리');else numberHeader(root,history?'restriction-history':'restrictions',history?'이용자 정보':'제한 정보',history?'누적 횟수':'상태','관리');root.append(...entries.map((entry,index)=>numberRow(records?renderManagedRecord(entry,current):renderRestriction(entry,current,history),data,index)));}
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
      if(active(epoch)&&input.value.trim()===handle)current.verified=response;
    });
  }
  function reviewRegistration() {
    const current=state.moderation,{unit,verified:entry}=current;
    if(!entry)return;
    const value=get('nxRestrictionAmount').value.trim(),amount=Number(value);
    if(unit!=='permanent'&&(!/^\d+$/.test(value)||amount<1||amount>(unit==='days'?3650:120))){
      note('nxRestrictionNote','지원하는 제한 기간을 선택해 주세요.');get('nxRestrictionAmount').focus();return;
    }
    const reason=get('nxRestrictionReason').value.trim();
    if(reason.length>20){note('nxRestrictionNote','등록 사유는 20자 이내로 입력해 주세요.');get('nxRestrictionReason').focus();return;}
    const period=unit==='permanent'?'영구':amount+(unit==='days'?'일':'개월');
    changeFocus('restrictions',{type:'register',entry,unit,amount,period,reason});
  }
  async function mutateModeration(key,path,body,focus) {
    await useModeration(key,async (current,epoch)=>{
      const result=await api(path,body);
      if(!active(epoch))return;
      focus.done=result.message||'처리했습니다.';
      state.summaryAt=null;void refresh(false);
      if(focus.type==='register'){
        get('nxRestrictionForm').reset();current.verified=null;current.unit='days';
      }
      if(focus.type!=='register'){const data=listState(listKey(key));data.rows=data.rows.filter(entry=>entry.id!==focus.entry.id);}
      try{await fetchModeration(key,epoch);}
      catch{focus.done+=' 목록을 다시 조회해 주세요.';}
      if(focus.inline){current.focus[key]=null;note(moderationViews[key][1],focus.done,'ok');}
    });
  }
  function selectRestrictionTab(mode,lookup=false) {
    const current=state.moderation;
    if(current.busy||!['release','history'].includes(mode))return;
    clearTimeout(searchTimer);closeKindMenu();if(!state.historyRemoval?.committing)state.historyRemoval=null;
    if(current.mode!==mode){
      current.mode=mode;get('nxRestrictionSearch').elements.q.value=listState(listKey('restrictions')).q;
    }
    changeFocus('restrictions',null);
    void loadModeration('restrictions').then(()=>{if(lookup&&state.moderation===current&&current.mode==='release')void lookupRestriction();});
  }
  function bindModeration() {
    for(const [view,id] of [['records','nxRecordSearch'],['restrictions','nxRestrictionSearch'],['deletions','nxRequestSearch'],['feedback','nxFeedbackSearch']])bindListForm(view,id);
    get('nxRecordHistoryToggle').addEventListener('click',()=>selectManagement('records',!state.moderation.history));
    get('nxRequestHistoryToggle').addEventListener('click',()=>selectManagement('deletions',!state.requestHistory));
    get('nxFeedbackHistoryToggle').addEventListener('click',()=>selectManagement('feedback',!state.feedbackHistory));
    get('nxRestrictionHistoryToggle').addEventListener('click',()=>selectRestrictionTab(state.moderation.mode==='history'?'release':'history'));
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
    const epoch=generation,refreshButton=dialog.querySelector('[data-admin-action="status"]');
    polling=true;refreshButton.disabled=true;clearTimeout(pollTimer);
    try {
      const tasks=[fetchEvents(epoch,force)];
      if(force||Date.now()-state.statusAt>=300000)tasks.push(fetchStatus(epoch));
      if(force&&tab==='records'&&!busy&&!state.moderation.busy&&!(state.management==='feedback'&&state.feedbackFocus)&&!(state.management==='records'&&state.moderation.focus.records))tasks.push(loadView(state.management,listState(listKey(state.management)).page));
      if(force&&tab==='restrictions'&&!state.moderation.focus.restrictions)tasks.push(loadModeration('restrictions'));
      await Promise.all(tasks);
    }finally{
      if(epoch===generation){polling=false;refreshButton.disabled=false;schedulePoll();}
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
      note('nxAdminStatusNote');renderDashboard();renderEmergency();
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
  dialog.addEventListener('pointerdown',event=>{if(!kindMenu.hidden&&!kindMenu.contains(event.target)&&!menuAnchor?.contains(event.target))closeKindMenu();hideTooltip();});
  dialog.addEventListener('pointerover',event=>showTooltip(event.target.closest('[data-admin-tooltip]')));
  dialog.addEventListener('pointerout',event=>{if(!event.target.closest('[data-admin-tooltip]')?.contains(event.relatedTarget))hideTooltip();});
  dialog.addEventListener('focusin',event=>showTooltip(event.target.closest('[data-admin-tooltip]')));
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
    }catch(error){if(epoch===generation&&dialog.open){loginNotice(error.message);form.elements.password.focus();}}
    finally{if(epoch===generation)setBusy(false);}
    if(active(epoch))void refresh(true);
  });
  dialog.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(event.target===dialog||button?.hasAttribute('data-admin-close')){logout();dialog.close();return;}
    if(!button||!token())return;
    if(button.dataset.adminCategory){changeCategory(button.dataset.adminCategory);return;}
    if(button.dataset.adminFilter){changeCategory(button.dataset.adminFilter,true);return;}
    if(button.dataset.adminTab){openTab(button.dataset.adminTab,true);return;}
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
    const index=tabs.indexOf(event.target);
    if(index<0||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowLeft'?-1:1)+tabs.length)%tabs.length;
    openTab(tabs[next].dataset.adminTab,true);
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
  for(const control of alertCategories)control.prepend(icon(categoryIcons[control.dataset.adminCategory]));
  for(const control of dialog.querySelectorAll('[data-management-tab]'))control.prepend(icon({records:'database',deletions:'deletion',feedback:'feedback'}[control.dataset.managementTab]));
  for(const title of dialog.querySelectorAll('[data-test-icon]'))title.prepend(icon(eventIcons[title.dataset.testIcon]||'key'));
  for(const [control,name] of [[get('nxAdminUnreadOnly'),'unread'],[get('nxAdminMarkAll'),'double-check'],[dialog.querySelector('[data-admin-action=reset-feed]'),'sync']])control.append(icon(name));
  bindModeration();
  window.NexusAdmin={logout,open};
  logout();
})();
