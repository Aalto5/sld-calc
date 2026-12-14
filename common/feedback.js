/* 공통 건의하기 */
(()=>{
    'use strict';
    if(window.NexusFeedback)return;
    const getEl=id=>document.getElementById(id);
    const dialog=getEl('creatorInfoDialog'),form=getEl('feedbackForm'),trigger=getEl('btnGlobalFeedback'),presetTrigger=getEl('traitPresetFeedbackOpen');
    const subjectCount=getEl('feedbackSubjectCount'),contentCount=getEl('feedbackCount'),submitButton=form.querySelector('[type="submit"]');

    /* 진입 및 화면 상태 */
    function syncFeedbackButton(){
        if(!trigger)return;
        const builder=window.NEXUS_WINDOW_MODE==='builder'||document.querySelector('.gh-nav-btn[aria-current="page"]')?.dataset.view==='builder';
        trigger.hidden=builder;
        if(presetTrigger)presetTrigger.hidden=false;
    }
    function openFeedback(){
        syncFeedbackButton();
        if(trigger.hidden&&presetTrigger?.hidden!==false)return;
        if(window.DpsPreset?.closeManager()===false)return;
        if(dialog.open)return;
        const view=window.NEXUS_WINDOW_MODE==='builder'?'builder':document.querySelector('.gh-nav-btn[aria-current="page"]')?.dataset.view||'unitboard';
        form.dataset.view=view;
        form.elements.category.value=view==='builder'?'builder':'unit';
        refreshFeedback();dialog.showModal();
    }
    function refreshFeedback(){
        subjectCount.textContent=`${form.elements.subject.value.length} / 60`;
        contentCount.textContent=`${form.elements.content.value.length} / 1000`;
        const player=window.NexusPlayer,profile=player.playerProfile();
        const usable=player.profileUsable(profile),restricted=!!player.restrictionFor(profile)||!!player.ipRestriction?.();
        for(const el of form.querySelectorAll('[name=category],[name=subject],[name=content]'))el.disabled=!!form.dataset.sending||restricted;
        form.elements.player.value=usable?profile.player:'';
        submitButton.disabled=!!form.dataset.sending||!usable||!form.elements.category.value||!['player','subject','content'].every(name=>form.elements[name].value.trim());
    }

    /* 건의 전송 */
    async function sendFeedback(event){
        event.preventDefault();
        if(form.dataset.sending||submitButton.disabled)return;
        const data=Object.fromEntries(new FormData(form));for(const name of ['player','subject','content'])data[name]=data[name].trim();
        data.view=form.dataset.view;data.version=window.APP_VERSION;
        form.dataset.sending='1';refreshFeedback();submitButton.querySelector('span').textContent='전송 중…';
        for(const el of form.elements)el.disabled=true;
        try{
            const verified=await window.NexusPlayer.ensureLookup();const {handle,player,checkedAt,proof}=verified;
            data.player=player;data.handleLookup={handle,checkedAt,proof};
            const headers={'Content-Type':'application/json',Authorization:`Bearer ${window.NexusPlayer.owner()}`};
            const res=await fetch(window.NexusPlayer.API_URL+'/feedback',{method:'POST',headers,body:JSON.stringify(data),signal:AbortSignal.timeout(15000)});
            const result=await res.json();if(!res.ok||!result.ok){window.NexusPlayer.restrictionResponse(result);throw Error(res.status===422?'플레이어 정보를 다시 확인해 주세요.':result.error||'전송에 실패했습니다.');}
            form.elements.subject.value='';form.elements.content.value='';dialog.close();showToast('건의 사항이 제작자에게 전달되었습니다.','ok',undefined,'건의하기');
        }catch(error){showToast(error.message||'건의 전송에 실패했습니다.','err',undefined,'건의하기');}
        finally{delete form.dataset.sending;for(const el of form.elements)el.disabled=false;submitButton.querySelector('span').textContent='건의 전송';refreshFeedback();syncFeedbackButton();}
    }

    /* 이벤트 연결 및 초기화 */
    presetTrigger?.addEventListener('click',openFeedback);
    form.addEventListener('input',refreshFeedback);
    window.addEventListener('nexus-player-change',()=>{if(!form.dataset.sending)refreshFeedback();});
    dialog.addEventListener('close',()=>{if(document.querySelector('.gh-nav-btn[aria-current="page"]')?.dataset.view==='builder')getEl('btnGlobalPreset')?.focus({preventScroll:true});});
    form.addEventListener('submit',sendFeedback);
    dialog.addEventListener('cancel',e=>{if(form.dataset.sending)e.preventDefault();});
    trigger.addEventListener('click',openFeedback);
    dialog.addEventListener('click',e=>{if((e.target===e.currentTarget||e.target.closest('[data-action="closeCreatorInfo"]'))&&!form.dataset.sending)e.currentTarget.close();});
    window.NexusFeedback={sync:syncFeedbackButton,open:openFeedback};
    syncFeedbackButton();
})();
