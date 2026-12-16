/* ============================================================================
   BUDGET ORION — application principale (V6)
   Fichier unique volontairement (pas de bundler) mais organisé en sections
   claires. Le HTML/CSS/JS restent séparés (index.html / css / js).

   Compatibilité des données : ce fichier lit et migre en douceur les
   anciennes clés localStorage (bgt4, budgetV3, budgetV2, orion_v21_goals,
   orion_plus_v3/v4). Rien n'est jamais supprimé silencieusement : une
   sauvegarde horodatée est créée avant chaque migration de schéma.
   ========================================================================= */
(() => {
  'use strict';
  if ((location.origin !== 'https://devisexpress.github.io' || !['/Budget-mensuel-/','/Budget-mensuel-/index.html'].includes(location.pathname))) {
    const view=document.getElementById('view');
    if(view)view.textContent='ORION est réservé à son adresse de production. Aucune donnée n’a été lue ni modifiée.';
    return;
  }
  const Core = window.ORION_CORE;
  try {
  const Hybrid = window.ORION_HYBRID_APP;
  if (!Hybrid) throw Error('Adaptateur RC1 indisponible.');
  const hybridProjection = Hybrid.projection();
  const hybridRevision = hybridProjection?.revision;
  const creditView = hybridProjection?.creditView || [];
  const releasePlan = hybridProjection?.releasePlan;
  const creditMap = new Map(creditView.map(x=>[x.templateId,x]));
  const hybridReadOnly = !!Hybrid;
  const RcRules=window.ORION_RC_RULES, RcGoals=window.ORION_RC_GOALS;
  if (!hybridProjection) { if (!hybridReadOnly) Core.recover(localStorage); Core.checkStored(localStorage); }

  /* ---------------------------------------------------------------------
     0. CONSTANTES & UTILITAIRES
     ------------------------------------------------------------------- */
  const SCHEMA_VERSION = 6;
  const ML = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
  const CATS = Object.assign(Object.create(null), { logement:'Logement', alimentation:'Alimentation', transport:'Transport', loisirs:'Loisirs', sante:'Santé', abonnements:'Abonnements', assurances:'Assurances', credits:'Crédits', enfants:'Enfants', autres:'Autres' });
  const ESSENTIAL_CATS = ['logement','alimentation','sante','assurances','credits','transport'];
  const COLORS = Object.assign(Object.create(null), { logement:'#16a15b', alimentation:'#8b6aa8', transport:'#f39718', loisirs:'#f0b21d', sante:'#64b89f', abonnements:'#2781d8', assurances:'#4e8fe7', credits:'#ea6b2d', enfants:'#ee5d89', autres:'#5f8aa8' });

  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const num = v => (Number.isFinite(+v) ? +v : 0);
  const p2 = n => String(n).padStart(2, '0');
  const eur = v => num(v).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  const tSign = v => (v >= 0 ? '+' : '') + eur(v);
  const iso = (y, m, d) => `${y}-${p2(m + 1)}-${p2(d)}`;
  const today = () => { const d = new Date(); return iso(d.getFullYear(), d.getMonth(), d.getDate()); };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]));
  const uid = p => `${p || 'x'}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  function safeParse(s, d) { try { const v = JSON.parse(s); return (v === null || v === undefined) ? d : v; } catch { return d; } }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function lastDayOfMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }
  function monthKeyAdd(key, n) { const [y, m] = key.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}`; }
  function monthsBetween(a, b) { const A = a.slice(0, 7).split('-').map(Number), B = b.slice(0, 7).split('-').map(Number); return (B[0] - A[0]) * 12 + (B[1] - A[1]); }
  function daysUntilDate(s) { if (!s) return null; const a = new Date(); a.setHours(0,0,0,0); const b = new Date(s + 'T00:00:00'); return Math.ceil((b - a) / 86400000); }
  function dateLabel(s) { if (!s) return 'Sans date'; const d = new Date(s + 'T12:00:00'); return d.toLocaleDateString('fr-FR', { day:'numeric', month:'short' }); }
  function dateLabelLong(s) { if (!s) return '—'; const d = new Date(s + 'T12:00:00'); return d.toLocaleDateString('fr-FR', { day:'numeric', month:'long', year:'numeric' }); }
  const brandOf = (name, cat) => (window.ORION_BRANDS ? window.ORION_BRANDS.identify(name, cat) : { mark:'•', cls:'brand-generic', matched:false, suggestedCat: cat || 'autres' });

  /* Bus d'événements interne (léger) + toast — synchronisation + retours visuels.
     Toute écriture de données émet 'budget:dataChanged'. Aucun framework. */
  const Bus = (() => { const map = {}; return {
    on: (ev, fn) => { (map[ev] = map[ev] || []).push(fn); },
    emit: (ev, data) => { (map[ev] || []).forEach(fn => { try { fn(data); } catch (_) {} }); }
  }; })();
  window.ORION_BUS = Bus;
  let _toastEl = null, _toastTimer = null;
  function toast(msg, undo) {
    if (!_toastEl) { _toastEl = document.createElement('div'); _toastEl.className = 'home-toast'; document.body.appendChild(_toastEl); }
    _toastEl.innerHTML = esc(msg) + (undo ? ' <button class="undo" type="button">Annuler</button>' : '');
    _toastEl.classList.add('show');
    if (undo) { const b = _toastEl.querySelector('.undo'); if (b) b.onclick = guard(() => { _toastEl.classList.remove('show'); undo(); }); }
    clearTimeout(_toastTimer); _toastTimer = setTimeout(() => _toastEl.classList.remove('show'), undo ? 4200 : 2200);
  }

  /* ---------------------------------------------------------------------
     1. STOCKAGE — clés, chargement, migrations versionnées, sauvegardes
     ------------------------------------------------------------------- */
  const KEY_BUDGET = 'bgt4';
  const KEY_BUDGET_LEGACY = ['budgetV3', 'budgetV2'];
  const KEY_EXTRA = 'orion_plus_v6';
  const KEY_EXTRA_LEGACY = ['orion_plus_v4', 'orion_plus_v3'];
  const KEY_GOALS = 'orion_v21_goals';
  const KEY_BACKUPS = 'orion_backups_v1';
  const KEY_MIGLOG = 'orion_migrations_log';
  let lastCommitted = null, actionDepth = 0, dirty = false, deferred = [];
  const ALL_DATA_KEYS = [KEY_BUDGET, ...KEY_BUDGET_LEGACY, KEY_EXTRA, ...KEY_EXTRA_LEGACY, KEY_GOALS];

  function migrateMonth(m) {
    m = m || {};
    return {
      income: Array.isArray(m.income) ? m.income : [],
      expenses: Array.isArray(m.expenses) ? m.expenses : [],
      savings: m.savings || { amount: 0, paid: false, date: '' },
      meta: m.meta || {}
    };
  }

  function readFirst(keys) { for (const k of keys) { const raw = localStorage.getItem(k); if (raw) return { key: k, raw }; } return null; }

  function loadBudget() {
    const found = readFirst([KEY_BUDGET, ...KEY_BUDGET_LEGACY]);
    let d = found ? safeParse(found.raw, {}) : {};
    if (!d || typeof d !== 'object') d = {};
    d = Core.normalizeBudget(d);
    d.monthlyData = d.monthlyData || {};
    if (!Object.keys(d.monthlyData).length && d.years) {
      Object.keys(d.years).forEach(y => { const ms = d.years[y]?.months || {}; Object.keys(ms).forEach(m => { d.monthlyData[`${y}-${p2(+m + 1)}`] = migrateMonth(ms[m]); }); });
    }
    if (!Object.keys(d.monthlyData).length && d.months) {
      const y = d.currentYear || new Date().getFullYear();
      Object.keys(d.months).forEach(m => { d.monthlyData[`${y}-${p2(+m + 1)}`] = migrateMonth(d.months[m]); });
    }
    d.recurringTemplates = Array.isArray(d.recurringTemplates) ? d.recurringTemplates : [];
    d.recurringTemplates.forEach(t => { if (!Array.isArray(t.skipMonths)) t.skipMonths = []; if (!t.overrides || typeof t.overrides !== 'object') t.overrides = {}; });
    return d;
  }

  function loadExtra() {
    const found = readFirst([KEY_EXTRA, ...KEY_EXTRA_LEGACY]);
    let e = found ? safeParse(found.raw, {}) : {};
    if (!e || typeof e !== 'object') e = {};
    e.birthdays = Array.isArray(e.birthdays) ? e.birthdays : [];
    e.birthdays.forEach(b => { if (!b.id) b.id = uid('bd'); if (!b.emoji) b.emoji = '🎂'; });
    e.exchanges = Array.isArray(e.exchanges) ? e.exchanges : [];
    e.events = Array.isArray(e.events) ? e.events : [];
    e.events.forEach(ev => { if (!ev.id) ev.id = uid('ev'); if (!ev.emoji) ev.emoji = '🎉'; });
    e.notifications = (e.notifications && typeof e.notifications === 'object') ? e.notifications : {};
    if (e.notifications.enabled == null) e.notifications.enabled = false;
    if (!Array.isArray(e.notifications.leadDays) || !e.notifications.leadDays.length) e.notifications.leadDays = [2, 1];
    e.categories = Array.isArray(e.categories) ? e.categories : [];
    e.strategy = e.strategy || { capital: 0, monthly: 300, rate: 7 };
    // Migration additive (non destructive) : horizon de projection et taux des 3 scénarios.
    e.strategy.horizon = num(e.strategy.horizon) || 20;
    e.strategy.scenarioRates = e.strategy.scenarioRates || { prudent: 5, central: num(e.strategy.rate) || 7, dynamique: 10 };
    if (!Array.isArray(e.pockets) || !e.pockets.length) {
      e.pockets = [
        { id: uid('pk'), name: 'Sécurité', emoji: '🛡️', balance: num(e.strategy?.emergencyFund) || 0, monthlyTarget: 0, security: true },
        { id: uid('pk'), name: 'Projets', emoji: '📦', balance: 0, monthlyTarget: 0 },
        { id: uid('pk'), name: 'Vacances', emoji: '🌴', balance: 0, monthlyTarget: 0 },
        { id: uid('pk'), name: 'Disponible', emoji: '💶', balance: 0, monthlyTarget: 0 }
      ];
    }
    e.coverageTargetMonths = num(e.coverageTargetMonths) || 6;
    // Rattrapage d'épargne (temporaire, séparé de l'engagement) — additif, non destructif.
    e.savingsCatchup = (e.savingsCatchup && typeof e.savingsCatchup === 'object') ? e.savingsCatchup : null;
    return e;
  }

  function loadGoals() {
    let g = safeParse(localStorage.getItem(KEY_GOALS), []);
    if (!Array.isArray(g)) g = [];
    g.forEach(x => {
      if (!x.id) x.id = uid('g');
      // Champs additifs (non destructifs) — anciens objectifs restent lisibles.
      if (x.primary == null) x.primary = false;
      if (x.priority == null) x.priority = 'mid';
      if (x.archived == null) x.archived = false;
      if (x.linkedPocketId === undefined) x.linkedPocketId = '';
      if (x.contribution === undefined) x.contribution = 0;
      if (x.cat === undefined) x.cat = '';
      if (x.color === undefined) x.color = '';
    });
    return g;
  }

  function loadBackups() { const b = safeParse(localStorage.getItem(KEY_BACKUPS), []); return Array.isArray(b) ? b : []; }
  function saveBackups() { if(hybridReadOnly) throw Error('Sauvegarde native indisponible dans cette copie.'); if (lastCommitted) stageState(); else Core.atomicWrite(localStorage, { [KEY_BACKUPS]: JSON.stringify(backups) }); }

  function snapshotNow(label, auto) {
    if (hybridReadOnly) throw Error('Utilise la sauvegarde HYBRID V7 pour conserver le journal.');
    const data = {};
    ALL_DATA_KEYS.forEach(k => { const v = localStorage.getItem(k); if (v !== null) data[k] = v; });
    backups.unshift({ id: uid('bk'), ts: new Date().toISOString(), label: label || 'Sauvegarde', auto: !!auto, data });
    // Conserve toutes les sauvegardes manuelles ; limite seulement les automatiques à huit.
    const manual = backups.filter(b => !b.auto);
    const autos = backups.filter(b => b.auto).slice(0, 8);
    backups = [...manual, ...autos].sort((a, b) => new Date(b.ts) - new Date(a.ts));
    saveBackups();
  }

  function restoreSnapshot(id) {
    const bk = backups.find(b => b.id === id); if (!bk) return false;
    const payload = snapshotPayload(bk.data);
    applyImport(Core.validateBackup(payload));
    return true;
  }
  function snapshotPayload(data) {
    const read = keys => { for (const k of keys) if (data[k] != null) return JSON.parse(data[k]); };
    return { budget: read([KEY_BUDGET,...KEY_BUDGET_LEGACY]), extra: read([KEY_EXTRA,...KEY_EXTRA_LEGACY]), goals: read([KEY_GOALS]) };
  }

  function runMigrations(rawBudget) {
    const stored = num(rawBudget.schema);
    if (stored >= SCHEMA_VERSION) { rawBudget.schema = Math.max(SCHEMA_VERSION, stored); return rawBudget; }
    // Sauvegarde de sécurité systématique avant toute migration de schéma.
    snapshotNow(`Avant migration v${stored || 0} → v${SCHEMA_VERSION}`, true);
    const log = safeParse(localStorage.getItem(KEY_MIGLOG), []);
    log.push({ from: stored || 0, to: SCHEMA_VERSION, ts: new Date().toISOString() });
    try { localStorage.setItem(KEY_MIGLOG, JSON.stringify(log)); } catch {}
    rawBudget.schema = SCHEMA_VERSION;
    rawBudget.__justMigrated = true;
    return rawBudget;
  }

  let backups = hybridProjection ? hybridProjection.backups : loadBackups();
  let budget = hybridProjection ? hybridProjection.budget : hybridReadOnly ? loadBudget() : runMigrations(loadBudget());
  let extra = hybridProjection ? hybridProjection.extra : loadExtra();
  let goals = hybridProjection ? hybridProjection.goals : loadGoals();
  let year = Number.isInteger(budget.currentYear) ? budget.currentYear : new Date().getFullYear();
  let month = Number.isInteger(budget.currentMonth) ? budget.currentMonth : new Date().getMonth();
  let page = 'home';
  let lastRenderedPage = null; // used by render() to reset scroll only on real page changes
  let txFilter = 'all';
  let analysisView='annual';
  let txView = 'all';       // 'all' | 'due' | 'paid'
  let txQuick = 'all';      // all | late | installments | recurring
  let txQuery = '';         // recherche live
  let planningRange = 30;
  let glView = 'list';       // 'list' | 'table'
  let glSort = 'progress';   // progress | priority | date | amount
  let glSimContrib = null;   // contribution simulée dans le détail
  let svYear = null;            // année affichée dans Épargne
  let svChartMode = 'month';    // 'month' | 'cumul'
  let anPeriod = 'month';   // month | 3m | 6m | year | 12m | all
  let anYear = null;        // année civile sélectionnée pour la vue "Année"
  let anHidden = {};        // séries masquées dans le graphique
  let anMetric = 'Différence'; // Dépenses | Revenus | Différence
  let anMode = 1;           // 0 = courbe cumulée, 1 = histogramme, 2 = circulaire
  let anRange = 12;         // 1 | 6 | 12 mois
  let anCompare = true;     // comparer à l'année précédente
  let anDetailCats = false; // vue Catégories / Détail
  let anTip = null;         // index du point survolé/touché
  let planView = 'day';      // 'day' | 'week' | 'month'
  let planDay = null;        // jour sélectionné dans le mois affiché
  let planFilter = 'all';    // all | expense | income | installment | birthday
  let stratPreviewRate = null; // overrides extra.strategy.rate for live "et si" preview only
  let stratMetric = 'capital'; // 'capital' | 'interets' | 'versements' — métrique affichée sur "Évolution de ton capital"
  let stratProjScenario = 'central'; // scénario affiché sur "Projection détaillée"
  let stratWhatIfDelta = 100; // dernier delta saisi dans la simulation "Et si ?" de Ma stratégie
  const chartData = {}; // stocke les points de données par id de graphique pour les info-bulles au survol
  const key = () => `${year}-${p2(month + 1)}`;

  function stateCopy() { return clone({ budget, extra, goals, backups, year, month }); }
  function restoreState(state) { ({ budget, extra, goals, backups, year, month } = clone(state)); refreshCategories(); }
  let lastDisk=null;
  const diskState=()=>Object.fromEntries([KEY_BUDGET,KEY_EXTRA,KEY_GOALS,KEY_BACKUPS].map(k=>[k,localStorage.getItem(k)]));
  function concurrentError(){const e=Error('Le budget a été modifié dans une autre fenêtre. Recharge-le avant de confirmer une nouvelle modification.');e.name='OrionConcurrentChange';return e;}
  function commitState() {
    if (!dirty) return;
    if(lastDisk && Object.entries(lastDisk).some(([k,v])=>localStorage.getItem(k)!==v))throw concurrentError();
    budget.currentYear = year; budget.currentMonth = month; budget.schema = SCHEMA_VERSION;
    Core.validateBackup({budget,extra,goals},false);
    Core.atomicWrite(localStorage, {
      [KEY_BUDGET]: JSON.stringify(budget), [KEY_EXTRA]: JSON.stringify(extra),
      [KEY_GOALS]: JSON.stringify(goals), [KEY_BACKUPS]: JSON.stringify(backups)
    });
    dirty = false; lastCommitted = stateCopy(); lastDisk=diskState();
    Bus.emit('budget:dataChanged', { source: 'commit' });
  }
  function stageState() {
    if(hybridReadOnly) throw Error('Budget historique en lecture seule avec HYBRID. Utilise le journal pour les mouvements de poche.');
    dirty = true; if (!actionDepth) { try { commitState(); } catch (error) { if (lastCommitted) restoreState(lastCommitted); throw error; } } }
  function saveBudget() { budget.currentYear = year; budget.currentMonth = month; budget.schema = SCHEMA_VERSION; stageState(); }
  function saveExtra() { stageState(); }
  function saveGoals() { stageState(); }
  function afterCommit(fn) { if (actionDepth) deferred.push(fn); else fn(); }
  function actionError(error) {
    let box = document.getElementById('orionError');
    if (!box) { box = document.createElement('div'); box.id='orionError'; box.setAttribute('role','alert'); document.body.appendChild(box); }
    box.replaceChildren(); const text=document.createElement('span');text.textContent=error.message || 'Opération interrompue. Aucune modification confirmée.';box.append(text);
    const close=document.createElement('button');close.textContent='Fermer';close.onclick=()=>box.remove();box.append(close);
    const exp=document.createElement('button');exp.textContent='Exporter mon budget';exp.onclick=()=>exportData().catch(actionError);box.append(exp);
    if(error.name==='OrionConcurrentChange'){const reload=document.createElement('button');reload.textContent='Recharger le budget';reload.onclick=()=>location.reload();box.append(reload);}
  }
  let asyncAction=false;
  function guard(fn) {
    return function (...args) {
      if(actionDepth){if(asyncAction){args[0]?.preventDefault?.();return;}return fn.apply(this,args);}
      const before=stateCopy(), body=$('#sheetBody').cloneNode(true), wasOpen=$('#sheet').classList.contains('open'), title=$('#sheetTitle').textContent;
      const fields=[...$('#sheetBody').querySelectorAll('input,select,textarea')].map(x=>({value:x.value,checked:x.checked}));
      actionDepth=1;deferred=[];
      const success=()=>{try{commitState();actionDepth=0;asyncAction=false;const callbacks=deferred;deferred=[];callbacks.forEach(f=>f());}catch(error){failure(error);}};
      const failure=error=>{actionDepth=0;asyncAction=false;dirty=false;deferred=[];restoreState(before);if(_toastEl)_toastEl.classList.remove('show');try{render();}catch{}if(wasOpen){$('#sheet').inert=false;$('#sheet').setAttribute('aria-hidden','false');$('#sheetTitle').textContent=title;$('#sheetBody').replaceChildren(...body.childNodes);$('#sheetBody').querySelectorAll('input,select,textarea').forEach((x,i)=>{if(x.type!=='file')x.value=fields[i].value;x.checked=fields[i].checked;});$('#sheet').classList.add('open');$('#overlay').classList.add('open');}actionError(error);};
      try { const result=fn.apply(this,args);if(result && typeof result.then==='function'){asyncAction=true;return result.then(success,failure);}success(); } catch(error){failure(error);}
    };
  }
  const BASE_CATS = { ...CATS };
  function refreshCategories() { Object.keys(CATS).forEach(k=>delete CATS[k]);Object.assign(CATS,BASE_CATS);(extra.categories||[]).forEach(c=>{CATS[c.id]=c.name;COLORS[c.id]='#168957';}); }
  refreshCategories(); lastCommitted=stateCopy();lastDisk=diskState();
  window.addEventListener('storage',e=>{if(lastDisk && Object.hasOwn(lastDisk,e.key))actionError(concurrentError());});
  if (budget.__justMigrated) { delete budget.__justMigrated; saveBudget(); }

  /* ---------------------------------------------------------------------
     2. MOTEUR DE RÉCURRENCE
     ------------------------------------------------------------------- */
  function occurrenceIndex(t, k) {
    if(creditMap.has(t.id))return null;
    const sk = (t.startDate || '').slice(0, 7);
    if (!sk || k < sk) return null;
    if (t.endDate && k > (t.endDate || '').slice(0, 7)) return null;
    const elapsed = monthsBetween(sk, k);
    if (t.freq === 'once' && elapsed !== 0) return null;
    const interval = Math.max(1, num(t.interval) || 1);
    if (t.freq === 'everyN' && elapsed % interval !== 0) return null;
    const i = t.freq === 'everyN' ? elapsed / interval : elapsed;
    if (num(t.installments) > 0 && i >= num(t.installments)) return null;
    if (hybridProjection && RcRules.paused(t,k)) return null;
    if (Array.isArray(t.skipMonths) && t.skipMonths.includes(k)) return null;
    return i;
  }

  function fillMissingTemplates(mo, k) {
    let changed = false;
    (budget.recurringTemplates || []).forEach(t => {
      const occ = occurrenceIndex(t, k);
      if (occ == null) return;
      const list = t.kind === 'income' ? mo.income : mo.expenses;
      if (list.some(r => r.templateId === t.id)) return;
      const ov = (t.overrides && t.overrides[k]) || null;
      const day = Math.min(num(ov?.dueDay ?? t.dueDay) || 1, lastDayOfMonth(+k.slice(0, 4), +k.slice(5, 7)-1));
      const nr = {
        name: ov?.name || t.name,
        amount: num(ov ? ov.amount : t.amount),
        cat: ov?.cat || t.cat || 'autres',
        paid: false, paidDate: '',
        dueDate: `${k}-${p2(day)}`,
        templateId: t.id, recurring: true, auto: !!t.auto, createdPeriod: k
      };
      if (t.customEmoji) nr.customEmoji = t.customEmoji;
      list.push(nr);
      changed = true;
    });
    return changed;
  }

  function generateTemplates(k) {
    const mo = budget.monthlyData[k] || { income: [], expenses: [], savings: { amount: 0, paid: false, date: '' }, meta: {} };
    const changed = fillMissingTemplates(mo, k);
    budget.monthlyData[k] = mo;
    if (changed) saveBudget();
  }

  function monthObj(k = key()) {
    if (hybridReadOnly) {
      const current = clone(budget.monthlyData[k] || {income:[],expenses:[],savings:{amount:0,paid:false,date:''},meta:{generated:true}});
      fillMissingTemplates(current,k);
      ensureCalendarExpensesForMonth(k,current);
      return current;
    }
    if (!budget.monthlyData[k]) budget.monthlyData[k] = { income: [], expenses: [], savings: { amount: 0, paid: false, date: '' }, meta: { generated: true } };
    generateTemplates(k);
    if (ensureCalendarExpensesForMonth(k)) saveBudget();
    return budget.monthlyData[k];
  }

  // Projection en lecture seule (sans persister) pour la planification sur plusieurs mois.
  function projectMonth(k) {
    const saved = budget.monthlyData[k];
    if (saved) {
      const preview = { ...saved, income: [...saved.income], expenses: [...saved.expenses] };
      fillMissingTemplates(preview, k);
      // Une enveloppe peut ouvrir les seules métadonnées d’un mois V7. Cela
      // ne doit pas faire disparaître ses futurs événements de la projection.
      if(hybridProjection){
        preview.expenses=preview.expenses.map(r=>({...r}));
        ensureCalendarExpensesForMonth(k,preview);
      }
      return preview;
    }
    const fake = { income: [], expenses: [] };
    (budget.recurringTemplates || []).forEach(t => {
      const occ = occurrenceIndex(t, k);
      if (occ == null) return;
      const list = t.kind === 'income' ? fake.income : fake.expenses;
      const ov = (t.overrides && t.overrides[k]) || null;
      const day = Math.min(num(ov?.dueDay ?? t.dueDay) || 1, lastDayOfMonth(+k.slice(0, 4), +k.slice(5, 7)-1));
      list.push({ name: ov?.name || t.name, amount: num(ov ? ov.amount : t.amount), cat: ov?.cat || t.cat || 'autres', paid: false, dueDate: `${k}-${p2(day)}`, templateId: t.id, projected: true });
    });
    desiredCalendarExpensesForMonth(k).forEach(x => fake.expenses.push({ ...x, paid:false, paidDate:'', projected:true }));
    return fake;
  }

  // Bilan A1: projection detached from the writable V7.3 recurrence engine.
  function bilanV73() {
    const now = today(), start = now.slice(0, 7), months = {};
    const templates = budget.recurringTemplates || [];
    const byId = new Map(templates.map(t => [t.id, t]));
    for (let i = 0; i < 14; i++) {
      const k = monthKeyAdd(start, i), stored = budget.monthlyData[k] || {};
      const m = { ...stored, income: (stored.income || []).map(r => ({ ...r })), expenses: (stored.expenses || []).map(r => ({ ...r })) };
      const seen = { income: new Set(m.income.map(r => r.templateId)), expenses: new Set(m.expenses.map(r => r.templateId)) };
      for (const t of templates) {
        const kind = t.kind === 'income' ? 'income' : 'expenses';
        if (occurrenceIndex(t, k) == null || seen[kind].has(t.id)) continue;
        const ov = t.overrides?.[k], day = Math.min(num(ov?.dueDay ?? t.dueDay) || 1, lastDayOfMonth(+k.slice(0, 4), +k.slice(5, 7)-1));
        m[kind].push({name: ov?.name || t.name, amount: num(ov ? ov.amount : t.amount), cat: ov?.cat || t.cat || 'autres', paid: false, dueDate: k + '-' + p2(day), templateId: t.id, projected: true});
        seen[kind].add(t.id);
      }
      const eventKey = r => JSON.stringify([r.sourceType, r.sourceEventId, r.sourceOccurrenceDate]);
      const desired = new Map(desiredCalendarExpensesForMonth(k).map(r => [eventKey(r), r]));
      m.expenses = m.expenses.flatMap(r => {
        if (!r.autoEventExpense) return [r];
        const id = eventKey(r), current = desired.get(id);
        desired.delete(id);
        return r.paid ? [r] : current ? [{...r, ...current}] : [];
      });
      for (const r of desired.values()) m.expenses.push({...r, paid:false});
      for (const r of m.expenses) {
        const t = byId.get(r.templateId);
        if (r.creditProjection || (t && num(t.installments)>0)) r.annual=false;
        else if (t && t.freq === 'everyN' && num(t.interval) === 12) r.annual=true;
        if (t?.linkedPocketId && !r.linkedPocketId) r.linkedPocketId = t.linkedPocketId;
      }
      if(k===start)for(const [prior,h] of Object.entries(budget.monthlyData))if(prior<start)
        m.expenses.push(...h.expenses.filter(r=>r.creditProjection&&!r.paid));
      months[k] = m;
    }
    const current = months[start], opening = current.meta?.openingBalance;
    const confirmed = current.meta?.balanceConfirmed === true
      && (typeof opening === 'number' || (typeof opening === 'string' && opening.trim() !== ''))
      && Number.isFinite(Number(opening));
    const pockets = extra.pockets || [], protectedPocket = securityPocket();
    const assigned=hybridProjection ? (Hybrid?.read()?.pocketAllocations || {}) : {};
    return {today:now, months, opening: confirmed ? Core.totals(current).current : null,
      history:budget.monthlyData, reserves:pockets.map(p => ({...p, balance:Object.hasOwn(assigned,p.id)?assigned[p.id].free/100:p.balance, security:p.security || p === protectedPocket}))};
  }

  function totals(m = monthObj()) { return Core.totals(m); }

  function catTotals(m = monthObj(), onlyPaid = true) {
    const o = Object.create(null);
    (m.expenses || []).forEach(r => { if (onlyPaid && !r.paid) return; o[r.cat || 'autres'] = (o[r.cat || 'autres'] || 0) + num(r.amount); });
    return o;
  }

  function isAutoIncome(r) { return r?.paid === true; } // Compatibility helper: names never confirm receipt.

  /* Identité visuelle d'une dépense — ne renvoie JAMAIS de case vide.
     Priorité : 1) emoji personnalisé (ligne, sinon modèle) 2) logo de marque
     reconnu (brands.js) 3) emoji de catégorie 4) fallback générique. */
  const CAT_EMOJI = Object.assign(Object.create(null), {
    logement: '🏠', alimentation: '🛒', transport: '🚗', loisirs: '🎮', sante: '🩺',
    abonnements: '📺', assurances: '🛡️', credits: '🏦', enfants: '🧸', autres: '✨'
  });
  function templateOf(r) { return r && r.templateId ? (budget.recurringTemplates || []).find(t => t.id === r.templateId) : null; }
  function expenseBrandOf(name, cat) {
    const registry = window.ORION_MASTER_EXPENSE_ICONS;
    if (!registry) return brandOf(name, cat);
    return registry.identify(name) || {mark: CAT_EMOJI[cat] || '✨', cls:'brand-generic', label:null, suggestedCat:cat || 'autres', matched:false};
  }
  function identityOf(r) {
    const tpl = templateOf(r);
    const custom = (r && r.customEmoji) || (tpl && tpl.customEmoji) || '';
    if (custom) return { mark: custom, cls: 'brand-generic', label: null, custom: true };
    const br = expenseBrandOf(r.name, r.cat);
    if (br.matched) return br;
    return { mark: CAT_EMOJI[r.cat] || br.mark || '✨', cls: 'brand-generic', label: null };
  }

  function dueInfo(r) {
    if (r.paid) return { cls: 'paid', label: r.paidDate ? 'Payé ' + dateLabel(r.paidDate) : 'Payé' };
    const dl = daysUntilDate(r.dueDate);
    if (dl == null) return { cls: 'nodate', label: 'Sans date' };
    if (dl < 0) return { cls: 'late', label: 'En retard de ' + Math.abs(dl) + ' jour' + (Math.abs(dl) > 1 ? 's' : '') };
    if (dl === 0) return { cls: 'urgent', label: "Aujourd’hui" };
    if (dl === 1) return { cls: 'urgent', label: 'Demain' };
    if (dl <= 5) return { cls: 'soon', label: 'Dans ' + dl + ' jours' };
    return { cls: 'future', label: 'Dans ' + dl + ' jours' };
  }

  function birthdayNext(b) {
    if (!b.birthDate) return null;
    const d = new Date(b.birthDate + 'T12:00:00');
    const t = new Date(); t.setHours(0, 0, 0, 0);
    let next = new Date(t.getFullYear(), d.getMonth(), d.getDate());
    if (next < t) next = new Date(t.getFullYear() + 1, d.getMonth(), d.getDate());
    const age = next.getFullYear() - d.getFullYear();
    return { date: iso(next.getFullYear(), next.getMonth(), next.getDate()), days: Math.ceil((next - t) / 86400000), age };
  }

  // Dépenses liées aux anniversaires / événements : une seule source métier,
  // une occurrence financière automatiquement synchronisée dans monthlyData.
  function birthdayOccurrenceForYear(b, y) {
    if (!b || !b.birthDate) return null;
    const src = new Date(b.birthDate + 'T12:00:00');
    let d = src.getDate(), m = src.getMonth();
    // 29 février : si année non bissextile, on retient le 28 février.
    if (m === 1 && d === 29 && lastDayOfMonth(y, 1) === 28) d = 28;
    return iso(y, m, d);
  }

  function linkedCalendarDescriptor(type, src, occurrenceDate) {
    if (!src || !occurrenceDate) return null;
    const amount = type === 'birthday' ? num(src.budget) : num(src.amount);
    if (!(amount > 0)) return null;
    const emoji = src.emoji || (type === 'birthday' ? '🎂' : '🎉');
    const name = type === 'birthday' ? `Anniversaire · ${src.name || 'Sans nom'}` : (src.name || 'Événement');
    return {
      sourceType: type,
      sourceEventId: src.id,
      sourceOccurrenceDate: occurrenceDate,
      name, amount, cat: 'autres', dueDate: occurrenceDate,
      customEmoji: emoji, autoEventExpense: true
    };
  }

  function desiredCalendarExpensesForMonth(k) {
    const [y] = k.split('-').map(Number), out = [];
    (extra.birthdays || []).forEach(b => {
      const d = birthdayOccurrenceForYear(b, y);
      if (d && d.slice(0, 7) === k) { const x = linkedCalendarDescriptor('birthday', b, d); if (x) out.push(x); }
    });
    (extra.events || []).forEach(ev => {
      const d = ev.date || '';
      if (d.slice(0, 7) === k) { const x = linkedCalendarDescriptor('event', ev, d); if (x) out.push(x); }
    });
    return out;
  }

  function ensureCalendarExpensesForMonth(k, preview = null) {
    const mo = preview || budget.monthlyData[k] || (budget.monthlyData[k] = { income: [], expenses: [], savings: { amount: 0, paid: false, date: '' }, meta: {} });
    mo.expenses = Array.isArray(mo.expenses) ? mo.expenses : [];
    const desired = desiredCalendarExpensesForMonth(k);
    const wanted = new Map(desired.map(x => [`${x.sourceType}|${x.sourceEventId}|${x.sourceOccurrenceDate}`, x]));
    const seen = new Set(); let changed = false;
    const kept = [];
    mo.expenses.forEach(r => {
      if (!r || !r.autoEventExpense) { kept.push(r); return; }
      const id = `${r.sourceType}|${r.sourceEventId}|${r.sourceOccurrenceDate}`;
      const d = wanted.get(id);
      if (!d || seen.has(id)) {
        if (r.paid) {
          // Une dépense déjà réellement payée devient un historique normal : on ne détruit
          // jamais une sortie d'argent réelle si l'événement source est déplacé/supprimé.
          r.sourceArchived = true; r.autoEventExpense = false; kept.push(r);
        }
        changed = true; return;
      }
      seen.add(id);
      // Avant paiement, l'événement est l'autorité pour nom/date/montant/emoji.
      // Après paiement, le montant/date deviennent historiques et ne sont plus réécrits.
      const fields = r.paid ? ['name','cat','customEmoji','sourceType','sourceEventId','sourceOccurrenceDate','autoEventExpense'] : ['name','amount','cat','dueDate','customEmoji','sourceType','sourceEventId','sourceOccurrenceDate','autoEventExpense'];
      fields.forEach(f => { if (r[f] !== d[f]) { r[f] = d[f]; changed = true; } });
      kept.push(r);
    });
    desired.forEach(d => {
      const id = `${d.sourceType}|${d.sourceEventId}|${d.sourceOccurrenceDate}`;
      if (!seen.has(id)) { kept.push({ ...d, paid: false, paidDate: '', createdPeriod: k }); changed = true; }
    });
    if (changed) mo.expenses = kept;
    return changed;
  }

  function syncCalendarExpenses() {
    const keys = new Set(Object.keys(budget.monthlyData || {}));
    const cy = new Date().getFullYear();
    [cy - 1, cy, cy + 1, year].forEach(y => (extra.birthdays || []).forEach(b => {
      const d = birthdayOccurrenceForYear(b, y); if (d) keys.add(d.slice(0, 7));
    }));
    (extra.events || []).forEach(ev => { if ((ev.date || '').length >= 7) keys.add(ev.date.slice(0, 7)); });
    let changed = false; keys.forEach(k => { if (ensureCalendarExpensesForMonth(k)) changed = true; });
    if (changed) saveBudget();
  }

  function calendarSourceIdentity(r) {
    if (!r || !r.autoEventExpense) return identityOf(r || {});
    return { mark: r.customEmoji || (r.sourceType === 'birthday' ? '🎂' : '🎉'), cls: 'brand-generic', label: r.sourceType === 'birthday' ? 'Anniversaire' : 'Événement' };
  }

  function installmentItems(atKey = key()) {
    return (budget.recurringTemplates || [])
      .filter(t => t.kind === 'expense' && num(t.installments) > 0)
      .map(t => {
        const v=creditMap.get(t.id), detail=a31InstallmentDetail(t);
        const nextAmount=v?v.commitments.filter(d=>d.date.slice(0,7)===atKey).reduce((a,d)=>a+d.remainingCents,0)/100:
          (detail.uncertain?0:detail.items.filter(d=>!d.paid&&d.date.slice(0,7)===atKey).reduce((a,d)=>a+d.amount,0)/100);
        return {...t,paidCount:detail.paidCount,remainingCount:detail.uncertain?null:detail.total-detail.paidCount,
          remainingAmount:detail.uncertain?null:detail.remaining/100,currentIndex:-1,next:detail.next,uncertain:detail.uncertain,monthDue:nextAmount};
      })
      .filter(x => x.uncertain || (x.remainingCount > 0 && x.paidCount <= num(x.installments)));
  }

  function annualItems() {
    const map = new Map();
    (budget.recurringTemplates || []).filter(t => t.kind === 'expense' && num(t.installments) === 0 && t.freq !== 'once').forEach(t => {
      const interval = Math.max(1, num(t.interval) || 1);
      map.set(t.id, { id: t.id, name: t.name, monthly: num(t.amount) / interval, annual: (num(t.amount) * 12) / interval, cat: t.cat || 'autres' });
    });
    return [...map.values()].sort((a, b) => b.annual - a.annual);
  }

  function upcomingExpenses(atKey = key()) {
    const src = atKey === key() ? monthObj() : projectMonth(atKey);
    return (src.expenses || []).filter(r => !r.paid && r.dueDate).slice().sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }

  /* ---------------------------------------------------------------------
     3. PLANIFICATION MULTI-PÉRIODE & "MOIS CHARGÉ"
     ------------------------------------------------------------------- */
  function projectRange(days) {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + days * 86400000);
    const items = [];
    let cursorKey = `${start.getFullYear()}-${p2(start.getMonth() + 1)}`;
    const endKey = `${end.getFullYear()}-${p2(end.getMonth() + 1)}`;
    let guard = 0;
    while (cursorKey <= endKey && guard < 26) {
      const mo = cursorKey === key() ? monthObj(cursorKey) : projectMonth(cursorKey);
      (mo.expenses || []).forEach(r => { if (!(r.creditProjection&&r.paid) && r.dueDate && new Date(r.dueDate) >= start && new Date(r.dueDate) <= end) items.push(r.autoEventExpense ? { ...r, isBirthday: r.sourceType === 'birthday', isEvent: r.sourceType === 'event' } : r); });
      cursorKey = monthKeyAdd(cursorKey, 1);
      guard++;
    }
    // Les événements sans budget restent visibles dans l'horizon sans créer de dépense fictive.
    extra.birthdays.forEach(b => { const n = birthdayNext(b); if (n && n.days >= 0 && n.days <= days && num(b.budget) <= 0) items.push({ name: b.name, amount: 0, dueDate: n.date, isBirthday: true, emoji:b.emoji || '🎂' }); });
    (extra.events || []).forEach(ev => { const d=daysUntilDate(ev.date); if (d != null && d >= 0 && d <= days && num(ev.amount) <= 0) items.push({ name:ev.name, amount:0, dueDate:ev.date, isEvent:true, emoji:ev.emoji || '🎉' }); });
    return items.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
  }

  function monthlyAverageExpenses(excludeKey) {
    const keys = Object.keys(budget.monthlyData).filter(k => k !== excludeKey);
    const vals = keys.map(k => totals(budget.monthlyData[k]).tex).filter(v => v > 0);
    if (!vals.length) return totals().tex || 0;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  }

  function heavyMonthsAhead() {
    const out = [];
    let cursorKey = key();
    for (let i = 1; i <= 6; i++) {
      cursorKey = monthKeyAdd(cursorKey, 1);
      const mo = projectMonth(cursorKey);
      const planned = (mo.expenses || []).reduce((s, r) => s + num(r.amount), 0);
      const avg = monthlyAverageExpenses(cursorKey);
      if (avg > 0 && planned > avg * 1.25) {
        const [y, m] = cursorKey.split('-').map(Number);
        out.push({ key: cursorKey, label: ML[m - 1], planned, avg, pct: Math.round(((planned - avg) / avg) * 100) });
      }
    }
    return out;
  }

  /* ---------------------------------------------------------------------
     4. STRATÉGIE (investissement, point de bascule, point d'accélération)
     ------------------------------------------------------------------- */
  function projectCapital(years, capital, monthly, ratePct) {
    const mr = Math.pow(1 + num(ratePct) / 100, 1 / 12) - 1;
    let c = capital;
    for (let i = 0; i < years * 12; i++) c = c * (1 + mr) + monthly;
    return c;
  }

  function annualExpensesEstimate() {
    const keys = Object.keys(budget.monthlyData);
    const vals = keys.map(k => totals(budget.monthlyData[k]).pex).filter(v => v > 0);
    if (vals.length >= 3) return (vals.reduce((a, b) => a + b, 0) / vals.length) * 12;
    return (totals().tex || 0) * 12;
  }

  function strategyCalc(rateOverride = null) {
    const s = extra.strategy || {};
    const capital = Math.max(0, num(s.capital));
    const monthly = Math.max(0, num(s.monthly));
    const rate = rateOverride != null ? rateOverride : Math.max(0, num(s.rate));
    const horizon = Math.max(5, num(s.horizon) || 20);
    const engine = financeEngine(capital, monthly, rate, horizon);
    const gain = capital * (rate / 100);
    const progress = engine.annual > 0 ? Math.min(999, (gain / engine.annual) * 100) : 0;
    const target = rate > 0 ? engine.annual / (rate / 100) : 0;
    const target2 = rate > 0 ? (engine.annual * 2) / (rate / 100) : 0;
    const annualExp = annualExpensesEstimate();
    const libertyPct = annualExp > 0 ? Math.round((gain / annualExp) * 100) : 0;
    return {
      capital, monthly, rate, horizon, annual: engine.annual, target, target2, gain, progress,
      basculeMonths: engine.basculeMonth, accelMonths: engine.accelMonth,
      dailyGain: gain / 365, monthlyGain: gain / 12,
      libertyPct, annualExpenses: annualExp, engine
    };
  }

  function monthsToText(m) { if (m == null) return 'Horizon non calculable'; const y = Math.floor(m / 12), mm = m % 12; if (y <= 0) return `${mm} mois`; if (mm === 0) return `${y} an${y > 1 ? 's' : ''}`; return `${y} an${y > 1 ? 's' : ''} et ${mm} mois`; }
  function monthsToDate(m) { if (m == null) return '—'; const d = new Date(); d.setMonth(d.getMonth() + m); return d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); }

  /* ---------------------------------------------------------------------
     4bis. MOTEUR FINANCIER UNIFIÉ (Ma stratégie)
     ------------------------------------------------------------------- -
     Convention de calcul (identique partout dans l'écran Ma stratégie) :
     - le taux mensuel est dérivé du taux annuel par composition :
         mr = (1 + tauxAnnuel)^(1/12) - 1
     - à chaque mois : le capital du mois précédent produit son rendement,
       PUIS le versement mensuel est ajouté en fin de mois (il ne produit
       donc des intérêts qu'à partir du mois suivant) :
         capital(m) = capital(m-1) * (1 + mr) + versementMensuel
     - "versements cumulés" = somme des versements déjà effectués (hors
       capital initial) ; "intérêts cumulés" = capital(m) - capital(0) -
       versements cumulés(m).
     Ce même moteur alimente : les jauges, le graphique d'évolution, les
     scénarios, la simulation « Et si ? » et le tableau des repères — pour
     ne jamais obtenir de résultats contradictoires entre les cartes.
     ------------------------------------------------------------------- */
  function financeEngine(capital0, monthly, ratePct, horizonYears) {
    capital0 = Math.max(0, num(capital0));
    monthly = Math.max(0, num(monthly));
    const rate = Math.max(0, num(ratePct)) / 100;
    const mr = Math.pow(1 + rate, 1 / 12) - 1;
    const annual = monthly * 12;
    const horizonMonths = Math.max(12, Math.round(num(horizonYears) || 20) * 12);
    const searchCap = Math.max(horizonMonths, 1200); // recherche du point de bascule/accélération au-delà de l'horizon affiché si besoin (jusqu'à 100 ans)
    let c = capital0, versements = 0;
    let basculeMonth = null, accelMonth = null;
    const points = [{ month: 0, year: 0, capital: c, versements: 0, interets: 0 }];
    for (let m = 1; m <= searchCap; m++) {
      c = c * (1 + mr) + monthly;
      versements += monthly;
      const interets = c - capital0 - versements;
      const gain = c * rate;
      if (basculeMonth == null && annual > 0 && gain >= annual) basculeMonth = m;
      if (accelMonth == null && annual > 0 && gain >= annual * 2) accelMonth = m;
      if (m <= horizonMonths) points.push({ month: m, year: m / 12, capital: c, versements, interets });
      if (m >= horizonMonths && basculeMonth != null && accelMonth != null) break;
    }
    const last = points[points.length - 1];
    return {
      capital0, monthly, ratePct: num(ratePct), rate, annual, horizonYears: horizonMonths / 12,
      points, basculeMonth, accelMonth,
      finalCapital: last.capital, finalVersements: last.versements, finalInterets: last.interets
    };
  }

  function pointAtYear(engine, y) {
    const targetMonth = Math.round(y * 12);
    let best = engine.points[0];
    for (const p of engine.points) { if (Math.abs(p.month - targetMonth) < Math.abs(best.month - targetMonth)) best = p; }
    return best;
  }

  function snapshotYears(horizonYears) {
    const h = Math.max(5, Math.round(horizonYears));
    const step = h <= 12 ? 2 : 5;
    const ys = [0];
    for (let y = step; y < h; y += step) ys.push(y);
    ys.push(h);
    return ys;
  }

  const SCENARIOS = [
    { key: 'prudent', label: 'Prudent', rate: 5, color: '#e8892c' },
    { key: 'central', label: 'Central', rate: 7, color: '#20ad6f' },
    { key: 'dynamique', label: 'Dynamique', rate: 10, color: '#2f6fe4' }
  ];

  /* ---------------------------------------------------------------------
     4ter. GRAPHIQUES SVG (sans dépendance externe) + jauges
     ------------------------------------------------------------------- */
  const CHART_W = 640, CHART_H = 220, CHART_PAD_L = 54, CHART_PAD_R = 14, CHART_PAD_T = 14, CHART_PAD_B = 26;
  function lineChartSVG(id, series, opts = {}) {
    const W = opts.width || CHART_W, H = opts.height || CHART_H, PAD_L = CHART_PAD_L, PAD_B = CHART_PAD_B, PAD_T = CHART_PAD_T, PAD_R = CHART_PAD_R;
    const allX = series[0]?.data.map(p => p.x) || [0, 1];
    const allY = series.flatMap(s => s.data.map(p => p.y));
    const maxX = Math.max(...allX, 1);
    const maxY = Math.max(...allY, 1) * 1.08;
    const minY = Math.min(0, ...allY);
    const sx = x => PAD_L + (x / maxX) * (W - PAD_L - PAD_R);
    const sy = y => (H - PAD_B) - ((y - minY) / (maxY - minY || 1)) * (H - PAD_B - PAD_T);
    const gridY = [0, 0.25, 0.5, 0.75, 1].map(f => minY + f * (maxY - minY));
    const grid = gridY.map(v => `<line x1="${PAD_L}" x2="${W - PAD_R}" y1="${sy(v).toFixed(1)}" y2="${sy(v).toFixed(1)}" class="chart-grid"/><text x="${PAD_L - 8}" y="${(sy(v) + 3).toFixed(1)}" class="chart-axis" text-anchor="end">${eurShort(v)}</text>`).join('');
    const xTicksCount = Math.min(6, Math.max(2, Math.round(maxX)));
    const xTicks = Array.from({ length: xTicksCount + 1 }, (_, i) => Math.round((i * maxX) / xTicksCount));
    const xLabels = xTicks.map(xv => `<text x="${sx(xv).toFixed(1)}" y="${H - 6}" class="chart-axis" text-anchor="middle">${new Date().getFullYear() + xv}</text>`).join('');
    const paths = series.map(s => {
      const d = s.data.map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`).join(' ');
      return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.75" stroke-dasharray="${s.dash || ''}" stroke-linecap="round" stroke-linejoin="round"/>`;
    }).join('');
    const markers = (opts.markers || []).map(mk => `<g><line x1="${sx(mk.x).toFixed(1)}" x2="${sx(mk.x).toFixed(1)}" y1="${PAD_T}" y2="${H - PAD_B}" class="chart-marker-line"/><circle cx="${sx(mk.x).toFixed(1)}" cy="${sy(mk.y).toFixed(1)}" r="4.5" fill="${mk.color || '#20ad6f'}" stroke="#fff" stroke-width="2"/></g>`).join('');
    return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg" id="${id}" data-maxx="${maxX}" data-minx="0" preserveAspectRatio="none">
      ${grid}${markers}${paths}
      <g class="chart-hover" id="${id}-hover" style="display:none"><line x1="0" x2="0" y1="${PAD_T}" y2="${H - PAD_B}" class="chart-hover-line"/></g>
      ${xLabels}
    </svg>`;
  }

  function eurShort(v) {
    const a = Math.abs(v);
    if (a >= 1000) return Math.round(v / 1000) + 'k €';
    return Math.round(v) + ' €';
  }

  function semiGauge(pct, color, big, small) {
    const clamped = Math.max(0, Math.min(100, pct));
    return `<div class="gauge">
      <div class="gauge-fill" style="--pct:${clamped};--gcolor:${color}"></div>
      <div class="gauge-center"><b>${big}</b><small>${small}</small></div>
    </div>`;
  }

  /* ---------------------------------------------------------------------
     5. "ET SI ?" — simulateur réutilisable
     ------------------------------------------------------------------- */
  function whatIf(monthlyDelta) {
    const s = extra.strategy || {};
    const rate = Math.max(0, num(s.rate));
    const fiveYearInvested = projectCapital(5, 0, monthlyDelta, rate);
    return {
      monthly: monthlyDelta,
      annual: monthlyDelta * 12,
      fiveYears: monthlyDelta * 60,
      investedFiveYears: fiveYearInvested,
      rate
    };
  }

  /* ---------------------------------------------------------------------
     6. POCHES D'ÉPARGNE
     ------------------------------------------------------------------- */
  function pocketsTotal() { return extra.pockets.reduce((s, p) => s + num(p.balance), 0); }
  function securityPocket() { return extra.pockets.find(p => p.security) || extra.pockets[0]; }
  function essentialMonthlyExpenses() {
    const cur = catTotals(monthObj(), false);
    return ESSENTIAL_CATS.reduce((s, c) => s + num(cur[c]), 0) || (totals().tex * 0.6);
  }
  function coverageMonths() { const ess = essentialMonthlyExpenses(); const sec = securityPocket(); return ess > 0 ? num(sec?.balance) / ess : 0; }

  /* ---------------------------------------------------------------------
     7. OBJECTIFS
     ------------------------------------------------------------------- */
  function goalMonthlyNeeded(g) {
    if (!g.targetDate) return null;
    const m = Math.max(1, monthsBetween(today(), g.targetDate));
    const remain = Math.max(0, num(g.target) - num(g.current));
    return remain / m;
  }
  function goalMonthsLeft(g) { if (!g.targetDate) return null; return Math.max(0, monthsBetween(today(), g.targetDate)); }

  /* ---------------------------------------------------------------------
     8. INTELLIGENCE LOCALE — alertes contextuelles
     ------------------------------------------------------------------- */
  function insights() {
    const out = [];
    const t = totals();
    const up = upcomingExpenses();
    const avg = monthlyAverageExpenses(key());

    // Grosse dépense bientôt
    const big = up.find(r => { const d = daysUntilDate(r.dueDate); return d != null && d <= 7 && num(r.amount) > Math.max(80, avg * 0.15); });
    if (big) out.push({ icon: '⚠️', level: 'warn', text: `Grosse dépense à venir : ${esc(big.name)} (${eur(big.amount)}) dans ${daysUntilDate(big.dueDate)} jour(s).` });

    // Mois chargé
    const heavy = heavyMonthsAhead();
    if (heavy.length) out.push({ icon: '📅', level: 'warn', text: `${heavy[0].label} sera un mois chargé : ${eur(heavy[0].planned)} prévus (+${heavy[0].pct}% vs moyenne).` });

    // Dépenses récurrentes en hausse
    (budget.recurringTemplates || []).filter(t => t.kind === 'expense' && !t.installments).forEach(tpl => {
      const hist = Object.keys(budget.monthlyData).filter(k => k < key()).sort().slice(-4);
      const amounts = hist.map(k => (budget.monthlyData[k].expenses || []).find(r => r.templateId === tpl.id)).filter(Boolean).map(r => num(r.amount));
      if (amounts.length >= 2) {
        const prevAvg = amounts.slice(0, -1).reduce((a, b) => a + b, 0) / Math.max(1, amounts.length - 1);
        const last = amounts[amounts.length - 1];
        if (prevAvg > 0 && last > prevAvg * 1.15) out.push({ icon: '📈', level: 'info', text: `${esc(tpl.name)} a augmenté (${eur(last)} vs ${eur(prevAvg)} en moyenne).` });
      }
    });

    // Abonnements coûteux à l'année
    annualItems().filter(a => CATS[a.cat] === CATS.abonnements ? true : a.cat === 'abonnements').forEach(a => { if (a.annual > 150) out.push({ icon: '💳', level: 'info', text: `${esc(a.name)} coûte ${eur(a.annual)}/an.` }); });

    // Échéancier qui se termine ce mois-ci
    installmentItems().forEach(i => { if (i.remainingCount === 0 && i.currentIndex === num(i.installments) - 1) out.push({ icon: '✅', level: 'good', text: `${esc(i.name)} : dernière échéance ce mois-ci, ${eur(i.amount)}/mois libérés le mois prochain.` }); });

    // Objectifs en avance / retard
    goals.forEach(g => {
      if (!g.targetDate || !g.createdAt) return;
      const totalSpan = Math.max(1, monthsBetween(g.createdAt, g.targetDate));
      const elapsed = Math.max(0, monthsBetween(g.createdAt, today()));
      const expectedPct = Math.min(100, (elapsed / totalSpan) * 100);
      const actualPct = num(g.target) ? Math.min(100, (num(g.current) / num(g.target)) * 100) : 0;
      if (actualPct - expectedPct > 12) out.push({ icon: '🚀', level: 'good', text: `Objectif « ${esc(g.n)} » en avance sur ton rythme.` });
      else if (expectedPct - actualPct > 12) out.push({ icon: '⏳', level: 'warn', text: `Objectif « ${esc(g.n)} » prend du retard.` });
    });

    // Épargne anormalement faible
    if (avg > 0) {
      const savHist = Object.keys(budget.monthlyData).filter(k => k < key()).sort().slice(-3).map(k => num(budget.monthlyData[k]?.savings?.amount));
      const savAvg = savHist.length ? savHist.reduce((a, b) => a + b, 0) / savHist.length : 0;
      if (savAvg > 0 && t.sav < savAvg * 0.5) out.push({ icon: '🐷', level: 'warn', text: `Épargne du mois nettement plus basse que d'habitude (${eur(t.sav)} vs ${eur(savAvg)} en moyenne).` });
    }

    // Charges fixes trop importantes
    const fixed = (monthObj().expenses || []).filter(r => r.recurring || r.templateId).reduce((s, r) => s + num(r.amount), 0);
    if (t.pin && fixed / t.pin > 0.55) out.push({ icon: '🏠', level: 'warn', text: `Tes charges fixes représentent ${Math.round((fixed / t.pin) * 100)}% de tes revenus reçus.` });

    // Anniversaire proche
    const bd = extra.birthdays.map(b => ({ b, n: birthdayNext(b) })).filter(x => x.n && x.n.days <= 14).sort((a, b) => a.n.days - b.n.days)[0];
    if (bd) out.push({ icon: '🎂', level: 'info', text: `${esc(bd.b.name)} : anniversaire dans ${bd.n.days} jour(s), prévoir ${eur(bd.b.budget)}.` });

    // Dépense annuelle à anticiper
    const nextAnnual = annualItems().find(a => a.annual > 100);
    if (nextAnnual && !out.some(i => i.text.includes(nextAnnual.name))) out.push({ icon: '🗓️', level: 'info', text: `Pense à provisionner ${eur(nextAnnual.monthly)}/mois pour ${esc(nextAnnual.name)} (${eur(nextAnnual.annual)}/an).` });

    return out.slice(0, 6);
  }

  /* ---------------------------------------------------------------------
     9. RENDU — en-tête, navigation
     ------------------------------------------------------------------- */
  let releasePickerYear;
  const releaseMonthOrdin=(y,m)=>y*12+m;
  function releasePeriod(y,m,d=null){
    if(!hybridReadOnly||!Number.isInteger(y)||y<1900||y>2200||!Number.isInteger(m)||m<0||m>11)return;
    const now=new Date();
    year=y;month=m;planDay=d??(now.getFullYear()===y&&now.getMonth()===m?now.getDate():1);render();
  }
  function releaseCurrent(){
    const n=new Date();closeSheet();
    releasePeriod(n.getFullYear(),n.getMonth(),n.getDate());
  }
  function releaseShift(delta){
    const n=releaseMonthOrdin(year,month)+delta,y=Math.floor(n/12);
    releasePeriod(y,n-y*12);
  }
  function releasePeriodPicker(y,focus){
    if(!hybridReadOnly||!Number.isInteger(y)||y<1900||y>2200)return;
    releasePickerYear=y;
    const n=new Date();
    openSheet('Choisir un mois',`<div class="rm-period-year"><button type="button" data-rm-period-year="-1" aria-label="Année précédente" ${y===1900?'disabled':''}>‹</button><b aria-live="polite">${y}</b><button type="button" data-rm-period-year="1" aria-label="Année suivante" ${y===2200?'disabled':''}>›</button></div>
      <div class="rm-period-months">${ML.map((label,m)=>`<button type="button" data-rm-period-month="${m}" aria-pressed="${y===year&&m===month}">${label}<small>${y===n.getFullYear()&&m===n.getMonth()?'Mois en cours':y}</small></button>`).join('')}</div><button class="action" type="button" data-rm-period-today>Revenir au mois en cours</button>`);
    if(focus)requestAnimationFrame(()=>{const t=$('[data-rm-period-year="'+focus+'"]');if(t&&!t.disabled)t.focus();});
  }
  function setTitle(t,showPeriod=true){
    $('#title').textContent=t;
    const wrap=$('#rmPeriod'), prev=$('[data-rm-period-shift="-1"]'), next=$('[data-rm-period-shift="1"]'), status=$('#rmPeriodStatus');
    wrap.hidden=!showPeriod;prev.hidden=next.hidden=status.hidden=!hybridReadOnly;
    const n=new Date(),delta=releaseMonthOrdin(year,month)-releaseMonthOrdin(n.getFullYear(),n.getMonth());
    status.textContent=delta===0?'Mois en cours':delta>0?'Mois à venir':'Mois passé';
    status.dataset.kind=delta===0?'now':delta>0?'future':'past';
    prev.disabled=year===1900&&month===0;next.disabled=year===2200&&month===11;
    $('#periodBtn').textContent=`${ML[month]} ${year}⌄`;
  }
  function navActive() { $$('#nav button').forEach(b => b.classList.toggle('active', b.dataset.page === page)); }
  function updateBadge() { const c = upcomingExpenses().filter(r => { const d = daysUntilDate(r.dueDate); return d != null && d >= 0 && d <= 7; }).length; $('#bellBadge').hidden = !c; $('#bellBadge').textContent = c; }

  function render() {
    monthObj();
    navActive();
    $('#app').classList.toggle('strategy-wide', page === 'strategy');
    const fn = {
      home: renderHome, transactions: renderTransactions, planning: renderPlanning, analysis: renderAnalysis,
      savings: renderSavings, goals: renderGoals, strategy: renderStrategy, plus: renderPlus,
      birthdays: renderBirthdays, installments: renderInstallments, annual: renderAnnual, exchanges: renderExchanges,
      backups: renderBackups
    }[page] || renderHome;
    fn();
    window.ORION_MASTER_OVERVIEW?.mount($('#view'), page, {
      monthly:()=>{const m=budget.monthlyData[key()]||{};const opening=m.meta?.openingBalance;
        return {totals:Core.totals(m),confirmed:m.meta?.balanceConfirmed===true&&(typeof opening==='number'||(typeof opening==='string'&&opening.trim()!==''))&&Number.isFinite(Number(opening)),
          realized:m.savings?.paid===true?num(m.savings.amount):null,categories:catTotals(m,false),categoryNames:CATS};},
      planning:bilanV73,
      savings:()=>{const st=svStatus(key());return {total:pocketsTotal(),monthly:st.validated?st.realized:null,pockets:extra.pockets||[]};},
      goals:()=>{const active=goals.filter(g=>!g.archived);return {...a33GoalFunding(active),count:active.length};}
    });
    if (['home','transactions','planning','analysis','savings','goals'].includes(page)) rc4ShowPlan($('#view'));
    if (page === 'analysis') {
      const view=$('#view');
      const annual=document.createElement('div');
      annual.id='orionAnalyseAnnuelle';
      annual.append(...view.children);
      const bilan=document.createElement('div');
      bilan.id='orionAnalyseBilan';
      const controls=document.createElement('div');
      controls.className='op-analysis-switch';
      controls.setAttribute('role','group');
      controls.setAttribute('aria-label','Explorer mon budget');
      const modes=[['annual','Analyse annuelle',annual],['bilan','Bilan intelligent',bilan]];
      let mounted=false;
      function openAnalysisMode(id, scroll) {
        analysisView=id;
        if(id==='bilan'&&!mounted){
          mounted=true;
          const automatic=securityPocket();
          const ess=Object.entries(catTotals(budget.monthlyData[actualMonthKey()] || {},false)).reduce((sum,[k,v])=>ESSENTIAL_CATS.includes(k)?sum+v:sum,0);
          window.ORION_BILAN_V73?.mount(bilan,bilanV73,CATS,{
            reserve:automatic?.security===true ? automatic.balance : null,
            targetMonths:extra.coverageTargetMonths,
            essentials:ess,
            plans:releasePlan?.releases || [],
            appendPlan:node=>rc4ShowPlan(node,true)
          });
        }
        for(const [mode,,panel] of modes){
          panel.hidden=mode!==id;
          controls.querySelector('[data-analysis-mode='+mode+']')?.setAttribute('aria-pressed',String(mode===id));
        }
        if(scroll)window.scrollTo(0,0);
      }
      for (const [id, label, panel] of modes) {
        const button=document.createElement('button');
        button.type='button';
        button.textContent=label;
        button.dataset.analysisMode=id;
        button.setAttribute('aria-controls',panel.id);
        button.addEventListener('click',()=>openAnalysisMode(id,true));
        controls.append(button);
      }
      bilan.addEventListener('orion-open-bilan',()=>openAnalysisMode('bilan',true));
      view.append(controls,annual,bilan);
      openAnalysisMode(analysisView,false);
    }
    updateBadge();
    // Navigating to a different screen must start at the top: without this, a scroll position
    // inherited from a longer previous page can land mid-content under the sticky header,
    // making the new screen's top elements unreachable/unclickable until the user scrolls.
    if (page !== lastRenderedPage) {
      window.scrollTo(0, 0);
      lastRenderedPage = page;
    }
    $('#view').classList.remove('fade-in'); void $('#view').offsetWidth; $('#view').classList.add('fade-in');
  }

  function freqLabel(t) {
    if (!t) return 'Ponctuelle';
    if (num(t.installments) > 0) return `Échéancier · ${t.installments} fois`;
    if (t.freq === 'once') return 'Ponctuelle';
    const i = Math.max(1, num(t.interval) || 1);
    return i === 1 ? 'Mensuelle' : i === 3 ? 'Trimestrielle' : i === 6 ? 'Semestrielle' : i === 12 ? 'Annuelle' : `Tous les ${i} mois`;
  }

  function rowTx(r, type, idx) {
    if(r.creditProjection)return `<div class="row"><button class="ghost row-main" data-rc2-credit="${esc(r.templateId)}"><b>${esc(r.name)}</b><small>${esc(r.dueDate)} · Journal du crédit</small></button><b>${r.amount<0?'+':r.paid?'−':''}${eur(Math.abs(r.amount))}</b></div>`;
    const done = r.paid || isAutoIncome(r);
    const info = type === 'expense' ? dueInfo(r) : { cls: done ? 'paid' : 'future', label: done ? 'Reçu' : 'En attente' };
    const br = type==='expense' ? identityOf(r) : brandOf(r.name, r.cat);
    const tpl = r.templateId ? (budget.recurringTemplates || []).find(t => t.id === r.templateId) : null;
    return `<div class="row tx-row ${done ? 'done' : ''}">
      <button class="tx-check ${info.cls}" data-toggle="${type}" data-index="${idx}" aria-label="${done ? 'Marquer comme non payé' : 'Marquer comme payé'}">${done ? '✓' : ''}</button>
      <div class="brandmark ${br.cls}" title="${esc(br.label || CATS[r.cat] || 'Autres')}">${esc(br.mark)}</div>
      <div class="row-main clickable" data-edit-tx="${type}" data-index="${idx}">
        <b>${esc(r.name || 'Sans libellé')}</b>
        <small>${type === 'income' ? 'Revenu' : esc(CATS[r.cat] || 'Autres')} · ${info.label}${r.dueDate ? ' · ' + dateLabel(r.dueDate) : ''}</small>
        ${type === 'expense' ? `<span class="freq-badge">${freqLabel(tpl)}</span>` : ''}
      </div>
      <div class="amt clickable" data-edit-tx="${type}" data-index="${idx}">${type === 'income' ? '+' : '-'}${eur(r.amount)}</div>
    </div>`;
  }

  function insightsBlock(list = insights()) {
    if (!list.length) return '';
    return `<section class="card insights-card"><div class="sec-head"><h2>Ce que Budget Orion remarque</h2></div>${list.map(i => `<div class="insight-row lvl-${i.level}"><span class="insight-ic">${i.icon}</span><span>${i.text}</span></div>`).join('')}</section>`;
  }

  /* ---------------------------------------------------------------------
     10. ÉCRANS
     ------------------------------------------------------------------- */
  /* ---- Accueil : helpers dédiés (lecture seule sur les données centrales) ---- */
  function daysLeftInSelectedMonth() {
    const last = lastDayOfMonth(year, month);
    const now = new Date();
    if (now.getFullYear() === year && now.getMonth() === month) return Math.max(0, last - now.getDate());
    const firstSel = new Date(year, month, 1);
    const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return firstSel > todayMid ? last : 0; // mois futur : mois entier ; mois passé : 0
  }
  function homeEventColor(days, isBirthday) {
    if (isBirthday) return 'pink';
    if (days == null) return 'green';
    if (days <= 0) return 'red';
    if (days <= 3) return 'orange';
    return 'green';
  }
  function homeWhenLabel(days, isBirthday) {
    if (days == null) return isBirthday ? 'À venir' : 'Sans date';
    if (days < 0) return `En retard de ${-days} j`;
    if (days === 0) return "Aujourd'hui";
    if (days === 1) return 'Demain';
    return `Dans ${days} jours`;
  }
  function homeTimelineEvents() {
    const mo = monthObj();
    const list = [];
    (mo.expenses || []).forEach((r, idx) => { if (!r.paid && r.dueDate && !r.autoEventExpense) list.push({ kind: 'expense', name: r.name, cat: r.cat, amount: num(r.amount), date: r.dueDate, days: daysUntilDate(r.dueDate), idx, ref:r }); });
    extra.birthdays.forEach((b, i) => { const n = birthdayNext(b); if (n && n.days >= 0 && n.days <= 45) list.push({ kind: 'birthday', name: b.name, amount: num(b.budget), date: n.date, days: n.days, i, age: n.age, emoji:b.emoji || '🎂' }); });
    (extra.events || []).forEach((ev, i) => { const d = daysUntilDate(ev.date); if (d != null && d >= 0 && d <= 45) list.push({ kind:'event', name:ev.name, amount:num(ev.amount), date:ev.date, days:d, i, emoji:ev.emoji || '🎉' }); });
    list.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    return list.slice(0, 4);
  }
  const KEY_NOTIFIED = 'orion_notified_v1';
  function notificationSettings() {
    extra.notifications = (extra.notifications && typeof extra.notifications === 'object') ? extra.notifications : { enabled:false, leadDays:[2,1] };
    if (!Array.isArray(extra.notifications.leadDays) || !extra.notifications.leadDays.length) extra.notifications.leadDays = [2,1];
    return extra.notifications;
  }
  function actualMonthKey() { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth()+1)}`; }
  function notificationExpenses({previewOnly = false} = {}) {
    const set = notificationSettings(), leads = new Set(set.leadDays.map(Number));
    const now = new Date(); now.setHours(0,0,0,0);
    const out = [];
    for (let add=0; add<=1; add++) {
      const k = monthKeyAdd(actualMonthKey(), add);
      const mo = budget.monthlyData[k] || null;
      let src;
      if (previewOnly) {
        const planned = projectMonth(k);
        src = mo ? { ...planned, expenses: planned.expenses.map(r => r ? { ...r } : r) } : planned;
        if (mo) ensureCalendarExpensesForMonth(k, src);
      } else {
        if (mo) { generateTemplates(k); ensureCalendarExpensesForMonth(k); }
        src = budget.monthlyData[k] || projectMonth(k);
      }
      (src.expenses || []).forEach((r, idx) => {
        if (r.paid || !r.dueDate) return;
        const days = daysUntilDate(r.dueDate);
        if (leads.has(days)) out.push({ r, idx, key:k, days });
      });
    }
    return out.sort((a,b) => a.r.dueDate.localeCompare(b.r.dueDate) || num(b.r.amount)-num(a.r.amount));
  }
  function estimateBalanceAfterExpense(item) {
    const k0 = actualMonthKey();
    const mo0 = budget.monthlyData[k0] || {income:[],expenses:[]};
    const t0 = totals(mo0);
    let bal = t0.current;
    const target = item.r.dueDate;
    // Déduit les prélèvements encore dus jusqu'à cette date, y compris celui visé.
    [k0, monthKeyAdd(k0,1)].forEach(k => {
      const mo = budget.monthlyData[k] || projectMonth(k);
      (mo.expenses || []).forEach(r => { if (!r.paid && r.dueDate && r.dueDate <= target && r.dueDate >= today()) bal -= num(r.amount); });
      (mo.income || []).forEach(r => { if ((k !== k0 || !r.paid) && r.dueDate && r.dueDate <= target && r.dueDate >= today()) bal += num(r.amount); });
    });
    return bal;
  }
  function notificationMessage(item) {
    const when = item.days === 1 ? 'demain' : `dans ${item.days} jours`;
    const bal = estimateBalanceAfterExpense(item);
    const suffix = Number.isFinite(bal) ? ` Solde estimé après les prélèvements prévus : ${eur(bal)}.` : '';
    return `${item.r.name || 'Dépense'} de ${eur(item.r.amount)} prévu ${when}.${suffix}`;
  }
  function oldNotificationId(item) {
    return `${item.r.templateId || item.r.sourceEventId || item.r.name}|${item.r.dueDate}|${item.days}`;
  }
  function notificationId(item) {
    const {r,key,idx,days}=item;
    const identity=r.templateId?['recurrence',r.templateId]:
      r.sourceEventId?['calendrier',r.sourceType||'',r.sourceEventId,r.sourceOccurrenceDate||r.dueDate]:
      r.id?['operation',r.id]:['ancienne-ligne',key,idx];
    return 'rc1:'+JSON.stringify([...identity,r.dueDate,days]);
  }
  function readNotified() { const x = safeParse(localStorage.getItem(KEY_NOTIFIED), {}); return x && typeof x === 'object' ? x : {}; }
  function cleanupNotified(map) { const lim = Date.now()-45*86400000; Object.keys(map).forEach(k => { if (num(map[k]) < lim) delete map[k]; }); return map; }
  async function browserNotify(title, body, tag) {
    try {
      if (!('Notification' in window) || Notification.permission !== 'granted') return false;
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.ready.catch(()=>null);
        if (reg) { await reg.showNotification(title, { body, tag, icon:'./icons/orion-icon.svg', badge:'./icons/orion-icon.svg', data:{url:'./'} }); return true; }
      }
      new Notification(title, { body, tag }); return true;
    } catch (_) { return false; }
  }
  async function maybeNotifyUpcomingExpenses(force=false) {
    if(window.ORION_NATIVE?.isNative){try{await window.ORION_NATIVE.syncReminders();}catch{actionError(Error('Les rappels n’ont pas pu être programmés. Vérifie les autorisations et réessaie.'));}return;}
    const set = notificationSettings(); if (!set.enabled) return;
    const map = cleanupNotified(readNotified()); let changed=false;
    const items=notificationExpenses(), groups=new Map();
    for (const item of items) {
      const oldId=oldNotificationId(item), id=notificationId(item);
      if (!groups.has(oldId)) groups.set(oldId,{count:0,ids:new Set()});
      groups.get(oldId).count++; groups.get(oldId).ids.add(id);
    }
    const bridgeKey=oldId=>'rc1-retour:'+JSON.stringify(oldId);
    const hasBridge=oldId=>Object.hasOwn(map,bridgeKey(oldId))&&map[bridgeKey(oldId)]===map[oldId];
    for (const item of items) {
      const id=notificationId(item), oldId=oldNotificationId(item);
      const oldSent=groups.get(oldId).count===1&&Object.hasOwn(map,oldId)&&!hasBridge(oldId);
      if (!force && (Object.hasOwn(map,id)||oldSent)) continue;
      const ok = await browserNotify('Budget Orion · Dépense à venir', notificationMessage(item), id);
      if (ok) { map[id]=Date.now(); changed=true; }
    }
    // A2 only understands the old key. Create it after every distinct A3
    // reminder in the group is recorded. A3 must never treat it as evidence
    // that a new reminder sharing the old key has already been sent.
    for (const [oldId,{ids}] of groups) {
      const shadow=bridgeKey(oldId);
      if (Object.hasOwn(map,oldId)&&!hasBridge(oldId)) continue;
      let first=Infinity;
      for (const id of ids) {
        if (!Object.hasOwn(map,id)||!Number.isFinite(map[id])||map[id]<=0) { first=0; break; }
        first=Math.min(first,map[id]);
      }
      if (first>0&&Number.isFinite(first)) {
        if (map[oldId]!==first||!hasBridge(oldId)) { map[oldId]=first; map[shadow]=first; changed=true; }
      } else if (hasBridge(oldId)) {
        delete map[oldId]; delete map[shadow]; changed=true;
      }
    }
    if (changed) try { localStorage.setItem(KEY_NOTIFIED, JSON.stringify(map)); } catch {}
  }
  async function enableNotifications() {
    if(window.ORION_NATIVE?.isNative){const ok=await window.ORION_NATIVE.enableReminders();notificationSettings().enabled=ok;saveExtra();afterCommit(()=>{window.ORION_NATIVE.syncReminders().catch(()=>actionError(Error('Programmation des rappels indisponible.')));toast(ok?'Rappels locaux autorisés':'Autorisation refusée : les alertes restent visibles dans Orion');});return ok;}
    if (!('Notification' in window)) { toast('Notifications non prises en charge par ce navigateur'); return false; }
    let perm = Notification.permission;
    if (perm === 'default') { try { perm = await Notification.requestPermission(); } catch (_) {} }
    const ok = perm === 'granted'; notificationSettings().enabled = ok; saveExtra();
    toast(ok ? '🔔 Alertes activées' : 'Notifications refusées dans le navigateur');
    if (ok) maybeNotifyUpcomingExpenses(true);
    return ok;
  }
  function notificationCenter() {
    const list = notificationExpenses({previewOnly:true});
    const perm = window.ORION_NATIVE?.isNative?(notificationSettings().enabled?'granted':'default'):('Notification' in window)?Notification.permission:'unsupported';
    openSheet('🔔 Alertes de dépenses', `<div class="insight">${window.ORION_NATIVE?.isNative?'Autorise les rappels locaux pour les échéances à venir. Le téléphone peut retarder ou masquer les alertes selon ses réglages.':'Les alertes web sont vérifiées à l’ouverture et au retour dans Orion. Elles ne sont pas garanties quand l’application est fermée.'}</div>
      <section class="card list">${list.length ? list.map(x => { const id=identityOf(x.r); return `<div class="row"><div class="brandmark ${id.cls}">${esc(id.mark)}</div><div class="row-main"><b>${esc(x.r.name)}</b><small>${x.days===1?'Demain':'Dans '+x.days+' jours'} · ${dateLabel(x.r.dueDate)}</small></div><b>-${eur(x.r.amount)}</b></div>`; }).join('') : '<div class="empty">Aucune dépense à notifier dans les 2 prochains jours.</div>'}</section>
      <button class="action" type="button" data-enable-notifications>${perm==='granted' && notificationSettings().enabled ? '✓ Notifications activées' : 'Activer les notifications'}</button>
      ${notificationSettings().enabled ? '<button class="ghost" type="button" data-test-notifications>Tester maintenant</button><button class="ghost danger" type="button" data-disable-notifications>Désactiver</button>' : ''}`);
  }

  function homeSavingsInfo() {
    const mo = monthObj(), t = totals();
    const engagement = svBaseEngagement(key());
    const validated = !!(mo.savings && mo.savings.paid);
    const amount = num(mo.savings?.amount);
    const realized = validated ? amount : 0;
    const pctRev = t.pin > 0 ? Math.round((realized / t.pin) * 100) : 0;
    const pctEng = engagement > 0 ? Math.round((realized / engagement) * 100) : null;
    const hist = Object.keys(budget.monthlyData).filter(k => k <= key()).sort().slice(-6)
      .map(k => { const s = budget.monthlyData[k]?.savings; return s && s.paid ? num(s.amount) : 0; });
    return { engagement, validated, amount, realized, pctRev, pctEng, hist };
  }
  function homeSparkline(vals) {
    if (!vals || vals.length < 2 || vals.every(v => v === 0)) return '';
    const w = 100, h = 26, max = Math.max(...vals, 1), min = Math.min(...vals, 0), rng = (max - min) || 1;
    const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * w},${(h - 2) - ((v - min) / rng) * (h - 5)}`).join(' ');
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" class="home-spark"><polyline points="${pts}" fill="none" stroke="#12a45f" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  // Insights priorisés et CLIQUABLES, dérivés des données existantes (aucun 2e moteur).
  function homeInsights() {
    const out = [], t = totals(), mo = monthObj();
    const now = new Date(), isFuture = (year > now.getFullYear()) || (year === now.getFullYear() && month > now.getMonth());
    if (!isFuture && !(mo.savings && mo.savings.paid) && t.pin > 0)
      out.push({ icon: '🐷', level: 'action', text: 'Pense à confirmer ton épargne du mois.', attr: 'data-edit-month-saving' });
    const avg = monthlyAverageExpenses(key()) || 0;
    const big = upcomingExpenses().map(r => ({ r, d: daysUntilDate(r.dueDate) })).filter(x => x.d != null && x.d >= 0 && x.d <= 7).sort((a, b) => num(b.r.amount) - num(a.r.amount))[0];
    if (big && num(big.r.amount) >= Math.max(120, avg * 0.2)) {
      const idx = mo.expenses.indexOf(big.r);
      out.push({ icon: '⚠️', level: 'critical', text: `Attention : ${eur(big.r.amount)} prévus dans ${big.d} jour${big.d > 1 ? 's' : ''} (${esc(big.r.name)}).`, attr: `data-edit-tx="expense" data-index="${idx}"` });
    }
    try { installmentItems().forEach(i => { if (i.remainingCount === 0 && i.currentIndex === num(i.installments) - 1) out.push({ icon: '✅', level: 'good', text: `Bonne nouvelle : ${eur(i.amount)}/mois libérés le mois prochain (${esc(i.name)}).`, attr: 'data-go="planning"' }); }); } catch (_) {}
    try { annualItems().filter(a => a.cat === 'abonnements' && a.annual > 150).sort((a, b) => b.annual - a.annual).slice(0, 1).forEach(a => { const idx = mo.expenses.findIndex(r => (r.name || '') === a.name); out.push({ icon: '💳', level: 'info', text: `${esc(a.name)} te coûte ${eur(a.annual)}/an.`, attr: idx >= 0 ? `data-edit-tx="expense" data-index="${idx}"` : 'data-go="analysis"' }); }); } catch (_) {}
    const ct = catTotals(mo, false); const ess = ESSENTIAL_CATS.reduce((s, c) => s + num(ct[c]), 0);
    if (t.tin > 0) { const pf = Math.round((ess / t.tin) * 100); if (pf >= 40) out.push({ icon: '📊', level: 'info', text: `Tes charges fixes représentent ${pf} % de tes revenus.`, attr: 'data-go="analysis"' }); }
    const rank = { critical: 0, action: 1, good: 2, info: 3 };
    return out.sort((a, b) => rank[a.level] - rank[b.level]).slice(0, 3);
  }
  function homeExplain(kind) {
    const t = totals(), mo = monthObj();
    const line = (l, v, c, attr) => `<div class="row${attr ? ' clickable' : ''}" ${attr || ''}><div class="row-main"><b>${l}</b></div><b class="${c || ''}">${v}</b></div>`;
    let title = 'Détail', body = '';
    if (kind === 'solde') {
      title = 'Solde du mois';
      body = `<section class="card">${line('Solde au début du mois',eur(t.opening))}${line('Revenus reçus', eur(t.pin))}${line('Dépenses réglées', '- ' + eur(t.pex), 'neg')}${line('Épargne sortie du compte','- '+eur(t.outSaving),'neg')}${line('= Solde du mois', eur(t.current))}</section><div class="insight">Estimation à partir du solde de départ et des opérations saisies. Vérifie ces informations avec ton relevé. <button class="ghost" data-opening-balance>Régler le solde de départ</button></div>`;
    } else if (kind === 'engage') {
      title = 'Argent déjà engagé';
      const items = (mo.expenses || []).filter(r => !r.paid).slice().sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
      body = `<section class="card">${line('Compte (solde disponible)', eur(t.current))}${line('Total engagé ce mois', eur(t.tex))}${line('Déjà prélevé', eur(t.pex))}${line('Prélèvements restant à venir', '- ' + eur(t.future), 'neg')}${line('Disponible réel estimé', eur(t.current - t.future), (t.current - t.future) >= 0 ? 'pos' : 'neg')}</section>
        <div class="sec-head" style="margin-top:6px"><h2>Prélèvements restant à venir</h2></div>
        <section class="card list">${items.length ? items.map(r => { const idx = mo.expenses.indexOf(r); const br = identityOf(r); const di = dueInfo(r); return `<div class="row clickable" data-edit-tx="expense" data-index="${idx}"><div class="brandmark ${br.cls}">${esc(br.mark)}</div><div class="row-main"><b>${esc(r.name)}</b><small>${di.label}${r.dueDate ? ' · ' + dateLabel(r.dueDate) : ''}</small></div><b>-${eur(r.amount)}</b></div>`; }).join('') : '<div class="empty">✓ Tout est réglé pour ce mois.</div>'}</section>`;
    } else if (kind === 'projection') {
      title = 'Projection fin de mois';
      body = `<section class="card">${line('Solde de départ',eur(t.opening))}${line('Revenus reçus et attendus', eur(t.tin))}${line('Dépenses prévues et réglées', '- ' + eur(t.tex), 'neg')}${line('Épargne sortie du compte','- '+eur(t.outSaving),'neg')}${line('= Projection', eur(t.final))}</section><div class="insight">Estimation si les revenus attendus sont reçus et les dépenses prévues sont réglées. Les opérations non saisies ne sont pas incluses. Revenus encore à recevoir : ${eur(t.tin - t.pin)}.</div>`;
    } else if (kind === 'revenus') {
      title = 'Revenus reçus';
      const inc = (mo.income || []);
      body = `<section class="card list">${inc.length ? inc.map(r => `<div class="row clickable" data-edit-tx="income" data-index="${mo.income.indexOf(r)}"><div class="row-main"><b>${esc(r.name)}</b><small>${(r.paid || isAutoIncome(r)) ? 'Reçu' : 'En attente'}</small></div><b class="pos">+${eur(r.amount)}</b></div>`).join('') : '<div class="empty">Aucun revenu.</div>'}</section>`;
    }
    openSheet(title, body);
  }
  function homeTopay() {
    const mo = monthObj();
    const items = (mo.expenses || []).filter(r => !r.paid).slice().sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
    if (!items.length) { toast('✓ Tout est réglé pour ce mois'); return; }
    const body = `<section class="card list">${items.map(r => { const idx = mo.expenses.indexOf(r); const br = identityOf(r); const di = dueInfo(r); return `<div class="row"><button class="tx-check ${di.cls}" data-toggle="expense" data-index="${idx}" aria-label="Marquer payé"></button><div class="brandmark ${br.cls}">${esc(br.mark)}</div><div class="row-main clickable" data-edit-tx="expense" data-index="${idx}"><b>${esc(r.name)}</b><small>${di.label}${r.dueDate ? ' · ' + dateLabel(r.dueDate) : ''}</small></div><b class="amt">-${eur(r.amount)}</b></div>`; }).join('')}</section>`;
    openSheet('À payer ce mois', body);
  }

  function renderHome() {
    setTitle('Accueil');
    const t = totals(), mo = monthObj();
    // Solde réellement renseigné : jamais de solde fictif si l'ouverture n'est pas confirmée.
    const openingSet = mo.meta && (typeof mo.meta.openingBalance === 'number'
      || (typeof mo.meta.openingBalance === 'string' && mo.meta.openingBalance.trim() !== ''))
      && Number.isFinite(Number(mo.meta.openingBalance));
    const confirmed = mo.meta?.balanceConfirmed === true && openingSet;

    const events = homeTimelineEvents();
    const sv = homeSavingsInfo();
    const goal = primaryGoal();
    const ins = homeInsights();
    const unpaidCount = (mo.expenses || []).filter(e => !e.paid).length;

    // ---- Répartition "Où va mon argent" (dépenses prévues par catégorie) ----
    // Palette alignée sur le prototype Accueil Premium V1 (référence graphique validée).
    // Ancres exactes du prototype : Logement #096348, Alimentation #56B895, Crédits #D9AA58, Autres(groupe) #8B82BF.
    // Extension cohérente (même famille émeraude/or/violet) pour les catégories non ancrées — à harmoniser lors des refontes d'onglets.
    const ACC_DONUT_COLORS = Object.assign(Object.create(null), {
      logement: '#096348', alimentation: '#56B895', credits: '#D9AA58', loisirs: '#E8B84B',
      transport: '#3E8E7E', sante: '#7FC8A9', abonnements: '#5AA9C9', assurances: '#6C8EBF', enfants: '#C98BB0', autres: '#8B82BF'
    });
    const ct = catTotals(mo, false);
    const totalExp = t.tex;
    const catEntries = Object.entries(ct).filter(([, v]) => num(v) > 0).sort((a, b) => b[1] - a[1]);
    const donutTop = catEntries.slice(0, 4);
    const donutOthers = catEntries.slice(4).reduce((s, [, v]) => s + num(v), 0);
    const donutItems = donutTop.map(([k, v]) => ({ label: CATS[k] || k, val: num(v), pct: totalExp ? Math.round(num(v) / totalExp * 100) : 0, color: ACC_DONUT_COLORS[k] || '#8B82BF' }));
    if (donutOthers > 0) donutItems.push({ label: 'Autres', val: donutOthers, pct: totalExp ? Math.round(donutOthers / totalExp * 100) : 0, color: '#8B82BF' });
    let donutOffset = 0;
    const donutRings = donutItems.map(it => {
      const len = totalExp ? (it.val / totalExp) * 100 : 0;
      const seg = `<circle cx="65" cy="65" r="51" fill="none" stroke="${it.color}" stroke-width="15" pathLength="100" stroke-dasharray="${Math.max(0, len - 0.8)} ${100 - Math.max(0, len - 0.8)}" stroke-dashoffset="${-donutOffset}" transform="rotate(-90 65 65)"/>`;
      donutOffset += len; return seg;
    }).join('');
    const donutLegend = donutItems.map((it,i) => `<button type="button" class="acc-row acc-legend-item" data-acc-donut="${i}" aria-pressed="false"><span><i class="acc-dot" style="background:${it.color}" aria-hidden="true"></i>${esc(it.label)}</span><b>${it.pct} %</b></button>`).join('');

    // ---- Trajectoire 30/60/90 : solde projeté, calcul transparent depuis le moteur ----
    function homeTraj() {
      const base = t.current;
      const flows = [];
      projectRange(90).forEach(r => { if (!r.paid && !r.isBirthday && !r.isEvent) { const d = daysUntilDate(r.dueDate); if (d != null && d > 0 && d <= 90) flows.push({ d, amt: -num(r.amount) }); } });
      let ck = key();
      for (let i = 0; i < 4; i++) {
        const m2 = ck === key() ? mo : projectMonth(ck);
        (m2.income || []).forEach(r => { if (!r.paid) { const d = daysUntilDate(r.dueDate); if (d != null && d > 0 && d <= 90) flows.push({ d, amt: num(r.amount) }); } });
        ck = monthKeyAdd(ck, 1);
      }
      flows.sort((a, b) => a.d - b.d);
      const at = n => base + flows.filter(f => f.d <= n).reduce((s, f) => s + f.amt, 0);
      const pts = []; for (let d = 0; d <= 90; d += 7.5) pts.push({ d, v: at(d) });
      return { v30: at(30), v60: at(60), v90: at(90), pts };
    }
    const traj = confirmed ? homeTraj() : null;

    // ---- Conseil ORION : première information marquante du moteur, sinon neutre ----
    const tip = ins[0];

    const monthOpts = ML.map((nm, i) => `<option value="${i}" ${i === month ? 'selected' : ''}>${nm} ${year}</option>`).join('');

    const metrics = [
      { lbl: 'Revenus', val: eur(t.pin), sub: 'Déjà reçus', ic: '↙', bg: '#E5F6ED', fg: '#087454', go: 'data-home-explain="revenus"' },
      { lbl: 'Dépenses', val: eur(t.tex), sub: 'Prévues ce mois', ic: '↗', bg: '#FCECEF', fg: '#D34C69', go: 'data-go="transactions"' },
      { lbl: 'À payer', val: eur(t.future), sub: unpaidCount ? `${unpaidCount} échéance${unpaidCount > 1 ? 's' : ''} restante${unpaidCount > 1 ? 's' : ''}` : 'Tout est réglé', ic: '▦', bg: '#FBF1DF', fg: '#AD792D', go: 'data-home-topay' },
      sv.validated
        ? { lbl: 'Mis de côté', val: eur(sv.realized), sub: 'Épargne du mois', ic: '🐷', bg: '#E5F6ED', fg: '#087454', go: 'data-go="savings"' }
        : { lbl: 'Mis de côté', val: 'À valider', sub: sv.engagement > 0 ? 'Engagement : ' + eur(sv.engagement) : 'Confirme ton versement', ic: '🐷', bg: '#FBF1DF', fg: '#AD792D', go: 'data-edit-month-saving', amber: true }
    ];

    // Icônes alignées sur le prototype : pastille arrondie teintée (vert pour le financier, rose pour le personnel).
    const eventRow = ev => {
      const personal = ev.kind === 'birthday' || ev.kind === 'event';
      const when = homeWhenLabel(ev.days, personal);
      const glyph = personal ? (ev.emoji || (ev.kind === 'birthday' ? '🎂' : '🎉')) : (CAT_EMOJI[ev.cat] || '✨');
      const sub = personal ? `${dateLabel(ev.date)}${ev.amount > 0 ? ' · Budget prévu : ' + eur(ev.amount) : ''}` : `${dateLabel(ev.date)} · ${esc(CATS[ev.cat] || 'Autres')}`;
      const attr = ev.kind === 'birthday' ? `data-edit-birthday="${ev.i}"` : ev.kind === 'event' ? `data-edit-event="${ev.i}"` : `data-edit-tx="expense" data-index="${ev.idx}"`;
      const amt = personal ? (ev.amount > 0 ? eur(ev.amount) : '') : '-' + eur(ev.amount);
      return `<div class="acc-event clickable" ${attr}>
        <span class="acc-ev-ico ${personal ? 'perso' : ''}">${esc(glyph)}</span>
        <div class="acc-ev-desc"><small class="acc-ev-when ${personal ? 'pink' : ''}">${when}</small><strong>${esc(ev.name)}</strong><small>${sub}</small></div>
        <strong class="acc-ev-amt ${personal ? 'pink' : ''}">${amt}</strong>
      </div>`;
    };
    const firstEvents = events.slice(0, 3).map(eventRow).join('');
    const extraEvents = events.slice(3).map(eventRow).join('');

    const navPaths = ['M3 11L12 3 21 11V21H15V14H9V21H3Z', 'M3 5H20V20H3Z M16 11H22V16H16Z', 'M3 5H21V21H3Z M3 10H21 M7 2V7 M17 2V7', 'M11 3A9 9 0 1 0 21 13H11Z M14 2V10H22A9 9 0 0 0 14 2', 'M5 8Q12 2 19 9L22 10V16H19L17 21H14V18H9V21H6L4 16H2V11H5Z', 'M12 2A10 10 0 1 0 12 22A10 10 0 1 0 12 2 M12 7A5 5 0 1 0 12 17A5 5 0 1 0 12 7', 'M4 12h2 M11 12h2 M18 12h2'];
    const navLabels = [['Accueil', 'home'], ['Dépenses', 'transactions'], ['Planif.', 'planning'], ['Analyse', 'analysis'], ['Épargne', 'savings'], ['Objectifs', 'goals'], ['Plus', 'plus']];

    $('#view').innerHTML = `<main class="acc-premium">
      <section class="acc-hero">
        <div class="acc-row"><p>Argent disponible</p><button class="acc-hero-i" data-home-explain="solde" aria-label="Détail du solde">ⓘ</button></div>
        ${confirmed
          ? `<div class="acc-amount">${eur(t.final)}</div><p>Après tes dépenses prévues et ton épargne</p>
             <button class="acc-hero-btn" data-opening-balance>Ajuster mon solde</button>`
          : `<div class="acc-amount acc-amount-confirm">Solde à confirmer</div><p>Indique ton solde de départ pour connaître l’argent disponible</p>
             <button class="acc-hero-btn" data-opening-balance>Renseigner mon solde</button>`}
      </section>

      <div class="acc-grid">
        ${metrics.map(m => `<button class="acc-card acc-metric" ${m.go}><div class="acc-mlabel"><span class="acc-ico" style="background:${m.bg};color:${m.fg}">${m.ic}</span> ${m.lbl}</div><strong ${m.amber ? 'style="font-size:15px;color:#f0932b"' : ''}>${m.val}</strong><small>${m.sub}</small></button>`).join('')}
      </div>

      <section class="acc-card">
        <div class="acc-row"><h2>À venir</h2><button class="acc-link" data-go="planning">Voir tout ›</button></div>
        <div class="acc-events">${firstEvents || '<div class="acc-empty">✓ Tout est à jour pour ce mois — aucun événement à venir.</div>'}</div>
        ${extraEvents ? `<div class="acc-events acc-extra" hidden>${extraEvents}</div><button class="acc-link acc-moreev" data-acc-more>Voir tous les événements à venir ›</button>` : ''}
      </section>

      <section class="acc-card">
        <h2>Où va mon argent ?</h2><small>Répartition des dépenses du mois</small>
        ${totalExp > 0 ? `<div class="acc-row acc-donutrow">
          <svg viewBox="0 0 130 130" width="116" height="116" class="acc-donut">${donutRings}<text x="65" y="63" text-anchor="middle" font-size="18" font-weight="650" fill="#143B2E">${eur(totalExp).replace(/\s?€/, ' €')}</text><text x="65" y="78" text-anchor="middle" font-size="10" fill="#62776C">Ce mois</text></svg>
          <div class="acc-legend">${donutLegend}</div>
        </div><p data-acc-donut-detail aria-live="polite" class="acc-donut-detail" hidden></p>` : '<div class="acc-empty">Aucune dépense prévue ce mois.</div>'}
      </section>

      <section class="acc-card">
        <div class="acc-row"><h2>Ma trajectoire</h2><span style="color:#087454">↗</span></div>
        <small>Anticipe l’évolution de ton argent</small>
        ${confirmed ? `<div class="acc-seg" data-acc-seg>
          <button class="active" data-traj="0" aria-pressed="true">30 jours</button><button data-traj="1" aria-pressed="false">60 jours</button><button data-traj="2" aria-pressed="false">90 jours</button>
        </div>
        <strong class="acc-forecast" data-acc-forecast>${eur(traj.v30)}</strong>
        <small data-acc-forecastlabel>Solde prévisionnel à 30 jours</small>
        <svg viewBox="0 0 320 95" width="100%" class="acc-traj" data-acc-traj
             data-v="${[traj.v30, traj.v60, traj.v90].map(v => v).join('|')}"
             data-pts="${traj.pts.map(p => p.v).join('|')}">
          <g stroke="#E5EDE8" stroke-dasharray="4 4"><path d="M0 15H320 M0 45H320 M0 75H320"/></g>
          <path class="acc-traj-area" fill="#DDF2E8"></path>
          <path class="acc-traj-line" fill="none" stroke="#087454" stroke-width="2.5" stroke-linejoin="round"></path>
        </svg>
        <div class="acc-row"><small>Aujourd’hui</small><small data-acc-trajend>+ 30 jours</small></div>`
        : '<div class="acc-empty">Renseigne ton solde de départ pour voir ta trajectoire.</div>'}
      </section>

      ${tip ? `<section class="acc-card acc-advice lvl-${tip.level}">
        <h2>✦ Conseil ORION</h2>
        <p>${tip.text}</p>
        ${tip.attr ? `<button class="acc-link" ${tip.attr}>Voir le détail ›</button>` : ''}
      </section>` : ''}
    </main>`;

    $('#view').querySelectorAll('[data-acc-donut]').forEach(button=>button.addEventListener('click',()=>{
      const selected=button.getAttribute('aria-pressed')!=='true', entry=donutItems[Number(button.dataset.accDonut)];
      if(!entry)return;
      $('#view').querySelectorAll('[data-acc-donut]').forEach(b=>b.setAttribute('aria-pressed',String(b===button&&selected)));
      const detail=$('[data-acc-donut-detail]');
      detail.textContent=selected?entry.label+' · '+eur(entry.val)+' · '+entry.pct+' %':'';
      detail.hidden=!selected;
    }));
    // Interactions locales de la trajectoire (projection en mémoire, aucune écriture).
    const trajSvg = $('#view').querySelector('[data-acc-traj]');
    if (trajSvg) {
      const vals = trajSvg.dataset.v.split('|').map(Number);
      const full = trajSvg.dataset.pts.split('|').map(Number);
      const drawArea = (i=0) => {
        const pts=full.slice(0,1+4*(i+1));
        const min = Math.min(...pts), max = Math.max(...pts), span = (max - min) || 1;
        const d = pts.map((v, i) => `${i === 0 ? 'M' : 'L'}${(i / (pts.length - 1) * 320).toFixed(1)} ${(85 - (v - min) / span * 70).toFixed(1)}`).join(' ');
        trajSvg.querySelector('.acc-traj-line').setAttribute('d', d);
        trajSvg.querySelector('.acc-traj-area').setAttribute('d', d + ' V95 H0Z');
      };
      drawArea();
      trajSvg.closest('.acc-card').querySelectorAll('[data-traj]').forEach(btn => btn.addEventListener('click', () => {
        const i = Number(btn.dataset.traj);
        drawArea(i);
        trajSvg.closest('.acc-card').querySelectorAll('[data-traj]').forEach(b => { b.classList.toggle('active', b === btn); b.setAttribute('aria-pressed',String(b===btn)); });
        $('#view').querySelector('[data-acc-forecast]').textContent = eur(vals[i]);
        $('#view').querySelector('[data-acc-forecastlabel]').textContent = 'Solde prévisionnel à ' + ((i + 1) * 30) + ' jours';
        $('#view').querySelector('[data-acc-trajend]').textContent = '+ ' + ((i + 1) * 30) + ' jours';
      }));
    }
    const moreBtn = $('#view').querySelector('[data-acc-more]');
    if (moreBtn) moreBtn.addEventListener('click', () => {
      const ex = $('#view').querySelector('.acc-extra');
      ex.hidden = !ex.hidden; moreBtn.textContent = ex.hidden ? 'Voir tous les événements à venir ›' : 'Réduire';
    });
  }

  /* ---- Dépenses : helpers dédiés (ne modifient pas rowTx, partagé ailleurs) ---- */
  // Calendar days, not local 24-hour intervals (DST changes are not extra days).
  function expenseDay(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const d = new Date(value+'T00:00:00Z');
    return Number.isFinite(+d) && d.toISOString().slice(0,10) === value ? +d / 86400000 : null;
  }
  function expenseDays(value) {
    const day=expenseDay(value), now=expenseDay(today());
    return day===null||now===null ? null : day-now;
  }
  function expenseDeadline(paid, date) {
    if (paid) return {status:'paid',tone:'green',text:'Payée'};
    const days=expenseDays(date);
    if (days===null) return {status:'undated',tone:'muted',text:'Échéance non renseignée'};
    if (days<0) return {status:'late',tone:'red',text:'En retard de '+(-days)+' jour'+(days===-1?'':'s')};
    if (days===0) return {status:'today',tone:'red',text:'Aujourd’hui'};
    if (days===1) return {status:'soon',tone:'amber',text:'Demain'};
    if (days===2) return {status:'soon',tone:'amber',text:'Dans 2 jours'};
    return {status:days<=7?'anticipate':'future',tone:days<=7?'green':'muted',text:'Dans '+days+' jours'};
  }
  function expDueRank(r) { return expenseDays(r.dueDate) ?? 1e7; }
  // The historical planning cards use this older three-level color vocabulary.
  function expColor(r) {
    if (r.paid) return 'green';
    const days=daysUntilDate(r.dueDate);
    return days==null?'green':days<=0?'red':days<=5?'orange':'green';
  }
  // Keep the visible date badge current across midnight or return from standby,
  // without refreshing the budget, interrupting form entry or writing storage.
  function refreshVisibleExpenseDeadlines() {
    for (const badge of document.querySelectorAll('#view .exp-relative[data-deadline-date]')) {
      const next=expenseDeadline(false,badge.dataset.deadlineDate);
      if (next.text!==badge.textContent) badge.textContent=next.text;
      badge.dataset.tone=next.tone;badge.dataset.deadline=next.status;
    }
  }
  window.setInterval(refreshVisibleExpenseDeadlines,60000);
  window.addEventListener('focus',refreshVisibleExpenseDeadlines);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refreshVisibleExpenseDeadlines();});
  function instProgress(r) {
    const tpl = templateOf(r);
    if (!tpl || num(tpl.installments) <= 0) return null;
    const oi = occurrenceIndex(tpl, (r.dueDate || key()).slice(0, 7));
    const n = (oi != null ? oi : 0) + 1, tot = num(tpl.installments);
    return { n, tot };
  }
  function matchQuery(r, q) {
    if (!q) return true;
    const tpl = templateOf(r);
    const hay = [r.name, CATS[r.cat], identityOf(r).label, brandOf(r.name, r.cat).label, r.note, String(num(r.amount)), eur(r.amount), freqLabel(tpl)].join(' ').toLowerCase();
    return hay.includes(q.toLowerCase());
  }
  function passQuick(r) {
    if (txQuick === 'late') { const d = expenseDays(r.dueDate); return !r.paid && d != null && d < 0; }
    if (txQuick === 'installments') { const t = templateOf(r); return !!(t && num(t.installments) > 0); }
    if (txQuick === 'recurring') { return !!(r.templateId && !(templateOf(r) && num(templateOf(r).installments) > 0)); }
    return true;
  }
  const expenseGlyphs = Object.freeze({
    spotify:'M4 10v4m4-7v10m4-13v16m4-13v10m4-7v4',
    edf:'M13 2 4 14h7l-1 8 10-12h-7z',
    assurance:'M12 22s7-3 7-10V5l-7-3-7 3v7c0 7 7 10 7 10zm-3-10 2 2 4-4',
    loyer:'M3 10 12 3l9 7v10h-6v-7H9v7H3z',
    cadeau:'M4 11h16v10H4zm-1-4h18v4H3zm9 14V7m0 0H8a2.5 2.5 0 1 1 2.2-3.7L12 7zm0 0h4a2.5 2.5 0 1 0-2.2-3.7z'
  });
  function expenseBadgeContent(id) {
    if(id.custom) return esc(id.mark);
    if(id.id==='free') return 'free';
    const icon=id.id&&Object.hasOwn(expenseGlyphs,id.id)?expenseGlyphs[id.id]:null;
    return icon?`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${icon}"/></svg>`:esc(id.mark);
  }
  function expenseListRow(r, idx) {
    if(r.creditProjection)return rowTx(r,'expense',idx);
    const id=identityOf(r), paid=r.paid===true, badge=expenseDeadline(paid,r.dueDate);
    const presetDate=expenseDay(r.dueDate)!==null, settledDate=paid&&expenseDay(r.paidDate)!==null;
    const shownDate=presetDate?r.dueDate:settledDate?r.paidDate:'';
    const description=shownDate?'<time class="exp-date" datetime="'+esc(shownDate)+'" aria-label="'+(presetDate?'Échéance du ':'Réglée le ')+esc(dateLabelLong(shownDate))+'">'+(presetDate?'':'Réglée le ')+esc(dateLabel(shownDate))+'</time>':paid?'Sans date prévue':'';
    const ip=instProgress(r), recurring=templateOf(r);
    const info=ip?'Échéance '+ip.n+' sur '+ip.tot:recurring?freqLabel(recurring):'';
    return `<div class="exp-row ${paid?'paid':''}" data-swipe="${idx}">
      <button type="button" class="brandmark exp-logo ${id.cls}" data-edit-emoji="expense" data-index="${idx}" aria-label="Changer l’icône">${expenseBadgeContent(id)}</button>
      <button type="button" class="exp-main clickable" data-edit-tx="expense" data-index="${idx}">
        <b>${esc(r.name||'Sans libellé')}</b>
        <small class="exp-meta master-expense-meta">${esc(CATS[r.cat]||'Autres')}${description?' · '+description:''}</small>
        <span class="exp-relative master-expense-status" data-tone="${badge.tone}" data-deadline="${badge.status}" ${!paid&&presetDate?'data-deadline-date="'+esc(r.dueDate)+'"':''}>${badge.text}</span>
        ${info||r.reportedFrom?`<small class="exp-ins">${esc([info,r.reportedFrom?'Reportée':''].filter(Boolean).join(' · '))}</small>`:''}
      </button>
      <div class="exp-right">
        <b class="exp-amt">${eur(r.amount)}</b>
        <button type="button" class="exp-pay-check" role="checkbox" aria-checked="${paid}" aria-label="Dépense payée : ${esc(r.name||'Sans libellé')}" data-toggle="expense" data-index="${idx}"><span aria-hidden="true">${paid?'✓':''}</span></button>
      </div>
    </div>`;
  }
  function renderTransactions() {
    setTitle('Mes dépenses');
    const m = monthObj();
    const t = totals();
    const all = (m.expenses || []).map((r, i) => ({ r, i }));
    const q = txQuery.trim();
    const due = all.filter(x => !x.r.paid).filter(x => passQuick(x.r) && matchQuery(x.r, q)).sort((a, b) => expDueRank(a.r) - expDueRank(b.r));
    const paid = all.filter(x => x.r.paid).filter(x => passQuick(x.r) && matchQuery(x.r, q)).sort((a, b) => (b.r.paidDate || b.r.dueDate || '').localeCompare(a.r.paidDate || a.r.dueDate || ''));
    const lateCount = all.filter(x => { const d = expenseDays(x.r.dueDate); return !x.r.paid && d != null && d < 0; }).length;
    const instCount = all.filter(x => { const tp = templateOf(x.r); return tp && num(tp.installments) > 0; }).length;
    const recCount = all.filter(x => x.r.templateId && !(templateOf(x.r) && num(templateOf(x.r).installments) > 0)).length;
    const paidPct = t.tex > 0 ? Math.round((t.pex / t.tex) * 100) : 0;
    const duePct = t.tex > 0 ? 100 - paidPct : 0;
    const eur0t = v => Math.round(num(v)).toLocaleString('fr-FR').replace(/[  ]/g, ' ') + ' €';

    const chip = (id, label, count) => `<button class="exp-chip ${txQuick === id ? 'active' : ''}" data-tx-quick="${id}">${label}${count != null ? `<span class="c">${count}</span>` : ''}</button>`;

    const visible=txView==='paid'?paid:txView==='due'?due:[...due,...paid];
    const listBlock=`<section class="card exp-list master-expense-list">
      <div class="exp-lhead"><h2>Mes dépenses</h2><span class="exp-sort">Par date</span></div>
      ${visible.length?visible.map(x=>expenseListRow(x.r,x.i)).join(''):'<div class="empty">Aucune dépense pour ces filtres.</div>'}
    </section>`;

    $('#view').innerHTML = `<div class="stack exp-page">
      <div class="exp-toolbar">
        <div class="exp-search"><span class="si">⌕</span><input id="txSearch" type="search" placeholder="Rechercher (nom, marque, montant…)" value="${esc(txQuery)}" autocomplete="off"></div>
        <button class="exp-add" data-add-tx><span>＋</span><b>Ajouter</b></button>
      </div>

      <section class="dep-recap">
        <div class="dep-row">
          <span class="dep-glyph"><svg viewBox="0 0 24 24" fill="none" stroke="#C65369" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M7 7h10v10"/></svg></span>
          <div class="dep-head"><h2>Total des dépenses du mois</h2><small>${ML[month]} ${year}</small></div>
        </div>
        <div class="dep-total">${eur(t.tex)}</div>
        <p class="dep-sub">Toutes tes dépenses, payées et à venir.</p>
        <div class="dep-bar" role="img" aria-label="${paidPct} % payées, ${duePct} % à payer"><span style="width:${Math.max(0, Math.min(100, paidPct))}%"></span></div>
        <div class="dep-grid">
          <div class="dep-tile paid"><span class="dep-label">✓ Déjà payé</span><strong class="dep-amount">${eur(t.pex)}</strong><small>${paidPct} % des dépenses</small></div>
          <div class="dep-tile due"><span class="dep-label">◷ Reste à payer</span><strong class="dep-amount">${eur(t.future)}</strong><small>${duePct} % des dépenses</small></div>
        </div>
        <details class="dep-details"><summary>ⓘ Comprendre mes dépenses ⌄</summary>
          <div class="dep-explain">
            <div class="dep-line"><span>Dépenses déjà réglées</span><b>${eur0t(t.pex)}</b></div>
            <div class="dep-line"><span>Dépenses restant à régler</span><b>+ ${eur0t(t.future)}</b></div>
            <hr>
            <div class="dep-line"><b>Total du mois</b><b>${eur0t(t.tex)}</b></div>
            <small class="dep-note">Ce montant représente tes dépenses, et non ton solde disponible.</small>
          </div>
        </details>
      </section>

      <div class="exp-tabs" role="group" aria-label="Filtrer les dépenses">
        ${[['all','Toutes'],['due','À payer'],['paid','Payées']].map(([key,label])=>`<button type="button" class="exp-tab ${txView===key?'active':''}" data-tx-view="${key}" aria-pressed="${txView===key}">${label}</button>`).join('')}
      </div>

      <div class="exp-chips">
        ${chip('all', 'Toutes')}
        ${chip('late', 'Retard', lateCount)}
        ${chip('installments', 'Échéanciers', instCount)}
        ${chip('recurring', 'Récurrentes', recCount)}
      </div>

      ${listBlock}
    </div>`;

    window.ORION_MASTER_EXPENSES?.mount?.($('#view'));
    if (txQuery) { const si = $('#txSearch'); if (si) { si.focus(); try { si.setSelectionRange(si.value.length, si.value.length); } catch (_) {} } }
  }

  function setExpenseEmoji(type, idx, emoji) {
    emoji = Core.validateIcon(emoji);
    const list = monthObj()[type === 'income' ? 'income' : 'expenses'];
    const r = list[+idx]; if (!r) return;
    const tpl = templateOf(r);
    if (emoji) { r.customEmoji = emoji; if (tpl) tpl.customEmoji = emoji; }
    else { delete r.customEmoji; if (tpl) delete tpl.customEmoji; }
    saveBudget(); render();
    toast(emoji ? 'Icône mise à jour' : 'Icône automatique rétablie');
  }
  function identityPicker(type, idx) {
    const list = monthObj()[type === 'income' ? 'income' : 'expenses'];
    const r = list[+idx]; if (!r) return;
    const tpl = templateOf(r);
    const cur = (r.customEmoji || (tpl && tpl.customEmoji) || '');
    const br = type==='expense' ? expenseBrandOf(r.name, r.cat) : brandOf(r.name, r.cat);
    const preview = identityOf(r);
    const EMO = ['🍽️','🛒','🏠','⚡','💧','📱','🌐','🚗','🚆','❤️','🩺','🏦','🎒','🧸','🛡️','🎮','✈️','🎁','☕','💇','🥋','🍿','🐶','💊','🧾','✨'];
    openSheet('Identité visuelle', `
      <div class="idp-cur"><div class="brandmark ${preview.cls}" style="width:54px;height:54px;font-size:24px;border-radius:15px">${esc(preview.mark)}</div>
        <div><b>${esc(r.name || 'Sans libellé')}</b><small>${br.matched ? 'Repère reconnu : ' + esc(br.label) : 'Catégorie : ' + esc(CATS[r.cat] || 'Autres')}</small></div></div>
      ${cur ? `<button class="ghost" type="button" data-emoji-set="__auto__" data-etype="${type}" data-eidx="${idx}">↺ Revenir à l’automatique</button>` : ''}
      <div class="group-title">Choisir un emoji</div>
      <div class="idp-grid">${EMO.map(e => `<button type="button" class="idp-emo ${e === cur ? 'sel' : ''}" data-emoji-set="${e}" data-etype="${type}" data-eidx="${idx}">${e}</button>`).join('')}</div>
      <form class="form" id="emojiFreeForm"><input type="hidden" name="etype" value="${type}"><input type="hidden" name="eidx" value="${idx}"><label>Saisir un emoji personnalisé<input name="emoji" maxlength="4" value="${esc(cur)}" placeholder="Ex : 🍝"></label><button class="action">Enregistrer</button></form>
    `);
    const badge = $('#sheetBody .idp-cur .brandmark');
    if (badge) badge.textContent = preview.mark;
  }
  function reportSheet(idx) {
    const r = monthObj().expenses[+idx]; if (!r) return;
    const base = r.dueDate ? new Date(r.dueDate + 'T12:00:00') : new Date();
    const plus = n => { const d = new Date(base); d.setDate(d.getDate() + n); return iso(d.getFullYear(), d.getMonth(), d.getDate()); };
    const nextMonth1 = () => { const d = new Date(base); d.setMonth(d.getMonth() + 1, 1); return iso(d.getFullYear(), d.getMonth(), 1); };
    openSheet('Reporter la dépense', `
      <div class="insight">« ${esc(r.name)} » — actuellement le ${r.dueDate ? dateLabelLong(r.dueDate) : '—'}.</div>
      <div class="exp-quickopts">
        <button type="button" data-report="${idx}" data-date="${plus(7)}">Dans 7 jours · ${dateLabel(plus(7))}</button>
        <button type="button" data-report="${idx}" data-date="${plus(14)}">Dans 14 jours · ${dateLabel(plus(14))}</button>
        <button type="button" data-report="${idx}" data-date="${nextMonth1()}">Début du mois prochain · ${dateLabel(nextMonth1())}</button>
      </div>
      <form class="form" id="reportForm"><input type="hidden" name="idx" value="${idx}"><label>Ou choisir une date<input type="date" name="date" value="${r.dueDate || iso(year,month,Math.min(new Date().getDate(),lastDayOfMonth(year,month)))}"></label><button class="action">Reporter</button></form>
    `);
  }
  function reportExpenseTo(idx, newDate) {
    const cur = monthObj(); const r = cur.expenses[+idx]; if (!r || !newDate) return;
    const old = r.dueDate; r.reportedFrom = r.reportedFrom || old || '';
    const newKey = newDate.slice(0, 7);
    if (newKey !== key()) {
      r.dueDate = newDate;
      cur.expenses.splice(+idx, 1);
      const tgt = budget.monthlyData[newKey] || (budget.monthlyData[newKey] = { income: [], expenses: [], savings: { amount: 0, paid: false, date: '' }, meta: {} });
      tgt.expenses.push(r);
      saveBudget(); closeSheet(); render();
      toast('Reportée au ' + dateLabel(newDate)); // déplacement inter-mois : pas d'annulation simple
    } else {
      r.dueDate = newDate;
      saveBudget(); closeSheet(); render();
      toast('Reportée au ' + dateLabel(newDate), () => { const rr = monthObj().expenses[+idx]; if (rr) { rr.dueDate = old; if (rr.reportedFrom === (old || '')) delete rr.reportedFrom; saveBudget(); render(); } });
    }
  }
  function duplicateExpense(idx) {
    const r = monthObj().expenses[+idx]; if (!r) return;
    const copy = { name: r.name, amount: num(r.amount), cat: r.cat || 'autres', paid: false, paidDate: '', dueDate: r.dueDate || today() };
    if (r.customEmoji) copy.customEmoji = r.customEmoji;
    monthObj().expenses.push(copy);
    saveBudget(); closeSheet(); render();
    toast('Dépense dupliquée');
  }

  /* ---- Planification : helpers dédiés (source unique — lecture des mêmes données) ---- */
  function planMonthObj(k) { return k === key() ? monthObj() : projectMonth(k); }
  function planItemsForISO(ds) {
    const k = ds.slice(0, 7), cur = k === key(), mo = planMonthObj(k), out = [];
    (mo.income || []).forEach((r, i) => { const d = r.dueDate || `${k}-01`; if (d === ds) out.push({ kind: 'income', color: 'green', name: r.name, cat: r.cat, amount: num(r.amount), dueDate: ds, sign: '+', idx: cur ? i : -1, paid: r.paid || isAutoIncome(r), ref: r }); });
    (mo.expenses || []).forEach((r, i) => { if (r.dueDate === ds && !r.autoEventExpense) { const tpl = templateOf(r); const inst = tpl && num(tpl.installments) > 0; const annual = !!(r.annual || (tpl && tpl.freq === 'everyN' && num(tpl.interval) === 12 && !num(tpl.installments))); out.push({ kind: 'expense', color: inst ? 'blue' : 'red', name: r.name, cat: r.cat, amount: num(r.amount), dueDate: ds, sign:r.creditProjection&&num(r.amount)<0?'+':'-', idx: cur ? i : -1, paid: !!r.paid, install: inst, annual, ref: r }); } });
    extra.birthdays.forEach((b, i) => { const yy=+ds.slice(0,4), bd=birthdayOccurrenceForYear(b,yy); if (bd === ds) { const born= new Date((b.birthDate||'')+'T12:00:00'); const age=Number.isFinite(born.getTime()) ? yy-born.getFullYear() : null; out.push({ kind: 'birthday', color: 'pink', name: b.name, cat: 'autres', amount: num(b.budget), dueDate: ds, sign: num(b.budget) > 0 ? '-' : '', bidx: i, age, emoji:b.emoji || '🎂' }); } });
    (extra.events || []).forEach((ev, i) => { if (ev.date === ds) out.push({ kind: 'event', color: 'pink', name: ev.name, cat: 'autres', amount: num(ev.amount), dueDate: ds, sign: ev.amount ? '-' : '', eidx: i, note: ev.note, emoji:ev.emoji || '🎉' }); });
    let list = out;
    if (planFilter === 'expense') list = out.filter(x => x.kind === 'expense');
    else if (planFilter === 'income') list = out.filter(x => x.kind === 'income');
    else if (planFilter === 'installment') list = out.filter(x => x.install);
    else if (planFilter === 'credit') list = out.filter(x => x.install || x.cat === 'credits');
    else if (planFilter === 'annual') list = out.filter(x => x.annual);
    else if (planFilter === 'birthday') list = out.filter(x => x.kind === 'birthday' || x.kind === 'event');
    // tri : non payé d'abord ; puis retard→proche pour les dépenses
    return list.sort((a, b) => {
      const ap = a.paid ? 1 : 0, bp = b.paid ? 1 : 0; if (ap !== bp) return ap - bp;
      const rank = { income: 0, expense: 1, birthday: 2, event: 3 };
      return (rank[a.kind] - rank[b.kind]);
    });
  }
  function planColorsForISO(ds) {
    const set = []; planItemsForISO(ds).forEach(x => { if (!set.includes(x.color)) set.push(x.color); });
    const order = ['green', 'red', 'blue', 'pink', 'violet']; return order.filter(c => set.includes(c)).slice(0, 4);
  }
  function planRow(ev) {
    const id = (ev.kind === 'expense' || ev.kind === 'income') ? identityOf(ev.ref || { name: ev.name, cat: ev.cat }) : { mark: ev.emoji || (ev.kind === 'birthday' ? '🎂' : '🎉'), cls: 'brand-generic' };
    let badge, bcls;
    if (ev.kind === 'expense') { const di = dueInfo(ev.ref); badge = ev.paid ? (ev.ref?.creditProjection&&ev.ref.amount<0?'Contrepassée':'Payée') : di.label; bcls = ev.paid ? 'green' : (ev.install ? 'blue' : (expColor(ev.ref) === 'red' ? 'red' : expColor(ev.ref) === 'orange' ? 'orange' : 'green')); }
    else if (ev.kind === 'income') { badge = ev.paid ? 'Reçu' : 'Attendu'; bcls = 'green'; }
    else if (ev.kind === 'birthday') { badge = `Anniversaire${ev.age ? ' · ' + ev.age + ' ans' : ''}`; bcls = 'pink'; }
    else { badge = 'Événement'; bcls = 'pink'; }
    const tpl = ev.ref ? templateOf(ev.ref) : null;
    const sub = ev.kind === 'expense' ? `${esc(CATS[ev.cat] || 'Autres')} · ${freqLabel(tpl)}` : ev.kind === 'income' ? 'Revenu' : (ev.note ? esc(ev.note) : 'Événement personnel');
    const attr = ev.ref?.creditProjection?`data-rc2-credit="${esc(ev.ref.templateId)}"`:ev.kind === 'expense' && ev.idx >= 0 ? `data-edit-tx="expense" data-index="${ev.idx}"`
      : ev.kind === 'income' && ev.idx >= 0 ? `data-edit-tx="income" data-index="${ev.idx}"`
      : ev.bidx != null ? `data-edit-birthday="${ev.bidx}"`
      : ev.eidx != null ? `data-edit-event="${ev.eidx}"` : '';
    return `<div class="pl-row ${ev.paid ? 'paid' : ''} ${attr ? 'clickable' : ''}" ${attr}>
      <div class="pl-railcol"><span class="pl-dot dot-${ev.color}"></span></div>
      <div class="brandmark pl-logo ${id.cls}">${esc(id.mark)}</div>
      <div class="pl-main"><b>${esc(ev.name || 'Sans libellé')}</b><small>${sub}</small><span class="pl-badge b-${bcls}">${badge}</span></div>
      <div class="pl-amt when-${ev.color}">${ev.sign}${eur(Math.abs(ev.amount))}</div>
      <span class="pl-chev">›</span>
    </div>`;
  }
  function planSummary() {
    const mo = monthObj(), t = totals(mo);
    const instMonthly = installmentItems().reduce((s, i) => s + num(i.monthDue), 0);
    const instCount = installmentItems().length;
    const engagement = svBaseEngagement(key());
    const incCount = (mo.income || []).length, expCount = (mo.expenses || []).length;
    return { rev: t.tin, dep: t.tex, ech: instMonthly, epg: engagement, incCount, expCount, instCount };
  }
  function planStrip(centerDate) {
    const dow = (centerDate.getDay() + 6) % 7;
    const monday = new Date(centerDate); monday.setDate(centerDate.getDate() - dow);
    const todayD = new Date(); const cells = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday); d.setDate(monday.getDate() + i);
      const ds = iso(d.getFullYear(), d.getMonth(), d.getDate());
      const inMonth = d.getMonth() === month && d.getFullYear() === year;
      const sel = d.getDate() === planDay && inMonth;
      const isToday = d.getFullYear() === todayD.getFullYear() && d.getMonth() === todayD.getMonth() && d.getDate() === todayD.getDate();
      const dots = planColorsForISO(ds);
      cells.push(`<button class="pl-day ${sel ? 'sel' : ''} ${isToday ? 'today' : ''} ${inMonth ? '' : 'out'}" data-plan-cursor="${ds}">
        <span class="wd">${['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'][i]}</span>
        <span class="dn">${d.getDate()}</span>
        <span class="pl-daydots">${dots.map(c => `<i class="i-${c}"></i>`).join('')}</span>
      </button>`);
    }
    return `<div class="pl-strip-wrap"><button class="pl-nav" data-plan-shift="-1">‹</button><div class="pl-strip">${cells.join('')}</div><button class="pl-nav" data-plan-shift="1">›</button></div>`;
  }
  function planInsights() {
    const out = [];
    const soon = projectRange(5).filter(r => !r.isBirthday);
    if (soon.length >= 3) out.push({ icon: '📌', text: `${soon.length} prélèvements arrivent dans les 5 prochains jours (${eur(soon.reduce((s, r) => s + num(r.amount), 0))}).` });
    const byDay = {}; projectRange(31).filter(r => !r.isBirthday).forEach(r => { byDay[r.dueDate] = (byDay[r.dueDate] || 0) + 1; });
    const conc = Object.entries(byDay).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1])[0];
    if (conc) out.push({ icon: '📅', text: `Le ${dateLabel(conc[0])} concentre ${conc[1]} prélèvements.` });
    try { installmentItems().forEach(i => { if (i.remainingCount === 0 && i.currentIndex === num(i.installments) - 1) out.push({ icon: '✅', text: `Ton échéancier « ${esc(i.name)} » se termine ce mois-ci.` }); }); } catch (_) {}
    return out.slice(0, 2);
  }
  function planEchCards() {
    const inst = installmentItems();
    if (!inst.length) return '';
    return `<section class="card"><div class="sec-head"><h2>Échéanciers en cours</h2><button class="link" data-go="installments">Voir tout ›</button></div>
      <div class="pl-inst">${inst.map(i => {
      const pct = Math.round((i.paidCount / num(i.installments)) * 100);
      const nextK = monthKeyAdd(key(), 1); const nx = `${nextK}-${p2(Math.min(num(i.dueDay) || 1, 28))}`;
      const br = brandOf(i.name, i.cat);
      return `<div class="pl-instcard"><div class="top"><div class="brandmark ${br.cls}">${esc(br.mark)}</div><div style="min-width:0"><div class="nm">${esc(i.name)}</div><div class="mo">${eur(i.amount)} / mois</div></div></div>
        <div class="pl-instbar"><span style="width:${pct}%"></span></div>
        <div class="pl-instfoot"><span>${i.paidCount} / ${i.installments}</span><span>${pct}%</span></div>
        <div class="pl-instnext">Prochaine : ${i.uncertain?'À vérifier':i.next?esc(dateLabel(i.next)):'—'}</div></div>`;
    }).join('')}</div></section>`;
  }

  function renderPlanning() {
    setTitle('Planification');
    const mo = monthObj(), t = totals(mo);
    const last = lastDayOfMonth(year, month);
    const todayD = new Date();
    if (planDay == null || planDay > last) planDay = (todayD.getFullYear() === year && todayD.getMonth() === month) ? todayD.getDate() : 1;

    // ---- Bloc 2 : « À venir » (sorties et budgets prévus, non réglés) ----
    const upList = [];
    (mo.expenses || []).forEach(r => { if (!r.paid && !r.autoEventExpense) upList.push(num(r.amount)); });
    extra.birthdays.forEach(b => { const bd = birthdayOccurrenceForYear(b, year); if (bd && bd.slice(0, 7) === key() && num(b.budget) > 0) upList.push(num(b.budget)); });
    (extra.events || []).forEach(ev => { if (ev.date && ev.date.slice(0, 7) === key() && num(ev.amount) > 0 && !ev.paid) upList.push(num(ev.amount)); });
    const aVenir = upList.reduce((s, x) => s + x, 0);
    const revAvenir = Math.max(0, t.tin - t.pin);
    const evCount = upList.length;

    // Même périmètre d’échéances annuelles que le Bilan, sans annualiser un crédit.
    const annuals=window.ORION_INTELLIGENCE.advanced(bilanV73(),{omitDecisions:true}).rendezvousAdvanced;
    const annualTotal=annuals.reduce((sum,a)=>sum+Core.cents(a.amount),0)/100;
    const reserved=annuals.reduce((sum,a)=>sum+Core.cents(a.allocated),0)/100;
    const remainToPlan=annuals.reduce((sum,a)=>sum+Core.cents(a.remaining),0)/100;
    const securityReserve=(extra.pockets||[]).some(p=>p.security||p===securityPocket());
    const reservedPct=annualTotal>0?Math.round(reserved/annualTotal*100):0;
    const monthlyEq=remainToPlan/12;
    // ---- Palette spec (scopée .pl-premium) : classes couleur par type ----
    const typeClass = ev => ev.kind === 'income' ? 'c-rev' : ev.kind === 'birthday' || ev.kind === 'event' ? 'c-ann' : ev.annual ? 'c-year' : (ev.install || ev.cat === 'credits') ? 'c-cred' : 'c-dep';

    // ---- Bloc 1 : toolbar ----
    const toolbar = `<div class="pl-top"><button type="button" class="pl-addbtn" data-add-event><span aria-hidden="true">＋</span> Ajouter</button></div>`;

    // ---- Bloc 2 rendu ----
    const heroCard = `<section class="pl-hero">
      <div class="pl-hero-head"><span>À venir · ${ML[month].toLowerCase()}</span></div>
      <div class="pl-hero-amt">${eur(aVenir)}</div>
      <div class="pl-hero-sub">Sorties et budgets prévus à venir</div>
      <div class="pl-hero-sep"></div>
      <div class="pl-hero-metrics">
        <div><small>Revenus à venir</small><b>${eur(revAvenir)}</b></div>
        <div><small>Événements à venir</small><b>${evCount}</b></div>
      </div>
    </section>`;

    // ---- Bloc 3 : calendrier (vues Jour/Semaine/Mois) + filtres ----
    const seg = `<div class="pl-seg">
      <button class="${planView === 'day' ? 'active' : ''}" data-plan-view="day">Jour</button>
      <button class="${planView === 'week' ? 'active' : ''}" data-plan-view="week">Semaine</button>
      <button class="${planView === 'month' ? 'active' : ''}" data-plan-view="month">Mois</button>
    </div>`;
    const chip = (id, label, color) => `<button class="pl-chip ${planFilter === id ? 'active' : ''}" data-plan-filter="${id}">${color ? `<span class="pl-chip-dot ${color}"></span>` : ''}${label}</button>`;
    const chips = `<div class="pl-chips">${chip('all', 'Tout')}${chip('expense', 'Dépenses', 'c-dep')}${chip('income', 'Revenus', 'c-rev')}${chip('credit', 'Crédits', 'c-cred')}${chip('birthday', 'Anniversaires', 'c-ann')}${chip('annual', 'Annuelles', 'c-year')}</div>`;

    let calInner = '', periodTitle = '', periodItems = [];
    if (planView === 'month') {
      const firstDow = (new Date(year, month, 1).getDay() + 6) % 7;
      const prevLast = lastDayOfMonth(month === 0 ? year - 1 : year, (month + 11) % 12);
      let cells = '';
      for (let i = 0; i < firstDow; i++) cells += `<div class="pl-cell out"><span class="dn">${prevLast - firstDow + i + 1}</span></div>`;
      for (let d = 1; d <= last; d++) {
        const ds = iso(year, month, d);
        const dots = planColorsForISO(ds);
        const isToday = todayD.getFullYear() === year && todayD.getMonth() === month && todayD.getDate() === d;
        const sel = d === planDay;
        cells += `<button type="button" class="pl-cell ${sel ? 'sel' : ''} ${isToday ? 'today' : ''}" ${isToday?'aria-current="date"':''} aria-label="${esc(dateLabelLong(ds))}" data-plan-cursor="${ds}"><span class="dn">${d}</span><span class="pl-cd" aria-hidden="true">${dots.map(c => `<i class="dot ${c}"></i>`).join('')}</span></button>`;
      }
      calInner = `<div class="pl-calhead"><button data-plan-shift="-1">‹</button><b>${ML[month]} ${year}</b><button data-plan-shift="1">›</button></div>
        ${seg}
        <div class="pl-grid">${['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map(x => `<span class="wk">${x}</span>`).join('')}${cells}</div>
        <button class="pl-today" data-plan-today>◎ Aujourd’hui</button>
        ${chips}`;
      periodTitle = `Ce mois`;
      for (let d = 1; d <= last; d++) periodItems.push(...planItemsForISO(iso(year, month, d)));
    } else {
      const center = new Date(year, month, planDay);
      const dow = (center.getDay() + 6) % 7; const monday = new Date(center); monday.setDate(center.getDate() - dow);
      let strip = '';
      for (let i = 0; i < 7; i++) {
        const dd = new Date(monday); dd.setDate(monday.getDate() + i);
        const ds = iso(dd.getFullYear(), dd.getMonth(), dd.getDate());
        const inMonth = dd.getMonth() === month && dd.getFullYear() === year;
        const sel = planView === 'day' && dd.getDate() === planDay && inMonth;
        const isToday = dd.getFullYear() === todayD.getFullYear() && dd.getMonth() === todayD.getMonth() && dd.getDate() === todayD.getDate();
        const dots = planColorsForISO(ds);
        strip += `<button type="button" class="pl-day ${sel ? 'sel' : ''} ${isToday ? 'today' : ''} ${inMonth ? '' : 'out'}" ${isToday?'aria-current="date"':''} aria-label="${esc(dateLabelLong(ds))}" data-plan-cursor="${ds}">
          <span class="wd">${['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'][i]}</span><span class="dn">${dd.getDate()}</span>
          <span class="pl-daydots">${dots.map(c => `<i class="dot ${c}"></i>`).join('')}</span></button>`;
      }
      calInner = `<div class="pl-calhead"><button data-plan-shift="-1">‹</button><b>${ML[month]} ${year}</b><button data-plan-shift="1">›</button></div>
        ${seg}
        <div class="pl-stripwrap"><button class="pl-nav" data-plan-shift="-1">‹</button><div class="pl-strip">${strip}</div><button class="pl-nav" data-plan-shift="1">›</button></div>
        <button class="pl-today" data-plan-today>◎ Aujourd’hui</button>
        ${chips}`;
      if (planView === 'day') {
        periodItems = planItemsForISO(iso(year, month, planDay));
        periodTitle = center.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
      } else {
        for (let i = 0; i < 7; i++) { const dd = new Date(monday); dd.setDate(monday.getDate() + i); planItemsForISO(iso(dd.getFullYear(), dd.getMonth(), dd.getDate())).forEach(x => periodItems.push(x)); }
        periodTitle = 'Cette semaine';
      }
    }
    const calCard = `<section class="pl-card pl-cal">${calInner}</section>`;

    // ---- Bloc 4 : événements de la période ----
    const periodRow = ev => {
      const cls = typeClass(ev);
      const personal = ev.kind === 'birthday' || ev.kind === 'event';
      const glyph = personal ? (ev.emoji || (ev.kind === 'birthday' ? '🎂' : '🎉')) : (CAT_EMOJI[ev.cat] || '✨');
      const sub = ev.kind === 'expense' ? `${esc(CATS[ev.cat] || 'Autres')}` : ev.kind === 'income' ? 'Revenu' : (ev.note ? esc(ev.note) : 'Événement personnel');
      const attr = ev.ref && ev.ref.creditProjection ? `data-rc2-credit="${esc(ev.ref.templateId)}"` : ev.kind === 'expense' && ev.idx >= 0 ? `data-edit-tx="expense" data-index="${ev.idx}"` : ev.kind === 'income' && ev.idx >= 0 ? `data-edit-tx="income" data-index="${ev.idx}"` : ev.bidx != null ? `data-edit-birthday="${ev.bidx}"` : ev.eidx != null ? `data-edit-event="${ev.eidx}"` : '';
      return `<div class="pl-ev ${attr ? 'clickable' : ''}" ${attr}>
        <span class="pl-ev-ico ${personal ? 'perso' : ''}">${esc(glyph)}</span>
        <div class="pl-ev-main"><small class="pl-ev-date ${cls}">${dateLabel(ev.dueDate)}</small><b>${esc(ev.name || 'Sans libellé')}</b><small>${sub}</small></div>
        <strong class="pl-ev-amt ${cls}">${ev.sign || ''}${eur(Math.abs(ev.amount))}</strong>
      </div>`;
    };
    const eventsCard = `<section class="pl-card">
      <div class="pl-cardhead"><h2 style="text-transform:${planView === 'day' ? 'capitalize' : 'none'}">${esc(periodTitle)}</h2><span class="pl-count">${periodItems.length}</span></div>
      ${periodItems.length ? periodItems.map(periodRow).join('') : `<div class="pl-empty">Aucun événement prévu.<br><button class="pl-link" data-add-event>＋ Ajouter un événement</button></div>`}
    </section>`;

    // ---- Bloc 5 : prochaines échéances ----
    const nextDue = projectRange(90).filter(r => !r.paid && !r.isBirthday && !r.isEvent).sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
    const plExpanded = localStorage.getItem('orion_pl_due_expanded') === '1';
    const dueShown = plExpanded ? nextDue : nextDue.slice(0, 3);
    const dueRow = r => { const ip=instProgress(r); const credit=r.cat==='credits'||!!ip;
      const attr=r.creditProjection?`data-rc2-credit="${esc(r.templateId)}"`:`data-plan-cursor="${esc(r.dueDate)}"`;
      return `<button type="button" class="pl-due clickable" ${attr}>
      <span class="pl-due-date">${esc(dateLabel(r.dueDate))}</span>
      <span class="pl-due-main"><b>${esc(r.name)}</b><small>${esc(CATS[r.cat]||'Autres')}${ip?` · Échéance ${ip.n}/${ip.tot}`:''}</small></span>
      <strong class="pl-due-amt ${credit?'c-cred':'c-dep'}">-${eur(r.amount)}</strong></button>`; };
    const dueCard = nextDue.length ? `<section class="pl-card">
      <div class="pl-cardhead"><h2>Prochaines échéances</h2>${nextDue.length > 3 ? `<button class="pl-link" data-pl-due-toggle>${plExpanded ? 'Réduire' : 'Voir tout ›'}</button>` : ''}</div>
      ${dueShown.map(dueRow).join('')}
    </section>` : '';

    // ---- Bloc 6 rendu — fidèle au prototype ChatGPT (icônes vectorielles, carte blanche, réserve de sécurité à part) ----
    const fmtNb = s => s.replace(/[  ]/g, ' '); // espace de milliers visible (comme le prototype)
    const eur0 = v => fmtNb(Math.round(num(v)).toLocaleString('fr-FR')) + ' €';
    const ANT_ICONS = {
      shield: '<path d="M12 3 5 5.5V11c0 4 2.9 6.9 7 8.2 4.1-1.3 7-4.2 7-8.2V5.5L12 3Z"/>',
      plane: '<path d="M21 15v-1.8l-7.5-4.6V3.4a1.5 1.5 0 0 0-3 0v5.2L3 13.2V15l7.5-2.3V17l-1.9 1.4V20l2.9-.9 2.9.9v-1.6L13.5 17v-4.3L21 15Z"/>',
      car: '<path d="M5 12l1.3-3.6A2 2 0 0 1 8.2 7h7.6a2 2 0 0 1 1.9 1.4L19 12v4h-1.6a1.7 1.7 0 0 1-3.3 0H8.9a1.7 1.7 0 0 1-3.3 0H5v-4Z"/><circle cx="8" cy="16" r="1.4"/><circle cx="16" cy="16" r="1.4"/>',
      home: '<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-5h-6v5H5a1 1 0 0 1-1-1v-8Z"/>',
      card: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/>',
      heart: '<path d="M12 20s-7-4.5-7-9.5A3.5 3.5 0 0 1 12 7a3.5 3.5 0 0 1 7 3.5C19 15.5 12 20 12 20Z"/>',
      tv: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M8 3l4 3 4-3"/>',
      calendar: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 9h16M8 3v4M16 3v4"/>'
    };
    const antIcon = (name, cat) => { const n = (name || '').toLowerCase(); if (/vacance|voyage|avion|s[ée]jour/.test(n)) return 'plane'; if (/assur/.test(n)) return 'shield'; if (/entretien|voiture|auto|v[ée]hicule|r[ée]vision|cont[rô]le/.test(n)) return 'car'; return ({ assurances: 'shield', transport: 'car', loisirs: 'plane', logement: 'home', credits: 'card', sante: 'heart', abonnements: 'tv' })[cat] || 'calendar'; };
    const fullDate = ds => { const d = new Date(ds + 'T12:00:00'); return Number.isFinite(d.getTime()) ? d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) : ''; };
    const antRow = a => `<div class="ant-row">
      <span class="ant-ico"><svg viewBox="0 0 24 24" fill="none" stroke="#087454" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">${ANT_ICONS[antIcon(a.name, a.cat)]}</svg></span>
      <div class="ant-row-main"><b>${esc(a.name)}</b><small>${esc(fullDate(a.date))}${a.dueInDays<0?' · En retard':''}</small></div>
      <strong class="ant-row-amt">${eur(a.amount)}</strong>
    </div>`;
    const demoMode = localStorage.getItem('orion_demo_mode') === '1';
    const anticipCard = annualTotal > 0 ? `<section class="pl-anticip">
      <h2 class="ant-title">Anticiper mes dépenses</h2>
      <div class="ant-sub">Les 12 prochains mois${annuals.some(x=>x.dueInDays<0)?' et échéances en retard':''}${demoMode ? ' · Exemple fictif' : ''}</div>
      <div class="ant-card">
        <div class="ant-total-lbl">Dépenses à anticiper</div>
        <div class="ant-total">${fmtNb(eur(annualTotal))}</div>
        <div class="ant-subcards">
          <div class="ant-subcard spec"><small>Réservé spécifiquement</small><b>${eur(reserved)}</b></div>
          <div class="ant-subcard rest"><small>Reste à prévoir</small><b>${eur(remainToPlan)}</b></div>
        </div>
        <div class="ant-bar"><span style="width:${Math.max(reservedPct, reserved > 0 ? 4 : 0)}%"></span></div>
        <div class="ant-list">${annuals.map(antRow).join('')}</div>
        <div class="ant-sep"></div>
        <div class="ant-eq-lbl">Équivalent mensuel moyen</div>
        <div class="ant-eq">${eur(monthlyEq)}/mois</div>
        <div class="ant-note">Cette moyenne ne garantit pas que chaque échéance sera couverte à temps.</div>
      </div>
      ${securityReserve > 0 ? `<div class="ant-security">
        <span class="ant-security-ic"><svg viewBox="0 0 24 24" fill="none" stroke="#087454" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M12 3 5 5.5V11c0 4 2.9 6.9 7 8.2 4.1-1.3 7-4.2 7-8.2V5.5L12 3Z"/><path d="m9 11 2 2 4-4"/></svg></span>
        <div><b>Réserve de sécurité protégée</b><small>Elle reste indépendante des dépenses annuelles, sauf affectation explicite.</small></div>
      </div>` : ''}
    </section>` : `<section class="pl-card pl-anticip"><h2>Anticiper mes dépenses</h2><p class="ant-note">Aucune dépense annuelle à venir identifiée. Les crédits et paiements fractionnés restent dans les échéances.</p></section>`;

    // ---- Bloc 7 : conseil ORION ----
    const ins = planInsights();
    const adviceCard = ins.length ? `<section class="pl-card pl-advice"><h2>✦ Conseil ORION</h2><p>${ins[0].text}</p>${ins.length > 1 ? `<p class="pl-advice-cta">${esc(ins[1].text)}</p>` : ''}</section>` : '';

    $('#view').innerHTML = `<main class="pl-premium">
      ${toolbar}
      ${heroCard}
      ${calCard}
      ${eventsCard}
      ${dueCard}
      ${anticipCard}
      ${adviceCard}
    </main>`;

    const dueToggle = $('#view').querySelector('[data-pl-due-toggle]');
    if (dueToggle) dueToggle.addEventListener('click', () => { localStorage.setItem('orion_pl_due_expanded', plExpanded ? '0' : '1'); render(); });
  }

  /* =====================================================================
     MOTEUR D'ANALYSE CENTRALISÉ — lecture seule des vraies données.
     Réel = payé / reçu / épargne validée. Prévu = montants planifiés.
     Ne JAMAIS inventer de mois : seuls les mois réellement présents comptent.
     ===================================================================== */
  function anFirstKey() {
    const ks = Object.keys(budget.monthlyData).filter(k => { const m = budget.monthlyData[k]; return (m.income && m.income.length) || (m.expenses && m.expenses.length) || (m.savings && m.savings.paid); }).sort();
    return ks[0] || key();
  }
  function anMonthAgg(k) {
    const m = budget.monthlyData[k];
    if (!m) return { key: k, has: false, income: 0, expense: 0, saved: 0, realizedSav: 0, incomePlan: 0, expensePlan: 0, cats: {}, fixed: 0 };
    const t = totals(m);
    const realizedSav = (m.savings && m.savings.paid) ? num(m.savings.amount) : 0;
    const fixed = (m.expenses || []).filter(r => r.paid && (r.recurring || r.templateId)).reduce((s, r) => s + num(r.amount), 0);
    const has = !!((m.income && m.income.length) || (m.expenses && m.expenses.length) || realizedSav > 0);
    return { key: k, has, income: t.pin, expense: t.pex, saved: t.pin - t.pex, realizedSav, incomePlan: t.tin, expensePlan: t.tex, cats: catTotals(m, true), fixed };
  }
  function anRangeKeys(period) {
    const selKey = key(); let start, end = selKey;
    if (period === 'month') start = selKey;
    else if (period === '3m') start = monthKeyAdd(selKey, -2);
    else if (period === '6m') start = monthKeyAdd(selKey, -5);
    else if (period === '12m') start = monthKeyAdd(selKey, -11);
    else if (period === 'year') { const y = anYear || year; start = `${y}-01`; end = (y === year) ? selKey : `${y}-12`; }
    else { start = anFirstKey(); end = selKey; } // all
    const keys = []; let c = start, g = 0; while (c <= end && g < 600) { keys.push(c); c = monthKeyAdd(c, 1); g++; }
    return { keys, start, end };
  }
  function anPrevCats(prevKeys) { const o = {}; prevKeys.map(anMonthAgg).filter(x => x.has).forEach(x => { for (const c in x.cats) o[c] = (o[c] || 0) + x.cats[c]; }); return o; }
  function analysisEngine(period = anPeriod) {
    const { keys, start, end } = anRangeKeys(period);
    const months = keys.map(anMonthAgg);
    const avail = months.filter(x => x.has);
    const n = avail.length || 1;
    const S = f => avail.reduce((s, x) => s + f(x), 0);
    const incomeReal = S(x => x.income), expenseReal = S(x => x.expense), saved = incomeReal - expenseReal, realizedSav = S(x => x.realizedSav);
    const incomePlan = S(x => x.incomePlan), expensePlan = S(x => x.expensePlan);
    const retention = incomeReal > 0 ? (saved / incomeReal) * 100 : 0;
    const cats = Object.create(null); avail.forEach(x => { for (const c in x.cats) cats[c] = (cats[c] || 0) + x.cats[c]; });
    const averages = { income: incomeReal / n, expense: expenseReal / n, saved: saved / n };
    const fixed = S(x => x.fixed), fixedAvg = fixed / n, fixedRate = incomeReal > 0 ? (fixed / incomeReal) * 100 : 0;
    // Période précédente comparable (même longueur, juste avant)
    const len = keys.length, prevEnd = monthKeyAdd(start, -1), prevKeys = [];
    let c = monthKeyAdd(prevEnd, -(len - 1)), g = 0; while (c <= prevEnd && g < 600) { prevKeys.push(c); c = monthKeyAdd(c, 1); g++; }
    const prevAvail = prevKeys.map(anMonthAgg).filter(x => x.has);
    const pS = f => prevAvail.reduce((s, x) => s + f(x), 0);
    const prevIncome = pS(x => x.income), prevExpense = pS(x => x.expense), prevSaved = prevIncome - prevExpense;
    const prev = { income: prevIncome, expense: prevExpense, saved: prevSaved, retention: prevIncome > 0 ? (prevSaved / prevIncome) * 100 : 0, has: prevAvail.length > 0, cats: anPrevCats(prevKeys) };
    // Meilleur / pire mois
    let best = null, worst = null, bestRate = null;
    avail.forEach(x => { if (best == null || x.saved > best.saved) best = x; if (worst == null || x.expense > worst.expense) worst = x; const r = x.income > 0 ? x.saved / x.income : -1; if (bestRate == null || r > (bestRate.income > 0 ? bestRate.saved / bestRate.income : -1)) bestRate = x; });
    // Non mensuelles (trim/sem/annuelles) + échéanciers
    const nonMonthly = (budget.recurringTemplates || []).filter(t => t.kind === 'expense' && num(t.installments) === 0 && t.freq !== 'once' && Math.max(1, num(t.interval) || 1) > 1);
    const nonMonthlyYear = nonMonthly.reduce((s, t) => s + (num(t.amount) * 12) / Math.max(1, num(t.interval) || 1), 0);
    const subsMonthly = avail.length ? (cats.abonnements || 0) / n : 0;
    return { period, keys, start, end, months, avail, n: avail.length, incomeReal, expenseReal, saved, realizedSav, incomePlan, expensePlan, retention, cats, averages, fixed, fixedAvg, fixedRate, prev, best, worst, bestRate, firstKey: anFirstKey(), nonMonthlyYear, subsMonthly };
  }
  function anDelta(cur, prev, lowerIsBetter) {
    if (!isFinite(prev) || prev === 0) return null;
    const pct = Math.round(((cur - prev) / Math.abs(prev)) * 100);
    if (pct === 0) return { pct: 0, better: null, arrow: '→', cls: 'muted' };
    const better = lowerIsBetter ? cur < prev : cur > prev;
    return { pct, better, arrow: cur > prev ? '↑' : '↓', cls: better ? 'pos' : 'neg' };
  }
  function anMonthLabel(k, short) { const [y, m] = k.split('-').map(Number); return short ? ML[m - 1].slice(0, 3) : `${ML[m - 1]} ${y}`; }

  /* ---- Graphique SVG (lignes revenus/dépenses/conservé), responsive & tactile ---- */
  function anLineChart(points) {
    // points: [{label, income, expense, saved, key}]
    const W = 320, H = 168, padL = 30, padR = 10, padT = 12, padB = 22;
    const iw = W - padL - padR, ih = H - padT - padB;
    const series = [['income', 'an-line-income', 'var(--an-green)'], ['expense', 'an-line-expense', 'var(--an-red)'], ['saved', 'an-line-saved', 'var(--an-blue)']].filter(s => !anHidden[s[0]]);
    let maxV = 1, minV = 0;
    points.forEach(p => { ['income', 'expense', 'saved'].forEach(k => { if (!anHidden[k]) { maxV = Math.max(maxV, p[k]); minV = Math.min(minV, p[k]); } }); });
    const niceMax = Math.ceil(maxV / 500) * 500 || 500; const lo = Math.min(0, minV);
    const X = i => padL + (points.length <= 1 ? iw / 2 : (i / (points.length - 1)) * iw);
    const Y = v => padT + ih - ((v - lo) / (niceMax - lo)) * ih;
    const path = k => points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(p[k]).toFixed(1)}`).join(' ');
    // grille + libellés Y
    let grid = '', ylab = '';
    for (let g = 0; g <= 3; g++) { const v = lo + (niceMax - lo) * g / 3; const yy = Y(v); grid += `<line class="an-grid" x1="${padL}" y1="${yy.toFixed(1)}" x2="${W - padR}" y2="${yy.toFixed(1)}"/>`; ylab += `<text class="an-axis" x="2" y="${(yy + 3).toFixed(1)}">${v >= 1000 ? (v / 1000).toFixed(v % 1000 ? 1 : 0) + 'k' : Math.round(v)}</text>`; }
    // libellés X (max ~7)
    const step = Math.ceil(points.length / 7);
    const xlab = points.map((p, i) => (i % step === 0 || i === points.length - 1) ? `<text class="an-axis" text-anchor="middle" x="${X(i).toFixed(1)}" y="${H - 6}">${p.label}</text>` : '').join('');
    const areas = series.map(([k]) => { const col = k === 'income' ? 'var(--an-green)' : k === 'expense' ? 'var(--an-red)' : 'var(--an-blue)'; return `<path class="an-area" fill="${col}" d="${path(k)} L${X(points.length - 1).toFixed(1)} ${(padT + ih).toFixed(1)} L${X(0).toFixed(1)} ${(padT + ih).toFixed(1)} Z"/>`; }).join('');
    const lines = series.map(([k, cls]) => `<path class="${cls}" d="${path(k)}"/>`).join('');
    const dots = series.map(([k]) => points.map((p, i) => `<circle class="an-dot" cx="${X(i).toFixed(1)}" cy="${Y(p[k]).toFixed(1)}" r="3" fill="${k === 'income' ? 'var(--an-green)' : k === 'expense' ? 'var(--an-red)' : 'var(--an-blue)'}"/>`).join('')).join('');
    const hits = points.map((p, i) => `<rect class="an-hit" data-an-pt="${i}" x="${(X(i) - iw / (points.length * 2 || 1)).toFixed(1)}" y="${padT}" width="${(iw / (points.length || 1)).toFixed(1)}" height="${ih}"/>`).join('');
    let tip = '';
    if (anTip != null && points[anTip]) {
      const p = points[anTip]; const leftPct = (X(anTip) / W) * 100;
      tip = `<div class="an-tip" style="left:${leftPct}%;top:6px">${p.label}${!anHidden.income ? `<br><i style="background:var(--an-green)"></i>Rev. <b>${eur(p.income)}</b>` : ''}${!anHidden.expense ? `<br><i style="background:var(--an-red)"></i>Dép. <b>${eur(p.expense)}</b>` : ''}${!anHidden.saved ? `<br><i style="background:var(--an-blue)"></i>Cons. <b>${eur(p.saved)}</b>` : ''}</div>`;
    }
    return `<div class="an-svg-wrap"><svg class="an-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${grid}${ylab}${areas}${lines}${dots}${xlab}${hits}</svg>${tip}</div>`;
  }

  function anChartPoints(E) {
    // Mois actuel → points hebdomadaires ; sinon un point par mois disponible.
    if (E.period === 'month') {
      const m = monthObj(); const last = lastDayOfMonth(year, month);
      const weeks = [[1, 7], [8, 14], [15, 21], [22, last]];
      return weeks.map((w, i) => {
        let inc = 0, exp = 0;
        (m.income || []).forEach(r => { const d = r.dueDate ? +r.dueDate.slice(-2) : 1; if ((r.paid || isAutoIncome(r)) && d >= w[0] && d <= w[1]) inc += num(r.amount); });
        (m.expenses || []).forEach(r => { const d = r.dueDate ? +r.dueDate.slice(-2) : 1; if (r.paid && d >= w[0] && d <= w[1]) exp += num(r.amount); });
        return { label: 'S' + (i + 1), income: inc, expense: exp, saved: inc - exp, key: key() };
      });
    }
    const pts = E.months.map(x => ({ label: anMonthLabel(x.key, true), income: x.income, expense: x.expense, saved: x.saved, key: x.key, has: x.has }));
    return pts.length ? pts : [{ label: anMonthLabel(key(), true), income: 0, expense: 0, saved: 0, key: key() }];
  }

  function renderAnalysis() {
    setTitle('Analyse');
    const eu = v => Math.round(num(v)).toLocaleString('fr-FR').replace(/[  ]/g, ' ') + ' €';
    const sum = a => a.reduce((x, y) => x + num(y), 0);
    const demoMode = localStorage.getItem('orion_demo_mode') === '1';

    // Série mensuelle réelle d'une année (revenus reçus, dépenses réglées) — virements internes exclus (hors bgt4).
    function monthlySeries(yr) {
      const now = new Date();
      const upto = yr === now.getFullYear() ? now.getMonth() : yr < now.getFullYear() ? 11 : -1;
      const inc = [], exp = [], labels = [], keys = [], has = [], catsM = [];
      for (let m = 0; m <= upto; m++) {
        const k = `${yr}-${p2(m + 1)}`, a = anMonthAgg(k), stored=budget.monthlyData[k];
        // Planned rows alone do not establish received/paid activity; explicit paid zero is known.
        const observed=[...(stored?.income || []),...(stored?.expenses || [])].some(row=>row.paid===true);
        inc.push(a.income); exp.push(a.expense); labels.push(ML[m].slice(0, 3));
        keys.push(k); has.push(observed); catsM.push(a.cats || {});
      }
      return { inc, exp, labels, keys, has, catsM };
    }

    const selY = anYear || year;
    const sY = monthlySeries(selY);
    const pYr = selY - 1;
    const pY = monthlySeries(pYr);
    if (!sY.has.some(Boolean)) {
      const yearsWithData0 = [...new Set(Object.keys(budget.monthlyData).map(k => +k.slice(0, 4)))].sort();
      $('#view').innerHTML = `<main class="an2-premium">${yearSelector(yearsWithData0, selY)}<section class="an2-card"><div class="an2-empty">Pas encore de données pour ${selY}.<br><button class="an2-link" data-go="transactions">Ajoute tes revenus et dépenses ›</button></div></section></main>`;
      return;
    }

    // Fenêtre affichée (range) sur l'année sélectionnée
    const nShow = Math.max(1, Math.min(anRange, sY.inc.length));
    const sl = a => a.slice(a.length - nShow);
    const eS = sl(sY.exp), iS = sl(sY.inc), labs = sl(sY.labels), ks = sl(sY.keys), hS = sl(sY.has);
    const net = iS.map((v, i) => v - eS[i]);
    const monthIdx = ks.map(k => +k.slice(5, 7) - 1);
    // Année précédente, mêmes mois (périodes équivalentes)
    const pExp = monthIdx.map(mi => pY.exp[mi] || 0), pInc = monthIdx.map(mi => pY.inc[mi] || 0);
    const pNet = pInc.map((v, i) => v - pExp[i]);
    const pHas = monthIdx.map(mi=>!!pY.has[mi]);
    const pHasShown = pHas.some(Boolean);
    const common = hS.map((h,i)=>h&&pHas[i]);

    const metricArr = anMetric === 'Dépenses' ? eS : anMetric === 'Revenus' ? iS : net;
    const pMetric = anMetric === 'Dépenses' ? pExp : anMetric === 'Revenus' ? pInc : pNet;
    const compareOn = anCompare && pHasShown;

    // Totaux année entière (hero)
    const incTot = sum(sY.inc), expTot = sum(sY.exp), netTot = incTot - expTot;

    // Catégories réelles sur la fenêtre affichée
    const catsAgg = Object.create(null);
    ks.forEach(k => { const c = anMonthAgg(k).cats; for (const x in c) catsAgg[x] = (catsAgg[x] || 0) + num(c[x]); });
    const catKeys = Object.keys(catsAgg).filter(c => catsAgg[c] > 0).sort((a, b) => catsAgg[b] - catsAgg[a]);
    const settledDetails = () => {
      const rows = ks.slice().reverse().flatMap(k => (budget.monthlyData[k]?.expenses || [])
        .filter(row => row.paid === true).map(row => ({row, k})));
      return rows.length ? rows.map(({row, k}) =>
        `<div class="an2-catrow" data-an2-settled><div class="an2-catmid"><b>${esc(row.name || 'Sans libellé')}</b><small>${esc(row.paidDate || 'Mois ' + k)}</small></div><div class="an2-catright"><div class="an2-catval">${eur(num(row.amount))}</div><small>${esc(CATS[row.cat] || 'Autres')}</small></div></div>`).join('')
        : '<div class="an2-empty">Aucune dépense réglée sur la période.</div>';
    };
    const catTop = catKeys.slice(0, 5); const catOther = catKeys.slice(5).reduce((s, c) => s + catsAgg[c], 0);
    const catTot = sum(catKeys.map(c => catsAgg[c])) || 1;

    // ---------- Constructeurs SVG (style prototype) ----------
    const C_POS = '#285e49', C_NEG = '#b65c69', PIE = ['#285e49', '#70b99c', '#d9aa58', '#8b82bf', '#b8cec2'];
    // Icônes vectorielles + couleur par catégorie (pastille), fidèles au prototype
    const AN_ICON = {
      logement: '<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
      alimentation: '<circle cx="9" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/><path d="M3 4h2l2.3 11.2a1 1 0 0 0 1 .8h8.4a1 1 0 0 0 1-.8L21 8H6"/>',
      credits: '<path d="M4 10h16M4 10 12 4l8 6M6 10v7M10 10v7M14 10v7M18 10v7M4 19h16"/>',
      transport: '<path d="M5 15v-3l2-5h10l2 5v3M5 15h14M5 15v2M19 15v2"/><circle cx="8" cy="15.5" r="1.3"/><circle cx="16" cy="15.5" r="1.3"/>',
      transports: '<path d="M5 15v-3l2-5h10l2 5v3M5 15h14M5 15v2M19 15v2"/><circle cx="8" cy="15.5" r="1.3"/><circle cx="16" cy="15.5" r="1.3"/>',
      sante: '<path d="M12 5v14M5 12h14"/>',
      loisirs: '<circle cx="12" cy="12" r="7"/><path d="M12 8v4l2.5 2"/>',
      abonnements: '<rect x="4" y="6" width="16" height="11" rx="2"/><path d="M9 20h6"/>',
      assurances: '<path d="M12 4 5 7v5c0 4 3 6.5 7 8 4-1.5 7-4 7-8V7z"/>',
      enfants: '<circle cx="12" cy="8" r="2.5"/><path d="M8 20c0-3 1.8-5 4-5s4 2 4 5"/>',
      autres: '<circle cx="8" cy="8" r="1.4"/><circle cx="16" cy="8" r="1.4"/><circle cx="8" cy="16" r="1.4"/><circle cx="16" cy="16" r="1.4"/>'
    };
    const AN_CAT_COLOR = { logement: '#285e49', alimentation: '#56B895', credits: '#D9AA58', transport: '#8B82BF', transports: '#8B82BF', sante: '#C65369', loisirs: '#2F9E8F', abonnements: '#6E8BB0', assurances: '#5E9E7E', enfants: '#C98A3A', autres: '#8AA89B' };
    // Icônes vectorielles des 3 modes (ligne cumulée · histogramme · circulaire)
    const AN_MODE_ICON = [
      '<polyline points="3 15 8 10 12 12 20 4"/><circle cx="3" cy="15" r="1.1" fill="currentColor" stroke="none"/><circle cx="8" cy="10" r="1.1" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="20" cy="4" r="1.1" fill="currentColor" stroke="none"/>',
      '<rect x="3.5" y="12" width="3.4" height="8" rx="1"/><rect x="10.3" y="7" width="3.4" height="13" rx="1"/><rect x="17.1" y="10" width="3.4" height="10" rx="1"/>',
      '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M12 3v9h9"/>'
    ];
    const anCatRow = (c, val, idx, isOther) => {
      const col = isOther ? '#8AA89B' : (AN_CAT_COLOR[c] || PIE[idx % 5]);
      const ic = isOther ? AN_ICON.autres : (AN_ICON[c] || AN_ICON.autres);
      const q = Math.round(val / catTot * 100);
      return `<div class="an2-catrow"><span class="an2-pastille" style="color:${col}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ic}</svg></span>
        <div class="an2-catmid"><b>${esc(isOther ? 'Autres' : (CATS[c] || c))}</b><div class="an2-bar"><i style="width:${Math.max(3, q)}%;background:${col}"></i></div></div>
        <div class="an2-catright"><div class="an2-catval">${eu(val)}<span class="an2-chev">›</span></div><small>${q} %</small></div></div>`;
    };
    function scale(values, top, bottom){
      const lo=Math.min(0,...values),hi=Math.max(0,...values);
      return v=>hi===lo?(top+bottom)/2:bottom-(v-lo)/(hi-lo)*(bottom-top);
    }
    function barsSvg(a, w, h, fixed, observed){
      const y=scale(a.filter((_,i)=>observed[i]),3,h-3),zero=y(0),slot=w/Math.max(1,a.length);
      return a.map((v,i)=>{
        const x=i*slot+slot*.18,width=slot*.64;
        if(!observed[i])return '';
        if(v===0)return `<circle cx="${x+width/2}" cy="${zero}" r="1.7" fill="${fixed || C_POS}"/>`;
        return `<rect x="${x}" y="${Math.min(zero,y(v))}" width="${width}" height="${Math.abs(y(v)-zero)}" rx="1.3" fill="${fixed || (v<0?C_NEG:C_POS)}"/>`;
      }).join('');
    }
    const knownValues=metricArr.filter((_,i)=>hS[i]);
    const mean=knownValues.length?sum(knownValues)/knownValues.length:null;
    const changeTxt=compareOn&&common.some(Boolean)?
      `${eu(sum(metricArr.filter((_,i)=>common[i])) - sum(pMetric.filter((_,i)=>common[i])))} par rapport à ${pYr} · ${common.filter(Boolean).length} mois comparables`:
      anCompare?'Aucun mois comparable renseigné':'';
    function evoChart() {
      const W=360,H=164,left=22,right=352,top=9,bottom=134;
      const slot=(right-left)/labs.length, x=i=>left+(i+.5)*slot;
      const cumul=(values,known)=>{let acc=0;return values.map((v,i)=>known[i]?(acc+=v):null);};
      const a=anMode===0?cumul(metricArr,hS):metricArr.map((v,i)=>hS[i]?v:null);
      const b=anMode===0?cumul(pMetric,pHas):pMetric.map((v,i)=>pHas[i]?v:null);
      const y=scale(a.filter(x=>x!==null).concat(compareOn ? b.filter(x=>x!==null) : []),top,bottom);
      const z=y(0);
      let svg='';
      const bar=(v,x0,width,year)=>{
        if(v===null)return '';
        const color=year?'#a7b9ae':(v<0?C_NEG:C_POS);
        if(v===0)return `<circle cx="${x0+width/2}" cy="${z}" r="2" fill="${color}"/>`;
        return `<rect x="${x0}" y="${Math.min(z,y(v))}" width="${width}" height="${Math.abs(y(v)-z)}" rx="1.5" fill="${color}" data-an2-bar="${v<0?'negative':'positive'}" data-an2-series="${year?'prior':'current'}"/>`;
      };
      if(anMode===1){
        const width=slot*(compareOn?.27:.60);
        svg=a.map((v,i)=>bar(v,x(i)-width-(compareOn?0:-width/2),width,false)+(compareOn?bar(b[i],x(i)+1,width,true):'')).join('');
        if(mean!==null)svg+=`<path d="M${left} ${y(mean)}H${right}" stroke="#b99655" stroke-dasharray="3 4"/>`;
      }else if(anMode===0){
        function strokes(values, color, prior){
          let shape='',linked=false;
          for(const [i,v] of values.entries()){
            if(v===null){linked=false;continue;}
            shape+=(linked?'L':'M')+x(i)+','+y(v)+' ';linked=true;
          }
          return `<path d="${shape}" fill="none" stroke="${color}" stroke-width="2.4" ${prior?'stroke-dasharray="4 4"':''}/>`+
            values.map((v,i)=>v!==null?`<circle cx="${x(i)}" cy="${y(v)}" r="2.15" fill="${color}"/>`:'').join('');
        }
        svg=strokes(a,C_POS,false)+(compareOn?strokes(b,'#9aa8a0',true):'');
      }else if(anMetric==='Différence'){
        return '<p class="an2-empty">La différence peut être négative. Choisis les barres ou la courbe pour la voir.</p>';
      }else{
        if(knownValues.some(v=>v<0))return '<p class="an2-empty">Cette période contient des corrections négatives. Choisis les barres ou la courbe.</p>';
        const vals=(anMetric==='Dépenses'&&catTop.length?catTop.map(c=>catsAgg[c]).concat(catOther>0?[catOther]:[]):knownValues).filter(v=>v>0);
        const total=sum(vals);
        if(!total)return '<p class="an2-empty">Aucune répartition à afficher.</p>';
        let off=0;
        svg=vals.map((v,i)=>{const len=v/total*314;const s=`<circle cx="180" cy="72" r="50" fill="none" stroke="${PIE[i%5]}" stroke-width="22" stroke-dasharray="${len} ${314-len}" stroke-dashoffset="${-off}" transform="rotate(-90 180 72)"/>`;off+=len;return s;}).join('')+
          `<text x="180" y="77" text-anchor="middle" font-size="13" fill="#143B2E">${eu(total)}</text>`;
      }
      if(anMode!==2){
        svg+=`<path data-an2-zero d="M${left} ${z}H${right}" stroke="#62776c" stroke-dasharray="3 3"/><text x="1" y="${z+3}" font-size="9" fill="#52685e">0 €</text>`;
        svg+=labs.map((m,i)=>`<text x="${x(i)}" y="154" text-anchor="middle" font-size="9" fill="#52685e">${esc(m)}</text>`).join('');
      }
      return `<svg viewBox="0 0 ${W} ${H}" class="an2-chart" role="img" aria-label="Graphique financier ; valeurs à retrouver dans le résultat par mois">${svg}</svg>`;
    }

    const yearsWithData = [...new Set([...Object.keys(budget.monthlyData).map(k => +k.slice(0, 4)),selY])].sort();
    const chartLabel = anMetric === 'Différence' ? 'Revenus moins dépenses' : anMetric === 'Dépenses' ? 'Total des dépenses réglées' : 'Revenus reçus';
    const noteTxt = anMode === 0 ? 'Cumul des mois renseignés ; la courbe s’interrompt si des données manquent.' : anMode === 1 ? (mean===null?'Moyenne indisponible':'Moyenne des '+knownValues.length+' mois renseignés : '+eu(mean)+'/mois') : 'Répartition des montants renseignés.';

    const seg = (id, items, activeIdx) => `<div class="an2-seg">${items.map((v, i) => `<button class="${i === activeIdx ? 'active' : ''}" data-an2-${id}="${i}">${v}</button>`).join('')}</div>`;

    // Mon évolution annuelle (année courante vs précédente, période équivalente)
    const eqIdx = sY.keys.map(k => +k.slice(5, 7)-1).filter(mi=>sY.has[mi]&&pY.has[mi]);
    const aCurInc=sum(eqIdx.map(mi=>sY.inc[mi])),aCurExp=sum(eqIdx.map(mi=>sY.exp[mi])),aCurNet=aCurInc-aCurExp;
    const aPrevInc=sum(eqIdx.map(mi=>pY.inc[mi])),aPrevExp=sum(eqIdx.map(mi=>pY.exp[mi])),aPrevNet=aPrevInc-aPrevExp;
    const annualAvail=eqIdx.length>0;
    const annRow=(lbl,x,y,lowerBetter)=>{
      const delta=y-x,fav=lowerBetter?delta<=0:delta>=0;
      const norm=Math.max(1,Math.abs(x),Math.abs(y));
      const progress=(v,old)=>`<div class="an2-bar"><i style="width:${Math.abs(v)/norm*100}%;background:${v<0?C_NEG:old?'#bdcbc3':C_POS}"></i></div>`;
      return `<div class="an2-annrow"><b>${lbl}</b>
      <div class="an2-annline"><small>${pYr}</small><span>${eu(x)}</span></div>${progress(x,true)}
      <div class="an2-annline"><small>${selY}</small><span>${eu(y)}</span></div>${progress(y,false)}
      <small class="an2-anndelta ${fav?'pos':'neg'}">${delta>=0?'+':''}${eu(delta)}${x>0&&y>=0?' · '+ Math.abs(delta/x*100).toFixed(1)+' % '+(delta>=0?'de hausse':'de baisse'):''}</small></div>`;
    };

    const keep = sum(net); const keepPct = sum(iS) > 0 ? Math.round(keep / sum(iS) * 100) : null;

    $('#view').innerHTML = `<main class="an2-premium">
      ${yearSelector(yearsWithData, selY)}

      <section class="an2-hero">
        <p class="an2-hero-lbl">Mes finances · Année ${selY < year ? 'entière' : 'en cours'} ${selY}</p>
        <div class="an2-hero-net">${eu(netTot)}</div>
        <p class="an2-hero-sub">Revenus moins dépenses sur la période</p>
        <div class="an2-hero-grid"><div><small>Revenus reçus</small><h2>${eu(incTot)}</h2></div><div><small>Dépenses réglées</small><h2>${eu(expTot)}</h2></div></div>
      </section>

      <div class="an2-grid2">
        <section class="an2-card"><small>↗ Dépenses</small><h2>${eu(expTot)}</h2><svg viewBox="0 0 160 36" class="an2-spark">${barsSvg(sY.exp, 160, 36, '#70b99c', sY.has)}</svg><button class="an2-ghost" data-an2-metric-go="Dépenses">Voir les détails</button></section>
        <section class="an2-card"><small>↙ Revenus</small><h2>${eu(incTot)}</h2><svg viewBox="0 0 160 36" class="an2-spark">${barsSvg(sY.inc, 160, 36, '#285e49', sY.has)}</svg><button class="an2-ghost" data-an2-metric-go="Revenus">Voir les détails</button></section>
      </div>

      <section class="an2-card" id="an2-evolution">
        <div class="an2-row"><h2>Évolution financière</h2><div class="an2-modes">${AN_MODE_ICON.map((ic, i) => `<button class="${i === anMode ? 'active' : ''}" data-an2-mode="${i}" aria-label="${['Courbe cumulée', 'Histogramme', 'Diagramme circulaire'][i]}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ic}</svg></button>`).join('')}</div></div>
        ${seg('metric', ['Dépenses', 'Revenus', 'Différence'], ['Dépenses', 'Revenus', 'Différence'].indexOf(anMetric))}
        <small class="an2-muted">${chartLabel} · ${selY}</small>
        <div class="an2-big">${eu(sum(metricArr))}</div>
        ${changeTxt ? `<small class="an2-change">${changeTxt}</small>` : ''}
        ${evoChart()}
        <small class="an2-muted">${noteTxt}</small>
        ${seg('range', ['1 mois', '6 mois', '1 an'], [1, 6, 12].indexOf(anRange))}
        <label class="an2-check"><input type="checkbox" data-an2-compare ${anCompare ? 'checked' : ''}> Comparer à ${pYr}</label>
        <small class="an2-legend">● Année sélectionnée　<span style="color:#9aa8a0">● Année précédente</span>　<span style="color:#b99655">● Moyenne</span></small>
      </section>

      <section class="an2-card"><h2>Mon résultat par mois</h2><div class="an2-results">${labs.map((m, i) => `<div class="an2-line"><b>${esc(m)}</b>${hS[i] ? `<b class="${net[i] >= 0 ? 'pos' : 'neg'}">${eu(net[i])}</b>` : `<b class="an2-nodata">—</b>`}</div>`).join('')}</div>${hS.some(h => !h) ? `<small class="an2-muted">« — » : aucune donnée enregistrée sur ce mois (distinct d'un montant nul).</small>` : ''}</section>

      <section class="an2-card" id="an2-categories"><h2>Où va mon argent ?</h2>
        ${seg('cat', ['Catégories', 'Détail'], anDetailCats ? 1 : 0)}
        <div class="an2-cats">${anDetailCats ? settledDetails() : catTop.length ? catTop.map((c, i) => anCatRow(c, catsAgg[c], i, false)).join('') + (catOther > 0 ? anCatRow('autres', catOther, 5, true) : '') : '<div class="an2-empty">Aucune dépense sur la période.</div>'}</div>
        ${anDetailCats ? `<small class="an2-muted">Détail par transaction selon les données disponibles sur la période.</small>` : ''}
      </section>

      <section class="an2-card"><h2>Ce que je conserve</h2>
        <div class="an2-big">${keepPct===null?'Non calculé':keepPct+' %'}</div>
        <div class="an2-bar"><i style="width:${Math.max(0, Math.min(100, keepPct))}%"></i></div>
        <small class="an2-muted">Dépensé : ${eu(sum(eS))} · Non dépensé : ${eu(keep)}</small>
        <small class="an2-muted">Ce montant ne représente pas nécessairement ton épargne réelle.</small>
      </section>

      <section class="an2-card an2-advice"><h2>✧ Conseil ORION</h2>
        <p>${!knownValues.length ? 'Aucun encaissement ou règlement renseigné pour les mois affichés.' : keep < 0 ? 'Dans les mois affichés, les dépenses réglées dépassent les revenus reçus de '+eu(-keep)+'. Ce résultat ne représente pas ton solde bancaire.' : 'Dans les mois affichés, la différence entre revenus reçus et dépenses réglées est de '+eu(keep)+'. Elle ne représente pas ton solde bancaire.'}</p>
        <button class="an2-link" data-open-bilan-advice>À retrouver dans le Bilan intelligent ›</button>
      </section>

      <section class="an2-card"><h2>Mon évolution annuelle</h2>
        <small class="an2-muted">${demoMode ? 'Comparaison fictive · ' : 'Comparaison · '}${pYr} / ${selY}${annualAvail?' · '+eqIdx.length+' mois comparables':''}</small>
        ${annualAvail ? `<div class="an2-annual">${annRow('Revenus reçus', aPrevInc, aCurInc, false)}${annRow('Dépenses réglées', aPrevExp, aCurExp, true)}${annRow('Revenus non dépensés', aPrevNet, aCurNet, false)}</div>
        <div class="an2-tile">↗ ${eu(aCurNet - aPrevNet)} ${aCurNet - aPrevNet >= 0 ? 'de plus conservés' : 'conservés en moins'}<br><small>Tes revenus ont ${aCurInc - aPrevInc >= 0 ? 'augmenté' : 'diminué'} de ${eu(Math.abs(aCurInc - aPrevInc))} et tes dépenses ont ${aCurExp - aPrevExp >= 0 ? 'augmenté' : 'diminué'} de ${eu(Math.abs(aCurExp - aPrevExp))}.</small></div>` : `<div class="an2-empty">Comparaison avec ${pYr} indisponible (pas de données sur cette année).</div>`}
      </section>
    </main>`;
  }

  function yearSelector(yearsWithData, selY) {
    const opts = (yearsWithData.length ? yearsWithData : [selY]).slice().reverse().map(y => `<option value="${y}" ${y === selY ? 'selected' : ''}>Année ${y}</option>`).join('');
    return `<select class="an2-year" data-an2-year>${opts}</select>`;
  }

  /* Insights fiables (seuils) — "Ce qui a changé" */
  function anChanges(E) {
    const out = [];
    if (E.prev.has) {
      Object.keys(CATS).forEach(c => {
        const cur = num(E.cats[c]), prv = num(E.prev.cats[c]);
        if (prv >= 20 && Math.abs(cur - prv) >= 20) { const pct = Math.round(((cur - prv) / prv) * 100); if (Math.abs(pct) >= 12) out.push({ icon: cur > prv ? '📈' : '📉', dir: cur > prv ? 'up' : 'down', cat: c, text: `Tes dépenses ${esc(CATS[c].toLowerCase())} ont ${cur > prv ? 'augmenté' : 'diminué'} de ${Math.abs(pct)} % (${cur > prv ? '+' : ''}${eur(cur - prv)}).` }); }
      });
      const dS = E.saved - E.prev.saved;
      if (Math.abs(dS) >= 50) out.push({ icon: dS > 0 ? '💙' : '⚠️', dir: dS > 0 ? 'down' : 'up', text: `Tu as conservé ${dS > 0 ? eur(dS) + ' de plus' : eur(-dS) + ' de moins'} que la période précédente.` });
    }
    (budget.recurringTemplates || []).length && (() => {
      try { installmentItems().forEach(i => { if (i.remainingCount === 0 && i.currentIndex === num(i.installments) - 1) out.push({ icon: '✅', dir: 'down', text: `Ton échéancier « ${esc(i.name)} » est terminé : ${eur(i.amount)}/mois libérés.` }); }); } catch (_) {}
    })();
    if (E.fixedRate >= 50) out.push({ icon: '🏠', dir: 'info', text: `Tes charges fixes représentent ${Math.round(E.fixedRate)} % de tes revenus reçus.` });
    return out;
  }
  function anInsights(E) {
    const out = [];
    if (E.subsMonthly > 0) out.push({ icon: '📺', dir: 'info', text: `Tes abonnements représentent ${eur(E.subsMonthly * 12)} / an (${eur(E.subsMonthly)}/mois).` });
    if (E.avail.length >= 2 && E.worst) { const avg = E.expenseReal / E.n; if (avg > 0 && E.worst.expense > avg * 1.25) out.push({ icon: '🔺', dir: 'up', text: `${anMonthLabel(E.worst.key, true)} a été ${Math.round(((E.worst.expense - avg) / avg) * 100)} % plus coûteux que ta moyenne.` }); }
    if (E.prev.has) { const dp = Math.round((E.retention - E.prev.retention) * 10) / 10; if (Math.abs(dp) >= 3) out.push({ icon: dp > 0 ? '📈' : '📉', dir: dp > 0 ? 'down' : 'up', text: `Ton taux de conservation est passé de ${Math.round(E.prev.retention)} % à ${Math.round(E.retention)} %.` }); }
    if (E.nonMonthlyYear > 0) out.push({ icon: '🗓️', dir: 'info', text: `Tu as ${eur(E.nonMonthlyYear)} de dépenses non mensuelles sur l'année (trimestrielles, annuelles…).` });
    return out;
  }

  /* Drill-down catégorie (période courante) → dépenses → fiche */
  function anCategorySheet(cat) {
    const E = analysisEngine(anPeriod);
    const rows = [];
    E.keys.forEach(k => { const m = budget.monthlyData[k]; if (!m) return; (m.expenses || []).forEach(r => { if ((r.cat || 'autres') === cat && r.paid) rows.push({ r, k, idx: m.expenses.indexOf(r) }); }); });
    const sum = rows.reduce((s, x) => s + num(x.r.amount), 0);
    const perMonth = E.n ? sum / E.n : 0;
    const prevVal = num(E.prev.cats[cat]);
    const d = E.prev.has && prevVal ? anDelta(E.cats[cat] || 0, prevVal, true) : null;
    // Regrouper par libellé
    const byName = {}; rows.forEach(x => { const n = x.r.name || 'Sans nom'; const g = (byName[n] = byName[n] || { sum: 0, sample: x }); g.sum += num(x.r.amount); g.sample = x; /* garder la plus récente (itération chronologique) */ });
    const names = Object.keys(byName).sort((a, b) => byName[b].sum - byName[a].sum);
    openSheet(CATS[cat] || cat, `
      <section class="an-sheet-tot"><small style="color:var(--mut)">Total sur la période</small><br><b>${eur(sum)}</b>
        <div class="an-sheet-sub"><span>${eur(perMonth)} / mois</span>${d ? `<span class="${d.cls}">${d.arrow} ${d.pct > 0 ? '+' : ''}${d.pct} % vs préc.</span>` : ''}</div></section>
      <section class="card" style="margin-top:10px">${names.length ? names.map(n => { const x = byName[n].sample; const id = identityOf(x.r); return `<div class="row clickable" data-an-open-exp="${x.k}" data-an-open-idx="${x.idx}"><div class="brandmark ${id.cls}" style="width:34px;height:34px;flex:0 0 34px">${esc(id.mark)}</div><div class="row-main"><b>${esc(n)}</b><small>${esc(CATS[cat] || cat)} · ${anMonthLabel(x.k, true)}</small></div><b>${eur(byName[n].sum)}</b></div>`; }).join('') : '<div class="empty">Aucune dépense payée dans cette catégorie sur la période.</div>'}</section>`);
  }

  /* Détail d'un mois (depuis le graphique / cartes marquantes) */
  function anMonthSheet(k) {
    const m = budget.monthlyData[k]; if (!m) return;
    const t = totals(m); const saved = t.pin - t.pex; const rate = t.pin ? Math.round((saved / t.pin) * 1000) / 10 : 0;
    const ct = catTotals(m, true); const topCat = Object.keys(ct).sort((a, b) => ct[b] - ct[a])[0];
    const goThisMonth = () => { const [y, mo] = k.split('-').map(Number); year = y; month = mo - 1; };
    openSheet(anMonthLabel(k), `
      <div class="an-kpis" style="margin-top:6px">
        <div class="an-kpi rev"><small>Revenus</small><b>${eur(t.pin)}</b></div>
        <div class="an-kpi dep"><small>Dépenses</small><b>${eur(t.pex)}</b></div>
        <div class="an-kpi cons"><small>Conservé</small><b>${eur(saved)}</b></div>
        <div class="an-kpi rate"><small>Taux</small><b>${rate}%</b></div>
      </div>
      <div class="an-sheet-sub" style="margin:12px 2px">Top catégorie : <b>${topCat ? esc(CATS[topCat] || topCat) + ' (' + eur(ct[topCat]) + ')' : '—'}</b></div>
      <button class="action" data-an-goto-month="${k}">Voir le détail du mois</button>`);
  }

  /* =====================================================================
     MOTEUR D'ÉPARGNE CENTRALISÉ — prévu ≠ réalisé. Source unique : m.savings.
     planned = snapshot d'engagement (additif) sinon engagement live.
     ===================================================================== */
  function rcPocketRate(p,m=monthKeyAdd(svRealKey(),1)){
    const base=hybridProjection&&(extra.rcGoalPlans||[]).some(plan=>m>=plan.start&&m<=plan.end&&(plan.from===p.id||plan.to===p.id)) ? RcGoals.effective({extra},p.id,m)/100 : num(p.monthlyTarget);
    return base+rc4Applied(m).filter(x=>x.pocketId===p.id).reduce((sum,x)=>sum+x.amountCents,0)/100;
  }
  function svBaseEngagement(m=svRealKey()) {
    const base=(extra.pockets || []).reduce((s,p)=>s+num(p.monthlyTarget),0);
    return base+rc4Applied(m).filter(x=>x.kind!=='living').reduce((sum,x)=>sum+x.amountCents,0)/100;
  }
  function svCatchupPerMonth(k) {
    const c = extra.savingsCatchup; if (!c || !c.months) return 0;
    // fenêtre [startKey , startKey+months-1]
    let inWindow = false, cur = c.startKey;
    for (let i = 0; i < c.months; i++) { if (cur === k) { inWindow = true; break; } cur = monthKeyAdd(cur, 1); }
    return inWindow ? num(c.perMonth) : 0;
  }
  function svPlanned(k) { const sv = budget.monthlyData[k] && budget.monthlyData[k].savings; return (sv && sv.planned != null) ? num(sv.planned)+rc4Applied(k).filter(x=>x.kind!=='living').reduce((sum,x)=>sum+x.amountCents,0)/100 : svBaseEngagement(k); }
  function svRealKey() { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}`; }
  function svStatusRaw(k) {
    const sv = budget.monthlyData[k] && budget.monthlyData[k].savings;
    const planned = svPlanned(k), validated = !!(sv && sv.paid), realized = validated ? num(sv.amount) : 0;
    const rk = svRealKey();
    if (k > rk) return { status: 'future', planned, realized, validated };
    if (validated) {
      if (planned <= 0) return { status: realized > 0 ? 'exceeded' : 'none', planned, realized, validated };
      if (realized > planned) return { status: 'exceeded', planned, realized, validated };
      if (realized >= planned) return { status: 'respected', planned, realized, validated };
      if (realized > 0) return { status: 'partial', planned, realized, validated };
      return { status: 'missed', planned, realized, validated };
    }
    if (k < rk) return { status: planned > 0 ? 'missed' : 'none', planned, realized: 0, validated: false };
    return { status: 'topay', planned, realized: 0, validated: false }; // mois courant non validé
  }
  function svStatus(k) { const r = svStatusRaw(k); r.meta = SV_META[r.status]; return r; }
  const SV_META = {
    respected: { sym: '✓', label: 'Respecté', cls: 'respected' }, exceeded: { sym: '★', label: 'Dépassé', cls: 'exceeded' },
    partial: { sym: '◐', label: 'Partiel', cls: 'partial' }, missed: { sym: '✕', label: 'Manqué', cls: 'missed' },
    topay: { sym: '○', label: 'À valider', cls: 'topay' }, future: { sym: '', label: 'À venir', cls: 'future' }, none: { sym: '', label: '—', cls: 'none' }
  };
  function savingsEngine(y) {
    const rows = [];
    for (let m = 0; m < 12; m++) { const k = `${y}-${p2(m + 1)}`; const st = svStatus(k); rows.push({ key: k, month: m, ...st, meta: SV_META[st.status] }); }
    const evaluable = rows.filter(r => r.planned > 0 && ['respected', 'exceeded', 'partial', 'missed'].includes(r.status));
    const respected = rows.filter(r => ['respected', 'exceeded'].includes(r.status)).length;
    const partial = rows.filter(r => r.status === 'partial').length;
    const missed = rows.filter(r => r.status === 'missed').length;
    const regularity = evaluable.length ? Math.round((respected / evaluable.length) * 100) : 0;
    const rk = svRealKey();
    const applicable = rows.filter(r => r.key <= rk && r.planned > 0);
    const plannedTotal = applicable.reduce((s, r) => s + r.planned, 0);
    const realizedTotal = applicable.reduce((s, r) => s + r.realized, 0);
    const retard = evaluable.reduce((s, r) => s + Math.max(r.planned - r.realized, 0), 0);
    const avance = evaluable.reduce((s, r) => s + Math.max(r.realized - r.planned, 0), 0);
    const retardNet = Math.max(0, retard - avance);
    // série / record (mois évaluables chronologiques)
    let streak = 0, record = 0, run = 0;
    evaluable.forEach(r => { if (['respected', 'exceeded'].includes(r.status)) { run++; record = Math.max(record, run); } else run = 0; });
    for (let i = evaluable.length - 1; i >= 0; i--) { if (['respected', 'exceeded'].includes(evaluable[i].status)) streak++; else break; }
    return { y, rows, evaluable, respected, partial, missed, regularity, plannedTotal, realizedTotal, ecart: realizedTotal - plannedTotal, retard, avance, retardNet, streak, record };
  }
  function svImpactYears(amount, years) {
    const rate = num(extra.strategy && extra.strategy.rate) || 7;
    return projectCapital(years, amount, 0, rate); // valeur future théorique d'un capital ponctuel
  }
  /* Réconciliation poche (idempotente) : évite tout double comptage à la re-validation. */
  function svApplyAllocation(k, newAlloc) {
    const sv = budget.monthlyData[k].savings; const old = (sv && sv.alloc) || {};
    const next=new Map((extra.pockets||[]).map(p=>[p.id,Core.cents(p.balance)]));
    for(const pid in old)if(next.has(pid))next.set(pid,next.get(pid)-Core.cents(old[pid]));
    for(const pid in newAlloc)if(next.has(pid))next.set(pid,next.get(pid)+Core.cents(newAlloc[pid]));
    if([...next.values()].some(v=>v<0))throw Error('Cette correction rendrait une poche négative. Vérifie son solde et les transferts déjà effectués avant de modifier cette validation.');
    (extra.pockets||[]).forEach(p=>p.balance=next.get(p.id)/100);
    // Saved with the monthly validation in the same recoverable commit.
  }

  // Projection d’affichage : un mois sans donnée d’épargne ne compte ni comme zéro validé, ni comme échec.
  function savingsPresentation(y) {
    const base = savingsEngine(y);
    const rows = base.rows.map(r => {
      const sv = budget.monthlyData[r.key]?.savings;
      const observed = r.validated && r.key <= svRealKey();
      const documented = sv != null && sv.planned != null;
      const planned = documented ? r.planned : null;
      return {...r, observed, planned, ...(r.key < svRealKey() && !documented ? {
        status:'unknown', meta:{cls:'none',sym:'–',label:'Non renseigné'}
      } : {})};
    });
    const evaluated = rows.filter(r => r.planned > 0 && (r.key < svRealKey() || r.observed));
    const plannedTotal = rows.filter(r => r.key <= svRealKey()).reduce((a,r) => a+Core.cents(r.planned),0)/100;
    const realizedTotal = rows.filter(r => r.observed).reduce((a,r) => a+Core.cents(r.realized),0)/100;
    const respected = evaluated.filter(r=>r.status==='respected'||r.status==='exceeded').length;
    const partial = evaluated.filter(r=>r.status==='partial').length;
    const missed = evaluated.filter(r=>r.status==='missed').length;
    const retardNet = Math.max(0, evaluated.reduce((a,r)=>a+Core.cents(r.planned)-Core.cents(r.realized),0)/100);
    let streak=0, record=0;
    for(const r of rows.filter(r=>r.key<svRealKey() || r.observed)){
      streak=r.status==='respected'||r.status==='exceeded'?streak+1:0;
      record=Math.max(record,streak);
    }
    return {...base, rows, evaluable:evaluated, respected, partial, missed, plannedTotal, realizedTotal,
      ecart:realizedTotal-plannedTotal, retardNet, avance:Math.max(0,realizedTotal-plannedTotal),
      streak, record, regularity:evaluated.length?Math.round(respected/evaluated.length*100):0};
  }

  let svPremiumView = 'mensuel';
  let svFlowMode = 'all';
  const svPremiumViews = [['mensuel','Mensuel','calendar'],['capital','Mon capital','wallet'],['annuel','Annuel','chart'],['historique','Historique','history']];
  const svGlyphs = {
    calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18m-14 4h3m4 0h3"/>',
    wallet:'<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M21 10h-5a2 2 0 0 0 0 4h5"/>',
    chart:'<path d="M3 4v16h18M7 16l5-5 3 3 5-6"/>',
    history:'<path d="M3 12a9 9 0 1 1 3 7m-3-7V6m0 6h6m3-5v5l3 2"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    withdraw:'<path d="M7 17 17 7M7 7h10v10"/>',
    transfer:'<path d="M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4"/>',
    shield:'<path d="M12 22s7-3 7-9V5l-7-3-7 3v8c0 6 7 9 7 9Z"/><path d="m9 12 2 2 4-4"/>',
    target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>'
  };
  function svIcon(name){return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+svGlyphs[name]+'</svg>';}
  function svJournalFlow(entries, prefix){
    // Read-only aggregate of validated journal entries. Historical allocations,
    // opening capital and budget plans are NOT imported into this subtotal.
    if(!Array.isArray(entries))return null;
    const result={deposit:0,withdraw:0,correction:0,net:0,count:0,rows:Array.from({length:12},()=>({deposit:0,withdraw:0,correction:0,net:0,count:0}))};
    const cut=today();
    for(const e of entries) {
      if(!e.date.startsWith(prefix)||e.date>cut)continue;
      const row=result.rows[Number(e.date.slice(5,7))-1];
      const net=e.cents*(Number(e.to!==null)-Number(e.from!==null));
      for(const x of [result,row]){
        x.count++;
        x.net+=net;
        if(e.kind==='deposit')x.deposit+=e.cents;
        else if(e.kind==='withdraw')x.withdraw+=e.cents;
        else if(e.kind==='correction')x.correction+=net;
        if(!['deposit','withdraw','correction','net'].every(k=>Number.isSafeInteger(x[k])))return null;
      }
    }
    return result;
  }
  function svFlowGraph(flow){
    if(!flow?.count)return '<p class="sv-note">Aucun mouvement enregistré pour cette année dans le journal.</p>';
    const w=320,h=128,g=30,zero=101, cols=12, dx=23, step=22;
    const keys=svFlowMode==='deposit'?['deposit']:svFlowMode==='withdraw'?['withdraw']:['deposit','withdraw'];
    const max=Math.max(1,...flow.rows.flatMap(r=>keys.map(k=>r[k])));
    return `<svg class="sv-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Montants mensuels des versements et retraits enregistrés">
      <line class="sv-grid" x1="${g}" y1="${zero}" x2="309" y2="${zero}"/>
      ${flow.rows.map((r,i)=>keys.map((k,j)=>{const v=r[k],px=v/max*86;return v?`<rect class="sv-flow-${k}" x="${g+i*dx+(keys.length===1?5:2+j*9)}" y="${zero-px}" width="${keys.length===1?11:8}" height="${px}" rx="2"/>`:'';}).join('')+`<text class="sv-axis" x="${g+i*step+i+10}" y="${h-7}" text-anchor="middle">${ML[i].slice(0,3)}</text>`).join('')}
    </svg>`;
  }
  function renderSavings() {
    setTitle('Épargne');
    if (svYear == null) svYear = year;
    const E = savingsPresentation(svYear);
    const pTotal = pocketsTotal();
    const securityTotal = (extra.pockets||[]).filter(p=>p.security===true).reduce((sum,p)=>sum+num(p.balance),0);
    const otherPockets = pTotal-securityTotal;
    const curKey=key(), monthRow=savingsPresentation(year).rows[month];
    let ledger=null;
    try{ledger=Hybrid?.read()?.entries??null;}catch{}
    const annualFlow=svJournalFlow(ledger,String(svYear)), monthFlow=svJournalFlow(ledger,curKey);
    const securityPct=pTotal>0?Math.max(0,Math.min(100,100*securityTotal/pTotal)):0;
    const movementReady=!!hybridProjection&&Hybrid?.active()===true&&!Hybrid.status?.().diverged;
    const withdrawalReady=movementReady&&Hybrid.role==='candidat';
    const journalAttr=(k='')=>`data-hybrid-journal="${k}"`;
    const metric=(label,value,kind='')=>`<div class="sv-metric ${kind}"><small>${label}</small><b>${value}</b></div>`;
    const annualValue=(k)=>annualFlow?.count?eur(annualFlow[k]/100):'—';
    const monthValue=(k)=>monthFlow?.count?eur(monthFlow[k]/100):'—';
    const note=(text)=>`<p class="sv-note">${text}</p>`;
    const movements=[['deposit','Ajouter','plus',movementReady],['withdraw','Retirer','withdraw',withdrawalReady],['transfer','Transférer','transfer',movementReady]]
      .map(([kind,label,icon,ready])=>`<button class="ghost" type="button" data-sv-master-action="${kind}"${ready?'':' disabled'}>${svIcon(icon)}<span>${label}</span></button>`).join('');
    const modes=svPremiumViews.map(([id,label,icon])=>`<button type="button" data-sv-master-view="${id}" aria-pressed="${id===svPremiumView}">${svIcon(icon)}<span>${label}</span></button>`).join('');
    const pockets=(extra.pockets||[]).map(p=>{
      const goal=num(p.goal), progress=goal>0?Math.min(100,Math.max(0, Math.round(num(p.balance)/goal*100))):null;
      const linked=goals.filter(g=>g.linkedPocketId===p.id&&!g.archived);
      return `<article class="card sv-pocket-card">
        <button class="sv-pocket-btn" type="button" data-edit-pocket="${esc(p.id)}"><span class="sv-pocket-icon">${svIcon(p.security?'shield':'target')}</span><span><b>${esc(p.name||'Poche')}</b><small>${p.security?'Réserve de sécurité':linked.length>1?'Poche commune':'Poche d’épargne'}</small></span><strong>${eur(p.balance)}</strong></button>
        ${progress===null?note('Aucun objectif chiffré'):`<progress value="${progress}" max="100" aria-label="Progression de la poche"></progress>${note(eur(p.balance)+' sur '+eur(goal)+' · '+progress+' %')}`}
        ${linked.length===1?`<button class="link sv-pocket-goal" data-gl-detail="${esc(linked[0].id)}">${esc(linked[0].n)} ›</button>`:linked.length>1?`<button class="link sv-pocket-goal" data-go="goals">${linked.length} objectifs liés ›</button>`:''}
      </article>`;
    }).join('');
    const pocketCards=`<section class="sv-full"><div class="sec-head"><h2>Mes poches d’épargne</h2><button class="link" data-add-pocket>Gérer ›</button></div><div class="sv-pocket-grid">${pockets||'<p class="sv-note">Aucune poche enregistrée.</p>'}</div></section>`;
    const plan=curKey>=svRealKey()?svPlanned(curKey)+svCatchupPerMonth(curKey):monthRow.planned;
    const observed=monthRow.observed;
    const progress=observed&&plan>0?Math.round(Math.min(1,monthRow.realized/plan)*100):null;
    const monthName=ML[month]+' '+year;
    const monthly=`<section class="card sv-detail-card"><div class="sec-head"><h2>Mon épargne du mois</h2>${svIcon('calendar')}</div><small class="sv-note">${monthName} · Objectif de versement</small><b class="sv-primary-value">${plan===null?'—':eur(plan)}</b>
      <div class="sv-metric-grid">${metric('Validé sur le mois',observed?eur(monthRow.realized):'—','good')}${metric('Reste à verser',progress===null?'—':eur(Math.max(0,Core.cents(plan)-Core.cents(monthRow.realized))/100),'attention')}</div>
      ${progress===null?'':`<progress max="100" value="${progress}" aria-label="Engagement réalisé"></progress>${note(progress+' % de l’engagement réalisé')}`}
      <button class="ghost" data-validate-saving="${curKey}">${observed?'Voir ou modifier ma validation':'Valider mon épargne'}</button></section>
      <section class="sv-metric-grid">${metric('Retraits enregistrés',monthValue('withdraw'),'out')}${metric('Net du journal',monthValue('net'),'good')}</section>`;
    const commitments=(extra.pockets||[]).map(p=>{
      const rate=curKey>=svRealKey()?rcPocketRate(p,curKey):null;
      const alloc=budget.monthlyData[curKey]?.savings?.alloc;
      const amount=observed&&alloc&&Object.hasOwn(alloc,p.id)?eur(alloc[p.id]):'—';
      return `<div class="row"><div><b>${esc(p.name||'Poche')}</b><small>${rate===null?'Objectif de la poche non reconstitué':eur(rate)+' prévu / mois'}</small></div><strong>${amount}</strong></div>`;
    }).join('');
    const yearRange=[...new Set([year,...Object.keys(budget.monthlyData).map(k=>Number(k.slice(0,4))),...(ledger||[]).map(e=>Number(e.date.slice(0,4)))])].filter(Number.isFinite);
    const years=`<div class="sv-reg-year"><button type="button" class="ghost" aria-label="Année précédente" data-sv-year="-1"${svYear<=Math.min(...yearRange)?' disabled':''}>‹</button><b>${svYear}</b><button type="button" class="ghost" aria-label="Année suivante" data-sv-year="1"${svYear>=Math.max(...yearRange)?' disabled':''}>›</button></div>`;
    const monthRows=E.rows.map(r=>`<div class="row"><b>${ML[r.month]}</b><span>${r.planned===null?'Prévu non renseigné':eur(r.planned)+' prévu'} · ${r.observed?eur(r.realized)+' validés':'Non renseigné'}</span></div>`).join('');
    const chart=`<section class="card sv-detail-card"><div class="sec-head"><h2>Mon bilan mois par mois</h2>${years}</div>
      ${note('Prévu enregistré et validations mensuelles')}
      <div class="sv-modes"><button type="button" class="${svChartMode==='month'?'active':''}" data-sv-mode="month">Mensuel</button><button type="button" class="${svChartMode==='cumul'?'active':''}" data-sv-mode="cumul">Cumulé</button></div>
      ${svChart(E)}<div class="sv-legend2"><span><i class="sv-bar-plan" style="background:#d7e0da"></i>Prévu</span><span><i class="sv-bar-real" style="background:#096348"></i>Validé</span></div>
      <div class="sv-month-picks">${E.rows.filter(r=>r.key<=svRealKey()).map(r=>`<button class="ghost" type="button" data-sv-mo="${r.key}" aria-current="${r.key===curKey?'date':'false'}">${ML[r.month].slice(0,3)}.</button>`).join('')}</div>
      <details class="a31-chart-details"><summary>Détail par mois</summary>${monthRows}</details></section>`;
    const monthHistory=`<section class="card sv-detail-card"><h2>Mon historique du mois</h2>${note(monthName+' · '+(monthFlow?monthFlow.count+' mouvement(s) dans le journal':'historique indisponible'))}<button class="ghost" ${journalAttr(curKey)}>Voir les mouvements du mois ›</button></section>`;
    const flowModes=[['all','Tout'],['deposit','Versements'],['withdraw','Retraits']].map(([m,label])=>`<button class="ghost" type="button" data-sv-flow="${m}" aria-pressed="${svFlowMode===m}">${label}</button>`).join('');
    const flowDetail=(annualFlow?.rows||[]).filter(r=>r.count).length?`<details class="a31-chart-details"><summary>Détail du journal par mois</summary>${annualFlow.rows.map((r,i)=>r.count?`<div class="row"><b>${ML[i]}</b><span>${eur(r.net/100)} net dans le journal</span></div>`:'').join('')}</details>`:'';
    const annualFlowCard=`<section class="sv-master-hero sv-detail-card"><small>Épargne nette · mouvements du journal · ${svYear}</small><b>${annualValue('net')}</b><small>Versements, retraits et corrections de capital enregistrés. L’historique antérieur n’est pas reconstitué.</small></section>
      <section class="sv-metric-grid">${metric('Total versé dans le journal',annualValue('deposit'),'good')}${metric('Total retiré du journal',annualValue('withdraw'),'out')}${metric('Corrections nettes',annualValue('correction'))}${metric('Mouvements enregistrés',annualFlow?.count??'—')}</section>
      <section class="card sv-detail-card"><h2>Mes versements et retraits</h2><div class="sv-flow-modes">${flowModes}</div>${svFlowGraph(annualFlow)}${flowDetail}${note('Le graphique ne représente pas les transferts et corrections. Ils restent consultables dans le journal.')}</section>`;
    const historySummary=`<section class="card sv-detail-card"><h2>Validations mensuelles · ${svYear}</h2><div class="sv-metric-grid">${metric('Prévu enregistré',E.rows.some(r=>r.key<=svRealKey()&&r.planned!==null)?eur(E.plannedTotal):'—')}${metric('Validé sur les mois renseignés',E.rows.some(r=>r.observed)?eur(E.realizedTotal):'—','good')}</div>${note('Ces validations ne sont pas additionnées au journal. Elles ne prouvent pas le net de l’année; les anciens retraits et l’étendue de l’historique ne sont pas établis.')}</section>`;
    const capital=`<section class="card sv-detail-card"><h2>Répartition de mon capital</h2><div class="sv-capital-split"><div class="sv-donut" role="img" aria-label="${Math.round(securityPct)} pour cent de réserve de sécurité" style="--sv-security:${securityPct}%"></div><div><b>${eur(pTotal)}</b>${note('Réserve de sécurité : '+eur(securityTotal))}${note('Projets et autres poches : '+eur(otherPockets))}</div></div></section>`;
    const cov=coverageMonths();
    const coverage=`<section class="card sv-detail-card"><h2>Couverture financière</h2>${cov>0?`<b class="sv-primary-value">${cov.toFixed(1).replace('.',',')} mois</b>`:'<p class="sv-note">Couverture non établie.</p>'}<button class="ghost" data-rc4-reserve-preview>Simuler la réserve de sécurité</button></section>`;
    const shortfall=E.retardNet>0?('Écart de '+eur(E.retardNet)+' sur les engagements suivis en '+svYear+'. Il peut venir de versements partiels sans mois entièrement manqué.'):'Vérifie que ton prochain versement reste compatible avec les dépenses prévues.';
    const counsel=(content)=>`<aside class="sv-counsel"><b>Conseil ORION</b>${note(content)}</aside>`;
    const content={
      mensuel:`${monthly}<section class="card sv-detail-card"><h2>Mes engagements du mois</h2>${commitments||note('Aucune poche enregistrée.')}<button class="ghost" data-a31-goal-preview>Rééquilibrer mes versements</button></section>${chart}${monthHistory}${counsel(shortfall)}<button class="ghost" data-a31-saving-preview>Simuler un rattrapage</button>`,
      capital:`${capital}${pocketCards}${coverage}${counsel('Un transfert entre tes poches change la répartition, pas le capital total.')}`,
      annuel:`<section class="card sv-detail-card"><div class="sec-head"><h2>Mon évolution annuelle</h2>${years}</div></section>${annualFlowCard}${historySummary}${counsel('Seules les périodes de même couverture peuvent être comparées. Le net annuel complet n’est pas établi.')}`,
      historique:`<section class="card sv-detail-card"><h2>Mon historique d’épargne</h2>${note('Filtre par période, poche ou type. Les anciens mouvements ne sont pas reconstitués.')}<button type="button" class="ghost" ${journalAttr()}>Voir tout mon historique ›</button></section>${monthHistory}${counsel('Une correction reste liée à son mouvement d’origine. Rien n’est effacé.')}`
    };
    $('#view').innerHTML=`<div class="stack sv-page sv-master"><section class="sv-master-hero"><small>Mon épargne totale actuelle</small><b>${eur(pTotal)}</b><small>Capital réellement détenu dans les poches</small>
      <div class="sv-master-split"><div><small>Épargne de sécurité</small><strong>${eur(securityTotal)}</strong></div><div><small>Projets et autres poches</small><strong>${eur(otherPockets)}</strong></div></div></section>
      <div class="sv-master-actions" aria-label="Mouvements d’épargne">${movements}</div>
      ${!movementReady?'<p class="sv-note">Les mouvements sont disponibles après activation du journal, hors état divergent.</p>':''}
      <div class="sv-master-views" role="group" aria-label="Vues d’épargne">${modes}</div>${content[svPremiumView]}</div>`;
  }

  /* Graphique SVG prévu/réalisé (mensuel groupé ou cumulé) */
  function svChart(E) {
    const rk = svRealKey();
    const rows = E.rows.filter(r => r.key <= rk); // pas de futur
    if (!rows.length) return '<div class="empty">Pas encore de données cette année.</div>';
    const W = 320, H = 150, padL = 28, padR = 8, padT = 10, padB = 20, iw = W - padL - padR, ih = H - padT - padB;
    const X = i => padL + (rows.length <= 1 ? iw / 2 : (i / (rows.length - 1)) * iw);
    let grid = '', ylab = '';
    if (svChartMode === 'month') {
      const maxV = Math.max(1, ...rows.map(r => Math.max(r.planned ?? 0, r.observed ? r.realized : 0)));
      const nice = Math.ceil(maxV / 100) * 100 || 100;
      const Y = v => padT + ih - (v / nice) * ih;
      for (let g = 0; g <= 2; g++) { const v = nice * g / 2, yy = Y(v); grid += `<line class="sv-grid" x1="${padL}" y1="${yy.toFixed(1)}" x2="${W - padR}" y2="${yy.toFixed(1)}"/>`; ylab += `<text class="sv-axis" x="2" y="${(yy + 3).toFixed(1)}">${v >= 1000 ? (v / 1000).toFixed(0) + 'k' : Math.round(v)}</text>`; }
      const bw = Math.min(9, iw / (rows.length * 2.6));
      const bars = rows.map((r, i) => { const x = X(i); const yp = Y(r.planned), yr = Y(r.realized); return `${r.planned===null?"":`<rect class="sv-bar-plan" x="${(x - bw - 1).toFixed(1)}" y="${yp.toFixed(1)}" width="${bw.toFixed(1)}" height="${(padT + ih - yp).toFixed(1)}" rx="2"/>`}${r.observed?`<rect class="sv-bar-real" x="${(x + 1).toFixed(1)}" y="${yr.toFixed(1)}" width="${bw.toFixed(1)}" height="${(padT + ih - yr).toFixed(1)}" rx="2"/>`:""}`; }).join('');
      const xlab = rows.map((r, i) => `<text class="sv-axis" text-anchor="middle" x="${X(i).toFixed(1)}" y="${H - 6}">${['J','F','M','A','M','J','J','A','S','O','N','D'][r.month]}</text>`).join('');
      const hits = rows.map((r, i) => `<rect fill="transparent" data-sv-mo="${r.key}" x="${(X(i) - iw / (rows.length * 2 || 1)).toFixed(1)}" y="${padT}" width="${(iw / (rows.length || 1)).toFixed(1)}" height="${ih}"/>`).join('');
      return `<svg class="sv-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${grid}${ylab}${bars}${xlab}${hits}</svg>`;
    }
    // cumulé
    let cp = 0, cr = 0; const P = rows.map(r => (cp += r.planned)), Rr = rows.map(r => (cr += r.realized));
    const maxV = Math.max(1, ...P, ...Rr); const nice = Math.ceil(maxV / 200) * 200 || 200;
    const Y = v => padT + ih - (v / nice) * ih;
    for (let g = 0; g <= 2; g++) { const v = nice * g / 2, yy = Y(v); grid += `<line class="sv-grid" x1="${padL}" y1="${yy.toFixed(1)}" x2="${W - padR}" y2="${yy.toFixed(1)}"/>`; ylab += `<text class="sv-axis" x="2" y="${(yy + 3).toFixed(1)}">${v >= 1000 ? (v / 1000).toFixed(1) + 'k' : Math.round(v)}</text>`; }
    const pathP = P.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(' ');
    const pathR = Rr.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(' ');
    const xlab = rows.map((r, i) => `<text class="sv-axis" text-anchor="middle" x="${X(i).toFixed(1)}" y="${H - 6}">${['J','F','M','A','M','J','J','A','S','O','N','D'][r.month]}</text>`).join('');
    return `<svg class="sv-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${grid}${ylab}<path class="sv-line-plan" d="${pathP}"/><path class="sv-line-real" d="${pathR}"/>${xlab}</svg>`;
  }

  function svInsights(E) {
    const out = [];
    if (svStatus(key()).status === 'topay' && svBaseEngagement() > 0) out.push({ icon: '🐷', level: 'action', text: `Pense à valider ton épargne de ${ML[month].toLowerCase()} (engagement ${eur(svBaseEngagement())}).`, attr: `data-validate-saving="${key()}"` });
    if (E.streak >= 3) out.push({ icon: '🔥', level: 'good', text: `Tu respectes ton engagement depuis ${E.streak} mois. Continue !` });
    if (E.retardNet > 0) { const eng = svBaseEngagement(); out.push({ icon: '↩️', level: 'action', text: eng > 0 && E.retardNet < eng ? `Tu as ${eur(E.retardNet)} de retard, soit moins d'un mois d'engagement.` : `En ajoutant ${eur(Math.ceil(E.retardNet / 3))}/mois pendant 3 mois, ton retard serait absorbé.`, attr: 'data-sv-catchup' }); }
    if (E.avance > 0) out.push({ icon: '⭐', level: 'good', text: `Tu as épargné ${eur(E.avance)} de plus que prévu cette année.` });
    const impact = E.retardNet > 0 ? svImpactYears(E.retardNet, 10) : 0;
    if (impact > E.retardNet) out.push({ icon: '📉', level: 'action', text: `Projection théorique : ces ${eur(E.retardNet)} non épargnés représenteraient ~${eur(impact)} dans 10 ans (au taux ${num(extra.strategy?.rate) || 7}%).` });
    return out;
  }

  /* Bottom-sheet de validation mensuelle (prévu / réalisé / partiel / rien) */
  function savingsValidateSheet(k) {
    const [y, mo] = k.split('-').map(Number); const label = `${ML[mo - 1]} ${y}`;
    const m = budget.monthlyData[k] || { savings: { amount: 0, paid: false } };
    const sv = m.savings || { amount: 0, paid: false };
    const planned = svPlanned(k) + svCatchupPerMonth(k);
    const cur = sv.paid ? num(sv.amount) : '';
    const st = svStatus(k);
    openSheet(`Validation — ${label}`, `<form class="form" id="savingsValidateForm">
      <input type="hidden" name="key" value="${k}">
      <div class="metric-grid" style="margin-bottom:4px"><div class="metric"><small>Engagement</small><b>${eur(planned)}</b></div><div class="metric"><small>Statut actuel</small><b class="sv-status sv-st-${st.meta.cls}" style="font-size:12px">${st.meta.sym} ${st.meta.label}</b></div></div>
      <label>Combien as-tu réellement épargné ?<input type="number" min="0" step="0.01" name="amount" value="${cur}" placeholder="Ex : ${Math.round(planned) || 200}"></label>
      <div class="sv-quick">${[planned, planned * 0.75, planned * 0.5, 0].map(v => `<button type="button" data-sv-quick="${Math.round(v)}">${Math.round(v)} €</button>`).join('')}</div>
      <label>Vers quelle poche ? (optionnel)<select name="pocket"><option value="">— Ne pas affecter —</option>${(extra.pockets || []).map(p => `<option value="${p.id}" ${(sv.alloc && sv.alloc[p.id]) ? 'selected' : ''}>${esc(p.emoji)} ${esc(p.name)}</option>`).join('')}</select></label>
      <label><input type="checkbox" name="fromAccount" ${sv.fromAccount ? 'checked' : ''}> Argent transféré hors du compte suivi</label><small>Une simple réservation dans une poche ne change pas le solde du compte.</small>
      <label>Date de validation<input type="date" name="date" value="${sv.date || today()}"></label>
      <button class="action" name="act" value="save">Valider ce mois</button>
      ${sv.paid ? '<button type="button" class="ghost danger" data-cancel-validation="' + k + '">Annuler la validation</button>' : '<button type="button" class="ghost" data-sv-nothing="' + k + '">Pas ce mois-ci (0 €)</button>'}
    </form>`);
  }

  /* Tableau de régularité (lignes compactes — jamais un tableau desktop) */
  function savingsRegularitySheet() {
    const E = savingsEngine(svYear);
    const rows = E.rows.filter(r => r.status !== 'future');
    openSheet(`Régularité ${svYear}`, `<section class="card sv-tbl">${rows.map(r => `<div class="sv-trow clickable" data-validate-saving="${r.key}">
      <span class="mn">${ML[r.month].slice(0, 4)}.</span>
      <div class="col"><small>Prévu</small><b>${eur(r.planned)}</b></div>
      <div class="col real"><small>Réalisé</small><b>${r.validated ? eur(r.realized) : '—'}</b></div>
      <span class="stt sv-st-${r.meta.cls}" style="padding:3px 8px;border-radius:999px">${r.meta.sym} ${r.meta.label}</span></div>`).join('') || '<div class="empty">Aucun mois évaluable.</div>'}</section>
      <div class="insight" style="margin-top:10px">Régularité : <b>${E.respected}/${E.evaluable.length || 0}</b> mois respectés (${E.regularity}%).</div>`);
  }

  // Lecture seule : applique au Bilan des hypothèses datées, jamais au budget.
  function rc4SimEnd(month) {
    return month+'-'+p2(lastDayOfMonth(+month.slice(0,4),+month.slice(5)-1));
  }
  function rc4SimCash(schedule) {
    try {
      const source=bilanV73(), last=schedule.at(-1)?.date;
      if (!Number.isFinite(source.opening)) return {label:'Non évaluable : solde de départ non confirmé.'};
      const model=window.ORION_INTELLIGENCE;
      if (!model||!last) return {label:'Non évaluable : calendrier insuffisant.'};
      const copy=structuredClone(source);
      let undatedSaving=false;
      for (const {date,extraCents} of schedule) {
        const month=date.slice(0,7), m=copy.months[month];
        if(!m||!Number.isSafeInteger(extraCents)||extraCents<0) return {label:'Non évaluable : données ou montants manquants.'};
        const base=(extra.pockets||[]).reduce((sum,p)=>sum+Core.cents(rcPocketRate(p,month)),0)+Core.cents(svCatchupPerMonth(month));
        const saved=m.savings?.fromAccount?Core.cents(m.savings.amount):0;
        if(m.savings?.fromAccount && m.savings.paid!==true && saved>0 && !m.savings.date) undatedSaving=true;
        // Le Bilan contient déjà l’épargne datée. Ne projeter que le complément
        // de l’engagement connu, puis ajouter exactement le supplément simulé.
        const amount=Math.max(0,base-saved)+extraCents;
        if(!Number.isSafeInteger(base)||base<0||!Number.isSafeInteger(saved)||saved<0||!Number.isSafeInteger(amount))
          return {label:'Non évaluable : montant d’épargne hors limites.'};
        if(amount>0)m.expenses.push({name:'Épargne simulée (non enregistrée)',amount:amount/100,dueDate:date,paid:false});
      }
      const lastDay=Math.round((Date.parse(last+'T00:00:00Z')-Date.parse(source.today+'T00:00:00Z'))/86400000);
      if(!Number.isSafeInteger(lastDay)||lastDay<0||lastDay>365) return {label:'Non évaluable sur la durée totale.'};
      const evaluate=x=>model.advanced(x,{omitDecisions:true});
      const before=evaluate(source), outcome=evaluate(copy);
      if(undatedSaving||outcome.unknown.some(x=>x.kind!=='income'))
        return {label:'Non évaluable : certaines sorties d’argent ne sont pas datées.'};
      const conservative=structuredClone(copy);
      for (const m of Object.values(conservative.months)) {
        m.income=m.income.filter(x=>x.paid===true||Core.cents(x.amount)<0);
        m.expenses=m.expenses.filter(x=>x.paid===true||Core.cents(x.amount)>=0);
      }
      const baseMin=before.series[lastDay]?.minimum;
      const min=outcome.series[lastDay]?.minimum;
      const conservativeMin=evaluate(conservative).series[lastDay]?.minimum;
      if(![baseMin,min,conservativeMin].every(x=>Number.isFinite(x)&&Number.isSafeInteger(Core.cents(x))))return {label:'Non évaluable : calcul hors limites.'};
      const label=min<0?'Tension prévue : le solde devient négatif.'
        :conservativeMin<0?'Dépend des revenus attendus : sans eux, le solde devient négatif.'
        :'Aucun déficit dans les flux renseignés, même sans les revenus attendus.';
      return {label,baseMin,min,conservativeMin,last};
    } catch (_) {return {label:'Non évaluable : vérifie les données de trésorerie.'};}
  }
  function rc4SimCashText(result) {
    return result.last
      ? `${result.label} Solde le plus bas jusqu’au ${dateLabelLong(result.last)} : ${eur(result.baseMin)} avant, ${eur(result.min)} avec le plan, ${eur(result.conservativeMin)} sans les entrées non reçues.`
      : result.label;
  }
  function rc4ReservePreview(){
    const marked=(extra.pockets||[]).filter(p=>p.security===true);
    const pocket=marked.length===1?marked[0]:null;
    const balance=Core.cents(pocket?.balance),target=Core.cents(pocket?.goal);
    openSheet('Reconstituer ma réserve de sécurité', !pocket?'<p>Indique d’abord une poche de sécurité unique.</p>':
      !Number.isSafeInteger(balance)||balance<0||!Number.isSafeInteger(target)||target<=0?'<p>Renseigne une cible chiffrée pour ta poche de sécurité. Aucun objectif de réserve n’est supposé.</p>':
      `<div id="rc4ReserveSim" class="form"><p>Réserve : ${eur(balance/100)} · cible : ${eur(target/100)}.</p>
      <label>Supplément mensuel simulé (€)<input name="extra" type="number" min="0" step="0.01" value="0" inputmode="decimal"></label>
      <div id="rc4ReserveResult" class="card" role="status" aria-live="polite"></div>
      <p>Aucun versement, virement ou changement de plan n’est enregistré.</p></div>`);
    const form=$('#rc4ReserveSim');if(!form)return;
    const input=form.querySelector('[name=extra]'), out=$('#rc4ReserveResult');
    const update=()=>{
      const extraCents=Core.cents(input.value);
      if(input.value===''||!input.validity.valid||!Number.isSafeInteger(extraCents)||extraCents<0)
        return void(out.textContent='Indique un montant valide, au centime près.');
      const remaining=Math.max(0,target-balance);
      if(!remaining)return void(out.textContent='La réserve de sécurité a déjà atteint sa cible.');
      let cumulative=0, date=null;
      const schedule=[];
      for(let i=1;i<=60;i++){
        const key=monthKeyAdd(svRealKey(),i), day=rc4SimEnd(key), standard=Core.cents(rcPocketRate(pocket,key));
        const add=Math.min(extraCents,Math.max(0,remaining-cumulative-standard));
        if(!Number.isSafeInteger(standard)||standard<0||!Number.isSafeInteger(cumulative+standard+add))return void(out.textContent='Montant ou engagement hors limites.');
        if(i<=6)schedule.push({date:day,extraCents:add});
        cumulative+=standard+add;
        if(cumulative>=remaining){date=day;break;}
      }
      out.textContent=`Encore ${eur(remaining/100)} à réserver. ${date?'Cible estimée le '+dateLabelLong(date)+'.':'Cible non atteinte sur les 60 mois simulés.'} ${rc4SimCashText(rc4SimCash(schedule))}`;
    };
    form.addEventListener('input',update);update();
  }
  function savingsCatchupSheet() {
    const E=savingsPresentation(svYear??year), first=svRealKey();
    // Une cible renseignée ne prouve pas que l’on a effectivement épargné zéro.
    const assessed=r=>r.observed&&budget.monthlyData[r.key]?.savings?.planned!=null;
    const cents=Math.max(0,E.rows.filter(r=>assessed(r)&&r.key<=first)
      .reduce((sum,r)=>sum+Core.cents(r.planned)-Core.cents(r.realized),0));
    const unknown=E.rows.some(r=>r.key<first&&!assessed(r)&&(r.planned===null||r.planned>0));
    if(!Number.isSafeInteger(cents)||cents<0)return openSheet('Simuler un rattrapage','<p>Montant non évaluable.</p>');
    const fmt=n=>eur(n/100);
    const scheduled=Array.from({length:6},(_,i)=>svCatchupPerMonth(monthKeyAdd(first,i+1))).some(x=>x>0);
    const rows=cents>0&&!scheduled?[1,3,6].map(n=>{
      const base=Math.floor(cents/n), remainder=cents%n;
      const schedule=Array.from({length:n},(_,i)=>({date:rc4SimEnd(monthKeyAdd(first,i+1)),extraCents:base+(i<remainder?1:0)}));
      const payment=remainder?`${fmt(base)} à ${fmt(base+1)} par mois`:`${fmt(base)} par mois`;
      return `<section class="card" data-rc4-catchup-months="${n}"><div class="row"><b>${n} mois</b><span>${payment}</span></div><p>${esc(rc4SimCashText(rc4SimCash(schedule)))}</p><details><summary>Échéances simulées</summary>${schedule.map(e=>`<div class="row"><span>${esc(dateLabelLong(e.date))}</span><b>${fmt(e.extraCents)}</b></div>`).join('')}</details></section>`;
    }).join(''):'';
    openSheet('Simuler un rattrapage', `<section class="card"><h2>${cents>0?`${fmt(cents)} à rattraper · mois documentés`:'Aucun retard chiffré sur les mois documentés'}</h2>
      ${unknown?'<p>Certains mois ne sont pas vérifiés : leur écart réel peut être différent.</p>':''}
      ${scheduled?'<p>Un rattrapage est déjà prévu : pas de second plan chiffré tant que celui-ci court.</p>':''}
      <p>Les versements simulés commencent à la fin du mois prochain, en plus de l’engagement habituel. L’épargne de sécurité n’est pas mobilisée. Aucun montant n’est enregistré.</p></section>${rows}${!hybridProjection&&cents>0?'<button type="button" class="ghost" data-sv-legacy-catchup>Ouvrir le réglage historique du rattrapage</button>':''}`);
  }

  /* Plan de rattrapage */
  function legacySavingsCatchupSheet() {
    const E = savingsEngine(svYear); const R = E.retardNet;
    if (R <= 0) { openSheet('Rattrapage', '<div class="empty">Aucun retard à rattraper. 🎉</div>'); return; }
    const opts = [[1, Math.ceil(R)], [3, Math.ceil(R / 3)], [6, Math.ceil(R / 6)]];
    openSheet('Rattraper mon retard', `
      <section class="card" style="border-color:#f6d3da;background:#fdf0f2"><small style="color:var(--mut)">Montant total manquant</small><h2 style="margin:4px 0;color:var(--sv-red)">${eur(R)}</h2></section>
      <div class="sec-head" style="margin-top:12px"><h2 style="font-size:14px">Pour rattraper sans changer tes échéances</h2></div>
      ${opts.map(([mths, pm]) => `<button class="sv-catch-opt" data-sv-apply-catchup="${mths}" data-permonth="${pm}"><div><b>+${eur(pm)} / mois</b><br><small>pendant ${mths} mois</small></div><span class="link">Choisir ›</span></button>`).join('')}
      ${extra.savingsCatchup ? `<button class="ghost danger" style="margin-top:10px" data-sv-clear-catchup>Annuler le plan de rattrapage en cours</button>` : ''}
      <div class="insight" style="margin-top:10px">Ce rattrapage s'ajoute temporairement à ton engagement de ${eur(svBaseEngagement())}/mois, puis disparaît automatiquement. Ton engagement de base ne change pas.</div>`);
  }

  function whatIfSavingsText(delta) {
    const w = whatIf(num(delta));
    return `+${eur(delta)}/mois → ${eur(w.annual)}/an, ${eur(w.fiveYears)} sur 5 ans. Investi au taux actuel (${w.rate}%), cela ferait environ <b>${eur(w.investedFiveYears)}</b> dans 5 ans.`;
  }

  /* =====================================================================
     MOTEUR OBJECTIFS — lecture des données existantes. Source unique.
     Si un objectif est lié à une poche, son "actuel" DÉRIVE du solde de la
     poche (pas de champ dupliqué → zéro double comptage).
     ===================================================================== */
  const GL_COLORS = ['#7b5bd6', '#2f6bd6', '#f0932b', '#12a45f', '#e84393', '#16a1a1'];
  function glLinkedPocket(g) { return g.linkedPocketId ? (extra.pockets || []).find(p => p.id === g.linkedPocketId) : null; }
  const h4AllocatedRows = hybridProjection ? Hybrid.read().reservations : [];
  function h4GoalAllocation(g){return h4AllocatedRows.find(x=>x.kind==='goal'&&x.targetId===g.id&&x.pocketId===g.linkedPocketId);}
  function h4Restricted(g){return h4AllocatedRows.some(x=>x.pocketId===g.linkedPocketId);}
  function a33Shared(g) { return !!g.linkedPocketId && !h4GoalAllocation(g) && (h4Restricted(g) || goals.filter(x => !x.archived && x.linkedPocketId === g.linkedPocketId).length > 1); }
  function h4ExplicitPocket(p){return Hybrid?.read()?.reservations?.filter(r=>r.pocketId===p?.id)||[];}
  function glCurrent(g) {
    const p=glLinkedPocket(g);
    if(!p)return num(g.current);
    const rows=h4ExplicitPocket(p);
    if(!rows.length)return num(p.balance);
    return (rows.find(r=>r.kind==='goal'&&r.targetId===g.id)?.cents||0)/100;
  }
  function glContribution(g, m=monthKeyAdd(svRealKey(),1)) {
    const p=glLinkedPocket(g);
    return p ? (a33Shared(g)||h4Restricted(g)?0:rcPocketRate(p,m)) : num(g.contribution)+rc4Applied(m).filter(x=>x.kind==='goal'&&x.targetId===g.id).reduce((sum,x)=>sum+x.amountCents,0)/100;
  }
  function glColor(g, i) { return g.color || GL_COLORS[i % GL_COLORS.length]; }
  function glRemaining(g) { return Math.max(0, num(g.target) - glCurrent(g)); }
  function glProgress(g) { return num(g.target) ? (glCurrent(g) / num(g.target)) * 100 : 0; }
  function glDone(g) { return num(g.target) > 0 && glCurrent(g) >= num(g.target); }
  function glMonthsToTarget(g) { return g.targetDate ? Math.max(0, monthsBetween(today(), g.targetDate)) : null; }
  function glNeeded(g) { const mt = glMonthsToTarget(g); return mt != null ? glRemaining(g) / Math.max(1, mt) : null; }
  function glProjMonths(g, contribOverride) {
    const p=glLinkedPocket(g);
    const affects=contribOverride==null&&rc4Applied(monthKeyAdd(svRealKey(),1)).some(x=>x.kind==='goal'&&x.targetId===g.id);
    if(affects){
      let remaining=Core.cents(glRemaining(g)), n=0;
      if(!Number.isSafeInteger(remaining))return null;
      while(remaining>0&&n<600){
        const amount=Core.cents(glContribution(g,monthKeyAdd(svRealKey(),++n)));
        if(!Number.isSafeInteger(amount)||amount<0)return null;
        remaining-=amount;
      }
      return remaining<=0?n:null;
    }
 if(hybridProjection&&p&&!a33Shared(g)&&!h4Restricted(g)&&contribOverride==null&&(extra.rcGoalPlans||[]).some(plan=>plan.end>svRealKey()&&(plan.from===p.id||plan.to===p.id)))return RcGoals.estimate({extra},p.id,svRealKey(),Core.cents(glRemaining(g))); const c = contribOverride != null ? contribOverride : glContribution(g); return c > 0 ? Math.ceil(glRemaining(g) / c) : null; }
  function glAddMonths(n) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + n); return d; }
  function glProjDate(g, contribOverride) { const m = glProjMonths(g, contribOverride); return m != null ? glAddMonths(m) : null; }
  function glStatus(g) {
    if (glDone(g)) return { key: 'done', label: 'Objectif atteint', cls: 'done' };
    const estimate=glProjMonths(g);
    if (!g.targetDate) return estimate != null ? { key: 'nodate', label: `≈ ${estimate} mois selon les versements prévus`, cls: 'nodate' } : { key: 'nocontrib', label: 'Définir une contribution', cls: 'nodate' };
    if (estimate == null) return { key: 'nocontrib', label: 'Définir une contribution', cls: 'nodate' };
    const proj = glProjDate(g); const tgt = new Date(g.targetDate + 'T12:00:00');
    const delta = monthsBetween(iso(proj.getFullYear(), proj.getMonth(), 1), iso(tgt.getFullYear(), tgt.getMonth(), 1)); // >0 si cible après proj = avance
    if (delta >= 1) return { key: 'ahead', label: `En avance d'environ ${delta} mois`, cls: 'ahead', delta };
    if (delta <= -1) return { key: 'late', label: `En retard d'environ ${-delta} mois`, cls: 'late', delta };
    return { key: 'ontime', label: 'À l\'heure', cls: 'ontime', delta: 0 };
  }
  // L’historique A3 atteste des affectations validées, pas des retraits ou de leur destination.
  function a33PocketHistory(p) {
    if (!p) return '';
    const rows = Object.entries(budget.monthlyData).filter(([k,m]) =>
      /^\d{4}-(0[1-9]|1[0-2])$/.test(k) && k <= svRealKey() && m?.savings?.paid === true &&
      Object.hasOwn(m.savings.alloc || {}, p.id) && m.savings.alloc[p.id] != null &&
      Number.isFinite(Number(m.savings.alloc[p.id])) && Number(m.savings.alloc[p.id]) >= 0
    ).sort(([a],[b]) => b.localeCompare(a));
    return `<details class="card"><summary>Versements enregistrés pour la poche</summary>
      ${rows.length ? rows.map(([k,m]) => `<div class="row"><span>${ML[Number(k.slice(5))-1]} ${esc(k.slice(0,4))}</span><b>${eur(m.savings.alloc[p.id])}</b></div>`).join('') : '<p>Aucun versement mensuel affecté n’est documenté.</p>'}
      <small>Les transferts et retraits ne disposent pas d’un journal dans cette version.</small></details>`;
  }
  function primaryGoal() { const act = goals.filter(g => !g.archived); return act.find(g => g.primary) || act[0] || null; }

  function glSorted() {
    const act = goals.filter(g => !g.archived);
    const arr = act.slice();
    if (glSort === 'progress') arr.sort((a, b) => glProgress(b) - glProgress(a));
    else if (glSort === 'amount') arr.sort((a, b) => num(b.target) - num(a.target));
    else if (glSort === 'date') arr.sort((a, b) => (a.targetDate || '9999').localeCompare(b.targetDate || '9999'));
    else if (glSort === 'priority') { const r = { high: 0, mid: 1, low: 2 }; arr.sort((a, b) => r[a.priority] - r[b.priority]); }
    // objectif principal toujours en tête
    arr.sort((a, b) => (b.primary ? 1 : 0) - (a.primary ? 1 : 0));
    return arr;
  }

  function a33GoalFunding(active) {
    const targetSum = active.reduce((s, g) => s + num(g.target), 0);
    const funding = new Map();
    for (const g of active) {
      const p=glLinkedPocket(g), explicit=h4ExplicitPocket(p).length>0, id=explicit ? g : p || g;
      const group=funding.get(id) || {stock:Math.max(0,Core.cents(glCurrent(g))), target:0};
      group.target+=Math.max(0,Core.cents(g.target));
      funding.set(id,group);
    }
    const groups=[...funding.values()];
    const currentSum=groups.reduce((sum,g)=>sum+g.stock,0)/100;
    const remainSum=groups.reduce((sum,g)=>sum+Math.max(0,g.target-g.stock),0)/100;
    return {targetSum,currentSum,remainSum};
  }

  function renderGoals() {
    setTitle('Objectifs', false);
    const active=goals.filter(g=>!g.archived);
    const archived=goals.filter(g=>g.archived);
    // Une poche commune sans allocation explicite ne prouve aucune part.
    const targetSum=active.reduce((a,g)=>a+Core.cents(g.target),0)/100;
    const funding=a33GoalFunding(active.filter(g=>!a33Shared(g)&&!glLinkedPocket(g)?.security));
    const shared=active.filter(g=>a33Shared(g)||glLinkedPocket(g)?.security);
    const currentSum=funding.currentSum;
    const remainSum=funding.remainSum;
    const effort=active.filter(g=>!a33Shared(g)&&!glLinkedPocket(g)?.security)
      .reduce((a,g)=>a+Math.max(0,Core.cents(glContribution(g))),0)/100;
    const covered=targetSum>0 ? Math.round(Math.max(0,Math.min(1,(funding.targetSum-remainSum)/targetSum))*100) : null;
    const currentView=['plan','done'].includes(glView)?glView:'projects';
    const masterTabs=[['projects','Mes projets'],['plan','Mon plan'],['done','Réalisations']]
      .map(([id,label])=>`<button type="button" class="gl-tab ${currentView===id?'active':''}" data-gl-view="${id==='projects'?'list':id}" aria-pressed="${currentView===id}">${label}</button>`).join('');
    const overview=`<section class="gl07-hero"><small>Mon capital réservé aux projets</small><b>${eur(currentSum)}</b>
      ${covered===null?'':`<progress max="100" value="${covered}" aria-label="Part des cibles couverte et documentée"></progress>`}
      <div class="gl07-hero-meta"><span>Objectif global : ${eur(targetSum)}</span>${covered===null?'':`<strong>${covered} %</strong>`}</div>
      ${shared.length?'<small>La progression ne compte que les parts documentées.</small>':''}</section>
      <div class="gl07-pair"><section class="card"><small>Reste à financer${shared.length?' (parts connues)':''}</small><b>${eur(remainSum)}</b></section>
      <section class="card"><small>Effort mensuel prévu</small><b>${eur(effort)}</b></section></div>`;
    const sortLabel = { progress: 'Progression', priority: 'Priorité', date: 'Échéance', amount: 'Montant' }[glSort];
    const tabs = `<details class="card gl07-view-options"${glView==='table'?' open':''}><summary>Comparaison et tri</summary><div class="gl-tabs">
      <button type="button" class="gl-tab ${glView === 'list' ? 'active' : ''}" data-gl-view="list">Liste</button>
      <button type="button" class="gl-tab ${glView === 'table' ? 'active' : ''}" data-gl-view="table">Tableau</button>
      <button type="button" class="gl-tab gl-sort" data-gl-sort>Trier : ${sortLabel} ⇅</button>
    </div></details>`;

    let body;
    if (!active.length) {
      body = '<section class="card"><div class="empty">Aucun objectif. Appuie sur « + Nouvel objectif » pour créer ton premier projet.</div></section>';
    } else if (glView === 'list') {
      body = glSorted().map((g, i) => {
        const col = glColor(g, goals.indexOf(g)); const shared = a33Shared(g); const pct = shared ? 0 : Math.round(glProgress(g)); const done = !shared && glDone(g);
        const contrib = shared ? 0 : glContribution(g);
        return `<article class="gl-card">
          <div class="gl07-project-main">
          <div class="gl-emo" style="background:${col}1a">${esc(g.e || '🎯')}</div>
          <div class="gl-body">
            <div class="gl-row1"><span class="gl-name">${g.primary ? '<span class="gl-star">★</span> ' : ''}${esc(g.n)}</span>${shared ? '<small>Poche commune</small>' : done ? '<span class="gl-done">✓</span>' : `<span class="gl-pct" style="color:${col}">${pct}%</span>`}</div>
            ${shared ? `<div class="gl-amt">Cible : ${eur(g.target)} · Part non définie</div>` : done ? `<div class="gl-amt"><b>${eur(g.target)}</b> · <span class="gl-done">Objectif atteint !</span></div>` : `<div class="gl-amt"><b>${eur(glCurrent(g))}</b> / ${eur(g.target)}</div>`}
            ${shared ? '' : `<div class="gl-bar"><span style="width:${Math.min(100, pct)}%;background:${col}"></span></div>`}
            <div class="gl-row3"><span>${g.targetDate ? 'Échéance : ' + dateLabelLong(g.targetDate).replace(/^\d+ /, '').replace(/(\w)\w* (\d{4})/, (m0, a, b) => m0) : (done ? 'Atteint' : 'Sans date')}</span><span class="contrib">${contrib > 0 ? eur(contrib) + ' /mois' : ''}</span></div>
          </div></div>
          <details class="gl07-project-details"><summary>Détail et simulation</summary>
            ${shared?'':`<div class="gl07-project-metrics">
              <div><small>Reste à financer</small><b>${eur(glRemaining(g))}</b></div>
              <div><small>Effort mensuel prévu</small><b>${eur(contrib)}</b></div>
            </div>`}
            <div class="gl07-detail-actions"><button type="button" class="ghost" data-gl-detail="${esc(g.id)}">Ouvrir l’objectif</button>
              <button type="button" class="ghost" data-a31-goal-preview="${esc(g.id)}">Simuler</button></div>
          </details></article>`;
      }).join('');
    } else {
      // Tableau + résumé global + donut catégories
      const rows = glSorted().map((g) => { const col = glColor(g, goals.indexOf(g)); const shared = a33Shared(g); const pct = shared ? 0 : Math.round(glProgress(g)); const done = !shared && glDone(g); return `<div class="gl-trow clickable" data-gl-detail="${esc(g.id)}">
        <span class="te">${esc(g.e || '🎯')}</span><span class="tn">${esc(g.n)}</span>
        <span class="tc"><b>${shared ? '—' : eur(glCurrent(g))}</b><small>${shared ? 'Poche commune' : 'épargné'}</small></span>
        <span class="tc"><b>${shared ? '—' : eur(glRemaining(g))}</b><small>reste</small></span>
        <span class="tp" style="color:${done ? 'var(--gl-p4)' : col}">${shared ? '—' : done ? '✓' : pct + '%'}</span></div>`; }).join('');
      const comparison = glSorted().map(g => {
        const pct = Math.max(0,Math.min(100,Math.round(glProgress(g))));
        return `<div class="row a31-goal-compare"><span>${esc(g.n)}</span>${a33Shared(g) ? '<small>Part non définie</small>' : num(g.target)>0 ? `<progress max="100" value="${pct}" aria-label="Progression : ${esc(g.n)}"></progress><b>${pct}%</b>` : '<small>Sans cible</small>'}</div>`;
      }).join('');
      body = `<section class="card gl-tbl">${rows}</section><section class="card"><div class="sec-head"><h2>Comparer mes objectifs</h2></div>${comparison}</section>`;

    }

    const plan=`<section class="card"><h2>Ma capacité financière</h2><p><b>${eur(effort)} / mois</b> d’effort prévu et documenté.</p>
      <p class="gl07-note">Les poches de sécurité restent à part. Un effort prévu ne prouve pas le montant disponible sur ton compte.</p></section>
      <section class="card"><h2>Rééquilibrer mes objectifs</h2><p>Compare deux poches avant de confirmer un ajustement. Aucun mouvement de fonds n’est déclenché ici par la consultation.</p>
      <button type="button" class="action" data-a31-goal-preview>Prévisualiser un rééquilibrage</button></section>
      <section class="card"><h2>Effort libéré</h2><p>Un objectif atteint ne suffit pas à prouver un effort disponible. Aucune réaffectation automatique.</p></section>`;
    const achievements=archived.filter(g=>!a33Shared(g)&&!glLinkedPocket(g)?.security&&glDone(g));
    const otherArchives=archived.filter(g=>!achievements.includes(g));
    const historyRows=rows=>rows.map(g=>`<button type="button" class="ghost gl07-history" data-gl-detail="${esc(g.id)}">${esc(g.n)} · ${eur(g.target)}</button>`).join('');
    const done=`<section class="card"><h2>Mes réalisations</h2>${historyRows(achievements)||'<p>Aucune réalisation documentée.</p>'}
      <p class="gl07-note">Comparaison annuelle indisponible : une date d’échéance n’est pas la date de réalisation d’un projet.</p></section>
      ${otherArchives.length?`<section class="card"><h2>Autres objectifs archivés</h2>${historyRows(otherArchives)}</section>`:''}`;
    const history=`<details class="card"><summary>Historique de mes objectifs</summary><p>Les mouvements de poche sont consultables dans le journal d’épargne.</p>
      ${typeof window.ORION_HYBRID_APP?.read === 'function'?'<button type="button" class="ghost" data-hybrid-journal>Consulter le journal d’épargne</button>':'<p>Journal indisponible dans cette version.</p>'}</details>`;
    $('#view').innerHTML = `<div class="stack gl-page gl07-page">
      <div class="sec-head"><h1>Mes objectifs</h1><button type="button" class="action" data-add-goal>＋ Nouveau</button></div>
      ${overview}<nav class="gl-tabs" aria-label="Espaces Objectifs">${masterTabs}</nav>
      ${currentView==='plan'?plan:currentView==='done'?done:tabs+'<div>'+body+'</div>'}${history}
    </div>`;
  }

  /* Détail objectif (fidèle maquette : montant, ring, reste, contribution, statut,
     scénarios "Et si ?", graphique projection, infos clés, actions). */
  /* A3.1 : scénarios sur les champs A3 existants. Aucun stockage ni déplacement réel. */
  function rc4GoalBlock(a,b,withdrawal) {
    if (!a||(!withdrawal&&!b)) return '';
    if(a.security||a===securityPocket()||a.id===securityPocket()?.id) return 'Poche de sécurité protégée : garde cette réserve intacte dans ce scénario.';
    if (withdrawal) {
      if(h4ExplicitPocket(a).length||goals.filter(g=>!g.archived&&g.linkedPocketId===a.id).length>1)
        return 'Retrait non évaluable : la poche contient des parts réservées ou partagées. Aucun partage n’est supposé.';
      if ((budget.recurringTemplates||[]).some(t=>t.kind==='expense'&&t.linkedPocketId===a.id))
        return 'Retrait non évaluable : des dépenses sont liées à cette poche.';
    } else if((extra.rcGoalPlans||[]).some(p=>p.end>=monthKeyAdd(svRealKey(),1)&&[a.id,b.id].some(k=>k===p.from||k===p.to))) {
      return 'Une répartition temporaire est déjà prévue sur une de ces poches : compare après sa fin pour éviter le chevauchement.';
    }
    return '';
  }
  function rc4GoalTimeline(g,p,delta,rateDelta,duration){
    const start=svRealKey(), remaining=Core.cents(g.target)-Core.cents(glCurrent(g))+delta;
    if(!Number.isSafeInteger(remaining))return 'Projection indisponible : montant hors limites.';
    if (remaining<=0) return 'Cible déjà financée.';
    const date=g.targetDate;
    const valid=typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date+'T00:00:00Z'))&&
      new Date(date+'T00:00:00Z').toISOString().slice(0,10)===date;
    let funded=0,residual=Math.max(0,remaining), ownDate=null;
    const todayDate=today();
    for(let i=1;i<=60;i++){
      const key=monthKeyAdd(start,i), day=rc4SimEnd(key);
      const rate=Core.cents(rcPocketRate(p,key))+(duration===0||i<=duration?rateDelta:0);
      if(!Number.isSafeInteger(rate)||rate<0||!Number.isSafeInteger(funded+rate))return 'Projection indisponible : versement hors limites.';
      funded+=rate;
      if(valid&&day<=date)residual=Math.max(0,remaining-funded);
      if(funded>=remaining){ownDate=day;break;}
    }
    const due=!valid?'Échéance non renseignée.'
      :date<todayDate?'Échéance passée.'
      :ownDate&&ownDate<=date?`Objectif couvert avant le ${dateLabelLong(date)} dans ce scénario.`
      :date>rc4SimEnd(monthKeyAdd(start,60))?'Échéance hors de la fenêtre de projection de 60 mois.'
      :`Encore ${eur(residual/100)} à financer à la date du ${dateLabelLong(date)}.`;
    return `${ownDate?'Cible estimée le '+dateLabelLong(ownDate)+'.':'Cible non atteinte sur les 60 mois simulés.'} ${due}`;
  }

  function a31GoalsPreview(id = '') {
    const pk = extra.pockets || [];
    const selected = goals.find(g => g.id === id);
    const pocket = selected && glLinkedPocket(selected);
    if (!pk.length) return openSheet('Simuler mes objectifs', '<p>Aucune poche disponible.</p>');
    const opts = pk.map(p => `<option value="${esc(p.id)}"${pocket?.id === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
    openSheet('Simuler mes objectifs', `<div id="a31GoalsSim" class="form">
      <label>Action<select name="mode"><option value="split">Rééquilibrer les versements mensuels</option><option value="temporary">${hybridProjection?'Rééquilibrer temporairement':'Simuler un rééquilibrage temporaire'}</option><option value="withdraw">Simuler un retrait</option></select></label>
      <label>Poche source<select name="source">${opts}</select></label>
      <label data-a31-target>Poche destinataire<select name="destination">${opts}</select></label>
      <label>Montant (€)<input type="number" name="amount" min="0" step="0.01" value="0" inputmode="decimal"></label>
      <label data-a33-duration hidden>Durée (mois)<input type="number" name="months" min="1" max="60" step="1" value="3" inputmode="numeric"></label>
      <div id="a31GoalResult" class="card" role="status" aria-live="polite"></div>
      <button type="button" class="action" data-a32-apply-split disabled>Confirmer les nouveaux versements mensuels</button>
      <p>Les montants des simulations ne sont pas enregistrés. La confirmation règle seulement les futurs versements proposés : elle ne déplace pas d’argent. Un retrait se confirme dans le journal d’épargne. ${hybridProjection?'Une répartition temporaire ne déplace aucun fonds.':'Les répartitions temporaires restent simulées.'}</p>
    </div>${hybridProjection&&(extra.rcGoalPlans||[]).length?`<details class="card"><summary>Répartitions temporaires enregistrées</summary>${extra.rcGoalPlans.map(p=>`<p>${esc(p.start)} à ${esc(p.end)} · ${eur(p.amountCents/100)}/mois : ${esc(pk.find(x=>x.id===p.from)?.name||'Poche')} → ${esc(pk.find(x=>x.id===p.to)?.name||'Poche')}</p>`).join('')}</details>`:''}`);
    const form = $('#a31GoalsSim');
    const dest = form.querySelector('[name=destination]');
    const from = form.querySelector('[name=source]');
    if (!pocket) from.value=pk.find(p=>!p.security&&p.id!==securityPocket()?.id)?.id||from.value;
    if (pk.length > 1) dest.value = pk.find(p => p.id !== from.value)?.id || '';
    const update = () => {
      const mode = form.querySelector('[name=mode]').value;
      const withdrawal = mode === 'withdraw';
      const temporary = mode === 'temporary';
      const duration = form.querySelector('[name=months]');
      duration.parentElement.hidden = !temporary;
      duration.parentElement.style.display = temporary ? '' : 'none';
      const months = Number(duration.value);
      form.querySelector('[data-a31-target]').hidden = withdrawal;
      form.querySelector('[data-a31-target]').style.display = withdrawal ? 'none' : '';
      dest.disabled = withdrawal;
      const a = pk.find(p => p.id === from.value), b = pk.find(p => p.id === dest.value);
      const input = form.querySelector('[name=amount]');
      const out = $('#a31GoalResult');
      const available = !a ? 0 : Core.cents(withdrawal ? a.balance : a.monthlyTarget);
      const delta = Core.cents(input.value);
      const apply=form.querySelector('[data-a32-apply-split]');
      const canApply=mode==='split'||temporary&&hybridProjection;
      apply.hidden=!canApply; apply.style.display=canApply?'':'none';
      apply.textContent=temporary?'Confirmer la répartition temporaire':'Confirmer les nouveaux versements mensuels';
      apply.disabled=!canApply||(temporary&&(!duration.validity.valid||!Number.isInteger(months)||months<1||months>60))||!a||!b||a.id===b.id||!input.validity.valid||!Number.isSafeInteger(delta)||delta<=0||delta>available||
        !Number.isSafeInteger(Core.cents(b?.monthlyTarget)+delta);
      if (!a || (!withdrawal && (!b || b.id === a.id)))
        return void (out.textContent = 'Choisis deux poches distinctes pour le rééquilibrage.');
      if (input.value === '' || !input.validity.valid || !Number.isSafeInteger(delta) || delta < 0 || delta > available)
        return void (out.textContent = 'Montant invalide ou supérieur au montant disponible sur la poche source.');
      if (temporary && (!duration.validity.valid || !Number.isInteger(months) || months < 1 || months > 60))
        return void (out.textContent = 'Choisis une durée entre 1 et 60 mois.');
      if (!withdrawal && (!Number.isSafeInteger(Core.cents(b.monthlyTarget) + delta) || Core.cents(b.monthlyTarget) < 0))
        return void (out.textContent = 'Versement de la poche destinataire invalide.');
      const blocked=rc4GoalBlock(a,b,withdrawal);
      if(blocked){apply.disabled=true;return void(out.textContent=blocked);}
      const scope = new Set([a.id, ...(withdrawal ? [] : [b.id])]);
      const rows = goals.filter(g => !g.archived && scope.has(glLinkedPocket(g)?.id));
      const summary = withdrawal
        ? `Solde de la poche : ${eur(available / 100)} → ${eur((available-delta) / 100)}`
        : `Versements : ${esc(a.name)} ${eur((available-delta)/100)}/mois · ${esc(b.name)} ${eur((Core.cents(b.monthlyTarget)+delta)/100)}/mois. Total inchangé.`;
      const periods=Array.from({length:temporary?Math.min(months,6):6},(_,i)=>({date:rc4SimEnd(monthKeyAdd(svRealKey(),i+1)),extraCents:0}));
      const cash=withdrawal?'Ce scénario ne compte pas le retrait comme une entrée sur ton compte.':
        rc4SimCashText(rc4SimCash(periods))+(temporary&&months>6?' Seuls les six premiers mois sont évalués en trésorerie.':'');
      out.innerHTML = `<b>${summary}</b><p data-rc4-goal-cash>${esc(cash)}</p>`+
        (temporary ? `<p>Pendant ${months} mois, puis retour aux réglages actuels. Aucun changement enregistré.</p>` : '') + rows.map(g => {
        const p = glLinkedPocket(g);
        if (a33Shared(g)||h4Restricted(g)) return `<div class="row"><b>${esc(g.n)}</b><small>Poche partagée ou affectée : aucun versement individuel futur supposé.</small></div>`;
        const target=Core.cents(g.target);
        if(!Number.isSafeInteger(target)||target<=0)return `<div class="row"><b>${esc(g.n)}</b><small>Aucune cible chiffrée.</small></div>`;
        const rate=withdrawal?0:p.id===a.id?-delta:delta;
        const balanceDelta=withdrawal?delta:0;
        const remaining=Math.max(0,target-Core.cents(glCurrent(g))+balanceDelta);
        const before=rc4GoalTimeline(g,p,0,0,0);
        const after=rc4GoalTimeline(g,p,balanceDelta,rate,temporary?months:0);
        return `<div class="card"><b>${esc(g.n)}</b><p><small>${eur(remaining/100)} restant à financer · ${esc(after)}</small></p>${before!==after?`<details><summary>Comparer au plan actuel</summary><p>${esc(before)}</p></details>`:''}</div>`;
      }).join('') + (rows.length ? '' : '<p>Aucun objectif actif lié aux poches sélectionnées.</p>');
    };
    form.addEventListener('input', update);
    form.addEventListener('change', update);
    update();
  }

  function goalDetail(id) {
    const g = goals.find(x => x.id === id); if (!g) return;
    if (!g.archived && a33Shared(g)) {
      const p = glLinkedPocket(g);
      if (p) return openSheet('Détail de l’objectif', `<div class="gl-d-head"><div class="gl-d-emo">${esc(g.e || '🎯')}</div><div style="flex:1;min-width:0"><b>${esc(g.n)}</b><small>Poche commune : ${esc(p.name)}</small></div><button class="link" data-edit-goal="${esc(g.id)}">Modifier</button></div>
        <section class="card"><div class="row"><b>Cible du projet</b><span>${eur(g.target)}</span></div><div class="row"><b>Solde commun</b><span>${eur(p.balance)}</span></div><p>Ce solde est partagé entre plusieurs objectifs. La part et la date de chaque projet ne sont pas établies.</p></section>
        <button type="button" class="ghost" data-a31-goal-preview="${esc(g.id)}">Simuler un rééquilibrage ou un retrait</button>
        ${a33PocketHistory(p)}
        <button type="button" class="ghost" data-gl-primary="${esc(g.id)}">${g.primary ? '★ Principal' : 'Définir principal'}</button>`);
    }
    const i = goals.indexOf(g); const col = glColor(g, i);
    const cur = glCurrent(g), tgt = num(g.target), pct = Math.round(glProgress(g)), rem = glRemaining(g);
    const contrib = glContribution(g); const st = glStatus(g);
    const mt = glMonthsToTarget(g); const needed = glNeeded(g);
    const proj = glProjDate(g); const projTxt = proj ? proj.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) : '—';
    // ring SVG
    const R = 30, C = 2 * Math.PI * R, off = C * (1 - Math.min(1, pct / 100));
    const ring = `<svg class="gl-ring" viewBox="0 0 74 74"><circle cx="37" cy="37" r="${R}" fill="none" stroke="#eef2f0" stroke-width="7"/><circle cx="37" cy="37" r="${R}" fill="none" stroke="${col}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 37 37)"/><text x="37" y="41" text-anchor="middle" font-size="15" font-weight="800" fill="${col}">${pct}%</text></svg>`;
    // scénarios Et si ?
    const baseC = Math.max(0, contrib);
    const scn = [baseC, baseC + 25, baseC + 50, baseC + 100].map((c, idx) => {
      const pm = glProjMonths(g, c); const d = pm != null ? glAddMonths(pm) : null;
      const baseM = glProjMonths(g, baseC); const delta = (baseM != null && pm != null) ? baseM - pm : null;
      return `<div class="gl-scn ${idx === 0 ? 'cur' : ''}"><div><b>${eur(c)}/mois</b>${idx === 0 ? ' <small>(actuel)</small>' : ''}</div><div class="date">${d ? d.toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' }) : '—'}</div>${delta && idx > 0 ? `<div class="delta pos">−${delta} mois</div>` : '<div class="delta"></div>'}</div>`;
    }).join('');
    // graphique projection
    const chart = goalProjChart(g, col);
    openSheet('Détail de l\'objectif', `
      <div class="gl-d-head"><div class="gl-d-emo" style="background:${col}1a">${esc(g.e || '🎯')}</div><div style="flex:1;min-width:0"><b>${g.primary ? '★ ' : ''}${esc(g.n)}</b><small>${g.targetDate ? 'Échéance : ' + dateLabelLong(g.targetDate) + (mt != null ? ` (dans ${mt} mois)` : '') : 'Sans date cible'}</small></div><button class="link" data-edit-goal="${g.id}">Modifier</button></div>
      <div class="gl-d-main"><div class="gl-d-amt"><b>${eur(cur)}</b> <small>/ ${eur(tgt)}</small><div class="gl-d-rest">${glDone(g) ? '🎉 Objectif atteint' : eur(rem) + ' restants'}</div></div>${ring}</div>
      <div class="gl-d-bar gl-bar" style="height:8px"><span style="width:${Math.min(100, pct)}%;background:${col}"></span></div>
      <div style="margin-top:12px"><span class="gl-status gl-st-${st.cls}">${st.cls === 'ahead' ? '⏩' : st.cls === 'late' ? '⚠️' : st.cls === 'done' ? '🎉' : st.cls === 'ontime' ? '✓' : 'ℹ️'} ${st.label}</span></div>
      <div class="gl-d-3">
        <div class="k"><small>Contribution</small><b>${contrib > 0 ? eur(contrib) : '—'}</b></div>
        <div class="k"><small>Pour être à l'heure</small><b>${needed != null ? eur(needed) : '—'}</b></div>
        <div class="k"><small>Date estimée</small><b>${projTxt}</b></div>
      </div>
      ${contrib > 0 && needed != null && needed > contrib + 1 ? `<div class="insight" style="border-left-color:${col}">Il manque environ <b>${eur(needed - contrib)}/mois</b> pour tenir l'échéance.</div>` : ''}
      <button type="button" class="ghost" data-a31-goal-preview="${esc(id)}">Simuler un rééquilibrage ou un retrait</button>
      <div class="sec-head" style="margin-top:14px"><h2>Et si j'épargnais plus ?</h2></div>${scn}
      <div class="sec-head" style="margin-top:14px"><h2>Progression de l'objectif</h2></div>
      <section class="card">${chart}</section>
      ${a33PocketHistory(glLinkedPocket(g))}
      <div class="sec-head" style="margin-top:14px"><h2>Informations clés</h2></div>
      <section class="card">
        ${g.cat ? `<div class="gl-info"><b>Catégorie</b><span>${esc(g.cat)}</span></div>` : ''}
        <div class="gl-info"><b>Date de création</b><span>${g.createdAt ? dateLabelLong(g.createdAt) : '—'}</span></div>
        ${glLinkedPocket(g) ? `<div class="gl-info"><b>Poche liée</b><span>${esc(glLinkedPocket(g).emoji)} ${esc(glLinkedPocket(g).name)}</span></div>` : ''}
        ${g.desc ? `<div class="gl-info"><b>Description</b><span>${esc(g.desc)}</span></div>` : ''}
      </section>
      <div class="gl-acts">
        <button class="ghost" data-gl-primary="${g.id}">${g.primary ? '★ Principal' : 'Définir principal'}</button>
        ${glDone(g) ? `<button class="ghost" data-gl-archive="${g.id}">${g.archived ? 'Désarchiver' : 'Archiver 🎉'}</button>` : `<button class="ghost" data-edit-goal="${g.id}">Modifier</button>`}
      </div>`);
  }

  function goalProjChart(g, col) {
    const cur = glCurrent(g), tgt = num(g.target), contrib = glContribution(g);
    const W = 320, H = 150, padL = 30, padR = 8, padT = 10, padB = 20, iw = W - padL - padR, ih = H - padT - padB;
    const months = contrib > 0 ? Math.min(24, Math.max(3, glProjMonths(g) || 12)) : 12;
    const p=glLinkedPocket(g);
    const pts=[Math.min(tgt||cur,cur)];
    let cumulative=cur;
    for(let i=1;i<=months;i++){
      const monthly=p&&hybridProjection&&!a33Shared(g)&&!h4Restricted(g)?rcPocketRate(p,monthKeyAdd(svRealKey(),i)):contrib;
      cumulative+=monthly;pts.push(Math.min(tgt||cur,cumulative));
    }
    const maxV = Math.max(tgt || 1, ...pts, 1);
    const X = i => padL + (i / months) * iw, Y = v => padT + ih - (v / maxV) * ih;
    let grid = '', ylab = '';
    for (let gg = 0; gg <= 2; gg++) { const v = maxV * gg / 2, yy = Y(v); grid += `<line class="gl-grid" x1="${padL}" y1="${yy.toFixed(1)}" x2="${W - padR}" y2="${yy.toFixed(1)}"/>`; ylab += `<text class="gl-axis" x="2" y="${(yy + 3).toFixed(1)}">${v >= 1000 ? (v / 1000).toFixed(0) + 'k' : Math.round(v)}</text>`; }
    const path = pts.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(' ');
    const tgtY = Y(tgt || maxV);
    const xlab = `<text class="gl-axis" x="${padL}" y="${H - 6}">auj.</text><text class="gl-axis" text-anchor="end" x="${W - padR}" y="${H - 6}">${glProjDate(g) ? glProjDate(g).toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' }) : '+' + months + ' m'}</text>`;
    return `<svg class="gl-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">${grid}${ylab}<line class="gl-target-line" x1="${padL}" y1="${tgtY.toFixed(1)}" x2="${W - padR}" y2="${tgtY.toFixed(1)}"/><path class="gl-line-proj" d="${path}" style="stroke:${col}"/>${xlab}</svg>`;
  }

  const GL_EMOJIS = ['🏠', '✈️', '🚗', '🎓', '🎁', '🛟', '💍', '📷', '🛠️', '💻', '🏝️', '🎯'];
  function goalForm(id = '') {
    const g = id === '' ? {} : goals.find(x => x.id === id) || {};
    const curEmoji = g.e || '🎯';
    openSheet(id === '' ? 'Ajouter un objectif' : 'Modifier l\'objectif', `<form class="form" id="goalForm"><input type="hidden" name="itemId" value="${id}">
      <label>Icône</label>
      <div class="gl-emopick">${GL_EMOJIS.map(em => `<button type="button" class="${em === curEmoji ? 'on' : ''}" data-gl-emoji="${em}">${em}</button>`).join('')}</div>
      <input type="hidden" name="emoji" value="${esc(curEmoji)}">
      <label>Nom de l'objectif<input name="name" required value="${esc(g.n || '')}" placeholder="Ex : Voyage à New York"></label>
      <div class="two"><label>Montant cible (€)<input type="number" name="target" step="1" value="${num(g.target) || ''}"></label><label>Déjà épargné (€)<input type="number" name="current" step="1" value="${num(g.current) || ''}" ${g.linkedPocketId ? 'disabled' : ''}></label></div>
      ${g.linkedPocketId ? '<small class="subtle">Montant actuel dérivé de la poche liée.</small>' : ''}
      <label>Date cible<input type="date" name="targetDate" value="${g.targetDate || ''}"></label>
      <label>Contribution mensuelle prévue (€)<input type="number" name="contribution" step="1" value="${num(g.contribution) || ''}" ${g.linkedPocketId ? 'disabled' : ''}></label>
      <label>Poche d'épargne liée (optionnel)<select name="linkedPocketId"><option value="">— Aucune —</option>${(extra.pockets || []).map(p => `<option value="${p.id}" ${g.linkedPocketId === p.id ? 'selected' : ''}>${esc(p.emoji)} ${esc(p.name)}</option>`).join('')}</select><small class="subtle">Si liée, l'objectif avance automatiquement avec ton épargne validée.</small></label>
      <label>Catégorie (optionnel)<input name="cat" value="${esc(g.cat || '')}" placeholder="Ex : Voyage"></label>
      <label>Description (optionnel)<textarea name="desc" rows="2">${esc(g.desc || '')}</textarea></label>
      <label><input type="checkbox" name="primary" ${g.primary ? 'checked' : ''}> Objectif principal (affiché sur l'Accueil)</label>
      <button class="action">${id === '' ? 'Créer' : 'Enregistrer'}</button>${id !== '' ? '<button type="button" class="ghost danger" data-delete-goal>Supprimer</button>' : ''}</form>`);
  }

  function renderStrategy() {
    setTitle('Ma stratégie', false);
    const rate = stratPreviewRate != null ? stratPreviewRate : num(extra.strategy?.rate);
    const x = strategyCalc(rate);
    const rates = extra.strategy?.scenarioRates || { prudent: 5, central: 7, dynamique: 10 };
    const scenarios = SCENARIOS.map(s => ({ ...s, rate: num(rates[s.key]) || s.rate }));
    const engines = {}; scenarios.forEach(s => { engines[s.key] = financeEngine(x.capital, x.monthly, s.rate, x.horizon); });
    const centralEngine = engines.central || x.engine;

    $('#view').innerHTML = `<div class="stack strategy-grid-layout">
      <div class="sec-head span-3"><button class="link" data-go="plus">‹ Retour</button><button class="mini-action" data-edit-strategy>✎ Modifier mes paramètres</button></div>

      <!-- 1. POINT DE BASCULE -->
      <section class="card gauge-card span-2" data-explain="bascule">
        <div class="sec-head"><h2>Point de bascule</h2></div>
        <div class="gauge-layout">
          ${semiGauge(x.progress, '#20ad6f', eur(x.gain), `Ton rendement annuel (${x.rate.toFixed(2).replace('.', ',')}%)`)}
          <div class="gauge-target"><small>Versement annuel</small><b>${eur(x.annual)} / an</b></div>
        </div>
        <div class="strategy-number" style="margin-top:8px">${monthsToText(x.basculeMonths)}</div>
        <div class="subtle">${x.basculeMonths != null ? 'Estimation : ' + monthsToDate(x.basculeMonths) : ''}</div>
        <div class="insight" style="margin-top:12px">Le point de bascule est atteint quand le rendement annuel de ton capital est supérieur ou égal à tes versements annuels personnels.</div>
        <div class="strategy-kpi" style="margin-top:10px"><small>Capital nécessaire (théorique)</small><b>${x.target ? eur(x.target) : '—'}</b><small class="subtle">Basé sur ${x.rate.toFixed(2).replace('.', ',')}% de rendement</small></div>
      </section>

      <!-- 2. PARAMÈTRES -->
      <section class="card span-1">
        <div class="sec-head"><h2>Vue rapide</h2></div>
        <div class="param-row clickable" data-edit-strategy><span>Capital actuel</span><b>${eur(x.capital)}</b></div>
        <div class="param-row clickable" data-edit-strategy><span>Versement mensuel</span><b>${eur(x.monthly)}</b></div>
        <div class="param-row clickable" data-edit-strategy><span>Versement annuel</span><b>${eur(x.annual)}</b></div>
        <div class="param-row clickable" data-edit-strategy><span>Rendement annuel</span><b>${x.rate.toFixed(2).replace('.', ',')} %</b></div>
        <div class="param-row clickable" data-edit-strategy><span>Horizon de projection</span><b>${x.horizon} ans</b></div>
        <button class="action" style="margin-top:10px" data-edit-strategy>Modifier mes paramètres</button>
      </section>

      <!-- 3. TON ARGENT TRAVAILLE POUR TOI / EXPRESSION DE TON CAPITAL -->
      <section class="card span-3" id="expression-card">
        <div class="sec-head"><h2>Expression de ton capital</h2></div>
        <div class="expr-row">
          <span class="expr-ic">🐷</span>
          <div class="expr-body">
            <b>Ton argent travaille pour toi</b>
            <div class="expr-tiles">
              <div class="expr-tile"><b>${eur(x.gain)}</b><small>par an</small></div>
              <div class="expr-tile"><b>${eur(x.monthlyGain)}</b><small>par mois</small></div>
              <div class="expr-tile"><b>${eur(x.dailyGain)}</b><small>par jour</small></div>
            </div>
          </div>
        </div>
        <div class="expr-row clickable" data-explain="bascule">
          <span class="expr-ic">⏱️</span>
          <div class="expr-body"><b>Ton capital travaille à ${Math.round(x.progress)}%</b><small>de ton effort annuel</small></div>
        </div>
        <div class="expr-row clickable" data-explain="liberte">
          <span class="expr-ic">🕊️</span>
          <div class="expr-body"><b>Taux de liberté financière ${x.libertyPct}%</b><small>de tes dépenses annuelles (${eur(x.annualExpenses)}) couvertes</small></div>
        </div>
      </section>

      <!-- 4. ÉVOLUTION DE TON CAPITAL -->
      <section class="card span-2">
        <div class="sec-head"><h2>Évolution de ton capital</h2></div>
        <div class="tabs metric-tabs">
          <button data-metric="capital" class="${stratMetric === 'capital' ? 'active' : ''}">Capital total</button>
          <button data-metric="interets" class="${stratMetric === 'interets' ? 'active' : ''}">Intérêts cumulés</button>
          <button data-metric="versements" class="${stratMetric === 'versements' ? 'active' : ''}">Versements</button>
        </div>
        <div class="strategy-number" style="font-size:22px;margin-top:10px">Capital estimé dans ${x.horizon} ans : ${eur(pointAtYear(centralEngine, x.horizon)[stratMetric])}</div>
        <div class="chart-wrap" data-chart-tooltip>
          ${lineChartSVG('chart-evolution', scenarios.map(s => ({ color: s.color, data: engines[s.key].points.filter((_, i) => i % Math.max(1, Math.round(engines[s.key].points.length / 60)) === 0).map(p => ({ x: p.year, y: p[stratMetric] })) })), { markers: x.basculeMonths != null ? [{ x: x.basculeMonths / 12, y: pointAtYear(centralEngine, x.basculeMonths / 12)[stratMetric], color: '#128957' }] : [] })}
          <div class="chart-tooltip" id="tt-chart-evolution" hidden></div>
        </div>
        <div class="chart-legend">${scenarios.map(s => `<span><i style="background:${s.color}"></i>${s.label} (${s.rate.toFixed(0)}%)</span>`).join('')}</div>
        <div class="metric-grid" style="margin-top:10px">
          <div class="metric"><small>Capital actuel</small><b>${eur(x.capital)}</b></div>
          <div class="metric"><small>Total versé (${x.horizon} ans)</small><b>${eur(x.monthly * 12 * x.horizon)}</b></div>
        </div>
        <small class="subtle" style="display:block;margin-top:6px">👉 Survole ou touche le graphique pour voir le détail année par année.</small>
      </section>

      <!-- 5. POINT D'ACCÉLÉRATION -->
      <section class="card gauge-card span-2" data-explain="accel">
        <div class="sec-head"><h2>Point d’accélération</h2></div>
        <div class="gauge-layout">
          ${semiGauge(x.accelMonths != null ? Math.min(100, (x.gain / (x.annual * 2 || 1)) * 100) : 0, '#2f6fe4', eur(x.gain), `Ton rendement annuel (${x.rate.toFixed(2).replace('.', ',')}%)`)}
          <div class="gauge-target"><small>Double versement annuel</small><b>${eur(x.annual * 2)} / an</b></div>
        </div>
        <div class="strategy-number" style="margin-top:8px">${monthsToText(x.accelMonths)}</div>
        <div class="subtle">${x.accelMonths != null ? 'Estimation : ' + monthsToDate(x.accelMonths) : ''}</div>
        <div class="insight" style="margin-top:12px">Le point d’accélération est atteint quand le rendement annuel de ton capital est au moins deux fois supérieur à tes versements annuels personnels.</div>
        <div class="strategy-kpi" style="margin-top:10px"><small>Capital nécessaire (théorique)</small><b>${x.target2 ? eur(x.target2) : '—'}</b><small class="subtle">Basé sur ${x.rate.toFixed(2).replace('.', ',')}% de rendement</small></div>
      </section>

      <!-- 6. SCÉNARIOS + COMPARAISON -->
      <section class="card span-3">
        <div class="sec-head"><h2>Comparaison des scénarios à ${x.horizon} ans</h2></div>
        <div class="scenario-compare">
          ${scenarios.map(s => { const e = engines[s.key]; const last = e.points[e.points.length - 1]; const pct = last.capital ? Math.round((last.interets / last.capital) * 100) : 0; return `<div class="scenario-donut-card clickable" data-scenario="${s.rate}">
            <small>${s.label}<br><b>${s.rate.toFixed(0)}% / an</b></small>
            <div class="donut scenario-donut" style="background:conic-gradient(${s.color} 0% ${pct}%, #e9efeb ${pct}% 100%)"><div class="donut-center"><b>${eur(last.capital)}</b></div></div>
            <div class="scenario-gain">+${eur(last.interets)}</div>
          </div>`; }).join('')}
        </div>
        <div class="scenario-row" style="margin-top:6px"><span>Versements cumulés (identiques pour les 3 scénarios)</span><b>${eur(x.monthly * 12 * x.horizon)}</b></div>
      </section>

      <!-- 7. ET SI ? -->
      <section class="card span-2">
        <div class="sec-head"><h2>Simulation « Et si ? »</h2></div>
        <div class="subtle">Ajuste ton versement mensuel</div>
        <div class="whatif-slider-row">
          <input type="range" id="stratWhatifSlider" min="100" max="1000" step="10" value="${stratWhatIfDelta}">
          <b id="stratWhatifValue">${eur(stratWhatIfDelta)} / mois</b>
        </div>
        <div id="whatifStratResult">${whatIfStrategyBlock(stratWhatIfDelta, x)}</div>
      </section>

      <!-- 8. PROJECTION DÉTAILLÉE -->
      <section class="card span-2">
        <div class="sec-head"><h2>Projection détaillée</h2></div>
        <div class="tabs proj-tabs">${scenarios.map(s => `<button data-proj="${s.key}" class="${stratProjScenario === s.key ? 'active' : ''}">${s.label} ${s.rate.toFixed(0)}%</button>`).join('')}</div>
        <div class="chart-wrap" data-chart-tooltip>
          ${(() => { const e = engines[stratProjScenario] || centralEngine; const sample = e.points.filter((_, i) => i % Math.max(1, Math.round(e.points.length / 60)) === 0);
            return lineChartSVG('chart-projection', [
              { color: '#128957', data: sample.map(p => ({ x: p.year, y: p.capital })) },
              { color: '#728077', dash: '5 4', data: sample.map(p => ({ x: p.year, y: p.versements })) },
              { color: '#2781d8', dash: '2 4', data: sample.map(p => ({ x: p.year, y: p.interets })) }
            ]); })()}
          <div class="chart-tooltip" id="tt-chart-projection" hidden></div>
        </div>
        <div class="chart-legend"><span><i style="background:#128957"></i>Capital total</span><span><i style="background:#728077"></i>Versements cumulés</span><span><i style="background:#2781d8"></i>Intérêts cumulés</span></div>
      </section>

      <!-- 9. REPÈRES -->
      <section class="card span-1" id="reperes-card">
        <div class="sec-head"><h2>Repères clés</h2></div>
        <div class="subtle" style="margin-bottom:6px">Scénario ${(scenarios.find(s => s.key === stratProjScenario) || scenarios[1]).label} (${(scenarios.find(s => s.key === stratProjScenario) || scenarios[1]).rate.toFixed(0)}%)</div>
        <div class="reperes-list">
          ${snapshotYears(x.horizon).map(y => { const e = engines[stratProjScenario] || centralEngine; const p = pointAtYear(e, y); return `<div class="repere-row"><b>${new Date().getFullYear() + Math.round(y)}</b><span>${eur(p.capital)}</span><small>versé ${eur(p.versements)} · intérêts ${eur(p.interets)}</small></div>`; }).join('')}
        </div>
      </section>

      <!-- INFORMATIONS IMPORTANTES -->
      <section class="card span-3 info-card">
        <div class="sec-head"><h2>Informations importantes</h2></div>
        <ul class="info-list">
          <li>Les rendements affichés sont des hypothèses, pas des garanties.</li>
          <li>Les performances passées ne préjugent pas des performances futures.</li>
          <li>Investir comporte un risque de perte en capital.</li>
          <li>Réinvestir les gains accélère fortement la croissance (effet composé).</li>
          <li>Commencer tôt est ton plus grand avantage.</li>
          <li>L’inflation n’est pas prise en compte dans ces projections.</li>
        </ul>
        <div class="insight" style="margin-top:8px"><b>Ces projections ne garantissent aucun rendement futur.</b></div>
      </section>
    </div>`;

    const projScenario = scenarios.find(s => s.key === stratProjScenario) || scenarios[1];
    chartData['chart-evolution'] = { type: 'multi', maxYear: x.horizon, getMetric: () => stratMetric, series: scenarios.map(s => ({ label: s.label, rate: s.rate, color: s.color, points: engines[s.key].points })) };
    chartData['chart-projection'] = { type: 'single', maxYear: x.horizon, series: [{ label: projScenario.label, points: (engines[stratProjScenario] || centralEngine).points }] };
  }

  function whatIfStrategyBlock(delta, base) {
    const withDelta = financeEngine(base.capital, base.monthly + num(delta), base.rate, base.horizon);
    const gainedMonths = (base.basculeMonths ?? 0) - (withDelta.basculeMonth ?? 0);
    const capH = base.engine.finalCapital, capHDelta = withDelta.finalCapital;
    const intH = base.engine.finalInterets, intHDelta = withDelta.finalInterets;
    return `
      <div class="whatif-row"><span>Impact sur ton point de bascule</span><b class="pos">${gainedMonths > 0 ? '−' + monthsToText(gainedMonths) : (gainedMonths < 0 ? '+' + monthsToText(-gainedMonths) : '±0')}</b></div>
      <div class="whatif-row"><span>Nouveau point de bascule</span><b>${monthsToText(withDelta.basculeMonth)} · ${monthsToDate(withDelta.basculeMonth)}</b></div>
      <div class="whatif-row"><span>Capital estimé à ${base.horizon} ans</span><b class="pos">+${eur(capHDelta - capH)}</b><small>(${eur(capHDelta)} au lieu de ${eur(capH)})</small></div>
      <div class="whatif-row"><span>Intérêts supplémentaires</span><b class="pos">+${eur(intHDelta - intH)}</b><small>sur ${base.horizon} ans</small></div>
    `;
  }

  function nearestChartPoint(points, year) {
    let best = points[0];
    for (const p of points) { if (Math.abs(p.year - year) < Math.abs(best.year - year)) best = p; }
    return best;
  }

  function chartYearFromClientX(svg, clientX, maxYear) {
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return 0;
    const relX = Math.min(rect.width, Math.max(0, clientX - rect.left));
    const vbX = relX * (CHART_W / rect.width);
    const plotW = CHART_W - CHART_PAD_L - CHART_PAD_R;
    const frac = Math.min(1, Math.max(0, (vbX - CHART_PAD_L) / plotW));
    return frac * maxYear;
  }

  function handleChartHover(e) {
    const svg = e.target.closest('svg.chart-svg');
    // masquer toute info-bulle si le pointeur n'est plus sur un graphique
    Object.keys(chartData).forEach(id => { const tt = document.getElementById('tt-' + id); if (tt && (!svg || svg.id !== id)) tt.hidden = true; });
    if (!svg) return;
    const data = chartData[svg.id];
    const tooltip = document.getElementById('tt-' + svg.id);
    if (!data || !tooltip) return;
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const year = chartYearFromClientX(svg, clientX, data.maxYear);
    const yearLabel = new Date().getFullYear() + Math.round(year);
    let html = `<div class="tt-year">Année ${yearLabel}</div>`;
    if (data.type === 'multi') {
      const metric = data.getMetric();
      const metricLabel = { capital: 'Capital total', interets: 'Intérêts cumulés', versements: 'Versements cumulés' }[metric];
      html += `<div class="tt-metric">${metricLabel}</div>`;
      data.series.forEach(s => { const p = nearestChartPoint(s.points, year); html += `<div class="tt-row"><i style="background:${s.color}"></i>${s.label} (${s.rate.toFixed(0)}%) <b>${eur(p[metric])}</b></div>`; });
    } else {
      const p = nearestChartPoint(data.series[0].points, year);
      html += `<div class="tt-row"><span>Capital total</span><b>${eur(p.capital)}</b></div><div class="tt-row"><span>Versements cumulés</span><b>${eur(p.versements)}</b></div><div class="tt-row"><span>Intérêts cumulés</span><b>${eur(p.interets)}</b></div>`;
    }
    tooltip.innerHTML = html;
    tooltip.hidden = false;
    const rect = svg.getBoundingClientRect();
    const clampedLeft = Math.min(rect.width - 10, Math.max(10, clientX - rect.left));
    tooltip.style.left = clampedLeft + 'px';
  }
  document.addEventListener('mousemove', handleChartHover);
  document.addEventListener('touchmove', e => { handleChartHover(e); }, { passive: true });
  document.addEventListener('mouseleave', () => { Object.keys(chartData).forEach(id => { const tt = document.getElementById('tt-' + id); if (tt) tt.hidden = true; }); });

  function menuRow(ic, title, sub, action) { return `<div class="row clickable" ${action || ''}><div class="ico">${ic}</div><div class="row-main"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</div><span class="chev">›</span></div>`; }

  // Les actions isolées sont validées contre la même révision que l'écran.
  function rc2Money(raw){
    const m=/^(\d+)(?:\.(\d{1,2}))?$/.exec(raw??'');
    if(!m)throw Error('Indique un montant exact en euros.');
    const n=Number(m[1])*100+Number((m[2]||'').padEnd(2,'0'));
    if(!Number.isSafeInteger(n)||n>1e14)throw Error('Montant hors limites.');
    return n;
  }
  function h3NativeWrite(action) {
    if (!hybridProjection || !Number.isSafeInteger(hybridRevision)) throw Error('Recharge le budget avant de confirmer.');
    return Hybrid.writeNative(action, hybridRevision).then(() => location.reload());
  }

  function h3TogglePaid(control) {
    if (!['income','expense'].includes(control.dataset.toggle)) throw Error('Opération introuvable.');
    const field=control.dataset.toggle === 'income' ? 'income' : 'expenses';
    const month=key(), index=Number(control.dataset.index);
    const displayed=monthObj(month)[field]?.[index], row=budget.monthlyData[month]?.[field]?.[index];
    if (!Number.isSafeInteger(index) || index<0 || !displayed || !row || !row.id ||
      displayed.id!==row.id || displayed.paid!==row.paid || row.templateId || row.recurring || row.autoEventExpense ||
      row.sourceType || row.sourceEventId || row.sourceOccurrenceDate || row.sourceArchived ||
      budget.monthlyData[month][field].filter(x=>x?.id===row.id).length!==1)
      throw Error('Cette opération ne peut pas être validée ici : son identité ou son origine doit être vérifiée.');
    const paid=row.paid!==true;
    return h3NativeWrite({kind:'paid',month,field,index:Hybrid.nativeIndex(month,field,row.id),id:row.id,paid,date:paid?today():''});
  }

  function h2Movement(initialKind='transfer') {
    const hybrid=window.ORION_HYBRID_APP, state=hybrid?.read();
    if (!state) throw Error('Active d’abord le journal d’épargne.');
    const candidate=hybrid.role==='candidat';
    const selected=kind=>kind===initialKind?' selected':'';
    const pockets=extra.pockets.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
    const corrected=new Set(state.entries.filter(e=>e.kind==='correction').map(e=>e.corrects));
    const corrections=state.entries.filter(e=>e.kind!=='correction'&&!corrected.has(e.id))
      .map(e=>`<option value="${esc(e.id)}">${esc(e.date)} · ${eur(e.cents/100)} · ${esc(e.id)}</option>`).join('');
    openSheet('Nouveau mouvement d’épargne',`<form id="h2Move" class="form" data-revision="${state.revision}">
      <label>Mouvement<select name="kind"><option value="transfer"${selected('transfer')}>Transfert entre poches</option><option value="deposit"${selected('deposit')}>Apport à une poche</option>
      ${candidate?`<option value="withdraw"${selected('withdraw')}>Retrait d’une poche</option><option value="correction">Corriger un mouvement</option>`:''}</select></label>
      <label>Poche source<select name="from"><option value="">Aucune / hors des poches</option>${pockets}</select></label>
      <label>Poche destinataire<select name="to"><option value="">Aucune / hors des poches</option>${pockets}</select></label>
      <label>Montant (€)<input name="amount" type="number" step="0.01" min="0.01" inputmode="decimal"></label>
      ${candidate?`<label>Mouvement à corriger (correction uniquement)<select name="corrects"><option value="">Choisir</option>${corrections}</select></label>
      <label>Motif (correction uniquement)<input name="reason" maxlength="160"></label>`:''}
      <p class="insight">Seuls les soldes des poches changent. Rien n’est ajouté aux dépenses, revenus ou mouvements bancaires.</p>
      <button class="action">Enregistrer le mouvement</button></form>`);
  }

  async function h2Save(form, fd) {
    const h=window.ORION_HYBRID_APP, kind=fd.get('kind'), state=h.read();
    const expected=Number(form.dataset.revision);
    if (!state || state.revision!==expected) throw Error('Le journal a changé. Rouvre le formulaire avant de confirmer.');
    let from=fd.get('from')||null, to=fd.get('to')||null, cents, add={};
    if(kind==='correction'){
      const prev=state.entries.find(e=>e.id===fd.get('corrects'));
      const reason=String(fd.get('reason')||'').trim();
      if(!prev || !reason || reason.length>160)throw Error('Choisis le mouvement à corriger et indique un motif.');
      from=prev.to;to=prev.from;cents=prev.cents;add={corrects:prev.id,reason};
    }else{
      const money=/^(\d+)(?:\.(\d{1,2}))?$/.exec(String(fd.get('amount')||''));
      cents=money ? Number(money[1])*100+Number((money[2]||'').padEnd(2,'0')) : 0;
      if(!Number.isSafeInteger(cents)||cents<=0)throw Error('Saisis un montant positif avec deux décimales au maximum.');
      if(kind==='deposit'&&from)throw Error('Pour un apport, laisse la source hors des poches. Sinon, choisis Transfert.');
      if(kind==='withdraw'&&to)throw Error('Pour un retrait, laisse la destination hors des poches. Sinon, choisis Transfert.');
    }
    const e={id:crypto.randomUUID(),date:today(),kind,from,to,cents,...add};
    try{await h.append(e,expected);}
    catch(err){throw Error((err.message||'Enregistrement interrompu.')+' Vérifie le journal avant de ressaisir un mouvement.');}
    location.reload();
  }

  function showHybridJournal(initialMonth) {
    openSheet('Journal d’épargne', '<section class="stack" id="hybridJournal"></section>');
    const box = $('#hybridJournal');
    const line = (tag, parent, value, cls) => {
      const node = document.createElement(tag);
      if (cls) node.className = cls;
      node.textContent = value;
      parent.append(node);
      return node;
    };
    let state;
    try {
      state = window.ORION_HYBRID_APP.read();
      if (state !== null && (!Array.isArray(state?.entries) || state.entries.some(e =>
        !e || typeof e.id !== 'string' || typeof e.date !== 'string' || typeof e.kind !== 'string' ||
        !Number.isSafeInteger(e.cents)))) throw new Error('Journal invalide');
    } catch {
      line('p', box, 'Lecture impossible. Aucune donnée n’a été modifiée.', 'insight');
      return;
    }
    if(state){
      const action=line('button',box,'Nouveau mouvement','action');
      action.type='button';
      action.setAttribute('data-h2-open-movement','');
    }
    if (!state?.entries.length) {
      line('p', box, 'Aucun mouvement historisé dans ce journal. Les anciens mouvements ne sont pas reconstitués.', 'insight');
      return;
    }
    const label = id => typeof id === 'string' && id ?
      (extra.pockets.find(p => p.id === id)?.name || 'Poche ' + id) : 'Non renseigné';
    const kinds = new Map([['transfer','Transfert'],['withdraw','Retrait'],['deposit','Versement'],['correction','Correction']]);
    line('p', box, 'Ce journal ne reconstitue pas les anciens mouvements.', 'insight');
    const search=line('div',box,'','stack');
    const monthLabel=line('label',search,'Période du journal');
    const period=line('select',monthLabel,'');
    const selected=key();
    const all=line('option',period,'Toutes les périodes');all.value='all';
    const months=[...new Set([selected,...state.entries.map(e=>e.date.slice(0,7))])].sort().reverse();
    for(const k of months){const [y,m]=k.split('-');line('option',period,ML[Number(m)-1]+' '+y).value=k;}
    period.value=months.includes(initialMonth)?initialMonth:'all';
    const pocketLabel=line('label',search,'Poche');
    const pocket=line('select',pocketLabel,'');pocket.setAttribute('aria-label','Poche');
    line('option',pocket,'Toutes les poches').value='all';
    for(const id of Object.keys(state.balances))line('option',pocket,label(id)).value=id;
    pocket.addEventListener('change',render);
    const controls=line('div',search,'','sv-journal-filters');
    const results=line('section',box,'','stack');
    controls.setAttribute('role','group');controls.setAttribute('aria-label','Filtrer les mouvements');
    results.setAttribute('aria-live','polite');results.dataset.svJournalResults='';
    const filters=[['all','Tout'],['deposit','Versés'],['withdraw','Retirés'],['transfer','Transferts'],['correction','Corrections']];
    let kind='all';
    const buttons=filters.map(([k,label])=>{
      const b=line('button',controls,label,'ghost');b.type='button';
      b.addEventListener('click',()=>{kind=k;render();});return b;
    });
    period.addEventListener('change',render);
    function render(){
      buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(filters[i][0]===kind)));
      results.replaceChildren();
      const entries=state.entries.filter(e=>(kind==='all'||e.kind===kind)&&(period.value==='all'||e.date.slice(0,7)===period.value)&&(pocket.value==='all'||e.from===pocket.value||e.to===pocket.value));
      if(!entries.length){line('p',results,'Aucun mouvement dans ce filtre.');return;}
      const recent=entries.slice(-50).reverse();
      if(entries.length>recent.length)line('p',results,'50 dernières écritures pour ce filtre.');
      for (const e of recent) {
        const card = line('article', results, '', 'card');
        const heading = line('div', card, '', 'sec-head');
        line('b', heading, kinds.get(e.kind) || 'Mouvement');
        line('b', heading, eur(e.cents / 100));
        line('p', card, e.date + ' · ' + label(e.from) + ' → ' + label(e.to));
        if(e.reason)line('p',card,e.reason);
        const details = line('details', card, '');
        line('summary', details, 'Références');
        const reference = line('p', details, e.id + (e.corrects ? ' · Corrige : ' + e.corrects : ''));
        reference.style.overflowWrap = 'anywhere';
      }
    }
    render();
  }


  function h4Reserves(){
    const state=Hybrid?.read();
    if(!state)return;
    const rows=state.reservations||[];
    const name=(a)=>a.kind==='goal' ? (goals.find(g=>g.id===a.targetId)?.n||a.targetId) :
      (extra.birthdays.find(b=>b.id===a.targetId)?.name||a.targetId);
    const targets=[
      ...goals.filter(g=>g.id&&g.linkedPocketId&&!g.archived).map(g=>({kind:'goal',targetId:g.id,date:'',label:'Objectif · '+g.n})),
      ...extra.birthdays.map(b=>({kind:'birthday',targetId:b.id,date:window.ORION_H4_RESERVE.next(b,today()),label:'Anniversaire · '+b.name})).filter(t=>t.targetId&&t.date)
    ];
    // Les occurrences passées restent visibles et peuvent être libérées explicitement.
    const options=[...targets];
    for(const a of rows) if(!options.some(t=>t.kind===a.kind&&t.targetId===a.targetId&&t.date===a.date))
      options.push({...a,label:'Affectation existante · '+name(a)});
    openSheet('Affectations de poches',`<section class="stack">
      <section class="card"><h2>Dans chaque poche</h2>${extra.pockets.map(p=>{
        const used=rows.filter(a=>a.pocketId===p.id).reduce((s,a)=>s+a.cents,0);
        return `<div class="row"><b>${esc(p.name)}</b><small>${eur(used/100)} affectés · ${eur((state.balances[p.id]-used)/100)} non affectés</small></div>`;
      }).join('')}</section>
      <section class="card"><h2>Mes affectations</h2>${rows.length?rows.map(a=>`<div class="row"><b>${esc(name(a))}</b><small>${a.date?esc(dateLabelLong(a.date))+' · ':''}${esc(extra.pockets.find(p=>p.id===a.pocketId)?.name)} · ${eur(a.cents/100)}</small></div>`).join(''):'<p>Aucune affectation enregistrée.</p>'}</section>
      <form class="form" id="h4Reserve" data-revision="${state.revision}">
      <label>Pour<select name="target" required><option value="">Choisir</option>${options.map(t=>`<option value="${esc(JSON.stringify([t.kind,t.targetId,t.date]))}">${esc(t.label)}${t.date?' · '+esc(dateLabelLong(t.date)):''}</option>`).join('')}</select></label>
      <label>Poche<select name="pocketId" required><option value="">Choisir</option>${extra.pockets.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label>
      <label>Montant affecté (€)<input type="number" step="0.01" min="0" inputmode="decimal" name="amount" required></label>
      <small>0 € libère une affectation existante. Affecter une somme ne déplace pas d’argent et ne crée ni dépense ni paiement bancaire.</small>
      <button class="action">Confirmer l’affectation</button></form></section>`);
  }

  let h4Plan=null;
  function h4Reconcile(){
    h4Plan=null;
    const d=Hybrid.reconcilePreview();
    const label={new:'Nouvelle',modified:'Modifiée',deleted:'Supprimée',conflict:'Conflit'};
    const row=(x)=>x ? `${x.field==='income'?'Revenu':'Dépense'} · ${esc(x.month)} · ${esc(x.row.name)} · ${eur(x.row.amount)} · ${x.row.paid?'réglée/reçue':'non réglée/reçue'}${x.row.cat?' · '+esc(CATS[x.row.cat]||x.row.cat):''}${x.row.dueDate?' · prévue le '+esc(dateLabelLong(x.row.dueDate)):''}${x.row.paidDate?' · réglée/reçue le '+esc(dateLabelLong(x.row.paidDate)):''}`:'Absente';
    openSheet('Rapprocher R3 et HYBRID',`<section class="stack" id="h4Reconcile">
      <p class="insight">Rien n’est fusionné automatiquement. Les deux historiques et tes décisions seront conservés. Une opération sans identité fiable n’est pas rapprochée.</p>
      ${d.unsupported.length?'<section class="card"><h2>Rapprochement bloqué</h2>'+d.unsupported.map(msg=>'<p>'+esc(msg)+'</p>').join('')+'</section>':''}
      ${d.rows.map((r,i)=>`<section class="card"><h2>${esc(label[r.status]||r.status)}</h2>
       <small><b>Avant la bascule :</b> ${row(r.before)}<br><b>R3 :</b> ${row(r.left)}<br><b>HYBRID :</b> ${row(r.right)}</small>
       ${r.possibleDuplicate?'<p>Doublon possible : R3 n’est pas importable pour cette ligne.</p>':''}
       <label>Décision<select name="decision" data-key="${esc(r.key)}"><option value="">Choisir</option>
       <option value="keep">Garder HYBRID</option>${r.choices.includes('adopt')?'<option value="adopt">Adopter la décision R3</option>':''}</select></label></section>`).join('')}
      ${!d.unsupported.length?`<button class="action" data-h4-preview>Prévisualiser les effets</button>
       <div id="h4Impact" class="stack" aria-live="polite"></div><button class="action" data-h4-confirm hidden>Confirmer le rapprochement</button>`:''}</section>`);
  }
  function h4Choices(){
    return Object.fromEntries([...document.querySelectorAll('#h4Reconcile [name=decision]')].map(e=>[e.dataset.key,e.value]));
  }
  function h4Preview(){
    h4Plan=null;
    const button=$('[data-h4-confirm]');button.hidden=true;
    const out=$('#h4Impact');out.replaceChildren();
    const selected=h4Choices();
    const d=Hybrid.reconcilePreview(selected);
    if(!d.token)throw Error('Rapprochement bloqué. Rouvre les différences.');
    h4Plan={token:d.token,selected:JSON.stringify(selected)};
    const explain=document.createElement('p');
    explain.textContent=d.impacts.length?'Variation des montants par mois, par rapport à HYBRID :':'Aucun changement des montants HYBRID.';
    out.append(explain);
    for(const x of d.impacts){
      const p=document.createElement('p');p.className='card';
      p.textContent=`${x.month} · revenus prévus ${tSign(x.delta.income/100)} · dépenses prévues ${tSign(x.delta.expenses/100)} · dépenses réglées ${tSign(x.delta.paidExpenses/100)} · solde des mouvements réglés ${tSign(x.delta.netPaid/100)}`;
      out.append(p);
    }
    button.hidden=false;
  }
  function h4Archives(){
    const items=Hybrid.archives();
    openSheet('Décisions de rapprochement', `<section class="stack"><p>Les fichiers d’origine sont conservés. Un export d’archive n’est pas une restauration automatique.</p>
      ${items.map(a=>`<section class="card"><b>${esc(dateLabelLong(a.date))}</b> · ${a.count} décision(s)
       <button class="link" data-h4-archive="${esc(a.id)}">Exporter les sources et décisions</button></section>`).join('')}</section>`);
  }
  function h4Download(name,data){
    const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }

  // Panoramas Plus en lecture seule ; les écritures passent par les actions historiques et HYBRID.
  function rmBirthdayDate(b){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(b?.birthDate||''))return null;
    const birth=new Date(b.birthDate+'T00:00:00Z');
    if(!Number.isFinite(+birth)||birth.toISOString().slice(0,10)!==b.birthDate||b.birthDate>today())return null;
    const now=today();let y=+now.slice(0,4), date=birthdayOccurrenceForYear(b,y);
    if(date<now)date=birthdayOccurrenceForYear(b,++y);
    return {date,days:Math.round((Date.parse(date)-Date.parse(now))/86400000),age:y-birth.getUTCFullYear()};
  }
  function rc4Applied(m){
    if(m<actualMonthKey())return []; // aucune réécriture des mois clôturés
    return (releasePlan?.decisions||[]).filter(x=>x.active&&x.start<=m);
  }
  function rmCreditRelease(){
    const entries=(releasePlan?.releases||[]).slice().sort((a,b)=>a.end.localeCompare(b.end));
    // Priorité au retard de preuve, puis à la prochaine baisse, puis à la dernière baisse confirmée.
    return entries.find(x=>x.state==='a-confirmer')||entries.find(x=>x.state==='prevue')||entries.filter(x=>x.state==='confirmee').at(-1)||null;
  }
  function rc4ReleaseLabel(x){
    return x.state==='prevue'?'Baisse prévue en '+rmMonthLabel(x.end):
      x.state==='confirmee'?'Baisse confirmée depuis '+rmMonthLabel(x.end):'Règlement à confirmer avant réaffectation';
  }
  function rc4ShowPlan(parent,inBilan=false){
    const r=rmCreditRelease(), decisions=releasePlan?.decisions||[];
    if(!parent||(!r&&!decisions.length))return;
    const card=document.createElement('details');
    card.className='card';card.dataset.rc4Context=inBilan?'bilan':page;
    const summary=document.createElement('summary');summary.textContent='Mensualités et plan budgétaire';card.append(summary);
    const note=document.createElement('p');
    note.textContent=r?rc4ReleaseLabel(r)+(r.state==='a-confirmer'?'':' · '+eur(r.amount/100)+'/mois')+'. Une baisse de charge n’est pas un nouveau revenu.':'Aucune baisse vérifiable.';
    card.append(note);
    const planned=rc4Applied(actualMonthKey()).filter(x=>x.kind!=='living').reduce((sum,x)=>sum+x.amountCents,0);
    const living=rc4Applied(actualMonthKey()).filter(x=>x.kind==='living').reduce((sum,x)=>sum+x.amountCents,0);
    if(decisions.length){
      const line=document.createElement('p');
      line.textContent=rmMonthLabel(actualMonthKey())+' : '+eur(planned/100)+' à mettre de côté selon le plan · '+eur(living/100)+' laissés au reste pour vivre. Aucun versement réel.';
      card.append(line);
    }
    const link=document.createElement('button');link.type='button';link.className='link';link.dataset.go='installments';link.textContent='Voir les échéanciers et les décisions';card.append(link);
    parent.append(card);
  }
  function rc4ReleaseForm(id){
    const c=releasePlan?.releases.find(x=>x.creditId===id), previous=releasePlan?.decisions.find(x=>x.creditId===id);
    const locked=Hybrid.status?.().diverged;
    const history=(releasePlan?.history||[]).filter(x=>x.creditId===id);
    const options=releasePlan?.options||[];
    const permitted=c?.state==='confirmee'&&!locked;
    const current=previous?'<p>Plan enregistré : '+eur(previous.amountCents/100)+'/mois · '+esc(previous.destination)+(previous.active?'':' · En attente de justificatif ou de destination valide')+'.</p>':'';
    return (c||previous||history.length)?'<details class="card" data-rc4-panel><summary>Planifier la mensualité libérée</summary>'+current+
      (permitted?`<form class="form" id="rc4ReleaseForm" data-credit="${esc(id)}">
        <p>Baisse de charge confirmée : <b>${eur(c.amount/100)}/mois</b>. Vérifie que ton budget peut supporter cet effort. Le réglage modifie le plan à partir du mois en cours, pas le solde bancaire.</p>
        <label>Utiliser la mensualité pour<select name="destination" required><option value="">Choisir</option>${options.map((x,i)=>`<option value="${i}" ${x.kind===previous?.kind&&x.targetId===previous?.targetId?'selected':''}>${esc(x.kind==='saving'?'Épargne · '+x.name:x.kind==='goal'?'Objectif · '+x.name:'Reste pour vivre')}</option>`).join('')}</select></label>
        <label>Montant mensuel prévu (€)<input name="amount" required type="number" inputmode="decimal" step="0.01" min="0.01" max="${c.amount/100}" value="${previous?previous.amountCents/100:''}"></label>
        <label><input name="confirmed" type="checkbox" required> Je confirme ce réglage du plan, sans mouvement d’argent.</label>
        <button class="action">Enregistrer le plan</button></form>`:'<p>Le débit doit être intégralement imputé et la dernière échéance prévue passée avant de définir un plan.</p>')+
      (!locked&&previous?`<button type="button" class="ghost" data-rc4-stop="${esc(id)}">Arrêter ce réglage</button>`:'')+
      (history.length?'<details><summary>Journal des décisions</summary>'+history.slice().reverse().map(x=>{const label=options.find(o=>o.kind===x.kind&&o.targetId===x.targetId)?.name||x.targetId||'Reste pour vivre';return `<p>${esc(x.date)} · ${x.kind==='stop'?'Réglage arrêté':eur(x.amountCents/100)+'/mois · '+esc(label)}</p>`;}).join('')+'</details>':'')+'</details>':'';
  }
  function rmMonthLabel(key){return new Date(key+'-01T12:00:00').toLocaleDateString('fr-FR',{month:'long',year:'numeric'});}
  function rmPlusFilter(){
    const strip=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
    const q=strip($('#rmPlusSearch')?.value||'');let count=0;
    document.querySelectorAll('#view [data-rm-family]').forEach(group=>{
      let any=false;
      group.querySelectorAll('[data-rm-topic]').forEach(tile=>{const show=!q||strip(tile.textContent).includes(q);tile.hidden=!show;if(show){count++;any=true;}});
      group.hidden=!any;
    });
    const empty=$('#rmPlusEmpty');if(empty)empty.hidden=count>0;
  }
  function renderPlus() {
    setTitle('Plus', false);
    const last=backups[0], record=last?new Date(last.ts):null, h3Status=Hybrid?.status?.();
    const birth=extra.birthdays.map(b=>({b,n:rmBirthdayDate(b)})).filter(x=>x.n).sort((a,b)=>a.n.date.localeCompare(b.n.date))[0];
    const release=rmCreditRelease();
    let checked='Aucune sauvegarde historique enregistrée';
    if(record&&Number.isFinite(+record))checked='Sauvegarde historique : '+record.toLocaleDateString('fr-FR');
    if(h3Status?.active)checked='Vérifie ton dernier fichier de sauvegarde';
    const icon=(id,tone)=>`<span class="rm-icon" data-tone="${tone}"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><use href="#rm-${id}"></use></svg></span>`;
    const action=(label,attr)=>`<button type="button" class="rm-sub" ${attr}>${label}</button>`;
    const tile=(id,tone,name,detail,attrs,others='')=>`<article class="rm-topic" data-rm-topic><button type="button" class="rm-link" ${attrs}>${icon(id,tone)}<span><b>${name}</b><small>${detail}</small></span><span class="rm-chevron" aria-hidden="true">›</span></button>${others?`<details class="rm-extras"><summary>Autres actions</summary><div class="rm-subgroup">${others}</div></details>`:''}</article>`;
    const section=(title,items)=>`<section class="card rm-family" data-rm-family><h2>${title}</h2>${items.join('')}</section>`;
    const guide=window.ORION_RC3_RECIPE?'<a class="rm-sub" href="../../start.html">Essayer ORION START sans modifier mon budget</a>':'';
    const condition=h3Status?.diverged?'Une ancienne version a modifié le budget. Les écritures HYBRID sont suspendues : conserve les deux sauvegardes.':h3Status?.blockReason||'';
    $('#view').innerHTML=`<div class="stack rm-plus">
      <svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" aria-hidden="true" style="position:absolute"><defs>
<symbol id="rm-calendar" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2"/></symbol>
<symbol id="rm-repeat" viewBox="0 0 24 24"><path d="m17 2 4 4-4 4m4-4H7a4 4 0 0 0-4 4m4 12-4-4 4-4m-4 4h14a4 4 0 0 0 4-4"/></symbol>
<symbol id="rm-box" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m3 8 9 6 9-6"/></symbol>
<symbol id="rm-bank" viewBox="0 0 24 24"><path d="M3 9 12 4l9 5H3Zm3 3v6m6-6v6m6-6v6M3 21h18"/></symbol>
<symbol id="rm-chart" viewBox="0 0 24 24"><path d="M3 3v18h18M7 17v-4m5 4V9m5 8V6"/></symbol>
<symbol id="rm-shield" viewBox="0 0 24 24"><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/></symbol>
<symbol id="rm-bell" viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/></symbol>
<symbol id="rm-settings" viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-6 0v6"/></symbol>
<symbol id="rm-help" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3v.1"/></symbol>
<symbol id="rm-home" viewBox="0 0 24 24"><path d="m3 11 9-8 9 8v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8Zm6 10v-7h6v7"/></symbol>
<symbol id="rm-target" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></symbol>
<symbol id="rm-more" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></symbol>
<symbol id="rm-download" viewBox="0 0 24 24"><path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/></symbol>
<symbol id="rm-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></symbol>
<symbol id="rm-pig" viewBox="0 0 24 24"><path d="M20 10V6l-4 1a9 9 0 0 0-5-1c-4 0-7 2-7 5l-2 1v3h3l1 4h3l1-2h5l1 2h3l1-3 2-1v-4l-2-1Zm-4 0h.1M9 9h4"/></symbol>
</defs></svg>
      <section class="card rm-hero"><span>Mon organisation au quotidien</span><h1>Mon espace ORION</h1><div class="rm-hero-state"><span>Sauvegardes</span><strong>${esc(checked)}</strong></div></section>
      <div class="rm-pair">
       <button type="button" class="card rm-quick" data-go="birthdays">${icon('calendar','violet')}<small>Prochain anniversaire</small><b>${birth?esc(birth.b.name):'Aucun prévu'}</b>${birth?`<span>${esc(dateLabelLong(birth.n.date))} · ${esc(homeWhenLabel(birth.n.days,true))}</span>`:''}</button>
       <button type="button" class="card rm-quick" data-go="installments">${icon('bank','gold')}<small>Mensualité bientôt libérée</small><b>${release&&release.state!=='a-confirmer'?eur(release.amount/100)+' / mois':'À confirmer'}</b><span>${release?esc(rc4ReleaseLabel(release)):'Aucune baisse vérifiable dans le journal.'}</span></button>
      </div>
      ${condition?`<p class="insight">${esc(condition)}</p>`:''}
      <label class="rm-search"><span>Rechercher dans Plus</span><input id="rmPlusSearch" type="search" placeholder="Anniversaire, sauvegarde…" autocomplete="off"></label>
      <p id="rmPlusEmpty" role="status" hidden>Aucune rubrique ne correspond.</p>
      ${section('Mon organisation',[
        tile('calendar','violet','Anniversaires et événements','Calendrier, budgets et réserves','data-go="birthdays"',action('Ouvrir le calendrier','data-go="planning"')),
        tile('repeat','teal','Récurrences et abonnements','Revenus, charges fixes, suspensions','data-open-recurring'),
        tile('box','blue','Catégories et enveloppes','Limites, dépenses et reconductions','data-envelopes')
      ])}
      ${section('Mes engagements',[
        tile('bank','gold','Crédits et échéanciers','Paiements, remboursements et mensualités','data-go="installments"',action('Échanges / Remboursements','data-go="exchanges"')),
        tile('chart','rose','Dépenses annuelles','Charges récurrentes et estimation annuelle','data-go="annual"',action('Ma stratégie','data-go="strategy"')+action('Objectifs','data-go="goals"')+action('Épargne & poches','data-go="savings"'))
      ])}
      ${section('Mes données',[
        tile('shield','teal','Sauvegardes et restauration','Sauvegardes historiques, secours et rapprochement','data-go="backups"'),
        tile('download','blue','Exports de mes données','Fichiers et sauvegardes','data-rm-export'),
        tile('clock','violet','Historique des actions','Mouvements d’épargne et décisions enregistrées','data-rm-history')
      ])}
      ${section('Mes préférences',[
        tile('bell','gold','Notifications et rappels',notificationSettings().enabled?'Alertes activées':'Réglages des alertes','data-notification-center'),
        tile('settings','rose','Personnalisation et version','RC5 · '+(Hybrid.role==='secours'?'Secours':'Candidat'),'data-info="À propos"'),
        tile('help','teal','Guide et ORION START','Aide permanente et premières étapes','data-info="Aide"',action('Bien démarrer / vérifier mon budget','data-setup')+action('Solde de départ du mois','data-opening-balance')+guide)
      ])}
    </div>`;
    $('#rmPlusSearch').addEventListener('input',rmPlusFilter);
  }

  function renderBackups() {
    setTitle('Sauvegardes', false);
    const status=Hybrid?.status?.();
    const btn=(name,attr)=>`<button type="button" class="ghost" ${attr}>${name}</button>`;
    const hybridTools=window.ORION_HYBRID_APP
      ? (status?.active?btn('Exporter la sauvegarde compatible','data-h2-backup'):btn('Activer Budget Premium','data-h2-activate'))+
        btn('Restaurer une sauvegarde compatible','data-h2-restore') : '';
    const conflictTools=status?.diverged ? btn('Rapprocher les historiques','data-h4-reconcile')+
        btn('Exporter les données R3 divergentes','data-h3-legacy-archive') : '';
    $('#view').innerHTML = `<div class="stack">
      <div class="sec-head"><button class="link" data-go="plus">‹ Retour</button><button class="link" data-make-backup>＋ Sauvegarder maintenant</button></div>
      <div class="insight">Une sauvegarde automatique est créée avant chaque migration de données et avant chaque restauration ou import. Restaurer un point ne supprime rien : ton état actuel est lui aussi sauvegardé avant.</div>
      <section class="card rm-tool-card"><h2>Restaurer mes données</h2>${btn('Importer / restaurer un fichier','data-import')}</section>
      ${hybridTools?`<section class="card rm-tool-card"><h2>Sauvegarde et version de secours</h2>${hybridTools}</section>`:''}
      ${conflictTools?`<section class="card rm-tool-card"><h2>Historiques divergents</h2>${conflictTools}</section>`:''}
      <section class="card list">${backups.length ? backups.map(b => `<div class="row"><div class="row-main"><b>${esc(b.label)}</b><small>${new Date(b.ts).toLocaleString('fr-FR')} ${b.auto ? '· auto' : '· manuelle'}</small></div><button class="mini-action" data-restore-backup="${b.id}">Restaurer</button><button class="mini-action" data-delete-backup="${b.id}" aria-label="Supprimer ce point de sauvegarde">×</button></div>`).join('') : '<div class="empty">Aucune sauvegarde pour le moment.</div>'}</section>
    </div>`;
  }

  function renderBirthdays() {
    setTitle('Anniversaires', false);
    const arr=extra.birthdays.map((b,i)=>({b,i,n:rmBirthdayDate(b)}))
      .sort((a,b)=>(a.n?.days ?? Infinity)-(b.n?.days ?? Infinity));
    const groups = new Map();
    for (const item of arr) {
      const k = item.n?.date.slice(0,7) || '';
      if (!groups.has(k)) groups.set(k,[]);
      groups.get(k).push(item);
    }
    const next = arr.find(x => x.n?.date);
    const row = ({b,i,n}) => {
      const when = n?.days === 0 ? 'Aujourd’hui' : n?.days === 1 ? 'Demain' :
        Number.isFinite(n?.days) ? `Dans ${n.days} jours` : 'Date à confirmer';
      const ref=a33BirthdayReference(i);
      const canRead=ref&&!ref.uncertain&&!ref.paid&&n?.date===ref.date&&hybridProjection;
      const res=canRead?h4AllocatedRows.filter(r=>r.kind==='birthday'&&r.targetId===b.id&&r.date===n.date).reduce((sum,r)=>sum+r.cents,0):null;
      const evidence=Number.isSafeInteger(res)&&res>=0&&res<=ref?.total;
      return `<div class="rm-person"><button class="row ghost a31-birthday-row" data-edit-birthday="${i}"><span class="ico">${esc(b.emoji || '🎂')}</span>
        <span class="row-main"><b>${esc(b.name)}</b><small>${n?.date ? esc(dateLabelLong(n.date))+' · '+n.age+' ans · ' : ''}${when}</small></span></button>
        <div class="rm-birthday-totals"><span><small>Budget</small><b>${num(b.budget)>0?eur(b.budget):'Non renseigné'}</b></span>
        <span><small>Réservé</small><b>${evidence?eur(res/100):'Non vérifié'}</b></span>
        <span><small>À prévoir</small><b>${ref?.paid?'Déjà réglé':evidence?eur((ref.total-res)/100):'À confirmer'}</b></span></div></div>`;
    };
    $('#view').innerHTML = `<div class="stack a31-birthdays">
      <div class="sec-head"><button class="link" data-go="plus">‹ Retour</button><button class="link" data-open-birthday>＋ Ajouter</button></div>
      ${next ? `<section class="card"><h2>Prochain anniversaire</h2>${row(next)}${num(next.b.budget)>0 ? `<button class="link" data-a33-birthday-reserve="${next.i}">Calculer ce qu’il reste à mettre de côté</button>` : ''}</section>` : ''}
      ${arr.length ? [...groups].map(([k,items])=>`<section class="card"><h2>${k ? ML[+k.slice(5)-1]+' '+k.slice(0,4) : 'Date non renseignée'}</h2>${items.map(row).join('')}</section>`).join('') :
        '<section class="card empty">Aucun anniversaire. Appuie sur Ajouter pour commencer.</section>'}
      <section class="card"><h2>Budgets cadeaux prévus</h2><b>${eur(arr.reduce((c,x)=>c+Core.cents(x.b.budget),0)/100)}</b>
        <small> Total brut des budgets renseignés. Seule la somme que tu confirmes comme réservée entre dans la simulation.</small><br><button class="link" data-notification-center>Notifications et rappels ›</button></section>
      </div>`;
  }

  // L’affectation reste hypothétique : A3 ne porte pas de lien poche / occurrence.
  function a33BirthdayReference(index) {
    const b = extra.birthdays[index];
    if (!b?.id || extra.birthdays.filter(x => x.id === b.id).length !== 1 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(b.birthDate || '') ||
        !Number.isFinite(Date.parse(b.birthDate)) || new Date(b.birthDate).toISOString().slice(0,10)!==b.birthDate) return null;
    const year = +today().slice(0,4);
    let date = birthdayOccurrenceForYear(b,year);
    if(date < today()) date=birthdayOccurrenceForYear(b,year+1);
    const total=Core.cents(b.budget);
    if(!Number.isSafeInteger(total) || total<=0) return null;
    const rows=Object.values(budget.monthlyData).flatMap(m => m.expenses || [])
      .filter(x => x.sourceType==='birthday' &&
        x.sourceEventId===b.id && x.sourceOccurrenceDate===date);
    if(rows.length > 1 || rows.some(x => !x.autoEventExpense || Core.cents(x.amount)!==total || x.dueDate!==date))
      return {b,date,total,uncertain:true};
    return {b,date,total,paid:rows[0]?.paid===true};
  }

  function a33BirthdayReserve(index) {
    const x = a33BirthdayReference(index);
    if(!x || x.uncertain) return openSheet('Réserve d’anniversaire','<p>Budget ou paiement à confirmer. Impossible d’estimer le reste sans une occurrence fiable.</p>');
    if(x.paid) return openSheet('Réserve d’anniversaire','<p>La dépense liée à cette date est déjà marquée payée. Aucune réserve supplémentaire calculée.</p>');
    const pockets=extra.pockets.map((p,i)=>({p,i})).filter(({p})=>p.id &&
      extra.pockets.filter(q=>q.id===p.id).length===1 && Number.isSafeInteger(Core.cents(p.balance)) && Core.cents(p.balance)>0);
    openSheet('Réserve d’anniversaire',`<form class="form" id="a33BirthdayReserve">
      <input type="hidden" name="birthdayIndex" value="${index}">
      <p><b>${esc(x.b.name)}</b> · ${dateLabelLong(x.date)} · Budget prévu : <b>${eur(x.total/100)}</b></p>
      <label>Poche<select name="pocketChoice" required><option value="">Choisir une poche</option>
      ${pockets.map(({p,i})=>`<option value="${i}">${esc(p.name)} (${eur(p.balance)})</option>`).join('')}</select></label>
      <label>Montant réellement réservé pour cet anniversaire (€)<input type="number" step="0.01" min="0" inputmode="decimal" name="reserveAmount" required></label>
      <small>N’inclus pas l’argent déjà réservé à un autre projet. Rien ne sera déplacé ni mémorisé.</small>
      <button class="action">Calculer</button><output id="a33BirthdayResult" aria-live="polite"></output></form>`);
  }

  function a33BirthdayPreview(fd) {
    const result=$('#a33BirthdayResult');
    if(!result) return;
    result.textContent='';
    const id=fd.get('birthdayIndex'), selected=fd.get('pocketChoice'), raw=fd.get('reserveAmount');
    const x=/^\d+$/.test(id || '') ? a33BirthdayReference(+id) : null;
    const p=/^\d+$/.test(selected || '') ? extra.pockets[+selected] : null;
    const reserve=Core.cents(raw);
    if(!x || x.uncertain || x.paid || !p?.id || extra.pockets.filter(q=>q.id===p.id).length!==1 ||
      !/^\d+(?:\.\d{1,2})?$/.test(raw || '') || !Number.isSafeInteger(reserve) || !Number.isSafeInteger(Core.cents(p.balance)) ||
      reserve<0 || reserve>x.total || reserve>Core.cents(p.balance)) {
      result.textContent='Calcul impossible. Vérifie le budget, le montant réservé et le solde de la poche.';
      return;
    }
    result.textContent=`Reste à mettre de côté pour le ${dateLabelLong(x.date)} : ${eur((x.total-reserve)/100)}. Simulation uniquement.`;
  }

  // Détail en lecture seule. La date d’une échéance ne constitue jamais une preuve de paiement.
  function a31InstallmentDetail(t) {
    const v=creditMap.get(t.id);
    if(v){
      const next=v.commitments.find(x=>x.remainingCents>0);
      return {t,paid:v.netMovementCents,remaining:v.totalCents,paidCount:v.commitments.filter(x=>x.remainingCents===0).length,
        total:v.scheduled.length,next:next?.date||'',last:v.scheduled.at(-1).date,uncertain:false,done:v.totalCents===0,
        items:v.commitments.map(x=>({date:x.date,amount:x.remainingCents,confirmed:true,paid:x.remainingCents===0})),credit:v};
    }
    const start=String(t.startDate||'').slice(0,7), count=num(t.installments);
    const step=t.freq==='everyN'?Math.max(1,num(t.interval)||1):1;
    const valid=/^\d{4}-(0[1-9]|1[0-2])$/.test(start)&&Number.isInteger(count)&&count>0&&count<=1200&&Number.isInteger(step)&&step<=1200&&step*count<=12000;
    let paid=0, remaining=0, paidCount=0, total=0, next='', last='', uncertain=!valid;
    const items=[], covered=new Set();
    if (valid) for(let i=0;i<count;i++) {
      const k=monthKeyAdd(start,step*i);
      covered.add(k);
      const rows=(budget.monthlyData[k]?.expenses||[]).filter(r=>r.templateId===t.id);
      if (rows.length>1) {uncertain=true;continue;}
      const due=occurrenceIndex(t,k)!=null;
      if(!due) { if(rows.length) uncertain=true; else continue; }
      const r=rows[0], ov=t.overrides?.[k];
      const day=Math.max(1,Math.min(num(ov?.dueDay??t.dueDay)||1,lastDayOfMonth(+k.slice(0,4),+k.slice(5,7)-1)));
      const fallback=k+'-'+p2(day);
      const date=typeof r?.dueDate==='string' && /^\d{4}-\d{2}-\d{2}$/.test(r.dueDate)?r.dueDate:fallback;
      const scheduledRaw=ov?.amount??t.amount, amountRaw=r ? r.amount : scheduledRaw;
      const money=value=>/^[0-9]+(?:\.[0-9]{1,2})?$/.test(String(value??''));
      if(!money(scheduledRaw)||!money(amountRaw)) {uncertain=true;continue;}
      const scheduled=Core.cents(scheduledRaw), amount=Core.cents(amountRaw);
      if(!Number.isSafeInteger(amount)||!Number.isSafeInteger(scheduled)||amount<0||scheduled<0) {uncertain=true;continue;}
      if(date.slice(0,7)!==k || !Number.isFinite(Date.parse(date)) ||
          new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date || amount!==scheduled) uncertain=true;
      total++;
      if(!last||date>last)last=date;
      if(r?.paid===true) {
        paid+=amount; paidCount++;
        // Pas de représentation historique fiable du solde d’un règlement partiel en dehors d’une opération distincte.

      } else {
        remaining+=amount;
        if(!next||date<next)next=date;
      }
      items.push({date,amount,paid:r?.paid===true,confirmed:!!r});
    }
    if (Object.entries(budget.monthlyData).some(([k,m])=>!covered.has(k)&&(m?.expenses||[]).some(r=>r.templateId===t.id))) uncertain=true;
    if ((budget.recurringTemplates||[]).filter(r=>r.id===t.id).length!==1 ||
        !Number.isSafeInteger(paid)||!Number.isSafeInteger(remaining)) uncertain=true;
    const done=!uncertain&&total>0&&paidCount===total;
    return {t,paid,remaining,paidCount,total,next,last,uncertain,done,items};
  }

  // Effet de la fin de CET échéancier, pas une mesure de la trésorerie disponible.
  function a31InstallmentRelease(x) {
    if(x.credit){
      const r=releasePlan?.releases.find(y=>y.creditId===x.t.id);
      if(!r)return '<p>Aucun montant mensuel régulier vérifiable pour ce crédit.</p>';
      return `<p data-rc4-release-state="${r.state}">${esc(rc4ReleaseLabel(r))}${r.state==='a-confirmer'?'':' : '+eur(r.amount/100)+'/mois'}. Aucun revenu ni versement créé.</p>`;
    }
    if(x.uncertain || !(x.t.freq==='monthly' || (x.t.freq==='everyN' && num(x.t.interval)===1)) || x.total!==num(x.t.installments) ||
       !x.last || x.items.at(-1)?.date!==x.last || !(x.items.at(-1).amount>0)) return '';
    const month=monthKeyAdd(x.last.slice(0,7),1);
    const label=new Date(month+'-01T12:00:00').toLocaleDateString('fr-FR',{month:'long',year:'numeric'});
    const amount=eur(x.items.at(-1).amount/100);
    const reached=today().slice(0,7)>=month;
    if(reached && !x.done) return '<p>La baisse attendue reste à vérifier : des échéances ne sont pas confirmées comme réglées.</p>';
    if(reached && x.done) return `<details><summary>${amount} de charge en moins à partir de ${esc(label)}</summary><p>Toutes les échéances de ce dossier sont marquées réglées. Vérifie ton solde et tes autres obligations avant de choisir de renforcer une réserve ou un objectif. Aucun versement n’est effectué.</p></details>`;
    return `<details><summary>Baisse prévue : ${amount} en ${esc(label)}</summary><p>Par rapport au dernier mois de cet échéancier. Cette baisse suppose que les échéances sont réglées selon le plan, et ne constitue pas de l’argent disponible aujourd’hui.</p></details>`;
  }

  function rcCreditSheet(t){
    const c=creditMap.get(t.id);
    if(!hybridProjection)return;
    const ledger=c?.journal||[];
    const lines=ledger.map(e=>`<li>${esc(e.date)} · ${e.kind==='payment'?'Paiement '+eur(e.cashCents/100):'Contrepassation'} · ${esc(e.bankRef)}</li>`).join('');
    const control=c?`<p>Réglé net : <b>${eur(c.netMovementCents/100)}</b> · Reste : <b>${eur(c.totalCents/100)}</b></p>
      <p>Intérêts inclus dans les échéances réglées : ${eur(c.interestCents/100)}. Frais débités en plus : ${eur(c.feeCents/100)}.</p>
      <details class="card"><summary>Mouvements et références</summary><ul>${lines||'<li>Aucun mouvement.</li>'}</ul></details>
      ${c.totalCents>0?`<form class="form" id="rc2CreditPay" data-credit="${esc(t.id)}">
        <label>Nature<select name="mode"><option value="ordinary">Paiement ou acompte</option><option value="early">Remboursement anticipé intégral</option></select></label>
        <label>Date du débit<input name="date" type="date" max="${today()}" value="${today()}" required></label>
        <label>Total effectivement débité (€)<input name="cash" type="number" step="0.01" min="0.01" required></label>
        <label>Frais débités en plus (€)<input name="fees" type="number" step="0.01" min="0" required placeholder="0 seulement si confirmé"></label>
        <label>Intérêts inclus dans l’imputation (€)<input name="interest" type="number" step="0.01" min="0" required placeholder="0 seulement si confirmé"></label>
        ${c.commitments.filter(d=>d.remainingCents>0).map(d=>`<label>${esc(d.date)} · reste ${eur(d.remainingCents/100)}<input name="alloc:${esc(d.dueId)}" type="number" min="0" max="${d.remainingCents/100}" step="0.01" placeholder="Non imputé"></label>`).join('')}
        <label>Référence du débit<input name="bank" required maxlength="80"></label><label>Justificatif du prêteur<input name="lender" required maxlength="80"></label>
        <label><input name="confirmed" type="checkbox" required> Débit rapproché, non déjà saisi, imputation confirmée.</label>
        <button class="action">Confirmer le mouvement</button></form>`:''}
      ${ledger.some(x=>x.kind==='payment'&&!ledger.some(y=>y.kind==='reversal'&&y.of===x.id))?`<details class="card"><summary>Contrepasser un débit annulé</summary>
       <form class="form" id="rc2CreditReverse" data-credit="${esc(t.id)}"><label>Paiement d’origine<select name="of">${ledger.filter(x=>x.kind==='payment'&&!ledger.some(y=>y.kind==='reversal'&&y.of===x.id)).map(x=>`<option value="${esc(x.id)}">${esc(x.bankRef)} · ${eur(x.cashCents/100)}</option>`).join('')}</select></label>
       <label>Date du retour des fonds<input name="date" type="date" max="${today()}" value="${today()}" required></label>
       <label>Référence du crédit bancaire<input name="bank" required maxlength="80"></label><label>Justificatif du prêteur<input name="lender" required maxlength="80"></label><button class="action">Confirmer la contrepassation</button></form></details>`:''}`
      :'<p>Raccordement réservé aux échéanciers réguliers dont aucune échéance n’est passée ni réglée. Un historique ambigu reste intact.</p><button class="action" data-rc2-register>Confirmer le raccordement</button>';
    openSheet('Échéancier · '+t.name,`<section class="stack" id="rc2Credit" data-credit="${esc(t.id)}">${control}${rc4ReleaseForm(t.id)}</section>`);
  }

  function a31RepaymentSheet(t) {
    const view=a31InstallmentDetail(t);
    if(view.uncertain || view.remaining<=0) {
      openSheet('Remboursement anticipé', '<p>Simulation indisponible : le reste à payer n’est pas confirmé par les échéances. Vérifie le contrat et les opérations.</p>');
      return;
    }
    openSheet('Simuler un remboursement anticipé', `<form class="form" id="a31RepaymentForm" data-template="${esc(t.id)}">
      <p>Reste prévu dans ORION : <b>${eur(view.remaining/100)}</b>. Ce total n’est pas un décompte du prêteur.</p>
      <label>Montant imputé au reste (€)<input type="number" name="amount" inputmode="decimal" min="0.01" step="0.01" max="${view.remaining/100}" required></label>
      <label>Frais confirmés (€)<input type="number" name="fees" inputmode="decimal" min="0" step="0.01" placeholder="Laisser vide si inconnus"></label>
      <button class="action">Calculer la simulation</button>
      <div id="a31RepaymentResult" aria-live="polite"></div>
      <small>Comparaison indicative si le prêteur impute le montant intégralement sur le reste. Aucun recalcul de taux, de mensualités ou de date de fin. Aucune opération enregistrée.</small>
    </form>`);
  }

  function a31RepaymentPreview(form, fd) {
    const out=$('#a31RepaymentResult');
    const matches=(budget.recurringTemplates||[]).filter(t=>t.id===form.dataset.template && t.kind==='expense' && num(t.installments)>0);
    const current=matches.length===1 ? a31InstallmentDetail(matches[0]) : null;
    const known=key=>{ const raw=String(fd.get(key)??''); return /^\d+(?:\.\d{1,2})?$/.test(raw) && Number.isSafeInteger(Core.cents(raw)) ? Core.cents(raw) : null; };
    const amount=known('amount'), fees=known('fees');
    if(!current || current.uncertain || amount==null || amount<=0 || amount>current.remaining || (fd.get('fees')!=='' && (fees==null || fees<0)) || (fees!=null && !Number.isSafeInteger(amount+fees))) {
      out.textContent='Simulation indisponible : vérifie les montants et le reste à payer.';
      return;
    }
    out.innerHTML=`<dl><dt>Reste après imputation, à titre indicatif</dt><dd>${eur((current.remaining-amount)/100)}</dd>
      <dt>Sortie immédiate estimée</dt><dd>${fees==null?'À confirmer : frais inconnus':eur((amount+fees)/100)}</dd></dl>`;
  }

  let rmCreditView='ongoing';
  function rmCreditProjection(arr){
    if(!arr.length)return '<section class="card empty">Aucun échéancier à projeter.</section>';
    if(arr.some(x=>x.uncertain))return '<section class="card"><h2>Projection des mensualités</h2><p>Projection complète indisponible : au moins un échéancier est à confirmer.</p></section>';
    const now=actualMonthKey(), months=Array.from({length:12},(_,i)=>monthKeyAdd(now,i));
    const plot=months.map(k=>arr.reduce((sum,x)=>sum+x.items.filter(d=>!d.paid&&d.date.slice(0,7)===k).reduce((a,d)=>a+d.amount,0),0));
    if(plot.some(n=>!Number.isSafeInteger(n)||n<0))return '<section class="card"><h2>Projection des mensualités</h2><p>Calcul indisponible.</p></section>';
    const max=Math.max(...plot,1), pts=plot.map((v,i)=>[25+i*24,108-v/max*87]);
    const status=arr.some(x=>x.items.some(d=>!d.paid&&d.date.slice(0,7)<now));
    return `<section class="card"><h2>Projection des mensualités</h2>
      <p>Échéances non réglées par mois sur les 12 prochains mois. Ce graphique n’est pas une mesure de l’argent disponible.</p>
      ${status?'<p>Des échéances antérieures restent impayées. Elles ne sont pas déplacées artificiellement dans le graphique.</p>':''}
      <svg class="rm-credit-plot" role="img" aria-label="Échéances restantes sur 12 mois, détail ci-dessous" viewBox="0 0 312 132">
       <path d="M20 23H294M20 66H294M20 108H294" fill="none" stroke="#cbdcd1"/>
       <polyline points="${pts.map(p=>p.join(',')).join(' ')}" fill="none" stroke="#096348" stroke-width="2.5"/>
       ${pts.map(([x,y])=>`<circle cx="${x}" cy="${y}" r="2.6" fill="#096348"/>`).join('')}
       ${[0,3,6,9,11].map(i=>`<text x="${pts[i][0]}" y="123" text-anchor="middle" font-size="8" fill="#52675d">${esc(ML[+months[i].slice(5)-1].slice(0,3))}</text>`).join('')}
      </svg><details><summary>Montants par mois</summary>${months.map((k,i)=>`<div class="row"><span>${esc(rmMonthLabel(k))}</span><b>${eur(plot[i]/100)}</b></div>`).join('')}</details></section>`;
  }

  function renderInstallments() {
    setTitle('Paiements en plusieurs fois', false);
    const arr=(budget.recurringTemplates||[]).filter(t=>t.kind==='expense'&&num(t.installments)>0).map(a31InstallmentDetail);
    const sum=arr.reduce((s,x)=>s+x.remaining,0), certain=arr.every(x=>!x.uncertain);
    const cards=items=>items.map(x=>`<section class="card a31-installment">
      <h2>${esc(x.t.name)}</h2>
      <div class="row"><span>Payé confirmé <b>${eur(x.paid/100)}</b></span><span>${x.uncertain?'Reste à confirmer':'Reste prévu : '+eur(x.remaining/100)}</span></div>
      ${x.total&&!x.uncertain?`<progress max="${x.total}" value="${x.paidCount}" aria-label="Échéances réglées pour ${esc(x.t.name)}"></progress><small>${x.paidCount} / ${x.total} réglées</small>`:''}
      ${x.next?`<p>Première échéance non réglée : ${esc(dateLabelLong(x.next))}</p>`:''}
      ${x.last && !x.uncertain?`<small>Fin prévue : ${esc(dateLabelLong(x.last))}</small>`:''}
      ${x.uncertain?'<p>Montants ou lignes non concordants. Vérifie le contrat et les opérations avant de conclure.</p>':''}
      ${!x.done ? `<button type="button" class="link" data-a31-repayment="${esc(x.t.id)}">${x.uncertain?'Conditions de simulation':'Simuler un remboursement'}</button>` : ''}
      ${hybridProjection?`<button class="ghost" data-rc2-credit="${esc(x.t.id)}">${x.credit?'Journal des paiements':'Vérifier et raccorder cet échéancier'}</button>`:''}
      ${a31InstallmentRelease(x)}
      <details><summary>Détail des échéances</summary>${x.items.map(i=>`<div class="row"><span>${esc(dateLabelLong(i.date))}</span><b>${eur(i.amount/100)}</b><span>${i.paid?'Payée':i.confirmed?'Non réglée':'Prévue'}</span></div>`).join('') || '<p>Aucune échéance vérifiable.</p>'}</details>
    </section>`).join('');
    const ongoing=arr.filter(x=>!x.done), done=arr.filter(x=>x.done);
    $('#view').innerHTML = `<div class="stack a31-installments"><div class="sec-head"><button class="link" data-go="plus">‹ Retour</button><button class="link" data-add-tx-install>＋ Ajouter</button></div>
      <section class="detail-total a31-installment-hero"><small>Reste à payer</small><h2>${certain?eur(sum/100):'À confirmer'}</h2><small>${ongoing.length} en cours ou à vérifier</small></section>
      <nav class="rm-credit-tabs" aria-label="Vues des échéanciers">${[['ongoing','En cours'],['done','Terminés'],['projection','Projection']].map(([id,title])=>`<button type="button" data-rm-credit-view="${id}" aria-pressed="${id===rmCreditView}">${title}</button>`).join('')}</nav>
      ${rmCreditView==='projection'?rmCreditProjection(arr):rmCreditView==='done'?(cards(done)||'<section class="card empty">Aucun échéancier terminé vérifié.</section>'):(cards(ongoing)||'<section class="card empty">Aucun échéancier en cours.</section>')}</div>`;
  }

  let rmAnnualYear=null;
  function rmAnnualCompared(){
    const [nowY,nowM]=actualMonthKey().split('-').map(Number), y=rmAnnualYear ?? nowY;
    const known=Object.keys(budget.monthlyData||{}).filter(k=>/^\d{4}-(0[1-9]|1[0-2])$/.test(k)&&k<actualMonthKey()).map(k=>+k.slice(0,4));
    const years=[...new Set([nowY,...known])].filter(n=>n<=nowY).sort((a,b)=>b-a);
    const pairs=Array.from({length:y===nowY?nowM-1:12},(_,i)=>i+1).map(m=>{
      const current=y+'-'+p2(m),prev=(y-1)+'-'+p2(m);
      // Une pièce de preuve de paiement du mois est nécessaire des deux côtés. Un mois vide n'est pas zéro.
      const documented=k=>budget.monthlyData[k]?.expenses?.some(r=>r?.paid===true);
      if(!documented(current)||!documented(prev))return null;
      return {m,cur:Core.cents(anMonthAgg(current).expense),prev:Core.cents(anMonthAgg(prev).expense)};
    }).filter(Boolean);
    const controls=`<label>Année de référence <select data-rm-annual-year>${years.map(n=>`<option ${n===y?'selected':''}>${n}</option>`).join('')}</select></label>`;
    if(!pairs.length)return `<section class="card"><h2>Dépenses réglées · comparaison</h2>${controls}<p>Aucun mois clôturé avec des paiements renseignés des deux côtés. Les mois absents ne sont pas comptés à zéro.</p></section>`;
    const top=Math.max(1,...pairs.flatMap(x=>[Math.abs(x.cur),Math.abs(x.prev)])), step=280/pairs.length;
    const sum=key=>pairs.reduce((z,m)=>z+m[key],0);
    if(![sum('cur'),sum('prev'),...pairs.flatMap(x=>[x.cur,x.prev])].every(Number.isSafeInteger))
      return `<section class="card"><h2>Dépenses réglées · comparaison</h2>${controls}<p>Calcul impossible : montants hors limites.</p></section>`;
    return `<section class="card"><h2>Dépenses réglées · comparaison</h2>${controls}
      <p>${pairs.length} mois présents sur les deux périodes. Sommes des paiements renseignés, pas des années complètes.</p>
      <div class="rm-pair"><span><b>${eur(sum('cur')/100)}</b> · ${y}</span><span><b>${eur(sum('prev')/100)}</b> · ${y-1}</span></div>
      <svg class="rm-credit-plot" role="img" aria-label="Comparaison des paiements renseignés par mois, détail ci-dessous" viewBox="0 0 306 134"><path d="M12 66H294" stroke="#d4e3d8"/>
      ${pairs.map((x,i)=>`<text x="${18+i*step+step*.31}" y="128" text-anchor="middle" font-size="8" fill="#52675d">${esc(ML[x.m-1].slice(0,3))}</text>`+[x.prev,x.cur].map((n,j)=>{
        const height=Math.abs(n)*48/top;return `<rect x="${18+i*step+j*step*.28}" y="${n>=0?66-height:66}" width="${step*.22}" height="${height}" rx="2" fill="${j?'#096348':'#81af9c'}"/>`;
      }).join('')).join('')}</svg>
      <details><summary>Montants par mois</summary>${pairs.map(p=>`<div class="row"><span>${esc(ML[p.m-1])}</span><b>${y}: ${eur(p.cur/100)} · ${y-1}: ${eur(p.prev/100)}</b></div>`).join('')}</details></section>`;
  }
  function renderAnnual() {
    setTitle('Dépenses annuelles', false);
    const arr = annualItems(); const sum = arr.reduce((s, x) => s + x.annual, 0);
    $('#view').innerHTML = `<div class="stack"><div class="sec-head"><button class="link" data-go="analysis">‹ Analyse</button></div>
      <section class="card"><div class="insight">Ces montants sont calculés automatiquement depuis tes dépenses récurrentes. Rien à saisir deux fois.</div></section>
      <section class="card list">${arr.length ? arr.map(x => `<div class="row"><div class="ico">🗓️</div><div class="row-main"><b>${esc(x.name)}</b><small>${eur(x.monthly)} / mois</small></div><b style="color:var(--blue)">${eur(x.annual)} / an</b></div>`).join('') : '<div class="empty">Aucune dépense récurrente détectée.</div>'}</section>
      <section class="detail-total blue"><small>Total annuel récurrent</small><h2 style="margin:4px 0">${eur(sum)}</h2><small>soit ${eur(sum / 12)} / mois en moyenne</small></section>${rmAnnualCompared()}</div>`;
  }

  function renderExchanges() {
    setTitle('Échanges / Remboursements', false);
    const arr = extra.exchanges; const sum = arr.filter(x => !x.done).reduce((s, x) => s + num(x.amount), 0);
    $('#view').innerHTML = `<div class="stack"><div class="sec-head"><button class="link" data-go="plus">‹ Retour</button><button class="link" data-open-exchange>＋</button></div>
      <section class="card list">${arr.length ? arr.map((x, i) => `<div class="row clickable" data-edit-exchange="${i}"><div class="ico">🤝</div><div class="row-main"><b>${esc(x.name)}</b><small>${esc(x.note || '')} ${x.done ? '· Remboursé' : ''}</small></div><b class="${num(x.amount) >= 0 ? 'pos' : 'neg'}">${eur(x.amount)}</b></div>`).join('') : '<div class="empty">Aucun échange enregistré.</div>'}</section>
      <section class="detail-total mint"><small>Total en attente</small><h2 style="margin:4px 0">${eur(sum)}</h2></section></div>`;
  }

  /* ---------------------------------------------------------------------
     11. SHEETS (panneaux d'action)
     ------------------------------------------------------------------- */
  let sheetReturnFocus = null, sheetFocusFrame = 0;
  const sheetControlSelector = 'button,input:not([type=hidden]),select,textarea,a[href],[tabindex],[contenteditable=true]';
  function isSheetFocusable(el) {
    return el instanceof HTMLElement && el.isConnected && el.tabIndex >= 0 &&
      !el.matches(':disabled') && !el.closest('[inert]') &&
      el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible';
  }
  function openSheet(title, html) {
    const sheet = $('#sheet'), body = $('#sheetBody');
    if (!sheet.classList.contains('open')) {
      const active = document.activeElement;
      sheetReturnFocus = active !== document.body && !sheet.contains(active) && isSheetFocusable(active) ? active : null;
    }
    sheet.inert = false;
    sheet.setAttribute('aria-hidden', 'false');
    $('#sheetTitle').textContent = title;
    body.innerHTML = html;
    $('#overlay').classList.add('open');
    sheet.classList.add('open');
    cancelAnimationFrame(sheetFocusFrame);
    // Keep the existing initial input focus for forms; only use Close when there is no usable control.
    sheetFocusFrame = requestAnimationFrame(() => {
      if (!sheet.classList.contains('open')) return;
      const first = [...body.querySelectorAll('input:not([type=hidden]),select,textarea,button,a')].find(isSheetFocusable);
      (first || $('#sheetClose')).focus({preventScroll:true});
      if (!sheet.contains(document.activeElement)) $('#sheetClose').focus({preventScroll:true});
    });
  }
  function closeSheet() {
    const sheet = $('#sheet'), opener = sheetReturnFocus;
    sheetReturnFocus = null;
    cancelAnimationFrame(sheetFocusFrame);
    $('#overlay').classList.remove('open');
    sheet.classList.remove('open');
    sheet.setAttribute('aria-hidden', 'true');
    sheet.inert = true;
    if (isSheetFocusable(opener)) opener.focus({preventScroll:true});
  }

  function txForm(type = 'expense', idx = '', install = false) {
    const r = idx === '' ? {} : monthObj()[type === 'income' ? 'income' : 'expenses'][+idx] || {};
    const tpl = r.templateId ? (budget.recurringTemplates || []).find(t => t.id === r.templateId) : null;
    if(r.creditProjection&&tpl)return rcCreditSheet(tpl);
    const recur = install ? 'installments' : tpl?.installments ? 'installments' : tpl ? (num(tpl.interval) === 1 ? 'monthly' : num(tpl.interval) === 3 ? 'quarterly' : num(tpl.interval) === 6 ? 'semiannual' : num(tpl.interval) === 12 ? 'annual' : 'custom') : 'once';
    const draftIcons = [['🛒','Courses'],['🏠','Maison'],['🚗','Transport'],['🍽️','Repas'],['💚','Mon repère'],['✨','Étoile']];
    const currentManual = r.customEmoji || tpl?.customEmoji || '';
    openSheet(idx === '' ? 'Ajouter une transaction' : 'Modifier la transaction', `<form class="form" id="txForm">
      <input type="hidden" name="type" value="${type}"><input type="hidden" name="idx" value="${idx}">
      <label>Type<select name="kind"><option value="expense" ${type === 'expense' ? 'selected' : idx!==''?'disabled':''}>Dépense</option><option value="income" ${type === 'income' ? 'selected' : idx!==''?'disabled':''}>Revenu</option></select></label>
      <label>Libellé<input name="name" id="txName" required value="${esc(r.name || '')}" autocomplete="off"></label>
      <div class="brand-hint orion-master-brand-hint" data-master-icon-hint role="status" hidden><span data-master-icon-preview aria-hidden="true"></span><span data-master-icon-note></span></div>
      <div class="two"><label>Montant (€)<input type="number" min="0" step="0.01" name="amount" required value="${num(r.amount) || ''}"></label><label>Date prévue<input type="date" name="date" value="${r.dueDate || iso(year,month,Math.min(new Date().getDate(),lastDayOfMonth(year,month)))}"></label></div>
      <label>Catégorie<select name="cat">${(typeof r.cat === 'string' && r.cat && !Object.hasOwn(CATS,r.cat) ? [r.cat,...Object.keys(CATS)] : Object.keys(CATS)).filter(k=>!hybridProjection||k===r.cat||RcRules.selectable(k,extra)).map(k => `<option value="${esc(k)}" ${(r.cat || 'autres') === k ? 'selected' : ''}>${esc(Object.hasOwn(CATS,k)?CATS[k]:k)}</option>`).join('')}</select></label>
      <button class="ghost orion-master-apply-category" type="button" data-master-category-suggest hidden></button>
      <label data-master-manual-field>Icône de cette opération<select name="masterManualIcon" data-master-manual-icon><option value="">${currentManual?'Conserver mon icône':'Icône automatique'}</option>${draftIcons.map(([icon,label])=>`<option value="${esc(icon)}">${esc(icon)} · ${esc(label)}</option>`).join('')}</select></label>
      <label>Récurrence<select name="recur">
        <option value="once" ${recur === 'once' ? 'selected' : ''}>Ponctuelle</option>
        <option value="monthly" ${recur === 'monthly' ? 'selected' : ''}>Mensuelle</option>
        <option value="quarterly" ${recur === 'quarterly' ? 'selected' : ''}>Trimestrielle</option>
        <option value="semiannual" ${recur === 'semiannual' ? 'selected' : ''}>Semestrielle</option>
        <option value="annual" ${recur === 'annual' ? 'selected' : ''}>Annuelle</option>
        <option value="custom" ${recur === 'custom' ? 'selected' : ''}>Personnalisée (tous les X mois)</option>
        <option value="installments" ${recur === 'installments' ? 'selected' : ''}>Échéancier (paiement en plusieurs fois)</option>
      </select></label>
      <div class="two"><label>Intervalle personnalisé (mois)<input type="number" min="1" name="interval" value="${tpl?.interval || 2}" placeholder="Ex : 2"></label><label>Nombre de paiements<input type="number" min="2" name="count" value="${tpl?.installments || ''}" placeholder="Ex : 4"></label></div>
      <label><input type="checkbox" name="paid" ${r.paid ? 'checked' : ''}> Déjà payé / reçu</label>
      ${tpl ? `<label>Cette modification s’applique à<select name="scope"><option value="all">Toute la série</option><option value="only">Seulement cette occurrence</option><option value="following">Cette occurrence et les suivantes</option></select></label>` : ''}
      <button class="action">Enregistrer</button>
      ${idx !== '' && type === 'expense' ? `<div class="v23-actions" style="margin-top:4px"><button type="button" data-edit-emoji="expense" data-index="${idx}">🎨 Icône</button><button type="button" data-report-tx="${idx}">↦ Reporter</button><button type="button" data-dup-tx="${idx}">⧉ Dupliquer</button></div>` : ''}
      ${idx !== '' && type === 'expense' ? `<button type="button" class="ghost" data-whatif-remove="${idx}">Et si je supprimais cette dépense ?</button>` : ''}
      ${idx !== '' ? '<button type="button" class="ghost danger" data-delete-tx>Supprimer</button>' : ''}
    </form>`);
    const form = $('#txForm');
    if (!form) return;
    const libelle=form.elements.namedItem('name'), kind=form.elements.namedItem('kind'), cat=form.elements.namedItem('cat');
    const manual=form.elements.namedItem('masterManualIcon'), field=form.querySelector('[data-master-manual-field]');
    const hint=form.querySelector('[data-master-icon-hint]'), badge=form.querySelector('[data-master-icon-preview]');
    const note=form.querySelector('[data-master-icon-note]'), propose=form.querySelector('[data-master-category-suggest]');
    function refreshIdentity(){
      const isExpense=kind.value==='expense';
      const br=isExpense?expenseBrandOf(libelle.value,cat.value):null;
      const saved=manual.value||currentManual;
      field.hidden=!isExpense;manual.disabled=!isExpense;
      hint.hidden=!isExpense||(!saved&&!libelle.value.trim());
      if (!hint.hidden) {
        badge.className='brandmark '+(saved?'brand-generic':br.cls);
        badge.textContent=saved||br.mark;
        note.textContent=saved?'Icône choisie manuellement'+(br?.matched?' · repère reconnu : '+br.label:''):br.matched?'Repère reconnu : '+br.label:'Icône de la catégorie : '+(Object.hasOwn(CATS,cat.value)?CATS[cat.value]:'Autres');
      }
      propose.hidden=!isExpense||!br?.matched||!Object.hasOwn(CATS,br.suggestedCat)||cat.value===br.suggestedCat;
      propose.textContent=propose.hidden?'':'Appliquer la catégorie : '+CATS[br.suggestedCat];
    }
    libelle.addEventListener('input',refreshIdentity);
    for (const control of [kind,cat,manual])control.addEventListener('change',refreshIdentity);
    propose.addEventListener('click',()=>{
      const br=expenseBrandOf(libelle.value,cat.value);
      if (kind.value==='expense'&&br.matched&&Object.hasOwn(CATS,br.suggestedCat))cat.value=br.suggestedCat;
      refreshIdentity();
    });
    refreshIdentity();
  }

  function whatIfRemoveSheet(idx) {
    const r = monthObj().expenses[+idx];
    if (!r) return;
    const w = whatIf(num(r.amount));
    openSheet(`Et si je supprimais « ${r.name} » ?`, `<section class="card">
      <div class="scenario-row"><span>Économie mensuelle</span><b class="pos">${eur(w.monthly)}</b></div>
      <div class="scenario-row"><span>Économie annuelle</span><b class="pos">${eur(w.annual)}</b></div>
      <div class="scenario-row"><span>Économie sur 5 ans</span><b class="pos">${eur(w.fiveYears)}</b></div>
      <div class="insight" style="margin-top:10px">Si cette somme était investie chaque mois au taux actuel (${w.rate}%), elle vaudrait environ <b>${eur(w.investedFiveYears)}</b> dans 5 ans.</div>
    </section><button class="action ghost" type="button" data-back-to-tx="expense" data-index="${idx}">‹ Retour à la dépense</button>`);
  }

  function birthdayForm(i = '') { const b = i === '' ? {} : extra.birthdays[+i] || {}; openSheet(i === '' ? 'Ajouter un anniversaire' : 'Modifier l’anniversaire', `<form class="form" id="birthdayForm"><input type="hidden" name="idx" value="${i}"><label>Prénom / nom<input name="name" required value="${esc(b.name || '')}"></label><label>Emoji / icône<input name="emoji" value="${esc(b.emoji || '🎂')}" maxlength="8" placeholder="🎂"></label><label>Date de naissance<input type="date" name="birthDate" required value="${b.birthDate || ''}"></label><label>Budget cadeau prévu (€)<input type="number" step="0.01" name="budget" value="${num(b.budget) || ''}"></label><label>Rappel<select name="reminder"><option value="7">7 jours avant</option><option value="14" ${b.reminder == 14 ? 'selected' : ''}>14 jours avant</option><option value="30" ${b.reminder == 30 ? 'selected' : ''}>30 jours avant</option></select></label><label>Note<textarea name="note" rows="2">${esc(b.note || '')}</textarea></label><button class="action">Enregistrer</button>${i !== '' ? '<button type="button" class="ghost danger" data-delete-birthday>Supprimer</button>' : ''}</form>`); }

  function pocketForm(id) {
    const p = extra.pockets.find(x => x.id === id);
    if (!p) return;
    openSheet('Gérer la poche', `<form class="form" id="pocketForm"><input type="hidden" name="itemId" value="${id}">
      <label>Nom<input name="name" required value="${esc(p.name)}"></label>
      <label>Icône<input name="emoji" value="${esc(p.emoji || '💶')}"></label>
      <label>Solde (€)<input type="number" name="balance" step="1" value="${num(p.balance)}"></label>
      <label>Contribution mensuelle (€)<input type="number" name="monthlyTarget" step="1" value="${num(p.monthlyTarget)}"></label>
      <label><input type="checkbox" name="security" ${p.security ? 'checked' : ''}> Utiliser comme poche de sécurité (pour le calcul de couverture)</label>
      <button class="action">Enregistrer</button>
      ${extra.pockets.length > 1 ? '<button type="button" class="ghost danger" data-delete-pocket>Supprimer cette poche</button>' : ''}
    </form>`);
  }

  function transferForm() {
    openSheet('Transférer entre poches', `<form class="form" id="transferForm">
      <label>Depuis<select name="from">${extra.pockets.map(p => `<option value="${p.id}">${esc(p.emoji)} ${esc(p.name)} (${eur(p.balance)})</option>`).join('')}</select></label>
      <label>Vers<select name="to">${extra.pockets.map(p => `<option value="${p.id}">${esc(p.emoji)} ${esc(p.name)}</option>`).join('')}</select></label>
      <label>Montant (€)<input type="number" name="amount" min="0" step="1" required></label>
      <button class="action">Transférer</button>
    </form>`);
  }

  function strategyForm() {
    const s = extra.strategy || {};
    const r = s.scenarioRates || { prudent: 5, central: 7, dynamique: 10 };
    openSheet('Régler Ma stratégie', `<form class="form" id="strategyForm">
      <label>Capital déjà investi (€)<input type="number" min="0" step="0.01" name="capital" value="${num(s.capital)}"></label>
      <label>Versement mensuel (€)<input type="number" min="0" step="0.01" name="monthly" value="${num(s.monthly)}"></label>
      <label>Rendement annuel estimé (%)<input type="number" min="0" max="50" step="0.1" name="rate" value="${num(s.rate)}"></label>
      <label>Horizon de projection (années)<input type="number" min="5" max="50" step="1" name="horizon" value="${num(s.horizon) || 20}"></label>
      <div class="insight">Le point de bascule correspond au moment où le rendement annuel théorique devient supérieur ou égal à tes versements annuels. Ces projections ne garantissent aucun rendement futur.</div>
      <div class="group-title" style="margin:4px 0 0">Taux des 3 scénarios de comparaison</div>
      <div class="two">
        <label>Prudent (%)<input type="number" min="0" max="50" step="0.1" name="rPrudent" value="${num(r.prudent) || 5}"></label>
        <label>Central (%)<input type="number" min="0" max="50" step="0.1" name="rCentral" value="${num(r.central) || 7}"></label>
      </div>
      <label>Dynamique (%)<input type="number" min="0" max="50" step="0.1" name="rDynamique" value="${num(r.dynamique) || 10}"></label>
      <button class="action">Recalculer ma stratégie</button>
    </form>`);
  }

  function monthlySavingForm() {
    const m = monthObj(); const sv = m.savings || { amount: 0, paid: false, date: '' };
    openSheet('Épargne du mois', `<form class="form" id="monthlySavingForm">
      <div class="insight">Renseigne le montant réellement mis de côté en ${ML[month].toLowerCase()} ${year}.</div>
      <label>Montant épargné (€)<input type="number" min="0" step="0.01" name="amount" value="${num(sv.amount) || ''}" placeholder="Ex : 250"></label>
      <label>Vers quelle poche ?<select name="pocket"><option value="">— Ne pas affecter —</option>${extra.pockets.map(p => `<option value="${p.id}">${esc(p.emoji)} ${esc(p.name)}</option>`).join('')}</select></label>
      <label><input type="checkbox" name="fromAccount" ${sv.fromAccount ? 'checked' : ''}> Argent transféré hors du compte suivi</label>
      <label>Date du versement<input type="date" name="date" value="${sv.date || today()}"></label>
      <label><input type="checkbox" name="paid" ${sv.paid ? 'checked' : ''}> Versement effectué</label>
      <button class="action">Enregistrer l’épargne</button></form>`);
  }

  function exchangeForm(i = '') { const x = i === '' ? {} : extra.exchanges[+i] || {}; openSheet(i === '' ? 'Nouvel échange' : 'Modifier l’échange', `<form class="form" id="exchangeForm"><input type="hidden" name="idx" value="${i}"><label>Personne / motif<input name="name" required value="${esc(x.name || '')}"></label><label>Montant (€)<input type="number" step="0.01" name="amount" value="${num(x.amount) || ''}"><small>Positif = on me doit, négatif = je dois.</small></label><label>Note<input name="note" value="${esc(x.note || '')}"></label><label><input type="checkbox" name="done" ${x.done ? 'checked' : ''}> Remboursé / terminé</label><button class="action">Enregistrer</button>${i !== '' ? '<button type="button" class="ghost danger" data-delete-exchange>Supprimer</button>' : ''}</form>`); }

  function dayDetails(d) {
    const ds = iso(year, month, d);
    const items = planItemsForISO(ds);
    let din = 0, dout = 0;
    items.forEach(x => { if (x.sign === '+') din += x.amount; else if (x.sign === '-') dout += x.amount; });
    const body = `<section class="card">${items.length ? items.map(planRow).join('') : '<div class="empty">Aucun événement ce jour.</div>'}</section>
      ${items.length ? `<div class="pl-sheet-tot"><span>Total du jour</span><span>${din ? '<b class="in">+' + eur(din) + '</b> ' : ''}${dout ? '<b class="out">-' + eur(dout) + '</b>' : ''}</span></div>` : ''}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:12px">
        <button class="ghost" type="button" data-add-tx>＋ Dépense</button>
        <button class="action" type="button" data-add-event data-date="${ds}">＋ Événement</button>
      </div>`;
    openSheet(new Date(year, month, d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }), body);
  }

  function eventForm(i = '') {
    const ev = i === '' ? {} : (extra.events[+i] || {});
    openSheet(i === '' ? 'Ajouter un événement' : 'Modifier l’événement', `<form class="form" id="eventForm">
      <input type="hidden" name="idx" value="${i}">
      <label>Nom<input name="name" required value="${esc(ev.name || '')}" placeholder="Ex : Fête, contrôle technique"></label>
      <label>Emoji / icône<input name="emoji" value="${esc(ev.emoji || '🎉')}" maxlength="8" placeholder="🎉"></label>
      <div class="two"><label>Date<input type="date" name="date" required value="${ev.date || iso(year, month, planDay || 1)}"></label><label>Montant éventuel (€)<input type="number" step="0.01" name="amount" value="${num(ev.amount) || ''}" placeholder="Optionnel"></label></div>
      <label>Note<textarea name="note" rows="2">${esc(ev.note || '')}</textarea></label>
      <button class="action">Enregistrer</button>
      ${i !== '' ? '<button type="button" class="ghost danger" data-delete-event="' + i + '">Supprimer</button>' : ''}
    </form>`);
  }

  function categoryDetail(cat) {
    const rows = (monthObj().expenses || []).map((r, i) => ({ r, i })).filter(x => (x.r.cat || 'autres') === cat && x.r.paid);
    const sum = rows.reduce((s, x) => s + num(x.r.amount), 0);
    openSheet(CATS[cat] || cat, `<section class="detail-total mint"><small>Total ${ML[month].toLowerCase()}</small><h2 style="margin:4px 0">${eur(sum)}</h2></section><section class="card list">${rows.length ? rows.map(x => rowTx(x.r, 'expense', x.i)).join('') : '<div class="empty">Aucune dépense payée dans cette catégorie ce mois-ci.</div>'}</section>`);
  }

  function setupSheet() {
    openSheet('Bien démarrer / vérifier mon budget', `<div class="stack"><p>Commence avec le mois affiché. Les revenus attendus restent prévus jusqu’à ce que tu les marques reçus.</p><button class="action" data-opening-balance>1. Vérifier le solde au début du mois</button><button class="ghost" data-add-income>2. Ajouter mes revenus</button><button class="ghost" data-add-tx>3. Ajouter mes dépenses et récurrences</button><button class="ghost" data-envelopes>4. Préparer mes enveloppes</button><button class="ghost" data-add-goal>5. Préparer un objectif</button><p>Fais ensuite une sauvegarde depuis Plus. Les données du site et celles d’une application installée depuis un store ont des stockages séparés.</p></div>`);
  }
  function openingBalanceSheet() {
    const m=monthObj(),prev=budget.monthlyData[monthKeyAdd(key(),-1)];
    openSheet('Solde au début du mois', `<form class="form" id="openingForm"><p>Saisis le solde au premier jour de ${ML[month].toLowerCase()} ${year}, avant les opérations du mois. Ne saisis pas le solde d’aujourd’hui si ces opérations sont déjà dans Orion.</p><label>Solde de départ (€)<input name="amount" type="number" step="0.01" required value="${num(m.meta?.openingBalance)}"></label>${prev?`<button type="button" class="ghost" data-carry-balance="${totals(prev).current}">Reprendre ${eur(totals(prev).current)} du mois précédent</button><small>Valeur calculée depuis les opérations saisies. Vérifie-la sur ton relevé.</small>`:''}<button class="action">Enregistrer le solde de départ</button></form>`);
  }
  function envelopesSheet() {
    // Une répartition consultée ne doit rien générer ni enregistrer.
    const m=projectMonth(key()),limits=hybridProjection?RcRules.limits({budget,extra},key()):budget.monthlyData[key()]?.meta?.categoryBudgets||{};
    const manualLimits=budget.monthlyData[key()]?.meta?.categoryBudgets||{};
    const spent=catTotals(m,true),planned=catTotals(m,false);
    const cards=Object.entries(CATS).filter(([id])=>!hybridProjection||RcRules.selectable(id,extra)||Object.hasOwn(limits,id)||id in spent||id in planned).map(([id,name])=>{
      const paid=Core.cents(spent[id]), total=Core.cents(planned[id]), pending=total-paid;
      const has=Object.hasOwn(limits,id), limit=has?Core.cents(limits[id]):null;
      const margin=limit===null?null:limit-total;
      return `<section class="card a31-envelope"><label>${esc(name)}<input type="number" min="0" step="0.01" name="${esc(id)}" value="${hybridProjection?(Object.hasOwn(manualLimits,id)?manualLimits[id]:''):(has?limit/100:'')}" placeholder="${has&&hybridProjection&&!Object.hasOwn(manualLimits,id)?'Reconduite : '+esc(eur(limit/100)):'Pas de limite'}" ${hybridProjection&&!RcRules.selectable(id,extra)?'disabled':''}></label>
        <div class="row"><span>Payé <b>${eur(paid/100)}</b></span><span>À payer <b>${eur(pending/100)}</b></span></div>
        ${limit>0?`<progress max="${limit}" value="${Math.max(0,Math.min(limit,total))}" aria-label="Limite utilisée ou prévue pour ${esc(name)}"></progress>`:''}
        ${margin===null?'<small>Aucune limite fixée</small>':margin>=0?`<small>Disponible après dépenses prévues : <b>${eur(margin/100)}</b></small>`:`<small class="neg">${paid>limit?'Limite dépassée':'Dépassement prévu'} : <b>${eur(-margin/100)}</b></small>`}</section>`;
    }).join('');
    openSheet('Catégories et enveloppes du mois', `<form class="form" id="envelopesForm"><p>Limites de ${ML[month].toLowerCase()} : elles ne déplacent pas ton argent.</p>${cards}<button class="action">Enregistrer mes enveloppes</button></form><button class="ghost" data-add-category>Ajouter une catégorie</button>
    ${hybridProjection?'<button class="ghost" data-rc-carry>Reconduire automatiquement</button>':'<button class="ghost" data-a32-copy-limits>Reconduire les limites enregistrées</button>'}
    ${(extra.categories||[]).length ? `<details class="card"><summary>${hybridProjection?'Gérer mes catégories':'Renommer mes catégories'}</summary>${extra.categories.map(c=>hybridProjection?`<div class="row"><span>${esc(c.name)}${c.archived?' · Archivée':''}</span><button class="ghost" data-rc-cat="${esc(c.id)}" data-rc-un="${c.archived?'1':'0'}">${c.archived?'Réactiver':'Archiver'}</button>${c.archived?'':`<button class="link" data-a32-category="${esc(c.id)}">Renommer</button>`}</div>`:`<button class="ghost" data-a32-category="${esc(c.id)}">${esc(c.name)}</button>`).join('')}</details>` : ''}`);
  }

  function rcCarrySheet(){
    const source=key(), first=monthKeyAdd(svRealKey(),1);
    const existing=extra.rcCarry||[];
    const chosen=Object.entries(budget.monthlyData[source]?.meta?.categoryBudgets||{}).filter(([id])=>Object.hasOwn(CATS,id)&&RcRules.selectable(id,extra)&&!existing.some(p=>p.id===id&&!p.until));
    return openSheet('Reconduction automatique',`<div class="stack">${chosen.length?`<form class="form" id="rcCarry"><p>Reprend la limite, pas les dépenses ni le reste. Une limite fixée pour un mois l’emporte.</p>
    <input type="hidden" name="source" value="${esc(source)}">
    <label>Enveloppe<select name="categoryId">${chosen.map(([id,n])=>`<option value="${esc(id)}">${esc(CATS[id])} · ${eur(n)}</option>`).join('')}</select></label>
    <label>À partir du mois<input type="month" name="from" min="${first}" value="${first}" required></label><button class="action">Confirmer la reconduction</button></form>`:'<p>Aucune limite manuelle disponible dans le mois affiché.</p>'}
    ${existing.filter(p=>!p.until).map(p=>`<div class="row"><span>${esc(CATS[p.id]||p.id)} · ${eur(p.cents/100)} depuis ${esc(p.from)}</span><button class="ghost" data-rc-carry-stop="${esc(p.id)}">Arrêter</button></div>`).join('')}</div>`);
  }

  function a32CopyLimitsSheet(){
    const source=budget.monthlyData[key()]?.meta?.categoryBudgets||{};
    const entries=Object.entries(source).filter(([id])=>Object.hasOwn(CATS,id));
    if(!entries.length)return openSheet('Reconduire mes limites','<p>Aucune limite enregistrée dans ce mois.</p>');
    const first=monthKeyAdd(key()>svRealKey()?key():svRealKey(),1);
    const periods=Array.from({length:12},(_,i)=>monthKeyAdd(first,i));
    const label=k=>ML[+k.slice(5)-1]+' '+k.slice(0,4);
    return openSheet('Reconduire mes limites',`<form id="a32CopyLimits" class="form"><p>Copie uniquement les limites cochées, pas les dépenses ni les montants disponibles. Une limite déjà enregistrée bloque toute la copie.</p>
      <input type="hidden" name="sourceMonth" value="${esc(key())}">
      <label>Mois de destination<select name="destination">${periods.map(k=>`<option value="${k}">${esc(label(k))}</option>`).join('')}</select></label>
      ${entries.map(([id,v])=>`<label><input type="checkbox" name="category" value="${esc(id)}" ${!Object.hasOwn(budget.monthlyData[first]?.meta?.categoryBudgets||{},id)?'checked':''}> ${esc(CATS[id])} · ${eur(v)}
        <small>${periods.flatMap(k=>Object.hasOwn(budget.monthlyData[k]?.meta?.categoryBudgets||{},id)?[label(k)]:[]).map(esc).join(' · ') || 'Aucun conflit connu'}${periods.some(k=>Object.hasOwn(budget.monthlyData[k]?.meta?.categoryBudgets||{},id))?' : limite déjà définie':''}</small></label>`).join('')}
      <button class="action">Confirmer la reconduction</button></form>`);
  }

  function a33OccurrencePeriods(t,now=svRealKey()){
    return Array.from({length:12},(_,i)=>monthKeyAdd(now,i+1)).filter(k=>occurrenceIndex({...t,skipMonths:[]},k)!=null);
  }

  function a33OccurrenceBusy(t,k){
    return ['income','expenses'].some(field=>budget.monthlyData[k]?.[field]?.some(x=>x.templateId===t.id));
  }

  function a32OccurrenceEdit(id){
    const matches=(budget.recurringTemplates||[]).filter(x=>x.id===id);
    if(matches.length!==1)return openSheet('Récurrence non identifiée','<p>Aucun changement : la récurrence ne correspond pas à une règle unique.</p>');
    const t=matches[0];
    if(num(t.installments)>0||t.freq==='once')return;
    if(hybridProjection){
      const now=svRealKey(), next=monthKeyAdd(now,1);
      const periods=t.rcPauses||[], tail=periods.at(-1), pending=periods.filter(p=>!p.until||p.until>next), active=pending.at(-1);
      const first=t.startDate?.slice(0,7)>next?t.startDate.slice(0,7):next;
      const earliest=active&&active.from>next?active.from:active?next:first;
      return openSheet('Gérer la récurrence',`<form class="form" id="rcRecurring">
        <input type="hidden" name="ruleId" value="${esc(t.id)}"><input type="hidden" name="kind" value="${active?'rc-resume':'rc-pause'}">
        <p>${esc(t.name)} · ${active?'Suspendue à partir de '+esc(active.from)+(active.until?' · reprise prévue en '+esc(active.until):' sans date de fin'):'Les opérations existantes restent intactes.'}</p>
        ${active?`<label>Suspension à modifier<select name="pauseFrom">${pending.map(p=>`<option value="${esc(p.from)}" ${p===active?'selected':''}>${esc(p.from)} · ${p.until?'reprise '+esc(p.until):'sans date de fin'}</option>`).join('')}</select></label>`:''}
        <label>${active?'Reprendre à partir de':'Suspendre à partir de'}<input name="from" type="month" min="${active?next:earliest}" value="${earliest}" required></label>
        ${active?'':`<label>Mois de reprise (facultatif)<input name="until" type="month" min="${monthKeyAdd(earliest,1)}"></label><small>Sans mois de reprise, la suspension reste active jusqu’à une réactivation volontaire.</small>`}
        <button class="action">${active?'Confirmer la reprise':'Confirmer la suspension'}</button></form>
        ${active&&tail.until&&(!t.endDate||tail.until<=t.endDate.slice(0,7))?`<details class="card"><summary>Planifier une autre suspension</summary>
        <form class="form" id="rcRecurringPlan"><input type="hidden" name="ruleId" value="${esc(t.id)}"><input type="hidden" name="kind" value="rc-pause">
        <label>Suspendre à partir de<input name="from" type="month" min="${esc(tail.until)}" value="${esc(tail.until)}" required></label>
        <label>Mois de reprise (facultatif)<input name="until" type="month" min="${monthKeyAdd(tail.until,1)}"></label>
        <small>Sans mois de reprise, la suspension reste active jusqu’à une réactivation volontaire.</small><button class="action">Confirmer cette autre suspension</button></form></details>`:''}
        <button class="ghost" data-rc2-series="${esc(t.id)}">Modifier à partir d’un mois futur</button>
        <button class="ghost danger" data-rc2-end="${esc(t.id)}">Arrêter les échéances futures</button>`);
    }
    const periods=a33OccurrencePeriods(t);
    const label=k=>ML[+k.slice(5)-1]+' '+k.slice(0,4);
    return openSheet('Suspendre ou réactiver',`<form class="form" id="a32Occurrence">
      <input type="hidden" name="template" value="${esc(t.id)}"><p>${esc(t.name)}. Agit seulement sur les occurrences futures. Si une opération est déjà enregistrée, aucun changement. Une réactivation peut aussi rétablir une ancienne occurrence ignorée ou supprimée, ces états n’étant pas distingués par A3.</p>
      ${periods.length?`<label>À partir de<select name="period">${periods.map(k=>`<option value="${k}" ${a33OccurrenceBusy(t,k)?'disabled':''}>${esc(label(k))} · ${a33OccurrenceBusy(t,k)?'déjà enregistré':t.skipMonths?.includes(k)?'suspendu':'prévu'}</option>`).join('')}</select></label>
        <label>Jusqu’à<select name="until"><option value="">Ce mois seulement</option>${periods.map(k=>`<option value="${k}">${esc(label(k))}</option>`).join('')}</select></label>
        <label>Action<select name="operation"><option value="pause">Suspendre</option><option value="resume">Réactiver</option></select></label>
        ${periods.some(k=>!a33OccurrenceBusy(t,k))?'<button class="action">Confirmer</button>':''}`: '<p>Aucune occurrence modifiable dans les 12 prochains mois.</p>'}</form>`);
  }

  function rc2SeriesForm(id,ending){
    const t=budget.recurringTemplates.find(x=>x.id===id);
    if(!hybridProjection||!t)return;
    const floor=svRealKey()>t.startDate.slice(0,7)?svRealKey():t.startDate.slice(0,7);
    const first=monthKeyAdd(floor,1);
    openSheet(ending?'Arrêter les échéances futures':'Modifier une série pour l’avenir',`<form class="form" id="rc2Series" data-series="${esc(id)}" data-ending="${ending?'yes':'no'}">
      <p>Le passé et les opérations déjà enregistrées ne sont pas modifiés.</p><label>À partir du mois<input type="month" name="from" min="${first}" value="${first}" required></label>
      ${ending?'':`<label>Libellé<input name="name" value="${esc(t.name)}" required></label>
      <label>Montant (€)<input name="amount" type="number" step="0.01" min="0.01" value="${num(t.amount)}" required></label>
      <label>Jour du mois<input name="day" type="number" min="1" max="31" value="${num(t.dueDay)}" required></label>
      <label>Catégorie<select name="cat">${Object.entries(CATS).filter(([id])=>id!=='credits'&&RcRules.selectable(id,extra)).map(([id,name])=>`<option value="${esc(id)}" ${id===t.cat?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`}
      <button class="action">${ending?'Confirmer l’arrêt futur':'Confirmer la modification future'}</button></form>`);
  }

  function a31RecurringSheet() {
    const rows = budget.recurringTemplates || [];
    const cutoff = svRealKey();
    const group=(list)=>list.map(t=>{
      const end=typeof t.endDate==='string' && /^\d{4}-\d{2}-\d{2}$/.test(t.endDate)?t.endDate:null;
      const related=rows.some(x=>x!==t && x.kind===t.kind && String(t.name||'').trim().toLowerCase()===String(x.name||'').trim().toLowerCase() && Core.cents(t.amount)===Core.cents(x.amount) &&
        (!t.endDate || !x.startDate || t.endDate>=x.startDate) && (!x.endDate || !t.startDate || x.endDate>=t.startDate));
      const pause=hybridProjection?(t.rcPauses||[]).find(p=>!p.until||p.until>cutoff):null;
      return `<div class="row"><div class="row-main"><b>${esc(t.name)}</b><small>${esc(freqLabel(t))}${end?' · Fin : '+esc(dateLabelLong(end)):''}</small>
        ${pause?`<small>${pause.from>cutoff?'Pause prévue depuis ':'Suspendue depuis '}${esc(pause.from)}${pause.until?' · reprise '+esc(pause.until):' · sans date de fin'}</small>`:''}
        ${related?'<small>Règle similaire à vérifier</small>':''}</div><b>${eur(t.amount)}</b>${t.freq!=='once'&&num(t.installments)===0&&t.id?`<button class="link" data-a32-occurrence="${esc(t.id)}">Gérer</button>`:''}</div>`;
    }).join('');
    const ended=t=>typeof t.endDate==='string'&&t.endDate.slice(0,7)<cutoff;
    openSheet('Règles de récurrence', `<div class="stack a31-recurrences">
      <section class="card list"><h2>Dépenses</h2>${group(rows.filter(t=>t.kind==='expense'&&!ended(t)))||'<div class="empty">Aucune règle de dépense en cours.</div>'}</section>
      <section class="card list"><h2>Revenus</h2>${group(rows.filter(t=>t.kind==='income'&&!ended(t)))||'<div class="empty">Aucune règle de revenu en cours.</div>'}</section>
      ${rows.some(ended)?`<details class="card"><summary>Règles à date de fin passée</summary>${group(rows.filter(ended))}</details>`:''}
      <small>Modifie une règle depuis l’opération concernée. Aucune règle similaire n’est fusionnée.</small></div>`);
  }

  function rmPermanentGuide(){
    const modules=[
      ['home','Accueil','Vérifie le solde de départ, les revenus reçus et les prochaines échéances.'],
      ['transactions','Dépenses','Ajoute une dépense ou un revenu et ne marque réglé ou reçu qu’après paiement.'],
      ['planning','Planification','Retrouve les événements et les échéances à leur date réelle.'],
      ['analysis','Analyse et Bilan intelligent','Consulte le Bilan, le point bas et les projections. Une simulation ne change pas ton budget.'],
      ['savings','Épargne','Sépare le total détenu des versements du mois. Un transfert entre poches n’est pas une dépense.'],
      ['goals','Objectifs','Consulte les parts documentées, sans compter deux fois une poche commune.'],
      ['plus','Plus','Retrouve les récurrences, enveloppes, rappels, sauvegardes et l’aide.']
    ];
    return `<section class="card"><h2>Guide permanent</h2>${modules.map(([id,title,text])=>`<details><summary>${title}</summary><p>${text}</p><button type="button" class="ghost" data-go="${id}">Ouvrir ${title}</button></details>`).join('')}
      ${window.ORION_RC3_RECIPE?'<p><a href="../../start.html">Essayer ORION START séparément</a>. Aucun transfert automatique de ton brouillon dans le budget.</p>':''}</section>`;
  }

  function info(msg) {
    const help=`<div class="stack">${rmPermanentGuide()}<p>Le solde du mois est calculé : départ + revenus reçus − dépenses réglées − épargne réellement sortie du compte. La projection ajoute les revenus attendus et retranche les dépenses prévues.</p><p>Le nom « Salaire » ne confirme jamais un encaissement. Coche « Déjà payé / reçu » uniquement après réception.</p><p>Pour l’épargne, une affectation dans une poche est une réservation. Coche « Argent transféré hors du compte suivi » seulement si le compte a été débité.</p><p>Dans Plus, tu peux régler le solde de départ et les enveloppes, puis exporter un fichier JSON. Conserve une copie externe avant changement de téléphone.</p><p>${window.ORION_NATIVE?.isNative?'Les rappels locaux se programment avec ton autorisation pour les échéances à venir. Leur affichage dépend des réglages de ton téléphone.':'Les alertes web sont vérifiées à l’ouverture et au retour dans l’app. Elles ne constituent pas un rappel garanti lorsque l’app est fermée.'}</p><p><a href="./confidentialite.html">Confidentialité et stockage</a> · <a href="./assistance.html">Assistance</a></p></div>`;
    openSheet(msg,msg==='Aide'?help:`<div class="stack"><p>Budget ORION RC4 Release Master · copie de développement — suivi budgétaire personnel avec saisie manuelle. Aucun compte bancaire connecté.</p><p>Les simulations sont des hypothèses ; elles ne garantissent aucun rendement.</p><p><a href="./confidentialite.html">Confidentialité</a> · <a href="./assistance.html">Assistance</a></p></div>`);
  }

  async function exportData() {
    if(hybridProjection || Hybrid?.active())throw Error('Utilise Sauvegarder HYBRID V7 : l’export R3 omettrait des écritures.');
    const payload = { budget, goals, extra, backups, exported: new Date().toISOString(), schema: SCHEMA_VERSION };
    if(window.ORION_NATIVE?.isNative)return window.ORION_NATIVE.exportBackup(payload,`budget-orion-${today()}.json`);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `budget-orion-${today()}.json`; document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  }

  function importData() { openSheet('Importer une sauvegarde', `<form class="form" id="importForm"><label>Fichier JSON<input type="file" name="file" accept="application/json"></label><div class="insight">L’import valide le fichier puis crée d’abord une sauvegarde de sécurité de tes données actuelles. Un fichier invalide n’écrasera jamais tes données.</div><button class="action">Importer</button></form>`); }

  function isValidBackupPayload(obj) { try { Core.validateBackup(obj); return true; } catch { return false; } }
  function applyImport(input) {
    if(hybridReadOnly) throw Error('Pour importer une sauvegarde R3, commence dans R3. Pour une sauvegarde V7, utilise Restaurer HYBRID.');
    const obj=Core.validateBackup(input);
    snapshotNow('Avant import / restauration',true);
    const safety=clone(backups);
    if(obj.budget){budget=Core.normalizeBudget(obj.budget);budget.schema=SCHEMA_VERSION;year=Number.isInteger(+budget.currentYear)?+budget.currentYear:year;month=Number.isInteger(+budget.currentMonth)?+budget.currentMonth:month;}
    if(obj.goals)goals=clone(obj.goals);
    if(obj.extra)extra={...loadExtra(),...clone(obj.extra)};
    const history=[...safety,...(obj.backups||[])],seen=new Set();backups=history.filter(b=>{const id=b.id||JSON.stringify(b.data);if(seen.has(id))return false;seen.add(id);return true;});
    refreshCategories();saveBudget();saveGoals();saveExtra();
  }
  /* Recurrences preserve unrelated rows and recorded payments. */

  function splitTemplateForward(tpl, fromKey, newValues) {
    // termine l'ancien template la veille de fromKey, crée un nouveau template à partir de fromKey
    const originalEnd=tpl.endDate, futureSkips=(tpl.skipMonths||[]).filter(k=>k>=fromKey), futureOverrides=Object.fromEntries(Object.entries(tpl.overrides||{}).filter(([k])=>k>=fromKey));
    const prevKey = monthKeyAdd(fromKey, -1);
    const [py, pm] = prevKey.split('-').map(Number);
    tpl.endDate = `${prevKey}-${p2(lastDayOfMonth(py, pm - 1))}`;
    const occIdx = occurrenceIndex({ ...tpl, endDate: null }, fromKey);
    const newTpl = { ...clone(tpl), id: uid('tpl'), startDate: `${fromKey}-01`, endDate: originalEnd||null, skipMonths: futureSkips, overrides: futureOverrides };
    if (num(tpl.installments) > 0 && occIdx != null) newTpl.installments = Math.max(0, num(tpl.installments) - occIdx);
    Object.assign(newTpl, newValues);
    budget.recurringTemplates.push(newTpl);
    return newTpl;
  }

  function h4CreateExpense(fd) {
    const allowed = new Set(['type','idx','kind','name','amount','date','cat','masterManualIcon','recur','interval','count','paid']);
    const seen = new Set();
    for(const [key,value] of fd){
      if(!allowed.has(key)||seen.has(key)||typeof value!=='string')throw Error('Ce formulaire contient des informations que HYBRID ne peut pas conserver.');
      seen.add(key);
    }
    const type=fd.get('type'),idx=fd.get('idx'),recur=fd.get('recur');
    if(!['income','expense'].includes(type)||fd.get('kind')!==type||fd.get('count')||
       fd.get('masterManualIcon')||![null,'on'].includes(fd.get('paid')))
      throw Error('Saisie non prise en charge (type, crédit ou icône). Aucun changement effectué.');
    const name=String(fd.get('name')||'').trim(), cat=fd.get('cat'), date=fd.get('date');
    const exact=/^(\d+)(?:\.(\d{1,2}))?$/.exec(fd.get('amount')||'');
    const amountCents=exact ? Number(exact[1])*100+Number((exact[2]||'').padEnd(2,'0')) : 0;
    if(!name||name.length>120||!Object.hasOwn(CATS,cat)||cat==='credits'||!Number.isSafeInteger(amountCents)||amountCents<=0||amountCents>1e14)
      throw Error('Vérifie le libellé, le montant et la catégorie. Un échéancier n’est pas une dépense ponctuelle.');
    if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date.slice(0,7)!==key()||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)
      throw Error('Choisis une date valide dans la période affichée.');
    const paid=fd.get('paid')==='on';
    if(paid&&idx===''&&date>today())throw Error('Une dépense datée dans le futur ne peut pas être marquée payée lors de cette saisie.');
    if(recur!=='once'){
      const interval={monthly:1,quarterly:3,semiannual:6,annual:12,custom:Number(fd.get('interval'))}[recur];
      if(idx!==''||paid||!interval||date<today())throw Error('Seules les nouvelles récurrences ordinaires non réglées à partir d’aujourd’hui sont prises en charge.');
      return h3NativeWrite({kind:'rc-template',type,name,cat,amountCents,date,interval});
    }
    if(type!=='expense')throw Error('Ce type de saisie ponctuelle n’est pas encore raccordé.');
    if(idx==='')return h3NativeWrite({kind:'expense',month:key(),name,amountCents,cat,date,paid});
    const {index,id}=rcExpenseIdentity(idx);
    if(!confirm('Enregistrer la modification de cette dépense et conserver sa version précédente dans le journal ?'))return;
    return h3NativeWrite({kind:'expenseEdit',month:key(),index,id,name,amountCents,cat,date,paid});
  }

  function saveTx(fd) {
    const type=fd.get('kind'),idx=fd.get('idx'),sourceType=fd.get('type')||type;
    if (!['expense','income'].includes(type) || (idx!=='' && sourceType!==type)) throw Error('Pour changer de type, crée une nouvelle opération.');
    const name=(fd.get('name')||'').trim(),amount=Number(fd.get('amount')),date=fd.get('date')||iso(year,month,1);
    if(!name || !Number.isFinite(amount) || amount<0)throw Error('Saisis un libellé et un montant positif. Un remboursement se saisit comme revenu.');
    if(date.slice(0,7)!==key())throw Error('La date doit appartenir au mois affiché. Change de période ou utilise Reporter.');
    const cat=fd.get('cat'),paid=fd.get('paid')==='on',recur=fd.get('recur'),scope=fd.get('scope')||'all';
    const manualIcon=type==='expense'&&fd.get('masterManualIcon')?Core.validateIcon(fd.get('masterManualIcon')):'';
    const count=Math.max(2,Math.round(num(fd.get('count')))||2),customInterval=Math.max(1,Math.round(num(fd.get('interval')))||1);
    const mo=monthObj(),field=type==='income'?'income':'expenses',list=mo[field];
    const row=idx!==''?list[+idx]:{};if(!row)throw Error('Opération introuvable.');
    const tpl=row.templateId?(budget.recurringTemplates||[]).find(t=>t.id===row.templateId):null;
    Object.assign(row,{name,amount:Core.money(amount),cat,paid,paidDate:paid?(row.paidDate||today()):'',dueDate:date});
    if (manualIcon) row.customEmoji=manualIcon;
    if(idx==='')list.push(row);
    if(recur==='once') {
      if(tpl){tpl.skipMonths=tpl.skipMonths||[];if(!tpl.skipMonths.includes(key()))tpl.skipMonths.push(key());delete row.templateId;delete row.recurring;}
    } else {
      const interval={monthly:1,quarterly:3,semiannual:6,annual:12,custom:customInterval,installments:1}[recur];
      if(!interval)throw Error('Récurrence invalide.');
      let installments=recur==='installments'?count:0;
      const values={kind:type,name,amount:Core.money(amount),cat,freq:'everyN',interval,installments,dueDay:+date.slice(-2)};
      if(!tpl){const created={id:uid('tpl'),startDate:date,auto:false,skipMonths:[],overrides:{},...values};if(manualIcon)created.customEmoji=manualIcon;budget.recurringTemplates.push(created);row.templateId=created.id;row.recurring=true;}
      else if(scope==='only'){tpl.overrides[key()]={name,amount:Core.money(amount),cat,dueDay:+date.slice(-2)};}
      else if(scope==='following'){
        if(recur==='installments' && count===num(tpl.installments)){const occ=occurrenceIndex({...tpl,endDate:null},key());values.installments=Math.max(1,count-(occ||0));}
        const next=splitTemplateForward(tpl,key(),values);
        Object.entries(budget.monthlyData).filter(([k])=>k>=key()).forEach(([k,m])=>{m[field]=(m[field]||[]).filter(r=>{
          if(r.templateId!==tpl.id)return true;
          if(r===row || r.paid){r.templateId=next.id;return true;}
          return false;
        });});
        row.templateId=next.id;row.recurring=true;
      } else {
        Object.assign(tpl,values);
        Object.entries(budget.monthlyData).forEach(([k,m])=>{m[field]=(m[field]||[]).filter(r=>r.templateId!==tpl.id||r===row||r.paid||occurrenceIndex(tpl,k)!=null);});
        Object.entries(budget.monthlyData).forEach(([k,m])=>{(m[field]||[]).forEach(r=>{if(r.templateId!==tpl.id || r===row || r.paid || tpl.overrides?.[k])return;Object.assign(r,{name,amount:Core.money(amount),cat,dueDate:k+'-'+p2(Math.min(values.dueDay,lastDayOfMonth(+k.slice(0,4),+k.slice(5,7))))});});});
      }
    }
    Object.keys(budget.monthlyData).forEach(generateTemplates);
    saveBudget();closeSheet();render();
  }

  function rcExpenseIdentity(idx){
    const index=Number(idx),row=budget.monthlyData[key()]?.expenses?.[index];
    if(!/^\d+$/.test(idx)||!row?.id||monthObj().expenses[index]?.id!==row.id)throw Error('Dépense sans identifiant vérifiable.');
    const rawIndex=Hybrid.nativeIndex(key(),'expenses',row.id);
    if(rawIndex<0)throw Error('Cette ligne doit être gérée dans son échéancier.');
    return {index:rawIndex,id:row.id};
  }

  function deleteTx() {
    if(hybridProjection){
      const f=new FormData($('#txForm'));
      if(f.get('type')!=='expense')throw Error('Seules les dépenses ponctuelles identifiées sont supprimables ici.');
      const target=rcExpenseIdentity(f.get('idx'));
      if(!confirm('Supprimer cette dépense ? La version précédente est conservée dans le journal.'))return;
      return h3NativeWrite({kind:'expenseDelete',month:key(),...target});
    }
    const fd=new FormData($('#txForm')),type=fd.get('type')||fd.get('kind'),field=type==='income'?'income':'expenses',idx=+fd.get('idx'),scope=fd.get('scope')||'all';
    const item=monthObj()[field][idx];if(!item)return;const tpl=budget.recurringTemplates.find(t=>t.id===item.templateId);
    if(!confirm(tpl?'Arrêter cette récurrence pour la portée choisie ? Les opérations déjà réglées seront conservées (sauf suppression de cette occurrence uniquement).':'Supprimer cette opération ?'))return;
    if(!tpl){monthObj()[field].splice(idx,1);}
    else if(scope==='only'){tpl.skipMonths=tpl.skipMonths||[];if(!tpl.skipMonths.includes(key()))tpl.skipMonths.push(key());monthObj()[field].splice(idx,1);}
    else {
      if(scope==='following'){const prev=monthKeyAdd(key(),-1);tpl.endDate=prev+'-'+p2(lastDayOfMonth(+prev.slice(0,4),+prev.slice(5,7)));}
      else budget.recurringTemplates=budget.recurringTemplates.filter(t=>t.id!==tpl.id);
      Object.entries(budget.monthlyData).forEach(([k,m])=>{if(scope==='following'&&k<key())return;m[field]=(m[field]||[]).filter(r=>{if(r.templateId!==tpl.id)return true;if(r.paid){delete r.templateId;delete r.recurring;return true;}return false;});});
    }
    saveBudget();closeSheet();render();
  }

  $('#nav').addEventListener('click', guard(e => { const b=e.target.closest('[data-page]');if(!b)return;page=b.dataset.page;if(page!=='strategy')stratPreviewRate=null;render(); }));

  document.addEventListener('click', guard(e => {
    const tog = e.target.closest('[data-toggle]');
    if (tog && hybridProjection) return h3TogglePaid(tog);
    if (tog) { const arr = tog.dataset.toggle === 'income' ? monthObj().income : monthObj().expenses; const iidx = +tog.dataset.index; const item = arr[iidx]; if (item) { const kind = tog.dataset.toggle; item.paid = !item.paid; item.paidDate = item.paid ? today() : ''; const wasPaid = item.paid; saveBudget(); render(); toast(wasPaid ? (kind === 'income' ? '✓ Marqué reçu' : '✓ Marqué payé') : 'Repassé en prévu', () => { const a2 = kind === 'income' ? monthObj().income : monthObj().expenses; const it2 = a2[iidx]; if (it2) { it2.paid = !it2.paid; it2.paidDate = it2.paid ? today() : ''; saveBudget(); render(); } }); } return; }

    const txv = e.target.closest('[data-tx-view]'); if (txv) { const v = txv.dataset.txView; txView = ['all','due','paid'].includes(v)?v:'all'; if (v !== 'due') txQuick = 'all'; if (page !== 'transactions') { page = 'transactions'; } render(); return; }
    const txq = e.target.closest('[data-tx-quick]'); if (txq) { txQuick = txq.dataset.txQuick; render(); return; }
    const eem = e.target.closest('[data-edit-emoji]'); if (eem) return identityPicker(eem.dataset.editEmoji, eem.dataset.index);
    const est = e.target.closest('[data-emoji-set]'); if (est) { const v = est.dataset.emojiSet; return setExpenseEmoji(est.dataset.etype, est.dataset.eidx, v === '__auto__' ? '' : v); }
    const rpt = e.target.closest('[data-report-tx]'); if (rpt) return reportSheet(rpt.dataset.reportTx);
    const rdo = e.target.closest('[data-report]'); if (rdo) return reportExpenseTo(rdo.dataset.report, rdo.dataset.date);
    const dup = e.target.closest('[data-dup-tx]'); if (dup) return duplicateExpense(dup.dataset.dupTx);

    if (e.target.closest('#bellBtn') || e.target.closest('[data-notification-center]')) return notificationCenter();
    if (e.target.closest('[data-enable-notifications]')) return enableNotifications();
    if (e.target.closest('[data-test-notifications]')) { if(window.ORION_NATIVE?.isNative)return window.ORION_NATIVE.testReminder();return maybeNotifyUpcomingExpenses(true); }
    if (e.target.closest('[data-disable-notifications]')) { notificationSettings().enabled = false; saveExtra(); closeSheet(); render(); toast('Alertes désactivées'); return; }

    const hx = e.target.closest('[data-home-explain]'); if (hx) return homeExplain(hx.dataset.homeExplain);
    if (e.target.closest('[data-home-topay]')) return homeTopay();
    if (e.target.closest('[data-edit-period]')) { $('#periodBtn').click(); return; }
    if (e.target.closest('[data-home-glance]')) { const h = localStorage.getItem('orion_ui_glanceHidden') === '1'; try { localStorage.setItem('orion_ui_glanceHidden', h ? '0' : '1'); } catch {} render(); return; }

    if (e.target.closest('[data-open-bilan-advice]')) {
      page = 'analysis'; stratPreviewRate = null; closeSheet(); render();
      document.getElementById('orionAnalyseBilan')?.dispatchEvent(new Event('orion-open-bilan'));
      document.getElementById('op-tab-bilan')?.click();
      const target = document.getElementById('op-conseils') || document.getElementById('orionBilanV73');
      if (target) {
        target.tabIndex = -1;
        target.style.scrollMarginTop = '100px';
        target.focus({preventScroll:true});
        target.scrollIntoView({block:'start'});
      }
      return;
    }

    const shift=e.target.closest('[data-rm-period-shift]');
    if(shift)return releaseShift(Number(shift.dataset.rmPeriodShift));
    const yearChange=e.target.closest('[data-rm-period-year]');
    if(yearChange){const n=Number(yearChange.dataset.rmPeriodYear);return releasePeriodPicker(releasePickerYear+n,n);}
    const pick=e.target.closest('[data-rm-period-month]');
    if(pick){closeSheet();return releasePeriod(releasePickerYear,Number(pick.dataset.rmPeriodMonth));}
    if(e.target.closest('[data-rm-period-today]'))return releaseCurrent();
    const stopPlan=e.target.closest('[data-rc4-stop]');
    if(stopPlan&&confirm('Arrêter ce réglage du plan sans déplacer d’argent ?'))return h3NativeWrite({kind:'rc4-release-plan',creditId:stopPlan.dataset.rc4Stop,destination:'stop',targetId:'',amountCents:0});
    if(stopPlan)return;
    const cv=e.target.closest('[data-rm-credit-view]');
    if(cv && ['ongoing','done','projection'].includes(cv.dataset.rmCreditView)){rmCreditView=cv.dataset.rmCreditView;render();$('#view [data-rm-credit-view="'+rmCreditView+'"]')?.focus();return;}
    if(e.target.closest('[data-rm-export]')){
      return openSheet('Exports de mes données',`<section class="form">
        ${Hybrid?.active()?'<button type="button" class="action" data-h2-backup>Exporter la sauvegarde compatible</button>':''}
        <button type="button" class="ghost" data-export>Exporter le format historique</button>
      </section>`);
    }
    if(e.target.closest('[data-rm-history]')){
      return openSheet('Historique des actions',`<section class="form">
        <button type="button" class="action" data-hybrid-journal>Journal des mouvements d’épargne</button>
        ${Hybrid?.archives()?.length?'<button type="button" class="ghost" data-h4-archives>Décisions de rapprochement</button>':''}
        ${Hybrid?.active()?'<button type="button" class="ghost" data-h4-reserves>Affectations de poches</button>':''}
      </section>`);
    }
    const g = e.target.closest('[data-go]'); if (g) { page = g.dataset.go; if (page !== 'strategy') stratPreviewRate = null; closeSheet(); render(); return; }
    if(e.target.closest('[data-setup]'))return setupSheet();
    if(e.target.closest('[data-opening-balance]'))return openingBalanceSheet();
    const carry=e.target.closest('[data-carry-balance]');if(carry){$('#openingForm [name=amount]').value=carry.dataset.carryBalance;return;}
    if(e.target.closest('[data-add-income]'))return txForm('income');
    if(e.target.closest('[data-envelopes]'))return envelopesSheet();
    const cr=e.target.closest('[data-rc2-credit]');
    if(cr){const t=budget.recurringTemplates.find(x=>x.id===cr.dataset.rc2Credit);if(t)return rcCreditSheet(t);}
    if(e.target.closest('[data-rc2-register]')){
      if(!confirm('Raccorder sans enregistrer de paiement ?'))return;
      return h3NativeWrite({kind:'rc-credit-register',id:$('#rc2Credit').dataset.credit});
    }
    const repay=e.target.closest('[data-a31-repayment]');
    if(repay){
      const matches=(budget.recurringTemplates||[]).filter(t=>t.id===repay.dataset.a31Repayment && t.kind==='expense' && num(t.installments)>0);
      if(matches.length!==1) return openSheet('Remboursement anticipé','<p>Impossible d’identifier un échéancier unique.</p>');
      return a31RepaymentSheet(matches[0]);
    }
    if(e.target.closest('[data-a32-apply-split]')){
      const f=$('#a31GoalsSim');
      if(!f)return;
      const mode=f.querySelector('[name=mode]').value;
      if(mode!=='split'&&!(mode==='temporary'&&hybridProjection))return;
      const from=f.querySelector('[name=source]').value, to=f.querySelector('[name=destination]').value;
      const find=id=>(extra.pockets||[]).filter(p=>p.id===id);
      const as=find(from), bs=find(to);
      const input=f.querySelector('[name=amount]');
      const a=as[0], b=bs[0], d=Core.cents(input.value);
      const x=Core.cents(a?.monthlyTarget), y=Core.cents(b?.monthlyTarget);
      if(as.length!==1||bs.length!==1||from===to||!input.validity.valid||!Number.isSafeInteger(d)||d<=0||
        !Number.isSafeInteger(x)||!Number.isSafeInteger(y+d)||d>x||y<0)throw Error('Versements non modifiés : vérifie les deux poches et le montant.');
      const blocked=rc4GoalBlock(a,b,false);
      if(blocked)throw Error(blocked);
      if(mode==='temporary'){
        const months=Number(f.querySelector('[name=months]').value);
        const first=monthKeyAdd(svRealKey(),1),last=monthKeyAdd(svRealKey(),months);
        if(!Number.isInteger(months)||months<1||months>60)throw Error('Choisis une durée entre 1 et 60 mois.');
        if(!confirm(`De ${first} à ${last} : ${a.name} ${eur((x-d)/100)}, ${b.name} ${eur((y+d)/100)} par mois ? Aucun solde ne sera déplacé.`))return;
        return h3NativeWrite({kind:'temporary',from,to,amountCents:d,months});
      }
      if(!confirm(`Confirmer ce réglage mensuel : ${a.name} ${eur((x-d)/100)}, ${b.name} ${eur((y+d)/100)} ? Aucun solde ne sera déplacé.`))return;
      if(hybridProjection)return h3NativeWrite({kind:'targets',from,to,amountCents:d});
      a.monthlyTarget=(x-d)/100;b.monthlyTarget=(y+d)/100;saveExtra();closeSheet();render();return;
    }
    if(e.target.closest('[data-rc-carry]'))return rcCarrySheet();
    const carryStop=e.target.closest('[data-rc-carry-stop]');
    if(carryStop&&confirm('Arrêter la reconduction pour les mois futurs ?'))return h3NativeWrite({kind:'rc-carry-stop',id:carryStop.dataset.rcCarryStop,from:monthKeyAdd(svRealKey(),1)});
    const catRc=e.target.closest('[data-rc-cat]');
    if(catRc&&confirm(catRc.dataset.rcUn==='1'?'Réactiver cette catégorie ?':'Archiver la catégorie ? Les opérations garderont leur nom et leur historique.'))return h3NativeWrite({kind:catRc.dataset.rcUn==='1'?'rc-unarchive':'rc-archive',id:catRc.dataset.rcCat});
    if(e.target.closest('[data-a32-copy-limits]')) return a32CopyLimitsSheet();
    const series=e.target.closest('[data-rc2-series]'),endSeries=e.target.closest('[data-rc2-end]');
    if(series||endSeries)return rc2SeriesForm(series?.dataset.rc2Series||endSeries.dataset.rc2End,!!endSeries);
    const occControl=e.target.closest('[data-a32-occurrence]');
    if(occControl)return a32OccurrenceEdit(occControl.dataset.a32Occurrence);
    const categoryControl=e.target.closest('[data-a32-category]');
    if(categoryControl){
      const c=(extra.categories||[]).find(c=>c.id===categoryControl.dataset.a32Category);
      if(c)return openSheet('Renommer une catégorie',`<form class="form" id="a32RenameCategory"><input type="hidden" name="categoryId" value="${esc(c.id)}"><label>Nouveau nom<input name="name" maxlength="60" required value="${esc(c.name)}"></label><p>Les opérations gardent la même catégorie et le même identifiant.</p><button class="action">Confirmer le nouveau nom</button></form>`);
      return;
    }
    if(e.target.closest('[data-add-category]'))return openSheet('Ajouter une catégorie',`<form class="form" id="categoryForm"><label>Nom<input name="name" maxlength="60" required></label><button class="action">Ajouter</button></form>`);
    if (e.target.closest('[data-add-tx]')) return txForm();
    if (e.target.closest('[data-add-tx-install]')) {
      if(!hybridProjection)return txForm('expense','',true);
      return openSheet('Ajouter un échéancier',`<form class="form" id="rc2CreditNew"><p>Même montant mensuel et jour de prélèvement ; 2 à 60 dates. Aucune échéance n’est déclarée réglée.</p>
        <label>Libellé<input name="name" maxlength="96" required></label><label>Montant de chaque échéance (€)<input name="amount" type="number" min="0.01" step="0.01" required></label>
        <label>Première échéance<input name="date" type="date" min="${today()}" value="${today()}" required></label><label>Nombre d’échéances<input name="count" type="number" min="2" max="60" step="1" required></label><button class="action">Enregistrer l’échéancier</button></form>`);
    }
    const reserveBirthday=e.target.closest('[data-a33-birthday-reserve]');
    if(reserveBirthday) return a33BirthdayReserve(+reserveBirthday.dataset.a33BirthdayReserve);
    if (e.target.closest('[data-open-birthday]')) return birthdayForm();
    const gld = e.target.closest('[data-gl-detail]'); if (gld) return goalDetail(gld.dataset.glDetail);
    const glv = e.target.closest('[data-gl-view]'); if (glv) {
      const isSubView=!!glv.closest('.gl07-view-options');
      glView = glv.dataset.glView; render();
      const group=isSubView?'.gl07-view-options':'nav[aria-label="Espaces Objectifs"]';
      if(isSubView&&glView==='list')$('#view .gl07-view-options').open=true;
      $('#view '+group+' [data-gl-view="'+glView+'"]')?.focus({preventScroll:true});
      return;
    }
    if (e.target.closest('[data-gl-sort]')) { const order = ['progress', 'priority', 'date', 'amount']; glSort = order[(order.indexOf(glSort) + 1) % order.length]; render(); $('#view .gl07-view-options').open=true; $('#view [data-gl-sort]')?.focus({preventScroll:true}); return; }
    const glp = e.target.closest('[data-gl-primary]'); if (glp) { const id = glp.dataset.glPrimary; goals.forEach(g => g.primary = (g.id === id) ? !g.primary : false); saveGoals(); closeSheet(); render(); toast('Objectif principal mis à jour'); return; }
    const gla = e.target.closest('[data-gl-archive]'); if (gla) { const g = goals.find(x => x.id === gla.dataset.glArchive); if (g) { g.archived = !g.archived; saveGoals(); closeSheet(); render(); toast(g.archived ? 'Objectif archivé 🎉' : 'Objectif réactivé'); } return; }
    const gle = e.target.closest('[data-gl-emoji]'); if (gle) { const f = $('#goalForm'); if (f) { f.querySelector('[name=emoji]').value = gle.dataset.glEmoji; $$('.gl-emopick button').forEach(b => b.classList.toggle('on', b === gle)); } return; }

    if (e.target.closest('[data-add-goal]')) return goalForm();
    const svMaster=e.target.closest('[data-sv-master-view]');
    if(svMaster){
      const next=svPremiumViews.find(([id])=>id===svMaster.dataset.svMasterView)?.[0];
      if(!next)return;svPremiumView=next;render();
      $('#view [data-sv-master-view][aria-pressed="true"]')?.focus({preventScroll:true});
      return;
    }
    const svAction=e.target.closest('[data-sv-master-action]');
    if(svAction){
      const mode=svAction.dataset.svMasterAction;
      if(!hybridProjection||!Hybrid?.active()||Hybrid.status?.().diverged||
         !['transfer','deposit','withdraw'].includes(mode)||(mode==='withdraw'&&Hybrid.role!=='candidat'))return;
      return h2Movement(mode);
    }
    const svv = e.target.closest('[data-validate-saving]'); if (svv) { const k = svv.dataset.validateSaving; if (svStatus(k).status === 'future') { toast('Mois à venir : pas encore de validation.'); return; } return savingsValidateSheet(k); }
    const svy = e.target.closest('[data-sv-year]'); if (svy) { svYear = (svYear || year) + (+svy.dataset.svYear); render(); return; }
    const svFlow = e.target.closest('[data-sv-flow]'); if(svFlow) { svFlowMode=svFlow.dataset.svFlow; render(); $('#view [data-sv-flow][aria-pressed=true]')?.focus({preventScroll:true}); return; }
    if (e.target.closest('[data-rc4-reserve-preview]')) return rc4ReservePreview();
    const goalPreview = e.target.closest('[data-a31-goal-preview]');
    if (goalPreview) return a31GoalsPreview(goalPreview.dataset.a31GoalPreview);
    if (e.target.closest('[data-a31-saving-preview]')) return savingsCatchupSheet();
    const svm = e.target.closest('[data-sv-mode]'); if (svm) { svChartMode = svm.dataset.svMode; render(); return; }
    if (e.target.closest('[data-sv-regularity]')) return savingsRegularitySheet();
    if (e.target.closest('[data-sv-catchup]')) return savingsCatchupSheet();
    if (!hybridProjection && e.target.closest('[data-sv-legacy-catchup]')) return legacySavingsCatchupSheet();
    const svmo = e.target.closest('[data-sv-mo]'); if (svmo) {
      const row = savingsPresentation(Number(svmo.dataset.svMo.slice(0,4))).rows.find(r => r.key===svmo.dataset.svMo);
      if(!row)return;
      return openSheet(ML[row.month]+' '+row.key.slice(0,4), `<section class="card"><h2>Mon épargne du mois</h2><p>${row.planned===null?'Objectif non renseigné':eur(row.planned)+' prévus'} · ${row.observed?eur(row.realized)+' validés':'Versements non renseignés'}</p></section>`);
    }
    const svq = e.target.closest('[data-sv-quick]'); if (svq) { const inp = $('#savingsValidateForm [name=amount]'); if (inp) inp.value = svq.dataset.svQuick; $$('.sv-quick button').forEach(b => b.classList.toggle('on', b === svq)); return; }
    const svn = e.target.closest('[data-sv-nothing]'); if (svn) { const k = svn.dataset.svNothing; const m = monthObj(k); svApplyAllocation(k, {}); m.savings = { amount: 0, paid: true, date: today(), planned: svPlanned(k), alloc: {} }; saveBudget(); closeSheet(); render(); toast('Mois marqué : rien épargné'); return; }
    const svc = e.target.closest('[data-cancel-validation]'); if (svc) { const k = svc.dataset.cancelValidation; const m = budget.monthlyData[k]; if (m && m.savings) { svApplyAllocation(k, {}); const prev = { ...m.savings }; m.savings = { amount: 0, paid: false, date: '', planned: m.savings.planned }; saveBudget(); closeSheet(); render(); toast('Validation annulée', () => { svApplyAllocation(k, prev.alloc || {}); m.savings = prev; saveBudget(); render(); }); } return; }
    const svac = e.target.closest('[data-sv-apply-catchup]'); if (svac) { extra.savingsCatchup = { total: savingsEngine(svYear).retardNet, perMonth: num(svac.dataset.permonth), months: +svac.dataset.svApplyCatchup, startKey: svRealKey() }; saveExtra(); closeSheet(); render(); toast('Plan de rattrapage activé'); return; }
    if (e.target.closest('[data-sv-clear-catchup]')) { extra.savingsCatchup = null; saveExtra(); closeSheet(); render(); toast('Plan de rattrapage annulé'); return; }

    if (e.target.closest('[data-edit-month-saving]')) return savingsValidateSheet(key());
    if (e.target.closest('[data-edit-coverage-target]')) { const v = prompt('Objectif de couverture (en mois)', extra.coverageTargetMonths); if (v !== null && num(v) > 0) { extra.coverageTargetMonths = num(v); saveExtra(); render(); } return; }
    if (e.target.closest('[data-open-exchange]')) return exchangeForm();
    if (e.target.closest('[data-edit-strategy]')) return strategyForm();
    if (e.target.closest('[data-add-pocket]')) { const p = { id: uid('pk'), name: 'Nouvelle poche', emoji: '💶', balance: 0, monthlyTarget: 0 }; extra.pockets.push(p); saveExtra(); pocketForm(p.id); return; }
    if (e.target.closest('[data-open-transfer]')) return Hybrid?.active() ? h2Movement() : transferForm();
    const delBackup=e.target.closest('[data-delete-backup]');if(delBackup){if(confirm('Supprimer uniquement ce point historique ? Le budget actuel reste conservé. Exporte une copie si tu veux garder ce point.')){backups=backups.filter(b=>b.id!==delBackup.dataset.deleteBackup);saveBackups();render();}return;}
    if (e.target.closest('[data-make-backup]')) { snapshotNow('Sauvegarde manuelle', false); render(); return; }
    if (e.target.closest('[data-restore-backup]')) { const id = e.target.closest('[data-restore-backup]').dataset.restoreBackup; if (confirm('Restaurer cette sauvegarde ? Ton état actuel sera lui aussi sauvegardé avant.')) { if (restoreSnapshot(id)) afterCommit(()=>{alert('Sauvegarde restaurée.');location.reload();}); } return; }
    const anoe = e.target.closest('[data-an-open-exp]'); if (anoe) { const [y, mo] = anoe.dataset.anOpenExp.split('-').map(Number); year = y; month = mo - 1; saveBudget(); return txForm('expense', anoe.dataset.anOpenIdx); }
    const anp = e.target.closest('[data-an-period]'); if (anp) { anPeriod = anp.dataset.anPeriod; if (anPeriod === 'year' && anYear == null) anYear = year; anTip = null; render(); return; }
    const a2mode = e.target.closest('[data-an2-mode]'); if (a2mode) { anMode = +a2mode.dataset.an2Mode; render(); return; }
    const a2metric = e.target.closest('[data-an2-metric]'); if (a2metric) { anMetric = ['Dépenses','Revenus','Différence'][+a2metric.dataset.an2Metric]; render(); return; }
    const a2mgo = e.target.closest('[data-an2-metric-go]'); if (a2mgo) { anMetric = a2mgo.dataset.an2MetricGo; document.getElementById('an2-evolution')?.scrollIntoView({behavior:'smooth',block:'start'}); render(); return; }
    const a2range = e.target.closest('[data-an2-range]'); if (a2range) { anRange = [1,6,12][+a2range.dataset.an2Range]; render(); return; }
    const a2cat = e.target.closest('[data-an2-cat]'); if (a2cat) { anDetailCats = +a2cat.dataset.an2Cat === 1; render(); return; }
    const any = e.target.closest('[data-an-year]'); if (any) { anYear = (anYear || year) + (+any.dataset.anYear); render(); return; }
    const ant = e.target.closest('[data-an-toggle]'); if (ant) { const k = ant.dataset.anToggle; anHidden[k] = !anHidden[k]; render(); return; }
    const anpt = e.target.closest('[data-an-pt]'); if (anpt) { const E = analysisEngine(anPeriod); const pts = anChartPoints(E); const i = +anpt.dataset.anPt; if (anTip === i && pts[i] && pts[i].key && pts[i].has !== false && anPeriod !== 'month') { return anMonthSheet(pts[i].key); } anTip = i; render(); return; }
    const anc = e.target.closest('[data-an-cat]'); if (anc) return anCategorySheet(anc.dataset.anCat);
    const anm = e.target.closest('[data-an-month]'); if (anm) return anMonthSheet(anm.dataset.anMonth);
    const angm = e.target.closest('[data-an-goto-month]'); if (angm) { const [y, mo] = angm.dataset.anGotoMonth.split('-').map(Number); year = y; month = mo - 1; saveBudget(); closeSheet(); page = 'analysis'; render(); return; }
    if (e.target.closest('[data-an-help]')) return openSheet('Comment lire l\'Analyse', `<div class="insight" style="margin-bottom:10px"><b style="color:var(--an-green)">Revenus</b> = argent réellement reçu (coché).</div><div class="insight" style="margin-bottom:10px"><b style="color:var(--an-red)">Dépenses</b> = argent réellement payé (coché).</div><div class="insight" style="margin-bottom:10px"><b style="color:var(--an-blue)">Conservé</b> = revenus reçus − dépenses payées.</div><div class="insight"><b>Taux de conservation</b> = conservé ÷ revenus reçus. L'analyse utilise le <b>réel</b>, jamais le prévu, et n'invente aucun mois manquant.</div>`);

    if (e.target.closest('[data-cat-detail]')) return categoryDetail(e.target.closest('[data-cat-detail]').dataset.catDetail);
    if (e.target.closest('[data-whatif-remove]')) return whatIfRemoveSheet(e.target.closest('[data-whatif-remove]').dataset.whatifRemove);
    const back = e.target.closest('[data-back-to-tx]'); if (back) return txForm(back.dataset.backToTx, back.dataset.index);

    const pv = e.target.closest('[data-plan-view]'); if (pv) { planView = pv.dataset.planView; render(); return; }
    const pf = e.target.closest('[data-plan-filter]'); if (pf) { planFilter = pf.dataset.planFilter; render(); return; }
    if (e.target.closest('[data-plan-today]')) { const t = new Date(); year = t.getFullYear(); month = t.getMonth(); planDay = t.getDate(); if(!hybridReadOnly)saveBudget(); render(); return; }
    const pc = e.target.closest('[data-plan-cursor]'); if (pc) { const [Y, M, D] = pc.dataset.planCursor.split('-').map(Number); year = Y; month = M - 1; planDay = D; planView = 'day'; if(!hybridReadOnly)saveBudget(); render(); return; }
    const ps = e.target.closest('[data-plan-shift]'); if (ps) { const dir = +ps.dataset.planShift; if (planView === 'month') { month += dir; if (month < 0) { month = 11; year--; } if (month > 11) { month = 0; year++; } planDay = 1; } else { const step = planView === 'week' ? 7 : 1; const dt = new Date(year, month, (planDay || 1) + dir * step); year = dt.getFullYear(); month = dt.getMonth(); planDay = dt.getDate(); } if(!hybridReadOnly)saveBudget(); render(); return; }
    const pg = e.target.closest('[data-plan-goto]'); if (pg) { const [Y, M] = pg.dataset.planGoto.split('-').map(Number); year = Y; month = M - 1; planDay = 1; planView = 'month'; saveBudget(); closeSheet(); render(); return; }
    const pdd = e.target.closest('[data-plan-day-detail]'); if (pdd) return dayDetails(+pdd.dataset.planDayDetail);
    const aev = e.target.closest('[data-add-event]'); if (aev) { if (aev.dataset.date) { const [Y, M, D] = aev.dataset.date.split('-').map(Number); year = Y; month = M - 1; planDay = D; } return eventForm(); }
    const eev = e.target.closest('[data-edit-event]'); if (eev) return eventForm(eev.dataset.editEvent);
    const dev = e.target.closest('[data-delete-event]'); if (dev) { if (confirm('Supprimer cet événement ?')) { extra.events.splice(+dev.dataset.deleteEvent, 1); saveExtra(); syncCalendarExpenses(); closeSheet(); render(); toast('Événement supprimé · dépense liée retirée'); } return; }

    const dy = e.target.closest('[data-day]'); if (dy) return dayDetails(+dy.dataset.day);
    const et = e.target.closest('[data-edit-tx]'); if (et) return txForm(et.dataset.editTx, et.dataset.index);
    const eb = e.target.closest('[data-edit-birthday]'); if (eb) return birthdayForm(eb.dataset.editBirthday);
    const eg = e.target.closest('[data-edit-goal]'); if (eg) return goalForm(eg.dataset.editGoal);
    const ep = e.target.closest('[data-edit-pocket]'); if (ep) return pocketForm(ep.dataset.editPocket);
    const ex = e.target.closest('[data-edit-exchange]'); if (ex) return exchangeForm(ex.dataset.editExchange);

    const rf = e.target.closest('[data-range]'); if (rf) { planningRange = +rf.dataset.range; render(); return; }
    const sc = e.target.closest('[data-scenario]'); if (sc) { stratPreviewRate = +sc.dataset.scenario; render(); return; }
    const mt = e.target.closest('[data-metric]'); if (mt) { stratMetric = mt.dataset.metric; render(); return; }
    const pj = e.target.closest('[data-proj]'); if (pj) { stratProjScenario = pj.dataset.proj; render(); return; }
    const xp = e.target.closest('[data-explain]'); if (xp) {
      const texts = {
        bascule: 'Le point de bascule est le moment où le rendement annuel théorique de ton capital devient supérieur ou égal à ce que tu investis toi-même chaque année. À partir de là, ton capital « travaille » autant que toi.',
        accel: 'Le point d’accélération est atteint quand le rendement annuel de ton capital dépasse deux fois tes versements annuels : la croissance vient alors majoritairement du capital, plus de ton effort d’épargne.',
        liberte: 'Le taux de liberté financière compare les revenus théoriques de ton capital à tes dépenses annuelles réelles (calculées depuis Budget Orion). À 100%, ton capital couvrirait à lui seul ton train de vie.'
      };
      return openSheet('Explication', `<div class="insight">${texts[xp.dataset.explain] || ''}</div>`);
    }

    const f = e.target.closest('[data-filter]'); if (f) { txFilter = f.dataset.filter; render(); return; }
    const sh = e.target.closest('[data-shift]'); if (sh) { month += +sh.dataset.shift; if (month < 0) { month = 11; year--; } if (month > 11) { month = 0; year++; } if(!hybridReadOnly)saveBudget(); render(); return; }

    if (e.target.closest('[data-export]')) return exportData();
    if (e.target.closest('[data-import]')) return importData();
    if (e.target.closest('[data-h2-open-movement]')) return h2Movement();
    if (e.target.closest('[data-h2-activate]')){
      if(window.ORION_HYBRID_APP.read())return showHybridJournal();
      if(!confirm('Activer Budget Premium sur cet appareil ? R3 et HYBRID resteront séparés. Ferme les autres fenêtres ORION : une modification tardive de R3 suspendra les saisies HYBRID.'))return;
      return window.ORION_HYBRID_APP.migrate(lastDisk).then(()=>location.reload());
    }
    if(e.target.closest('[data-h4-reconcile]'))return h4Reconcile();
    if(e.target.closest('[data-h4-preview]'))return h4Preview();
    if(e.target.closest('[data-h4-confirm]')){
      if(!h4Plan||JSON.stringify(h4Choices())!==h4Plan.selected)throw Error('Les choix ont changé. Prévisualise à nouveau.');
      return Hybrid.reconcileCommit(h4Plan.token).then(()=>location.reload());
    }
    if(e.target.closest('[data-h4-archives]'))return h4Archives();
    const archiveLink=e.target.closest('[data-h4-archive]');
    if(archiveLink)return h4Download('orion-rapprochement-archive.json',Hybrid.archive(archiveLink.dataset.h4Archive));
    if(e.target.closest('[data-h3-legacy-archive]')){
      const data=Hybrid.legacyBackup();
      const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));
      const link=document.createElement('a');link.href=url;link.download='orion-r3-source-a-conserver.json';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),2000);
      return;
    }
    if (e.target.closest('[data-h2-backup]')){
      const data=window.ORION_HYBRID_APP.backup();
      const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));
      const link=document.createElement('a');link.href=url;link.download='orion-hybrid-v7.json';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),2000);
      return;
    }
    if (e.target.closest('[data-h2-restore]')){
      return openSheet('Restaurer HYBRID', '<form class="form" id="h2Restore"><p>Réservé à un profil navigateur vierge. Aucune sauvegarde existante n’est remplacée.</p><label>Fichier HYBRID v7<input type="file" name="file" accept=".json,application/json" required></label><button class="action">Restaurer</button></form>');
    }
    if (e.target.closest('[data-h4-reserves]')) return h4Reserves();
    const svJournal=e.target.closest('[data-hybrid-journal]'); if (svJournal) return showHybridJournal(svJournal.dataset.hybridJournal);
    if (e.target.closest('[data-open-recurring]')) return a31RecurringSheet();
    const inf = e.target.closest('[data-info]'); if (inf) return info(inf.dataset.info);
  }));

  $('#periodBtn').addEventListener('click', guard(() => {
    if(hybridReadOnly)return releasePeriodPicker(year);
    return openSheet('Choisir la période', `<form class="form" id="periodForm"><label>Mois<select name="month">${ML.map((x, i) => `<option value="${i}" ${i === month ? 'selected' : ''}>${x}</option>`).join('')}</select></label><label>Année<input name="year" type="number" min="1900" max="2200" value="${year}"></label><button class="action">Afficher</button></form>`);
  }));
  $('#sheetClose').onclick = closeSheet;
  $('#overlay').onclick = closeSheet;
  document.addEventListener('keydown', e => {
    const sheet = $('#sheet');
    if (!sheet.classList.contains('open')) return;
    if (e.key === 'Escape') { e.preventDefault(); closeSheet(); return; }
    if (e.key !== 'Tab') return;
    const all = [...sheet.querySelectorAll(sheetControlSelector)].filter(isSheetFocusable);
    const first = all[0], last = all[all.length - 1], active = document.activeElement;
    if (!all.includes(active) || (e.shiftKey ? active === first : active === last)) {
      e.preventDefault();
      ((e.shiftKey ? last : first) || $('#sheetClose')).focus({preventScroll:true});
    }
  });

  document.addEventListener('input', e => {
    if (e.target.id === 'whatifSavingsInput') { $('#whatifSavingsResult').innerHTML = whatIfSavingsText(num(e.target.value)); }
    if (e.target.id === 'stratWhatifSlider') {
      stratWhatIfDelta = num(e.target.value);
      const rate = stratPreviewRate != null ? stratPreviewRate : num(extra.strategy?.rate);
      $('#stratWhatifValue').textContent = eur(stratWhatIfDelta) + ' / mois';
      $('#whatifStratResult').innerHTML = whatIfStrategyBlock(stratWhatIfDelta, strategyCalc(rate));
    }
    if (e.target.id === 'txSearch') { txQuery = e.target.value; renderTransactions(); return; }
  });

  document.addEventListener('submit', guard(async e => {
    if(e.target.id==='h4Reserve'){
      e.preventDefault();
      const f=new FormData(e.target);
      const [kind,targetId,date]=JSON.parse(f.get('target'));
      const m=/^(\d+)(?:\.(\d{1,2}))?$/.exec(String(f.get('amount')||''));
      const cents=m ? Number(m[1])*100+Number((m[2]||'').padEnd(2,'0')) : NaN;
      if(!Number.isSafeInteger(cents))throw Error('Montant invalide.');
      await Hybrid.reserve({kind,targetId,date,pocketId:f.get('pocketId'),cents},Number(e.target.dataset.revision));
      location.reload();return;
    }
    if(e.target.id==='h2Move'){ e.preventDefault();return h2Save(e.target,new FormData(e.target));}
    if(e.target.id==='h2Restore'){
      e.preventDefault();
      const file=new FormData(e.target).get('file');
      if(!file?.size || file.size>10*1024*1024)throw Error('Fichier absent ou trop volumineux.');
      await window.ORION_HYBRID_APP.restore(await file.text());
      location.reload();return;
    }
    e.preventDefault();
    const fd = new FormData(e.target);
    if(e.target.id==='rc4ReleaseForm'){
      const chosen=String(fd.get('destination')??'');
      const option=/^\d+$/.test(chosen)?releasePlan?.options[Number(chosen)]:null;
      if(fd.get('confirmed')!=='on'||!option)throw Error('Confirme la destination et le montant du plan.');
      const amountCents=rc2Money(fd.get('amount'));
      if(!confirm('Confirmer '+eur(amountCents/100)+'/mois pour « '+option.name+' », sans mouvement d’argent ?'))return;
      return h3NativeWrite({kind:'rc4-release-plan',creditId:e.target.dataset.credit,destination:option.kind,targetId:option.targetId,amountCents});
    }
    if(e.target.id==='rc2CreditNew')return h3NativeWrite({kind:'rc-credit-new',name:String(fd.get('name')).trim(),amountCents:rc2Money(fd.get('amount')),date:fd.get('date'),count:Number(fd.get('count'))});
    if(['rc2CreditPay','rc2CreditReverse'].includes(e.target.id)){
      const reversing=e.target.id==='rc2CreditReverse';
      const event={kind:reversing?'reversal':'payment',id:crypto.randomUUID(),date:fd.get('date'),bankRef:fd.get('bank').trim(),lenderRef:fd.get('lender').trim()};
      if(reversing)event.of=fd.get('of');
      else{
       if(fd.get('confirmed')!=='on')throw Error('Confirme le débit et l’imputation.');
       event.mode=fd.get('mode');event.cashCents=rc2Money(fd.get('cash'));event.feeCents=rc2Money(fd.get('fees'));event.interestCents=rc2Money(fd.get('interest'));
       event.allocations=[...fd].filter(([k,v])=>k.startsWith('alloc:')&&v!==''&&Number(v)>0).map(([k,v])=>({dueId:k.slice(6),cents:rc2Money(v)}));
      }
      if(!confirm(reversing?'Confirmer le retour intégral des fonds ? Les échéances imputées redeviendront dues.':'Enregistrer ce débit et l’imputation indiquée ?'))return;
      return h3NativeWrite({kind:'rc-credit-post',id:e.target.dataset.credit,event});
    }
    if(e.target.id==='openingForm' && hybridProjection){
      const raw=String(fd.get('amount')??'');
      const match=/^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(raw);
      const n=match ? (match[1]?-1:1)*(Number(match[2])*100+Number((match[3]||'').padEnd(2,'0'))) : NaN;
      if(!Number.isSafeInteger(n))throw Error('Saisis un solde avec deux décimales au maximum.');
      return h3NativeWrite({kind:'opening',month:key(),amountCents:n});
    }
    if(e.target.id==='openingForm'){const amount=Number(fd.get('amount'));if(!Number.isFinite(amount))throw Error('Solde de départ invalide.');monthObj().meta={...monthObj().meta,openingBalance:Core.money(amount),balanceConfirmed:true};saveBudget();closeSheet();render();return;}
    if(e.target.id==='a33BirthdayReserve') return a33BirthdayPreview(fd);
    if(e.target.id==='a31RepaymentForm') return a31RepaymentPreview(e.target,fd);
    if(e.target.id==='rc2Series'){
      const ending=e.target.dataset.ending==='yes', a={kind:ending?'rc-series-end':'rc-series-edit',id:e.target.dataset.series,from:fd.get('from')};
      if(!ending)Object.assign(a,{name:fd.get('name'),amountCents:rc2Money(fd.get('amount')),cat:fd.get('cat'),dueDay:Number(fd.get('day'))});
      if(!confirm(ending?'Arrêter seulement les échéances futures à partir du mois choisi ?':'Créer la suite de cette série à partir du mois choisi sans modifier le passé ?'))return;
      return h3NativeWrite(a);
    }
    if(e.target.id==='categoryForm'&&hybridProjection)return h3NativeWrite({kind:'rc-category-add',name:fd.get('name')});
    if(e.target.id==='a32RenameCategory'&&hybridProjection)return h3NativeWrite({kind:'rc-category-rename',id:fd.get('categoryId'),name:fd.get('name')});
    if(['rcRecurring','rcRecurringPlan'].includes(e.target.id)){
      const a={kind:fd.get('kind'),id:fd.get('ruleId'),from:fd.get('from')}, until=fd.get('until');
      if(a.kind==='rc-pause'&&until)a.until=until;
      if(a.kind==='rc-resume')a.pauseFrom=fd.get('pauseFrom');
      return h3NativeWrite(a);
    }
    if(e.target.id==='rcCarry')return h3NativeWrite({kind:'rc-carry',id:fd.get('categoryId'),source:fd.get('source'),from:fd.get('from')});
    if(e.target.id==='envelopesForm' && hybridProjection){
      const items=[], ids=new Set();
      for(const [id,value] of fd){
        if(!Object.hasOwn(CATS,id)||!RcRules.selectable(id,extra)||ids.has(id))throw Error('Catégorie non modifiable.');
        ids.add(id);
        const m=/^(\d+)(?:\.(\d{1,2}))?$/.exec(value);
        if(value!==''&&!m)throw Error('Limite invalide.');
        items.push({id,cents:value===''?null:Number(m[1])*100+Number((m[2]||'').padEnd(2,'0'))});
      }
      return h3NativeWrite({kind:'rc-limits',month:key(),items});
    }
    if(e.target.id==='envelopesForm'){
      const m=budget.monthlyData[key()]||{income:[],expenses:[],savings:{paid:false,amount:0,date:''},meta:{generated:true}};
      const limits={...(m.meta?.categoryBudgets||{})};
      for(const [k,v]of fd.entries()){
        if(!Object.hasOwn(CATS,k))throw Error('Catégorie invalide.');
        if(v===''){delete limits[k];continue;}
        if(!Number.isFinite(+v)||+v<0||!Number.isSafeInteger(Core.cents(+v)))throw Error('Limite de catégorie invalide.');
        limits[k]=Core.money(v);
      }
      m.meta={...m.meta,categoryBudgets:limits};budget.monthlyData[key()]=m;saveBudget();closeSheet();render();return;
    }
    if(e.target.id==='a32CopyLimits'){
      const sourceMonth=key(), next=fd.get('destination');
      const cutoff=sourceMonth>svRealKey()?sourceMonth:svRealKey();
      if(fd.get('sourceMonth')!==sourceMonth||!Array.from({length:12},(_,i)=>monthKeyAdd(cutoff,i+1)).includes(next))throw Error('Mois source ou destination invalide. Aucune reconduction appliquée.');
      const source=budget.monthlyData[sourceMonth]?.meta?.categoryBudgets||{};
      const m=budget.monthlyData[next]||{income:[],expenses:[],savings:{paid:false,amount:0,date:''},meta:{generated:true}};
      const limits={...(m.meta?.categoryBudgets||{})};
      const selected=[...new Set(fd.getAll('category'))];
      if(!selected.length)return closeSheet();
      const clashes=selected.filter(id=>Object.hasOwn(CATS,id)&&Object.hasOwn(limits,id));
      if(clashes.length)throw Error('Limites déjà définies : '+clashes.map(id=>CATS[id]).join(', ')+'. Décoche ces catégories ou change de mois. Aucune limite copiée.');
      for(const id of selected){
        if(!Object.hasOwn(CATS,id)||!Object.hasOwn(source,id)||!Number.isFinite(source[id])||source[id]<0||!Number.isSafeInteger(Core.cents(source[id])))throw Error('Limites invalides. Aucune reconduction appliquée.');
        limits[id]=source[id];
      }
      m.meta={...m.meta,categoryBudgets:limits};budget.monthlyData[next]=m;saveBudget();closeSheet();render();return;
    }
    if(e.target.id==='a32Occurrence'){
      const matches=(budget.recurringTemplates||[]).filter(x=>x.id===fd.get('template'));
      const t=matches.length===1 ? matches[0] : null;
      const k=fd.get('period'), end=fd.get('until')||k, op=fd.get('operation');
      if(!t||num(t.installments)>0||t.freq==='once'||!['pause','resume'].includes(op))
        throw Error('Cette règle ne peut pas être modifiée ici.');
      const periods=a33OccurrencePeriods(t), subset=periods.filter(m=>m>=k&&m<=end);
      if(!periods.includes(k)||!periods.includes(end)||end<k||subset.some(m=>a33OccurrenceBusy(t,m)))
        throw Error('Choisis une période future sans opération déjà enregistrée. Aucun changement appliqué.');
      const skip=t.skipMonths||[];
      const updated=op==='pause'?[...skip,...subset.filter(m=>!skip.includes(m))]:skip.filter(m=>!subset.includes(m));
      if(updated.length!==skip.length){t.skipMonths=updated;saveBudget();}
      return a31RecurringSheet();
    }
    if(e.target.id==='a32RenameCategory'){
      const c=(extra.categories||[]).find(c=>c.id===fd.get('categoryId'));
      const name=String(fd.get('name')||'').trim();
      if(!c||Object.hasOwn(BASE_CATS,c.id)||!name||name.length>60||/[<>]/.test(name)||
        Object.entries(CATS).some(([id,n])=>id!==c.id&&String(n).toLocaleLowerCase()===name.toLocaleLowerCase()))throw Error('Nom de catégorie invalide ou déjà utilisé.');
      c.name=name;refreshCategories();saveExtra();return envelopesSheet();
    }
    if(e.target.id==='categoryForm'){const name=(fd.get('name')||'').trim();if(!name || /[<>]/.test(name))throw Error('Choisis un nom de catégorie sans balise HTML.');if(Object.values(CATS).some(n=>n.toLocaleLowerCase()===name.toLocaleLowerCase()))throw Error('Cette catégorie existe déjà.');extra.categories=extra.categories||[];extra.categories.push({id:uid('perso'),name});refreshCategories();saveExtra();envelopesSheet();return;}
    if (e.target.id === 'txForm') return hybridProjection ? h4CreateExpense(fd) : saveTx(fd);
    if (e.target.id === 'emojiFreeForm') { setExpenseEmoji(fd.get('etype'), fd.get('eidx'), (fd.get('emoji') || '').trim()); return; }
    if (e.target.id === 'reportForm') { reportExpenseTo(fd.get('idx'), fd.get('date')); return; }
    if (e.target.id === 'eventForm') { const i = fd.get('idx'); const o = { id: (i !== '' && extra.events[+i]?.id) || uid('ev'), name: (fd.get('name') || '').trim(), emoji: Core.validateIcon((fd.get('emoji') || '🎉').trim() || '🎉'), date: fd.get('date'), amount: num(fd.get('amount')), note: (fd.get('note') || '').trim() }; if (i === '') extra.events.push(o); else extra.events[+i] = o; saveExtra(); syncCalendarExpenses(); closeSheet(); render(); toast(o.amount > 0 ? 'Événement enregistré · dépense synchronisée' : 'Événement enregistré'); return; }
    if (e.target.id === 'strategyForm') {
      extra.strategy = {
        capital: Math.max(0, num(fd.get('capital'))),
        monthly: Math.max(0, num(fd.get('monthly'))),
        rate: Math.max(0, num(fd.get('rate'))),
        horizon: Math.max(5, Math.min(50, num(fd.get('horizon')) || 20)),
        scenarioRates: {
          prudent: Math.max(0, num(fd.get('rPrudent')) || 5),
          central: Math.max(0, num(fd.get('rCentral')) || 7),
          dynamique: Math.max(0, num(fd.get('rDynamique')) || 10)
        }
      };
      stratPreviewRate = null; saveExtra(); closeSheet(); page = 'strategy'; render(); return;
    }
    if (e.target.id === 'birthdayForm') { const i = fd.get('idx'); const prev = i !== '' ? extra.birthdays[+i] : null; const o = { id: prev?.id || uid('bd'), name: fd.get('name').trim(), emoji: Core.validateIcon((fd.get('emoji') || '🎂').trim() || '🎂'), birthDate: fd.get('birthDate'), budget: num(fd.get('budget')), reminder: num(fd.get('reminder')), note: fd.get('note') }; i === '' ? extra.birthdays.push(o) : extra.birthdays[+i] = o; saveExtra(); syncCalendarExpenses(); closeSheet(); render(); toast(o.budget > 0 ? 'Anniversaire enregistré · dépense synchronisée' : 'Anniversaire enregistré'); return; }
    if (e.target.id === 'goalForm') {
      const id = fd.get('itemId');
      const existing = id ? goals.find(x => x.id === id) : null;
      const linkedPocketId = fd.get('linkedPocketId') || '';
      const o = {
        id: id || uid('g'), n: fd.get('name').trim(), e: Core.validateIcon(fd.get('emoji') || '🎯'),
        target: num(fd.get('target')),
        current: linkedPocketId ? (existing ? num(existing.current) : 0) : num(fd.get('current')),
        targetDate: fd.get('targetDate') || '',
        contribution: linkedPocketId ? (existing ? num(existing.contribution) : 0) : num(fd.get('contribution')),
        linkedPocketId, cat: (fd.get('cat') || '').trim(), desc: (fd.get('desc') || '').trim(),
        primary: fd.get('primary') === 'on',
        priority: existing?.priority || 'mid', archived: existing?.archived || false, color: existing?.color || '',
        createdAt: existing?.createdAt || today()
      };
      if (o.primary) goals.forEach(g => { if (g.id !== o.id) g.primary = false; });
      if (existing) Object.assign(existing, o); else goals.push(o);
      saveGoals(); closeSheet(); render(); return;
    }
    if (e.target.id === 'pocketForm') {
      const id = fd.get('itemId'); const p = extra.pockets.find(x => x.id === id); if (!p) return;
      const checkedEmoji = Core.validateIcon(fd.get('emoji') || '💶');
      const wantsSecurity = fd.get('security') === 'on';
      if (wantsSecurity) extra.pockets.forEach(x => { x.security = x.id === id; }); else p.security = false;
      p.name = fd.get('name').trim(); p.emoji = checkedEmoji; p.balance = num(fd.get('balance')); p.monthlyTarget = num(fd.get('monthlyTarget'));
      saveExtra(); closeSheet(); render(); return;
    }
    if (e.target.id === 'transferForm') {
      const from = extra.pockets.find(p => p.id === fd.get('from')); const to = extra.pockets.find(p => p.id === fd.get('to')); const amount = Core.money(fd.get('amount'));
      if(from && amount>num(from.balance))throw Error('Le montant dépasse le solde de la poche source.');
      if (from && to && from !== to && amount > 0) { from.balance = num(from.balance) - amount; to.balance = num(to.balance) + amount; saveExtra(); }
      closeSheet(); render(); return;
    }
    if (e.target.id === 'savingsValidateForm') {
      const k = fd.get('key'); const m = monthObj(k);
      const amount = Math.max(0, num(fd.get('amount')));
      const pocketId = fd.get('pocket');
      const prev = m.savings ? { ...m.savings } : null;
      const alloc = pocketId ? { [pocketId]: amount } : {};
      svApplyAllocation(k, alloc); // idempotent : révoque l'ancienne affectation avant d'appliquer la nouvelle
      m.savings = { amount:Core.money(amount), paid:true, fromAccount:fd.get('fromAccount')==='on', date:fd.get('date')||today(), planned:svPlanned(k), alloc };
      saveBudget(); closeSheet(); render();
      toast(`Épargne de ${ML[+k.slice(5, 7) - 1].toLowerCase()} validée : ${eur(amount)}`, prev ? () => { svApplyAllocation(k, prev.alloc || {}); m.savings = prev; saveBudget(); render(); } : null);
      return;
    }
    if (e.target.id === 'monthlySavingForm') {
      const m=monthObj(),amount=Core.money(Math.max(0,num(fd.get('amount')))),paid=fd.get('paid')==='on',pid=fd.get('pocket'),alloc=paid&&pid?{[pid]:amount}:{};
      svApplyAllocation(key(),alloc);m.savings={amount,paid,fromAccount:fd.get('fromAccount')==='on',date:fd.get('date')||'',alloc};
      saveBudget();closeSheet();render();return;
    }
    if (e.target.id === 'exchangeForm') { const i = fd.get('idx'); const o = { name: fd.get('name').trim(), amount: num(fd.get('amount')), note: fd.get('note'), done: fd.get('done') === 'on' }; i === '' ? extra.exchanges.push(o) : extra.exchanges[+i] = o; saveExtra(); closeSheet(); render(); return; }
    if (e.target.id === 'periodForm') { if(!Number.isInteger(+fd.get('year'))||+fd.get('year')<1900||+fd.get('year')>2200)throw Error('Année invalide.'); month = +fd.get('month'); year = +fd.get('year'); if(!hybridReadOnly)saveBudget(); closeSheet(); render(); return; }
    if (e.target.id === 'importForm') {
      const f=fd.get('file');if(!f||!f.size)throw Error('Choisis un fichier de sauvegarde.');
      if(f.size>20*1024*1024)throw Error('Ce fichier dépasse 20 Mo. Aucune donnée remplacée.');
      let obj;try{obj=Core.validateExternalBackup(JSON.parse(await f.text()));}catch(error){throw Error(error.message.startsWith('Fichier incompatible')?error.message:'Fichier JSON invalide. Aucune donnée remplacée.');}
      const summary=obj.budget?`${Object.keys(Core.normalizeBudget(obj.budget).monthlyData).length} mois`:'données complémentaires';
      if(!confirm(`Importer ${summary} ? Une sauvegarde de l’état actuel sera conservée. Les données présentes dans le fichier remplaceront les rubriques correspondantes.`))return;
      applyImport(obj);closeSheet();render();afterCommit(()=>alert('Import terminé. Historique de sauvegardes conservé.'));return;
    }
  }));

  document.addEventListener('click', guard(e => {
    if (e.target.closest('[data-delete-tx]')) return deleteTx();
    if (e.target.closest('[data-delete-birthday]')) { const i = +new FormData($('#birthdayForm')).get('idx'); if (confirm('Supprimer cet anniversaire ?')) { extra.birthdays.splice(i, 1); saveExtra(); syncCalendarExpenses(); closeSheet(); render(); toast('Anniversaire supprimé · dépense liée retirée'); } return; }
    if (e.target.closest('[data-delete-goal]')) { const id = new FormData($('#goalForm')).get('itemId'); if (confirm('Supprimer cet objectif ?')) { goals = goals.filter(g => g.id !== id); saveGoals(); closeSheet(); render(); } return; }
    if (e.target.closest('[data-delete-pocket]')) { const id = new FormData($('#pocketForm')).get('itemId'); const p = extra.pockets.find(x => x.id === id); if(p && extra.pockets.length<2)throw Error('Conserve au moins une poche pour ne pas perdre son solde.'); if (p && confirm(`Supprimer la poche « ${p.name} » ? Son solde (${eur(p.balance)}) sera transféré vers la première poche restante.`)) { extra.pockets = extra.pockets.filter(x => x.id !== id); if (extra.pockets.length) extra.pockets[0].balance = Core.money(num(extra.pockets[0].balance) + num(p.balance)); const target=extra.pockets[0].id;Object.values(budget.monthlyData).forEach(m=>{if(m.savings?.alloc?.[id]!=null){m.savings.alloc[target]=Core.money(num(m.savings.alloc[target])+num(m.savings.alloc[id]));delete m.savings.alloc[id];}});goals.forEach(g=>{if(g.linkedPocketId===id)g.linkedPocketId=target;}); saveExtra(); closeSheet(); render(); } return; }
    if (e.target.closest('[data-delete-exchange]')) { const i = +new FormData($('#exchangeForm')).get('idx'); if (confirm('Supprimer cet échange ?')) { extra.exchanges.splice(i, 1); saveExtra(); closeSheet(); render(); } return; }
  }));

  document.addEventListener('change', guard(e => {
    if (e.target.id === 'mSel') { month = +e.target.value; if(!hybridReadOnly)saveBudget(); render(); }
    if (e.target.id === 'ySel') { year = +e.target.value; if(!hybridReadOnly)saveBudget(); render(); }
    if(e.target.matches('[data-rm-annual-year]')){const y=Number(e.target.value);if(Number.isInteger(y)&&y>=1900&&y<=+actualMonthKey().slice(0,4)){rmAnnualYear=y;render();}return;}
    if (e.target.closest('[data-an2-year]')) { anYear = +e.target.value; render(); return; }
    if (e.target.closest('[data-an2-compare]')) { anCompare = e.target.checked; render(); return; }  }));

  // Swipe tactile léger sur une ligne de dépense (raccourci ; toutes les actions
  // restent accessibles via la fiche). Gauche = payer/annuler, droite = reporter.
  let rowSwipe = null;
  document.addEventListener('touchstart', e => {
    rowSwipe = null;
    if (e.touches.length !== 1) return;
    const row = e.target.closest?.('.exp-row[data-swipe]'), t = e.touches[0];
    if (row) rowSwipe = {row, identifier:t.identifier, x:t.clientX, y:t.clientY};
  }, {passive:true});
  document.addEventListener('touchcancel', () => { rowSwipe = null; }, {passive:true});
  document.addEventListener('touchend', guard(e => {
    const swipe = rowSwipe; rowSwipe = null;
    if (!swipe?.row.isConnected || e.touches.length || e.changedTouches.length !== 1) return;
    const t = e.changedTouches[0], row = swipe.row;
    if (t.identifier !== swipe.identifier) return;
    const dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
    if (Math.abs(dx) < 55 || Math.abs(dy) > 40) return;
    const idx = row.dataset.swipe; const item = monthObj().expenses[+idx]; if (!item) return;
    if (dx < 0) { // gauche → payer / dépayer
      const iidx = +idx; item.paid = !item.paid; item.paidDate = item.paid ? today() : ''; const wp = item.paid; saveBudget(); render();
      toast(wp ? '✓ Marqué payé' : 'Repassé en prévu', () => { const it = monthObj().expenses[iidx]; if (it) { it.paid = !it.paid; it.paidDate = it.paid ? today() : ''; saveBudget(); render(); } });
    } else if (!item.paid) { reportSheet(idx); } // droite → reporter
  }), { passive: true });

  window.addEventListener('error', e => console.error('Budget Orion', e.error || e.message));

  // Persiste les identifiants/migrations additives (anniversaires, événements, alertes),
  // puis synchronise leurs éventuelles dépenses liées sans toucher aux historiques manuels.
  if (!hybridReadOnly) { saveExtra(); syncCalendarExpenses(); }
  Hybrid?.finishBoot();
  render();
  if (!hybridReadOnly) {
  window.ORION_REMINDER_STATE=()=> {
    const settings=clone(notificationSettings()),items=[];
    const start=new Date();start.setHours(0,0,0,0);const end=new Date(start);end.setDate(end.getDate()+60);
    for(let d=new Date(start.getFullYear(),start.getMonth(),1);d<=end;d=new Date(d.getFullYear(),d.getMonth()+1,1)){
      const k=`${d.getFullYear()}-${p2(d.getMonth()+1)}`,m=clone(budget.monthlyData[k]||{income:[],expenses:[]});
      (budget.recurringTemplates||[]).filter(t=>t.kind==='expense'&&occurrenceIndex(t,k)!=null).forEach(t=>{if(m.expenses.some(r=>r.templateId===t.id))return;const ov=t.overrides?.[k];m.expenses.push({name:ov?.name||t.name,templateId:t.id,paid:false,dueDate:k+'-'+p2(Math.min(num(ov?.dueDay??t.dueDay)||1,lastDayOfMonth(d.getFullYear(),d.getMonth())))});});
      desiredCalendarExpensesForMonth(k).forEach(r=>{if(!m.expenses.some(x=>x.sourceEventId===r.sourceEventId&&x.sourceOccurrenceDate===r.sourceOccurrenceDate))m.expenses.push(r);});
      m.expenses.filter(r=>!r.paid&&r.dueDate>=today()&&r.dueDate<=iso(end.getFullYear(),end.getMonth(),end.getDate())).forEach((r,i)=>items.push({id:(r.id||r.templateId||r.sourceEventId||r.name)+'|'+r.dueDate+'|'+i,date:r.dueDate}));
    }
    return {enabled:!!settings.enabled,leadDays:settings.leadDays,items};
  };
  // Les notifications navigateur sont vérifiées à l'ouverture et au retour dans l'app.
  setTimeout(() => maybeNotifyUpcomingExpenses(false), 900);
  window.addEventListener('focus', () => maybeNotifyUpcomingExpenses(false));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') maybeNotifyUpcomingExpenses(false); });
  }
  } catch(error) {
    console.error('Budget Orion : ouverture interrompue',error);
    const view=document.getElementById('view');view.replaceChildren();
    const box=document.createElement('section');box.className='card';
    const h=document.createElement('h2');h.textContent='Ouverture interrompue pour protéger tes données';
    const text=document.createElement('p');text.textContent='Le stockage est incompatible ou indisponible. Aucun budget vide ne sera enregistré à sa place. Exporte les données brutes et conserve-les avant toute intervention.';
    const btn=document.createElement('button');btn.className='action';btn.textContent='Exporter mes données brutes';btn.onclick=()=>{const data={};for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);data[k]=localStorage.getItem(k);}const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.download='orion-recuperation-brute.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);};
    box.append(h,text,btn);view.append(box);
  }
})();
