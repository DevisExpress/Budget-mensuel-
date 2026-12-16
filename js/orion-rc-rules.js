(function(root,factory){const r=factory();if(typeof module!=='undefined')module.exports=r;else root.ORION_RC_RULES=r;})(globalThis,()=>{
'use strict';
const month=s=>typeof s==='string' && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(s);
const own=(o,k)=>Object.hasOwn(o,k);
const safe=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(s)&&!['__proto__','constructor','prototype'].includes(s);
const record=o=>o&&typeof o==='object'&&!Array.isArray(o);
const shape=(o,...keys)=>record(o)&&Object.keys(o).length===keys.length&&keys.every(k=>own(o,k));
const copy=o=>JSON.parse(JSON.stringify(o));
const fail=s=>{throw Error(s);};
const cents=n=>typeof n==='number'&&/^\d+(?:\.\d{1,2})?$/.test(String(n))&&Number.isSafeInteger(Math.round(n*100))?Math.round(n*100):null;
function nextMonth(k){const [y,m]=k.split('-').map(Number);return m===12?(y+1)+'-01':y+'-'+String(m+1).padStart(2,'0');}
function validatePauses(p){
 if(!Array.isArray(p)) fail('Historique des suspensions invalide.');
 for(let i=0;i<p.length;i++){
  const item=p[i], prev=p[i-1];
  if(!shape(item,'from','until')||!month(item.from)||item.until!==null&&(!month(item.until)||item.until<=item.from)||prev&&(prev.until===null||prev.until>item.from))fail('Périodes de suspension incompatibles.');
 }
 return p;
}
function paused(t,k){
 return month(k)&&validatePauses(t.rcPauses??[]).some(p=>k>=p.from&&(p.until===null||k<p.until));
}
function validate(legacy){
 const b=legacy.budget,e=legacy.extra;
 for(const t of b.recurringTemplates??[])if(own(t,'rcPauses'))validatePauses(t.rcPauses);
 const cat=e.categories??[];
 for(const c of cat)if(own(c,'archived')&&typeof c.archived!=='boolean')fail('Archive catégorie invalide.');
 const policies=e.rcCarry??[];
 if(!Array.isArray(policies))fail('Reconduction invalide.');
 const seen=new Map();
 for(const p of policies){
  if(!(shape(p,'id','from','source','cents')||shape(p,'id','from','source','cents','until')&&month(p.until)&&p.until>=p.from)||!safe(p.id)||!month(p.from)||!month(p.source)||p.source>=p.from||!Number.isSafeInteger(p.cents)||p.cents<0||seen.has(p.id)&&(!seen.get(p.id).until||seen.get(p.id).until>p.from))fail('Politique de reconduction invalide.');
  seen.set(p.id,p);
 }
 return true;
}
function selectable(id,extra){return !(extra.categories??[]).some(c=>c.id===id&&c.archived===true);}
function limits(legacy,k){
 if(!month(k))fail('Mois invalide.');
 const direct=legacy.budget.monthlyData[k]?.meta?.categoryBudgets??{};
 // Ne jamais réécrire les limites existantes ; zéro explicite est une limite, pas une absence.
 const result={...direct};
 for(const p of legacy.extra.rcCarry??[])if(k>=p.from&&(!p.until||k<p.until)&&!own(direct,p.id))result[p.id]=p.cents/100;
 return result;
}
function knownCategory(id,e,base){return safe(id)&&(base.includes(id)||(e.categories??[]).filter(c=>c.id===id).length===1);}
function apply(legacy,a,current,base){
 validate(legacy);
 if(!month(current)||!Array.isArray(base))fail('Contexte actuel manquant.');
 const b=legacy.budget,e=legacy.extra;
 const future=k=>month(k)&&k>current;
 if((shape(a,'kind','id','from')&&['rc-pause','rc-resume'].includes(a.kind)||shape(a,'kind','id','from','until')&&a.kind==='rc-pause'||shape(a,'kind','id','from','pauseFrom')&&a.kind==='rc-resume')&&safe(a.id)&&future(a.from)){
  const matches=(b.recurringTemplates??[]).filter(t=>t.id===a.id);
  if(matches.length!==1)fail('Récurrence non identifiée de manière unique.');
  const t=matches[0], before=copy(t.rcPauses??[]), after=copy(before), tail=after.at(-1);
  if(!['monthly','everyN'].includes(t.freq)||Number(t.installments||0)!==0||!month(t.startDate?.slice(0,7))||a.from<t.startDate.slice(0,7)||t.endDate&&a.from>t.endDate.slice(0,7))fail('Seules les récurrences ordinaires actives sont prises en charge.');
  if(a.kind==='rc-pause'){
   const until=a.until??null;
   if(until!==null&&(!month(until)||until<=a.from||t.endDate&&until>nextMonth(t.endDate.slice(0,7))))fail('Mois de reprise incohérent.');
   if(tail&&(tail.until===null||tail.until>a.from))fail('Suspension déjà active ou contradictoire.');
   if(Object.entries(b.monthlyData).some(([k,m])=>k>=a.from&&(until===null||k<until)&&[...(m.income??[]),...(m.expenses??[])].some(r=>r.templateId===t.id)))fail('Échéance déjà enregistrée : aucun historique ne sera réécrit.');
   after.push({from:a.from,until});
  }else{
   const target=own(a,'pauseFrom')?after.find(p=>p.from===a.pauseFrom):tail;
   if(!target||a.from<target.from||target.until!==null&&a.from>=target.until)fail('Aucune suspension à modifier à cette date.');
   if(a.from===target.from)after.splice(after.indexOf(target),1);
   else target.until=a.from;
  }
  validatePauses(after);t.rcPauses=after;
  return [{id:a.id,before,after:copy(after)}];
 }
 if(shape(a,'kind','id','source','from')&&a.kind==='rc-carry'&&knownCategory(a.id,e,base)&&selectable(a.id,e)&&future(a.from)&&month(a.source)&&a.source<=current){
  const source=b.monthlyData[a.source]?.meta?.categoryBudgets??{};
  if(!own(source,a.id)||cents(source[a.id])===null)fail('Limite d’origine non établie.');
  const items=e.rcCarry??[];
  if(items.some(p=>p.id===a.id&&(!p.until||p.until>a.from)))fail('Reconduction déjà définie : aucune règle remplacée.');
  const policy={id:a.id,from:a.from,source:a.source,cents:cents(source[a.id])};
  e.rcCarry=[...items,policy];
  return [{id:a.id,before:null,after:copy(policy)}];
 }
 if(shape(a,'kind','id','from')&&a.kind==='rc-carry-stop'&&knownCategory(a.id,e,base)&&future(a.from)){
  const policy=(e.rcCarry??[]).find(p=>p.id===a.id&&!p.until);
  if(!policy)fail('Aucune reconduction active.');
  const before=copy(policy);
  policy.until=a.from<policy.from?policy.from:a.from;
  return [{id:a.id,before,after:copy(policy)}];
 }
 if(shape(a,'kind','month','items')&&a.kind==='rc-limits'&&month(a.month)&&a.month>=current&&Array.isArray(a.items)&&a.items.length){
  const m=b.monthlyData[a.month], seen=new Set(), before={...(m?.meta?.categoryBudgets??{})}, after={...before};
  for(const x of a.items){
   if(!shape(x,'id','cents')||!knownCategory(x.id,e,base)||!selectable(x.id,e)||seen.has(x.id)||x.cents!==null&&(!Number.isSafeInteger(x.cents)||x.cents<0||cents(x.cents/100)!==x.cents))fail('Limite invalide ou catégorie archivée.');
   seen.add(x.id);
   if(x.cents===null)delete after[x.id];else after[x.id]=x.cents/100;
  }
  if(JSON.stringify(before)===JSON.stringify(after))fail('Aucune limite modifiée.');
  if(m)m.meta={...m.meta,categoryBudgets:after};
  else b.monthlyData[a.month]={income:[],expenses:[],savings:{paid:false,amount:0,date:''},meta:{generated:true,categoryBudgets:after}};
  return [{month:a.month,before,after:copy(after)}];
 }
 if(shape(a,'kind','id')&&a.kind==='rc-unarchive'&&safe(a.id)&&!base.includes(a.id)){
  const hit=(e.categories??[]).filter(c=>c.id===a.id);
  if(hit.length!==1||hit[0].archived!==true)fail('Catégorie personnelle archivée non identifiée.');
  hit[0].archived=false;
  return [{id:a.id,before:true,after:false}];
 }
 if(shape(a,'kind','id')&&a.kind==='rc-archive'&&safe(a.id)&&!base.includes(a.id)){
  const hit=(e.categories??[]).filter(c=>c.id===a.id);
  if(hit.length!==1||hit[0].archived===true)fail('Catégorie personnelle active non identifiée.');
  if((e.rcCarry??[]).some(p=>p.id===a.id&&(!p.until||(p.until>current&&p.until>p.from)))||(b.recurringTemplates??[]).some(t=>(!t.endDate||t.endDate.slice(0,7)>=current)&&(t.cat===a.id||Object.entries(t.overrides??{}).some(([k,v])=>k>=current&&v?.cat===a.id))))fail('Catégorie utilisée par une règle active.');
  hit[0].archived=true;
  return [{id:a.id,before:false,after:true}];
 }
 fail('Règle ou date non prise en charge : aucun changement.');
}
return {apply,validate,paused,limits,selectable};
});
