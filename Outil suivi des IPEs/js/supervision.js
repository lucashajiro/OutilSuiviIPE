// IPE Builder — suivi des IPE dans la supervision du back-office Smart Impulse.
// Script de contenu (manifest.json) des pages admin.smart-impulse.com/monitoring/breakdown_supervision/run/*.
// Il remplit l'emplacement #edith-ipe-slot que le script de supervision « Historique & KPIs » (Tampermonkey)
// place dans son panneau. L'attribut data-state de cet emplacement donne l'installation affichée et l'usage choisi
// (JSON) : un attribut du DOM est lisible depuis le script de contenu, contrairement aux objets de la page.
// Les IPE sont lus dans le stockage de l'extension ; les consommations et les facteurs viennent des API du
// back-office (mêmes données que le dashboard) ; les calculs sont ceux de l'application (stats.js, savings.js,
// ipe-model.js).
const IpeSupervision = (() => {
  'use strict';
  const SLOT_ID = 'edith-ipe-slot';
  const DAY = 86400000;
  const FONT = 'Roboto, Helvetica, Arial, sans-serif';
  const C = {
    brand: '#00B4B7', ref: '#00B4B7', expected: '#5731AC', band: 'rgba(87,49,172,0.13)', cum: '#212b36',
    save: '#5cb85c', over: '#d9534f', inBand: '#a09da8', text: '#424242', muted: '#8a8a8a', line: '#e0e0e0',
  };
  const N_SHOW = { semaine: 53, mois: 25 };                       // périodes affichées sur le graphique
  const MONTHS_FR = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // Langue du back-office (« Changer la langue » : <html lang="fr"> ou "en-gb")
  const EN = () => typeof document !== 'undefined' && /^en/i.test(document.documentElement.lang || '');
  const TR = {
    'Semaine du {d}': 'Week of {d}', 'n/d': 'n/a',
    'IPE au pas {g} : seuls les IPE hebdomadaires et mensuels sont suivis ici.': '{g} EnPI: only weekly and monthly EnPIs are monitored here.',
    'journalier': 'Daily', 'mensuel': 'monthly', 'hebdomadaire': 'weekly',
    'IPE exprimé en € ou en kgCO₂e : seuls les IPE en kWh et kWh/m² sont suivis ici.': 'EnPI in € or kgCO₂e: only EnPIs in kWh and kWh/m² are monitored here.',
    'IPE en kWh/m² sans surface enregistrée.': 'EnPI in kWh/m² without a saved surface area.',
    "Usage suivi non identifié (itemid) : recharger les données de l'IPE depuis le dashboard, puis l'enregistrer de nouveau.": 'Monitored end-use not identified (itemid): reload the EnPI data from the dashboard, then save it again.',
    'Facteur(s) absent(s) du back-office : {f}.': 'Factor(s) not available in the back-office: {f}.',
    'IPE incomplet (enregistré avec une ancienne version) : le réenregistrer.': 'Incomplete EnPI (saved with an older version): save it again.',
    'Suivi des IPE': 'EnPI monitoring', 'Ouvrir dans IPE Builder': 'Open in IPE Builder', "Ouverture d'IPE Builder…": 'Opening IPE Builder…',
    'Aucun IPE enregistré pour cette installation dans IPE Builder.': 'No EnPI saved for this installation in IPE Builder.',
    ' {n} IPE de ce site ne sont pas encore rattachés à une installation : charger leurs données depuis le dashboard dans IPE Builder pour les rattacher.': ' {n} EnPI(s) of this site are not linked to an installation yet: load their data from the dashboard into IPE Builder to link them.',
    '{n} IPE sur cette installation · IPE Builder': '{n} EnPI(s) on this installation · IPE Builder',
    'Aucun IPE sur « {c} ».': 'No EnPI on “{c}”.', 'Chargement…': 'Loading…',
    'Impossible de charger les données : {e}': 'Unable to load the data: {e}',
    'Pas {g} · référence {ref} · R² {r2} · CV(RMSE) {cv} · {n} périodes': '{G} step · baseline {ref} · R² {r2} · CV(RMSE) {cv} · {n} periods',
    'DJU base {t} °C': 'degree days base {t} °C',
    'Dernier mois': 'Last month', '3 derniers mois': 'Last 3 months', '12 derniers mois': 'Last 12 months',
    'Dernière semaine': 'Last week', '4 dernières semaines': 'Last 4 weeks', '52 dernières semaines': 'Last 52 weeks',
    'Depuis la fin de la référence': 'Since the end of the baseline',
    'Surconsommation': 'Overconsumption', 'Économie': 'Savings', "Dans l'incertitude": 'Within uncertainty',
    ' · recoupe la référence': ' · overlaps the baseline',
    '{n} période(s) hors domaine du modèle non comptée(s)': '{n} period(s) outside the model domain not counted',
    'Période': 'Period', 'Réel': 'Actual', 'Attendu': 'Expected', 'Écart réel − attendu': 'Deviation actual − expected', 'Incertitude 95 %': '95 % uncertainty',
    '{n} période(s) avec un facteur hors de la plage de la référence : extrapolation, à interpréter avec prudence.': '{n} period(s) with a factor outside the baseline range: extrapolation, interpret with caution.',
    '{n} période(s) sans valeur attendue (facteur manquant ou hors domaine du modèle).': '{n} period(s) without an expected value (missing factor or outside the model domain).',
    'Écart significatif quand il dépasse 2 erreurs types de la consommation attendue (IPMVP). Barres en clair : période incomplète. Bande : intervalle de prédiction à 95 % de chaque période.': 'A deviation is significant when it exceeds 2 standard errors of the expected consumption (IPMVP). Light bars: incomplete period. Band: 95 % prediction interval of each period.',
    'Réel · référence': 'Actual · baseline', 'Réel · référence (exclu)': 'Actual · baseline (excluded)', "Réel · dans l'intervalle": 'Actual · within the interval',
    "Réel · au-dessus de l'intervalle": 'Actual · above the interval', "Réel · en dessous de l'intervalle": 'Actual · below the interval',
    'Intervalle de prédiction 95 %': '95 % prediction interval', 'Attendu (IPE)': 'Expected (EnPI)',
    ' (référence)': ' (baseline)', ' (incomplète)': ' (incomplete)', 'Attendu : {v}': 'Expected: {v}', 'Réel : {v}': 'Actual: {v}',
    // Facteurs (clés enregistrées en français dans les IPE)
    'DJU chauffage': 'HDD', 'DJU climatisation': 'CDD', 'Température moyenne extérieure': 'Average outdoor temperature',
    'Jours ouvrés': 'Working days', 'Jours non ouvrés': 'Non-working days', 'Jours de relance': 'Restart days', "Heures d'ouverture": 'Opening hours', 'Jours calendaires': 'Calendar days',
    'jour ouvré': 'working day', 'jour non ouvré': 'non-working day', 'jour de relance': 'restart day',
  };
  const T = (fr, v = {}) => ((EN() && TR[fr]) || fr).replace(/\{(\w+)\}/g, (_, k) => (v[k] ?? `{${k}}`));
  const UNIT_LABEL = { kWh: 'kWh', kWh_m2: 'kWh/m²' };
  const DEFAULT_SCHEDULE = [0, 1, 2, 3, 4, 5, 6].map(d => (d >= 1 && d <= 5 ? { open: true, from: '08:00', to: '19:00' } : { open: false, from: '', to: '' }));

  // ---------- Utilitaires ----------
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad2 = n => String(n).padStart(2, '0');
  const dayFromYMD = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / DAY);
  const ymdFromDay = n => { const d = new Date(n * DAY); return [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()]; };
  const isoDay = n => { const [y, m, d] = ymdFromDay(n); return `${y}-${pad2(m)}-${pad2(d)}`; };
  const dayIso = s => dayFromYMD(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10));
  const weekday = n => (n + 3) % 7;                                  // lundi = 0
  const fmtDay = n => { const [, m, d] = ymdFromDay(n); return `${pad2(d)}/${pad2(m)}`; };
  const fmtDayY = n => { const [y, m, d] = ymdFromDay(n); return `${pad2(d)}/${pad2(m)}/${y}`; };
  const monthLabel = n => { const [y, m] = ymdFromDay(n); return `${(EN() ? MONTHS_EN : MONTHS_FR)[m - 1]} ${String(y).slice(2)}`; };
  const periodLabel = (n, gran) => (gran === 'mois' ? monthLabel(n) : fmtDay(n));
  const periodTitle = (n, gran) => (gran === 'mois' ? monthLabel(n) : T('Semaine du {d}', { d: fmtDayY(n) }));
  const addMonths = (n, k) => { const [y, m] = ymdFromDay(n); const t = y * 12 + m - 1 + k; return dayFromYMD(Math.floor(t / 12), t % 12 + 1, 1); };
  const nextPeriod = (n, gran) => (gran === 'mois' ? addMonths(n, 1) : n + 7);
  const frNum = (x, d) => x.toLocaleString(EN() ? 'en-GB' : 'fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
  function fmtVal(v, unit, signed = false) {
    if (v == null || !isFinite(v)) return T('n/d');
    const sg = signed && v > 0 ? '+' : '';
    if (unit !== 'kWh') return sg + frNum(v, Math.abs(v) >= 100 ? 1 : 2) + ' ' + UNIT_LABEL[unit];
    const a = Math.abs(v);
    if (a >= 1e6) return sg + frNum(v / 1e6, 2) + ' GWh';
    if (a >= 1e3) return sg + frNum(v / 1e3, a >= 1e4 ? 1 : 2) + ' MWh';
    return sg + frNum(v, a >= 100 ? 0 : 1) + ' kWh';
  }
  const fmtPct = (v, signed = true) => (v == null || !isFinite(v) ? T('n/d') : (signed && v > 0 ? '+' : '') + frNum(v * 100, 1) + ' %');

  // Jour local (fuseau de l'installation) d'un horodatage UTC
  function makeLocalizer(tz) {
    const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' });
    return ts => { const p = {}; f.formatToParts(new Date(ts)).forEach(x => { p[x.type] = x.value; }); return dayFromYMD(+p.year, +p.month, +p.day); };
  }

  async function getJSON(url) {
    const r = await fetch(url, { credentials: 'same-origin' });
    if (!r.ok) throw new Error(`${r.status} sur ${url.split('?')[0]}`);
    return r.json();
  }
  const apiRange = (a, b) => `date_start=${encodeURIComponent(isoDay(a) + ' 00:00:00')}&date_end=${encodeURIComponent(isoDay(b) + ' 00:00:00')}`;
  const asList = x => (Array.isArray(x) ? x : []);
  const points = s => (s && Array.isArray(s.data) ? s.data : []).filter(p => Array.isArray(p) && p[1] != null);

  // ---------- Facteurs disponibles dans le back-office ----------
  const isTemp = k => /temp[ée]rature/i.test(k);
  const supported = k => IpeModel.DERIVED.includes(k) || k === 'DJU chauffage' || k === 'DJU climatisation' || isTemp(k);

  // ---------- Données de l'installation (mises en cache par pas et par période) ----------
  const cache = new Map();
  function loadData(inst, gran, from, to) {
    const key = `${inst.uuid}|${gran}|${from}|${to}`;
    if (!cache.has(key)) {
      const p = fetchData(inst, gran, from, to);
      p.catch(() => cache.delete(key));
      cache.set(key, p);
    }
    return cache.get(key);
  }
  async function fetchData(inst, gran, from, to) {
    const loc = makeLocalizer(inst.timezone);
    const U = inst.uuid, R = apiRange(from, to), iv = gran === 'mois' ? 'len1month' : 'len1week';
    const [energy, dd, temp] = await Promise.all([
      getJSON(`/api/dashboard/aggregation/energy_per_${gran === 'mois' ? 'month' : 'week'}/${U}?${R}`),
      getJSON(`/api/dashboard/temperature/degree-day/${U}?${R}&interval=${iv}`).catch(() => []),
      getJSON(`/api/dashboard/temperature/${U}?${R}&interval=${iv}`).catch(() => []),
    ]);
    // Clé d'une période : jour local de son début (1er du mois pour les mois)
    const keyOf = ts => { const d = loc(ts); if (gran !== 'mois') return d; const [y, m] = ymdFromDay(d); return dayFromYMD(y, m, 1); };
    const toMap = (s, f = v => v) => { const m = new Map(); points(s).forEach(p => m.set(keyOf(p[0]), f(p[1]))); return m; };
    const out = { energy: new Map(), hdd: new Map(), cdd: new Map(), temp: new Map() };
    asList(energy).filter(s => s && s.itemid != null && (s.type === 'stacked_element' || s.type === 'total'))
      .forEach(s => out.energy.set(s.type === 'total' ? -1 : s.itemid, toMap(s, v => v / 1000)));   // Wh -> kWh
    asList(dd).forEach(s => { if (s.type === 'hdd' || s.type === 'cdd') { out[s.type] = toMap(s); out.ddRef = s.reference_temperature; } });
    out.temp = toMap(asList(temp).find(s => s && s.type === 'temperature'));
    return out;
  }

  // ---------- Application d'un IPE aux données ----------
  // Renvoie { error } si l'IPE ne peut pas être suivi ici, sinon les périodes avec réel, attendu et intervalle.
  function evaluate(m, D, inst, now) {
    if (m.granularity !== 'semaine' && m.granularity !== 'mois') return { error: T('IPE au pas {g} : seuls les IPE hebdomadaires et mensuels sont suivis ici.', { g: m.granularity === 'jour' ? T('journalier') : m.granularity }) };
    const unit = m.unit || 'kWh';
    if (!UNIT_LABEL[unit]) return { error: T('IPE exprimé en € ou en kgCO₂e : seuls les IPE en kWh et kWh/m² sont suivis ici.') };
    const surface = m.site_params && m.site_params.surface;
    if (unit === 'kWh_m2' && !(surface > 0)) return { error: T('IPE en kWh/m² sans surface enregistrée.') };
    const ids = m.targetParts ? m.targetParts.map(p => p.itemId) : [m.targetItemId];
    if (ids.some(id => id == null)) return { error: T("Usage suivi non identifié (itemid) : recharger les données de l'IPE depuis le dashboard, puis l'enregistrer de nouveau.") };
    const tfs = m.transforms || {};
    const baseOf = f => (tfs[f] ? tfs[f].base : f);
    const missing = [...new Set([...m.factors.map(baseOf), m.nonZero ? baseOf(m.nonZero) : null].filter(k => k && !supported(k)))];
    if (missing.length) return { error: T('Facteur(s) absent(s) du back-office : {f}.', { f: missing.map(k => T(k)).join(', ') }) };
    if (!m.inv || !m.stats) return { error: T('IPE incomplet (enregistré avec une ancienne version) : le réenregistrer.') };

    const gran = m.granularity;
    const site = { country: 'FR', holidays: true, ...(m.site_params || {}) };
    if (!Array.isArray(site.schedule)) site.schedule = DEFAULT_SCHEDULE;
    const opts = IpeModel.calendarOptions(site);
    const excluded = new Set(m.excludedDates || []);
    const refA = dayIso(m.refFrom), refB = dayIso(m.refTo);
    const rmse = m.stats.rmse, tc = Stats.tCrit(m.df);
    const dataStart = inst.dateBeginMs ? makeLocalizer(inst.timezone)(inst.dateBeginMs) : -Infinity;
    const dd = (key, a) => {
      const other = key === 'hdd' ? 'cdd' : 'hdd';
      if (D[key].has(a)) return D[key].get(a);
      return D[other].has(a) ? 0 : null;                            // DJU absents d'un type, présents de l'autre : 0
    };
    const rows = [];
    for (let a = D.from; a < D.to; a = nextPeriod(a, gran)) {
      const date = isoDay(a);
      const values = { 'DJU chauffage': dd('hdd', a), 'DJU climatisation': dd('cdd', a), ...IpeModel.calendarValues(date, gran, opts) };
      const t = D.temp.get(a);
      const val = k => (isTemp(k) ? (t ?? null) : values[k]);
      const fvOf = f => (tfs[f] ? IpeModel.tfVal(tfs[f], val(tfs[f].base), tfs[f].s, { values }) : val(f));
      const fv = Object.fromEntries(m.factors.map(f => [f, fvOf(f)]));
      const inDomain = m.factors.every(f => fv[f] != null && isFinite(fv[f])) && (!m.nonZero || fvOf(m.nonZero) !== 0);
      const parts = ids.map(id => (D.energy.get(id) || new Map()).get(a));
      let reel = parts.every(v => v != null && isFinite(v)) ? parts.reduce((s, v) => s + v, 0) : null;
      if (reel != null && unit === 'kWh_m2') reel /= surface;
      const att = inDomain ? Stats.predict(m, fv) : null;
      const pi = inDomain ? tc * Stats.totalPredictionSE({ ...m, rmse }, [fv]) : null;
      const outOfRange = inDomain && m.factorRange
        ? Object.entries(m.factorRange).some(([k, [lo, hi]]) => { const v = val(k); return v != null && (v < lo - 1e-9 || v > hi + 1e-9); })
        : false;
      rows.push({
        a, date, reel, att, pi, fv: inDomain ? fv : null, outOfRange,
        inRef: a >= refA && a <= refB, refExcluded: excluded.has(date),
        incomplete: a < dataStart || nextPeriod(a, gran) > now,
      });
    }
    return { rows, unit, gran, ddRef: D.ddRef };
  }

  // Indicateurs sur une fenêtre de périodes (dans l'ordre)
  function summary(m, rows) {
    const pts = rows.filter(r => !r.incomplete && r.reel != null).map((r, i) => ({ i, date: r.date, reel: r.reel, fv: r.fv }));
    return Savings.compute(m, pts);
  }

  // ---------- Rendu ----------
  const state = { models: [], ctx: null, ipeId: null, catId: null, chart: null, seq: 0 };

  const forInstallation = uuid => state.models.filter(m => m.installationUuid === uuid);
  const targets = (m, id) => id != null && (m.targetItemId === id || (m.targetParts || []).some(p => p.itemId === id));

  // Titre de la section : lien vers IPE Builder (import de l'installation, onglet Suivi sur l'IPE affiché)
  function h4(title, sub) {
    return `<div style="display:flex;align-items:baseline;gap:8px;margin:26px 0 8px;padding-left:10px;border-left:3px solid ${C.brand};font-family:${FONT}">
      <a href="#" class="edith-ipe-open" title="${esc(T('Ouvrir dans IPE Builder'))}" style="font-size:16px;font-weight:500;color:#2f2a35;letter-spacing:.1px;text-decoration:none;border-bottom:1px dashed ${C.brand}">${esc(title)} <span style="color:${C.brand};font-size:14px">↗</span></a>
      <span style="font-size:13px;color:${C.muted}">${esc(sub)}</span></div>`;
  }
  function bindOpen(slot, m) {
    const a = slot.querySelector('.edith-ipe-open');
    if (!a) return;
    a.onclick = ev => {
      ev.preventDefault();
      if (!(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage)) return;
      const sub = a.nextElementSibling, old = sub ? sub.textContent : '';
      if (sub) sub.textContent = T("Ouverture d'IPE Builder…");
      chrome.runtime.sendMessage({ type: 'openIpe', modelId: m ? m.id : null, granularity: m ? m.granularity : null }, () => {
        void chrome.runtime.lastError;
        if (sub) sub.textContent = old;
      });
    };
  }
  const note = (text, color = C.muted) => `<div style="font-size:12.5px;color:${color};padding:4px 0 4px 13px;line-height:1.5">${text}</div>`;

  // Formule lisible d'un IPE
  function formula(m) {
    const tfs = m.transforms || {};
    const lab = f => {
      const t = tfs[f]; if (!t) return T(f);
      const dt = IpeModel.DAY_TYPES[t.kind];
      return dt ? `${T(t.base)} × [${T(dt.label)}]` : t.kind === 'seuil' ? `max(0, ${T(t.base)} − ${frNum(t.s, 1)})` : `${T(t.base)}²`;
    };
    // Mêmes arrondis que l'application (smartFmt)
    const num = v => { const a = Math.abs(v); return frNum(v, a >= 100 ? 1 : a >= 1 ? 3 : a >= 0.01 ? 5 : 7); };
    const coefs = m.coefs || [], terms = m.terms || (m.intercept ? ['Constante'] : []).concat(m.factors);
    if (!coefs.length) return `f(${m.factors.map(lab).join(', ')})`;
    return terms.map((name, i) => {
      const c = coefs[i];
      if (m.intercept && i === 0) return num(c);
      return `${i === 0 ? (c < 0 ? '−' : '') : (c < 0 ? ' − ' : ' + ')}${num(Math.abs(c))} × ${lab(name)}`;
    }).join('').replace(/^ + /, '');
  }

  async function render() {
    const slot = document.getElementById(SLOT_ID);
    if (!slot || !state.ctx) return;
    const seq = ++state.seq;
    const ctx = state.ctx, list = forInstallation(ctx.uuid);
    if (state.chart) { state.chart.destroy(); state.chart = null; }

    if (!list.length) {
      const sameSite = ctx.siteUuid ? state.models.filter(m => !m.installationUuid && m.siteUuid === ctx.siteUuid).length : 0;
      slot.innerHTML = h4(T('Suivi des IPE'), 'IPE Builder') + note(T('Aucun IPE enregistré pour cette installation dans IPE Builder.') +
        (sameSite ? T(' {n} IPE de ce site ne sont pas encore rattachés à une installation : charger leurs données depuis le dashboard dans IPE Builder pour les rattacher.', { n: sameSite }) : ''));
      bindOpen(slot, null);
      return;
    }
    // IPE affiché : celui choisi, sinon le premier qui suit l'usage sélectionné, sinon le premier
    let m = list.find(x => x.id === state.ipeId);
    if (!m) m = list.find(x => targets(x, ctx.catId)) || list[0];
    state.ipeId = m.id;

    const pills = list.map(x => {
      const on = x.id === m.id, col = x.color || C.brand;
      return `<button type="button" data-ipe="${esc(x.id)}" title="${esc(x.target)} = ${esc(formula(x))}" style="border:1px solid ${col};background:${on ? col : '#fff'};color:${on ? '#fff' : C.text};border-radius:14px;padding:3px 11px;font-size:12px;cursor:pointer;font-family:${FONT}">${esc(x.name)}</button>`;
    }).join('');
    const sub = T('{n} IPE sur cette installation · IPE Builder', { n: list.length });
    const head = h4(T('Suivi des IPE'), sub) + `<div class="edith-ipe-pills" style="display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px 13px">${pills}</div>`;
    const catHint = ctx.catId != null && !list.some(x => targets(x, ctx.catId)) && ctx.catLabel
      ? note(esc(T('Aucun IPE sur « {c} ».', { c: ctx.catLabel }))) : '';
    slot.innerHTML = head + catHint + `<div class="edith-ipe-body">${note(T('Chargement…'))}</div>`;
    bindOpen(slot, m);
    slot.querySelectorAll('[data-ipe]').forEach(b => { b.onclick = () => { state.ipeId = b.dataset.ipe; render(); }; });
    const body = slot.querySelector('.edith-ipe-body');

    try {
      const res = await compute(m, ctx);
      if (seq !== state.seq) return;
      if (res.error) { body.innerHTML = info(m) + note(esc(res.error), C.over); return; }
      body.innerHTML = info(m, res) + kpiTable(m, res) + `<div style="position:relative;height:280px;margin-top:10px"><canvas></canvas></div>` + notes(m, res);
      drawChart(body.querySelector('canvas'), m, res);
    } catch (e) {
      if (seq !== state.seq) return;
      body.innerHTML = note(esc(T('Impossible de charger les données : {e}', { e: e.message })), C.over);
      console.error('[IPE Builder supervision]', e);
    }
  }

  async function compute(m, ctx) {
    const gran = m.granularity;
    if (gran !== 'semaine' && gran !== 'mois') return evaluate(m, null, ctx, 0);
    const loc = makeLocalizer(ctx.timezone);
    const today = loc(Date.now());
    const cur = gran === 'mois' ? (() => { const [y, mo] = ymdFromDay(today); return dayFromYMD(y, mo, 1); })() : today - weekday(today);
    const nShow = N_SHOW[gran];
    const showFrom = gran === 'mois' ? addMonths(cur, -nShow) : cur - 7 * nShow;
    // Depuis le début de la référence (ou des périodes affichées) jusqu'à la période en cours, exclue
    const from = Math.min(dayIso(m.refFrom), showFrom);
    const D = await loadData(ctx, gran, from, cur);
    // Périodes chargées : jusqu'à la période en cours, exclue (une période qui finit après « cur » est incomplète)
    const res = evaluate(m, { ...D, from, to: cur }, ctx, cur);
    if (!res.error) { res.showFrom = showFrom; res.cur = cur; }
    return res;
  }

  function info(m, res) {
    const s = m.stats || {};
    const gran = m.granularity === 'mois' ? T('mensuel') : m.granularity === 'semaine' ? T('hebdomadaire') : m.granularity;
    const ref = `${periodLabel(dayIso(m.refFrom), m.granularity)} → ${periodLabel(dayIso(m.refTo), m.granularity)}`;
    const unit = UNIT_LABEL[m.unit || 'kWh'] || m.unit;
    return `<div style="font-size:12.5px;color:#616161;padding:0 0 6px 13px;line-height:1.6">
      <b style="color:${C.text}">${esc(T(m.target))}</b>${m.target.includes(`(${unit})`) ? '' : ` (${esc(unit)})`} = ${esc(formula(m))}<br>
      ${esc(T('Pas {g} · référence {ref} · R² {r2} · CV(RMSE) {cv} · {n} périodes', { g: gran, G: gran.charAt(0).toUpperCase() + gran.slice(1), ref, r2: s.r2 != null ? frNum(s.r2, 3) : T('n/d'), cv: s.cvrmse != null ? fmtPct(s.cvrmse, false) : T('n/d'), n: s.n ?? '?' }))}${res && res.ddRef != null && m.factors.some(f => /DJU/.test((m.transforms || {})[f]?.base || f)) ? ` · ${esc(T('DJU base {t} °C', { t: frNum(+res.ddRef, String(res.ddRef).includes('.') ? 1 : 0) }))}` : ''}</div>`;
  }

  function kpiTable(m, res) {
    const rows = res.rows.filter(r => !r.incomplete && r.reel != null);
    const last = k => rows.slice(-k);
    const refB = dayIso(m.refTo);
    const W = m.granularity === 'mois'
      ? [[T('Dernier mois'), last(1)], [T('3 derniers mois'), last(3)], [T('12 derniers mois'), last(12)]]
      : [[T('Dernière semaine'), last(1)], [T('4 dernières semaines'), last(4)], [T('52 dernières semaines'), last(52)]];
    const after = rows.filter(r => r.a > refB);
    if (after.length) W.push([T('Depuis la fin de la référence'), after]);
    const u = m.unit || 'kWh';
    const th = 'style="text-align:right;font-weight:normal;color:#757575;font-size:12px;padding:3px 6px;white-space:nowrap"';
    const td = (s, extra = '') => `<td style="text-align:right;padding:3px 6px;white-space:nowrap;${extra}">${s}</td>`;
    const body = W.map(([lab, win]) => {
      if (!win.length) return '';
      const r = summary(m, win);
      const span = win.length === 1 ? periodLabel(win[0].a, m.granularity) : `${periodLabel(win[0].a, m.granularity)} – ${periodLabel(win.at(-1).a, m.granularity)}`;
      const overlap = win.some(x => x.inRef);
      if (!r.n) return `<tr><td style="padding:3px 6px">${esc(lab)} <span style="color:${C.muted};font-size:11px">${esc(span)}</span></td>${td(T('n/d'), `color:${C.muted}`)}<td colspan="4"></td></tr>`;
      const verdict = r.significant ? (r.totE > 0 ? [T('Surconsommation'), C.over] : [T('Économie'), C.save]) : [T("Dans l'incertitude"), '#757575'];
      const col = r.significant ? verdict[1] : '#666';
      return `<tr style="border-top:1px solid #f0f0f0">
        <td style="padding:3px 6px">${esc(lab)} <span style="color:${C.muted};font-size:11px">${esc(span)}${overlap ? T(' · recoupe la référence') : ''}</span></td>
        ${td(fmtVal(r.totR, u))}${td(fmtVal(r.totA, u), 'color:#757575')}
        ${td(`<b>${fmtPct(r.totE / r.totA)}</b> <span style="font-size:11px">(${fmtVal(r.totE, u, true)})</span>`, `color:${col}`)}
        ${td(isFinite(r.u95) ? '± ' + fmtVal(r.u95, u) : T('n/d'), 'color:#757575')}
        ${td(`<span style="display:inline-block;border-radius:10px;padding:1px 8px;font-size:11.5px;background:${verdict[1]}1f;color:${verdict[1]}">${verdict[0]}</span>`)}
        </tr>${r.nOutDomain ? `<tr><td colspan="6" style="font-size:11px;color:${C.muted};padding:0 6px 3px">${esc(T('{n} période(s) hors domaine du modèle non comptée(s)', { n: r.nOutDomain }))}</td></tr>` : ''}`;
    }).join('');
    return `<table style="width:100%;border-collapse:collapse;font-size:13px;font-family:${FONT};color:${C.text}">
      <thead><tr style="border-bottom:1px solid ${C.line}"><th style="text-align:left;font-weight:normal;color:#757575;font-size:12px;padding:3px 6px">${T('Période')}</th>
      <th ${th}>${T('Réel')}</th><th ${th}>${T('Attendu')}</th><th ${th}>${T('Écart réel − attendu')}</th><th ${th}>${T('Incertitude 95 %')}</th><th ${th}></th></tr></thead>
      <tbody>${body}</tbody></table>`;
  }

  function notes(m, res) {
    const shown = res.rows.filter(r => r.a >= res.showFrom);
    const out = [];
    const nExt = shown.filter(r => r.outOfRange && !r.incomplete).length;
    if (nExt) out.push(T('{n} période(s) avec un facteur hors de la plage de la référence : extrapolation, à interpréter avec prudence.', { n: nExt }));
    const nMiss = shown.filter(r => !r.incomplete && r.reel != null && !r.fv).length;
    if (nMiss) out.push(T('{n} période(s) sans valeur attendue (facteur manquant ou hors domaine du modèle).', { n: nMiss }));
    out.push(T('Écart significatif quand il dépasse 2 erreurs types de la consommation attendue (IPMVP). Barres en clair : période incomplète. Bande : intervalle de prédiction à 95 % de chaque période.'));
    return `<div style="font-size:11px;color:#999;margin-top:6px;line-height:1.5">${out.map(esc).join('<br>')}</div>`;
  }

  function drawChart(canvas, m, res) {
    if (typeof Chart === 'undefined') return;
    const rows = res.rows.filter(r => r.a >= res.showFrom);
    const u = m.unit || 'kWh';
    // Couleur des barres du réel : référence, au-dessus / en dessous de l'intervalle de prédiction, dans l'intervalle
    const barKind = r => {
      if (r.inRef) return r.refExcluded ? 'refExcl' : 'ref';
      if (r.att != null && r.reel != null && r.pi != null) {
        if (r.reel > r.att + r.pi) return 'over';
        if (r.reel < r.att - r.pi) return 'save';
      }
      return 'inBand';
    };
    const KINDS = {
      ref: [T('Réel · référence'), C.ref], refExcl: [T('Réel · référence (exclu)'), '#d3dadf'], inBand: [T("Réel · dans l'intervalle"), C.inBand],
      over: [T("Réel · au-dessus de l'intervalle"), C.over], save: [T("Réel · en dessous de l'intervalle"), C.save],
    };
    const barColor = r => KINDS[barKind(r)][1];
    const present = new Set(rows.filter(r => r.reel != null).map(barKind));
    const alpha = (c, a) => { const x = /^#([0-9a-f]{6})$/i.exec(c); if (!x) return c; const n = parseInt(x[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
    const scale = u === 'kWh' ? (v => (Math.abs(v) >= 1e4 ? frNum(v / 1e3, 0) + ' MWh' : frNum(v, 0) + ' kWh')) : (v => frNum(v, 1));
    state.chart = new Chart(canvas, {
      data: {
        labels: rows.map(r => periodLabel(r.a, m.granularity)),
        datasets: [
          { type: 'line', label: 'Intervalle 95 % (haut)', data: rows.map(r => (r.att != null && r.pi != null ? r.att + r.pi : null)), borderWidth: 0, pointRadius: 0, fill: false, order: 4 },
          { type: 'line', label: T('Intervalle de prédiction 95 %'), data: rows.map(r => (r.att != null && r.pi != null ? r.att - r.pi : null)), borderWidth: 0, pointRadius: 0, backgroundColor: C.band, fill: '-1', order: 4 },
          { type: 'line', label: T('Attendu (IPE)'), data: rows.map(r => r.att), borderColor: C.expected, backgroundColor: C.expected, borderDash: [6, 4], borderWidth: 1.8, pointRadius: 1.5, tension: 0, order: 2 },
          { type: 'bar', label: T('Réel'), data: rows.map(r => r.reel), backgroundColor: rows.map(r => alpha(barColor(r), r.incomplete ? 0.35 : 0.85)), order: 3 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: 'index', intersect: false },
        font: { family: FONT },
        plugins: {
          legend: { position: 'top', align: 'end', labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { size: 11, family: FONT }, generateLabels: chart => {
            // Une entrée par couleur de barre présente, puis l'attendu et l'intervalle
            const base = Chart.defaults.plugins.legend.labels.generateLabels(chart);
            const hidden = !chart.isDatasetVisible(3);
            const real = Object.keys(KINDS).filter(k => present.has(k)).map(k => ({ text: KINDS[k][0], fillStyle: KINDS[k][1], strokeStyle: KINDS[k][1], lineWidth: 0, pointStyle: 'rect', hidden, datasetIndex: 3 }));
            return [...real, ...base.filter(l => l.datasetIndex === 2 || l.datasetIndex === 1)];
          } } },
          tooltip: {
            filter: it => it.datasetIndex >= 2,
            callbacks: {
              title: items => { const r = rows[items[0].dataIndex]; return periodTitle(r.a, m.granularity) + (r.inRef ? T(' (référence)') : '') + (r.incomplete ? T(' (incomplète)') : ''); },
              label: it => {
                const r = rows[it.dataIndex];
                if (it.datasetIndex === 2) return T('Attendu : {v}', { v: fmtVal(r.att, u) + (r.pi != null ? ` ± ${fmtVal(r.pi, u)}` : '') });
                if (it.datasetIndex === 3) return T('Réel : {v}', { v: fmtVal(r.reel, u) + (r.att != null && r.reel != null ? ` (${fmtPct((r.reel - r.att) / r.att)})` : '') });
                return null;
              },
            },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { autoSkip: true, maxRotation: 0, font: { size: 10.5, family: FONT }, color: '#9e9e9e' } },
          y: { beginAtZero: true, grid: { color: '#efefef' }, ticks: { font: { size: 10.5, family: FONT }, color: '#9e9e9e', callback: scale } },
        },
      },
    });
  }

  // ---------- Synchronisation avec le panneau de supervision ----------
  function readState() {
    const slot = document.getElementById(SLOT_ID);
    if (!slot || !slot.dataset.state) return null;
    try { return JSON.parse(slot.dataset.state); } catch { return null; }
  }
  let lastRaw = null, pending = false;
  function sync() {
    const slot = document.getElementById(SLOT_ID);
    const raw = slot ? slot.dataset.state || '' : '';
    // Emplacement recréé (vide) avec le même état : il faut le remplir de nouveau
    const emptied = slot && raw && !slot.firstElementChild;
    if (raw === lastRaw && !emptied) return;
    lastRaw = raw;
    const s = readState();
    if (!s || !s.uuid) return;
    const prev = state.ctx;
    const catId = s.selectedCategory ? s.selectedCategory.id : null;
    state.ctx = {
      uuid: s.uuid, siteUuid: s.siteUuid || null, timezone: s.timezone, dateBeginMs: s.dateBeginMs || null,
      catId, catLabel: s.selectedCategory ? s.selectedCategory.label : '',
    };
    // Nouvelle installation, ou nouvel usage choisi : IPE de cet usage
    if (!prev || prev.uuid !== s.uuid || prev.catId !== catId) {
      const list = forInstallation(s.uuid);
      const m = list.find(x => targets(x, catId));
      state.ipeId = m ? m.id : (prev && prev.uuid === s.uuid ? state.ipeId : null);
    }
    render();
  }
  function schedule() {
    if (pending) return;
    pending = true;
    setTimeout(() => { pending = false; sync(); }, 120);
  }

  async function loadModels() {
    const { models } = await chrome.storage.local.get('models');
    state.models = Array.isArray(models) ? models : [];
  }
  // Démarrage seulement dans la page, en script de contenu (hors navigateur : tests de evaluate et summary)
  if (typeof chrome !== 'undefined' && chrome.storage && typeof document !== 'undefined') (async function init() {
    await loadModels();
    new MutationObserver(muts => {
      if (muts.some(mu => mu.target.id === SLOT_ID || (mu.type === 'childList' && [...mu.addedNodes, ...mu.removedNodes].some(n => n.nodeType === 1 && (n.id === SLOT_ID || n.querySelector?.('#' + SLOT_ID)))))) schedule();
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state'] });
    chrome.storage.onChanged.addListener(async ch => {
      if (!ch.models) return;
      state.models = Array.isArray(ch.models.newValue) ? ch.models.newValue : [];
      if (state.ctx) render();
    });
    sync();
  })();

  return { evaluate, summary, fetchData, dayIso, isoDay };
})();

if (typeof module !== 'undefined') module.exports = IpeSupervision;
