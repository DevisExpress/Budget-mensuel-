/* Contrat expérimental V7 : l’historique est la source, aucun champ natif modifié. */
(function(root){
'use strict';
const KEY='orion_hybrid_fixture_v7';
const KINDS=new Set(['transfer','withdraw','deposit','correction']);
const deny=m=>{throw Error(m)};
const copy=x=>JSON.parse(JSON.stringify(x));
const id=x=>typeof x==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/.test(x);
const date=x=>typeof x==='string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10)===x;
function cents(x){
 if(typeof x!=='number' || !/^\d+(?:\.\d{1,2})?$/.test(String(x)))deny('Solde historique ambigu.');
 const [a,b='']=String(x).split('.');
 const n=Number(a)*100+Number(b.padEnd(2,'0'));
 if(!Number.isSafeInteger(n))deny('Montant historique hors limites.');
 return n;
}
function initial(snapshot){
 if(!snapshot||snapshot.schema!==6||snapshot.budget?.schema!==6||!snapshot.budget.monthlyData||
 !Array.isArray(snapshot.extra?.pockets)||!Array.isArray(snapshot.goals))deny('Sauvegarde normalisée R3 v6 requise.');
 if(!root.ORION_CORE?.validateBackup)deny('Validateur R3 absent.');
 root.ORION_CORE.validateBackup(snapshot);
 const balances=Object.create(null);
 for(const p of snapshot.extra.pockets){
  if(!id(p?.id)||Object.hasOwn(balances,p.id))deny('Identité de poche invalide ou dupliquée.');
  balances[p.id]=cents(p.balance);
 }
 return balances;
}
function entry(e){
 if(!e||!id(e.id)||!KINDS.has(e.kind)||!date(e.date)||!Number.isSafeInteger(e.cents)||e.cents<=0||
 !(e.from===null||id(e.from))||!(e.to===null||id(e.to))||e.from===e.to||
 !Object.keys(e).every(k=>['id','kind','date','cents','from','to','corrects','reason'].includes(k)))deny('Mouvement mal formé.');
 if(e.kind==='transfer'&&(!e.from||!e.to)||e.kind==='withdraw'&&(!e.from||e.to!==null)||e.kind==='deposit'&&(e.from!==null||!e.to)||
    e.kind==='correction'&&(!id(e.corrects)||typeof e.reason!=='string'||!e.reason.trim()||e.reason.length>160)||
    e.kind!=='correction'&&(e.corrects!==undefined||e.reason!==undefined))deny('Sémantique du mouvement invalide.');
 return {id:e.id,kind:e.kind,date:e.date,cents:e.cents,from:e.from,to:e.to,...(e.kind==='correction'?{corrects:e.corrects,reason:e.reason.trim()}:{})};
}
function view(state){
 if(!state||state.version!==7||state.purpose!=='fixture-hybrid'||
 Object.keys(state).sort().join(',')!=='entries,legacy,purpose,revision,version'||
 !Array.isArray(state.entries)||state.revision!==state.entries.length)deny('Contrat V7 incompatible ou révision incohérente.');
 const balances=initial(state.legacy), seen=new Map(), reversed=new Set();
 const entries=state.entries.map(raw=>{
  const e=entry(raw);
  if(seen.has(e.id))deny('Identifiant de mouvement répété.');
  if(e.kind==='correction'){
   const prev=seen.get(e.corrects);
   if(!prev||prev.kind==='correction'||reversed.has(prev.id)||e.cents!==prev.cents||e.from!==prev.to||e.to!==prev.from||e.date<prev.date)
     deny('Correction non imputable ou déjà effectuée.');
   reversed.add(prev.id);
  }
  for(const [k,delta] of [[e.from,-e.cents],[e.to,e.cents]]){
   if(k===null)continue;
   if(!Object.hasOwn(balances,k))deny('Poche introuvable.');
   const v=balances[k]+delta;
   if(!Number.isSafeInteger(v)||v<0)deny('Solde insuffisant ou hors limites.');
   balances[k]=v;
  }
  seen.set(e.id,e);
  return e;
 });
 return {revision:state.revision,entries,balances};
}
function createStore({storage,locks,role}){
 if(!['secours','candidat'].includes(role))deny('Version inconnue.');
 const decode=raw=>{try{return JSON.parse(raw)}catch{return deny('Stockage illisible. Aucun remplacement automatique.')}};
 const raw=()=>storage.getItem(KEY);
 const get=()=>{const v=raw();return v===null?null:decode(v)};
 const serial=fn=>{
  if(typeof locks?.request!=='function')return Promise.reject(Error('Verrou multi-fenêtres indisponible : écriture refusée.'));
  return locks.request(KEY,{mode:'exclusive'},fn);
 };
 const write=s=>{const projected=view(s);storage.setItem(KEY,JSON.stringify(s));return projected};
 return Object.freeze({
  read:()=>{const s=get();return s===null?null:view(s);},
  backup:()=>{const v=raw();if(v===null)deny('Aucun état V7 à sauvegarder.');view(decode(v));return v;},
  restore:(text,expected)=>serial(()=>{
   const incoming=decode(text);view(incoming);
   const current=raw();
   // V7 interdit la réécriture divergente. Une copie complète se restaure dans un profil vierge.
   if((current!==null&&current!==text)||expected!==current)deny('Restauration refusée : profil non vierge ou état modifié.');
   return current===text?view(incoming):write(incoming);
  }),
  migrate:snapshot=>serial(()=>{
   if(raw()!==null)deny('Migration déjà effectuée.');
   initial(snapshot);
   return write({version:7,purpose:'fixture-hybrid',legacy:copy(snapshot),entries:[],revision:0});
  }),
  append:(rawEntry,expected)=>serial(()=>{
   const s=get();const current=view(s);const proposed=entry(rawEntry);
   const previous=current.entries.find(x=>x.id===proposed.id);
   if(previous){
    if(JSON.stringify(previous)!==JSON.stringify(proposed))deny('Identifiant réutilisé avec des données différentes.');
    return {duplicate:true,...current};
   }
   if(s.revision!==expected)deny('Conflit de révision : relire avant confirmation.');
   if(role==='secours'&&!['transfer','deposit'].includes(proposed.kind))deny('Nouvelle opération non disponible en secours.');
   s.entries.push(proposed);s.revision++;
   return {duplicate:false,...write(s)};
  }),
  exportLegacy:()=>{
   const s=get();const v=view(s);
   if(v.revision!==0)deny('Export v6 refusé : le journal contient des faits financiers non restituables.');
   return copy(s.legacy);
  }
 });
}
root.ORION_HYBRID_CORE=Object.freeze({createStore,view,KEY});
})(typeof window==='undefined'?globalThis:window);
