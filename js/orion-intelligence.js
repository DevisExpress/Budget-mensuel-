(function(root){'use strict';
const {cents,money:roundMoney}=root.ORION_CORE;
  function totals(m) {
    const add=(a,b)=>{const v=a+b;if(!Number.isSafeInteger(v))throw Error('Limite numérique cumulée dépassée.');return v;};
    let tin=0,tex=0,pin=0,pex=0;
    for(const r of m.income||[]) {tin=add(tin,cents(r.amount));if(r.paid===true)pin=add(pin,cents(r.amount));}
    for(const r of m.expenses||[]) {tex=add(tex,cents(r.amount));if(r.paid===true)pex=add(pex,cents(r.amount));}
    const opening=cents(m.meta?.openingBalance),sav=cents(m.savings?.amount);
    const outSaving=m.savings?.paid && m.savings?.fromAccount ? sav : 0;
    const projectedSaving=m.savings?.fromAccount ? sav : 0;
    return {tin:tin/100,tex:tex/100,pin:pin/100,pex:pex/100,sav:sav/100,opening:opening/100,outSaving:outSaving/100,projectedSaving:projectedSaving/100,current:add(add(add(opening,pin),-pex),-outSaving)/100,final:add(add(add(opening,tin),-tex),-projectedSaving)/100,future:(tex-pex)/100,remaining:add(add(add(opening,tin),-tex),-projectedSaving)/100,pct:tin?Math.round(tex/tin*100):0,paidPct:tex?Math.round(pex/tex*100):0};
  }
  function sumMoney(values){let n=0;for(const v of values){const c=cents(v);if(!Number.isSafeInteger(c)||!Number.isSafeInteger(n+c))throw Error('Limite numérique cumulée dépassée.');n+=c;}return n/100;}
const C={cents,money:roundMoney,totals,sumMoney}, money=cents, euro=n=>n/100;
function date(s){if(!/^\d{4}-\d{2}-\d{2}$/.test(s||''))return null;const d=new Date(s+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===s?+d:null}
function analyze({today,months,opening,scenario=0}){const start=date(today);if(start===null)throw Error('Date invalide');const flows=[],unknown=[],annual=[],categories=new Map();let count=0;const current=months[today.slice(0,7)]||{};const total=C.totals(current);
for(const [k,m] of Object.entries(months)){for(const kind of ['income','expenses'])for(const r of m[kind]||[]){if(r.paid===true)continue;const amount=money(r.amount)*(kind==='income'?1:-1);if(!amount)continue;const d=date(r.dueDate);if(d===null){unknown.push({kind,amount:euro(amount)});continue}if(d<start&&kind==='income'){unknown.push({kind,amount:euro(amount)});continue}const day=Math.max(0,Math.round((d-start)/86400000));flows.push({day,amount});count++;if(kind==='expenses'&&day<=365&&r.annual===true)annual.push({name:String(r.name||'Dépense'),amount:euro(-amount),days:day,monthly:euro(Math.ceil(-amount/Math.max(1,Math.ceil(day/30))))});}
const s=m.savings;if(s?.fromAccount&&s.paid!==true&&money(s.amount)>0){const d=date(s.date);if(d===null)unknown.push({kind:'savings',amount:-euro(money(s.amount))});else flows.push({day:Math.max(0,Math.round((d-start)/86400000)),amount:-money(s.amount)})}}
for(const r of current.expenses||[]){const k=String(r.cat||'autres');categories.set(k,(categories.get(k)||0)+money(r.amount))}
const known=Number.isFinite(opening),base=known?money(opening):0;flows.sort((a,b)=>a.day-b.day||a.amount-b.amount);const horizons=[7,30,60,90,365].map(days=>{let b=base-money(scenario),low=b,conservative=b;for(const f of flows){if(f.day>days)break;b+=f.amount;low=Math.min(low,b);if(f.amount<0)conservative+=f.amount}return {days,balance:known?euro(b):null,minimum:known?euro(low):null,withoutIncome:known?euro(conservative):null}});
const health=total.tin>0&&total.tex>0?{score:Math.max(0,Math.min(100,Math.round(100*(1-total.tex/total.tin)))),reason:'Part des revenus prévus non engagée en dépenses, hors épargne et patrimoine. Indicateur de marge uniquement.'}:null;
const predict=horizons.filter(p=>p.days!==60),projections=horizons.filter(p=>p.days===30||p.days===60||p.days===90);return {health,predict,projections,protect:predict.filter(p=>p.minimum!==null&&p.minimum<0),optimize:[...categories].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([category,v])=>({category,amount:euro(v)})),rendezvous:annual,unknown,count,known,scenario};}
function assessment(current,history,r,first,missingOut,rendezvous){
  const totalsByCategory=rows=>{const totals=new Map();for(const row of rows||[]){const category=String(row.cat||'autres');totals.set(category,(totals.get(category)||0)+money(row.amount));}return totals};
  const anomalies=[];
  if(history.length>=2){
    const closed=history.map(([,m])=>totalsByCategory(m.expenses));
    for(const [category,total] of totalsByCategory(current.expenses)){
      const average=Math.round(closed.reduce((sum,month)=>sum+(month.get(category)||0),0)/closed.length),delta=total-average;
      if(delta<2500||(average>0&&delta<average*0.25))continue;
      anomalies.push({kind:average>0?'category-increase':'new-category',category,amount:euro(total),average:euro(average),delta:euro(delta),percent:average>0?Math.round(100*delta/average):null,historyCount:closed.length});
    }
    anomalies.sort((a,b)=>b.delta-a.delta||(a.category<b.category?-1:a.category>b.category?1:0));anomalies.splice(5);
  }
  const insights=[],dependence=r.projections.find(p=>p.balance>=0&&p.withoutIncome<0),gap=rendezvous.find(p=>p.remaining>0),anomaly=anomalies[0];
  if(!r.known||r.unknown.length)insights.push({kind:'incomplete',excluded:r.unknown.length,undatedOutflows:missingOut,openingKnown:r.known});
  if(first)insights.push({kind:'cash-risk',date:first.date,shortfall:first.shortfall});
  if(dependence)insights.push({kind:'income-dependence',days:dependence.days,withoutIncome:dependence.withoutIncome});
  if(gap)insights.push({kind:'reserve-gap',date:gap.date,remaining:gap.remaining});
  if(anomaly)insights.push({kind:'spending-change',category:anomaly.category,delta:anomaly.delta,historyCount:anomaly.historyCount});
  return {anomalies,insights};
}
function detailedHealth(r,t,history,rendezvous,missingOut){
  const reasons=[], dimensions=[], add=(id,weight,measured,target,unit,score)=>dimensions.push({id,score:Math.max(0,Math.min(100,Math.round(score))),weight,measured,target,unit});
  if(t.tin>0){
    const margin=(t.tin-t.tex-t.projectedSaving)*100/t.tin;
    add('margin',35,C.money(margin),20,'percent',5*margin);
  }
  const low=r.projections.find(p=>p.days===90)?.minimum;
  if(Number.isFinite(low)){
    const reference=Math.max(100,t.tex);
    add('liquidity',30,low,0,'eur',100+Math.min(0,low)*100/reference);
    dimensions[dimensions.length-1].reference=reference;
  }
  if(history.length>=2){
    const balanced=history.filter(([,m])=>{const v=C.totals(m);return v.pin>=v.pex+v.outSaving;}).length;
    const percent=100*balanced/history.length;
    add('history',20,C.money(percent),100,'percent',percent);
    dimensions[dimensions.length-1].historyCount=history.length;
  }
  const near=rendezvous.filter(p=>p.dueInDays<=90);
  if(near.length){
    const due=C.sumMoney(near.map(p=>p.amount)),allocated=C.sumMoney(near.map(p=>p.allocated));
    const percent=100*allocated/due;
    add('provisions',15,C.money(percent),100,'percent',percent);
    Object.assign(dimensions[dimensions.length-1],{due,allocated});
  }
  const coverage=dimensions.reduce((n,d)=>n+d.weight,0);
  if(dimensions.length<2)reasons.push('insufficient-dimensions');
  if(!r.known)reasons.push('unknown-opening');
  if(missingOut>0)reasons.push('undated-outflows');
  const score=reasons.length?null:Math.round(dimensions.reduce((n,d)=>n+d.score*d.weight,0)/coverage);
  return {score,coverage,dimensions,reasons};
}
function deepestDeficit(series,start,horizon){
  const low=series[Math.min(horizon,series.length-1)]?.minimum;
  if(!Number.isFinite(low)||low>=0)return null;
  const day=series.find(p=>p.minimum===low).day;
  return {day,date:new Date(start+day*86400000).toISOString().slice(0,10),shortfall:euro(-money(low))};
}
function monthAnniversary(today,offset){
  const month=new Date(date(today)),day=month.getUTCDate();
  month.setUTCDate(1);month.setUTCMonth(month.getUTCMonth()+offset);
  const next=new Date(+month);next.setUTCMonth(next.getUTCMonth()+1,0);
  month.setUTCDate(Math.min(day,next.getUTCDate()));return +month;
}
function provisionPlan(today,rendezvous){
  const start=date(today), boundaries=Array.from({length:13},(_,i)=>monthAnniversary(today,i));
  const months=Array.from({length:12},(_,i)=>{
    const from=new Date(boundaries[i]).toISOString().slice(0,10),through=new Date(boundaries[i+1]-86400000).toISOString().slice(0,10);
    return {month:from.slice(0,7),from,through,toSetAside:0,due:0,allocated:0,remaining:0};
  });
  let due=0,allocated=0,remaining=0,dueNow=0;
  const add=(a,b)=>{const v=a+b;if(!Number.isSafeInteger(v))throw Error('Limite numérique cumulée dépassée.');return v;};
  for(const row of rendezvous){
    const dt=date(row.date), amount=money(row.amount),used=money(row.allocated),need=money(row.remaining);
    if(dt>boundaries[12])continue;
    due=add(due,amount);allocated=add(allocated,used);remaining=add(remaining,need);
    if(dt<=start){dueNow=add(dueNow,need);continue;}
    // Include the anniversary itself in the twelfth period.
    const i=months.findIndex((_,j)=>dt<boundaries[j+1]||j===11);
    const target=months[i];
    target.due=add(target.due,amount);target.allocated=add(target.allocated,used);target.remaining=add(target.remaining,need);
    const share=Math.floor(need/(i+1)), remainder=need-share*(i+1);
    for(let j=0;j<=i;j++)months[j].toSetAside=add(months[j].toSetAside,share+(j<remainder?1:0));
  }
  months[11].through=new Date(boundaries[12]).toISOString().slice(0,10);
  return {due:euro(due),allocated:euro(allocated),remaining:euro(remaining),dueNow:euro(dueNow),
    months:months.map(({toSetAside,due,allocated,remaining,...label})=>({...label,toSetAside:euro(toSetAside),due:euro(due),allocated:euro(allocated),remaining:euro(remaining)}))};
}
function remedyPlan(input,r,first,start){
  const horizon=first&&first.day<=90?first.day:30, cutoff=start+horizon*86400000;
  const allowed=Array.isArray(input.flexibleCandidates)?input.flexibleCandidates:[];
  const items=[], changedMonths={...input.months}, deferred=[];
  let reviewableTotal=0,declaredReduction=0,amountDeferred=0;
  for(const [month,m] of Object.entries(input.months))for(const [index,row] of (m.expenses||[]).entries()){
    const dt=date(row.dueDate),amount=money(row.amount);
    if(row.paid===true||row.essential===true||row.annual===true||row.templateId||row.projected===true||row.sourceType||!row.id||dt===null||dt>cutoff||amount<=0)continue;
    const matches=allowed.filter(x=>x&&x.id===row.id&&x.date===row.dueDate&&Number.isFinite(x.expectedAmount)&&money(x.expectedAmount)===amount&&(x.month===undefined||x.month===month)&&(x.index===undefined||x.index===index));
    let pick=matches.length===1?matches[0]:null;
    if(pick&&(pick.month===undefined||pick.index===undefined)){
      const hits=Object.values(input.months).flatMap(v=>v.expenses||[]).filter(x=>x.id===row.id&&x.dueDate===row.dueDate&&money(x.amount)===amount);
      if(hits.length!==1)pick=null;
    }
    if(!pick&&input.allowDeclaredFlexibility===true&&row.flexible===true)pick={action:'reduce',maximumReduction:row.flexibleReduction};
    if(!pick)continue;
    const proposed=Number.isFinite(pick.maximumReduction)&&pick.maximumReduction>0?Math.min(amount,money(pick.maximumReduction)):0;
    const maximumReduction=pick.action==='reduce'?proposed:0, until=pick.action==='defer'?date(pick.until):null;
    if(pick.action==='defer'&&(until===null||until<=Math.max(dt,start)||until>start+90*86400000))continue;
    if(pick.action!=='reduce'&&pick.action!=='defer')continue;
    reviewableTotal+=amount;declaredReduction+=maximumReduction;
    items.push({id:row.id,name:String(row.name||'Dépense'),date:row.dueDate,amount:euro(amount),
      maximumReduction:euro(maximumReduction),action:pick.action,until:until!==null?pick.until:null});
    if(!maximumReduction&&until===null)continue;
    if(changedMonths[month]===m)changedMonths[month]={...m,expenses:m.expenses.slice()};
    if(until===null)changedMonths[month].expenses[index]={...row,amount:euro(amount-maximumReduction)};
    else{
      changedMonths[month].expenses[index]={...row,amount:0};deferred.push({...row,dueDate:pick.until});amountDeferred+=amount;
    }
  }
  for(const row of deferred){
    const key=row.dueDate.slice(0,7),m=changedMonths[key]||{};
    changedMonths[key]={...m,expenses:[...(m.expenses||[]),row]};
  }
  const conditional=declaredReduction>0||amountDeferred>0, minimum=series=>series.length?series[horizon].minimum:null;
  // No recursive decisions: only re-evaluate cash outcomes for the hypothetical changes.
  const other=conditional?advanced({...input,months:changedMonths},{omitDecisions:true}):null;
  const gap=low=>Number.isFinite(low)?Math.max(0,-low):null;
  return {horizon,flexibleCount:items.length,reviewableTotal:euro(reviewableTotal),declaredReduction:euro(declaredReduction),items,
    scenario:other?{projections:other.projections,firstDeficit:other.firstDeficit,deepest:deepestDeficit(other.series,start,365),
      amountDeferred:euro(amountDeferred),amountReduced:euro(declaredReduction)}:null,
    baselineUncovered:gap(minimum(r.series)),uncovered:gap(minimum(other?other.series:r.series))};
}
function decisionSupport(input,r,t,history,rendezvous,start){
  const first=r.firstDeficit,openingKnown=r.known, excluded=r.unknown.length;
  const margin=r.bilan.margin;
  const settled=history.map(([,m])=>{const q=C.totals(m);return money(q.pin)-money(q.pex)-money(q.outSaving);}).sort((a,b)=>a-b);
  const mid=Math.floor(settled.length/2);
  const historicalMedian=settled.length<2?null:euro(settled.length%2?settled[mid]:Math.round((settled[mid-1]+settled[mid])/2));
  const structure={status:t.tin<=0&&t.tex<=0&&t.projectedSaving<=0?'insufficient':margin>0?'surplus':margin<0?'deficit':'balanced',income:t.tin,expenses:t.tex,
    plannedSaving:t.projectedSaving,margin,closedMonths:history.length,source:'current-planned-month',historicalMedian,balancedMonths:settled.filter(x=>x>=0).length};
  const p30=r.projections.find(x=>x.days===30),p90=r.projections.find(x=>x.days===90);
  const reliability={status:!openingKnown?'insufficient':excluded>0?'partial':'solid',openingKnown,excluded,undatedOutflows:r.missingOut,closedMonths:history.length};
  const cash={status:!openingKnown?'unassessed':first?first.day<=7?'urgent':first.day<=30?'watch':'later':'not-detected',
    firstDeficit:first,deepest:deepestDeficit(r.series,start,365),deepest90:deepestDeficit(r.series,start,90),
    minimum30:p30.minimum,minimum90:p90.minimum,withoutIncome30:p30.withoutIncome,withoutIncome90:p90.withoutIncome,
    nominal:reliability.status!=='solid'};
  return {structure,cash,reliability,remedies:remedyPlan(input,r,first,start),provision12:provisionPlan(input.today,rendezvous)};
}
function advanced(input,{omitDecisions=false}={}){
const r=analyze(input), current=input.months[input.today.slice(0,7)]||{}, t=C.totals(current), start=date(input.today), base=Number.isFinite(input.opening)?money(input.opening)-money(input.scenario||0):null;
const flows=Array.from({length:366},()=>({out:0,inc:0}));let missingOut=0;
function add(amount,d){const dt=date(d);if(dt===null||(amount>0&&dt<start)){if(amount<0)missingOut-=amount;return}const day=Math.max(0,Math.round((dt-start)/86400000));if(day<=365)flows[day][amount<0?'out':'inc']+=amount;}
for(const m of Object.values(input.months)){for(const kind of ['income','expenses'])for(const x of m[kind]||[])if(x.paid!==true)add(money(x.amount)*(kind==='income'?1:-1),x.dueDate);const s=m.savings;if(s?.fromAccount&&s.paid!==true&&money(s.amount)>0)add(-money(s.amount),s.date);}
let b=base,low=base,first=null;const series=[];if(base!==null){for(let day=0;day<=365;day++){b+=flows[day].out;low=Math.min(low,b);if(first===null&&b<0)first={day,date:new Date(start+day*86400000).toISOString().slice(0,10),shortfall:euro(-b)};b+=flows[day].inc;series.push({day,balance:euro(b),minimum:euro(low)});}}
const clamp=x=>Math.max(0,Math.min(100,Math.round(x))),parts=[];
if(t.tin>0&&t.tex>0)parts.push({name:'Marge prévue',score:clamp((t.tin-t.tex-t.projectedSaving)/t.tin*100/0.2),weight:40});
if(base!==null&&flows.slice(0,31).some(f=>f.out!==0||f.inc!==0))parts.push({name:'Liquidité à 30 jours',score:clamp((r.predict[1].minimum>=0?100:0)),weight:35});
const history=Object.entries(input.history||{}).filter(([k,m])=>k<input.today.slice(0,7)&&m.income?.length&&m.expenses?.length&&[...m.income,...m.expenses].every(x=>x.paid===true)).sort((a,b)=>b[0].localeCompare(a[0])).slice(0,3);
if(history.length>=2){const good=history.filter(([,m])=>{const z=C.totals(m);return z.pin>=z.pex+z.outSaving}).length;parts.push({name:'Équilibre des mois soldés',score:clamp(100*good/history.length),weight:25});}
const weight=parts.reduce((s,p)=>s+p.weight,0),score=parts.length>=2&&missingOut===0?clamp(parts.reduce((s,p)=>s+p.score*p.weight,0)/weight):null;
const comparisons=[];if(history.length>=2){for(const p of r.optimize){const avg=history.reduce((s,[,m])=>s+(m.expenses||[]).filter(x=>String(x.cat||'autres')===p.category).reduce((a,x)=>a+money(x.amount),0),0)/history.length;const delta=money(p.amount)-Math.round(avg);if(delta>0)comparisons.push({...p,average:euro(Math.round(avg)),delta:euro(delta)});}}
const planningEnd=monthAnniversary(input.today,12),reserveEnd=Math.max(planningEnd,start+365*86400000);
const reserves=new Map((input.reserves||[]).filter(p=>p.id&&!p.security).map(p=>[p.id,Math.max(0,money(p.balance))]));const rendezvous=[];const annual=[];for(const m of Object.values(input.months))for(const x of m.expenses||[]){const dt=date(x.dueDate);if(x.paid!==true&&x.annual===true&&dt!==null&&dt<=reserveEnd&&money(x.amount)>0)annual.push(x);}annual.sort((a,b)=>a.dueDate.localeCompare(b.dueDate));for(const x of annual){const amount=money(x.amount),dueInDays=Math.round((date(x.dueDate)-start)/86400000),periods=Math.max(1,Math.floor(dueInDays/30)),available=reserves.get(x.linkedPocketId)||0,allocated=Math.min(amount,available);if(allocated)reserves.set(x.linkedPocketId,available-allocated);rendezvous.push({name:String(x.name||'Dépense'),date:x.dueDate,amount:euro(amount),allocated:euro(allocated),remaining:euro(amount-allocated),monthly:euro(Math.ceil((amount-allocated)/periods)),dueInDays,periods,dueNow:dueInDays<=0});}
const {anomalies,insights}=assessment(current,history,r,first,euro(missingOut),rendezvous.filter(p=>date(p.date)<=start+365*86400000));
const optimizations=[...anomalies.map(({category,delta,average,amount,historyCount})=>({kind:'category-review',category,delta,average,amount,historyCount})),...rendezvous.filter(p=>p.remaining>0&&date(p.date)<=start+365*86400000).slice(0,3).map(({date,remaining,monthly,dueNow})=>({kind:'provision-review',date,remaining,monthly,dueNow}))];
const exposedRendezvous=rendezvous.filter(p=>date(p.date)<=start+365*86400000);
const output={...r,anomalies,insights,healthDetailed:detailedHealth(r,t,history,exposedRendezvous,euro(missingOut)),optimizations,healthAdvanced:{score,parts,coverage:weight},series,firstDeficit:first,missingOut:euro(missingOut),comparisons,rendezvousAdvanced:exposedRendezvous,historyCount:history.length,bilan:{income:t.tin,expenses:t.tex,margin:C.money(t.tin-t.tex-t.projectedSaving),paidIncome:t.pin,paidExpenses:t.pex},scenarios:[0,100,300].map(s=>({expense:s,balance:r.predict[1].balance===null?null:C.money(r.predict[1].balance-s)}))};
if(!omitDecisions)output.decisionSupport=decisionSupport(input,output,t,history,rendezvous,start);
return output;}
function simulate(input,{kind,amount,days=0}={}){
  if(!['purchase','income-loss','unexpected-expense'].includes(kind)||!Number.isFinite(amount)||amount<0||amount>1e9||!Number.isInteger(days)||days<0||days>90||(kind!=='unexpected-expense'&&days!==0))throw Error('Scénario invalide');
  const baseline=advanced(input,{omitDecisions:true}),requested=money(amount),start=date(input.today);
  let variantInput=input,appliedLoss=0;
  if(kind==='income-loss'&&requested){
    // Apply the reduction to the next known unpaid credits, not an invented expense.
    const months={...input.months}, blocks=[], touched=new Set();
    for(const [key,m] of Object.entries(input.months))for(const [index,row] of (m.income||[]).entries()){
      const dt=date(row.dueDate),paid=money(row.amount);
      if(row.paid!==true&&dt!==null&&dt>=start&&dt<=start+90*86400000&&paid>0)blocks.push({key,index,dt,paid});
    }
    blocks.sort((a,b)=>a.dt-b.dt||(a.key<b.key?-1:a.key>b.key?1:a.index-b.index));
    for(const {key,index,paid} of blocks){
      if(appliedLoss===requested)break;
      if(!touched.has(key)){touched.add(key);months[key]={...months[key],income:months[key].income.slice()};}
      const loss=Math.min(paid,requested-appliedLoss);
      months[key].income[index]={...months[key].income[index],amount:euro(paid-loss)};
      appliedLoss+=loss;
    }
    variantInput={...input,months};
  }else if(kind==='unexpected-expense'&&days&&requested){
    const dueDate=new Date(start+days*86400000).toISOString().slice(0,10),key=dueDate.slice(0,7),month=input.months[key]||{};
    variantInput={...input,months:{...input.months,[key]:{...month,expenses:[...(month.expenses||[]),{amount:euro(requested),dueDate,paid:false}]}}};
  }else if(kind!=='income-loss'&&requested){
    variantInput={...input,scenario:euro(money(input.scenario)+requested)};
  }
  const next=variantInput===input?baseline:advanced(variantInput,{omitDecisions:true});
  const projections=next.projections.map((p,i)=>{
    const b=baseline.projections[i],diff=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)?euro(money(x)-money(y)):null;
    return {...p,balanceDelta:diff(p.balance,b.balance),minimumDelta:diff(p.minimum,b.minimum)};
  });
  return {kind,amount:euro(requested),appliedLoss:euro(appliedLoss),days,projections,firstDeficit:next.firstDeficit};
}
function compareScenarios(input,{purchase=0,incomeLoss=0,unexpectedExpense=0,unexpectedDays=0}={}){
  const base=advanced(input,{omitDecisions:true});
  return {baseline:{projections:base.projections,firstDeficit:base.firstDeficit},
    purchase:simulate(input,{kind:'purchase',amount:purchase}),
    incomeLoss:simulate(input,{kind:'income-loss',amount:incomeLoss}),
    unexpectedExpense:simulate(input,{kind:'unexpected-expense',amount:unexpectedExpense,days:unexpectedDays})};
}
root.ORION_INTELLIGENCE={analyze,advanced,simulate,compareScenarios};})(typeof window!=='undefined'?window:globalThis);
