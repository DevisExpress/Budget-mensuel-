/* HYBRID 4 : rapprochement trois voies, sans écritures ni identification par montant. */
((root)=>{
'use strict';
const fields=['income','expenses'];
const own=(o,k)=>Object.hasOwn(o,k);
const clone=o=>JSON.parse(JSON.stringify(o));
const record=o=>o&&typeof o==='object'&&!Array.isArray(o);
const tree=o=>Array.isArray(o)?o.map(tree):record(o)?Object.fromEntries(Object.keys(o).sort().map(k=>[k,tree(o[k])])):o;
const eq=(a,b)=>JSON.stringify(tree(a))===JSON.stringify(tree(b));
const omit=(o,keys)=>Object.fromEntries(Object.entries(o||{}).filter(([k])=>!keys.includes(k)));
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/.test(x);
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
function cents(x){
 if(typeof x!=='number'|| !/^\d+(?:\.\d{1,2})?$/.test(String(x)))return null;
 const n=Math.round(x*100);return Number.isSafeInteger(n)&&n<=100000000000000?n:null;
}
const financialKeys=['id','name','cat','amount','paid','paidDate','dueDate','customEmoji'];
const manual=x=>x&&id(x.id)&&typeof x.name==='string'&&x.name.trim().length>0&&cents(x.amount)!==null&&
  Object.keys(x).every(k=>financialKeys.includes(k))&&typeof x.paid==='boolean'&&
  (!x.cat||typeof x.cat==='string')&&(!x.dueDate||date(x.dueDate))&&(!x.paidDate||date(x.paidDate));
function scan(b,tag,unsupported) {
 const map=new Map(), unsafe=new Map();
 for(const [month,m] of Object.entries(b.monthlyData)){
  for(const field of fields){
   if(!Array.isArray(m?.[field])){unsupported.push(tag+' : liste absente '+month+' / '+field);continue;}
   const bad=[];
   for(const row of m[field]){
    if(id(row?.id)){
     if(map.has(row.id))unsupported.push(tag+' : identifiant ambigu '+row.id);
     else map.set(row.id,{month,field,row,manual:manual(row)});
    }else bad.push(row);
   }
   unsafe.set(month+'|'+field,bad);
  }
 }
 return {map,unsafe};
}
function compare(base,left,right){
 const rows=[],unsupported=[];
 const result={rows,unsupported};
 if(![base,left,right].every(x=>record(x)&&record(x.monthlyData))){unsupported.push('Budget incomplet.');return result;}
 // La navigation R3 n’est pas un fait financier à importer.
 if(!eq(omit(base,['monthlyData','currentMonth','currentYear']),omit(left,['monthlyData','currentMonth','currentYear'])))unsupported.push('Réglages ou règles globales R3 modifiés.');
 for(const m of new Set([...Object.keys(base.monthlyData),...Object.keys(left.monthlyData)])){
  if(!own(base.monthlyData,m)||!own(left.monthlyData,m)||!own(right.monthlyData,m)){unsupported.push('Mois ajouté, supprimé ou absent : '+m);continue;}
  if(!eq(omit(base.monthlyData[m],fields),omit(left.monthlyData[m],fields)))unsupported.push('Réglage, épargne ou limite R3 modifié : '+m);
 }
 const bs=scan(base,'Base',unsupported),ls=scan(left,'R3',unsupported),rs=scan(right,'HYBRID',unsupported);
 for(const k of new Set([...bs.unsafe.keys(),...ls.unsafe.keys()])){
  if(!eq(bs.unsafe.get(k),ls.unsafe.get(k)))unsupported.push('Lignes sans identité stable modifiées : '+k);
 }
 for(const key of new Set([...bs.map.keys(),...ls.map.keys()])){
  const before=bs.map.get(key)||null,l=ls.map.get(key)||null,r=rs.map.get(key)||null;
  if(eq(before,l))continue;
  if([before,l,r].some(x=>x&&!x.manual)){unsupported.push('Ligne liée ou format non pris en charge : '+key);continue;}
  if(l&&(!own(right.monthlyData,l.month)||!Array.isArray(right.monthlyData[l.month][l.field]))){unsupported.push('Mois de destination inconnu : '+key);continue;}
  const name=x=>x.name.trim().toLocaleLowerCase('fr');
  const possibleDuplicate=!!l&&!before&&(right.monthlyData[l.month][l.field]||[]).some(z=>{
   if(z?.id===key||typeof z?.name!=='string')return false;
   // Même période et signal concordant : une alerte, jamais une identité.
   return (z.dueDate||null)===(l.row.dueDate||null)&&(name(z)===name(l.row)||cents(z.amount)===cents(l.row.amount));
  });
  const status=!eq(before,r)&&!eq(l,r)?'conflict':!before?'new':!l?'deleted':'modified';
  rows.push({key,status,before,left:l,right:r,choices:possibleDuplicate?['keep']:['keep','adopt'],possibleDuplicate});
 }
 return clone(result);
}
function totals(m){
 const out={income:0,expenses:0,paidIncome:0,paidExpenses:0,netPaid:0};
 for(const f of fields)for(const r of m[f]){
  const n=cents(r?.amount);if(n===null)throw Error('Montant non vérifiable pour la prévisualisation.');
  const paid=f==='income'?'paidIncome':'paidExpenses';
  out[f]+=n;if(r.paid===true)out[paid]+=n;
  if(!Number.isSafeInteger(out[f])||!Number.isSafeInteger(out[paid]))throw Error('Total hors limites.');
 }
 out.netPaid=out.paidIncome-out.paidExpenses;return out;
}
function apply(base,left,right,choices){
 const diff=compare(base,left,right);
 if(diff.unsupported.length)throw Error('Rapprochement impossible : '+diff.unsupported.join(' ; '));
 if(!record(choices)||Object.keys(choices).length!==diff.rows.length||diff.rows.some(r=>!own(choices,r.key)||!r.choices.includes(choices[r.key])))throw Error('Une décision explicite et recevable est nécessaire par ligne.');
 const budget=clone(right), results=[],months=new Set();
 for(const x of diff.rows){
  const choice=choices[x.key];
  results.push({key:x.key,status:x.status,choice});
  if(choice!=='adopt'||eq(x.left,x.right))continue;
  if(x.right){
   const {month,field}=x.right;
   const dest=budget.monthlyData[month][field];
   const i=dest.findIndex(r=>r.id===x.key);
   if(x.left&&x.left.month===month&&x.left.field===field){
    dest[i]=clone(x.left.row);
   }else dest.splice(i,1);
   months.add(month);
  }
  if(x.left&&(!x.right||x.left.month!==x.right.month||x.left.field!==x.right.field)){
   budget.monthlyData[x.left.month][x.left.field].push(clone(x.left.row));months.add(x.left.month);
  }
 }
 const impacts=[...months].sort().map(month=>{
  const before=totals(right.monthlyData[month]),after=totals(budget.monthlyData[month]);
  return {month,before,after,delta:Object.fromEntries(Object.keys(before).map(k=>[k,after[k]-before[k]]))};
 });
 return {budget,results,impacts};
}
root.ORION_H4_DIFF=Object.freeze({compare,apply});
})(typeof window==='undefined'?globalThis:window);
