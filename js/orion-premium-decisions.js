(function(root){'use strict';
const fmt = new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'});
const money = x => Number.isFinite(x) ? fmt.format(x) : 'Non calculé';
const modes = {
  purchase: 'Faire un achat',
  'unexpected-expense': 'Faire face à un imprévu',
  'income-loss': 'Recevoir moins de revenus',
  'added-income': 'Recevoir un revenu supplémentaire',
  reduce: 'Réduire mes dépenses'
};
let simulatorId=0;
function add(parent,tag,text,cls) {
  const el=parent.ownerDocument.createElement(tag);
  if(text!=null)el.textContent=text;
  if(cls)el.className=cls;
  parent.append(el);
  return el;
}
function field(parent,label,tag='input'){
  const item=add(parent,'label',null,'op-field');
  add(item,'span',label);
  return {item,input:add(item,tag)};
}
function digitAmount(raw){
  const value=raw.trim();
  if(!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[,.]\d{1,2})?$/.test(value))return null;
  const n=Number(value.replace(/[ \u00a0\u202f]/g,'').replace(',','.'));
  return Number.isFinite(n)&&n>0&&n<=1e9?n:null;
}
function resultCard(grid,title,p){
  const card=add(grid,'div',null,'op-result'+(Number.isFinite(p?.minimum)&&p.minimum<0?' op-result--risk':''));
  add(card,'h4',title);
  add(card,'strong',p ? money(p.minimum) : '—','op-result-value');
  if(Number.isFinite(p?.balance)) add(card,'small',money(p.balance)+' en fin de période','op-note');
  return card;
}
function getEligibleOptions(input){
  // Ask the validated engine to screen potential rows. No amount is reduced at this step.
  const candidates=Object.entries(input.months||{}).flatMap(([month,m])=>(m.expenses||[]).flatMap((r,index)=>{
    if(!r.id||typeof r.dueDate!=='string'||!Number.isFinite(r.amount)||r.amount<=0)return [];
    return [{row:r,choice:{id:r.id,date:r.dueDate,expectedAmount:r.amount,month,index,action:'reduce',maximumReduction:0}}];
  }));
  const review=root.ORION_INTELLIGENCE.advanced({...input,allowDeclaredFlexibility:false,
    flexibleCandidates:candidates.map(x=>x.choice)}).decisionSupport?.remedies;
  if(!review||!Array.isArray(review.items))throw Error('Sélection des dépenses indisponible');
  const key=(id,date,cents)=>JSON.stringify([id,date,cents]);
  const group=new Map();
  for(const by of candidates){
    const f=key(by.choice.id,by.choice.date,root.ORION_CORE.cents(by.choice.expectedAmount));
    const groupEntry=group.get(f)||[];groupEntry.push(by);group.set(f,groupEntry);
  }
  return review.items.flatMap(item=>{
    const list=group.get(key(item.id,item.date,root.ORION_CORE.cents(item.amount)));
    return list?.length===1?list:[];
  });
}
function mountSimulator(parent,input,result){
  const panel=add(parent,'section',null,'op-card op-decisions');panel.dataset.opSimulator='';
  add(panel,'h3','Et si… ?','op-module-title');
  add(panel,'p','Teste les conséquences avant d’agir.','op-module-note');
  const form=add(panel,'form',null,'op-decision-form');
  const tabs=add(form,'fieldset',null,'op-decision-modes');
  add(tabs,'legend','Décision à tester','op-sr-only');
  const name='op-scenario-'+(++simulatorId);
  const modesById={};
  for(const [id,mode] of Object.entries(modes)){
    const l=add(tabs,'label',null,'op-decision-radio'), b=add(l,'input');
    add(l,'span',mode);b.name=name;b.type='radio';b.value=id;b.checked=id==='purchase';modesById[id]=b;
  }
  const amount=field(form,'Montant en euros');
  amount.input.type='text';amount.input.inputMode='decimal';amount.input.autocomplete='off';amount.input.maxLength=18;amount.input.placeholder='Ex. : 100';
  const slider=field(form,'Ajuster le montant simulé');
  slider.input.type='range';slider.input.min='0';slider.input.max='2000';slider.input.step='10';slider.input.value='0';
  slider.input.setAttribute('aria-valuetext',money(0));
  const reduce=add(form,'div',null,'op-reduction-fields');reduce.hidden=true;
  const reduction=field(reduce,'Quelle dépense peux-tu réduire ?','select').input;
  const flexLabel=add(reduce,'label',null,'op-flex-confirm'),flex=add(flexLabel,'input');
  flex.type='checkbox';add(flexLabel,'span','Je confirme que je peux réduire cette dépense.');
  const reduceNote=add(reduce,'p',null,'op-module-note');
  const date=field(form,'Dans combien de jours ? (0 à 90)');
  date.input.type='text';date.input.inputMode='numeric';date.input.autocomplete='off';date.input.maxLength=2;date.input.placeholder='0 = aujourd’hui';
  const outcomes=add(panel,'div',null,'op-decision-outcomes');
  const summary=add(outcomes,'p','Solde le plus bas prévu sur 60 jours','op-module-note');
  const grid=add(outcomes,'div',null,'op-decision-results');grid.dataset.opDecisionResults='';
  const status=add(outcomes,'div',null,'op-response op-decision-risk');status.setAttribute('role','status');status.dataset.opDecisionStatus='';
  const settings=add(panel,'details',null,'op-simulation-settings');
  add(settings,'summary','Période de comparaison');
  const duration=field(settings,'Sur quelle période ?','select');
  for(const days of [30,60,90]){const option=add(duration.input,'option',days+' jours');option.value=String(days);}
  duration.input.value='60';

  let kind='purchase', eligible=null;
  function statusText(title,body,worse=false){
    status.replaceChildren();status.classList.toggle('op-decision-risk--high',worse);
    if(title)add(status,'strong',title);if(body)add(status,'p',body);
  }
  function choose(next){
    kind=next;
    slider.item.hidden=kind==='reduce';
    date.item.hidden=kind!=='unexpected-expense'&&kind!=='added-income';date.input.disabled=date.item.hidden;
    reduce.hidden=kind!=='reduce';reduction.disabled=reduce.hidden;flex.disabled=reduce.hidden;
    for(const n of [amount.input,date.input,reduction])n.removeAttribute('aria-invalid');
    if(kind==='reduce'&&eligible===null){
      try{eligible=getEligibleOptions(input);}
      catch{eligible=[];reduceNote.textContent='Impossible de vérifier quelles dépenses sont utilisables pour cette simulation.';}
      const empty=add(reduction,'option','Choisis une dépense');empty.value='';
      for(const [index,{row}] of eligible.entries()){
        const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(row.dueDate);
        const when=match?match[3]+'/'+match[2]+'/'+match[1]:'';
        const option=add(reduction,'option',String(row.name||'Dépense')+' · '+money(row.amount)+(when?' · '+when:''));
        option.value=String(index);
      }
      if(!eligible.length&&!reduceNote.textContent)reduceNote.textContent='Aucune dépense prévue ne peut être testée ici. Les dépenses payées, essentielles ou récurrentes ne sont pas proposées.';
      else if(eligible.length)reduceNote.textContent='Choisis seulement une dépense que tu sais pouvoir réduire. Le montant sera testé, pas enregistré.';
    }
    if(kind==='reduce'&&!eligible?.length){reduction.disabled=true;flex.disabled=true;}
    render();
  }
  function render(){
    const days=Number(duration.input.value), base=result.projections?.find(p=>p.days===days), raw=amount.input.value.trim();
    summary.textContent='Solde le plus bas prévu sur '+days+' jours';
    for(const n of [amount.input,date.input,reduction])n.removeAttribute('aria-invalid');
    let next=null, extra='';
    function show(){grid.replaceChildren();resultCard(grid,'Avant simulation',base);resultCard(grid,'Après simulation',next);}
    if(!raw){show();statusText('','Indique un montant pour comparer. Aucune donnée modifiée.');return;}
    const amountValue=digitAmount(raw);
    if(amountValue===null){amount.input.setAttribute('aria-invalid','true');show();statusText('Montant à vérifier','Indique un montant supérieur à zéro, avec deux décimales au maximum.');return;}
    if(!result.known){show();statusText('Solde à confirmer','Confirme ton solde dans l’accueil avant d’estimer cette décision. Aucune donnée modifiée.');return;}
    const delay=date.item.hidden?'':date.input.value.trim();
    if(delay&&(!/^\d{1,2}$/.test(delay)||Number(delay)>90)){date.input.setAttribute('aria-invalid','true');show();statusText('Délai à vérifier','Indique un nombre de jours entre 0 et 90.');return;}
    try{
      let scenario;
      if(kind==='reduce'){
        const selected=reduction.value!==''?eligible?.[Number(reduction.value)]:null;
        if(!selected||!flex.checked){show();statusText('Réduction non appliquée','Choisis une dépense et confirme qu’elle peut être réduite.');return;}
        if(root.ORION_CORE.cents(amountValue)>root.ORION_CORE.cents(selected.row.amount)){
          amount.input.setAttribute('aria-invalid','true');show();statusText('Montant à vérifier','La réduction ne peut pas dépasser '+money(selected.row.amount)+'.');return;
        }
        const plan=root.ORION_INTELLIGENCE.advanced({...input,allowDeclaredFlexibility:false,
          flexibleCandidates:[{...selected.choice,maximumReduction:amountValue}]}).decisionSupport?.remedies;
        if(plan?.items?.length!==1||!plan.scenario||root.ORION_CORE.cents(plan.scenario.amountReduced)!==root.ORION_CORE.cents(amountValue)){
          show();statusText('Réduction non appliquée','Cette dépense ne répond plus aux conditions de simulation.');return;
        }
        scenario=plan.scenario;
        extra='Réduction testée : '+money(scenario.amountReduced)+'. ';
      }else if(kind==='added-income'){
        // A hypothetical dated credit goes into a detached, ephemeral engine input.
        // The engine still sets the event order (outflows before inflows).
        const daysToIncome=Number(delay);
        const dueDate=new Date(Date.parse(input.today+'T00:00:00Z')+86400000*daysToIncome).toISOString().slice(0,10);
        const month=dueDate.slice(0,7), block=input.months[month]||{};
        const months={...input.months,[month]:{...block,income:[...(block.income||[]),{amount:amountValue,dueDate,paid:false}]}};
        scenario=root.ORION_INTELLIGENCE.advanced({...input,months},{omitDecisions:true});
        extra=daysToIncome>days?'Le revenu arrive après la période choisie. ':'Revenu simulé : '+money(amountValue)+'. Un versement ne comble pas un manque intervenu plus tôt. ';
      }else{
        scenario=root.ORION_INTELLIGENCE.simulate(input,{kind,amount:amountValue,days:Number(delay)});
        if(kind==='income-loss')extra='Revenu retiré du scénario sur 90 jours : '+money(scenario.appliedLoss)+' sur '+money(scenario.amount)+' demandés. ';
        if(kind==='unexpected-expense'&&scenario.days>days)extra='L’imprévu tombe après la période choisie. ';
      }
      next=scenario.projections.find(p=>p.days===days);
    }catch{show();statusText('Calcul indisponible','Je ne peux pas comparer avec les informations disponibles.');return;}
    show();
    if(!Number.isFinite(base?.minimum)||!Number.isFinite(next?.minimum)){
      statusText('Prévision incomplète',extra+'Pas assez d’informations pour estimer le solde. Aucune donnée modifiée.');return;
    }
    const worse=next.minimum<0&&next.minimum<base.minimum;
    const title=worse?'Cette décision augmente ton risque':next.minimum<0?(next.minimum>base.minimum?'Le risque baisse, mais il reste un manque':'Un manque d’argent reste possible'):next.minimum<base.minimum?'Ton solde le plus bas diminue':'Aucun manque prévu avec cette décision';
    const subtitle=next.minimum<0?'Il pourrait te manquer jusqu’à '+money(-next.minimum)+'. ': 'Estimation basée sur les opérations prises en compte. ';
    statusText(title,subtitle+extra+'Aucune donnée modifiée.',worse);
  }
  Object.entries(modesById).forEach(([id,b])=>b.addEventListener('change',()=>{if(b.checked)choose(id);}));
  amount.input.addEventListener('input',()=>{
    const value=digitAmount(amount.input.value);
    if(value!==null || !amount.input.value.trim()){
      slider.input.value=String(Math.min(2000,value??0));
      slider.input.setAttribute('aria-valuetext',money(Number(slider.input.value)));
    }
    render();
  });
  slider.input.addEventListener('input',()=>{
    const value=Number(slider.input.value);
    slider.input.setAttribute('aria-valuetext',money(value));
    amount.input.value=value?String(value):'';
    render();
  });
  date.input.addEventListener('input',render);
  for(const n of [flex,duration.input])n.addEventListener('change',render);
  reduction.addEventListener('change',()=>{flex.checked=false;render();});
  form.addEventListener('submit',e=>{e.preventDefault();e.stopPropagation();render();});
  choose(kind);
  return panel;
}
const suggestions=[
  ['Un risque de découvert ?','Y a-t-il un risque de découvert dans les 60 jours ?'],
  ['Combien mettre de côté ?','Combien dois-je mettre de côté pour mes dépenses annuelles ?'],
  ['Que faire en priorité ?','Que faire pour éviter le découvert ?']
];
function plain(s){
  return String(s)
    .replace(/\bpoint bas\b/gi,'Solde le plus bas')
    .replace(/flux connus/gi,'opérations prises en compte')
    .replace(/Flux exclus :/gi,'Informations manquantes :')
    .replace(/des flux ne sont pas utilisables/gi,'certaines opérations ne peuvent pas être prises en compte')
    .replace(/aucun flux exclu/gi,'toutes les opérations sont prises en compte')
    .replace(/\bencaissements\b/gi,'entrées d’argent')
    .replace(/\bcreux\b/gi,'solde le plus bas')
    .replace(/à J\+(\d+)/g,'dans $1 jours')
    .replace(/Prévision conditionnelle, solde non bancaire\./g,'C’est une estimation, pas le solde de ta banque.')
    .replace(/\bPremier déficit possible\b/g,'Premier manque d’argent possible')
    .replace(/\bAucun déficit identifié\b/g,'Pas de manque d’argent repéré')
    .replace(/\bd’échéances identifiées\b/g,'de dépenses prévues')
    .replace(/\bdéjà affectés\b/g,'déjà mis de côté');
}
function mountAssistant(parent,input,result){
  const panel=add(parent,'section',null,'op-card op-assistant');panel.dataset.opAssistant='';
  add(panel,'h3','Assistant ORION','op-module-title');
  add(panel,'p','Une question sur ton budget ? ORION répond sur cet appareil. Rien n’est envoyé.','op-module-note');
  const chips=add(panel,'div',null,'op-suggestions');chips.setAttribute('role','group');chips.setAttribute('aria-label','Questions suggérées');
  const form=add(panel,'form',null,'op-question-form');
  const question=field(form,'Ta question','textarea').input;
  question.rows=2;question.maxLength=400;question.placeholder='Ex. : Combien me restera-t-il dans 60 jours ?';
  const ask=add(form,'button','Poser ma question','op-primary');ask.type='submit';
  const answer=add(panel,'p',null,'op-response');answer.setAttribute('role','status');answer.dataset.opAnswer='';
  const reply=()=>{
    const q=question.value.trim();
    if(!q){answer.textContent='Écris ta question ou choisis un exemple.';return;}
    try{answer.textContent=plain(root.ORION_ASSISTANT.local(result,q,0,{input}).answer);}
    catch{answer.textContent='Je ne peux pas répondre avec les informations disponibles.';}
  };
  form.addEventListener('submit',e=>{e.preventDefault();e.stopPropagation();reply();});
  question.addEventListener('input',()=>{answer.textContent='';});
  for(const [name,value] of suggestions){
    const chip=add(chips,'button',name,'op-chip');chip.type='button';
    chip.addEventListener('click',()=>{question.value=value;reply();});
  }
  return panel;
}
root.ORION_PREMIUM_DECISIONS={mountSimulator,mountAssistant};
})(window);
