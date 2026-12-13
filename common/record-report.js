/* Shared Hall / ADMIN read-only record presentation. */
(() => {
  'use strict';
  if(window.NexusRecordReport)return;
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const HONOR_PENANCE_LEVELS=[0,10,17,19,20];
  const LABELS={all:'전체','solo-normal':'일반','solo-honor':'명예',coop:'협동전',tower:'도전의 탑',coral:'코랄',aiur:'아이어',xerus:'제루스'};
  const NORMAL_TIERS=[
    ['#C1D0DC','#60798D','#223240'],['#B4E4FF','#397FBE','#173753'],['#E2CBFF','#9160D1','#392454'],['#D8FFF1','#439F9C','#123E44'],['#FFF0B4','#C39946','#55401D'],['#FFD1B2','#C84E55','#562131'],['#FFF3D3','#B08DEB','#342653']
  ];
  const HONOR_TIERS=[['#D7B494','#956243','#3C2925'],['#E0EAF8','#7D94B4','#26364D'],['#FFE4A0','#B28A39','#4C3519'],['#F0B5FF','#A45AC7','#43204E'],['#FFF2CB','#D2A35A','#322A50']];
  const ABYSS_TIERS={'Abyss road':['#D9B8FF','#8861B1','#241735'],'Deep Abyss':['#C0B9FF','#6053A0','#17132C']};
  const FLOOR_TIERS={tower:['#D8EEFF','#6489B1','#21354B'],coral:['#F3D4AA','#A8754B','#4F3226'],aiur:['#D5F8E3','#50A78D','#20554D'],xerus:['#EBD1F8','#9969AF','#473251']};
  const STATS_LABELS={artifact:'유물 DPS',spec:'스펙 DPS',rate:'클리어 달성률'};
  let svgSequence=0;
  const stageUnit=category=>FLOOR_TIERS[category]?'층':'라운드';
  const artifact=r=>!FLOOR_TIERS[r.category]&&(r.battleMode?r.battleMode==='artifact':/^-[ ]유물 DPS: /m.test(r.reportText||''));
  function grade(r){
    if(r.category==='solo-honor') return ['B','A','S','X','XD'][HONOR_PENANCE_LEVELS.indexOf(r.penance)] || '';
    return Number(r.penance)===0?'RXD':r.penance<=16?`Ex ${r.penance}`:({17:'Ex M',18:'Le S',19:'Le SS',20:'Le SSS'})[r.penance]||'';
  }
  function tier(r){
    const honor=r.category==='solo-honor', floor=FLOOR_TIERS[r.category];
    const abyss=!floor&&!honor&&ABYSS_TIERS[r.difficulty], base=!floor&&!honor&&!abyss&&Number(r.penance)===0;
    const level=floor?3:honor?Math.max(0,HONOR_PENANCE_LEVELS.indexOf(r.penance)):r.penance<=9?0:r.penance<=13?1:r.penance<=16?2:r.penance-14;
    return {honor,floor,abyss,level,base,colors:abyss||(base?['#BECBD6','#697A89','#202B36']:floor||(honor?HONOR_TIERS[level]:NORMAL_TIERS[level])||NORMAL_TIERS[0])};
  }
  function rankShield(level,label,stage,base,paint,honor){
    const {metal,enamel,light,mid,dark}=paint;
    const split=level>=3&&!base&&label.includes(' ');
    const [prefix,rank]=split?label.split(' '):['',label];
    const reinforced=honor||level>=2, elite=honor?level>=2:level>=4;
    const fins=reinforced?`<path d="M29 45 16 54 13 92 29 119 49 134 38 102 33 69Z M151 45 164 54 167 92 151 119 131 134 142 102 147 69Z" fill="${dark}" stroke="${mid}" stroke-width="1.5"/><path d="M29 48 22 58 20 89 34 113 43 121 34 96 30 68Z M151 48 158 58 160 89 146 113 137 121 146 96 150 68Z" fill="${metal}" stroke="${light}" stroke-opacity=".65"/>`:'';
    const crown=elite?`<path d="M55 31 51 20 73 26 90 11 107 26 129 20 125 31 90 45Z" fill="${metal}" stroke="${mid}"/><path d="M90 11 104 25 90 39 76 25Z" fill="${metal}" stroke="${light}"/><path d="M90 11 104 25 90 23Z" fill="${light}"/>`:'';
    return `${fins}
      <path d="M90 13 124 28 155 45 158 80 147 118 125 143 90 166 55 143 33 118 22 80 25 45 56 28Z" fill="${dark}" stroke="${mid}" stroke-width="2"/>
      <path d="M90 20 148 50 151 80 140 115 90 156 40 115 29 80 32 50Z" fill="${metal}" stroke="${light}" stroke-opacity=".65"/>
      <path d="M90 32 137 55 140 79 131 111 90 145 49 111 40 79 43 55Z" fill="${enamel}" stroke="${light}" stroke-opacity=".65"/>
      <path d="M90 39 130 60 133 79 124 107 90 136 56 107 47 79 50 60Z" fill="none" stroke="${mid}"/>
      <path d="M33 50 43 55 40 76 29 70 M147 50 137 55 140 76 151 70" fill="${light}" opacity=".42"/>
      ${!base?`<path d="M33 83 39 103 54 121 M147 83 141 103 126 121" fill="none" stroke="${light}" stroke-width="2" opacity=".65"/>`:''}
      ${elite?`<path d="M51 122 90 156 129 122 90 145Z" fill="${metal}" stroke="${mid}"/>`:''}
      ${crown||`<path d="M90 26 100 37 90 48 80 37Z" fill="${base?mid:metal}" stroke="${light}" stroke-opacity=".8"/>`}
      ${honor&&level>=1||!honor&&level>=3?`<path d="M35 57 42 65 36 78 29 68Z M145 57 138 65 144 78 151 68Z" fill="${metal}" stroke="${light}"/>`:''}
      ${honor&&level>=3||!honor&&level>=5?`<path d="M30 83 39 93 32 104 23 94Z M150 83 141 93 148 104 157 94Z" fill="${light}" stroke="${mid}"/>`:''}
      ${honor&&level===4||!honor&&level===6?`<path d="M90 17 99 25 90 34 81 25Z" fill="#E8D1FF" stroke="${light}"/>`:''}
      ${prefix?`<text x="90" y="59" class="hof-emblem-grade" font-size="13" fill="${light}">${esc(prefix)}</text>`:''}
      <text x="90" y="85" class="hof-emblem-grade" fill="${light}" font-size="${prefix?27:label.length>4?24:29}">${esc(rank)}</text>
      <path d="M62 96h56" stroke="${light}" opacity=".4"/>
      <text x="90" y="123" class="hof-emblem-grade" fill="${light}" font-size="${String(stage).length>3?22:28}">${esc(stage)}</text>`;
  }

  function abyssCrest(r,paint){
    const {metal,enamel,light,mid,dark}=paint,deep=r.difficulty==='Deep Abyss',penance=Number(r.penance)>0?grade(r):'';
    return `<path d="M90 12 125 27 151 47 164 82 152 117 125 144 90 166 55 144 28 117 16 82 29 47 55 27Z" fill="${dark}" stroke="${mid}" stroke-width="2"/>
      <path d="M90 20 120 34 143 52 155 82 145 112 120 137 90 155 60 137 35 112 25 82 37 52 60 34Z" fill="${metal}" stroke="${light}" stroke-opacity=".7"/>
      <path d="M90 33 126 50 139 80 128 111 90 142 52 111 41 80 54 50Z" fill="${enamel}" stroke="${mid}"/>
      <path d="M90 40 118 55 130 80 119 107 90 132 61 107 50 80 62 55Z" fill="none" stroke="${light}" stroke-opacity=".35"/>
      <path d="M29 47 47 39 44 61 33 72 44 87 31 97 39 112 53 121 35 112 25 82Z M151 47 133 39 136 61 147 72 136 87 149 97 141 112 127 121 145 112 155 82Z" fill="${metal}" stroke="${mid}"/>
      <path d="M29 48 38 59 30 74 42 85 M151 48 142 59 150 74 138 85 M54 137 64 122 71 132 M126 137 116 122 109 132" fill="none" stroke="${light}" stroke-width="1.5"/>
      ${deep?`<path d="M55 27 39 17 24 36 29 55 47 43Z M125 27 141 17 156 36 151 55 133 43Z" fill="${metal}" stroke="${light}"/><path d="M16 82 27 70 35 95 28 117 17 104Z M164 82 153 70 145 95 152 117 163 104Z" fill="${dark}" stroke="${light}"/>`:''}
      <path d="M90 12 105 29 90 46 75 29Z" fill="${metal}" stroke="${light}"/><path d="M90 12 105 29 90 27Z" fill="${light}"/><path d="M90 27 105 29 90 46Z" fill="${dark}"/>
      <path d="M60 137 90 155 120 137 90 143Z" fill="${metal}"/>
      <text x="90" y="${penance?70:85}" class="hof-emblem-grade" font-size="${deep?21:24}" fill="${light}">${deep?'D.ABYSS':'ABYSS'}</text>
      ${penance?`<text x="90" y="89" class="hof-emblem-grade" font-size="15" fill="${light}">${esc(penance)}</text>`:''}
      <path d="M62 96h56" stroke="${light}" opacity=".4"/>
      <text x="90" y="123" class="hof-emblem-grade" font-size="${String(r.stage).length>3?22:28}" fill="${light}">${esc(r.stage)}</text>`;
  }

  function locationCrest(category, paint){
    const {metal, enamel, light, mid, dark, orbit, clip} = paint;
    const frame = `<path d="M90 16 135 34 153 79 135 124 90 142 45 124 27 79 45 34Z" fill="${enamel}" stroke="${metal}" stroke-width="2"/>
      <path d="M90 23 130 39 146 79 130 119 90 135 50 119 34 79 50 39Z" fill="none" stroke="${light}" opacity=".45"/>
      <path d="M90 11l5 5-5 5-5-5Zm0 126 5 5-5 5-5-5Z" fill="${light}"/>`;
    if(category==='tower') return frame + `
      <path d="M49 119h82m-73-7h64m-57-7h50" stroke="${light}" opacity=".52"/>
      <path d="M63 104l6-9 3-29 8-8 2-18 8-13 8 13 2 18 8 8 3 29 6 9Z" fill="${metal}" stroke="${light}"/>
      <path d="M90 30v74h27l-6-9-3-29-8-8-2-18Z" fill="${dark}"/>
      <path d="m90 46 4 9-4 9-4-9Zm0 24 6 14-6 14-6-14Z" fill="${light}"/>
      <path d="M65 105h50l-11 10H76Z" fill="${metal}"/>`;
    const surface = {
      coral: `<path d="M49 72q21-23 40-13t42-6v17q-20 15-41 7T49 86Z M50 105q23-16 40-7t41-6v28H50Z" fill="${mid}"/>
        <path d="m69 51 8 19-8 14 16 19-2 16m24-67-11 20 15 17-9 20" fill="none" stroke="${light}" opacity=".78"/>`,
      aiur: `<path d="m55 57 29-13 17 21-12 16-22 2-12 15Zm65 16 18 18-15 32-24-12 2-19Z" fill="#518276" stroke="#90d0ae"/>
        <path d="M88 46q23 26 20 72M56 69q28 36 68 28" fill="none" stroke="${light}" opacity=".35"/>`,
      xerus: `<path d="M45 75q22-20 46-10t44-5v15q-20 17-44 8t-46 10Zm5 25q21-14 40-3t42-7v14q-21 20-42 9t-40 2Z" fill="${mid}"/>
        <path d="M60 64q18 24 11 54m41-64q-14 24 12 51" fill="none" stroke="${light}" opacity=".48"/>`
    };
    const foreground = {
      coral: `<path d="M45 105Q57 84 90 76t45-17" fill="none" stroke="${light}" stroke-width="1.8"/>`,
      aiur: `<path d="m90 43 14 36-14 29-14-29Z" fill="${metal}" stroke="${light}"/><path d="M90 43v65L76 79Z" fill="${dark}"/><path d="m70 61 5 17-5 10-5-10Zm40 0 5 17-5 10-5-10Z" fill="${light}"/>`,
      xerus: `<path d="M60 49q-17 38 30 76-24-31-16-55l-9 6Zm60 0q17 38-30 76 24-31 16-55l9 6Z" fill="${metal}" stroke="${light}" stroke-width=".7"/><path d="m90 61 9 18-9 20-9-20Z" fill="${dark}" stroke="${light}"/><path d="m90 72 3 7-3 7-3-7Z" fill="${light}"/>`
    };
    return frame + `<ellipse cx="90" cy="80" rx="56" ry="16" transform="rotate(-29 90 80)" fill="none" stroke="${metal}"/>
      <circle cx="90" cy="79" r="36" fill="${orbit}" stroke="${light}"/>
      <g clip-path="${clip}">${surface[category]}</g>${foreground[category]}`;
  }

  function emblem(r,{honor,floor,abyss,level,base,colors:[light,mid,dark]}){
    const id = `hof${++svgSequence}`;
    const paint = {light,mid,dark,metal:`url(#${id}m)`,enamel:`url(#${id}e)`,orbit:`url(#${id}p)`,clip:`url(#${id}c)`};
    const location = floor && r.category !== 'tower';
    const motif=floor?`<path d="M90 8 143 33 163 82 146 135 90 172 34 135 17 82 37 33Z" fill="${paint.enamel}" stroke="${paint.metal}" stroke-width="3"/><path d="M90 17 136 39 154 82 139 130 90 162 41 130 26 82 44 39Z" fill="none" stroke="${mid}"/><g transform="translate(32.4 7) scale(.64)">${locationCrest(r.category,paint)}</g><path d="M62 109h56" stroke="${light}" opacity=".35"/><text x="90" y="136" class="hof-emblem-grade" font-size="28" fill="${light}">${esc(r.stage)}</text><text x="90" y="153" class="hof-emblem-grade" font-size="10" fill="${light}">FLOOR</text>`:abyss?abyssCrest(r,paint):rankShield(level,grade(r),r.stage,base,paint,honor);
    return `<svg class="hof-emblem" viewBox="10 5 160 170" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="${id}m" x1="12%" y1="0%" x2="78%" y2="100%">
          <stop stop-color="${light}"/><stop offset=".26" stop-color="${mid}"/><stop offset=".42" stop-color="${light}"/>
          <stop offset=".53" stop-color="${mid}"/><stop offset=".75" stop-color="${dark}"/><stop offset="1" stop-color="${light}"/>
        </linearGradient>
        <linearGradient id="${id}e" x2="0%" y2="100%">
          <stop stop-color="${dark}"/><stop offset="1" stop-color="#0c1119"/>
        </linearGradient>
        <radialGradient id="${id}a">
          <stop stop-color="${mid}" stop-opacity="${base ? .05 : .13}"/><stop offset="1" stop-color="${mid}" stop-opacity="0"/>
        </radialGradient>
        ${location?`<radialGradient id="${id}p" cx="35%" cy="28%" r="72%"><stop stop-color="${light}"/><stop offset=".52" stop-color="${mid}"/><stop offset="1" stop-color="${dark}"/></radialGradient>
        <clipPath id="${id}c"><circle cx="90" cy="79" r="36"/></clipPath>`:''}
      </defs>
      <ellipse cx="90" cy="90" rx="87" ry="87" fill="url(#${id}a)"/>${motif}
    </svg>`;
  }
  const GLYPH_PATHS={trophy:'M7 3h10v8a5 5 0 0 1-10 0z M7 5H3v3a4 4 0 0 0 4 4m10-7h4v3a4 4 0 0 1-4 4M12 16v4m-5 1h10',solo:'m4 3 16 16-2 2L2 5z M15 14l5-11 2 2-10 14 M2 17l5 5 M17 2l5 5',coop:'M8 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6m8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6M2 21v-4a6 6 0 0 1 12 0v4m1-9a6 6 0 0 1 7 5v4',tower:'M5 22h14l-2-13 2-6h-4v3H9V3H5l2 6z M7 10h10m-7 12v-6h4v6',planet:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 15C-2 19 5 24 16 14S26 0 18 5',all:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',mine:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 22v-3a8 8 0 0 1 16 0v3',stats:'M3 3v18h18M7 17v-6h3v6m3 0V7h3v10m3 0V4h2v13',upload:'M12 16V3m-5 5 5-5 5 5M3 16v5h18v-5',arrow:'m9 5 7 7-7 7',back:'M20 12H4m7-7-7 7 7 7',normal:'M12 2l8 4v7c0 4-4 7-8 9-4-2-8-5-8-9V6z M8 12l4 4 4-4',honor:'M3 6l5 4 4-7 4 7 5-4-3 13H6z M7 22h10',coral:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20M4 9l6-3 3 5-4 4 5 5m5-13-4 6 4 3',aiur:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20M12 4l4 8-4 8-4-8z',xerus:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20M5 5q-3 9 7 14Q6 12 8 7m11-2q3 9-7 14 6-7 4-12',lock:'M5 10h14v11H5z M8 10V6a4 4 0 0 1 8 0v4 M12 14v3',logout:'M10 3H4v18h6 M9 12h13m-5-5 5 5-5 5'};
  function glyph(name){
    return `<svg class="hof-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${GLYPH_PATHS[name]||GLYPH_PATHS.all}"/></svg>`;
  }
  function recordMetrics(record){
    const label=STATS_LABELS[artifact(record)?'artifact':'spec'];
    const report=record.reportText||'';
    const clear=report.split(/\r?\n\s*\r?\n/).find(section=>section.trimStart().startsWith('클리어 기록'))||report;
    const match=clear.match(new RegExp(`^- ${label}: ([^\\r\\n]+)`,'m'));
    return {label,dps:match?.[1].trim()||'—',rate:clear.match(/^- 클리어 달성률: ([^\r\n]+)/m)?.[1].trim()||'—'};
  }

  function playerIdentity(record,review=false){
    const player=esc(record.player||'플레이어명');
    if(record.handleTemporary===1||record.handleTemporary===true)return `<span>${player} <small class="hof-player-handle">(임시 인증)</small></span>`;
    if(!review&&!record.playerHandle)return `<span>${player}</span>`;
    const handle=record.playerHandle?esc(record.playerHandle):'고유번호 미등록';
    return `<span class="hof-player-identity">${player}<small class="hof-player-handle">${handle}</small></span>`;
  }

  function cardCore(r,rank,metrics){
    const {floor,honor,abyss}=rank;
    const heading=floor?(r.category==='tower'?'도전의 탑':LABELS[r.category]):r.difficulty;
    const gradeLabel=floor||abyss&&Number(r.penance)===0?'':grade(r);
    const parts=String(r.mode||'').split(' · '), people=r.category==='coop'?parts.find(part=>/^\d+인$/.test(part)):'';
    const modeLabel=honor?'명예 모드':r.category==='coop'?`협동 모드${people?` · ${people}`:''}`:'일반 모드';
    const mode=parts.filter(part=>part!==people).map(part=>part===(honor?'개인전 (명예)':'개인전 (일반)')?'개인전':part).join(' · ');
    const context=`<span class="hof-card-context is-combat"><small>${esc(modeLabel)}</small><strong title="${esc(r.mode)}" aria-label="${esc(r.mode)}">${esc(mode)}</strong></span>`;
    return `      <span class="hof-card-core">
        <span class="hof-card-info">
          ${context}
          <span class="hof-card-difficulty"><small>난이도</small><strong class="hof-card-title">${esc(heading)}</strong></span>
          <span class="hof-visually-hidden">${esc(r.stage)}${stageUnit(r.category)} ${esc(gradeLabel)}</span>
          <span class="hof-card-metrics">
            <span><span data-hof-dps-label>${metrics.label}</span><strong data-hof-dps>${esc(metrics.dps)}</strong></span>
            <span><span>달성률</span><strong data-hof-rate>${esc(metrics.rate)}</strong></span>
          </span>
        </span>
        <span class="hof-card-emblem">${emblem(r,rank)}</span>
      </span>`;
  }
  function reportHtml(record,leadingCard=''){
    const sections=record.reportText.split(/\r?\n\s*\r?\n/).filter(part=>part.trim()).map(part=>part.split(/\r?\n/));
    const combat=['solo-normal','solo-honor','coop'].includes(record.category);
    const heading=FLOOR_TIERS[record.category]?(record.category==='tower'?'도전의 탑':LABELS[record.category]):record.difficulty;
    const table=(headers,rows)=>`<table class="hof-report-table"><thead><tr>${headers.map(label=>`<th scope="col">${esc(label)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
    const groups=[['빌드 설정','재화 현황'],['이달의 룬 효과','강화 효과','선택 버프']];
    const rendered=sections.map(([title,...lines])=>{
      const sanctuary=title==='성소 정보',units=title.startsWith('선택 유닛 정보'),clear=title==='클리어 기록';
      const section=clear?'<div class="hof-report-clear">':`<div class="hof-report-subsection"><h5>${esc(title==='빌드 설정'?'룬 정보':title)}</h5>`;
      const values=sanctuary||units?lines.map(line=>line.replace(/^\s*- /,'').split(' · ')):[];
      if(sanctuary&&values.length&&values.every(c=>c.length===6&&/^\d+$/.test(c[0])&&/^\d+ ~ \d+$/.test(c[1])&&[2,4].every(i=>c[i]==='—'?c[i+1]==='—':/^\d+$/.test(c[i+1])))){
        const rows=values.map(([slot,range,skill1,count1,skill2,count2])=>`<tr><th scope="row">${esc(slot)}</th><td>${esc(range)}</td><td>${esc(skill1==='—'?'—':`${skill1} ${count1}회`)}</td><td>${esc(skill2==='—'?'—':`${skill2} ${count2}회`)}</td></tr>`).join('');
        return section+table(['슬롯 번호',combat?'라운드 구간':'층 구간','1번 스킬 · 사용 횟수','2번 스킬 · 사용 횟수'],rows)+'</div>';
      }
      if(units&&values.length){
        const groups=[];let valid=true;
        for(const c of values){
          if((c.length===4||c.length===6)&&/^\d+$/.test(c[0])&&/^강화 /.test(c[3])&&(c.length===4||/^돌파 /.test(c[4]))){
            groups.push({cells:[c[0],c[1],c[2],c[3].slice(3)],members:c.length===6?[['',c[4].slice(3),c[5]]]:[]});
          }else if(c.length===3&&/^\d+번$/.test(c[0])&&/^돌파 /.test(c[1])&&groups.length&&groups.at(-1).members.every(m=>m[0])){
            groups.at(-1).members.push([c[0],c[1].slice(3),c[2]]);
          }else{valid=false;break;}
        }
        if(valid&&groups.length&&groups.every(g=>g.members.length)){
          const expanded=groups.some(g=>g.members[0][0]);
          const display=value=>/^(?:0(?:\.0+)?|없음)$/.test(value)?'-':value;
          const rows=groups.map(({cells,members})=>{
            const span=members.length>1?` rowspan="${members.length}"`:'';
            return members.map(([number,limit,jewel],i)=>`<tr>${i===0?`<th scope="row"${span}>${esc(cells[0])}</th>${cells.slice(1).map((c,index)=>`<td${span}>${esc(index===2?display(c):c)}</td>`).join('')}`:''}${expanded?`<td>${esc(number?number.replace(/번$/,'기'):parseInt(cells[2],10)>1?'공통':'1기')}</td>`:''}<td>${esc(display(limit))}</td><td>${esc(display(jewel))}</td></tr>`).join('');
          }).join('');
          return section+table(['슬롯 번호','유닛명','마리수','강화',...(expanded?['개체']:[]),'한계 돌파','전설·신화 쥬얼'],rows)+'</div>';
        }
      }
      const metrics=clear&&leadingCard?recordMetrics(record):null;
      const rows=lines.map(line=>{
        const nested=/^\s+- /.test(line), value=line.replace(/^\s*- /,'');
        const split=value.indexOf(': ');
        if(split>=0){const label=value.slice(0,split),data=value.slice(split+2);if(title==='선택 버프')return data.split(' · ').map(buff=>`<div><dt>${esc(label)}</dt><dd>${esc(buff)}</dd></div>`).join('');if(title==='클리어 기록'&&label==='모드 난이도'){const divider=record.mode&&data.startsWith(`${record.mode} · `)?record.mode.length:data.lastIndexOf(' · ');if(divider>=0){const mode=data.slice(0,divider),difficulty=data.slice(divider+3);return `${metrics&&mode===record.mode?'':`<div><dt>모드</dt><dd>${esc(mode)}</dd></div>`}${metrics&&difficulty===heading?'':`<div><dt>난이도</dt><dd>${esc(difficulty)}</dd></div>`}`;}}if(metrics&&((label===metrics.label&&data.trim()===metrics.dps)||(label==='클리어 달성률'&&data.trim()===metrics.rate)))return '';return `<div><dt>${esc(label)}</dt><dd>${esc(data)}</dd></div>`;}
        if(title==='이달의 룬 효과'||title==='강화 효과'){const match=/^(4월|9월|오버핸스|강화의 달인) (.+)$/.exec(value);if(match)return `<div><dt>${esc(match[1])}</dt><dd>${esc(match[2])}</dd></div>`;}
        const cells=value.split(' · ');
        return cells.length>1?`<div class="hof-report-line${nested?' is-nested':''}"><dd>${cells.map(cell=>`<span>${esc(cell)}</span>`).join('')}</dd></div>`:`<div class="hof-report-line"><dd>${esc(value)}</dd></div>`;
      });
      const metricIndex=title==='클리어 기록'?lines.findIndex(line=>/^\s*- (스펙 DPS|유물 DPS): /.test(line)):-1;
      if(metricIndex>=0){
        const battle=combat?`<div><dt>전투 모드</dt><dd>${lines[metricIndex].includes('유물 DPS:')?'유물':'일반'}</dd></div>`:'';
        return section+`<div class="hof-report-subsection"><h5>기록 요약</h5><dl>${rows.slice(0,metricIndex).join('')}${battle}</dl></div><div class="hof-report-subsection"><h5>성과 요약</h5><dl>${rows.slice(metricIndex).join('')}</dl></div></div>`;
      }
      return section+`<dl>${rows.join('')||'<div class="hof-report-line"><dd>없음</dd></div>'}</dl></div>`;
    });
    const grouped=new Map(groups.flat().map(title=>[title,[]]));
    let clear='',combatInfo='';const remaining=[];
    rendered.forEach((content,i)=>{
      const title=sections[i][0];
      if(title==='클리어 기록')clear+=content;
      else if(grouped.has(title))grouped.get(title).push(content);
      else if(title==='성소 정보'||title.startsWith('선택 유닛 정보'))combatInfo+=content;
      else remaining.push(content);
    });
    const columns=groups.map(titles=>titles.map(title=>grouped.get(title).join('')).join(''));
    return `<div class="hof-report"><div class="hof-report-section hof-report-top"><h4>클리어 기록${leadingCard?`<span class="hof-report-player${record.handleVerified===1||record.handleVerified===true?' is-handle-verified':''}">${glyph('mine')}${playerIdentity(record,!!record.id)}</span>`:''}</h4>${leadingCard||clear?`<div class="hof-report-columns">${leadingCard?`<div class="hof-detail-summary">${leadingCard}</div>`:''}${clear}</div>`:''}${columns.some(Boolean)?`<div class="hof-report-columns">${columns.filter(Boolean).map(content=>`<div>${content}</div>`).join('')}</div>`:''}${combatInfo?`<div class="hof-report-combat">${combatInfo}</div>`:''}${remaining.join('')}</div></div>`;
  }
  function detail(record){
    return reportHtml(record,`<div class="hof-card">${cardCore(record,tier(record),recordMetrics(record))}</div>`);
  }
  window.NexusRecordReport={FLOOR_TIERS,HONOR_TIERS,tier,grade,stageUnit,artifact,glyph,recordMetrics,playerIdentity,cardCore,reportHtml,detail};
})();
