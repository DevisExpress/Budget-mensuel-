(function(root){'use strict';
const fmt=n=>Number.isFinite(n)?n.toLocaleString('fr-FR',{style:'currency',currency:'EUR'}):'indisponible';
const normalized=q=>String(q).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[’']/g,' ').replace(/\s+/g,' ').trim();
function horizon(q){const n=normalized(q),single=n.match(/\b(30|60|90)\s*(?:jours?|j)\b/);if(single)return +single[1];
  if(/\b(?:trois|3) mois\b/.test(n))return 90;if(/\b(?:deux|2) mois\b/.test(n))return 60;return 30;}
function intent(q){const n=normalized(q);
  if(/\b(?:imprevu|panne|reparation|achat|acheter|simul\w*)\b|(?:revenu|salaire|prime|paie).{0,45}(?:pas|perd|manqu|dispar|baiss)|(?:sans|perd\w*|perte de|baisse de).{0,24}(?:revenu|salaire|prime|paie)/.test(n))return 'purchase';
  if(/provision|annuel|annuelle|echeance|epargn|reserve|vacance/.test(n))return 'savings';
  if(/(?:comment|quoi|puis je|que faire|eviter|combler|couvrir|reduire|reporter).{0,70}(?:deficit|decouvert|manque|creux|depense)|\bplan d action\b|\bque faire\b/.test(n))return 'actions';
  if(/fiabil|donnees|datees|manquantes|incertaines|puis je me fier|exclus/.test(n))return 'reliability';
  if(/deficit|risque|decouvert|a sec|point bas|manquer d argent|sous zero|creux/.test(n))return 'risk';
  if(/score|sante|bilan|structure/.test(n))return 'health';
  if(/solde|prevision|combien me restera|reste combien|mois|jour/.test(n))return 'forecast';return 'help';}
function projection(r,h){return r.projections?.find(x=>x.days===h)||r.predict?.find(x=>x.days===h)||r.predict?.find(x=>x.days===30);}
function forecastAnswer(r,q,p){if(/fin (?:du|de ce) mois/.test(normalized(q)))return 'La fin du mois civil n’est pas l’horizon de 30 jours. Consulte le solde de fin de mois sur l’accueil, ou demande une estimation à 30, 60 ou 90 jours.';return 'Solde calculé à '+(p?.days??30)+' jours : '+fmt(p?.balance)+'. Point bas : '+fmt(p?.minimum)+'. Sans revenus attendus : '+fmt(p?.withoutIncome);}
function riskAnswer(r,p,h){
  const incomplete=r.known===false||!Number.isFinite(p?.balance)||r.unknown.length>0;
  if(r.firstDeficit&&(!Number.isFinite(r.firstDeficit.day)||r.firstDeficit.day<=h)){
    const warning='Premier déficit possible le '+r.firstDeficit.date+' : '+fmt(r.firstDeficit.shortfall);
    return (incomplete?'Données incomplètes. ':'')+warning+' d’après les flux connus. Point bas sur '+h+' jours : '+fmt(p?.minimum)+'.';
  }
  return incomplete?'Données insuffisantes pour évaluer complètement le risque de déficit.':p?.withoutIncome<0?'Sans les revenus prévus, le solde tomberait à '+fmt(p.withoutIncome)+'. Vérifie leur date et leur montant.':'Aucun déficit identifié à '+h+' jours dans les flux connus ; ce n’est pas une garantie.';
}
function statedAmount(q){const matches=[...String(q).matchAll(/(?:^|[^\d\w.,-])(-?(?:\d{1,3}(?:[ \u202f\u00a0]\d{3})+|\d+)(?:[.,]\d{1,2})?)\s*(?:€|euros?\b)/gi)];
  return matches.length===1?Number(matches[0][1].replace(/[ \u202f\u00a0]/g,'').replace(',','.')):matches.length>1?NaN:null;}
function scenarioKind(q){const n=normalized(q);return /imprevu|panne|reparation/.test(n)?'unexpected-expense':/(?:sans|perd\w*|perte de|baisse de).{0,24}(?:revenu|salaire|prime|paie)|(?:revenu|salaire|prime|paie).{0,45}(?:pas|perd|manqu|dispar|baiss)/.test(n)?'income-loss':'purchase';}
function local(r,q,amount=0,options={}){
  const i=intent(q),h=horizon(q), p=projection(r,h), d=r.decisionSupport;
  let answer;
  switch(i){
    case 'forecast':answer=forecastAnswer(r,q,p);break;
    case 'risk':answer=riskAnswer(r,p,h);break;
    case 'health':{
      if(d?.structure){
        const names={surplus:'excédent',balanced:'équilibre',deficit:'déficit',insufficient:'non évaluée'};
        answer='Structure du budget : '+names[d.structure.status]+'. Marge prévue : '+fmt(d.structure.margin)+'. '+(Number.isFinite(d.structure.historicalMedian)?'Marge médiane sur '+d.structure.closedMonths+' mois clôturés : '+fmt(d.structure.historicalMedian)+'. ':'Historique clôturé insuffisant pour confirmer une tendance. ')+'Cette mesure n’écarte pas un problème de trésorerie. '+riskAnswer(r,projection(r,90),90);
      }else answer='Score budgétaire : '+(r.healthAdvanced.score??'indisponible')+' / 100. Couverture : '+r.healthAdvanced.coverage+' %. Marge prévue : '+fmt(r.bilan.margin);
      break;}
    case 'reliability':answer='Fiabilité des données : '+(d?.reliability?.openingKnown===false||r.known===false?'solde de départ inconnu. ':r.unknown.length?'des flux ne sont pas utilisables. ':'aucun flux exclu dans la saisie analysée. ')+'Dépenses non datées : '+fmt(d?.reliability?.undatedOutflows??r.missingOut)+'. Confirme les dates des revenus attendus ; ce n’est pas une probabilité.';break;
    case 'actions':{
      const a=d?.remedies;const cash=riskAnswer(r,projection(r,90),90);
      answer=cash+' '+(a?.declaredReduction>0?'Réductions confirmées pour la simulation : '+fmt(a.declaredReduction)+'. Besoin restant : '+fmt(a.uncovered)+'.':'Aucune réduction validée : je ne propose pas de supprimer une charge sur son seul libellé. Vérifie les échéances et encaissements avant le creux. La comparaison de scénarios ne change aucune opération.');break;}
    case 'savings':{
      const annual=d?.provision12;
      answer=annual?'Sur 12 mois : '+fmt(annual.due)+' d’échéances identifiées ; '+fmt(annual.allocated)+' déjà affectés et '+fmt(annual.remaining)+' encore à couvrir.'+(annual.dueNow>0?' Dont '+fmt(annual.dueNow)+' à couvrir maintenant.':'') :
        r.rendezvousAdvanced.length?r.rendezvousAdvanced.slice(0,3).map(x=>'Échéance '+x.date+' : reste '+fmt(x.remaining)+', provision indicative '+fmt(x.monthly)).join(' ; '):'Aucune échéance annuelle identifiée.';
      break;}
    case 'purchase':{
      const explicit=statedAmount(q), n=explicit===null?amount:explicit, kind=scenarioKind(q);
      const delay=normalized(q).match(/\bdans\s+(\d{1,3})\s*(?:jours?|j)\b/), days=kind==='unexpected-expense'&&delay?Number(delay[1]):0;
      if(!Number.isFinite(n)||n<0||n>1e9||days>90||!Number.isFinite(p?.balance))answer='Montant, date ou prévision indisponible. Donne un seul montant en euros ; précise le délai en jours pour un imprévu.';
      else if(explicit===null&&n===0)answer='Quel montant veux-tu tester ? Indique un seul montant en euros dans ta question ou dans le champ.';
      else if(options.input&&root.ORION_INTELLIGENCE?.simulate){
        const v=root.ORION_INTELLIGENCE.simulate(options.input,{kind,amount:n,days}), x=v.projections.find(a=>a.days===h);
        const name=kind==='income-loss'?'Revenu retiré '+fmt(v.appliedLoss)+' sur '+fmt(n)+' demandés':kind==='unexpected-expense'?'Imprévu de '+fmt(n)+(days?' à J+'+days:' aujourd’hui'):'Après achat immédiat de '+fmt(n);
        answer=name+' : solde à '+h+' jours '+fmt(x?.balance)+'. Point bas '+fmt(x?.minimum)+'.';
      }else if(kind==='purchase')answer='Après achat immédiat de '+fmt(n)+' : solde à '+(p.days||30)+' jours '+fmt(Math.round((p.balance-n)*100)/100)+'. Minimum estimé '+fmt(Math.round((p.minimum-n)*100)/100);
      else answer='Ce scénario nécessite les opérations prévues. Ouvre le Bilan pour l’examiner.';
      break;}
    default:answer='Essaie « Quel est mon point bas à 60 jours ? », « Comment éviter le découvert ? » ou « Quel effet si ma prime de 250 € n’arrive pas ? »';
  }
  return {intent:i,answer:answer+' Prévision conditionnelle, solde non bancaire. Flux exclus : '+r.unknown.length+'. Aucune donnée modifiée.'};}
root.ORION_ASSISTANT={local};})(typeof window!=='undefined'?window:globalThis);
