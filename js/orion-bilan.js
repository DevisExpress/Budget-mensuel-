(function(root){'use strict';
const fmt = new Intl.NumberFormat('fr-FR', {style:'currency', currency:'EUR'});
const money = n => Number.isFinite(n) ? fmt.format(n) : 'indisponible';
const date = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split('-').reverse().join('/') : 'date inconnue';
function add(parent, tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  parent.append(node); return node;
}
function details(parent,title) {const x=add(parent,'details'); add(x,'summary',title); return x;}
let horizon=30;
function show(body, r, cats) {
  const d=r.decisionSupport, gap=d.cash.deepest90;
  add(body,'p',gap ? 'Alerte à 90 jours : jusqu’à '+money(gap.shortfall)+' manquants le '+date(gap.date)+'.' :
    !r.known ? 'Trésorerie non évaluable : confirme le solde au début du mois en cours.' :
    d.cash.withoutIncome90<0 ? 'Trésorerie dépendante des revenus attendus : '+money(d.cash.withoutIncome90)+' sans ces encaissements à J90.' :
    'Pas de déficit estimé à 90 jours sur les opérations connues.',gap?'bilan-alert':null);
  add(body,'p','Santé structurelle : '+(d.structure.status==='insufficient'?'non évaluée.':'marge du mois après épargne '+money(d.structure.margin)+'.'));
  add(body,'p','Fiabilité : '+d.reliability.excluded+' flux exclus, dont '+money(d.reliability.undatedOutflows)+' de sorties sans date. Historique comparable : '+d.reliability.closedMonths+' mois.');
  add(body,'p','Estimations à partir du mois en cours, pas un solde bancaire. Vérifie les impayés des mois précédents et les encaissements incertains.');
  const forecast=add(body,'section');
  add(forecast,'h3','Prévisions de trésorerie');
  const label=add(forecast,'label','Horizon ');
  const select=add(label,'select');
  for (const days of [30,60,90]) {const option=add(select,'option',days+' jours');option.value=String(days);}
  select.value=String(horizon);
  const result=add(forecast,'p'); result.setAttribute('aria-live','polite'); result.dataset.bilanProjection='';
  const refresh=()=>{horizon=Number(select.value);const p=r.projections.find(x=>x.days===horizon);
    if(!p)return;
    result.textContent='Solde à J'+p.days+' : '+money(p.balance)+' · Point bas : '+money(p.minimum)+' · Sans revenus attendus : '+money(p.withoutIncome)+'.';};
  select.addEventListener('change',refresh);refresh();
  const h=r.healthDetailed;
  const health=details(body,'Score et méthode : '+(h.score===null?'non calculable':h.score+'/100')+' · couverture '+h.coverage+' %');
  const names={margin:'Marge prévue',liquidity:'Liquidité',history:'Mois clôturés équilibrés',provisions:'Échéances couvertes'};
  for(const p of h.dimensions)add(health,'p',names[p.id]+' : '+(p.score===null?'non évalué':p.score+'/100')+' (poids '+p.weight+' %).');
  add(health,'p','Le score ne neutralise jamais une alerte de trésorerie.');
  const a=d.provision12, provision=details(body,'Provisionnement sur 12 mois');
  add(provision,'p',money(a.remaining)+' restent à couvrir sur '+money(a.due)+' ; '+money(a.allocated)+' déjà fléchés, '+money(a.dueNow)+' à couvrir maintenant.');
  add(provision,'p','Seules les poches explicitement liées sont imputées. Les réserves de sécurité sont exclues.');
  const list=add(provision,'ul');
  for(const m of a.months)add(list,'li',date(m.from)+' au '+date(m.through)+' : '+money(m.toSetAside)+' à mettre de côté ; '+money(m.due)+' d’échéances.');
  const actions=details(body,'Actions à examiner');
  if(gap) add(actions,'p','Avant le '+date(gap.date)+', vérifie les encaissements et les sorties : objectif indicatif, couvrir '+money(gap.shortfall)+'. Aucune charge n’est supposée supprimable.');
  if(!r.known) add(actions,'p','Confirme le solde de départ depuis l’accueil avant toute décision.');
  for(const p of r.optimizations){
    if(p.kind==='category-review') add(actions,'p',(Object.hasOwn(cats,p.category)?cats[p.category]:p.category)+' : '+money(p.delta)+' de plus que la moyenne des '+p.historyCount+' mois soldés. Vérifie si la hausse est ponctuelle.');
    if(p.kind==='provision-review') add(actions,'p','Échéance du '+date(p.date)+' : '+money(p.remaining)+' à couvrir'+(p.dueNow?' maintenant.':' (repère : '+money(p.monthly)+' par mois).'));
  }
  if(!gap && r.known && !r.optimizations.length) add(actions,'p','Aucune autre action chiffrée sur les opérations connues.');
}
function mount(parent, snapshot, cats) {
  if(!parent)return;
  const card=add(parent,'details',null,'card orion-bilan-v73'); card.id='orionBilanV73';
  parent.insertBefore(card,parent.firstElementChild);
  add(card,'summary','Bilan intelligent');
  add(card,'p','Prévisions, risques et provisions · calcul local, sans modifier le budget.');
  const body=add(card,'div');
  card.addEventListener('toggle',()=>{
    if(!card.open)return;
    body.replaceChildren();
    try {
      const input=snapshot(), result=root.ORION_INTELLIGENCE.advanced(input); show(body,result,cats);
      if(root.ORION_BILAN_A2){
        const extra=add(body,'div');
        try {root.ORION_BILAN_A2.mount(extra,input,result);}
        catch {extra.replaceChildren();add(extra,'p','Comparaison et assistant indisponibles.');}
      }
    }
    catch {body.replaceChildren();add(body,'p','Bilan indisponible. Les fonctions historiques restent accessibles.');}
  });
}
root.ORION_BILAN_V73={mount};
})(window);
