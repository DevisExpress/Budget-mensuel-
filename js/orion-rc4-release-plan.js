/* Plan budgétaire : intention en euros/mois, jamais un flux de trésorerie. */
((root)=>{
'use strict';
const month=x=>typeof x==='string'&&/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(x);
const ident=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/.test(x);
const shape=(x,...k)=>x&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===k.sort().join(',');
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const money=x=>Number.isSafeInteger(x)&&x>0&&x<=1e10;
const fail=msg=>{throw Error(msg);};
const serial=x=>Number(x.slice(0,4))*12+Number(x.slice(5,7))-1;
function next(m){const i=serial(m)+1;return Math.floor(i/12)+'-'+String(i%12+1).padStart(2,'0');}
function release(c,today){
 if(!c||!ident(c.templateId)||!date(today)||!Array.isArray(c.scheduled)||c.scheduled.length<2||
    !Array.isArray(c.commitments)||c.commitments.length!==c.scheduled.length||!Number.isSafeInteger(c.totalCents)||c.totalCents<0)return null;
 const dues=c.scheduled, amount=dues[0]?.cents;
 if(!money(amount)||!dues.every((d,i)=>date(d.date)&&d.cents===amount&&(!i||serial(d.date)===serial(dues[i-1].date)+1)))return null;
 const end=next(dues.at(-1).date.slice(0,7));if(!month(end))return null;
 const now=today.slice(0,7);
 const state=now<end?'prevue':c.totalCents===0&&c.released?.state==='charge-terminee-selon-les-preuves'?'confirmee':'a-confirmer';
 return {creditId:c.templateId,name:c.name,end,amount,state,proof:c.journal?.at(-1)?.id||''};
}
function choices(legacy,reservations=[]){
 const l=legacy, pockets=l.extra.pockets, goals=l.goals.filter(g=>!g.archived), out=[{kind:'living',targetId:'',name:'Reste pour vivre'}];
 const unique=(xs,id)=>ident(id)&&xs.filter(x=>x.id===id).length===1;
 for(const p of pockets)if(unique(pockets,p.id)&&!goals.some(g=>g.linkedPocketId===p.id))
   out.push({kind:'saving',targetId:p.id,name:p.name,pocketId:p.id});
 for(const g of goals){
   if(!unique(l.goals,g.id)||!Number.isFinite(Number(g.target))||Number(g.target)<=0)continue;
   if(g.linkedPocketId){
     const p=pockets.find(x=>x.id===g.linkedPocketId);
     if(!p||!unique(pockets,p.id)||p.security||goals.filter(x=>x.linkedPocketId===p.id).length!==1||reservations.some(x=>x.pocketId===p.id)||Number(p.balance)>=Number(g.target))continue;
   }else if(Number(g.current)>=Number(g.target))continue;
   out.push({kind:'goal',targetId:g.id,name:g.name||g.n||'Objectif',pocketId:g.linkedPocketId||null});
 }
 return out;
}
function validate(l){
 const data=Object.hasOwn(l.extra,'rc4ReleasePlans')?l.extra.rc4ReleasePlans:[];
 if(!Array.isArray(data)||data.length>500)fail('Historique du plan de mensualités invalide.');
 const ids=new Set(), byCredit=new Map();
 for(const x of data){
   if(!shape(x,'id','creditId','date','start','kind','targetId','amountCents','proof')||!ident(x.id)||ids.has(x.id)||!ident(x.creditId)||!date(x.date)||!month(x.start)||x.start!==x.date.slice(0,7)||
      !['saving','goal','living','stop'].includes(x.kind)||(['saving','goal'].includes(x.kind)?!ident(x.targetId):x.targetId!=='')||
      (x.kind==='stop'?x.amountCents!==0||x.proof!=='':!money(x.amountCents)||!ident(x.proof))||
      (byCredit.has(x.creditId)&&byCredit.get(x.creditId).date>x.date)||
      (x.kind==='stop'&&(!byCredit.has(x.creditId)||byCredit.get(x.creditId).kind==='stop')))
      fail('Décision de réaffectation invalide.');
   ids.add(x.id);byCredit.set(x.creditId,x);
 }
 return data;
}
function apply(l,reservations,views,a,today,opId){
 if(!shape(a,'kind','creditId','destination','targetId','amountCents')||a.kind!=='rc4-release-plan'||!date(today)||!ident(opId)||!ident(a.creditId))fail('Décision de réaffectation invalide.');
 const events=validate(l), prior=events.filter(p=>p.creditId===a.creditId).at(-1);
 const exists=views.find(x=>x.templateId===a.creditId), eligibility=release(exists,today);
 if(a.destination==='stop'){
   if(!prior||prior.kind==='stop'||a.targetId!==''||a.amountCents!==0)fail('Aucun réglage à arrêter.');
 }else{
   if(eligibility?.state!=='confirmee'||!ident(eligibility.proof)||!money(a.amountCents)||a.amountCents>eligibility.amount)fail('Cette mensualité régulière n’est pas libérée ou le montant dépasse son plafond.');
   if(!choices(l,reservations).some(x=>x.kind===a.destination&&x.targetId===a.targetId))fail('Destination absente, ambiguë ou objectif déjà atteint.');
   if(prior?.kind===a.destination&&prior.targetId===a.targetId&&prior.amountCents===a.amountCents&&prior.proof===eligibility.proof)return [];
 }
 const event={id:opId,creditId:a.creditId,date:today,start:today.slice(0,7),kind:a.destination,targetId:a.targetId,amountCents:a.amountCents,proof:a.destination==='stop'?'':eligibility.proof};
 l.extra.rc4ReleasePlans=[...events,event];validate(l);
 return [{before:prior?structuredClone(prior):null,after:structuredClone(event)}];
}
function project(l,reservations,views,today){
 const options=choices(l,reservations);
 const lookup=new Map(views.map(c=>[c.templateId,release(c,today)]));
 const history=validate(l), latest=new Map();
 for(const event of history)if(event.date<=today)latest.set(event.creditId,event);
 const decisions=[...latest.values()].filter(e=>e.kind!=='stop').map(e=>{
   const r=lookup.get(e.creditId), option=options.find(o=>o.kind===e.kind&&o.targetId===e.targetId);
   const active=r?.state==='confirmee'&&e.amountCents<=r.amount&&e.proof===r.proof&&!!option;
   return {...e,creditName:r?.name||'Échéancier',destination:option?.name||'Destination à vérifier',pocketId:option?.pocketId||null,active};
 });
 return {options,releases:[...lookup.values()].filter(Boolean),decisions,history:structuredClone(history)};
}
root.ORION_RC4_RELEASE_PLAN=Object.freeze({validate,apply,project,release});
})(typeof window==='undefined'?globalThis:window);
