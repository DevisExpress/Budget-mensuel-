(function(root){
'use strict';
const fail=m=>{throw Error(m)};
const iso=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/.test(x);
const key=x=>JSON.stringify([x.kind,x.targetId,x.date]);
function cents(v){
 if(typeof v!=='number'||!/^\d+(?:\.\d{1,2})?$/.test(String(v)))fail('Cible historique ambiguë.');
 const n=root.ORION_CORE.cents(v);if(!Number.isSafeInteger(n))fail('Montant hors limites.');return n;
}
function occurrence(b,y){
 if(!iso(b?.birthDate)||y<+b.birthDate.slice(0,4))return '';
 let v=y+b.birthDate.slice(4);
 if(!iso(v)&&v.endsWith('-02-29'))v=y+'-02-28';
 return v;
}
function next(b,now){
 const y=+now.slice(0,4);let d=occurrence(b,y);
 return d&&d<now ? occurrence(b,y+1):d;
}
const unique=(xs,i)=>{const a=(xs||[]).filter(x=>x.id===i);return a.length===1?a[0]:null};
function target(a,l){
 if(a.kind==='goal'){
  const g=unique(l.goals,a.targetId);
  if(!g||g.archived||g.linkedPocketId!==a.pocketId||a.date!=='')fail('Objectif actif lié à cette poche requis.');
  return cents(g.target);
 }
 const b=unique(l.extra.birthdays,a.targetId);
 if(!b||!iso(a.date)||occurrence(b,+a.date.slice(0,4))!==a.date)fail('Occurrence anniversaire non identifiée.');
 const cap=cents(b.budget);
 const found=Object.values(l.budget.monthlyData).flatMap(m=>m.expenses||[]).filter(r=>r.sourceType==='birthday'&&r.sourceEventId===a.targetId&&r.sourceOccurrenceDate===a.date);
 if(found.length>1||found.some(r=>r.paid||!r.autoEventExpense||r.dueDate!==a.date||cents(r.amount)!==cap))
   fail('Anniversaire réglé ou règlement ambigu.');
 return cap;
}
function validate(rows,l,v){
 if(!Array.isArray(rows))fail('Affectations invalides.');
 const used=new Map(), seen=new Set();
 for(const a of rows){
  if(!a||Object.keys(a).sort().join(',')!=='cents,date,kind,pocketId,targetId'||!['goal','birthday'].includes(a.kind)||
     !id(a.targetId)||!id(a.pocketId)||!Number.isSafeInteger(a.cents)||a.cents<=0)fail('Affectation invalide.');
  if(!Object.hasOwn(v.balances,a.pocketId)||seen.has(key(a)))fail('Poche inconnue ou affectation répétée.');
  seen.add(key(a));
  if(a.cents>target(a,l))fail('Affectation supérieure à la cible.');
  const total=(used.get(a.pocketId)||0)+a.cents;
  if(!Number.isSafeInteger(total)||total>v.balances[a.pocketId])fail('Fonds libres insuffisants : somme déjà affectée.');
  used.set(a.pocketId,total);
 }
 return Object.fromEntries([...Object.entries(v.balances)].map(([k,b])=>[k,{balance:b,reserved:used.get(k)||0,free:b-(used.get(k)||0)}]));
}
function apply(previous,a,l,v,now){
 if(!iso(now))fail('Date de référence invalide.');
 if(!a||Object.keys(a).sort().join(',')!=='cents,date,kind,pocketId,targetId'||!id(a.targetId)||!id(a.pocketId)||
    !['goal','birthday'].includes(a.kind)||!Number.isSafeInteger(a.cents)||a.cents<0)fail('Demande invalide.');
 const prev=previous.find(x=>key(x)===key(a));
 if(a.cents===0&&!prev)fail('Aucune affectation à libérer.');
 if(a.cents>0&&a.kind==='birthday'&&next(unique(l.extra.birthdays,a.targetId),now)!==a.date)fail('Choisis la prochaine occurrence.');
 const rows=previous.filter(x=>key(x)!==key(a));if(a.cents>0)rows.push({...a});
 validate(rows,l,v);return rows;
}
root.ORION_H4_RESERVE=Object.freeze({validate,apply,next});
})(typeof window==='undefined'?globalThis:window);
