(function(root) {
  'use strict';

  const eur=new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'});
  const shortDate=new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'short',timeZone:'UTC'});
  const amount=x=>Number.isFinite(x)?eur.format(x):'—';
  const svgNS='http://www.w3.org/2000/svg';
  const icons={
    wallet:'M4 6h15v12H4z M4 8l12-3 M14 10h6v5h-6z', income:'M12 4v13 M6 11l6 6 6-6 M4 21h16',
    expense:'M12 20V7 M6 13l6-6 6 6 M4 3h16', calendar:'M4 6h16v14H4z M7 4v4 M17 4v4 M4 10h16 M8 14h2 M14 14h2',
    savings:'M4 12a3 3 0 0 1 3-3h3l5-4v4h2l3 3v3h-2l-1 4H7l-1-4H4z M15 12h.1 M9 9V7',
    goal:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
    shield:'M12 3l7 3v5c0 5-3 7-7 10-4-3-7-5-7-10V6z M9 12l2 2 4-4',
    brief:'M4 19V5m0 14h16M7 15l4-4 3 2 5-6',
    backup:'M4 16v4h16v-4M12 3v12m-4-4 4 4 4-4',
    bell:'M5 17h14l-2-3V9a5 5 0 0 0-10 0v5l-2 3Zm5 3a2 2 0 0 0 4 0'
  };
  const views={home:'Accueil',planning:'Planification',savings:'Épargne',goals:'Objectifs',plus:'Plus'};
  function add(parent,tag,text,cls) {
    const el=document.createElement(tag);
    if (text!=null) el.textContent=text;
    if (cls) el.className=cls;
    if (parent) parent.append(el);
    return el;
  }
  function icon(parent,name) {
    const img=document.createElementNS(svgNS,'svg');
    const attrs={viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':1.65,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false',class:'om-icon'};
    for(const [k,v] of Object.entries(attrs)) img.setAttribute(k,v);
    const path=document.createElementNS(svgNS,'path');path.setAttribute('d',icons[name] || icons.wallet);
    img.append(path);parent.append(img);
  }
  function button(parent,label,attr,value='',cls='om-action') {
    const el=add(parent,'button',label,cls);
    el.type='button'; el.setAttribute(attr,value); return el;
  }
  function textFormat(value){return typeof value==='number'?amount(value):value??'—';}
  function card(parent,title,cls='om-card') {
    const c=add(parent,'section',null,cls);
    if(title)add(c,'h2',title,'om-card-title');
    return c;
  }
  function hero(parent,title,value,detail,action) {
    const el=card(parent,null,'om-card om-hero');
    add(el,'h2',title,'om-card-title');
    add(el,'strong',textFormat(value),'om-hero-figure');
    if(detail)add(el,'p',detail,'om-note');
    if(action)button(el,action.label,action.attr,action.value,'om-action om-hero-action');
    return el;
  }
  function metrics(parent,entries,label) {
    const grid=add(parent,'div',null,'om-metrics');
    grid.setAttribute('role','group');grid.setAttribute('aria-label',label);
    for(const {title,value,note,glyph,action,color} of entries) {
      const tile=action?button(grid,null,action.attr,action.value,'om-tile'):add(grid,'div',null,'om-tile');
      if(color)tile.dataset.tone=color;
      icon(tile,glyph);
      add(tile,'span',title,'om-tile-label');
      add(tile,'strong',textFormat(value),'om-tile-value');
      if(note)add(tile,'small',note,'om-note');
    }
    return grid;
  }
  function reveal(parent,label,node) {
    const detail=add(parent,'details',null,'om-card om-details');
    add(detail,'summary',label);
    detail.append(node);
    return detail;
  }
  function moveAfter(anchor,node) {
    if(anchor&&node) {anchor.after(node);return node;}
    return anchor;
  }
  function monthDistribution(parent,state) {
    const cat=Object.entries(state.categories||{}).filter(([,v])=>Number.isFinite(v)&&v>0)
      .sort((a,b)=>b[1]-a[1]);
    const chart=card(parent,'Où va mon argent ?','om-card om-distribution');
    add(chart,'p','Dépenses prévues du mois','om-note');
    if(!cat.length){add(chart,'p','Aucune dépense prévue enregistrée pour ce mois.','om-note');return;}
    const all=cat.reduce((sum,[,v])=>sum+root.ORION_CORE.cents(v),0);
    if(!Number.isSafeInteger(all)||all<=0)return;
    const items=cat.slice(0,4).map(([k,v])=>[
      Object.hasOwn(state.categoryNames||{},k)?state.categoryNames[k]:k,root.ORION_CORE.cents(v)
    ]);
    if(cat.length>4)items.push(['Autres dépenses',cat.slice(4).reduce((sum,[,v])=>sum+root.ORION_CORE.cents(v),0)]);
    const box=add(chart,'div',null,'om-distribution-body');
    const graphic=document.createElementNS(svgNS,'svg');
    graphic.setAttribute('viewBox','0 0 100 100');graphic.setAttribute('class','om-distribution-ring');graphic.setAttribute('aria-hidden','true');
    box.append(graphic);
    const list=add(box,'ul',null,'om-distribution-key');
    let start=0;
    for(const [i,[name,cents]] of items.entries()){
      const fraction=cents/all*100;
      const segment=document.createElementNS(svgNS,'circle');
      const attr={cx:50,cy:50,r:42,pathLength:100,transform:'rotate(-90 50 50)',class:'om-seg-'+i,
        'stroke-dasharray':fraction+' '+(100-fraction),'stroke-dashoffset':-start,fill:'none','stroke-width':13};
      for(const [k,v] of Object.entries(attr))segment.setAttribute(k,v);
      graphic.append(segment);
      const row=add(list,'li');add(row,'span',null,'om-swatch om-seg-'+i).setAttribute('aria-hidden','true');
      add(row,'span',name);add(row,'strong',amount(cents/100));start+=fraction;
    }
  }
  function home(main,data) {
    const state=data.monthly?.();
    if(!state)return;
    const {totals:t,confirmed,realized}=state;
    const legacyMain=main.querySelector(':scope > .home-main');
    const upcoming=main.querySelector(':scope > .card:has(.home-tl)');
    const guide=main.querySelector(':scope > .orion-guide');
    const quick=main.querySelector(':scope > .home-quick');
    const group=add(null,'div',null,'om-primary om-home-primary');
    main.prepend(group);
    hero(group,'Argent disponible',confirmed?t.current:'Solde à confirmer',
      confirmed?'Après les revenus reçus et les dépenses déjà payées':'Indique ton solde de départ pour connaître l’argent disponible',
      confirmed ? {label:'Comprendre mon solde',attr:'data-home-explain',value:'solde'} : {label:'Renseigner mon solde',attr:'data-opening-balance'});
    let alarm;
    let overview;
    try {
      const snapshot=data.planning?.();
      if(snapshot)overview=root.ORION_INTELLIGENCE?.advanced(snapshot);
    } catch (_) {}
    if(overview?.decisionSupport?.cash?.deepest90){
      const low=overview.decisionSupport.cash.deepest90;
      alarm=card(null,'Risque de découvert','om-card om-home-alert');
      add(alarm,'strong',amount(low.shortfall)+' manquants','om-hero-figure');
      add(alarm,'p','Le '+shortDate.format(new Date(low.date+'T00:00:00Z'))+' selon tes opérations connues.','om-note');
      button(alarm,'Voir les solutions','data-go','analysis','om-action');
    }
    metrics(group,[
      {title:'Revenus',value:t.pin,note:'Déjà reçus',glyph:'income',action:{attr:'data-home-explain',value:'revenus'}},
      {title:'Dépenses',value:t.tex,note:'Prévues ce mois',glyph:'expense',action:{attr:'data-home-explain',value:'engage'}},
      {title:'À payer',value:t.future,note:'Pas encore réglé',glyph:'calendar',action:{attr:'data-home-topay'}},
      {title:'Mis de côté',value:realized,note:realized==null?'À confirmer':'Versement validé',glyph:'savings',action:{attr:'data-go',value:'savings'}}
    ],'Ce mois, en quatre repères');
    if(alarm)group.append(alarm);
    let tail=group;
    if(upcoming)upcoming.classList.add('om-home-upcoming');
    tail=moveAfter(tail,upcoming);
    const spread=add(null,'div',null,'om-home-distribution');
    monthDistribution(spread,state);tail=moveAfter(tail,spread);
    const bilan=card(null,'Mon bilan','om-card om-home-bilan');
    add(bilan,'p','Anticipe tes prochains mois et teste une décision sans modifier ton budget.','om-note');
    button(bilan,'Voir mon bilan','data-go','analysis','om-action om-action-main');
    tail=moveAfter(tail,bilan);
    tail=moveAfter(tail,quick);
    if(guide)tail=moveAfter(tail,guide);
    if(legacyMain) {
      const wrapped=reveal(null,'Détail du mois',legacyMain);
      moveAfter(tail,wrapped);
    }
  }
  function planning(main,data) {
    const toolbar=main.querySelector('.pl-toolbar');
    if(!toolbar)return;
    const period=toolbar.querySelector('.pl-search span:last-child')?.textContent.trim();
    if(period) {
      const monthButton=button(null,period,'data-edit-period','','om-action om-plan-month');
      monthButton.setAttribute('aria-label','Changer de période : '+period);
      icon(monthButton,'calendar');
      toolbar.querySelector('.pl-search')?.replaceWith(monthButton);
    }
    const segments=main.querySelector('.pl-seg');
    const hints=main.querySelector('.pl-chips');
    if(segments) {
      segments.setAttribute('role','group');segments.setAttribute('aria-label','Période affichée');
      for(const b of segments.querySelectorAll('button')) b.setAttribute('aria-pressed',String(b.classList.contains('active')));
    }
    if(hints){
      hints.setAttribute('role','group');hints.setAttribute('aria-label','Filtrer les événements');
      for(const b of hints.querySelectorAll('button')) b.setAttribute('aria-pressed',String(b.classList.contains('active')));
    }
    // Existing calendar rows and single-day links remain exactly the originals.
    const current=main.querySelector(':scope > .pl-cal, :scope > .card:has(.pl-tl-head)');
    const summary=main.querySelector(':scope > .card:has(.pl-sum)');
    if(summary) {
      if(current)current.after(summary);
    }
    const snapshot=data.planning?.(), assessment=snapshot&&root.ORION_INTELLIGENCE?.advanced(snapshot);
    const plan=assessment?.decisionSupport?.provision12;
    if(!plan)return;
    const upcoming=Object.values(snapshot.months).flatMap(month=>month.expenses||[]).filter(row=>{
      if(row.paid===true||root.ORION_CORE.cents(row.amount)<=0||typeof row.dueDate!=='string'||row.dueDate<snapshot.today)return false;
      const utc=new Date(row.dueDate+'T00:00:00Z');
      return /^\d{4}-\d{2}-\d{2}$/.test(row.dueDate)&&Number.isFinite(+utc)&&utc.toISOString().slice(0,10)===row.dueDate;
    }).sort((a,b)=>a.dueDate.localeCompare(b.dueDate)).slice(0,3);
    if(upcoming.length && !main.querySelector('.pl-up')) {
      const soon=card(null,'Tes prochaines échéances','om-card om-plan-soon');
      const list=add(soon,'ul',null,'om-line-list');
      for(const row of upcoming){
        const item=add(list,'li');
        icon(item,'calendar');
        const copy=add(item,'span');
        add(copy,'strong',row.name||'Dépense');
        add(copy,'small',shortDate.format(new Date(row.dueDate+'T00:00:00Z')),'om-note');
        add(item,'b',amount(root.ORION_CORE.money(row.amount)),'om-line-amount');
      }
      if(current)current.after(soon);else main.append(soon);
    }
    const pane=card(null,'À mettre de côté sur 12 mois','om-card om-hero om-plan-reserve');
    add(pane,'strong',amount(plan.remaining)+' restant à prévoir','om-hero-figure');
    add(pane,'p',amount(plan.due)+' de dépenses prévues · '+amount(plan.allocated)+' déjà réservés','om-note');
    if(plan.due>0){
      const p=add(pane,'progress',null,'om-progress');
      p.max=root.ORION_CORE.cents(plan.due);p.value=root.ORION_CORE.cents(plan.allocated);
      p.setAttribute('aria-label','Épargne déjà réservée pour les dépenses prévues');
    }
    button(pane,'Voir le détail dans le bilan','data-go','analysis','om-action om-hero-action');
    const prior=main.querySelector(':scope > .card:has(.pl-up)')||main.querySelector('.om-plan-soon')||summary||current||hints||segments||toolbar;
    prior.after(pane);
    if(main.querySelector('.pl-inst'))return;
    const more=card(null,'Paiements en plusieurs fois','om-card om-plan-multiple');
    button(more,'Voir mes échéanciers','data-go','installments');
    pane.after(more);
  }
  function savings(main,data) {
    const state=data.savings?.();
    if(!state)return;
    const old=main.querySelector(':scope > .sv-heros');
    const first=add(null,'div',null,'om-primary om-save-primary');
    main.prepend(first);
    hero(first,'Mon épargne',state.total,'Montant total mis de côté dans tes poches',{label:'Transférer entre mes poches',attr:'data-open-transfer'});
    const flagged=(state.pockets||[]).filter(p=>p.security===true);
    const reserve=flagged.length?flagged.reduce((sum,p)=>sum+root.ORION_CORE.cents(p.balance),0)/100:null;
    metrics(first,[
      {title:'Ce mois',value:state.monthly,note:state.monthly==null?'Versement à confirmer':'Versement validé',glyph:'savings'},
      {title:'Réserve de sécurité',value:reserve,note:reserve==null?'Aucune poche identifiée':'Poches marquées pour la sécurité',glyph:'shield'}
    ],'Aperçu de ton épargne');
    const validation=main.querySelector(':scope > .sv-valid');
    const accounts=main.querySelector(':scope > div:has(.sv-pocket)');
    const evolution=main.querySelector(':scope > .card:has(.sv-chart-head)');
    const h2=validation?.querySelector('h2');
    if(h2)h2.textContent=h2.textContent.replace('Épargne du mois','Objectif du mois');
    if(evolution){
      const graphTitle=evolution.querySelector('h2');
      if(graphTitle)graphTitle.textContent='Évolution de mon épargne';
    }
    if(accounts){
      let snapshot;
      try {snapshot=data.planning?.();} catch (_) {}
      if(snapshot){
        const assigned=new Set((data.goals?.()?.goals||[])
          .filter(g=>!g.archived&&g.linkedPocketId).map(g=>g.linkedPocketId));
        for(const row of Object.values(snapshot.months).flatMap(m=>m.expenses||[])){
          if(row.paid!==true&&row.linkedPocketId)assigned.add(row.linkedPocketId);
        }
        const attached=(state.pockets||[]).filter(p=>p.security===true||assigned.has(p.id));
        const free=(state.pockets||[]).filter(p=>p.security!==true&&!assigned.has(p.id));
        const sum=p=>p.reduce((s,row)=>s+root.ORION_CORE.cents(row.balance),0)/100;
        const split=metrics(null,[
          {title:'Poches affectées',value:sum(attached),note:'Pour des projets, dépenses prévues ou la sécurité',glyph:'shield'},
          {title:'Sans affectation relevée',value:sum(free),note:'Ni lien enregistré ni marque de sécurité',glyph:'savings'}
        ],'Poches affectées ou sans affectation');
        split.classList.add('om-save-breakdown');
        accounts.querySelector('.sec-head')?.after(split);
      }
    }
    let tail=moveAfter(first,validation);
    tail=moveAfter(tail,evolution);
    tail=moveAfter(tail,accounts);
    if(old) moveAfter(tail,reveal(null,'Voir la couverture de tes dépenses',old));
  }
  function targets(state) {
    const known=new Map((state.pockets||[]).filter(p=>p.id).map(p=>[p.id,p]));
    const active=(state.goals||[]).filter(g=>!g.archived);
    let reserved=0, goal=0;
    const links=new Set();
    for(const row of active){
      goal+=root.ORION_CORE.cents(row.target);
      const linked=known.get(row.linkedPocketId);
      if(linked){
        if(!links.has(linked.id))reserved+=root.ORION_CORE.cents(linked.balance);
        links.add(linked.id);
      } else reserved+=root.ORION_CORE.cents(row.current);
    }
    return {count:active.length,reserved:reserved/100,goal:goal/100};
  }
  function goals(main,data) {
    const source=data.goals?.();if(!source)return;
    const measure=targets(source);
    const global=hero(null,'Progression de mes objectifs',measure.reserved,
      measure.goal>0?'sur '+amount(measure.goal)+' d’objectif cumulé (poches liées comptées une seule fois)':'Aucun montant cible défini pour les projets actifs.');
    global.classList.add('om-goals-hero','om-primary');
    if(measure.goal>0){
      const p=add(global,'progress',null,'om-progress');
      p.max=root.ORION_CORE.cents(measure.goal);p.value=Math.max(0,Math.min(p.max,root.ORION_CORE.cents(measure.reserved)));
      p.setAttribute('aria-label','Progression globale des objectifs');
    }
    const grid=metrics(null,[
      {title:'Objectifs',value:String(measure.count),note:measure.count>1?'Projets actifs':measure.count===1?'Projet actif':'Aucun projet actif',glyph:'goal'},
      {title:'Total réservé',value:measure.reserved,note:'Poches liées comptées une seule fois',glyph:'savings'}
    ],'Tes objectifs d’épargne');
    grid.classList.add('om-primary');
    const old=main.querySelector(':scope > div:has(> .gl-ov)');
    if(old){
      const oldTotal=old.querySelector('.gl-ovc.done b');
      const oldLeft=old.querySelector('.gl-ovc.run b');
      const progress=measure.goal>0?Math.round(measure.reserved/measure.goal*100):0;
      if(oldTotal)oldTotal.textContent=amount(measure.reserved);
      if(oldLeft)oldLeft.textContent=amount(Math.max(0,measure.goal-measure.reserved));
      const ratio=old.querySelector('.gl-ovc.done .u');
      const restRatio=old.querySelector('.gl-ovc.run .u');
      if(ratio)ratio.textContent=progress+'% du total';
      if(restRatio)restRatio.textContent=Math.max(0,100-progress)+'% du total';
      old.before(grid);
      grid.before(global);
      const moved=reveal(null,'Voir les montants détaillés',old);grid.after(moved);
    }else main.prepend(global,grid);
    const goalsList=main.querySelector(':scope > div:has(.gl-card)');
    if(goalsList){
      goalsList.classList.add('om-goals-direct');
      const toolbar=main.querySelector('.gl-tabs');
      const detail=grid.nextElementSibling;
      if(toolbar)toolbar.after(goalsList);
      if(detail?.matches('.om-details'))goalsList.after(detail);
    }
    const table=main.querySelector('.gl-glob');
    if(table){
      const entries=table.querySelectorAll('.gl-globc b');
      if(entries[1])entries[1].textContent=amount(measure.reserved)+' · '+(measure.goal>0?Math.round(measure.reserved/measure.goal*100):0)+'%';
      if(entries[2])entries[2].textContent=amount(Math.max(0,measure.goal-measure.reserved));
    }
  }
  function plus(main) {
    const top=main.querySelector('.menu-profile');
    if(top) {
      top.classList.add('om-plus-header');
      const mark=top.querySelector('.avatar');
      if(mark){mark.replaceChildren();icon(mark,'brief');}
      const title=top.querySelector('b'); if(title)title.textContent='Mon application';
      const note=top.querySelector('small');if(note)note.textContent='Réglages, rappels et sauvegardes au même endroit.';
    }
    const legacy=[...main.querySelectorAll(':scope > div:has(> .menu)')];
    const groups=[
      ['Mon organisation',[
        ['[data-go="birthdays"]','Anniversaires et fêtes','calendar'],
        ['[data-open-recurring]','Dépenses récurrentes','expense'],
        ['[data-envelopes]','Catégories et enveloppes','wallet'],
        ['[data-go="installments"]',null,'calendar'],
        ['[data-go="annual"]',null,'calendar'],
        ['[data-go="exchanges"]',null,'wallet'],
        ['[data-setup]','Réglages du budget','goal'],
        ['[data-opening-balance]',null,'wallet']
      ]],
      ['Mes données',[
        ['[data-go="backups"]','Sauvegardes et historique','backup'],
        ['[data-import]','Importer ou restaurer','wallet'],
        ['[data-export]','Exporter mes données','backup']
      ]],
      ['Mes préférences',[
        ['[data-notification-center]','Notifications et rappels','bell'],
        ['[data-info="Aide"]','Aide et fonctionnement','brief'],
        ['[data-info="À propos"]',null,'brief']
      ]],
      ['Mes autres outils',[
        ['[data-go="strategy"]',null,'brief'],
        ['[data-go="goals"]',null,'goal'],
        ['[data-go="savings"]',null,'savings']
      ]]
    ];
    const menuGrid=add(main,'div',null,'om-plus-grid');
    for(const [title,entries] of groups){
      const family=card(menuGrid,title,'om-card om-plus-family');
      const menu=add(family,'div',null,'menu om-plus-family-list');
      for(const [selector,label,glyph] of entries){
        const original=legacy.map(x=>x.querySelector(selector)).find(Boolean);
        if(!original)continue;
        const pict=original.querySelector('.ico');if(pict){pict.replaceChildren();icon(pict,glyph);}
        const name=original.querySelector('.row-main b');if(label&&name)name.textContent=label;
        original.classList.add('om-plus-row');
        original.setAttribute('role','button');original.tabIndex=0;
        original.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();original.click();}});
        menu.append(original);
      }
      if(title==='Mes préférences'){
        const privacy=add(family,'a','Sécurité et confidentialité','om-action');privacy.href='./confidentialite.html';
        const a=add(family,'a','Assistance','om-action');a.href='./assistance.html';

      }
    }
    for(const old of legacy)if(!old.querySelector('.row'))old.remove(); // Keep unknown legacy actions.
  }
  function mount(view,page,data={}) {
    if(!views[page]||!view)return;
    const main=view.querySelector(':scope > .stack');
    if(!main||main.dataset.orionMasterView===page)return;
    main.dataset.orionMasterView=page;
    try {
      const handler={home,planning,savings,goals,plus}[page];
      handler(main,data);
    } catch (_) { /* Existing features stay available if a preview cannot be computed. */ }
  }
  root.ORION_MASTER_OVERVIEW={mount};
})(window);
