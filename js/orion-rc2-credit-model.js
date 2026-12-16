(function(root){
'use strict';
const C=root.ORION_RC_CREDIT;
const need=(b,m)=>{if(!b)throw Error(m)};
const id=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(s);
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const shape=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===k;
const money=n=>Number.isSafeInteger(n)&&n>=0;
const cents=n=>typeof n==='number'&&/^\d+(?:\.\d{1,2})?$/.test(String(n))&&n<=1e12?Math.round(n*100):NaN;
const safeSum=a=>a.reduce((s,n)=>{need(money(s+n),'Total hors limites.');return s+n},0);
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function known(legacy,key,asOf){
 need(id(key)&&date(asOf),'Identifiant du contrat ou date inconnus.');
 const matches=(legacy.budget.recurringTemplates||[]).filter(t=>t.id===key),t=matches[0];
 need(matches.length===1&&t.kind==='expense'&&t.cat==='credits'&&['monthly','everyN'].includes(t.freq)&& (t.freq==='everyN'?t.interval===1:(t.interval==null||t.interval===1))&&Number.isInteger(t.installments)&&t.installments>=2&&t.installments<=60&&!t.endDate&&!(t.skipMonths||[]).length&&!Object.keys(t.overrides||{}).length&&!(t.rcPauses||[]).length&&!t.auto&&!t.linkedPocketId&&!t.sourceType&&!t.sourceEventId&&date(t.startDate)&&t.startDate>=asOf&&Number.isInteger(t.dueDay)&&t.dueDay>=1&&t.dueDay<=31&&cents(t.amount)>0,'Échéancier historique incomplet, passé ou non standard : vérifier manuellement.');
 const yy=+t.startDate.slice(0,4),mm=+t.startDate.slice(5,7)-1,pad=n=>String(n).padStart(2,'0');
 const dues=Array.from({length:t.installments},(_,i)=>{const a=new Date(Date.UTC(yy,mm+i,1)),y=a.getUTCFullYear(),m=a.getUTCMonth();return {id:'e'+(i+1),date:y+'-'+pad(m+1)+'-'+pad(Math.min(t.dueDay,new Date(Date.UTC(y,m+1,0)).getUTCDate())),cents:cents(t.amount)}});
 need(dues[0].date===t.startDate&&dues.every(d=>date(d.date)),'Première date ambiguë.');
 const seen=new Set();
 for(const [k,m] of Object.entries(legacy.budget.monthlyData))for(const f of ['income','expenses'])for(const x of m[f]||[]){
   if(x.templateId!==key)continue;
   const d=dues.find(y=>y.date.slice(0,7)===k);
   need(f==='expenses'&&d&&!seen.has(k)&&x.name===t.name&&x.cat===t.cat&&x.dueDate===d.date&&cents(x.amount)===d.cents&&x.paid===false&&!x.paidDate&&!x.auto&&!x.autoEventExpense&&!x.sourceEventId&&!x.sourceType&&!x.sourceOccurrenceDate&&!x.sourceArchived,'Échéance historique réglée, modifiée ou dupliquée.');seen.add(k);
 }
 return {t,dues};
}
function validate(legacy,ledger){
 need(C&&Array.isArray(ledger)&&ledger.length<=100,'Registre crédits incompatible.');
 for(const m of Object.values(legacy.budget.monthlyData))for(const r of [...(m.income||[]),...(m.expenses||[])])need(!String(r.id||'').startsWith('rc2-credit:'),'Préfixe de projection réservé.');
 const refs=new Set(),ids=new Set(),contracts=new Set();
 for(const e of ledger){
  need(shape(e,'contract,details,registered')&&Array.isArray(e.details)&&e.contract&&!contracts.has(e.contract.contractId),'Contrat dupliqué ou incompatible.');
  const {dues}=known(legacy,e.contract.contractId,e.registered);
  need(equal(dues,e.contract.dues),'Échéances natives modifiées.');contracts.add(e.contract.contractId);
  C.verify(e.contract);
  const payments=e.contract.journal.filter(a=>a.kind==='payment');
  need(e.details.length===payments.length&&e.contract.journal.length<=500,'Détail des paiements incomplet.');
  for(const a of e.contract.journal){
    need(a.date>=e.registered&&!refs.has(a.bankRef)&&!ids.has(a.id),'Identité de mouvement, référence bancaire ou date incompatible.');
    const amount=a.kind==='payment'?a.cashCents:e.contract.journal.find(x=>x.id===a.of)?.cashCents;
    const field=a.kind==='payment'?'expenses':'income';
    const near=Object.values(legacy.budget.monthlyData).some(m=>(m[field]||[]).some(r=>r.paid===true&&(r.paidDate||r.dueDate)===a.date&&cents(r.amount)===amount));
    need(!near,'Un mouvement existant peut correspondre à ce paiement ou retour de fonds : vérification nécessaire.');
    refs.add(a.bankRef);ids.add(a.id);
  }
  for(const [i,d] of e.details.entries()){
    const p=payments[i];
    need(shape(d,'id,interestCents,mode')&&d.id===p.id&&['ordinary','early'].includes(d.mode)&&money(d.interestCents)&&d.interestCents<=safeSum(p.allocations.map(a=>a.cents)),'Ventilation intérêts incompatible.');
    if(d.mode==='early'||p.allocations.some(a=>dues.find(x=>x.id===a.dueId).date>p.date)){
      const idx=e.contract.journal.indexOf(p),r=C.verify({...e.contract,journal:e.contract.journal.slice(0,idx+1)});
      need(d.mode==='early'&&p.date<dues.at(-1).date&&r.totalCents===0,'Anticipation refusée : pas de clôture déduite ni d’imputation future ordinaire.');
    }
  }
 }
 return true;
}
function register(legacy,ledger,templateId,asOf){
 validate(legacy,ledger);const {dues}=known(legacy,templateId,asOf);
 const next=[...structuredClone(ledger),{registered:asOf,contract:{version:1,contractId:templateId,currency:'EUR',dues,journal:[]},details:[]}];validate(legacy,next);return next;
}
function post(legacy,ledger,templateId,event,today){
 validate(legacy,ledger);
 need(date(today)&&date(event?.date)&&event.date<=today,'Aucun paiement futur ne peut être confirmé.');
 const next=structuredClone(ledger),entry=next.find(e=>e.contract.contractId===templateId);
 need(entry,'Échéancier non vérifié.');
 const {mode,interestCents,...a}=event;
 if(a.kind==='reversal')need(mode===undefined&&interestCents===undefined,'La contrepassation doit reprendre le montant d’origine.');
 if(a.kind==='payment'){
   const sameCash=Object.values(legacy.budget.monthlyData).some(m=>(m.expenses||[]).some(r=>r.paid===true&&(r.paidDate||r.dueDate)===a.date&&cents(r.amount)===a.cashCents));
   need(!sameCash,'Un débit déjà saisi peut correspondre à ce paiement : vérification nécessaire.');
   const d={id:a.id,mode,interestCents},old=entry.details.find(x=>x.id===a.id);
   if(old)need(equal(d,old),'Identifiant identique, ventilation différente.');else entry.details.push(d);
 }
 entry.contract=C.append(entry.contract,a);validate(legacy,next);return next;
}
function project(legacy,ledger,asOf){
 validate(legacy,ledger);need(date(asOf),'Date de projection invalide.');
 return ledger.map(({contract,registered,details})=>{
   const p=C.project(contract,asOf),t=known(legacy,contract.contractId,registered).t;
   const effective=contract.journal.filter(a=>a.date<=asOf);
   const active=effective.filter(a=>a.kind==='payment'&&!effective.some(x=>x.kind==='reversal'&&x.of===a.id));
   return {templateId:t.id,name:t.name,cat:t.cat,...p,scheduled:structuredClone(contract.dues),released:C.released({...contract,journal:effective},asOf),feeCents:safeSum(active.map(x=>x.feeCents)),interestCents:safeSum(active.map(x=>details.find(d=>d.id===x.id).interestCents)),journal:structuredClone(effective),details:structuredClone(details.filter(d=>effective.some(x=>x.id===d.id)))};
 });
}
root.ORION_RC2_CREDIT_MODEL=Object.freeze({register,post,validate,project});
})(typeof window==='undefined'?globalThis:window);
