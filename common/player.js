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

  /* API 상태·비상 인증 */
  function authStatus(){return authState;}
  function restrictionFor(profile=playerProfile()){return profile?restrictions.get(profile.handle)||null:null;}
  function restrictionMessage(restriction){if(restriction.endsAt===undefined)return '현재 서비스 이용이 제한되었습니다.';return `제한 사유: ${restriction.reason||'입력 없음'}\n만료: ${restriction.endsAt===null?'영구':new Date(restriction.endsAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})}`;}
  function applyRestriction(handle,restriction){
    const previous=restrictions.get(handle);
    restrictions.set(handle,restriction);
    return previous===undefined||JSON.stringify(previous)!==JSON.stringify(restriction);
  }
  function restrictionResponse(data,handle=playerProfile()?.handle){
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
        if(response.ok){const data=await response.json();if(['up','down','unknown'].includes(data.state)&&typeof data.emergency==='boolean'&&Number.isSafeInteger(data.outageSince)&&Number.isSafeInteger(data.checkedAt)){next=data;if(handle&&Object.hasOwn(data,'restriction')&&owner()===token&&playerProfile()?.handle===handle&&restrictions.get(handle)===previousRestriction)restrictionChanged=applyRestriction(handle,data.restriction);}}
      }catch{}
      const changed=restrictionChanged||JSON.stringify(authState&&[authState.state,authState.emergency,authState.outageSince])!==JSON.stringify(next&&[next.state,next.emergency,next.outageSince])||!!(next?.emergency&&Date.now()-authFetchedAt>=120000);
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
    if(!res.ok||!data){const error=Error(data?.error||'닉네임 조회에 실패했습니다. 다시 시도해 주세요.');error.status=res.status;if(data?.code==='upload_restricted'&&handle===playerProfile()?.handle&&owner()===token)await refreshAuthStatus(true);throw error;}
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
    if(restrictionFor(profile))throw Error('현재 서비스 이용이 제한되었습니다.');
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
    const summary=find('summary'),editor=find('editor'),name=find('name'),suffix=find('suffix'),edit=find('edit'),input=find('handle'),lookup=find('lookup'),cancel=find('cancel'),status=find('status');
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
      summary.hidden=editing;editor.hidden=!editing;summary.dataset.auth=restriction?'restricted':temporary?(usable?'temporary':'reauth'):'normal';edit.textContent=restriction?'이용\n제한':temporary&&!usable?'재인증':'인증\n변경';edit.disabled=!!restriction;
      name.replaceChildren();suffix.replaceChildren();
      if(profile){
        const text=document.createElement('span'),label=document.createElement('span'),value=document.createElement('strong');
        text.textContent=temporary&&!usable?'재인증 필요':profile.player;text.title=profile.player;name.append(text);
        label.textContent=temporary?'인증 상태':'고유번호';value.textContent=temporary?(usable?'임시 인증':authState?.state==='up'?'API 복구':'확인 필요'):profile.handle;value.title=value.textContent;suffix.append(label,value);
      }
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
  window.setInterval(()=>{if(!document.hidden&&(playerProfile()||Array.from(document.querySelectorAll('[data-player-editor-root]')).some(root=>root.getClientRects().length)))void refreshAuthStatus(true);},60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&playerProfile())void refreshAuthStatus(true);});
  window.addEventListener('storage',event=>{if(event.key===null||[OWNER_KEY,LOOKUP_KEY,PLAYER_KEY].includes(event.key)){restrictions.delete(TEMP_HANDLE);notifyProfile();void refreshAuthStatus(true);}});
  window.NexusPlayer=Object.freeze({validateOwnership,backupOwnership,restoreOwnership,linkBackupHandle,ownershipKeys:Object.freeze([OWNER_KEY,PLAYER_KEY,LOOKUP_KEY]),API_URL,OWNER_KEY,PLAYER_KEY,LOOKUP_KEY,HANDLE_PREFIX,HANDLE_SUFFIX,OWNER_TOKEN_PATTERN,owner,validLookup,nicknameHistory,storedLookup,requestHandleLookup,requestEnteredHandle,playerProfile,localProfileUsable,profileUsable,restrictionFor,restrictionMessage,restrictionResponse,authStatus,refreshAuthStatus,TEMP_HANDLE,confirmPlayerHandle,savePlayerHandle,confirmedLookup,ensureLookup,notifyProfile,bindProfileEditor});
  void refreshAuthStatus();
})();
