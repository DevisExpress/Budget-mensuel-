(function(root){'use strict';
// Repères textuels d’ORION, pas des logos officiels. Aucune image tierce.
const table=[
 ['netflix','Netflix','N','abonnements','netflix',['netflix','netflix com','netflix standard','netflix premium']],
 ['chatgpt','ChatGPT','AI','abonnements','entertainment',['chatgpt','chat gpt','openai','open ai']],
 ['spotify','Spotify','♫','abonnements','spotify',['spotify']],
 ['amazon-prime','Amazon Prime','P','abonnements','entertainment',['amazon prime','prime video','primevideo']],
 ['amazon','Amazon','A','autres','shopping',['amazon','amzn','amazon marketplace']],
 ['disney-plus','Disney+','D+','abonnements','entertainment',['disney plus','disneyplus','disney +','disney']],
 ['youtube','YouTube','YT','abonnements','entertainment',['you tube','youtube','youtube premium']],
 ['apple','Apple','AP','abonnements','communications',['apple','apple com bill','icloud','i cloud','itunes','app store']],
 ['orange','Orange','O','abonnements','communications',['orange','orange mobile','orange fibre','sosh']],
 ['free','Free','F','abonnements','free',['free mobile','freebox','free']],
 ['sfr','SFR','SFR','abonnements','communications',['sfr','red by sfr']],
 ['bouygues','Bouygues Telecom','BT','abonnements','communications',['bouygues telecom','bouygues','b and you','b&you']],
 ['carrefour','Carrefour','🛒','alimentation','food',['carrefour','carrefour market','carrefour city']],
 ['leclerc','E.Leclerc','E','alimentation','food',['e leclerc','eleclerc','leclerc','centre leclerc']],
 ['lidl','Lidl','L','alimentation','food',['lidl']],
 ['aldi','Aldi','A','alimentation','food',['aldi']],
 ['auchan','Auchan','AU','alimentation','food',['auchan']],
 ['monoprix','Monoprix','M','alimentation','food',['monoprix']],
 ['intermarche','Intermarché','IM','alimentation','food',['intermarche']],
 ['super-u','Super U','U','alimentation','food',['super u','hyper u','u express','systeme u']],
 ['grand-frais','Grand Frais','GF','alimentation','food',['grand frais']],
 ['picard','Picard','PI','alimentation','food',['picard','picard surgeles']],
 ['mcdonalds','McDonald’s','MC','alimentation','food',['mcdonalds','mcdonald s','mc donalds','mc donald s','mcdo']],
 ['burger-king','Burger King','BK','alimentation','food',['burger king','burgerking']],
 ['starbucks','Starbucks','ST','alimentation','food',['starbucks']],
 ['ikea','IKEA','IK','logement','home',['ikea']],
 ['action','Action','AC','autres','shopping',['action']],
 ['uber-eats','Uber Eats','UE','alimentation','food',['uber eats','ubereats']],
 ['delivery','Livraison repas','LR','alimentation','food',['deliveroo','just eat','justeat']],
 ['uber','Uber','U','transport','mobility',['uber','uber ride','uber trip']],
 ['sncf','SNCF','TR','transport','mobility',['sncf','sncf connect','trainline']],
 ['ratp','RATP','R','transport','mobility',['ratp','navigo','ile de france mobilites']],
 ['edf','EDF','⚡','logement','home',['edf','electricite de france']],
 ['engie','Engie','EN','logement','home',['engie','gaz de france']],
 ['total-energies','TotalEnergies','TE','logement','home',['totalenergies electricite','totalenergies gaz','totalenergies','total energies']],
 ['loyer','Loyer','⌂','logement','home',['loyer','quittance de loyer','bailleur']],
 ['assurance','Assurance','🛡️','assurances','home',['assurance','assurance auto','assurance habitation','assurances','maif','maaf','axa','macif','matmut']],
 ['sport','Sport','SP','loisirs','entertainment',['basic fit','basicfit','fitness','salle de sport','onlyfit']],
 ['carburant','Carburant','⛽','transport','mobility',['essence','carburant','gazole','diesel','station service','plein essence']],
 ['internet','Internet','◉','abonnements','communications',['internet','wifi','wi fi','box internet','forfait internet']],
 ['restaurant','Restaurant','🍴','alimentation','food',['restaurant','resto','brasserie']],
 ['pharmacie','Pharmacie','✚','sante','home',['pharmacie','parapharmacie']],
 ['cadeau','Cadeau','🎁','loisirs','entertainment',['anniversaire','cadeau','cadeau anniversaire','noel','fete de noel']],
 ['vacances','Vacances','🌴','loisirs','entertainment',['vacances','sejour','voyage']],
 ['garage','Garage','🔧','transport','mobility',['garage','reparation voiture','controle technique']],
 ['famille','Enfants','FA','enfants','home',['creche','garderie','ecole','cantine']]
];
function normalize(value){
  if(typeof value!=='string')return '';
  return value.slice(0,256).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    .replace(/\+/g,' plus ').replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').trim();
}
const aliases=table.flatMap(([id,label,mark,cat,tone,forms])=>
  forms.map(normalize).filter(Boolean).map(form=>({form,id,label,mark,suggestedCat:cat,cls:'orion-expense-monogram orion-mono-'+tone,matched:true})))
  .sort((a,b)=>b.form.length-a.form.length||(a.id<b.id?-1:a.id>b.id?1:0));
const boilerplate=/^(?:(?:cb|carte|paiement|achat|prlv|prelevement|sepa|abonnement|facture|virement|chez) )+/;
function identify(value){
  const name=normalize(value);
  if(!name)return null;
  const clean=name.replace(boilerplate,'');
  // Toute occurrence exacte l’emporte. Les suffixes sont limités à une date, une référence ou un service connu.
  const exact=aliases.find(a=>a.form===name)||aliases.find(a=>a.form===clean);
  const special=/^orange (?:jus|fruit|bio|press)/.test(clean);
  const suffix=/^(?:\d|fr(?:ance)?(?: |$)|com(?: |$)|sarl(?: |$)|sas(?: |$)|ref(?: |$)|mensuel(?:le)?(?: |$)|premium(?: |$)|mobile(?: |$)|fibre(?: |$)|express(?: |$)|drive(?: |$)|supermarche(?: |$)|market(?: |$)|city(?: |$)|connect(?: |$)|bill(?: |$))/;
  const matched=exact||(!special&&aliases.find(a=>clean.startsWith(a.form+' ')&&suffix.test(clean.slice(a.form.length+1))));
  if(!matched)return null;
  const {form,...view}=matched;
  return view;
}
root.ORION_MASTER_EXPENSE_ICONS=Object.freeze({normalize,identify});
})(typeof window!=='undefined'?window:globalThis);
