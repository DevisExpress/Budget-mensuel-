/* Release candidate: ordinary expense mutation planner. No state or UI writes. */
((root)=>{
'use strict';
const fields=new Set(['id','name','cat','amount','paid','paidDate','dueDate','customEmoji']);
const builtin=['logement','alimentation','transport','loisirs','sante','abonnements','assurances','enfants','autres'];
const isId=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/.test(x);
const iso=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const copy=x=>JSON.parse(JSON.stringify(x));
const shape=(x,fields)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===fields.split(',').sort().join(',');
const fail=x=>{throw Error(x);};
const value=x=>typeof x==='number'&&/^\d+(?:\.\d{1,2})?$/.test(String(x))&&x<=1e12;
function locate(legacy,month,index,id,today) {
 if(typeof month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!Number.isSafeInteger(index)||index<0||!isId(id)||!iso(today))fail('Identité de la dépense non vérifiable.');
 const rows=legacy?.budget?.monthlyData?.[month]?.expenses;
 const row=rows?.[index];
 let matches=0;
 for(const m of Object.values(legacy?.budget?.monthlyData||{})){
  for(const field of ['income','expenses']){
   if(!Array.isArray(m?.[field]))fail('Liste historique non vérifiable.');
   for(const r of m[field]) if(r?.id===id) matches++;
  }
 }
 if(!row||row.id!==id||matches!==1||!Object.keys(row).every(k=>fields.has(k))||row.cat==='credits'||!value(row.amount)||
    typeof row.name!=='string'||!row.name.trim()||typeof row.paid!=='boolean'||
    (row.paid?(!iso(row.paidDate)||row.paidDate>today):!!row.paidDate)||
    (row.dueDate&&(!iso(row.dueDate)||row.dueDate.slice(0,7)!==month)))
  fail('Dépense liée ou historique ambigu : aucun changement effectué.');
 return {rows,row};
}
function plan(legacy,a,today){
 const edit=a?.kind==='expenseEdit', del=a?.kind==='expenseDelete';
 if(!edit&&!del||!shape(a,edit?'kind,month,index,id,name,cat,amountCents,date,paid':'kind,month,index,id'))fail('Demande de modification non vérifiable.');
 const {row}=locate(legacy,a.month,a.index,a.id,today);
 const before=copy(row);
 if(del) return {month:a.month,id:a.id,before,after:null};
 if(typeof a.name!=='string'||a.name.trim()!==a.name||!a.name||a.name.length>120||/[<>]/.test(a.name)||
    !Number.isSafeInteger(a.amountCents)||a.amountCents<=0||a.amountCents>1e14||!iso(a.date)||a.date.slice(0,7)!==a.month||
    typeof a.paid!=='boolean'||(a.paid&&!row.paid&&a.date>today)||
    typeof a.cat!=='string'||a.cat==='credits'||(!builtin.includes(a.cat)&&!(legacy.extra?.categories||[]).some(c=>c.id===a.cat)))fail('Valeurs de dépense non vérifiables.');
 const after={...before,name:a.name,cat:a.cat,amount:a.amountCents/100,dueDate:a.date,paid:a.paid,paidDate:a.paid?(row.paid?row.paidDate:today):''};
 if(Object.keys(after).length===Object.keys(before).length&&Object.keys(after).every(k=>after[k]===before[k]))fail('Aucun changement à enregistrer.');
 return {month:a.month,id:a.id,before,after};
}
root.ORION_RC_EXPENSE=Object.freeze({plan});
})(typeof window==='undefined'?globalThis:window);
