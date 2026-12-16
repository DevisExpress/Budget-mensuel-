((root)=>{
'use strict';
const fail=s=>{throw Error(s)};
const own=(o,k)=>Object.hasOwn(o,k);
const copy=o=>JSON.parse(JSON.stringify(o));
const shape=(o,...keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>own(o,k));
const month=s=>typeof s==='string'&&/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(s);
const iso=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const pos=k=>12*Number(k.slice(0,4))+Number(k.slice(5,7))-1;
const norm=s=>typeof s==='string'?s.normalize('NFKC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('fr'):'';
function title(s,max){
 if(typeof s!=='string'||/[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s))fail('Libellé invalide.');
 const clean=s.normalize('NFKC').trim().replace(/\s+/gu,' ');
 if(!clean||clean.length>max||/[<>]/u.test(clean))fail('Libellé invalide.');
 return clean;
}
function apply(l,a,current,newId,base){
 const b=l.budget,e=l.extra,cats=e.categories??[],ts=b.recurringTemplates??[];
 const ids=Object.keys(base),labels=Object.values(base);
 const unused=id=>typeof id==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(id)&&!ids.includes(id)&&![...cats,...ts].some(x=>x.id===id);
 if(shape(a,'kind','name')&&a.kind==='rc-category-add'||shape(a,'kind','id','name')&&a.kind==='rc-category-rename'){
  const adding=a.kind==='rc-category-add',name=title(a.name,60),hit=cats.filter(c=>c.id===a.id);
  if(!adding&&(hit.length!==1||ids.includes(a.id)||hit[0].archived===true))fail('Catégorie personnelle active non identifiée.');
  if(labels.some(n=>norm(n)===norm(name))||cats.some(c=>c!==hit[0]&&norm(c.name)===norm(name)))fail('Ce nom est déjà utilisé, même parmi les catégories archivées.');
  if(adding){if(!unused(newId))fail('Identifiant de catégorie indisponible.');const after={id:newId,name};e.categories=[...cats,after];return [{id:newId,before:null,after:copy(after)}];}
  const before=copy(hit[0]);if(before.name===name)fail('Aucun changement.');hit[0].name=name;return [{id:a.id,before,after:copy(hit[0])}];
 }
 const editing=a?.kind==='rc-series-edit';
 if(!(editing&&shape(a,'kind','id','from','name','amountCents','cat','dueDay')||a?.kind==='rc-series-end'&&shape(a,'kind','id','from')))fail('Action historique non prise en charge.');
 const hit=ts.filter(t=>t.id===a.id),t=hit[0];
 if(hit.length!==1||!['income','expense'].includes(t.kind)||t.cat==='credits'||!['monthly','everyN'].includes(t.freq)||Number(t.installments||0)!==0||!iso(t.startDate)||t.endDate&&!iso(t.endDate))fail('Seules les récurrences ordinaires identifiées sont modifiables.');
 if(!month(current)||!month(a.from)||a.from<=current||a.from<=t.startDate.slice(0,7)||t.endDate&&a.from>t.endDate.slice(0,7))fail('Choisis un mois futur de la série.');
 if(Object.entries(b.monthlyData).some(([k,m])=>k>=a.from&&[...(m.income??[]),...(m.expenses??[])].some(r=>r.templateId===t.id)))fail('Une opération future existe déjà : aucun historique ne sera réécrit.');
 const cutoff=new Date(a.from+'-01T00:00:00Z');cutoff.setUTCDate(0);const endDate=cutoff.toISOString().slice(0,10);
 const before=copy(t);
 if(!editing){t.endDate=endDate;return [{id:t.id,before,after:copy(t)}];}
 if((t.rcPauses??[]).some(p=>!p.until||p.until>a.from)||(t.skipMonths??[]).some(k=>k>=a.from)||Object.keys(t.overrides??{}).some(k=>k>=a.from))fail('Pause ou exception future : clarifie-la avant de modifier la série.');
 const interval=t.freq==='monthly'?1:Number(t.interval);
 if(!Number.isInteger(interval)||interval<1||(pos(a.from)-pos(t.startDate.slice(0,7)))%interval!==0)fail('Choisis un mois d’échéance prévu par la cadence existante.');
 const name=title(a.name,120),categoryOK=ids.includes(a.cat)||cats.filter(c=>c.id===a.cat&&c.archived!==true).length===1;
 if(!unused(newId)||!categoryOK||a.cat==='credits'||!Number.isSafeInteger(a.amountCents)||a.amountCents<=0||a.amountCents>1e14||!Number.isInteger(a.dueDay)||a.dueDay<1||a.dueDay>31)fail('Montant, jour ou catégorie invalide.');
 const next={...copy(t),id:newId,name,amount:a.amountCents/100,cat:a.cat,dueDay:a.dueDay,startDate:a.from+'-01',endDate:t.endDate??null,overrides:{},skipMonths:[]};delete next.rcPauses;
 t.endDate=endDate;ts.push(next);
 return [{id:t.id,before,after:copy(t)},{id:next.id,before:null,after:copy(next),continues:t.id}];
}
root.ORION_RC2_HISTORY=Object.freeze({apply});
})(typeof window==='undefined'?globalThis:window);
