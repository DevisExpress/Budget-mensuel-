(function(root){'use strict';
const eur = new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'});
const money = x => Number.isFinite(x) ? eur.format(x) : 'indisponible';
function add(parent,tag,text){const node=parent.ownerDocument.createElement(tag);if(text!=null)node.textContent=text;parent.append(node);return node;}
function disclosure(parent,text){const d=add(parent,'details');d.className='bilan-a2';add(d,'summary',text);return d;}
function field(parent,title,mode,limit){
  const label=add(parent,'label',title),input=add(label,'input');input.type='text';input.inputMode=mode;input.maxLength=limit;
  input.autocomplete='off';return input;
}
function amount(input){
  const text=input.value.trim();
  if(text==='')return 0;
  if(!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[,.]\d{1,2})?$/.test(text))throw Error('amount');
  const n=Number(text.replace(/[ \u00a0\u202f]/g,'').replace(',','.'));
  if(!Number.isFinite(n)||n>1e9)throw Error('amount');
  return n;
}
function mount(parent,snapshot,result){
  const compare=disclosure(parent,'Comparer des scénarios');
  add(compare,'p','Trois hypothèses séparées, comparées au même budget. Laisse un montant vide pour ne pas appliquer cette hypothèse.');
  const inputs=add(compare,'div');inputs.className='bilan-a2-inputs';
  const purchase=field(inputs,'Achat aujourd’hui (€)','decimal',18);
  const incomeLoss=field(inputs,'Revenu attendu en moins (€)','decimal',18);
  const unexpectedExpense=field(inputs,'Dépense imprévue (€)','decimal',18);
  const unexpectedDays=field(inputs,'Délai de l’imprévu (0 à 90 jours)','numeric',2);
  const horizons=add(compare,'fieldset');add(horizons,'legend','Horizon de comparaison');
  const choices=[30,60,90].map(days=>{
    const label=add(horizons,'label'), n=add(label,'input');n.type='radio';n.name='bilanA2Horizon';n.value=String(days);
    n.checked=days===30;label.append(' '+days+' jours');return n;
  });
  const run=add(compare,'button','Comparer');run.type='button';
  const status=add(compare,'p');status.setAttribute('role','status');status.dataset.bilanA2Status='';
  const out=add(compare,'div');out.className='bilan-a2-results';
  let latest=null;
  function render(){
    if(!latest)return;
    const horizon=Number(choices.find(x=>x.checked)?.value||30);out.replaceChildren();
    for(const [key,title] of Object.entries({baseline:'Sans changement',purchase:'Achat immédiat',incomeLoss:'Revenu en moins',unexpectedExpense:'Imprévu'})){
      const v=latest[key], row=add(out,'section');row.dataset.scenario=key;
      const p=v.projections.find(x=>x.days===horizon);
      add(row,'h4',title);
      if(key==='incomeLoss')add(row,'p','Revenu retiré dans le scénario à 90 jours : '+money(v.appliedLoss)+' sur '+money(v.amount)+' demandés.');
      if(key==='unexpectedExpense' && v.amount>0)add(row,'p',v.days>0?'Dépense à J+'+v.days+(v.days>horizon?' (après l’horizon affiché).':'.'):'Dépense aujourd’hui.');
      if(key==='purchase')add(row,'p','Montant testé : '+money(v.amount)+'.');
      add(row,'p','Solde à J'+horizon+' : '+money(p?.balance)+' · Point bas : '+money(p?.minimum)+'.');
      if(key!=='baseline' && Number.isFinite(p?.balanceDelta))add(row,'p','Écart de solde : '+money(p.balanceDelta)+'.');
    }
    status.textContent='Comparaison à '+horizon+' jours. Aucune donnée modifiée.';
  }
  function invalidate(){latest=null;out.replaceChildren();status.textContent='';}
  inputs.addEventListener('input',invalidate);
  for(const n of choices)n.addEventListener('change',render);
  run.addEventListener('click',()=>{
    invalidate();
    try{
      const delay=unexpectedDays.value.trim();
      if(delay && (!/^\d{1,2}$/.test(delay)||Number(delay)>90))throw Error('days');
      const data={purchase:amount(purchase),incomeLoss:amount(incomeLoss),unexpectedExpense:amount(unexpectedExpense),unexpectedDays:Number(delay)};
      latest=root.ORION_INTELLIGENCE.compareScenarios(snapshot,data);render();
    }catch(error){
      status.textContent=error.message==='days'?'Indique un délai entre 0 et 90 jours.':error.message==='amount'?'Indique un montant positif en euros, avec au plus deux décimales.':'Comparaison indisponible avec ces données.';
    }
  });
  const assistant=disclosure(parent,'Assistant local');
  add(assistant,'p','Questions sur le solde, le risque, les provisions ou une hypothèse chiffrée. Rien n’est transmis ni enregistré.');
  const qLabel=add(assistant,'label','Ta question'), q=add(qLabel,'textarea');
  q.maxLength=400;q.rows=2;q.placeholder='Quel est mon point bas à 60 jours ?';
  const answer=add(assistant,'p');answer.setAttribute('role','status');answer.dataset.bilanA2Answer='';
  const ask=add(assistant,'button','Obtenir la réponse');ask.type='button';
  q.addEventListener('input',()=>{answer.textContent='';});
  ask.addEventListener('click',()=>{
    const question=q.value.trim().slice(0,400);
    if(!question){answer.textContent='Écris une question sur ton budget.';return;}
    try {answer.textContent=root.ORION_ASSISTANT.local(result,question,0,{input:snapshot}).answer;}
    catch {answer.textContent='Réponse indisponible avec ces données.';}
  });
}
root.ORION_BILAN_A2={mount};
})(window);
