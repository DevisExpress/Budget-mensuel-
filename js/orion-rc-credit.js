(function (root) {
'use strict';
// Laboratoire : aucune E/S, aucun connecteur, aucune mutation des arguments.
const requireThat=(ok,message)=>{if(!ok) throw new Error(message);};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(x);
const money=x=>Number.isSafeInteger(x)&&x>=0;
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
function sum(xs){return xs.reduce((a,b)=>{requireThat(Number.isSafeInteger(a+b),'Total hors limites');return a+b;},0);}
const fields=(obj,allowed)=>requireThat(obj&&Object.keys(obj).sort().join()===allowed.slice().sort().join(),'Champs ambigus');
function verify(s){
 fields(s,['version','contractId','currency','dues','journal']);
 requireThat(s.version===1&&id(s.contractId)&&s.currency==='EUR'&&Array.isArray(s.dues)&&s.dues.length>0&&Array.isArray(s.journal),'Contrat non pris en charge');
 const outstanding=new Map(), seen=new Map(), refs=new Set(), reversed=new Set();
 let lastDate='';
 for(const d of s.dues){
  fields(d,['id','date','cents']);
  requireThat(id(d.id)&&!outstanding.has(d.id)&&date(d.date)&&money(d.cents)&&d.cents>0,'Échéance invalide ou dupliquée');
  outstanding.set(d.id,d.cents);
 }
 const movements=[];
 for(const a of s.journal){
  requireThat(a&&id(a.id)&&!seen.has(a.id)&&date(a.date)&&a.date>=lastDate,'Identité ou chronologie non établie');
  lastDate=a.date;
  if(a.kind==='payment'){
   fields(a,['kind','id','date','cashCents','feeCents','allocations','bankRef','lenderRef']);
   requireThat(id(a.lenderRef)&&id(a.bankRef)&&!refs.has(a.bankRef)&&money(a.cashCents)&&money(a.feeCents)&&Array.isArray(a.allocations)&&a.allocations.length,'Montant ou preuve non établie / doublon bancaire');
   const used=new Set();
   for(const p of a.allocations){
    fields(p,['dueId','cents']);
    requireThat(outstanding.has(p.dueId)&&!used.has(p.dueId)&&money(p.cents)&&p.cents>0&&p.cents<=outstanding.get(p.dueId),'Ventilation incohérente');
    used.add(p.dueId);
    outstanding.set(p.dueId,outstanding.get(p.dueId)-p.cents);
   }
   requireThat(sum([a.feeCents,...a.allocations.map(p=>p.cents)])===a.cashCents,'La ventilation ne correspond pas au mouvement');
   refs.add(a.bankRef); movements.push(a.cashCents);
  }else if(a.kind==='reversal'){
   fields(a,['kind','id','date','of','bankRef','lenderRef']);
   const prev=seen.get(a.of);
   requireThat(prev?.kind==='payment'&&!reversed.has(a.of)&&id(a.bankRef)&&id(a.lenderRef)&&!refs.has(a.bankRef),'Contrepassation sans preuve ou déjà effectuée');
   reversed.add(a.of); refs.add(a.bankRef); movements.push(-prev.cashCents);
   for(const p of prev.allocations) outstanding.set(p.dueId,sum([outstanding.get(p.dueId),p.cents]));
  }else throw new Error('Type de mouvement inconnu');
  seen.set(a.id,a);
 }
 return {outstanding:[...outstanding].map(([dueId,cents])=>({dueId,cents})),totalCents:sum([...outstanding.values()]),netMovementCents:sum(movements)};
}
function append(s,a){
 verify(s);
 const prev=s.journal.find(x=>x.id===a?.id);
 if(prev){
  requireThat(equal(a,prev),'Même identifiant, contenu différent');
  return structuredClone(s);
 }
 const next=structuredClone(s);
 next.journal.push(structuredClone(a));verify(next);return next;
}
function released(s,today){
 requireThat(date(today),'Date de revue inconnue');
 const r=verify(s), end=s.dues.map(d=>d.date.slice(0,7)).sort().at(-1);
 return r.totalCents===0&&today.slice(0,7)>end
  ? {state:'charge-terminee-selon-les-preuves',spendableCents:null}
  : {state:'a-verifier',spendableCents:null};
}
function equal(a,b){
 if(Object.is(a,b))return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
 const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();
 return ak.length===bk.length&&ak.every((k,i)=>k===bk[i]&&equal(a[k],b[k]));
}
function project(s,asOf){
 requireThat(date(asOf),'Date de revue inconnue');
 verify(s);
 const active={...s,journal:s.journal.filter(x=>x.date<=asOf)}, v=verify(active);
 const posts=new Map();
 const cash=active.journal.map(a=>{
   const cashCents=a.kind==='payment'?a.cashCents:-posts.get(a.of).cashCents;
   posts.set(a.id,a);
   return {id:a.id,date:a.date,cashCents,currency:s.currency};
 });
 return {commitments:s.dues.map((d,i)=>({dueId:d.id,date:d.date,remainingCents:v.outstanding[i].cents,currency:s.currency})),cash,totalCents:v.totalCents,netMovementCents:v.netMovementCents};
}
function earmark(s,asOf,request){
 fields(request,['id','targetId','period','cents']);
 requireThat(id(request.id)&&id(request.targetId)&&/^\d{4}-(0[1-9]|1[0-2])$/.test(request.period)&&money(request.cents)&&request.cents>0,'Affectation invalide');
 const p=project(s,asOf);
 // Aucun plafond mensuel déduit d'un total, d'un contrat irrégulier ou d'une durée.
 const due=s.dues.slice().sort((a,b)=>a.date.localeCompare(b.date));
 const monthIndex=x=>Number(x.slice(0,4))*12+Number(x.slice(5,7));
 requireThat(asOf.slice(0,7)===request.period&&monthIndex(asOf)===1+monthIndex(due.at(-1).date)&&p.totalCents===0&&
  due.length>=2&&due.every((d,i)=>d.cents===due[0].cents&&(!i||monthIndex(d.date)===1+monthIndex(due[i-1].date)))&&
  request.cents<=due[0].cents,'Mensualité réellement libérée non établie');
 return {id:request.id,targetId:request.targetId,contractId:s.contractId,period:request.period,cents:request.cents,currency:s.currency,bankMovement:false,spendableCents:null,state:'proposition-seulement'};
}
const api=Object.freeze({verify,append,released,project,earmark});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.ORION_RC_CREDIT=api;
})(typeof globalThis==='object'?globalThis:this);
