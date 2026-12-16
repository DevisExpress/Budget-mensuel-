(function(root) {
  'use strict';

  const legacy = root.ORION_BILAN_V73;
  const eur = new Intl.NumberFormat('fr-FR', {style:'currency', currency:'EUR'});
  const rounded = new Intl.NumberFormat('fr-FR', {style:'currency',currency:'EUR',minimumFractionDigits:0,maximumFractionDigits:2});
  const axis = new Intl.NumberFormat('fr-FR', {maximumFractionDigits:0, notation:'compact'});
  const dayFormat = new Intl.DateTimeFormat('fr-FR', {day:'numeric', month:'short', timeZone:'UTC'});
  const friendlyDateFormat = new Intl.DateTimeFormat('fr-FR', {day:'numeric',month:'long',timeZone:'UTC'});
  const fullDateFormat = new Intl.DateTimeFormat('fr-FR', {day:'numeric', month:'long', year:'numeric', timeZone:'UTC'});
  const msPerDay = 86400000;
  const SVG = 'http://www.w3.org/2000/svg';
  const money = value => Number.isFinite(value) ? eur.format(value) : 'Non renseigné';
  const compactMoney = value => Number.isFinite(value) ? rounded.format(value) : 'Non renseigné';
  const positive = value => Number.isFinite(value) && value > 0;
  function dateOf(iso) {
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
    const d=new Date(iso+'T00:00:00Z');
    return Number.isFinite(+d) && d.toISOString().slice(0,10)===iso ? d : null;
  }
  const date = (iso, fmt = fullDateFormat) => {
    const d = dateOf(iso);
    return d && Number.isFinite(+d) ? fmt.format(d) : 'Date non renseignée';
  };
  const addDays = (iso, n) => new Date(+dateOf(iso) + n * msPerDay).toISOString().slice(0, 10);
  const horizonDays = [30, 60, 90];
  const dimensions = {margin:'Argent restant après épargne', liquidity:'Solde le plus bas prévu', history:'Équilibre des derniers mois', provisions:'Dépenses déjà couvertes'};
  const chartState = new WeakMap();

  function add(parent, tag, content, classes) {
    const node = document.createElement(tag);
    if (content != null) node.textContent = content;
    if (classes) node.className = classes;
    parent.append(node);
    return node;
  }
  function svg(parent, tag, attrs, content) {
    const node = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attrs || {})) node.setAttribute(key, value);
    if (content != null) node.textContent = content;
    parent.append(node);
    return node;
  }
  function section(parent, id, title, intro) {
    const node = add(parent, 'section', null, 'op-section');
    node.id = id;
    const h = add(node, 'h3', title);
    h.id = id + '-titre';
    node.setAttribute('aria-labelledby', h.id);
    if (intro) add(node, 'p', intro, 'op-note');
    return node;
  }
  function details(parent, title) {
    const panel = add(parent, 'details', null, 'op-details');
    add(panel, 'summary', title);
    return panel;
  }
  function button(parent, label, handler, className) {
    const node = add(parent, 'button', label, className || 'op-action');
    node.type = 'button';
    node.addEventListener('click', handler);
    return node;
  }
  function jump(parent, label, target) {
    return button(parent, label, () => {
      const node = document.getElementById(target) ||
        (target === 'op-simuler' ? document.querySelector('[data-op-simulator]') :
          target === 'op-assistant' ? document.querySelector('[data-op-assistant]') : null);
      const heading = node?.querySelector('h3') || node;
      if (!heading) return;
      heading.tabIndex = -1;
      heading.focus({preventScroll:true});
      heading.scrollIntoView({block:'start'});
    }, 'op-action op-jump');
  }
  function listRow(list, label, value, note) {
    const item = add(list, 'li', null, 'op-line');
    const copy = add(item, 'div', null, 'op-line-copy');
    add(copy, 'strong', label);
    if (note) add(copy, 'span', note, 'op-note');
    if (value != null) add(item, 'strong', value, 'op-amount');
    return item;
  }

  function urgent(parent, result, input, context) {
    const {cash, reliability} = result.decisionSupport;
    const gap = cash.deepest90, first = cash.firstDeficit;
    const onlyExpected = result.known && !gap && cash.withoutIncome90 < 0;
    const panel = add(parent, 'section', null, 'op-alert op-situation');
    panel.id = 'op-priorite';
    panel.setAttribute('aria-labelledby', 'op-priorite-titre');
    panel.dataset.tone = gap ? 'danger' : !result.known || onlyExpected || reliability.excluded ? 'caution' : 'clear';
    const status=add(panel,'p',null,'op-alert-label');
    const glyph=svg(status,'svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':1.7,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'});
    svg(glyph,'path',{d:gap||onlyExpected||!result.known||reliability.excluded ? 'M12 3 2 20h20L12 3Zm0 6v4m0 3v.1':'M20 6 9 17l-5-5'});
    add(status,'span','Ma situation financière');
    let title, message;
    if (gap) {
      title = compactMoney(gap.shortfall) + ' pourraient te manquer';
    } else if (!result.known) {
      title = 'Confirme ton solde pour voir les prévisions';
      message = 'ORION ne peut pas estimer ce qu’il te restera sans un solde de départ confirmé.';
    } else if (onlyExpected) {
      title = 'Ton solde dépend de revenus attendus';
      message = 'Sans ces versements, le solde prévu dans 90 jours serait de ' + money(cash.withoutIncome90) + '.';
    } else if (reliability.excluded) {
      title = 'Pas de découvert prévu sur les opérations connues';
      message = 'Des opérations manquent dans le calcul. Vérifie leurs dates avant de prendre une décision.';
    } else {
      title = 'Pas de découvert prévu à 90 jours';
      message = 'C’est une estimation basée sur les opérations enregistrées, pas une garantie.';
    }
    const heading = add(panel, 'h3', title);
    heading.id = 'op-priorite-titre';
    const description=add(panel,'p',gap ? null : message);
    if (gap) {
      description.append('Tes dépenses prévues risquent de dépasser l’argent disponible le '+date(gap.date,friendlyDateFormat)+'.');
      if (first?.date && first.date !== gap.date) {
        description.append(' Sous zéro dès le ');
        const earlier=add(description,'time',date(first.date,dayFormat));
        earlier.dateTime=first.date;
        earlier.setAttribute('aria-label',date(first.date));
        if (!earlier.textContent.endsWith('.')) description.append('.');
      }
      if (reliability.excluded) description.append(' Certaines opérations manquent.');
    }
    const kpis=add(panel,'div',null,'op-situation-funds');
    for(const [label,value] of [['Argent disponible',result.known?input.opening:null],['Épargne de sécurité',context.reserve]]){
      const cell=add(kpis,'div');
      add(cell,'small',label);
      add(cell,'strong',compactMoney(value));
    }
    if (gap || onlyExpected || !result.known || reliability.excluded) jump(panel, 'Voir les solutions', 'op-conseils');
  }

  function score(parent, result) {
    const health = result.healthDetailed;
    const scoreValue = health.score;
    const card = section(parent, 'op-sante', 'Santé financière');
    card.classList.add('op-score');
    const ring = add(card, 'div', null, 'op-ring');
    ring.dataset.tone = scoreValue == null ? 'unknown' : scoreValue >= 75 ? 'good' : scoreValue >= 50 ? 'caution' : 'watch';
    const meter = svg(ring,'svg',{viewBox:'0 0 92 92','aria-hidden':'true',focusable:'false'},null);
    svg(meter,'circle',{cx:46,cy:46,r:39,class:'op-ring-track'});
    if (scoreValue != null) svg(meter,'circle',{cx:46,cy:46,r:39,pathLength:100,'stroke-dasharray':scoreValue+' 100',transform:'rotate(-90 46 46)',class:'op-ring-value'});
    const reading = add(ring, 'div', null, 'op-ring-reading');
    reading.setAttribute('role', 'img');
    reading.setAttribute('aria-label', scoreValue == null ? 'Score non calculé' : 'Score : '+ scoreValue + ' sur 100');
    add(reading, 'strong', scoreValue == null ? '—' : scoreValue);
    if (scoreValue != null) add(reading, 'span', '/100');
    const copy = add(card, 'div', null, 'op-score-copy');
    const hasGap=Boolean(result.decisionSupport.cash.deepest90);
    const healthLabel=add(copy,'strong',scoreValue == null ? 'Pas assez d’informations' : hasGap||scoreValue < 75 ? 'À surveiller' : 'Bon équilibre général');
    if (hasGap) healthLabel.classList.add('op-score-watch');
    add(copy,'p',scoreValue == null ? 'Il manque des informations pour calculer le score.' : hasGap ?
      'Le score ne retire pas le risque de manquer d’argent.' : 'Ce score décrit l’équilibre de ton budget.', 'op-note');
    const explanation = details(copy, 'Comprendre mon score');
    const reasons = {'insufficient-dimensions':'Il manque des éléments pour évaluer au moins deux aspects de ton budget.', 'unknown-opening':'Le solde de départ n’est pas confirmé.', 'undated-outflows':'Certaines dépenses à venir n’ont pas de date.'};
    for (const reason of health.reasons || []) if (reasons[reason]) add(explanation, 'p', reasons[reason]);
    if (health.dimensions?.length) {
      const list = add(explanation,'ul',null,'op-list');
      for (const item of health.dimensions) {
        const value=Number.isFinite(item.score) ? item.score+'/100' : 'Non évalué';
        listRow(list, dimensions[item.id] || 'Aspect du budget', value, 'Poids dans le calcul : ' + item.weight + ' %');
      }
      add(explanation,'p',health.coverage + ' % des critères pondérés ont pu être évalués. Ce n’est pas une probabilité que la prévision se réalise.', 'op-note');
    }
  }

  function indicators(parent,input,result) {
    const wrapper=section(parent,'op-reperes','Mon équilibre financier');
    wrapper.classList.add('op-reperes');
    const grid=add(wrapper,'div',null,'op-kpis');
    const month=input.months[input.today.slice(0,7)]||{}, expenses=month.expenses||[], incomes=month.income||[];
    const {structure}=result.decisionSupport;
    const loanRows=expenses.filter(r=>r.cat==='credits');
    const fixedRows=expenses.filter(r=>r.cat!=='credits'&&(r.templateId || r.recurring===true)&&r.annual!==true);
    const sum=rows=>root.ORION_CORE.money(rows.reduce((a,r)=>a+Number(r.amount),0));
    const tiles=[
      ['Revenus prévus ce mois',incomes.length?result.bilan.income:null,incomes.length?compactMoney(result.bilan.paidIncome)+' reçus':'Aucun revenu renseigné','income'],
      ['Charges permanentes',fixedRows.length?sum(fixedRows):null,'Récurrences du mois hors crédits et dépenses annuelles','wallet'],
      ['Crédits du mois',loanRows.length?sum(loanRows):null,'Échéances et règlements inscrits au budget','calendar'],
      ['Épargne mensuelle',Number.isFinite(month.savings?.planned)?month.savings.planned:month.savings?.fromAccount===true?structure.plannedSaving:null,'Engagement prévu, pas un versement','reserve']
    ];
    const paths={income:'M12 3v13m-5-5 5 5 5-5M4 20h16',wallet:'M4 6h15v12H4z M14 10h6v5h-6z',calendar:'M4 6h16v14H4z M7 4v4 M17 4v4 M4 10h16',reserve:'M5 7h14v14H5z M4 7h16V4H4z M10 11h4'};
    for (const [label,value,hint,icon] of tiles) {
      const item=add(grid,'article',null,'op-kpi');
      const symbol=svg(item,'svg',{class:'op-kpi-icon',viewBox:'0 0 24 24','aria-hidden':'true',focusable:'false'});
      svg(symbol,'path',{d:paths[icon],fill:'none',stroke:'currentColor','stroke-width':'1.6','stroke-linecap':'round'});
      add(item,'small',label,'op-kpi-label');
      add(item,'strong',compactMoney(value));
      add(item,'p',hint,'op-note');
    }
    const remaining=section(parent,'op-reste','Mon reste pour vivre');
    add(remaining,'strong',compactMoney(structure.status==='insufficient'?null:structure.margin),'op-reading');
    add(remaining,'p','Revenus prévus après les dépenses et l’épargne prévue à débiter du compte ce mois-ci. Ce n’est pas ton solde bancaire.','op-note');
  }

  function changes(parent,context) {
    const card=section(parent,'op-changements','Ce qui va changer');
    const updates=(context.plans || []).slice().sort((a,b)=>a.end.localeCompare(b.end)).slice(0,3);
    if(!updates.length) add(card,'p','Pas de baisse de mensualité vérifiable pour le moment.','op-note');
    for(const entry of updates){
      const list=card.querySelector('ul')||add(card,'ul',null,'op-list');
      const note=entry.state==='confirmee'?'Confirmée · '+entry.end:
        entry.state==='prevue'?'Prévue · '+entry.end:'Règlement à confirmer';
      listRow(list,entry.name||'Baisse de mensualité',entry.state==='a-confirmer'?null:compactMoney(entry.amount/100)+'/mois',note);
    }
    context.appendPlan?.(card);
  }

  function protection(parent,context) {
    const card=section(parent,'op-protection','Ma protection financière','Argent de côté en cas d’imprévu');
    add(card,'strong',compactMoney(context.reserve),'op-reading');
    const canCompare=Number.isFinite(context.reserve)&&positive(context.essentials)&&positive(context.targetMonths);
    if(!canCompare){
      add(card,'p','Renseigne une poche de sécurité et des dépenses essentielles pour estimer ta couverture.','op-note');
      return;
    }
    const target=root.ORION_CORE.money(context.essentials*context.targetMonths);
    if(!positive(target))return;
    const bar=add(card,'progress',null,'op-reserve-progress');
    bar.max=target; bar.value=Math.min(target,context.reserve);
    bar.setAttribute('aria-label','Progression de la réserve de sécurité');
    const tiles=add(card,'div',null,'op-kpis');
    const cover=add(tiles,'div',null,'op-kpi');
    const gap=add(tiles,'div',null,'op-kpi');
    add(cover,'small','Couverture actuelle','op-kpi-label');
    add(cover,'strong',new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1}).format(context.reserve/context.essentials)+' mois');
    add(gap,'small','Reste à constituer','op-kpi-label');
    add(gap,'strong',compactMoney(Math.max(0,target-context.reserve)));
    add(card,'small','Objectif estimé : '+compactMoney(target)+' pour '+context.targetMonths+' mois de dépenses essentielles renseignées.','op-note');
  }

  function forecast(parent, input, result, state) {
    const card = section(parent,'op-previsions','Mon avenir financier','Anticipe l’évolution de ton solde');
    card.classList.add('op-chart');
    const controls = add(card,'div',null,'op-horizons');
    controls.setAttribute('role','group');
    controls.setAttribute('aria-label','Période des prévisions');
    const graph = add(card,'div',null,'op-graph');
    const summary = add(card,'div',null,'op-chart-text');
    summary.setAttribute('aria-live','polite');
    summary.dataset.bilanProjection = '';
    const total = document.createElement('strong');
    total.dataset.premiumTotal = '';
    const minimum = document.createElement('strong');
    minimum.dataset.premiumMinimum = '';
    const unconfirmed = document.createElement('strong');
    unconfirmed.dataset.premiumUnconfirmed = '';
    const positioning = add(card,'div',null,'op-chart-controls');
    const caption = add(positioning,'label','Explorer une date');
    const range = add(caption,'input');
    range.type = 'range'; range.min = '0'; range.step = '1';
    const reading = add(positioning,'output',null,'op-chart-reading');
    reading.setAttribute('aria-live','off');

    const names = horizonDays.map(n =>
      button(controls,n + ' jours',() => {state.horizon=n;state.day=null;refresh();},'op-horizon'));
    const legend = add(card,'p','Courbe : solde prévu en fin de journée. Le repère rouge indique le plus grand manque d’argent, même s’il est comblé le jour même.','op-key');
    let graphView = null;
    function refresh() {
      const n = state.horizon;
      const p = result.projections.find(item => item.days === n);
      names.forEach((el,i) => el.setAttribute('aria-pressed', String(horizonDays[i] === n)));
      if (!result.known || !p || !result.series.length) {
        graph.replaceChildren();
        add(graph,'p','Confirme ton solde dans l’accueil pour afficher la courbe.', 'op-chart-empty');
        summary.textContent = 'Prévision non disponible.';
        positioning.hidden = true;
        legend.hidden = true;
        return;
      }
      positioning.hidden=false;
      const rows = result.series.filter(row => row.day <= n);
      const floor = rows.find(row => row.minimum === p.minimum);
      const gap = p.minimum < 0 ? floor : null;
      const low = Math.min(0,...rows.map(row=>row.balance), p.minimum);
      const high = Math.max(0,...rows.map(row=>row.balance), p.minimum);
      const span = high-low || 1;
      const x = day => 47 + day/n*290, y = value => 148 - (value-low)/span*114;
      const points = rows.map(row => x(row.day).toFixed(2)+','+y(row.balance).toFixed(2)).join(' ');
      graph.replaceChildren();
      const plot = svg(graph,'svg',{viewBox:'0 0 355 180',role:'img','aria-labelledby':'op-graph-title op-graph-desc', class:'op-plot'});
      svg(plot,'title',{id:'op-graph-title'},'Évolution du solde sur '+n+' jours');
      svg(plot,'desc',{id:'op-graph-desc'},'Solde en fin de période : '+money(p.balance)+'. Solde le plus bas prévu : '+money(p.minimum)+'. Utilise le curseur Explorer une date pour lire les soldes journaliers.');
      svg(plot,'line',{x1:x(0),x2:x(n),y1:y(0),y2:y(0),class:'op-chart-zero'});
      if (Number.isFinite(low) && high !== 0) svg(plot,'text',{x:42,y:y(high)+4,'text-anchor':'end',class:'op-chart-label'},axis.format(high)+' €');
      if (low !== 0) svg(plot,'text',{x:42,y:y(low)+4,'text-anchor':'end',class:'op-chart-label'},axis.format(low)+' €');
      svg(plot,'text',{x:42,y:y(0)+4,'text-anchor':'end',class:'op-chart-label'},'0 €');
      svg(plot,'polygon',{points:x(0)+','+y(0)+' '+points+' '+x(n)+','+y(0),class:'op-chart-area'});
      svg(plot,'polyline',{points,class:'op-chart-line'});
      if (floor) svg(plot,'circle',{cx:x(floor.day),cy:y(p.minimum),r:4.5,class:gap?'op-chart-marker':'op-chart-floor'});
      const guide=svg(plot,'line',{class:'op-chart-guide'});
      const dot=svg(plot,'circle',{r:4.5,class:'op-chart-dot'});
      svg(plot,'text',{x:x(0),y:172,class:'op-chart-label'},'Aujourd’hui');
      svg(plot,'text',{x:x(n),y:172,'text-anchor':'end',class:'op-chart-label'},date(addDays(input.today,n),dayFormat));
      graphView={rows,x,y,dot,guide};
      // Pointer selection matches the graph coordinates, and the range remains
      // the keyboard/screen-reader equivalent. Never handle vertical gestures.
      plot.addEventListener('click', e=>{
        const matrix=plot.getScreenCTM();
        if (!matrix || !Number.isFinite(e.clientX)) return;
        const point = new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
        range.value=String(Math.max(0,Math.min(n,Math.round((point.x-47)/290*n))));
        state.day=Number(range.value);
        showDay();
      });
      range.max=String(n);
      range.value=String(state.day ?? gap?.day ?? n);
      legend.hidden=!gap;
      total.textContent=money(p.balance);
      minimum.textContent=money(p.minimum);
      unconfirmed.textContent=money(p.withoutIncome);
      summary.replaceChildren();
      const metrics=add(summary,'div',null,'op-chart-totals');
      const lowest=add(metrics,'div',null,'op-chart-stat');
      add(lowest,'span','Solde le plus bas');
      lowest.append(minimum);
      if(gap)lowest.dataset.tone='danger';
      if(floor)add(lowest,'small','Le '+date(addDays(input.today,floor.day),friendlyDateFormat));
      const ending=add(metrics,'div',null,'op-chart-stat');
      add(ending,'span','Solde prévu dans '+n+' jours');
      ending.append(total);
      const alt=add(summary,'p',null,'op-note');
      alt.append('Sans les revenus attendus : ',unconfirmed,'.');
      showDay();
    }
    function showDay() {
      if (!graphView) return;
      const {rows,x,y,dot,guide}=graphView, point=rows.find(row=>row.day===Number(range.value));
      if (!point) return;
      const coord=x(point.day);
      [dot,guide].forEach(node=>node.setAttribute(node===dot?'cx':'x1',coord));
      guide.setAttribute('x2',coord); guide.setAttribute('y1',25); guide.setAttribute('y2',148);
      dot.setAttribute('cy',y(point.balance));
      const text=date(addDays(input.today,point.day),dayFormat)+' : '+money(point.balance)+' en fin de journée';
      reading.textContent=text;
      range.setAttribute('aria-valuetext',text);
    }
    range.addEventListener('input',()=>{state.day=Number(range.value);showDay();});
    refresh();
    return card;
  }

  function obligations(parent, input, result) {
    const card=section(parent,'op-echeances','Mes points de vigilance');
    const heading=card.querySelector('h3');
    const cal=svg(heading,'svg',{viewBox:'0 0 24 24','aria-hidden':'true',focusable:'false',class:'op-heading-icon',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round'});
    svg(cal,'path',{d:'M4 6h16v14H4z M7 4v4 M17 4v4 M4 10h16'});
    heading.prepend(cal);
    const limit=addDays(input.today,90);
    const calendar=Object.values(input.months).flatMap(m=>m.expenses || [])
      .filter(item=>item.paid!==true && positive(Number(item.amount)) && dateOf(item.dueDate) && item.dueDate<=limit)
      .slice().sort((x,y)=>x.dueDate.localeCompare(y.dueDate)||Number(y.amount)-Number(x.amount));
    const reserves=add(card,'div',null,'op-reserve-content');
    reserves.id='op-reserves';reserves.dataset.premiumReserves='';
    reserves.setAttribute('aria-label','Argent à mettre de côté');
    const a=result.decisionSupport.provision12;
    const tracked=result.rendezvousAdvanced.slice(0,3);
    if (tracked.length) {
      add(reserves,'h4','Dépenses annuelles à anticiper');
      const events=add(reserves,'ul',null,'op-list op-reserve-events');
      for (const event of tracked) {
        const row=add(events,'li',null,'op-reserve-event');
        const badge=add(row,'span',null,'op-event-badge');badge.setAttribute('aria-hidden','true');
        const icon=svg(badge,'svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round',focusable:'false'});
        const normalized=String(event.name).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
        const path=/noel|cadeau/.test(normalized)?'M5 10h14v10H5zM3 7h18v3H3zM12 7v13m0-13C7 7 7 3 9 3c1.5 0 3 2 3 4 0-2 1.5-4 3-4 2 0 2 4-3 4z':
          /voiture|garage|auto/.test(normalized)?'M4 15V9l3-3h9l3 4 2 2v4H3v-2m3 2v2m11-2v2M4 11h15':
          'M4 6h16v14H4z M7 4v4 M17 4v4 M4 10h16';
        svg(icon,'path',{d:path});
        const body=add(row,'div',null,'op-reserve-event-body');
        const line=add(body,'div',null,'op-reserve-event-head');
        add(line,'strong',event.name);
        add(line,'strong',compactMoney(event.remaining),'op-amount');
        add(body,'span',(event.date<input.today?'En retard · ':'')+date(event.date,friendlyDateFormat)+' · Reste à prévoir','op-note');
        const bar=add(body,'progress',null,'op-reserve-progress');
        bar.max=root.ORION_CORE.cents(event.amount);
        bar.value=root.ORION_CORE.cents(event.allocated);
        bar.setAttribute('aria-label','Réserve pour '+event.name+' : '+money(event.allocated)+' sur '+money(event.amount));
        add(body,'span',compactMoney(event.allocated)+' réservés sur '+compactMoney(event.amount),'op-note');
      }
    } else {
      add(reserves,'p','Aucune dépense annuelle avec réserve à afficher.', 'op-note');
    }
    const list=add(reserves,'ul',null,'op-list');
    if(a.due>0)listRow(list,'Total restant à prévoir sur 12 mois',compactMoney(a.remaining)).classList.add('op-reserve-total');
    if (positive(a.dueNow)) listRow(list,'À couvrir maintenant',money(a.dueNow));
    const lab=add(reserves,'div',null,'op-reserve-lab');
    if (positive(a.remaining)) {
      const label=add(lab,'label','Tester une réserve supplémentaire');
      const slider=add(label,'input',null,'op-reserve-range');
      slider.type='range'; slider.min='0'; slider.max=String(root.ORION_CORE.cents(a.remaining)); slider.step='1'; slider.value='0';
      const summary=add(lab,'output',null,'op-reserve-preview');summary.setAttribute('aria-live','polite');
      function preview(){
        const amount=Math.min(root.ORION_CORE.cents(a.remaining), Math.max(0,Number(slider.value)));
        slider.setAttribute('aria-valuetext',money(amount/100));
        summary.replaceChildren();
        add(summary,'strong',money((root.ORION_CORE.cents(a.remaining)-amount)/100)+' resteraient à prévoir');
        add(summary,'span',money(amount/100)+' de réserve supplémentaire simulée, sans modifier le budget ni la prévision du solde.','op-note');
      }
      slider.addEventListener('input',preview);preview();
    }
    const extra=details(reserves,'Voir le détail par mois');
    add(extra,'p','Une même réserve n’est déduite qu’une fois. Ta réserve de sécurité n’est pas utilisée dans ce calcul.', 'op-note');
    const plan=add(extra,'ul',null,'op-list');
    if(a.due>0){
      listRow(plan,'Total des dépenses annuelles datées',money(a.due));
      listRow(plan,'Déjà réservé pour ces dépenses',money(a.allocated));
      for (const m of a.months.filter(x=>x.due>0||x.toSetAside>0)) listRow(plan,date(m.from,dayFormat)+' – '+date(m.through,dayFormat),money(m.toSetAside),m.due>0 ? money(m.due)+' de dépenses prévues' : null);
    }
    const other=details(card,'Voir les dépenses à payer');
    if (!calendar.length) add(other,'p','Pas de dépense datée renseignée sur les 90 prochains jours.', 'op-note');
    else {
      const rows=add(other,'ul',null,'op-list');
      for (const row of calendar) listRow(rows,typeof row.name==='string' && row.name.trim()?row.name:'Dépense',money(Number(row.amount)),
        (row.dueDate<input.today?'En retard · ':'')+date(row.dueDate));
    }
    return card;
  }

  function recommendations(parent, input, result, cats, switchToSimuler) {
    const panel=section(parent,'op-conseils','Le conseil ORION');
    const {cash,reliability,provision12}=result.decisionSupport;
    const heading=panel.querySelector('h3');
    const bulb=svg(heading,'svg',{viewBox:'0 0 24 24','aria-hidden':'true',focusable:'false',class:'op-heading-icon op-bulb',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round'});
    svg(bulb,'path',{d:'M9 18h6m-5 3h4m-5-3v-2a6 6 0 1 1 6 0v2'});heading.prepend(bulb);
    const priority=cash.deepest90 ? 'Priorise les dépenses indispensables avant le '+date(cash.firstDeficit?.date||cash.deepest90.date,friendlyDateFormat)+
      '. Vérifie tes réserves avant de prévoir un nouvel achat.' : !result.known ? 'Confirme ton solde depuis l’accueil avant de décider.' :
      cash.withoutIncome90<0 ? 'Vérifie la date de tes revenus attendus avant d’engager une dépense.' :
      'Vérifie les prochaines grosses dépenses avant de décider combien mettre de côté.';
    add(panel,'p',priority,'op-advice-main');
    if (switchToSimuler) button(panel,'Tester une décision',switchToSimuler,'op-action op-advice-action');
    const more=details(panel,'Comprendre ce conseil');
    const list=add(more,'ul',null,'op-list');
    if (cash.deepest90) {
      listRow(list,'Vérifie les revenus attendus et les dates de paiement',null,
        'Un manque de '+money(cash.deepest90.shortfall)+' est prévu le '+date(cash.deepest90.date)+'. Aucun report n’est appliqué.');
    } else if (result.known && cash.withoutIncome90<0) {
      listRow(list,'Vérifie la date de tes revenus attendus',null,
        'Sans eux, le solde prévu dans 90 jours serait de '+money(cash.withoutIncome90)+'.');
    }
    if (!result.known) listRow(list,'Confirme ton solde depuis l’accueil',null,'Sans solde de départ confirmé, ORION ne peut pas estimer ce qu’il te restera.');
    if (reliability.excluded) listRow(list,'Vérifie les dates manquantes',null,reliability.excluded+' opérations ne sont pas prises en compte'+(positive(reliability.undatedOutflows) ? ', dont '+money(reliability.undatedOutflows)+' de dépenses sans date.' : '.'));
    for (const p of result.optimizations.slice(0,3)) {
      if (p.kind==='category-review') {
        const category=cats && Object.hasOwn(cats,p.category) ? cats[p.category] : p.category;
        listRow(list,'Regarde les dépenses « '+category+' »',money(p.delta)+' de plus','Comparé à la moyenne des '+p.historyCount+' mois terminés. Vérifie si cette hausse est ponctuelle avant de prévoir une économie.');
      }
    }
    const upcoming=result.rendezvousAdvanced.find(x=>positive(x.remaining));
    if (upcoming) listRow(list,'Prépare '+upcoming.name,money(upcoming.remaining)+' à prévoir','Le '+date(upcoming.date)+', après déduction de la réserve liée.');
    else if (positive(provision12.remaining)) listRow(list,'Planifie l’argent à mettre de côté',money(provision12.remaining)+' à prévoir','Le plan déduit les réserves déjà constituées.');
    if (!list.children.length) listRow(list,'Rien à signaler pour le moment',null,'Aucune action chiffrée ne ressort des opérations connues.');
  }

  function technical(parent, result) {
    const d=details(parent,'Comment ORION calcule ces chiffres');
    d.id='op-methode';
    const r=result.decisionSupport.reliability;
    add(d,'p','Les prévisions utilisent les opérations datées et les revenus attendus. Un revenu attendu n’est pas de l’argent reçu.');
    add(d,'p','Le solde du moment vient des opérations enregistrées, pas d’une connexion à ton compte bancaire. Les réserves ne sont pas rajoutées au solde.');
    if (Number.isFinite(result.bilan.income) && Number.isFinite(result.bilan.paidIncome)) {
      const planned=root.ORION_CORE.money(result.bilan.income-result.bilan.paidIncome);
      add(d,'p','Revenus encore attendus ce mois-ci : '+money(planned)+'. Le reste après épargne décrit le mois prévu ; ce n’est pas le montant disponible sur ton compte.');
    }
    add(d,'p','Fiabilité de l’analyse : '+r.closedMonths+' mois comparables. Informations manquantes : '+r.excluded+' opérations non prises en compte.');
    if (r.undatedOutflows>0) add(d,'p','Dépenses sans date : '+money(r.undatedOutflows)+'.');
    add(d,'p','Les simulations et les réponses d’ORION ne modifient pas ton budget.');
    button(d,'Changer de mois',()=>document.getElementById('periodBtn')?.click());
  }

  function mount(parent,snapshot,cats,context={}) {
    if (!parent) return;
    const old=parent.querySelector('#orionBilanV73');
    if (old) old.remove();
    const card=add(parent,'section',null,'op-dashboard');
    card.id='orionBilanV73';
    card.setAttribute('aria-label','ORION Intelligence');
    parent.insertBefore(card,parent.firstElementChild);
    const state=chartState.get(snapshot)||{horizon:30,day:null,view:'bilan'};
    chartState.set(snapshot,state);
    try {
      const input=snapshot(), result=root.ORION_INTELLIGENCE.advanced(input);
      const title=add(card,'div',null,'op-bilan-heading');
      add(title,'h2','Bilan intelligent');
      add(title,'time',date(input.today,dayFormat)).dateTime=input.today;
      const tabs=add(card,'div',null,'op-view-tabs');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Vues ORION Intelligence');
      const definitions=[['bilan','Bilan'],['previsions','Prévisions'],['simuler','Simuler']];
      const buttons={}, panels={};
      for (const [id,name] of definitions) {
        const btn=button(tabs,name,()=>activate(id),'op-view-tab');btn.id='op-tab-'+id;btn.setAttribute('role','tab');btn.setAttribute('aria-controls','op-view-'+id);
        buttons[id]=btn;
      }
      for (const [id] of definitions) {
        const panel=add(card,'div',null,'op-view-panel');panel.id='op-view-'+id;panel.dataset.view=id;
        panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby','op-tab-'+id);panel.tabIndex=0;
        panels[id]=panel;
      }
      const overview=panels.bilan, forecasts=panels.previsions, sim=panels.simuler;
      urgent(overview,result,input,context);
      indicators(overview,input,result);
      const chart=forecast(overview,input,result,state);
      const chartBefore=add(overview,'div',null,'op-chart-anchor');chartBefore.hidden=true;
      const api=root.ORION_PREMIUM_DECISIONS;
      const simBefore=add(overview,'div',null,'op-sim-anchor');simBefore.hidden=true;
      const simulator=typeof api?.mountSimulator==='function'?api.mountSimulator(overview,input,result,cats):
        typeof api?.mount==='function'?api.mount(overview,input,result,cats):
        root.ORION_BILAN_A2?.mount?.(overview,input,result);
      changes(overview,context);
      protection(overview,context);
      const upcoming=obligations(overview,input,result);
      const upcomingBefore=add(overview,'div',null,'op-chart-anchor');upcomingBefore.hidden=true;
      recommendations(overview,input,result,cats,()=>{activate('simuler');buttons.simuler.focus();});
      if (typeof api?.mountAssistant==='function') {
        const assistant=details(overview,'Poser une question à ORION');
        assistant.id='op-assistant';
        api.mountAssistant(assistant,input,result,cats);
      }
      const method=details(overview,'Comprendre ma santé financière');
      score(method,result);
      technical(overview,result);
      function activate(id) {
        state.view=id;
        for (const [name] of definitions) {
          const current=name===id;
          buttons[name].setAttribute('aria-selected',String(current));
          buttons[name].tabIndex=current?0:-1;
          panels[name].hidden=!current;
        }
        if(simulator?.nodeType===1){
          if(id==='simuler')sim.append(simulator);
          else if(simulator.parentNode!==overview)simBefore.after(simulator);
        }
        if (id==='previsions') {
          if (chart.parentNode!==forecasts) forecasts.append(chart,upcoming);
        } else if (chart.parentNode!==overview) {
          overview.insertBefore(chart,chartBefore);
          overview.insertBefore(upcoming,upcomingBefore);
        }
      }
      tabs.addEventListener('keydown',e=>{
        const index=definitions.findIndex(([name])=>buttons[name]===e.target);
        if (index<0) return;
        const n=definitions.length;
        const order={ArrowLeft:(index+n-1)%n,ArrowRight:(index+1)%n,Home:0,End:n-1};
        if (!Object.hasOwn(order,e.key)) return;
        e.preventDefault();const id=definitions[order[e.key]][0];activate(id);buttons[id].focus();
      });
      activate(state.view || 'bilan');
    } catch (error) {
      // Keep the historical screens available even if a display dependency fails.
      card.remove();
      if (legacy?.mount) legacy.mount(parent,snapshot,cats);
      else add(parent,'p','Bilan indisponible. Tu peux continuer à utiliser les autres outils.');
    }
  }
  root.ORION_BILAN_V73={mount};
})(window);
