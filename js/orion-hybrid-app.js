/* HYBRID 4.0 : compartiment V7 distinct, origine et chemin de production uniquement. */
(() => {
 'use strict';
 if ((location.origin !== 'https://devisexpress.github.io' || !['/Budget-mensuel-/','/Budget-mensuel-/index.html'].includes(location.pathname))) return;
 const Core=window.ORION_CORE, Hy=window.ORION_HYBRID_CORE, Diff=window.ORION_H4_DIFF, Reserve=window.ORION_H4_RESERVE, role=window.ORION_HYBRID_ROLE;
 const RC_GOALS=window.ORION_RC_GOALS, RC_RULES=window.ORION_RC_RULES, RC_EXPENSE=window.ORION_RC_EXPENSE, RC_FORMAT='orion-release-master-rc2', RC1_FORMAT='orion-release-master-rc1', Credits=window.ORION_RC2_CREDIT_MODEL, History=window.ORION_RC2_HISTORY;
 const ReleasePlan=window.ORION_RC4_RELEASE_PLAN, RC4_FORMAT='orion-release-master-rc4';
 const baseCats=['logement','alimentation','transport','loisirs','sante','abonnements','assurances','credits','enfants','autres'];
 const storage=localStorage, key='orion_hybrid_v7_main', alertKey='orion_hybrid_v7_conflict', wal='orion_transaction_v1';
 const known=['bgt4','budgetV3','budgetV2','orion_plus_v6','orion_plus_v4','orion_plus_v3','orion_v21_goals','orion_backups_v1','orion_migrations_log',wal];
 const fail=m=>{throw Error(m)};
 const parse=x=>x===null?null:JSON.parse(x);
 const copy=x=>JSON.parse(JSON.stringify(x));
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const fingerprint=()=>Object.fromEntries(known.map(k=>[k,storage.getItem(k)]));
 const sorted=v=>Array.isArray(v)?v.map(sorted):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sorted(v[k])])):v;
 const shape=(obj,keys)=>obj && !Array.isArray(obj) && Object.keys(obj).sort().join(',')===keys.split(',').sort().join(',');
 const safeId=x=>typeof x==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/.test(x);
 const iso=x=>typeof x==='string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10)===x;
 function validatePayload(p){
  if(!shape(p,'schema,format,state,nativeLog,reservations,reconciliations') || p.schema!==7 || !['orion-hybrid-4',RC1_FORMAT,RC_FORMAT,RC4_FORMAT].includes(p.format) || !Array.isArray(p.nativeLog) || !Array.isArray(p.reconciliations))fail('Sauvegarde incompatible : format HYBRID 4, RC1 ou RC2 requis.');
  const nativeIds=new Set(), allowed=['opening','paid','targets','expense','reserve'];
  if(p.format!== 'orion-hybrid-4')allowed.push('temporary','expenseEdit','expenseDelete','rc-pause','rc-resume','rc-carry','rc-carry-stop','rc-archive','rc-unarchive','rc-limits','rc-template');
  if([RC_FORMAT,RC4_FORMAT].includes(p.format))allowed.push('rc-category-add','rc-category-rename','rc-series-edit','rc-series-end','rc-credit-new','rc-credit-register','rc-credit-post');
  if(p.format===RC4_FORMAT)allowed.push('rc4-release-plan');
  for(const x of p.nativeLog){
   if(!shape(x,'id,kind,changes') || !safeId(x.id)||nativeIds.has(x.id)||!allowed.includes(x.kind)||!Array.isArray(x.changes)||x.changes.length===0)
    fail('Historique HYBRID incohérent.');
   nativeIds.add(x.id);
  }
  const v=Hy.view(p.state);
  if(!Array.isArray(p.state.legacy.backups)||!Array.isArray(p.state.legacy.extra.birthdays)||!Array.isArray(p.state.legacy.extra.events))fail('Instantané R3 incomplet : aucune interprétation par défaut.');
  const l=p.state.legacy;
  const hasRCTargets=Object.hasOwn(l.extra,'rcGoalPlans')||Object.hasOwn(l.extra,'rcCarry')||
    (l.budget.recurringTemplates||[]).some(t=>Object.hasOwn(t,'rcPauses'));
  if(p.format!=='orion-hybrid-4')RC_RULES.validate(l);
  if(Object.hasOwn(l.extra,'rc2Credits')&&![RC_FORMAT,RC4_FORMAT].includes(p.format))fail('Le journal de crédit nécessite RC2 ou RC4.');
  if([RC_FORMAT,RC4_FORMAT].includes(p.format)&&l.extra.rc2Credits!==undefined)Credits.validate(l,l.extra.rc2Credits);
  const hasPlan=Object.hasOwn(l.extra,'rc4ReleasePlans');
  if(hasPlan!==(p.format===RC4_FORMAT))fail('Format de plan de mensualités incompatible.');
  const plans=ReleasePlan.validate(l);
  if(hasPlan){
   const journal=p.nativeLog.filter(x=>x.kind==='rc4-release-plan'), prior=new Map();
   if(!plans.length||journal.length!==plans.length)fail('Ce plan ne correspond pas au journal.');
   for(const [i,e] of plans.entries()){
    const change=journal[i].changes[0], prev=prior.get(e.creditId)||null;
    if(journal[i].changes.length!==1||!shape(change,'before,after')||!equal(sorted(change.after),sorted(e))||!equal(sorted(change.before),sorted(prev)))fail('Ce plan ne correspond pas au journal.');
    prior.set(e.creditId,e);
   }
  }
  if(p.format!=='orion-hybrid-4'||hasRCTargets)RC_GOALS.validate(p.state.legacy);
  if(p.format==='orion-hybrid-4'&&hasRCTargets)fail('Format historique avec réglages RC : sauvegarde refusée.');
  const pocketAllocations=Reserve.validate(p.reservations,p.state.legacy,v);
  if(p.reconciliations.some(x=>!shape(x,'id,date,basis,r3,v7,decisions,impacts')||!safeId(x.id)||!iso(x.date)||
    !shape(x.basis,known.join(','))||!shape(x.r3,known.join(','))||!Array.isArray(x.decisions)||!Array.isArray(x.impacts)))fail('Journal de rapprochement incompatible.');
  return {...v,revision:v.revision+p.nativeLog.length+p.reconciliations.length,
   reservations:copy(p.reservations),pocketAllocations,reconciled:p.reconciliations.length};
 }
 function persisted(){
  const raw=storage.getItem(key);if(raw===null)return null;
  const x=parse(raw);
  if(!shape(x,'basis,payload,hold,ack')||!shape(x.basis,known.join(','))||
     Object.values(x.basis).some(v=>v!==null&&typeof v!=='string')||typeof x.hold!=='boolean'||!(x.ack===null||typeof x.ack==='string'))fail('Compartiment V7 invalide.');
  return {x,v:validatePayload(x.payload)};
 }
 const diverged=x=>x.hold || storage.getItem(alertKey)!==x.ack || !equal(x.basis,fingerprint()) || storage.getItem(wal)!==null;
 function status(){const p=persisted();return {active:!!p,diverged:p?diverged(p.x):false};}
 function read(){return persisted()?.v||null;}
 function projection(){
  const p=persisted();if(!p)return null;
  const result=copy(p.x.payload.state.legacy);
  for(const q of result.extra.pockets)q.balance=p.v.balances[q.id]/100;
  const ledgers=result.extra.rc2Credits||[], managed=Credits.project(result,ledgers,localDate());
  const ids=new Set(managed.map(x=>x.templateId)), seen=new Set();
  for(const [k,m] of Object.entries(result.budget.monthlyData)){
   m.expenses=(m.expenses||[]).filter(r=>!ids.has(r.templateId));
   for(const r of [...m.expenses,...(m.income||[])])if(r.id)seen.add(r.id);
  }
  function creditRow(x,date,cents,suffix,label,paid){
   if(!cents)return;
   const k=date.slice(0,7), id='rc2-credit:'+x.templateId+':'+suffix;
   if(seen.has(id))fail('Identité de projection de crédit en conflit.');
   seen.add(id);
   const mo=(result.budget.monthlyData[k]??={income:[],expenses:[],savings:{paid:false,amount:0,date:''},meta:{generated:true}});
   mo.expenses.push({id,templateId:x.templateId,creditProjection:true,cat:'credits',name:x.name+' · '+label,amount:cents/100,dueDate:date,paid,paidDate:paid?date:''});
  }
  for(const x of managed){
   for(const d of x.commitments)creditRow(x,d.date,d.remainingCents,'due:'+d.dueId,'Reste à payer',false);
   for(const e of x.cash)creditRow(x,e.date,e.cashCents,'cash:'+e.id,e.cashCents<0?'Contrepassation':'Paiement enregistré',true);
  }
  Core.validateBackup(result);
  return {...result,creditView:managed,releasePlan:ReleasePlan.project(result,p.x.payload.reservations,managed,localDate()),revision:p.v.revision};
 }
 function lock(fn) {
  if(typeof navigator.locks?.request!=='function')return Promise.reject(Error('Verrou indisponible : aucune écriture exécutée.'));
  return navigator.locks.request(key,{mode:'exclusive'},fn);
 }
 function commit(x){
  x.payload.format=Object.hasOwn(x.payload.state.legacy.extra,'rc4ReleasePlans')?RC4_FORMAT:RC_FORMAT;
  const v=validatePayload(x.payload);
  if(diverged(x))fail('Une écriture R3 tardive a été détectée. Exporte les deux versions sans les fusionner.');
  storage.setItem(key,JSON.stringify(x));
  return v;
 }
 function writable(expected){
  const p=persisted();if(!p)fail('Active le budget HYBRID avant d’écrire.');
  if(diverged(p.x))fail('Données R3 divergentes : écritures HYBRID suspendues. Exporte les deux versions.');
  if(p.v.revision!==expected)fail('Le budget a changé dans une autre fenêtre. Recharge avant toute saisie.');
  return p;
 }
 function coreFor(p){
  return Hy.createStore({role,locks:{request:(name,opts,fn)=>fn()},storage:{
   getItem:()=>p.state===null?null:JSON.stringify(p.state),
   setItem:(name,s)=>{p.state=JSON.parse(s);}
  }});
 }
 function migrate(expected){
  return lock(async()=>{
   if(persisted())fail('Migration déjà réalisée.');
   const basis=fingerprint();
   if(basis[wal]!==null)fail('Une récupération R3 est en attente. Aucun changement effectué.');
   if(!expected||['bgt4','orion_plus_v6','orion_v21_goals','orion_backups_v1'].some(k=>basis[k]!==expected[k]))
     fail('R3 a changé depuis l’ouverture. Aucun changement effectué.');
   if(parse(basis.bgt4)?.schema!==6)fail('Prépare une sauvegarde R3 v6 normalisée ; aucune conversion HYBRID 2 implicite.');
   const snapshot={schema:6,budget:parse(basis.bgt4),extra:parse(basis.orion_plus_v6),goals:parse(basis.orion_v21_goals),backups:parse(basis.orion_backups_v1)||[]};
   const payload={schema:7,format:'orion-hybrid-4',state:null,nativeLog:[],reservations:[],reconciliations:[]};
   await coreFor(payload).migrate(snapshot);
   return commit({basis,payload,hold:false,ack:null});
  });
 }
 function append(entry,expected){
  return lock(async()=>{
   const p=writable(expected);
   const payload=p.x.payload;
   const update=await coreFor(payload).append(entry,payload.state.revision);
   if(update.duplicate)return {duplicate:true,...p.v};
   return commit(p.x);
  });
 }
 function writeNative(a,expected){
  return lock(()=>{
   const {x}=writable(expected), s=x.payload.state;
   const l=s.legacy, b=l.budget;
   const month=typeof a?.month==='string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(a.month) ? b.monthlyData[a.month] : null;
   let changes;
   if(shape(a,'kind,month,amountCents')&&a.kind==='opening'&&month&&Number.isSafeInteger(a.amountCents)){
    const prev={value:month.meta?.openingBalance??null,confirmed:month.meta?.balanceConfirmed===true};
    month.meta={...month.meta,openingBalance:a.amountCents/100,balanceConfirmed:true};
    changes=[{month:a.month,before:prev,after:{value:a.amountCents/100,confirmed:true}}];
   } else if(shape(a,'kind,month,field,index,id,paid,date')&&a.kind==='paid'&&month&&['income','expenses'].includes(a.field)&&
      Number.isInteger(a.index)&&safeId(a.id)&&typeof a.paid==='boolean'&&(a.paid?iso(a.date):a.date==='')){
    const rows=month[a.field], row=rows?.[a.index];
    const matches=Object.values(b.monthlyData).flatMap(m=>[...(m.income||[]),...(m.expenses||[])]).filter(r=>r.id===a.id);
    if(!row||row.id!==a.id||matches.length!==1||row.templateId||row.recurring||row.autoEventExpense||row.sourceType||row.sourceEventId||row.sourceOccurrenceDate||row.sourceArchived||row.cat==='credits'||(row.paid===true)===a.paid)
      fail('Opération non identifiée de manière unique ou paiement non modifiable dans cette version.');
    changes=[{month:a.month,field:a.field,id:a.id,before:{paid:row.paid===true,date:row.paidDate||''},after:{paid:a.paid,date:a.paid?a.date:''}}];
    row.paid=a.paid;row.paidDate=a.paid?a.date:'';
   } else if(shape(a,'kind,from,to,amountCents')&&a.kind==='targets'&&safeId(a.from)&&safeId(a.to)&&a.from!==a.to&&Number.isSafeInteger(a.amountCents)&&a.amountCents>0){
    const from=l.extra.pockets.find(p=>p.id===a.from), to=l.extra.pockets.find(p=>p.id===a.to);
    if(!from||!to)fail('Poche introuvable.');
    function target(p){
     const n=p.monthlyTarget??0;
     if(typeof n!=='number'||!/^\d+(?:\.\d{1,2})?$/.test(String(n))||!Number.isSafeInteger(Core.cents(n)))fail('Cible historique ambiguë.');
     return Core.cents(n);
    }
    if(RC_GOALS.validate(l).some(p=>p.end>=localDate().slice(0,7)&&[p.from,p.to].some(id=>id===a.from||id===a.to)))
      fail('Ces poches ont déjà une répartition temporaire en cours ou planifiée. Aucun réglage permanent modifié.');
    const beforeFrom=target(from),beforeTo=target(to);
    if(a.amountCents>beforeFrom||!Number.isSafeInteger(beforeTo+a.amountCents))fail('Répartition impossible.');
    from.monthlyTarget=(beforeFrom-a.amountCents)/100; to.monthlyTarget=(beforeTo+a.amountCents)/100;
    changes=[{id:a.from,beforeCents:beforeFrom,afterCents:beforeFrom-a.amountCents},{id:a.to,beforeCents:beforeTo,afterCents:beforeTo+a.amountCents}];
   } else if(['expenseEdit','expenseDelete'].includes(a?.kind)){
    const ch=RC_EXPENSE.plan(l,a,localDate());
    if(ch.after&&ch.after.cat!==ch.before.cat&&!RC_RULES.selectable(ch.after.cat,l.extra))fail('Catégorie archivée.');
    if(ch.after)month.expenses[a.index]=ch.after;
    else month.expenses.splice(a.index,1);
    changes=[ch];
   } else if(['rc-pause','rc-resume','rc-carry','rc-carry-stop','rc-archive','rc-unarchive','rc-limits'].includes(a?.kind)){
    changes=RC_RULES.apply(l,a,localDate().slice(0,7),baseCats);
   } else if(shape(a,'kind,type,name,cat,amountCents,date,interval')&&a.kind==='rc-template'&&
      ['income','expense'].includes(a.type)&&typeof a.name==='string'&&a.name.trim()===a.name&&a.name.length>0&&a.name.length<=120&&!/[<>]/.test(a.name)&&
      Number.isSafeInteger(a.amountCents)&&a.amountCents>0&&a.amountCents<=1e14&&iso(a.date)&&a.date>=localDate()&&
      Number.isInteger(a.interval)&&a.interval>=1&&a.interval<=36){
    if(a.cat==='credits'||!RC_RULES.selectable(a.cat,l.extra)||!baseCats.includes(a.cat)&&l.extra.categories.filter(c=>c.id===a.cat).length!==1)fail('Catégorie indisponible.');
    const t={id:crypto.randomUUID(),kind:a.type,name:a.name,cat:a.cat,amount:a.amountCents/100,
      startDate:a.date,endDate:null,dueDay:+a.date.slice(8),freq:a.interval===1?'monthly':'everyN',interval:a.interval,installments:0,skipMonths:[],overrides:{}};
    b.recurringTemplates=b.recurringTemplates||[];b.recurringTemplates.push(t);
    changes=[{id:t.id,before:null,after:copy(t)}];
   } else if(['rc-category-add','rc-category-rename','rc-series-edit','rc-series-end'].includes(a?.kind)){
    const labels={logement:'Logement',alimentation:'Alimentation',transport:'Transport',loisirs:'Loisirs',sante:'Santé',abonnements:'Abonnements',assurances:'Assurances',credits:'Crédits',enfants:'Enfants',autres:'Autres'};
    changes=History.apply(l,a,localDate().slice(0,7),crypto.randomUUID(),labels);
   } else if(['rc-credit-new','rc-credit-register','rc-credit-post'].includes(a?.kind)){
    let id=a.id;
    const before=l.extra.rc2Credits||[];
    if(a.kind==='rc-credit-new'){
     if(!shape(a,'kind,name,amountCents,date,count')||typeof a.name!=='string'||a.name.trim()!==a.name||!a.name||a.name.length>96||/[<>]/.test(a.name)||
        !Number.isSafeInteger(a.amountCents)||a.amountCents<1||a.amountCents>1e10||!iso(a.date)||a.date<localDate()||
        !Number.isInteger(a.count)||a.count<2||a.count>60)fail('Échéancier régulier futur requis, vérifie les dates et montants.');
     id=crypto.randomUUID();
     (b.recurringTemplates??=[]).push({id,kind:'expense',cat:'credits',name:a.name,amount:a.amountCents/100,startDate:a.date,dueDay:+a.date.slice(-2),freq:'monthly',interval:1,installments:a.count,skipMonths:[],overrides:{}});
    }else if(a.kind==='rc-credit-register'&&!shape(a,'kind,id')||a.kind==='rc-credit-post'&&!shape(a,'kind,id,event'))fail('Demande de crédit non vérifiable.');
    const after=a.kind==='rc-credit-post'?Credits.post(l,before,id,a.event,localDate()):Credits.register(l,before,id,localDate());
    if(equal(after,before))return validatePayload(x.payload);
    l.extra.rc2Credits=after;
    changes=[{id,before:copy(before.find(v=>v.contract.contractId===id)||null),after:copy(after.find(v=>v.contract.contractId===id))}];
   } else if(a?.kind==='rc4-release-plan'){
    const dated=localDate();
    // Project only the exact stored contracts, using true pocket balances for goal eligibility.
    const current=copy(l);
    const v=Hy.view(s);
    for(const pocket of current.extra.pockets)pocket.balance=v.balances[pocket.id]/100;
    const views=Credits.project(current,current.extra.rc2Credits||[],dated);
    changes=ReleasePlan.apply(current,x.payload.reservations,views,a,dated,crypto.randomUUID());
    if(!changes.length)return validatePayload(x.payload);
    l.extra.rc4ReleasePlans=current.extra.rc4ReleasePlans;
   } else if(a?.kind==='temporary'){
    changes=RC_GOALS.apply(l,a,localDate().slice(0,7),crypto.randomUUID());
   } else if(shape(a,'kind,month,name,cat,amountCents,date,paid')&&a.kind==='expense'&&month&&
      typeof a.name==='string'&&a.name.trim()===a.name&&a.name.length>0&&a.name.length<=120&&!/[<>]/.test(a.name)&&
      Number.isSafeInteger(a.amountCents)&&a.amountCents>0&&a.amountCents<=100000000000000&&iso(a.date)&&
      a.date.slice(0,7)===a.month&&typeof a.paid==='boolean'&&(!a.paid||a.date<=localDate())){
    if(!baseCats.includes(a.cat)&&!(l.extra.categories||[]).some(c=>c.id===a.cat))fail('Catégorie absente du budget.');
    if(!RC_RULES.selectable(a.cat,l.extra))fail('Catégorie archivée.');
    if(a.cat==='credits')fail('Les crédits requièrent un échéancier : cette saisie manuelle ne les prend pas en charge.');
    const row={id:crypto.randomUUID(),name:a.name,cat:a.cat,amount:a.amountCents/100,dueDate:a.date,paid:a.paid,paidDate:a.paid?localDate():''};
    month.expenses.push(row);
    changes=[{month:a.month,id:row.id,before:null,after:copy(row)}];
   } else fail('Cette opération native n’est pas raccordée ou ses données sont ambiguës.');
   x.payload.nativeLog.push({id:crypto.randomUUID(),kind:a.kind,changes});
   return commit(x);
  });
 }
 function localDate(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
 function reserve(action,expected){
  return lock(()=>{
   const {x,v}=writable(expected);
   const p=x.payload;
   const before=copy(p.reservations);
   const after=Reserve.apply(before,action,p.state.legacy,v,localDate());
   if(equal(before,after))return v;
   p.reservations=after;
   p.nativeLog.push({id:crypto.randomUUID(),kind:'reserve',changes:[{before,after:copy(after)}]});
   return commit(x);
  });
 }
 let pending=null;
 function reconciliationInputs(){
  const p=persisted();
  if(!p||!diverged(p.x))fail('Aucun historique divergent à rapprocher.');
  const source=fingerprint(), acknowledgement=storage.getItem(alertKey);
  const unsupported=[];
  if(source[wal]!==null)unsupported.push('Une récupération R3 est en attente.');
  if(known.some(k=>k!=='bgt4'&&k!==wal&&source[k]!==p.x.basis[k]))unsupported.push('D’autres données R3 ont changé (poches, objectifs, sauvegardes ou règles) : rapprochement manuel requis.');
  let base=null,left=null;const right=p.x.payload.state.legacy.budget;
  try {base=parse(p.x.basis.bgt4);left=parse(source.bgt4);if(base?.schema!==6||left?.schema!==6)throw Error();Core.validateBackup({budget:left});}
  catch {unsupported.push('Budget R3 de référence ou budget tardif indisponible.');}
  const diff=unsupported.length ? {rows:[],unsupported} : Diff.compare(base,left,right);
  return {p,source,acknowledgement,base,left,right,diff};
 }
 function reconcilePreview(choices=null){
  pending=null;
  const x=reconciliationInputs();
  if(choices===null||x.diff.unsupported.length)return {...x.diff,impacts:[],token:null};
  const proposed=Diff.apply(x.base,x.left,x.right,choices);
  const token=crypto.randomUUID();
  pending={token,source:x.source,acknowledgement:x.acknowledgement,v7:storage.getItem(key),choices:copy(choices)};
  return {...x.diff,impacts:proposed.impacts,token};
 }
 function reconcileCommit(token){
  return lock(()=>{
   const plan=pending;pending=null;
   if(!plan||token!==plan.token)fail('Prévisualise à nouveau avant de confirmer.');
   const x=reconciliationInputs();
   if(x.diff.unsupported.length||!equal(plan.source,x.source)||plan.v7!==storage.getItem(key)||plan.acknowledgement!==x.acknowledgement)
    fail('Les historiques ont changé depuis l’aperçu. Recommence le rapprochement.');
   const next=Diff.apply(x.base,x.left,x.right,plan.choices);
   const payload=x.p.x.payload;
   const v7={state:copy(payload.state),nativeLog:copy(payload.nativeLog),reservations:copy(payload.reservations)};
   payload.reconciliations.push({id:crypto.randomUUID(),date:localDate(),basis:x.p.x.basis,r3:x.source,v7,
    decisions:next.results,impacts:next.impacts});
   payload.state.legacy.budget=next.budget;
   return commit({basis:x.source,payload,hold:false,ack:x.acknowledgement});
  });
 }
 function archives(){return (persisted()?.x.payload.reconciliations||[]).map(r=>({id:r.id,date:r.date,count:r.decisions.length}));}
 function archive(id){
  const payload=persisted()?.x.payload;
  const i=payload?.reconciliations.findIndex(r=>r.id===id)??-1;
  if(i<0)fail('Archive indisponible.');
  const r=payload.reconciliations[i];
  return JSON.stringify({format:'orion-h4-recovery-archive',decision:r,
    previousV7:{schema:7,format:Object.hasOwn(r.v7.state.legacy.extra,'rc4ReleasePlans')?RC4_FORMAT:RC_FORMAT,...r.v7,reconciliations:payload.reconciliations.slice(0,i),recoveryHold:true}});
 }
 function backup(){const p=persisted();if(!p)fail('Aucun budget HYBRID à sauvegarder.');return JSON.stringify(diverged(p.x)?{...p.x.payload,recoveryHold:true}:p.x.payload);}
 function legacyBackup(){return JSON.stringify(fingerprint());}
 function restore(text){
  return lock(()=>{
   if(typeof text!=='string'||text.length>4_000_000)fail('Sauvegarde trop volumineuse.');
   const payload=JSON.parse(text);validatePayload(payload);
   const basis=fingerprint();
   if(persisted()||storage.getItem(alertKey)!==null||Object.values(basis).some(x=>x!==null))fail('Restaure uniquement dans un profil navigateur vierge.');
   return commit({basis,payload,hold:false,ack:null});
  });
 }
 // Un signal de changement fige aussi une divergence observée avant qu’une ancienne
 // fenêtre puisse réécrire ses anciennes valeurs. Les écritures ne dépendent pas du signal.
 addEventListener('storage',e=>{
  if(!known.includes(e.key) && e.key!==null)return;
  void lock(()=>{
   const p=persisted();if(!p||p.x.hold||(!diverged(p.x)&&e.key!==null&&p.x.basis[e.key]===e.newValue))return;
   storage.setItem(alertKey,crypto.randomUUID());
  }).catch(()=>{});
 });
 window.ORION_HYBRID_APP=Object.freeze({role,key,read,status,projection,migrate,backup,legacyBackup,restore,append,writeNative,reserve,reconcilePreview,reconcileCommit,archives,archive,
   nativeIndex:(m,f,id)=>persisted()?.x.payload.state.legacy.budget.monthlyData[m]?.[f]?.findIndex(x=>x.id===id)??-1,
   finishBoot(){},active:()=>storage.getItem(key)!==null});
 window.ORION_HYBRID=Object.freeze({read});
})();
