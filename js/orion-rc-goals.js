((root)=>{
'use strict';
const id=s=>typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/.test(s);
const month=s=>typeof s==='string'&&/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(s);
const serial=s=>+s.slice(0,4)*12+(+s.slice(5)-1);
function addMonth(s,i){const n=serial(s)+i;return Math.floor(n/12)+'-'+String(n%12+1).padStart(2,'0');}
const fail=m=>{throw Error(m)};
const copy=x=>JSON.parse(JSON.stringify(x));
function rate(legacy,k){
 const p=legacy.extra.pockets.filter(p=>p.id===k), v=p[0]?.monthlyTarget??0;
 if(p.length!==1||typeof v!=='number'||!/^\d+(?:\.\d{1,2})?$/.test(String(v))||!Number.isSafeInteger(Math.round(v*100)))fail('Cible de poche introuvable ou ambiguë.');
 return Math.round(v*100);
}
function validate(legacy){
 const plans=legacy.extra.rcGoalPlans??[], ids=new Set();
 if(!Array.isArray(plans)||plans.length>200)fail('Historique des réglages temporaires invalide.');
 for(const [i,p] of plans.entries()){
  if(!p||Object.keys(p).sort().join(',')!=='amountCents,end,from,fromCents,id,start,to,toCents'||!id(p.id)||ids.has(p.id)||!id(p.from)||!id(p.to)||p.from===p.to||
    !month(p.start)||!month(p.end)||serial(p.end)<serial(p.start)||serial(p.end)-serial(p.start)>=60||
    !Number.isSafeInteger(p.amountCents)||p.amountCents<=0||!Number.isSafeInteger(p.fromCents)||!Number.isSafeInteger(p.toCents)||p.fromCents<0||p.toCents<0)fail('Réglage temporaire invalide.');
  ids.add(p.id);
  rate(legacy,p.from);rate(legacy,p.to);
  if(p.amountCents>p.fromCents||!Number.isSafeInteger(p.toCents+p.amountCents))fail('Montants du réglage temporaire invalides.');
  for(const a of plans.slice(0,i))if(p.start<=a.end&&a.start<=p.end&&[p.from,p.to].some(k=>k===a.from||k===a.to))fail('Deux réglages temporaires se chevauchent sur la même poche.');
 }
 return plans;
}
function apply(legacy,a,current,opId){
 if(!a||Object.keys(a).sort().join(',')!=='amountCents,from,kind,months,to'||a.kind!=='temporary'||!month(current)||!Number.isInteger(a.months)||a.months<1||a.months>60)fail('Durée ou réglage temporaire invalide.');
 const after={id:opId,from:a.from,to:a.to,amountCents:a.amountCents,fromCents:rate(legacy,a.from),toCents:rate(legacy,a.to),start:addMonth(current,1),end:addMonth(current,a.months)};
 legacy.extra.rcGoalPlans=[...validate(legacy),after];validate(legacy);
 return [{before:null,after:copy(after)}];
}
function effective(legacy,k,m){
 const base=rate(legacy,k), p=(legacy.extra.rcGoalPlans||[]).find(p=>m>=p.start&&m<=p.end&&(p.from===k||p.to===k));
 return p?(p.to===k?p.toCents+p.amountCents:p.fromCents-p.amountCents):base;
}
function estimate(legacy,k,current,remaining){
 if(!Number.isSafeInteger(remaining)||remaining<0||!month(current))return null;
 if(remaining===0)return 0;
 let n=0, m=current;
 const future=(legacy.extra.rcGoalPlans||[]).filter(p=>(p.from===k||p.to===k)&&p.end>current).map(p=>p.end).sort();
 const last=future[future.length-1]||current;
 while(m<last&&n<60){m=addMonth(m,1);n++;remaining-=effective(legacy,k,m);if(remaining<=0)return n;}
 if(m<last)return null;
 const steady=rate(legacy,k);return steady>0?n+Math.ceil(remaining/steady):null;
}
root.ORION_RC_GOALS=Object.freeze({addMonth,apply,validate,effective,estimate});
})(typeof window==='undefined'?globalThis:window);
