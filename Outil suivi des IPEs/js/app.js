// IPE Builder — logique de l'interface
(() => {
  'use strict';
  // Langue : textes statiques de app.html traduits avant tout rendu ; t() pour les textes générés ici
  const t = I18n.t, tk = I18n.tk, FR = I18n.lang === 'fr';
  I18n.translateDom(document.body);
  const $ = id => document.getElementById(id);
  const DERIVED = IpeModel.DERIVED;
  const COLORS = ['#00B4B7', '#5731AC', '#FDAE61', '#B2DF8A', '#FB9A99', '#6BAED6', '#990033', '#8f8d96'];
  const HILITE = '#FDAE61', EXCL = '#c9d2d9', INCOMPLETE = '#eef1f4', IGNORED = '#e4e8eb';
  const SAVE = '#7BC622', OVER = '#DF5327', EXPECTED_LINE = '#5731AC';
  // Seuils ASHRAE Guideline 14 (mensuel) ; pour jour/semaine on applique les seuils horaires, plus tolérants
  const THRESH = { mois: { cv: 0.15, nmbe: 0.05 }, semaine: { cv: 0.30, nmbe: 0.10 }, jour: { cv: 0.30, nmbe: 0.10 } };
  const DAY_NAMES = FR ? ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi']
    : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
  const UNITS = {
    kWh: { label: 'kWh', need: [] },
    kWh_m2: { label: 'kWh/m²', need: ['surface'] },
    eur: { label: '€', need: ['cost'] },
    eur_m2: { label: '€/m²', need: ['cost', 'surface'] },
    co2: { label: 'kgCO₂e', need: ['co2'] },
    co2_m2: { label: 'kgCO₂e/m²', need: ['co2', 'surface'] },
  };

  const state = { ds: null, models: [], activeModelId: null, actions: [], activeActionId: null, fit: null, corrPts: null, settings: { crit: 'ipmvp' } };
  const charts = {};

  // ---------- Stockage (chrome.storage si extension, sinon localStorage pour les tests) ----------
  const hasChrome = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  const store = {
    get: k => hasChrome
      ? new Promise(r => chrome.storage.local.get(k, o => r(o[k])))
      : Promise.resolve((() => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } })()),
    set: (k, v) => hasChrome
      ? new Promise(r => chrome.storage.local.set({ [k]: v }, r))
      : Promise.resolve((() => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } })()),
  };
  const saveDs = () => store.set('ds', state.ds);
  const saveModels = () => Promise.all([store.set('models', state.models), store.set('activeModelId', state.activeModelId)]);
  const saveActions = () => Promise.all([store.set('actions', state.actions), store.set('activeActionId', state.activeActionId)]);
  let saveActionsTimer = 0;
  const saveActionsSoon = () => { clearTimeout(saveActionsTimer); saveActionsTimer = setTimeout(saveActions, 300); };

  // ---------- Formatage ----------
  const nf = d => new Intl.NumberFormat(I18n.locale, { minimumFractionDigits: d, maximumFractionDigits: d });
  const fmt = (v, d = 0) => (v == null || !isFinite(v)) ? '–' : nf(d).format(v);
  const PCT = FR ? ' %' : '%'; // espace avant % en français seulement
  const pct = (v, d = 1) => (v == null || !isFinite(v)) ? '–' : nf(d).format(v * 100) + PCT;
  // « libellé : valeur » (espace avant les deux-points en français seulement)
  const kv = (a, b) => `${a}${FR ? ' : ' : ': '}${b}`;
  const quote = s => (FR ? `« ${s} »` : `“${s}”`);
  const smartFmt = v => { const a = Math.abs(v); return fmt(v, a >= 100 ? 1 : a >= 1 ? 3 : a >= 0.01 ? 5 : 7); };
  const autoFmt = v => { if (Number.isInteger(v)) return fmt(v, 0); const a = Math.abs(v); return fmt(v, a >= 1000 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3); };
  const MONTHS = FR ? ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
    : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function periodLabel(iso, gran = state.ds?.granularity) {
    const [y, m, d] = iso.split('-');
    if (gran === 'mois') return `${MONTHS[+m - 1]} ${y}`;
    if (gran === 'semaine') return `${FR ? 'sem.' : 'wk'} ${d}/${m}/${y}`;
    return `${d}/${m}/${y}`;
  }
  // Pas de temps affiché (les codes 'mois', 'semaine', 'jour' restent internes)
  const granName = g => ({ mois: t('mois'), semaine: t('semaine'), jour: t('jour') }[g] || g);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function msg(el, text, kind = '') { const e = $(el); e.textContent = text; e.className = 'msg ' + kind; }
  const signed = v => (v > 0 ? '+' : '') + autoFmt(v);
  const kpi = (lab, v, c = '', tip = '') => `<div class="kpi ${c}" title="${esc(tip)}"><div class="v">${v}</div><div class="l">${lab}</div></div>`;

  // ---------- Site : horaires, jours fériés, facteurs de conversion ----------
  function defaultSite() {
    return {
      country: 'FR', holidays: true, surface: null, cost: [], co2: [], address: '',
      schedule: [0, 1, 2, 3, 4, 5, 6].map(d => (d >= 1 && d <= 5 ? { open: true, from: '08:00', to: '19:00' } : { open: false, from: '', to: '' })),
    };
  }
  // Horaires, jours fériés et facteurs non linéaires : js/ipe-model.js (communs avec la supervision du back-office)
  const { slotHours, DAY_TYPES, tfVal } = IpeModel;
  const valueAt = (list, date) => { let v = null; (list || []).forEach(e => { if (e.startDate <= date) v = e.number; }); return v; };
  function unitAvailable(u, site = state.ds?.site) {
    if (!site) return u === 'kWh';
    return UNITS[u].need.every(n => (n === 'surface' ? site.surface > 0 : (site[n] || []).length > 0));
  }
  function unitFactor(unit, date) {
    const s = state.ds.site; let f = 1;
    if (unit.endsWith('_m2')) f /= s.surface;
    if (unit.startsWith('eur')) f *= valueAt(s.cost, date) ?? NaN;
    if (unit.startsWith('co2')) f *= (valueAt(s.co2, date) ?? NaN) / 1000;
    return f;
  }

  // ---------- Données ----------
  const cols = type => state.ds ? state.ds.columns.filter(c => (type ? c.type === type : c.type !== 'ignore')).map(c => c.key) : [];
  const colType = k => state.ds.columns.find(c => c.key === k)?.type;
  const curUnit = () => state.ds?.unit || 'kWh';
  // Valeur d'une cellule, convertie dans l'unité choisie si c'est une consommation
  function val(r, k, unit = curUnit()) {
    const v = r.values[k];
    if (v == null || !isFinite(v)) return NaN;
    return colType(k) === 'conso' && unit !== 'kWh' ? v * unitFactor(unit, r.date) : v;
  }
  // Nom affiché d'une colonne : les clés restent en français dans les données, seul l'affichage est traduit
  function label(k, unit = curUnit()) {
    const name = colName(k);
    if (colType(k) !== 'conso' || unit === 'kWh') return name;
    const u = UNITS[unit].label;
    return /\(kWh\)/.test(name) ? name.replace('(kWh)', `(${u})`) : `${name} (${u})`;
  }
  const exclFor = y => new Set((state.ds.excl && state.ds.excl[y]) || []);
  const colOf = k => state.ds.columns.find(c => c.key === k);
  // Même installation Smart Impulse (un site peut en avoir plusieurs). À défaut d'uuid d'installation
  // (données ou IPE plus anciens) : même site, ou même nom pour un CSV. a : jeu de données, IPE ou action.
  function sameSource(a, b = state.ds) {
    if (!a || !b) return false;
    if (a.installationUuid && b.installationUuid) return a.installationUuid === b.installationUuid;
    return !!(a.siteUuid && a.siteUuid === b.siteUuid) || (a.site ?? a.name) === b.name;
  }
  // Colonne d'un autre import correspondant à pc : même nom, sinon même usage (itemid, indépendant de la langue),
  // sinon même série du graphique (simple position : seulement pour des données sans itemid, plus anciennes)
  function matchCol(pc, columns) {
    if (!pc) return null;
    return (pc.itemId != null && columns.find(c => c.itemId === pc.itemId))
      || columns.find(c => c.key === pc.key)
      || (pc.sid && pc.itemId == null && columns.find(c => c.sid === pc.sid))
      || null;
  }
  // Couleurs : celles du dashboard Smart Impulse quand elles sont connues
  function colorOf(k) {
    const c = colOf(k);
    if (c && c.color) return c.color;
    const i = state.ds.columns.findIndex(x => x.key === k);
    return COLORS[(i < 0 ? 0 : i) % COLORS.length];
  }
  function rgba(c, a) {
    let r, g, b, m;
    if ((m = /^#([0-9a-f]{6})$/i.exec(c))) { const n = parseInt(m[1], 16); r = n >> 16; g = (n >> 8) & 255; b = n & 255; }
    else if ((m = /rgba?\(([^)]+)\)/i.exec(c))) [r, g, b] = m[1].split(',').map(Number);
    else return c;
    return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;
  }

  function enrich() {
    const ds = state.ds;
    if (!ds.site) ds.site = defaultSite();
    if (ds.holidays === false) { ds.site.holidays = false; delete ds.holidays; } // ancien format
    if (!ds.site.schedule) ds.site.schedule = defaultSite().schedule;
    if (!ds.excl) ds.excl = {};
    if (!ds.unit || !unitAvailable(ds.unit)) ds.unit = 'kWh';
    // Colonnes ajoutées par l'utilisateur (« Ajouter des colonnes ») : valeurs par début de période, au pas où elles ont été importées
    if (!ds.added) ds.added = [];
    ds.columns = ds.columns.filter(c => !c.added);
    ds.added.filter(a => a.gran === ds.granularity && !ds.columns.some(c => c.key === a.key)).forEach(a => {
      ds.columns.push({ key: a.key, type: a.type, added: true, sid: 'added:' + a.key, color: a.color || null });
      ds.rows.forEach(r => { r.values[a.key] = a.values[r.date] ?? null; });
    });
    // Consommations combinées (somme de plusieurs usages)
    if (!ds.combos) ds.combos = [];
    ds.columns = ds.columns.filter(c => !c.combo);
    ds.combos.forEach(cb => {
      const parts = cb.parts.filter(k => ds.columns.some(c => c.key === k));
      if (!parts.length) return;
      ds.columns.push({ key: cb.key, type: cb.type || 'conso', combo: true, color: cb.color, sid: 'combo:' + cb.key, parts });
      ds.rows.forEach(r => {
        const vs = parts.map(k => r.values[k]);
        r.values[cb.key] = vs.every(v => v != null && isFinite(v)) ? vs.reduce((a, b) => a + b, 0) : null;
      });
    });
    const userKeys = new Set(ds.columns.filter(c => !c.derived && !c.combo).map(c => c.key));
    ds.columns = ds.columns.filter(c => !c.derived || (!userKeys.has(c.key) && DERIVED.includes(c.key)));
    DERIVED.forEach(k => {
      if (!userKeys.has(k) && !ds.columns.some(c => c.key === k)) ds.columns.push({ key: k, type: k === 'Jours calendaires' ? 'ignore' : 'facteur', derived: true });
    });
    applyTransforms(ds);
    const opts = IpeModel.calendarOptions(ds.site);
    ds.rows.forEach(r => {
      Object.entries(IpeModel.calendarValues(r.date, ds.granularity, opts)).forEach(([k, v]) => { if (!userKeys.has(k)) r.values[k] = v; });
    });
    applyTransforms(ds);
    ds.rows.sort((a, b) => a.date.localeCompare(b.date));
  }

  // Lignes utilisables pour un calcul : période complète, non exclue pour cette consommation, valeurs présentes
  // ---------- Facteurs non linéaires (calcul : tfVal, js/ipe-model.js) ----------
  const tfKey = (base, kind) => (DAY_TYPES[kind] ? `${base} (${DAY_TYPES[kind].key})` : kind === 'seuil' ? `${base} au-delà du seuil` : `${base}²`);
  // Nom affiché d'un facteur dérivé (identique à tfKey en français)
  const tfName = (base, kind) => (DAY_TYPES[kind] ? `${tk(base)} (${t(DAY_TYPES[kind].key)})` : kind === 'seuil' ? t('{base} au-delà du seuil', { base: tk(base) }) : `${tk(base)}²`);
  // Libellé mathématique d'une forme (seuil éventuellement remplacé par une valeur testée)
  const tfLabel = (tf, sv = tf.s) => (DAY_TYPES[tf.kind] ? `${tk(tf.base)} × [${t(DAY_TYPES[tf.kind].label)}]` : tf.kind === 'seuil' ? `max(0, ${tk(tf.base)} − ${fmt(sv, 1)})` : `${tk(tf.base)}²`);
  const transformOf = k => (state.ds && (state.ds.transforms || []).find(x => x.key === k)) || null;
  // Nom affiché d'une colonne (tfs : formes enregistrées dans un IPE, à défaut celles des données chargées)
  function colName(k, tfs = null) {
    if (FR) return k;
    const tf = (tfs && tfs[k]) || transformOf(k);
    return tf ? tfName(tf.base, tf.kind) : tk(k);
  }
  function shade(c, f) { // f > 0 : vers le blanc, f < 0 : vers le noir
    const m = /^#([0-9a-f]{6})$/i.exec(c); if (!m) return c;
    const n = parseInt(m[1], 16), ch = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(f > 0 ? v + (255 - v) * f : v * (1 + f)));
    return '#' + ch.map(v => v.toString(16).padStart(2, '0')).join('');
  }
  function applyTransforms(ds) {
    if (!ds.transforms) ds.transforms = [];
    const prevTypes = Object.fromEntries(ds.columns.filter(c => c.transform).map(c => [c.key, c.type]));
    ds.columns = ds.columns.filter(c => !c.transform);
    ds.transforms.forEach(t => {
      const bc = ds.columns.find(c => c.key === t.base);
      if (!bc) return;
      const base = bc.color || '#00B4B7';
      const tint = { carre: -0.35, seuil: 0.25, jo: -0.2, jno: 0.45, rel: -0.5 }[t.kind] ?? 0.25;
      ds.columns.push({ key: t.key, type: prevTypes[t.key] || 'facteur', transform: true, sid: t.key, color: shade(base, tint) });
      ds.rows.forEach(r => { r.values[t.key] = tfVal(t, r.values[t.base], t.s, r); });
    });
  }
  const isSeuil = k => transformOf(k)?.kind === 'seuil';
  // Libellé mathématique d'un terme (le seuil peut être remplacé par une valeur testée)
  function termLabel(k, ov = {}) {
    const tf = transformOf(k); if (!tf) return tk(k);
    return tfLabel(tf, ov[k] ?? tf.s);
  }
  // Membre de droite de l'équation du modèle (texte brut) : constante + coefficient × terme…
  function rhs(terms, coefs, intercept, lab) {
    return terms.map((name, i) => {
      const c = coefs[i];
      if (intercept && i === 0) return smartFmt(c);
      return `${i === 0 ? (c < 0 ? '−' : '') : (c < 0 ? ' − ' : ' + ')}${smartFmt(Math.abs(c))} × ${lab(name)}`;
    }).join('').replace(/^ \+ /, '');
  }
  // Équation d'un IPE enregistré (formes non linéaires figées dans l'IPE)
  const modelTerm = m => k => (m.transforms && m.transforms[k] ? tfLabel(m.transforms[k]) : colName(k));
  const modelRhs = m => (m.coefs?.length ? rhs(m.terms || (m.intercept ? ['Constante'] : []).concat(m.factors), m.coefs, m.intercept, modelTerm(m))
    : `f(${m.factors.map(modelTerm(m)).join(', ')})`);
  // Valeur d'un facteur, avec éventuellement un seuil testé à la place du seuil enregistré
  function fval(r, k, unit, ov) {
    if (ov && ov[k] != null) { const t = transformOf(k); if (t) return tfVal(t, val(r, t.base, unit), ov[k], r); }
    return val(r, k, unit);
  }

  // nz : facteur dont les périodes nulles sont ignorées (ex. DJU climatisation hors saison)
  function rowsIn(from, to, keys, y = null, unit = curUnit(), nz = null) {
    const ex = y ? exclFor(y) : new Set();
    return state.ds.rows.filter(r => !r.excluded && !ex.has(r.date) && r.date >= from && r.date <= to &&
      keys.every(k => isFinite(val(r, k, unit))) && (!nz || val(r, nz, unit) !== 0));
  }

  // ---------- Import CSV ----------
  function parseNumber(s) {
    if (s == null) return NaN;
    let t = String(s).replace(/["\s  ]/g, '').replace(/kwh/i, '');
    if (t === '') return NaN;
    if (t.includes(',') && t.includes('.')) t = t.replace(/\./g, '').replace(',', '.');
    else if (t.includes(',')) t = t.replace(',', '.');
    const v = Number(t);
    return isFinite(v) ? v : NaN;
  }
  function parseDate(s) {
    const t = String(s).trim().replace(/"/g, '').split(/[ T]/)[0];
    let m;
    if ((m = t.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    if ((m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if ((m = t.match(/^(\d{1,2})[-/.](\d{4})$/))) return `${m[2]}-${m[1].padStart(2, '0')}-01`;
    if ((m = t.match(/^(\d{4})[-/](\d{1,2})$/))) return `${m[1]}-${m[2].padStart(2, '0')}-01`;
    return null;
  }
  function guessGranularity(dates) {
    if (dates.length < 2) return 'mois';
    const diffs = [];
    for (let i = 1; i < dates.length; i++) diffs.push((new Date(dates[i]) - new Date(dates[i - 1])) / 86400000);
    diffs.sort((a, b) => a - b);
    const med = diffs[Math.floor(diffs.length / 2)];
    return med >= 27 ? 'mois' : med >= 6 ? 'semaine' : 'jour';
  }
  const guessType = name => /dju|degr|temp|°|occup|effectif|surface|production|ouvr|ensoleil|irrad/i.test(name) ? 'facteur' : 'conso';

  function parseCSV(text, name) {
    const lines = text.split(/\r?\n/).filter(l => l.trim() !== '');
    if (lines.length < 2) throw new Error(t("Il faut au moins une ligne d'en-tête et une ligne de données."));
    const h = lines[0];
    const sep = h.includes('\t') ? '\t' : h.includes(';') ? ';' : ',';
    const header = h.split(sep).map(s => s.trim().replace(/^"|"$/g, ''));
    const rows = [], bad = [];
    lines.slice(1).forEach((l, i) => {
      const cells = l.split(sep);
      const date = parseDate(cells[0]);
      if (!date) { bad.push(i + 2); return; }
      const values = {};
      header.slice(1).forEach((k, j) => { const v = parseNumber(cells[j + 1]); values[k] = isFinite(v) ? v : null; });
      rows.push({ date, values });
    });
    if (!rows.length) throw new Error(t('Aucune date reconnue dans la première colonne.'));
    rows.sort((a, b) => a.date.localeCompare(b.date));
    const columns = header.slice(1).filter(k => k).map(k => ({ key: k, type: guessType(k) }));
    return {
      ds: { name: name || t('Site importé'), granularity: guessGranularity(rows.map(r => r.date)), columns, rows, site: defaultSite() },
      warning: bad.length ? t('Lignes ignorées (date non reconnue) : {lines}', { lines: bad.slice(0, 10).join(', ') + (bad.length > 10 ? '…' : '') }) : '',
    };
  }

  // Ajout de colonnes (facteurs d'influence propres à l'utilisateur : occupation, production, DJU d'une autre station…)
  // aux données chargées. Chaque ligne du fichier va dans la période des données qui contient sa date ;
  // un fichier plus fin que les données (ex. journalier pour des données mensuelles) est refusé, faute de savoir
  // s'il faut sommer ou moyenner. Une colonne ajoutée du même nom est remplacée.
  async function addColumns(text) {
    const ds = state.ds;
    if (!ds) throw new Error(t("Charge d'abord des données : les colonnes s'ajoutent aux données chargées."));
    const { ds: add, warning } = parseCSV(text);
    const keys = add.columns.map(c => c.key);
    const taken = keys.filter(k => ds.columns.some(c => c.key === k && !c.added));
    if (taken.length === keys.length) throw new Error(t('Colonnes déjà présentes dans les données : {list}. Renomme-les dans le fichier.', { list: taken.join(', ') }));
    // Fichier plus large que les données (ex. mensuel pour des données journalières) : une seule période sur ~30 recevrait la valeur
    const rank = { jour: 0, semaine: 1, mois: 2 };
    if (add.rows.length > 1 && rank[add.granularity] > rank[ds.granularity]) {
      throw new Error(t('Le fichier est au pas « {f} » et les données au pas « {g} » : le fichier doit être au même pas de temps que les données.', { f: granName(add.granularity), g: granName(ds.granularity) }));
    }
    // Période des données contenant chaque date du fichier
    const periods = ds.rows.map(r => [r.date, Stats.iso(Stats.periodEnd(r.date, ds.granularity))]);
    const at = {}; let outside = 0;
    for (const r of add.rows) {
      const p = periods.find(([a, b]) => r.date >= a && r.date <= b);
      if (!p) { outside++; continue; }
      if (at[p[0]]) throw new Error(t('Plusieurs lignes du fichier tombent dans la même période ({p}) : le fichier doit être au même pas de temps que les données ({g}).', { p: periodLabel(p[0]), g: granName(ds.granularity) }));
      at[p[0]] = r.values;
    }
    const n = Object.keys(at).length;
    if (!n) throw new Error(t('Aucune date du fichier ne tombe dans la période des données ({from} → {to}).', { from: periodLabel(ds.rows[0].date), to: periodLabel(ds.rows.at(-1).date) }));
    const done = keys.filter(k => !taken.includes(k));
    done.forEach(k => {
      const values = {};
      Object.entries(at).forEach(([d, v]) => { if (v[k] != null && isFinite(v[k])) values[d] = v[k]; });
      const old = ds.added.find(a => a.key === k && a.gran === ds.granularity);
      if (old) old.values = values;
      else ds.added.push({ key: k, type: 'facteur', gran: ds.granularity, values });
    });
    enrich(); await saveDs(); renderAll(false);
    const missing = ds.rows.filter(r => !at[r.date]).length;
    msg('import-msg', [
      t('{n} colonne(s) ajoutée(s) : {list}.', { n: done.length, list: done.map(quote).join(', ') }),
      t("Rôle proposé : facteur d'influence (modifiable dans le tableau des colonnes)."),
      missing ? t('{n} période(s) des données sans valeur dans le fichier.', { n: missing }) : '',
      outside ? t('{n} ligne(s) du fichier hors de la période des données, ignorée(s).', { n: outside }) : '',
      taken.length ? t('Colonnes déjà présentes, non ajoutées : {list}.', { list: taken.join(', ') }) : '',
      warning,
    ].filter(Boolean).join(' '), 'ok');
  }
  async function removeAddedColumn(key) {
    const ds = state.ds;
    ds.added = ds.added.filter(a => !(a.key === key && a.gran === ds.granularity));
    ds.rows.forEach(r => { delete r.values[key]; });
    enrich(); await saveDs(); renderAll(false);
  }

  async function loadDataset(ds, note = '', info = '', keepTab = false) {
    if (!ds.granularity) ds.granularity = guessGranularity(ds.rows.map(r => r.date));
    if (!ds.site) ds.site = defaultSite();
    else ds.site = { ...defaultSite(), ...Object.fromEntries(Object.entries(ds.site).filter(([, v]) => v != null)) };
    // Périodes non entièrement couvertes par les mesures (début d'instrumentation, période en cours) : exclues
    let nExcl = 0;
    if (ds.coverage) {
      ds.rows.forEach(r => {
        const end = Stats.iso(Stats.periodEnd(r.date, ds.granularity));
        r.excluded = r.date < ds.coverage.from || end > ds.coverage.to;
        if (r.excluded) nExcl++;
      });
    }
    // Exclusions conservées d'un import à l'autre pour la même installation (correspondance par identifiant d'usage)
    ds.excl = {};
    const prev = state.ds;
    const same = sameSource(ds, prev);
    if (same && prev.excl) {
      Object.entries(prev.excl).forEach(([k, dates]) => {
        const nc = matchCol(prev.columns.find(c => c.key === k) || { key: k }, ds.columns);
        if (nc && dates.length) ds.excl[nc.key] = dates;
      });
    }
    if (same && prev.transforms && prev.transforms.length) {
      ds.transforms = prev.transforms.filter(t => ds.columns.some(c => c.key === t.base) || DERIVED.includes(t.base));
    }
    // Colonnes ajoutées (occupation, production…) : reprises à chaque nouvel import de la même installation
    if (same && prev.added && prev.added.length) ds.added = prev.added;
    if (same && prev.combos && prev.combos.length) {
      ds.combos = prev.combos.map(cb => {
        const parts = cb.parts.map(k => {
          const nc = matchCol(prev.columns.find(c => c.key === k) || { key: k }, ds.columns);
          return nc && nc.key;
        }).filter(Boolean);
        return parts.length ? { ...cb, parts } : null;
      }).filter(Boolean);
    }
    state.ds = ds;
    Object.keys(zooms).forEach(k => { delete zooms[k]; }); // nouvelles données : graphiques dézoomés
    ['corr-from', 'corr-to', 'ref-from', 'ref-to', 'suivi-from', 'suivi-to'].forEach(id => { $(id).innerHTML = ''; });
    state.fit = null;
    enrich();
    await saveDs();
    const linked = linkModels();
    focusModelsOnSite();
    await Promise.all([saveModels(), linked ? saveActions() : null]);
    state.best = null; $('best-card').classList.add('hidden');   // combinaisons testées sur les données précédentes
    renderAll();
    if (!keepTab) switchTab('donnees');
    const excl = nExcl ? ' ' + t('{n} période(s) incomplète(s) exclue(s) des calculs (décochées dans le tableau).', { n: nExcl }) : '';
    const link = linked ? ' ' + t('{n} IPE enregistré(s) rattaché(s) à cette installation.', { n: linked }) : '';
    msg('import-msg', `${t('{n} périodes chargées ({from} → {to}).', { n: ds.rows.length, from: periodLabel(ds.rows[0].date), to: periodLabel(ds.rows.at(-1).date) })}${excl}${link}${info ? ' ' + info : ''} ${note}`, note ? 'err' : 'ok');
  }

  // Erreurs de l'extraction (extract.js, background.js), en français : traduites à l'affichage
  function importError(e) {
    const m = /^Lecture impossible : ([\s\S]*)$/.exec(e);
    return m ? t('Lecture impossible : {e}', { e: m[1] }) : t(e);
  }
  // Données envoyées par le bouton de l'extension depuis le dashboard Smart Impulse
  async function consumePending() {
    const p = await store.get('pendingImport');
    if (!p) return;
    await store.set('pendingImport', null);
    if (Date.now() - (p.at || 0) > 5 * 60 * 1000) return; // import ancien : ignoré
    if (p.error) { switchTab('donnees'); msg('import-msg', importError(p.error), 'err'); return; }
    // Import par l'API (dashboard ou supervision) : énergie au pas mensuel, hebdomadaire et journalier
    if (p.datasets) {
      const grans = ['mois', 'semaine', 'jour'].filter(g => p.datasets[g] && p.datasets[g].rows.length);
      if (!grans.length) { msg('import-msg', t("Aucune donnée d'énergie pour cette installation."), 'err'); return; }
      const m = p.focus && p.focus.modelId ? state.models.find(x => x.id === p.focus.modelId) : null;
      const want = (m && m.granularity) || p.preferred || (state.ds && state.ds.granularity);
      const g = grans.includes(want) ? want : grans.includes('mois') ? 'mois' : grans[0];
      await store.set('dsAlt', p.datasets);
      const ds = structuredClone(p.datasets[g]);
      const note = grans.length > 1 ? t("Pas de temps disponibles : {g}. Change le pas de temps pour passer de l'un à l'autre.",{ g: grans.map(granName).join(', ') }) : '';
      await loadDataset(ds, ds.site ? '' : t('(Informations du site non récupérées : valeurs par défaut.)'), note);
      if (p.focus && p.focus.tab === 'suivi') {
        const mm = m && sameSource(m) ? m : filteredModels().find(x => x.granularity === g);
        if (mm) { state.activeModelId = mm.id; await saveModels(); }
        $('suivi-from').value = ''; state.suiviZoom = null;
        switchTab('suivi'); renderSuivi(true);
      }
      return;
    }
    if (!p.ds.rows.length) { msg('import-msg', t('Le graphique du dashboard ne contient aucune donnée.'), 'err'); return; }
    await loadDataset(p.ds, p.ds.site ? '' : t('(Informations du site non récupérées : valeurs par défaut.)'));
  }
  // Pas de temps changé : données déjà importées à ce pas pour la même installation, sinon simple changement d'étiquette
  async function changeGranularity(g) {
    const alt = await store.get('dsAlt');
    const ds = alt && alt[g] && alt[g].rows.length && sameSource(alt[g]) ? structuredClone(alt[g]) : null;
    if (ds) {
      ds.name = state.ds.name;
      ds.site = state.ds.site;     // informations du site modifiées dans l'application conservées
      await loadDataset(ds, '', '', true);
      return;
    }
    state.ds.granularity = g; enrich(); await saveDs(); renderAll();
  }

  // ---------- Unité ----------
  function renderUnit() {
    const sel = $('unit');
    sel.innerHTML = Object.entries(UNITS).map(([k, u]) =>
      `<option value="${k}" ${unitAvailable(k) ? '' : 'disabled'}>${u.label}${unitAvailable(k) ? '' : ' ' + t('(info site manquante)')}</option>`).join('');
    sel.value = curUnit();
  }

  // ---------- Rendu : onglet Données ----------
  function renderSite() {
    const s = state.ds.site;
    $('site-address').textContent = [s.address, s.timezone, s.activity].filter(Boolean).join(' · ');
    const sel = $('site-country');
    if (!sel.options.length) {
      let list = [['FR', 'France']];
      if (typeof Holidays !== 'undefined') list = Object.entries(new Holidays().getCountries(I18n.lang)).sort((a, b) => a[1].localeCompare(b[1], I18n.lang));
      sel.innerHTML = list.map(([c, n]) => `<option value="${c}">${esc(n)} (${c})</option>`).join('');
    }
    sel.value = s.country || 'FR';
    $('site-holidays').checked = !!s.holidays;
    $('site-surface').value = s.surface ?? '';
    const last = l => (l && l.length ? l.at(-1).number : '');
    $('site-cost').value = last(s.cost);
    $('site-co2').value = last(s.co2);
    const multi = ['cost', 'co2'].filter(k => (s[k] || []).length > 1);
    $('site-kpi-note').textContent = multi.length
      ? t("Valeurs datées issues du dashboard : {list}. Chaque période utilise la valeur en vigueur. Modifier le champ remplace l'historique par une valeur unique.",
        { list: multi.map(k => (k === 'cost' ? t('coût') : 'CO₂') + ' ' + s[k].map(e => t('{v} dès {date}', { v: fmt(e.number, 3), date: e.startDate })).join(', ')).join(' ; ') })
      : '';
    $('site-schedule').innerHTML = `<tr><th>${t('Jour')}</th><th>${t('Ouvert')}</th><th>${t('De')}</th><th>${t('À')}</th><th>${t('Heures')}</th></tr>` + DAY_ORDER.map(d => {
      const x = s.schedule[d];
      return `<tr><td>${DAY_NAMES[d]}</td><td><input type="checkbox" data-d="${d}" data-f="open" ${x.open ? 'checked' : ''}></td>
        <td><input type="time" data-d="${d}" data-f="from" value="${x.from || ''}" ${x.open ? '' : 'disabled'}></td>
        <td><input type="time" data-d="${d}" data-f="to" value="${x.to || ''}" ${x.open ? '' : 'disabled'}></td>
        <td>${fmt(slotHours(x), 1)}</td></tr>`;
    }).join('');
    $('site-schedule').querySelectorAll('input').forEach(inp => inp.addEventListener('change', async () => {
      const x = s.schedule[+inp.dataset.d];
      if (inp.dataset.f === 'open') { x.open = inp.checked; if (x.open && !x.from) { x.from = '08:00'; x.to = '19:00'; } }
      else x[inp.dataset.f] = inp.value;
      await siteChanged();
    }));
  }
  async function siteChanged() { enrich(); await saveDs(); renderAll(false); }

  function renderDataTab() {
    const ds = state.ds;
    $('dataset-label').textContent = ds ? `${ds.name} · ${t(ds.granularity === 'mois' ? '{n} mois' : ds.granularity === 'semaine' ? '{n} semaines' : '{n} jours', { n: ds.rows.length })}` : t('Aucune donnée chargée');
    if (!ds) return;
    renderUnit();
    renderSite();
    $('ds-name').value = ds.name;
    $('ds-gran').value = ds.granularity;

    $('col-table').innerHTML = `<tr><th>${t('Colonne')}</th><th>${t('Rôle')}</th><th></th></tr>` + ds.columns.map((c, i) => `
      <tr><td>${esc(colName(c.key))}${c.derived ? ` <span class="muted">${t('(calculé)')}</span>` : c.combo ? ` <span class="muted">${t('(combinée)')}</span>` : c.added ? ` <span class="muted">${t('(ajoutée)')}</span>` : c.transform ? ` <span class="muted">(${esc(termLabel(c.key))})</span>` : ''}</td><td>
        <select data-col="${i}">
          <option value="conso" ${c.type === 'conso' ? 'selected' : ''}>${t('Consommation')}</option>
          <option value="facteur" ${c.type === 'facteur' ? 'selected' : ''}>${t("Facteur d'influence")}</option>
          <option value="ignore" ${c.type === 'ignore' ? 'selected' : ''}>${t('Ignorer')}</option>
        </select></td><td>${c.added ? `<button class="link" data-rm="${esc(c.key)}" title="${esc(t('Supprimer cette colonne ajoutée'))}">✕</button>` : ''}</td></tr>`).join('');
    $('col-table').querySelectorAll('select').forEach(s => s.addEventListener('change', async () => {
      const c = ds.columns[+s.dataset.col]; c.type = s.value;
      if (c.combo) { const cb = ds.combos.find(x => x.key === c.key); if (cb) cb.type = s.value; }
      if (c.added) ds.added.filter(a => a.key === c.key).forEach(a => { a.type = s.value; });
      await saveDs(); renderAll(false);
    }));
    $('col-table').querySelectorAll('button[data-rm]').forEach(b => b.addEventListener('click', () => removeAddedColumn(b.dataset.rm)));
    renderCombos();

    const keys = cols();
    const sel = $('overview-series');
    const prev = [...sel.selectedOptions].map(o => o.value).filter(k => keys.includes(k));
    const chosen = prev.length ? prev : cols('conso').slice(0, 1);
    sel.innerHTML = keys.map(k => `<option value="${esc(k)}" ${chosen.includes(k) ? 'selected' : ''}>${esc(label(k))}</option>`).join('');
    sel.size = Math.min(6, keys.length);
    renderOverview();

    $('data-table').innerHTML = `<tr><th>${t('Période')}</th><th title="${esc(t('Décocher pour exclure la période de tous les calculs (période incomplète, travaux, fermeture…)'))}">${t('Inclure')}</th>${keys.map(k => `<th>${esc(label(k))}</th>`).join('')}</tr>` +
      ds.rows.map((r, i) => `<tr class="${r.excluded ? 'excluded' : ''}"><td>${periodLabel(r.date)}</td><td><input type="checkbox" data-row="${i}" ${r.excluded ? '' : 'checked'}></td>${keys.map(k => `<td>${autoFmt(val(r, k))}</td>`).join('')}</tr>`).join('');
    $('data-table').querySelectorAll('input[data-row]').forEach(cb => cb.addEventListener('change', async () => {
      ds.rows[+cb.dataset.row].excluded = !cb.checked;
      cb.closest('tr').classList.toggle('excluded', !cb.checked);
      await saveDs(); renderCorrelations(); renderSuivi(); renderActions(true);
    }));
  }

  // ---------- Consommations combinées ----------
  function renderCombos() {
    const ds = state.ds;
    const base = ds.columns.filter(c => c.type === 'conso' && !c.combo && !c.derived);
    const checked = new Set([...$('combo-parts').querySelectorAll('input:checked')].map(i => i.value));
    $('combo-parts').innerHTML = base.map(c => `<label class="check"><input type="checkbox" value="${esc(c.key)}" ${checked.has(c.key) ? 'checked' : ''}> ${esc(colName(c.key))}</label>`).join('')
      || `<span class="muted">${t('Aucune consommation disponible.')}</span>`;
    $('combo-list').innerHTML = (ds.combos || []).length
      ? `<tr><th>${t('Consommation combinée')}</th><th>${t('Composée de')}</th><th></th></tr>` + ds.combos.map((cb, i) =>
        `<tr><td><span class="swatch" style="background:${esc(cb.color || '#00b4b7')}"></span>${esc(colName(cb.key))}</td><td>${esc(cb.parts.map(k => colName(k)).join(' + '))}</td><td><button class="link" data-del="${i}" title="${esc(t('Supprimer'))}">✕</button></td></tr>`).join('')
      : '';
    $('combo-list').querySelectorAll('button[data-del]').forEach(b => b.addEventListener('click', async () => {
      const cb = ds.combos[+b.dataset.del];
      if (!confirm(t('Supprimer « {name} » ?', { name: colName(cb.key) }))) return;
      ds.combos.splice(+b.dataset.del, 1);
      if (ds.excl) delete ds.excl[cb.key];
      enrich(); await saveDs(); renderAll(false);
    }));
  }
  async function createCombo() {
    const ds = state.ds; if (!ds) return;
    const parts = [...$('combo-parts').querySelectorAll('input:checked')].map(i => i.value);
    let name = $('combo-name').value.trim();
    if (parts.length < 2) { msg('combo-msg', t('Coche au moins deux consommations.'), 'err'); return; }
    if (!name) { msg('combo-msg', t('Donne un nom à la nouvelle consommation.'), 'err'); return; }
    if (!/\(kWh\)\s*$/.test(name)) name += ' (kWh)';
    if (ds.columns.some(c => c.key === name)) { msg('combo-msg', t('Ce nom existe déjà.'), 'err'); return; }
    ds.combos = ds.combos || [];
    ds.combos.push({ key: name, parts, color: $('combo-color').value, type: 'conso' });
    enrich(); await saveDs();
    $('combo-name').value = '';
    $('combo-parts').querySelectorAll('input').forEach(i => { i.checked = false; });
    renderAll(false);
    msg('combo-msg', t('« {name} » créée ({parts}).', { name, parts: parts.map(k => colName(k)).join(' + ') }), 'ok');
  }

  function renderOverview() {
    const ds = state.ds, chosen = [...$('overview-series').selectedOptions].map(o => o.value);
    const conso = chosen.filter(k => colType(k) === 'conso');
    makeChart('overview', $('chart-overview'), {
      type: 'line',
      data: {
        labels: ds.rows.map(r => periodLabel(r.date)),
        datasets: chosen.map((k, i) => ({
          label: label(k), data: ds.rows.map(r => val(r, k)), borderColor: colorOf(k),
          backgroundColor: colorOf(k), tension: 0.2, pointRadius: 2,
          yAxisID: conso.length && !conso.includes(k) ? 'y2' : 'y',
        })),
      },
      options: baseOptions({ y2: chosen.length > conso.length && conso.length > 0 }),
    });
  }

  function baseOptions({ y2 = false, yTitle = '' } = {}) {
    const o = {
      responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      plugins: { tooltip: { callbacks: { label: c => kv(c.dataset.label, autoFmt(c.parsed.y)) } } },
      scales: { y: { title: { display: !!yTitle, text: yTitle }, ticks: { callback: v => autoFmt(v) } } },
    };
    if (y2) o.scales.y2 = { position: 'right', grid: { drawOnChartArea: false }, ticks: { callback: v => autoFmt(v) } };
    return o;
  }
  function makeChart(id, canvas, cfg) {
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart(canvas, cfg);
  }

  // ---------- Périodes : listes déroulantes, longueur de fenêtre, raccourcis ----------
  const RANGES = { corr: ['corr-from', 'corr-to', 'corr-len'], ref: ['ref-from', 'ref-to', 'ref-len'], suivi: ['suivi-from', 'suivi-to', 'suivi-len'], act: ['act-rep-from', 'act-rep-to', 'act-rep-len'] };
  const DEFAULT_LEN = { mois: 12, semaine: 52, jour: 365 };
  const idxOf = date => state.ds.rows.findIndex(r => r.date === date);
  const firstAtOrAfter = d => state.ds.rows.findIndex(r => r.date >= d);
  const lastAtOrBefore = d => { const rows = state.ds.rows; for (let i = rows.length - 1; i >= 0; i--) if (rows[i].date <= d) return i; return -1; };
  const shiftYear = (iso, n) => `${+iso.slice(0, 4) + n}${iso.slice(4)}`;
  // Période la plus proche d'une date (utile en hebdomadaire : les lundis changent d'une année à l'autre)
  function nearestIdx(d) {
    const t = Date.parse(d), rows = state.ds.rows;
    if (!rows.length || t > Date.parse(rows.at(-1).date) + 7 * 86400000 || t < Date.parse(rows[0].date) - 7 * 86400000) return -1;
    let best = -1, bd = Infinity;
    rows.forEach((r, i) => { const dd = Math.abs(Date.parse(r.date) - t); if (dd < bd) { bd = dd; best = i; } });
    return best;
  }

  function getRange(kind) {
    const [f, t] = RANGES[kind], n = state.ds.rows.length;
    let a = idxOf($(f).value), b = idxOf($(t).value);
    if (a < 0) a = 0; if (b < 0) b = n - 1;
    return a <= b ? [a, b] : [b, a];
  }
  function setRange(kind, a, b) {
    const [f, t, l] = RANGES[kind], rows = state.ds.rows;
    $(f).value = rows[a].date; $(t).value = rows[b].date; $(l).value = b - a + 1;
  }
  function fillDateSelect(id) {
    $(id).innerHTML = state.ds.rows.map(r => `<option value="${r.date}">${periodLabel(r.date)}</option>`).join('');
  }
  function defaultWindow() {
    const rows = state.ds.rows, n = rows.length;
    let a = rows.findIndex(r => !r.excluded); if (a < 0) a = 0;
    const len = Math.min(DEFAULT_LEN[state.ds.granularity] || 12, n - a);
    return [a, a + len - 1];
  }
  function initDateSelects() {
    ['corr', 'ref', 'suivi'].forEach(kind => {
      const [f, t] = RANGES[kind], keep = [$(f).value, $(t).value];
      fillDateSelect(f); fillDateSelect(t);
      if (keep[0] && idxOf(keep[0]) >= 0 && idxOf(keep[1]) >= 0) { $(f).value = keep[0]; $(t).value = keep[1]; $(RANGES[kind][2]).value = getRange(kind)[1] - getRange(kind)[0] + 1; }
      else if (kind !== 'suivi') { const [a, b] = defaultWindow(); setRange(kind, a, b); }
      else { $(f).value = ''; }
    });
  }

  // Raccourcis : années civiles, 12 derniers mois, tout ; en suivi, périodes relatives à la référence de l'IPE
  function pickOptions(kind) {
    const rows = state.ds.rows, n = rows.length, out = [];
    if (!n) return out;
    [...new Set(rows.map(r => r.date.slice(0, 4)))].forEach(y => {
      const a = firstAtOrAfter(`${y}-01-01`), b = lastAtOrBefore(`${y}-12-31`);
      if (a >= 0 && b - a >= 1) out.push({ label: y, a, b });
    });
    let last = n - 1; while (last > 0 && rows[last].excluded) last--;
    const N = DEFAULT_LEN[state.ds.granularity] || 12;
    out.push({ label: state.ds.granularity === 'semaine' ? t('52 dernières semaines') : state.ds.granularity === 'jour' ? t('365 derniers jours') : t('12 derniers mois'), a: Math.max(0, last - N + 1), b: last });
    if (kind === 'suivi') {
      const m = activeModel();
      if (m) {
        const ra = firstAtOrAfter(m.refFrom), rb = lastAtOrBefore(m.refTo), len = rb - ra + 1;
        if (rb >= 0 && rb + 1 < n) {
          out.push({ label: t('Juste après la référence (même durée)'), a: rb + 1, b: Math.min(n - 1, rb + len) });
          out.push({ label: t('Depuis la fin de la référence'), a: rb + 1, b: n - 1 });
        }
        if (ra > 0) out.push({ label: t('Juste avant la référence (même durée)'), a: Math.max(0, ra - len), b: ra - 1 });
        const pa = nearestIdx(shiftYear(m.refFrom, -1)), pb = nearestIdx(shiftYear(m.refTo, -1));
        if (pb >= 0 && (pa >= 0 || pb > 0)) out.push({ label: t('Même période, année précédente'), a: pa >= 0 ? pa : 0, b: pb });
        const sa = nearestIdx(shiftYear(m.refFrom, 1));
        let sb = nearestIdx(shiftYear(m.refTo, 1));
        if (sa >= 0 && sb < 0) sb = n - 1; // année suivante pas encore complète : jusqu'à la dernière période
        if (sa >= 0 && sb >= sa) out.push({ label: t('Même période, année suivante'), a: sa, b: sb });
      }
    } else out.push({ label: t("Tout l'historique"), a: 0, b: n - 1 });
    return out.filter(o => o.a >= 0 && o.b >= o.a);
  }
  function renderPicks(kind) {
    const box = $(kind + '-picks'), opts = pickOptions(kind);
    box.innerHTML = opts.map((o, i) => `<button data-i="${i}" title="${periodLabel(state.ds.rows[o.a].date)} → ${periodLabel(state.ds.rows[o.b].date)}">${esc(o.label)}</button>`).join('');
    box.querySelectorAll('button').forEach(btn => btn.addEventListener('click', () => {
      const o = opts[+btn.dataset.i]; setRange(kind, o.a, o.b); rangeChanged(kind);
    }));
  }
  function rangeChanged(kind) {
    if (kind === 'corr') { renderMatrix(); renderScatter(true); }
    if (kind === 'ref') { renderTimeline('ref'); if (state.fit) fitModel(); }
    if (kind === 'suivi') renderSuivi(true);
    if (kind === 'act') { actionFormChanged(true); }
  }

  // ---------- Zoom des frises (Corrélations, Modèle, Actions) : indices affichés, null = tout l'historique ----------
  const zooms = {};
  function makeZoom(key) {
    const z = {
      zoomed: () => !!zooms[key],
      view: () => zooms[key] || [0, state.ds.rows.length - 1],
      set: v => {
        zooms[key] = clampZoom(v);
        const c = charts[key]; if (!c) return;
        c.options.scales.x.min = zooms[key] ? zooms[key][0] : undefined;
        c.options.scales.x.max = zooms[key] ? zooms[key][1] : undefined;
        c.update('none');
      },
      at: (idx, zoomIn) => zoomAt(z, idx, zoomIn),
      pan: d => { if (zooms[key]) { const [lo, hi] = z.view(); z.set([lo + d, hi + d]); } },
    };
    return z;
  }

  // ---------- Frise temporelle avec fenêtre glissable ----------
  const timelines = {
    bars: {
      canvas: 'chart-bars', kind: 'corr', label: t('Période étudiée'), clickable: true,
      y: () => $('scatter-y').value,
      y2: () => ($('scatter-x').value !== $('scatter-y').value ? $('scatter-x').value : null),
      ignored: r => $('corr-nonzero').checked && val(r, $('scatter-x').value) === 0,
      changed: () => { renderMatrix(); renderScatter(false); },
      hover: date => {
        const i = date == null || !state.corrPts ? -1 : state.corrPts.findIndex(p => p.date === date);
        setActive(charts.scatter, i < 0 ? null : i);
      },
      zoom: makeZoom('bars'),
    },
    ref: {
      canvas: 'chart-ref-bars', kind: 'ref', label: t('Référence'), clickable: true,
      y: () => $('model-y').value,
      y2: () => $('fit-y2').value || null,
      ignored: r => !!$('model-nonzero').value && val(r, $('model-nonzero').value) === 0,
      changed: () => { if (state.fit) fitModel(); },
      hover: () => {},
      zoom: makeZoom('ref'),
    },
    suivi: {
      canvas: 'chart-suivi', kind: 'suivi', label: t('Suivi'), clickable: false, fill: 'rgba(123,198,34,0.14)', edge: '#6aae1c',
      changed: () => renderSuivi(false),
      hover: () => {},
      zoom: { zoomed: () => !!state.suiviZoom, at: zoomSuiviAt, pan: panSuivi, view: suiviView, set: setSuiviZoom },
    },
    action: {
      canvas: 'chart-action', kind: 'act', label: t('Suivi'), clickable: false, fill: 'rgba(123,198,34,0.14)', edge: '#6aae1c',
      changed: () => actionFormChanged(false),
      hover: () => {},
      zoom: makeZoom('action'),
    },
  };
  Object.values(timelines).forEach(tl => { tl.range = () => getRange(tl.kind); tl.set = (a, b) => setRange(tl.kind, a, b); });

  const windowPlugin = {
    id: 'periodWindow',
    beforeDatasetsDraw(chart) {
      const tl = timelines[chart.$tl]; if (!tl || !state.ds) return;
      const x = chart.scales.x, area = chart.chartArea, c = chart.ctx, n = state.ds.rows.length;
      const half = n > 1 ? Math.abs(x.getPixelForValue(1) - x.getPixelForValue(0)) / 2 : 20;
      const band = ([a, b], fill, edge, text, handles) => {
        const l = Math.max(area.left, x.getPixelForValue(a) - half), r = Math.min(area.right, x.getPixelForValue(b) + half);
        if (r <= l) return; // zone hors de la partie affichée (graphique zoomé)
        c.fillStyle = fill; c.fillRect(l, area.top, r - l, area.bottom - area.top);
        c.fillStyle = edge;
        c.fillRect(l - 1, area.top, 2, area.bottom - area.top); c.fillRect(r - 1, area.top, 2, area.bottom - area.top);
        if (handles) [l, r].forEach(px => c.fillRect(px - 4, (area.top + area.bottom) / 2 - 12, 8, 24));
        c.font = '600 11px system-ui, sans-serif'; c.textBaseline = 'top';
        if (c.measureText(text).width + 10 <= r - l) c.fillText(text, l + 6, area.top + 4); // libellé seulement s'il tient dans la zone
      };
      c.save();
      if (chart.$fixed && chart.$fixed[0] >= 0 && chart.$fixed[1] >= chart.$fixed[0]) band(chart.$fixed, 'rgba(0,180,183,0.10)', '#00B4B7', t('Référence'), false);
      // Zones fixes supplémentaires (ex. période de travaux d'une action, hachurée)
      (chart.$extra || []).forEach(e => {
        if (!(e.range[0] >= 0 && e.range[1] >= e.range[0])) return;
        band(e.range, e.hatch ? hatchPattern(c, e.hatch) : e.fill, e.edge, e.text, false);
      });
      band(tl.range(), tl.fill || 'rgba(0,180,183,0.12)', tl.edge || '#00B4B7', tl.label, true);
      c.restore();
    },
  };

  const hatchCache = {};
  function hatchPattern(ctx, color) {
    if (!hatchCache[color]) {
      const cv = document.createElement('canvas'); cv.width = cv.height = 8;
      const g = cv.getContext('2d');
      g.strokeStyle = color; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(0, 8); g.lineTo(8, 0); g.moveTo(-2, 2); g.lineTo(2, -2); g.moveTo(6, 10); g.lineTo(10, 6); g.stroke();
      hatchCache[color] = cv;
    }
    return ctx.createPattern(hatchCache[color], 'repeat');
  }

  function y2Dataset(f, rows) {
    return { type: 'line', label: label(f), data: rows.map(r => val(r, f)), yAxisID: 'y2', borderColor: colorOf(f), backgroundColor: colorOf(f), pointRadius: 0, borderWidth: 1.5, tension: 0.2, order: 0 };
  }

  function renderTimeline(key) {
    const tl = timelines[key], y = tl.y();
    if (!state.ds || !y) return;
    const rows = state.ds.rows, f2 = tl.y2();
    const base = colorOf(y);
    const color = i => {
      const r = rows[i], [a, b] = tl.range(), inside = i >= a && i <= b;
      if (r.excluded) return INCOMPLETE;
      if (exclFor(tl.y()).has(r.date)) return EXCL;
      if (tl.ignored(r)) return IGNORED;
      return inside ? base : rgba(base, 0.35);
    };
    const datasets = [{
      type: 'bar', label: label(y), data: rows.map(r => val(r, y)), order: 1,
      backgroundColor: ctx => color(ctx.dataIndex), hoverBackgroundColor: HILITE,
      // Bordure seulement pour les périodes incomplètes : Chart.js la dessine à l'intérieur de la barre,
      // ce qui effaçait les barres de moins d'un pixel (données journalières)
      borderColor: rows.map(r => (r.excluded ? '#c9d2d9' : 'transparent')), borderWidth: rows.map(r => (r.excluded ? 1 : 0)),
    }];
    if (f2) datasets.push(y2Dataset(f2, rows));
    const opts = {
      responsive: true, maintainAspectRatio: false, animation: false,
      events: ['mousemove', 'mouseout'],
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: !!f2, labels: { boxWidth: 12 } },
        tooltip: { callbacks: { label: c => {
          if (c.datasetIndex > 0) return kv(c.dataset.label, autoFmt(c.parsed.y));
          const r = rows[c.dataIndex];
          return kv(c.dataset.label, autoFmt(c.parsed.y)) + (r.excluded ? ' ' + t('(période incomplète)') : exclFor(tl.y()).has(r.date) ? ' ' + t('(exclue)') : tl.ignored(r) ? ' ' + t('(facteur nul, ignorée)') : '');
        } } },
      },
      scales: { y: { title: { display: true, text: label(y) }, ticks: { callback: v => autoFmt(v) } }, x: { ticks: { autoSkip: true, maxRotation: 60 } } },
    };
    if (f2) opts.scales.y2 = { position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: label(f2) }, ticks: { callback: v => autoFmt(v) } };
    if (tl.zoom) { const z = tl.zoom.view(); if (tl.zoom.zoomed()) { opts.scales.x.min = z[0]; opts.scales.x.max = z[1]; } }
    makeChart(key, $(tl.canvas), { data: { labels: rows.map(r => periodLabel(r.date)), datasets }, plugins: [windowPlugin], options: opts });
    charts[key].$tl = key;
    bindTimelineMouse(key);
  }

  function bindTimelineMouse(key) {
    const tl = timelines[key], cv = $(tl.canvas);
    if (cv.dataset.bound) return;
    cv.dataset.bound = '1';
    let drag = null, raf = 0;
    const geo = e => {
      const chart = charts[key], rect = cv.getBoundingClientRect(), x = e.clientX - rect.left, sx = chart.scales.x;
      const n = state.ds.rows.length;
      const idx = Math.max(0, Math.min(n - 1, Math.round(sx.getValueForPixel(x))));
      const [a, b] = tl.range();
      const half = n > 1 ? Math.abs(sx.getPixelForValue(1) - sx.getPixelForValue(0)) / 2 : 20;
      const lp = sx.getPixelForValue(a) - half, rp = sx.getPixelForValue(b) + half;
      const zone = Math.abs(x - lp) < 7 ? 'l' : Math.abs(x - rp) < 7 ? 'r' : (x > lp && x < rp ? 'm' : 'n');
      return { x, idx, a, b, zone };
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; tl.changed(); }); };
    cv.addEventListener('mousedown', e => {
      if (!charts[key] || !state.ds) return;
      const g = geo(e);
      const ca = charts[key].chartArea;
      drag = { mode: g.zone, x0: g.x, i0: g.idx, a0: g.a, b0: g.b, moved: false,
               view0: tl.zoom ? tl.zoom.view() : null, areaW: ca.right - ca.left };
      e.preventDefault();
    });
    if (tl.zoom) cv.addEventListener('wheel', e => {
      if (!charts[key] || !state.ds) return;
      const horiz = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (!(e.ctrlKey || e.metaKey) && !(horiz && tl.zoom.zoomed())) return; // molette seule : défilement de la page
      e.preventDefault();
      const g = geo(e);
      if (horiz) { const [lo, hi] = tl.zoom.view(); tl.zoom.pan(Math.sign(e.deltaX) * Math.max(1, Math.round((hi - lo + 1) * 0.1))); }
      else tl.zoom.at(g.idx, e.deltaY < 0);
    }, { passive: false });
    cv.addEventListener('mousemove', e => {
      if (!charts[key] || drag || !state.ds) return;
      const g = geo(e);
      cv.style.cursor = g.zone === 'l' || g.zone === 'r' ? 'ew-resize' : g.zone === 'm' ? 'grab' : (tl.clickable ? 'pointer' : tl.zoom && tl.zoom.zoomed() ? 'move' : 'default');
      tl.hover(state.ds.rows[g.idx].date);
    });
    cv.addEventListener('mouseleave', () => { if (!drag) tl.hover(null); });
    window.addEventListener('mousemove', e => {
      if (!drag || !charts[key]) return;
      const g = geo(e), n = state.ds.rows.length;
      if (Math.abs(g.x - drag.x0) > 4) drag.moved = true;
      if (!drag.moved) return;
      if (drag.mode === 'n') {
        // Hors de la zone : déplacement de la vue quand le graphique est zoomé
        if (tl.zoom && tl.zoom.zoomed() && drag.view0) {
          const perBar = drag.areaW / (drag.view0[1] - drag.view0[0] + 1);
          const shift = Math.round((drag.x0 - g.x) / perBar);
          cv.style.cursor = 'grabbing';
          tl.zoom.set([drag.view0[0] + shift, drag.view0[1] + shift]);
        }
        return;
      }
      cv.style.cursor = drag.mode === 'm' ? 'grabbing' : 'ew-resize';
      const d = g.idx - drag.i0, minLen = key === 'suivi' ? 0 : 2;
      let na = drag.a0, nb = drag.b0;
      if (drag.mode === 'm') { const len = drag.b0 - drag.a0; na = Math.max(0, Math.min(n - 1 - len, drag.a0 + d)); nb = na + len; }
      if (drag.mode === 'l') na = Math.max(0, Math.min(drag.b0 - minLen, drag.a0 + d));
      if (drag.mode === 'r') nb = Math.min(n - 1, Math.max(drag.a0 + minLen, drag.b0 + d));
      const [ca, cb] = tl.range();
      if (na !== ca || nb !== cb) { tl.set(na, nb); charts[key].update('none'); schedule(); }
    });
    window.addEventListener('mouseup', async () => {
      if (!drag) return;
      const d = drag; drag = null;
      if (!d.moved && tl.clickable && charts[key]) {
        const r = state.ds.rows[d.i0];
        if (r && !r.excluded) await toggleExclusion(tl.y(), r.date);
      }
    });
  }

  function setActive(chart, idx, dsIndex = 0) {
    if (!chart) return;
    const els = idx == null ? [] : [{ datasetIndex: dsIndex, index: idx }];
    chart.setActiveElements(els);
    const meta = idx == null ? null : chart.getDatasetMeta(dsIndex).data[idx];
    chart.tooltip.setActiveElements(els, meta ? { x: meta.x, y: meta.y } : { x: 0, y: 0 });
    chart.update('none');
  }
  function highlightBar(date) {
    const idx = date == null ? -1 : idxOf(date);
    setActive(charts.bars, idx < 0 ? null : idx);
  }

  // ---------- Rendu : Corrélations ----------
  function renderCorrelations() {
    if (!state.ds) return;
    const keys = cols(), ys = cols('conso');
    const sy = $('scatter-y').value, sx = $('scatter-x').value;
    $('scatter-y').innerHTML = ys.map(k => `<option value="${esc(k)}">${esc(label(k))}</option>`).join('');
    $('scatter-x').innerHTML = keys.map(k => `<option value="${esc(k)}">${esc(label(k))}</option>`).join('');
    if (ys.includes(sy)) $('scatter-y').value = sy;
    $('scatter-x').value = keys.includes(sx) ? sx : (cols('facteur')[0] || keys[1] || keys[0]);
    renderPicks('corr');
    renderMatrix();
    renderScatter();
  }

  function renderMatrix() {
    const keys = cols(), ys = cols('conso');
    const [a, b] = getRange('corr'), from = state.ds.rows[a].date, to = state.ds.rows[b].date;
    const nz = $('corr-nonzero').checked;
    const pairR = (y, x) => {
      const pts = rowsIn(from, to, [x, y], y, curUnit(), nz && colType(x) === 'facteur' ? x : null);
      return Stats.pearson(pts.map(r => val(r, y)), pts.map(r => val(r, x)));
    };
    let html = `<tr><th></th>${keys.map(k => `<th>${esc(label(k))}</th>`).join('')}</tr>`;
    ys.forEach(y => {
      html += `<tr><th>${esc(label(y))}</th>` + keys.map(x => {
        if (x === y) return '<td class="diag">–</td>';
        const r = pairR(y, x), r2 = r * r;
        const bg = isFinite(r2) ? `rgba(0,180,183,${(r2 * 0.9).toFixed(2)})` : 'transparent';
        const fg = r2 > 0.5 ? '#fff' : 'inherit';
        const sel = $('scatter-y').value === y && $('scatter-x').value === x ? ' sel' : '';
        return `<td class="cell${sel}" data-y="${esc(y)}" data-x="${esc(x)}" style="background:${bg};color:${fg}" title="r = ${fmt(r, 3)}">${fmt(r2, 2)}${r < 0 ? ' (−)' : ''}</td>`;
      }).join('') + '</tr>';
    });
    $('corr-matrix').innerHTML = html;
    $('corr-matrix').querySelectorAll('td.cell').forEach(td => td.addEventListener('click', () => {
      $('scatter-y').value = td.dataset.y; $('scatter-x').value = td.dataset.x; renderMatrix(); renderScatter();
    }));
  }

  // Régression à une variable selon la forme choisie : linéaire, seuil (point de changement) ou quadratique
  function simpleFit(pts, form = 'lin') {
    const inc = pts.filter(p => !p.out);
    if (inc.length < 4) return null;
    const ys = inc.map(p => p.y), xs = inc.map(p => p.x);
    if (form === 'carre') {
      const m = Stats.ols(ys, { x: xs, x2: xs.map(v => v * v) });
      if (m.error) return null;
      return { ...m, form, predict: v => m.coefs[0] + m.coefs[1] * v + m.coefs[2] * v * v,
        eq: `y = ${smartFmt(m.coefs[0])} ${sgn(m.coefs[1])} ${smartFmt(Math.abs(m.coefs[1]))} × x ${sgn(m.coefs[2])} ${smartFmt(Math.abs(m.coefs[2]))} × x²` };
    }
    if (form === 'seuil') {
      const sorted = [...xs].sort((a, b) => a - b), minAbove = Math.max(3, Math.ceil(sorted.length * 0.15));
      const lo = sorted[0], hi = sorted[sorted.length - minAbove - 1];
      if (!(hi > lo)) return null;
      const fitAt = sv => Stats.ols(ys, { h: xs.map(v => Math.max(0, v - sv)) }, true, 1);
      let best = null;
      const scan = (a, b, steps) => { for (let i = 0; i <= steps; i++) { const sv = a + (b - a) * i / steps, m = fitAt(sv); if (!m.error && (!best || m.sse < best.m.sse)) best = { sv, m }; } };
      scan(lo, hi, 80);
      const step = (hi - lo) / 80; scan(Math.max(lo, best ? best.sv - step : lo), Math.min(hi, best ? best.sv + step : hi), 40);
      if (!best) return null;
      const sv = Math.round(best.sv * 10) / 10, m = fitAt(sv);
      return { ...m, form, s: sv, predict: v => m.coefs[0] + m.coefs[1] * Math.max(0, v - sv),
        eq: `y = ${smartFmt(m.coefs[0])} ${sgn(m.coefs[1])} ${smartFmt(Math.abs(m.coefs[1]))} × max(0, x − ${fmt(sv, 1)})` };
    }
    const m = Stats.ols(ys, { x: xs });
    if (m.error) return null;
    return { ...m, form: 'lin', predict: v => m.coefs[0] + m.coefs[1] * v, eq: `y = ${smartFmt(m.coefs[0])} ${sgn(m.coefs[1])} ${smartFmt(Math.abs(m.coefs[1]))} × x` };
  }
  const sgn = v => (v < 0 ? '−' : '+');
  const corrForm = () => (colType($('scatter-x').value) === 'facteur' && !transformOf($('scatter-x').value) ? $('corr-form').value : 'lin');

  function scatterPoints() {
    const y = $('scatter-y').value, x = $('scatter-x').value, ex = exclFor(y);
    const [a, b] = getRange('corr'), nz = $('corr-nonzero').checked;
    return state.ds.rows.slice(a, b + 1)
      .filter(r => !r.excluded && isFinite(val(r, x)) && isFinite(val(r, y)) && !(nz && val(r, x) === 0))
      .map(r => ({ x: val(r, x), y: val(r, y), date: r.date, out: ex.has(r.date) }));
  }

  function renderScatter(withBars = true) {
    const y = $('scatter-y').value, x = $('scatter-x').value;
    if (!y || !x) return;
    const pts = scatterPoints();
    state.corrPts = pts;
    const k = Math.max(0.1, (+$('rmse-k').value || 200) / 100);
    const m = x !== y ? simpleFit(pts, corrForm()) : null;
    $('corr-form').disabled = !(colType(x) === 'facteur' && !transformOf(x));
    const nOut = pts.filter(p => p.out).length, cy = colorOf(y);

    const sc = [{
      label: t('Périodes'), type: 'scatter', data: pts.map(p => ({ x: p.x, y: p.y, date: p.date, out: p.out })),
      pointRadius: 5, pointHoverRadius: 8,
      backgroundColor: pts.map(p => (p.out ? '#fff' : rgba(cy, 0.8))),
      borderColor: pts.map(p => (p.out ? '#9aa7b1' : cy)), borderWidth: 1.5,
      hoverBackgroundColor: HILITE, hoverBorderColor: HILITE,
    }];
    let info = '';
    if (m) {
      const xs = pts.map(p => p.x), lo = Math.min(...xs), hi = Math.max(...xs);
      // Courbe échantillonnée (droite, point de changement ou parabole), coude inclus
      const xsC = Array.from({ length: 81 }, (_, i) => lo + (hi - lo) * i / 80);
      if (m.s != null && m.s > lo && m.s < hi) xsC.push(m.s);
      xsC.sort((p1, p2) => p1 - p2);
      const line = off => xsC.map(v => ({ x: v, y: m.predict(v) + off }));
      sc.push({ label: m.form === 'seuil' ? t('Régression à seuil') : m.form === 'carre' ? t('Régression quadratique') : t('Régression'), type: 'line', data: line(0), borderColor: '#212b36', pointRadius: 0, borderWidth: 2 });
      sc.push({ label: `± ${fmt(k * 100)}${PCT} RMSE`, type: 'line', data: line(k * m.rmse), borderColor: '#9aa7b1', borderDash: [5, 5], pointRadius: 0, borderWidth: 1 });
      sc.push({ label: '', type: 'line', data: line(-k * m.rmse), borderColor: '#9aa7b1', borderDash: [5, 5], pointRadius: 0, borderWidth: 1 });
      info = `${m.eq} &nbsp;·&nbsp; R² = <b class="${m.r2 >= 0.75 ? 'good' : 'warn'}">${fmt(m.r2, 3)}</b> &nbsp;·&nbsp; RMSE = ${autoFmt(m.rmse)} &nbsp;·&nbsp; CV(RMSE) = <span class="${m.cvrmse < 0.2 ? 'good' : 'warn'}">${pct(m.cvrmse)}</span> &nbsp;·&nbsp; n = ${m.n}${m.form === 'seuil' ? ' &nbsp;·&nbsp; ' + t('seuil = <b>{s}</b> (1 ddl en moins)', { s: fmt(m.s, 1) }) : ''}`;
      state.corrFit = m;
    }
    if (nOut) info += ` &nbsp;·&nbsp; <span class="warn">${t('{n} période(s) exclue(s) pour cette consommation', { n: nOut })}</span>`;
    $('scatter-info').innerHTML = info;

    makeChart('scatter', $('chart-scatter'), {
      type: 'scatter', data: { datasets: sc },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        onHover: (evt, els, chart) => {
          const el = els.find(e => e.datasetIndex === 0);
          chart.canvas.style.cursor = el ? 'pointer' : 'default';
          highlightBar(el ? pts[el.index].date : null);
        },
        onClick: (evt, els) => { const el = els.find(e => e.datasetIndex === 0); if (el) toggleExclusion(y, pts[el.index].date); },
        plugins: {
          legend: { labels: { filter: l => l.text !== '' } },
          tooltip: { filter: i => i.datasetIndex === 0, callbacks: { label: c => kv(periodLabel(c.raw.date), `x = ${autoFmt(c.raw.x)}, y = ${autoFmt(c.raw.y)}`) + (c.raw.out ? ' ' + t('(exclue)') : '') } },
        },
        scales: { x: { type: 'linear', beginAtZero: true, title: { display: true, text: label(x) } }, y: { beginAtZero: true, title: { display: true, text: label(y) }, ticks: { callback: v => autoFmt(v) } } },
      },
    });
    if (withBars) renderTimeline('bars');
    else if (charts.bars) charts.bars.update('none');
  }

  async function toggleExclusion(y, date) {
    const ds = state.ds, set = exclFor(y);
    set.has(date) ? set.delete(date) : set.add(date);
    ds.excl[y] = [...set].sort();
    await saveDs();
    // Les deux onglets partagent les exclusions
    if ($('scatter-y').value === y) { renderMatrix(); renderScatter(); }
    if ($('model-y').value === y) { if (charts.ref) charts.ref.update('none'); if (state.fit && state.fit.y === y) fitModel(); }
  }

  async function applyRmseFilter() {
    const y = $('scatter-y').value, pts = scatterPoints(), m = simpleFit(pts, corrForm());
    if (!m) return;
    const k = Math.max(0.1, (+$('rmse-k').value || 200) / 100);
    const set = exclFor(y);
    let n = 0;
    pts.filter(p => !p.out).forEach(p => { if (Math.abs(p.y - m.predict(p.x)) > k * m.rmse) { set.add(p.date); n++; } });
    state.ds.excl[y] = [...set].sort();
    await saveDs();
    renderMatrix(); renderScatter();
    if (!n) $('scatter-info').innerHTML += ' &nbsp;·&nbsp; ' + t('aucun point au-delà du seuil');
  }

  async function resetExclusions() {
    delete state.ds.excl[$('scatter-y').value];
    await saveDs();
    renderMatrix(); renderScatter();
  }

  const factorIdx = res => res.terms.map((_, i) => i).filter(i => !(res.intercept && i === 0));

  // ---------- Rendu : Modèle ----------
  function renderModelTab() {
    if (!state.ds) return;
    const ys = cols('conso'), fs = cols('facteur');
    const cur = $('model-y').value;
    $('model-y').innerHTML = ys.map(k => `<option value="${esc(k)}">${esc(label(k))}</option>`).join('');
    if (ys.includes(cur)) $('model-y').value = cur;
    const checked = new Set([...$('model-factors').querySelectorAll('input:checked')].map(i => i.value));
    $('model-factors').innerHTML = fs.map(f => `<label class="check" title="${esc(termLabel(f))}"><input type="checkbox" value="${esc(f)}" ${checked.has(f) ? 'checked' : ''}> ${esc(termLabel(f))}</label>`).join('')
      || `<span class="muted">${t("Aucune colonne définie comme facteur d'influence (onglet Données).")}</span>`;
    ['model-nonzero', 'fit-y2'].forEach(id => {
      const v = $(id).value;
      $(id).innerHTML = `<option value="">${id === 'fit-y2' ? t('(aucun)') : t('(aucun facteur)')}</option>` + fs.map(f => `<option value="${esc(f)}">${esc(colName(f))}</option>`).join('');
      if (fs.includes(v)) $(id).value = v;
    });
    renderNonLinear();
    renderPicks('ref');
    renderTimeline('ref');
  }

  // ov : seuils testés { clé du facteur à seuil : valeur } (sinon seuils enregistrés)
  function currentFit(factors, ov = {}) {
    const y = $('model-y').value, [a, b] = getRange('ref'), unit = curUnit();
    const from = state.ds.rows[a].date, to = state.ds.rows[b].date, nz = $('model-nonzero').value || null;
    const rows = rowsIn(from, to, [y, ...factors], y, unit, nz);
    const X = {}; factors.forEach(f => { X[f] = rows.map(r => fval(r, f, unit, ov)); });
    const extra = factors.filter(isSeuil).length; // chaque seuil estimé = un paramètre de plus
    const res = Stats.ols(rows.map(r => val(r, y)), X, $('model-intercept').checked, extra);
    return { res, rows, y, from, to, unit, nz, ov, nExcl: [...exclFor(y)].filter(d => d >= from && d <= to).length };
  }

  // Recherche du seuil qui minimise la somme des carrés des résidus (balayage puis affinage)
  function optimizeThreshold(key, factors, ov = {}) {
    const t = transformOf(key); if (!t) return null;
    const y = $('model-y').value, [a, b] = getRange('ref'), unit = curUnit();
    const rows = rowsIn(state.ds.rows[a].date, state.ds.rows[b].date, [y, t.base], y, unit, $('model-nonzero').value || null);
    const xs = rows.map(r => val(r, t.base, unit)).sort((p, q) => p - q);
    if (xs.length < 5) return null;
    const minAbove = Math.max(3, Math.ceil(xs.length * 0.15)); // garder assez de points au-delà du seuil
    const lo = xs[0], hi = xs[xs.length - minAbove - 1];
    if (!(hi > lo)) return null;
    const fs = factors.includes(key) ? factors : [...factors, key];
    const sse = sv => { const r = currentFit(fs, { ...ov, [key]: sv }).res; return r.error ? Infinity : r.sse; };
    let best = lo, bestE = Infinity;
    const scan = (from, to, steps) => { for (let i = 0; i <= steps; i++) { const sv = from + (to - from) * i / steps, e = sse(sv); if (e < bestE) { bestE = e; best = sv; } } };
    scan(lo, hi, 60);
    const step = (hi - lo) / 60;
    scan(Math.max(lo, best - step), Math.min(hi, best + step), 30);
    return Math.round(best * 10) / 10;
  }

  function renderNonLinear() {
    const ds = state.ds;
    const bases = ds.columns.filter(c => c.type === 'facteur' && !c.transform).map(c => c.key);
    const cur = $('nl-base').value;
    $('nl-base').innerHTML = bases.map(k => `<option value="${esc(k)}">${esc(colName(k))}</option>`).join('');
    if (bases.includes(cur)) $('nl-base').value = cur;
    const list = ds.transforms || [];
    $('nl-list').innerHTML = list.length ? `<tr><th>${t('Facteur')}</th><th>${t('Forme')}</th><th>${t('Seuil s')}</th><th></th></tr>` + list.map((tf, i) => `
      <tr><td>${esc(colName(tf.base))}</td><td>${DAY_TYPES[tf.kind] ? `X × [${t(DAY_TYPES[tf.kind].label)}]` : tf.kind === 'seuil' ? 'max(0, X − s)' : 'X²'}</td>
      <td>${tf.kind === 'seuil' ? `<input type="number" step="0.1" class="num" data-s="${i}" value="${tf.s}"> <button class="secondary" data-opt="${i}" title="${esc(t("Rechercher le seuil qui minimise l'erreur du modèle"))}">${t('Optimiser')}</button>` : '–'}</td>
      <td><button class="link" data-del="${i}" title="${esc(t('Supprimer'))}">✕</button></td></tr>`).join('') : '';
    $('nl-list').querySelectorAll('input[data-s]').forEach(inp => inp.addEventListener('change', async () => {
      const v = parseFloat(inp.value); if (!isFinite(v)) return;
      list[+inp.dataset.s].s = v; await transformsChanged();
    }));
    $('nl-list').querySelectorAll('button[data-opt]').forEach(btn => btn.addEventListener('click', async () => {
      const tf = list[+btn.dataset.opt];
      const others = checkedFactors().filter(f => f !== tf.key && f !== tf.base && transformOf(f)?.base !== tf.base);
      const sv = optimizeThreshold(tf.key, others);
      if (sv == null) { msg('model-msg', t('Seuil introuvable : pas assez de points sur la période de référence.'), 'err'); return; }
      tf.s = sv; await transformsChanged();
      msg('model-msg', t('Seuil optimal pour {base} : {s}.', { base: colName(tf.base), s: fmt(sv, 1) }), 'ok');
    }));
    $('nl-list').querySelectorAll('button[data-del]').forEach(btn => btn.addEventListener('click', async () => {
      list.splice(+btn.dataset.del, 1); await transformsChanged();
    }));
  }
  const checkedFactors = () => [...$('model-factors').querySelectorAll('input:checked')].map(i => i.value);
  async function transformsChanged(check = [], uncheck = []) {
    const keep = new Set(checkedFactors()); check.forEach(k => keep.add(k)); uncheck.forEach(k => keep.delete(k));
    enrich(); await saveDs();
    renderAll(false);
    $('model-factors').querySelectorAll('input').forEach(i => { i.checked = keep.has(i.value); });
    if (state.fit || check.length) fitModel();
  }
  async function addTransform() {
    const ds = state.ds, base = $('nl-base').value, kind = $('nl-kind').value;
    if (!base) return;
    if (kind === 'jour') return addDayTypeSplit(base);
    const key = tfKey(base, kind);
    if ((ds.transforms || []).some(x => x.key === key)) { msg('model-msg', t('Ce facteur existe déjà (voir la liste).'), 'err'); return; }
    ds.transforms = ds.transforms || [];
    const tf = { key, base, kind, s: 0 };
    ds.transforms.push(tf);
    enrich();
    if (kind === 'seuil') {
      // Modèle à point de changement : remplace le facteur linéaire, seuil optimisé avec les autres facteurs cochés
      const others = checkedFactors().filter(f => f !== base && transformOf(f)?.base !== base);
      const sv = optimizeThreshold(key, others);
      if (sv == null) { ds.transforms.pop(); enrich(); msg('model-msg', t('Seuil introuvable : pas assez de points sur la période de référence.'), 'err'); return; }
      tf.s = sv;
      await transformsChanged([key], [base]);
      msg('model-msg', t('Facteur « max(0, {base} − {s}) » ajouté (seuil optimisé) à la place de « {base} ». Le seuil compte comme un paramètre estimé : un degré de liberté en moins.', { base: colName(base), s: fmt(sv, 1) }), 'ok');
    } else {
      await transformsChanged([key, base], []);
      msg('model-msg', t("Facteur « {base}² » ajouté avec « {base} » (modèle quadratique). Attention à l'extrapolation hors de la plage de référence.", { base: colName(base) }), 'ok');
    }
  }

  // Répartition d'un facteur par type de jour : X les jours ouvrés, X les jours non ouvrés, X les jours de relance.
  // X = X(ouvrés) + X(non ouvrés) : le facteur d'origine est décoché pour éviter la colinéarité.
  // X(relance) est un supplément ajouté à X(ouvrés) les jours de relance.
  async function addDayTypeSplit(base) {
    const ds = state.ds;
    if (ds.granularity !== 'jour') {
      msg('model-msg', t('La répartition par type de jour demande des données journalières (données actuelles au pas « {gran} ») : sur une semaine ou un mois, on ne sait pas quels jours portent le facteur.', { gran: granName(ds.granularity) }), 'err');
      return;
    }
    if (DAY_TYPES[transformOf(base)?.kind] || Object.values(DAY_TYPES).some(d => d.col === base)) {
      msg('model-msg', t('Ce facteur ne peut pas être réparti par type de jour.'), 'err'); return;
    }
    ds.transforms = ds.transforms || [];
    const keys = Object.keys(DAY_TYPES).map(kind => {
      const key = tfKey(base, kind);
      if (!ds.transforms.some(t => t.key === key)) ds.transforms.push({ key, base, kind, s: 0 });
      return key;
    });
    await transformsChanged([...keys, 'Jours ouvrés'].filter(k => cols('facteur').includes(k) || keys.includes(k)), [base]);
    msg('model-msg', t("« {base} » réparti par type de jour : {keys}, cochés avec « {jo} » à la place de « {base} ». Le terme de relance s'ajoute au terme des jours ouvrés les jours de relance (lundi, lendemain de férié) ; le décocher s'il n'est pas significatif.",
      { base: colName(base), keys: keys.map(k => quote(colName(k))).join(', '), jo: colName('Jours ouvrés') }), 'ok');
  }

  function fitModel() {
    const factors = [...$('model-factors').querySelectorAll('input:checked')].map(i => i.value);
    if (!factors.length) { msg('model-msg', t("Coche au moins un facteur d'influence."), 'err'); return; }
    const fit = currentFit(factors);
    const { res } = fit;
    if (res.error) { msg('model-msg', res.error, 'err'); state.fit = null; return; }
    const notes = [];
    if (fit.nExcl) notes.push(t('{n} période(s) exclue(s) manuellement pour cette consommation', { n: fit.nExcl }));
    if (fit.nz) notes.push(t('périodes où « {f} » = 0 ignorées : modèle valable seulement quand ce facteur est non nul', { f: colName(fit.nz) }));
    if (res.extra) notes.push(t('{n} seuil(s) estimé(s) compté(s) comme paramètre(s) : {n} degré(s) de liberté en moins', { n: res.extra }));
    msg('model-msg', notes.length ? notes.join(' · ') + '.' : '');
    state.fit = fit;
    const u = UNITS[fit.unit].label;
    $('model-eq').className = 'equation';
    $('model-eq').innerHTML = `<b>${esc(label(fit.y))}</b> = ${esc(rhs(res.terms, res.coefs, res.intercept, termLabel))}`;

    const kpi = (lab, v, tip = '', ok) => `<div class="kpi ${ok === undefined ? '' : ok ? 'ok' : 'bad'}" title="${tip}"><div class="v">${v}</div><div class="l">${lab}</div></div>`;
    $('model-kpis').innerHTML =
      kpi(t('R² (après filtres)'), fmt(res.r2, 3), t('Calculé sur les périodes retenues, après exclusions et filtres. Vert si ≥ 0,75'), res.r2 >= 0.75) +
      kpi(`RMSE (${u})`, autoFmt(res.rmse), t('Erreur type de la régression : racine(somme des résidus² / degrés de liberté)')) +
      kpi('CV(RMSE)', pct(res.cvrmse), t('RMSE / consommation moyenne de la période. Vert si < 20 %'), res.cvrmse < 0.2) +
      kpi(t('Degrés de liberté'), res.df, t('n − nombre de paramètres estimés (constante et seuils compris)')) +
      kpi(t('Points (n)'), res.n);

    const sumY = Stats.sum(fit.rows.map(r => val(r, fit.y)));
    const contrib = res.terms.map((n, i) => (res.intercept && i === 0) ? res.coefs[i] * res.n : res.coefs[i] * Stats.sum(fit.rows.map(r => val(r, n))));
    const sumC = Stats.sum(contrib);
    $('model-coefs').innerHTML = `<tr><th>${t('Terme')}</th><th>${t('Coefficient')}</th><th>${t('Erreur std')}</th><th title="${esc(t('Coefficient / erreur standard'))}">${t('t de Student')}</th><th title="${esc(t('Constante × n, ou coefficient × somme du facteur sur la période de référence'))}">${t('Contribution ({u})', { u })}</th><th title="${esc(t('Contribution / consommation totale de la période de référence'))}">${t('Part de la conso.')}</th></tr>` +
      res.terms.map((n, i) => {
        const isConst = res.intercept && i === 0;
        return `<tr><td>${isConst ? t('Constante (talon)') : esc(termLabel(n))}</td><td>${smartFmt(res.coefs[i])}</td><td>${smartFmt(res.se[i])}</td><td class="${Math.abs(res.tStat[i]) > 2 ? 'tgood' : 'tbad'}" title="${esc(t('Vert si |t| > 2'))}"><b>${fmt(res.tStat[i], 2)}</b></td><td>${autoFmt(contrib[i])}</td><td>${pct(contrib[i] / sumY)}</td></tr>`;
      }).join('') +
      `<tr class="total"><td>${t('Total modélisé')}</td><td colspan="3" class="muted small">${t('consommation réelle de la période : {v} {u}', { v: autoFmt(sumY), u })}</td><td>${autoFmt(sumC)}</td><td>${pct(sumC / sumY)}</td></tr>`;

    $('model-save').classList.remove('hidden');
    // Nom proposé : mis à jour à chaque calcul (consommation, facteurs), sauf si l'utilisateur a saisi son propre nom
    const auto = `${colName(fit.y).replace(/\s*\(.*\)/, '')} (${u}) – ${factors.map(f => colName(f)).join(' + ')}`;
    const curName = $('model-name').value.trim();
    if (!curName || curName === state.autoName) $('model-name').value = auto;
    state.autoName = auto;

    // Toute la période de référence ; périodes exclues en gris
    const ex = exclFor(fit.y), cy = colorOf(fit.y);
    const all = state.ds.rows.filter(r => !r.excluded && r.date >= fit.from && r.date <= fit.to &&
      [fit.y, ...res.factors].every(k => isFinite(val(r, k))) && (!fit.nz || val(r, fit.nz) !== 0));
    const termVal = (r, i) => (res.intercept && i === 0) ? res.coefs[0] : res.coefs[i] * val(r, res.terms[i]);
    const pred = r => Stats.sum(res.terms.map((_, i) => termVal(r, i)));
    const f2 = $('fit-y2').value;
    const fitDs = [
      { label: t('Réel'), data: all.map(r => val(r, fit.y)), borderColor: cy, backgroundColor: cy,
        pointRadius: all.map(r => (ex.has(r.date) ? 5 : 3)), pointBackgroundColor: all.map(r => (ex.has(r.date) ? '#fff' : cy)),
        pointBorderColor: all.map(r => (ex.has(r.date) ? '#9aa7b1' : cy)) },
      { label: t('Modélisé'), data: all.map(pred), borderColor: '#212b36', backgroundColor: '#212b36', borderDash: [6, 4], pointRadius: 2 },
    ];
    if (f2) fitDs.push({ ...y2Dataset(f2, all), borderDash: [2, 3] });
    const fitOpt = baseOptions({ yTitle: label(fit.y), y2: !!f2 });
    if (f2) fitOpt.scales.y2.title = { display: true, text: t("Facteur d'influence choisi") };
    makeChart('fit', $('chart-fit'), { type: 'line', data: { labels: all.map(r => periodLabel(r.date)), datasets: fitDs }, options: fitOpt });

    // Décomposition : talon + part de chaque facteur
    const termColor = i => (res.intercept && i === 0) ? '#b8b6bd' : colorOf(res.terms[i]);
    const dec = res.terms.map((n, i) => ({
      type: 'bar', label: (res.intercept && i === 0) ? t('Talon (constante)') : t('Part {term}', { term: termLabel(n) }), data: all.map(r => termVal(r, i)),
      backgroundColor: termColor(i), stack: 'modele', order: 2,
    }));
    dec.push({ type: 'line', label: t('Réel'), data: all.map(r => val(r, fit.y)), borderColor: cy, backgroundColor: cy, pointRadius: 2, stack: 'reel', order: 1 });
    const decOpt = baseOptions({ yTitle: label(fit.y) });
    decOpt.scales.x = { stacked: true }; decOpt.scales.y.stacked = true;
    makeChart('decomp', $('chart-decomp'), { data: { labels: all.map(r => periodLabel(r.date)), datasets: dec }, options: decOpt });
  }

  function bestCombos() {
    try {
      let pool = [...$('model-factors').querySelectorAll('input:checked')].map(i => i.value);
      if (pool.length < 2) pool = cols('facteur');
      if (!pool.length) { msg('model-msg', t("Aucun facteur d'influence disponible."), 'err'); return; }
      if (pool.length > 10) { msg('model-msg', t('Trop de facteurs (max 10) : coche ceux à tester.'), 'err'); return; }
      const reopt = $('best-reopt').checked;
      const tried = Stats.subsets(pool).map(fs => {
        const ov = {};
        if (reopt) fs.filter(isSeuil).forEach(k => { const sv = optimizeThreshold(k, fs, ov); if (sv != null) ov[k] = sv; });
        return { fs, ov, res: currentFit(fs, ov).res };
      });
      const results = tried.filter(o => !o.res.error);
      // Facteurs tous significatifs (|t| > 2)
      results.forEach(o => { o.sig = factorIdx(o.res).every(j => Math.abs(o.res.tStat[j]) > 2); });
      state.best = { results, pool, sort: state.bestSort || { key: 'adjR2', dir: -1 } };
      const card = $('best-card');
      card.classList.remove('hidden');
      renderBest();
      const skipped = tried.length - results.length;
      msg('model-msg', skipped ? t('{n} combinaison(s) testée(s), {k} non calculable(s) : résultats ci-dessous.', { n: tried.length, k: skipped })
        : t('{n} combinaison(s) testée(s) : résultats ci-dessous.', { n: tried.length }), 'ok');
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      msg('model-msg', t('Erreur pendant le test des combinaisons : {e}', { e: e.message }), 'err');
    }
  }

  // Tableau des combinaisons testées : filtres (nombre de facteurs, facteur présent, R² minimum, significativité),
  // tri par colonne (clic sur l'en-tête, second clic = ordre inverse), nombre de lignes affichées
  const BEST_COLS = [
    { key: 'nf', label: () => t('Facteurs'), val: o => o.fs.length, dir: 1 },
    { key: 'r2', label: () => 'R²', val: o => o.res.r2, dir: -1 },
    { key: 'adjR2', label: () => t('R² ajusté'), val: o => o.res.adjR2, dir: -1 },
    { key: 'rmse', label: () => 'RMSE', val: o => o.res.rmse, dir: 1 },
    { key: 'cvrmse', label: () => 'CV(RMSE)', val: o => o.res.cvrmse, dir: 1 },
  ];
  function renderBest() {
    const B = state.best; if (!B) return;
    const { results, pool } = B;
    // Listes de choix des filtres (valeur gardée si elle existe encore)
    const fill = (id, opts) => { const el = $(id), v = el.value; el.innerHTML = opts.map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join(''); el.value = opts.some(([k]) => k === v) ? v : ''; };
    const maxNf = Math.max(0, ...results.map(o => o.fs.length));
    fill('best-nf', [['', t('Tous')], ...Array.from({ length: maxNf }, (_, i) => [String(i + 1), String(i + 1)])]);
    fill('best-has', [['', t('Tous')], ...pool.map(f => [f, termLabel(f)])]);
    const nf = +$('best-nf').value || 0, has = $('best-has').value, sig = $('best-sig').checked;
    const r2min = parseFloat(String($('best-r2min').value).replace(',', '.'));
    const limit = +$('best-limit').value;
    const col = BEST_COLS.find(c => c.key === B.sort.key) || BEST_COLS[2];
    const shown = results.map((o, i) => ({ o, i }))
      .filter(({ o }) => (!nf || o.fs.length === nf) && (!has || o.fs.includes(has)) && (!sig || o.sig) && (!isFinite(r2min) || o.res.r2 >= r2min))
      .sort((a, b) => B.sort.dir * (col.val(a.o) - col.val(b.o)) || b.o.res.adjR2 - a.o.res.adjR2);
    const rows = limit ? shown.slice(0, limit) : shown;
    $('best-count').textContent = results.length
      ? t('{n} combinaison(s) affichée(s) sur {k} filtrée(s), {total} calculée(s).', { n: rows.length, k: shown.length, total: results.length }) : '';
    const arrow = c => (c.key === B.sort.key ? (B.sort.dir < 0 ? ' ▼' : ' ▲') : '');
    const head = `<tr>${BEST_COLS.map(c => `<th class="sortable${c.key === B.sort.key ? ' sorted' : ''}" data-sort="${c.key}">${esc(c.label())}${arrow(c)}</th>`).join('')}<th>${t('t de Student par facteur')}</th></tr>`;
    const empty = msgText => `<tr><td colspan="6" class="muted">${msgText}</td></tr>`;
    $('best-table').innerHTML = head + (!results.length
      ? empty(t('Aucune combinaison calculable (pas assez de points, ou facteurs constants / colinéaires sur la période).'))
      : !rows.length ? empty(t('Aucune combinaison ne correspond aux filtres.'))
        : rows.map(({ o, i }) => {
          const ts = factorIdx(o.res).map(j => `${esc(termLabel(o.res.terms[j], o.ov))}${FR ? ' : ' : ': '}<b class="${Math.abs(o.res.tStat[j]) > 2 ? 'good' : 'warn'}">${fmt(o.res.tStat[j], 2)}</b>`).join(' · ');
          return `<tr class="clickable" data-i="${i}"><td>${esc(o.fs.map(f => termLabel(f, o.ov)).join(' + '))}</td><td class="${o.res.r2 >= 0.75 ? 'good' : 'warn'}">${fmt(o.res.r2, 3)}</td><td>${fmt(o.res.adjR2, 3)}</td><td>${autoFmt(o.res.rmse)}</td><td class="${o.res.cvrmse < 0.2 ? 'good' : 'warn'}">${pct(o.res.cvrmse)}</td><td class="tlist">${ts}</td></tr>`;
        }).join(''));
    $('best-table').querySelectorAll('th.sortable').forEach(th => th.addEventListener('click', () => {
      const c = BEST_COLS.find(x => x.key === th.dataset.sort);
      B.sort = state.bestSort = B.sort.key === c.key ? { key: c.key, dir: -B.sort.dir } : { key: c.key, dir: c.dir };
      renderBest();
    }));
    $('best-table').querySelectorAll('tr.clickable').forEach(tr => tr.addEventListener('click', async () => {
      const { fs, ov } = results[+tr.dataset.i];
      // Combinaison avec seuils réoptimisés : on applique ces seuils
      if (Object.keys(ov).length) { Object.entries(ov).forEach(([k, sv]) => { const t = transformOf(k); if (t) t.s = sv; }); enrich(); await saveDs(); renderAll(false); }
      $('model-factors').querySelectorAll('input').forEach(inp => { inp.checked = fs.includes(inp.value); });
      $('model-name').value = '';
      fitModel();
      $('model-eq').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
  }

  async function saveModel() {
    const f = state.fit; if (!f) return;
    const r = f.res;
    const model = {
      id: Date.now().toString(36), name: $('model-name').value.trim() || t('IPE sans nom'),
      site: state.ds.name, siteUuid: state.ds.siteUuid || null, installationUuid: state.ds.installationUuid || null,
      target: f.y, targetSid: colOf(f.y)?.sid || null, color: colorOf(f.y), unit: f.unit,
      ...targetIds(colOf(f.y)),
      factors: r.factors, intercept: r.intercept, coefs: r.coefs, terms: r.terms, inv: r.inv, df: r.df, nonZero: f.nz, extra: r.extra,
      // Formes non linéaires figées dans l'IPE (le suivi n'en dépend plus) et plages de la référence
      transforms: Object.fromEntries(r.factors.filter(transformOf).map(k => { const t = transformOf(k); return [k, { base: t.base, kind: t.kind, s: t.s }]; })),
      factorRange: Object.fromEntries(r.factors.map(k => { const b = transformOf(k)?.base || k; const v = f.rows.map(x => val(x, b, f.unit)); return [b, [Math.min(...v), Math.max(...v)]]; })),
      refFrom: f.from, refTo: f.to, granularity: state.ds.granularity,
      excludedDates: [...exclFor(f.y)].filter(d => d >= f.from && d <= f.to),
      site_params: { country: state.ds.site.country, holidays: state.ds.site.holidays, surface: state.ds.site.surface, schedule: state.ds.site.schedule },
      stats: { r2: r.r2, adjR2: r.adjR2, cvrmse: r.cvrmse, n: r.n, rmse: r.rmse, df: r.df }, created: new Date().toISOString(),
    };
    state.models.push(model);
    state.activeModelId = model.id;
    await saveModels();
    msg('model-msg', t("IPE « {name} » enregistré. Va dans l'onglet Suivi pour comparer réel et attendu.", { name: model.name }), 'ok');
    $('suivi-from').value = '';
  }

  // Corrélations -> Modèle & SER : même consommation, même facteur, même période, même filtre
  async function sendToModel() {
    const y = $('scatter-y').value, x = $('scatter-x').value, form = corrForm();
    if (colType(x) !== 'facteur') { $('scatter-info').innerHTML += ` &nbsp;·&nbsp; <span class="warn">${t("« {x} » n'est pas un facteur d'influence (rôle à changer dans l'onglet Données).", { x: esc(colName(x)) })}</span>`; return; }
    // Forme non linéaire : création (ou mise à jour) du facteur dérivé correspondant
    let check = [x];
    if (form !== 'lin') {
      const ds = state.ds, key = tfKey(x, form);
      ds.transforms = ds.transforms || [];
      let tf = ds.transforms.find(tt => tt.key === key);
      if (!tf) { tf = { key, base: x, kind: form, s: 0 }; ds.transforms.push(tf); }
      if (form === 'seuil' && state.corrFit && state.corrFit.s != null) tf.s = state.corrFit.s;
      enrich(); await saveDs(); renderModelTab();
      check = form === 'seuil' ? [key] : [x, key];
    }
    $('model-y').value = y;
    $('model-factors').querySelectorAll('input').forEach(inp => { inp.checked = check.includes(inp.value); });
    $('model-nonzero').value = $('corr-nonzero').checked ? x : '';
    const [a, b] = getRange('corr');
    setRange('ref', a, b);
    $('model-name').value = '';
    switchTab('modele');
    renderTimeline('ref');
    fitModel();
  }

  // ---------- Rendu : Suivi ----------
  const activeModel = () => state.models.find(x => x.id === state.activeModelId);
  // Retrouve la colonne d'un IPE même si le dashboard a changé de langue (itemid de l'usage)
  function resolveKey(key, sid, itemId = null) {
    return matchCol({ key, sid, itemId }, state.ds.columns)?.key || null;
  }
  const sameSite = m => sameSource(m);
  // Identifiants de l'usage suivi, communs au dashboard et au back-office (itemid ; -1 = total).
  // Consommation combinée : itemid de chaque usage qui la compose.
  function targetIds(col) {
    if (!col) return { targetItemId: null, targetParts: null };
    return {
      targetItemId: col.itemId ?? null,
      targetParts: col.combo ? col.parts.map(k => ({ key: k, itemId: colOf(k)?.itemId ?? null })) : null,
    };
  }

  /**
   * IPE enregistrés sans installation ni itemid (avant la v0.15) : complétés quand des données de leur site
   * sont chargées depuis le dashboard. Un site pouvant avoir plusieurs installations aux usages de même nom,
   * l'IPE n'est rattaché que si le modèle recalculé sur ces données redonne les coefficients enregistrés.
   * Renvoie le nombre d'IPE rattachés.
   */
  function linkModels() {
    const ds = state.ds;
    if (!ds || !ds.installationUuid || !ds.siteUuid) return 0;
    let n = 0;
    state.models.forEach(m => {
      if (m.installationUuid || m.siteUuid !== ds.siteUuid) return;
      let ctx;
      try { ctx = ipeContext(m); } catch { return; }
      if (ctx.error || !refitMatches(m, ctx)) return;
      m.installationUuid = ds.installationUuid;
      Object.assign(m, targetIds(colOf(ctx.tk)));
      state.actions.forEach(a => { if (a.modelId === m.id && !a.installationUuid && a.siteUuid === ds.siteUuid) a.installationUuid = ds.installationUuid; });
      n++;
    });
    return n;
  }
  // Même nombre de périodes et mêmes coefficients (à 0,01 % près) que lors de l'enregistrement
  function refitMatches(m, ctx) {
    const excluded = new Set(m.excludedDates || []);
    const idx = ctx.rows.map((r, i) => i).filter(i => {
      const r = ctx.rows[i];
      return r.date >= m.refFrom && r.date <= m.refTo && !r.excluded && !excluded.has(r.date) && isFinite(ctx.reel[i]) && ctx.fvAt(i);
    });
    if (!m.stats || idx.length !== m.stats.n) return false;
    const X = Object.fromEntries(m.factors.map(f => [f, idx.map(i => ctx.fvAt(i)[f])]));
    const res = Stats.ols(idx.map(i => ctx.reel[i]), X, m.intercept, m.extra || 0);
    if (res.error || res.coefs.length !== m.coefs.length) return false;
    return res.coefs.every((c, k) => Math.abs(c - m.coefs[k]) <= 1e-4 * Math.max(Math.abs(c), Math.abs(m.coefs[k])) + 1e-9);
  }

  // Site d'un IPE pour le filtre de la liste (uuid du site, sinon nom)
  const siteKey = m => m.siteUuid || m.site || '';
  // IPE de la liste selon le filtre de site (par défaut : site chargé) et la recherche
  function filteredModels() {
    const f = state.modelSite || (state.ds ? 'current' : 'all');
    const q = (state.modelQuery || '').trim().toLowerCase();
    return state.models.filter(m => {
      if (f === 'current' && !sameSite(m)) return false;
      if (f.startsWith('site:') && siteKey(m) !== f.slice(5)) return false;
      return !q || [m.name, m.site, colName(m.target, m.transforms)].some(s => String(s || '').toLowerCase().includes(q));
    });
  }
  function renderModelSiteFilter() {
    const sel = $('models-site');
    const sites = new Map();
    state.models.forEach(m => { const k = siteKey(m); if (!sites.has(k)) sites.set(k, { name: m.site || t('Site sans nom'), n: 0 }); sites.get(k).n++; });
    const opts = [];
    if (state.ds) opts.push(['current', t('Site chargé ({name})', { name: state.ds.name })]);
    opts.push(['all', t('Tous les sites ({n})', { n: state.models.length })]);
    [...sites.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name)).forEach(([k, s]) => opts.push(['site:' + k, `${s.name} (${s.n})`]));
    sel.innerHTML = opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
    const want = state.modelSite || (state.ds ? 'current' : 'all');
    sel.value = opts.some(([v]) => v === want) ? want : 'all';
    state.modelSite = sel.value;
    if ($('models-q').value !== (state.modelQuery || '')) $('models-q').value = state.modelQuery || '';
  }
  // Données d'un autre site chargées : liste filtrée sur ce site, IPE actif choisi parmi les siens
  function focusModelsOnSite() {
    state.modelSite = 'current'; state.modelQuery = '';
    const active = activeModel();
    if (active && sameSite(active)) return;
    const mine = state.models.filter(sameSite);
    if (mine.length) { state.activeModelId = mine.at(-1).id; state.suiviZoom = null; $('suivi-from').value = ''; }
  }

  function renderModelsList() {
    const box = $('models-list');
    renderModelSiteFilter();
    $('models-count').textContent = '';
    if (!state.models.length) { box.innerHTML = `<p class="muted">${t("Aucun IPE enregistré. Crée-en un dans l'onglet « Modèle &amp; SER ».")}</p>`; return; }
    const list = filteredModels().sort((a, b) => sameSite(b) - sameSite(a));
    $('models-count').textContent = t('{n} sur {total}', { n: list.length, total: state.models.length });
    if (!list.length) {
      box.innerHTML = `<p class="muted">${state.modelSite === 'current' && !(state.modelQuery || '').trim()
        ? t("Aucun IPE enregistré pour ce site. Crée-en un dans l'onglet « Modèle &amp; SER », ou choisis « Tous les sites ».")
        : t('Aucun IPE ne correspond au filtre.')}</p>`;
      return;
    }
    // Liste compacte : nom sur une ligne (retour à la ligne si besoin), site · référence · R² en dessous
    box.innerHTML = list.map(m => `
      <div class="model-item ${m.id === state.activeModelId ? 'active-model' : ''} ${sameSite(m) ? '' : 'other-site'}" data-id="${m.id}">
        <div class="model-main">
          <div class="model-name">${esc(m.name)}</div>
          <div class="model-eq" title="${esc(colName(m.target))} = ${esc(modelRhs(m))}"><span class="muted">${esc(colName(m.target))} =</span> ${esc(modelRhs(m))}</div>
          <div class="model-meta">
            <span>${esc(m.site)}</span>
            <span>${periodLabel(m.refFrom, m.granularity)} → ${periodLabel(m.refTo, m.granularity)}</span>
            <span>R² ${fmt(m.stats.r2, 3)}</span>
          </div>
        </div>
        <button class="link ren" data-ren="${m.id}" title="${esc(t('Renommer cet IPE'))}">✎</button>
        <button class="link" data-del="${m.id}" title="${esc(t('Supprimer cet IPE'))}">✕</button>
      </div>`).join('');
    box.querySelectorAll('.model-item').forEach(tr => tr.addEventListener('click', async e => {
      const del = e.target.dataset.del, ren = e.target.dataset.ren;
      if (ren) {
        const m = state.models.find(x => x.id === ren); if (!m) return;
        const name = prompt(t("Nouveau nom de l'IPE :"), m.name);
        if (name == null || !name.trim() || name.trim() === m.name) return;
        m.name = name.trim();
      } else if (del) {
        if (!confirm(t('Supprimer cet IPE ?'))) return;
        state.models = state.models.filter(m => m.id !== del);
        if (state.activeModelId === del) state.activeModelId = filteredModels()[0]?.id || state.models[0]?.id || null;
      } else { state.activeModelId = tr.dataset.id; $('suivi-from').value = ''; state.suiviZoom = null; }
      await saveModels(); renderSuivi(true);
    }));
  }

  // ---------- Zoom du graphique de suivi (indices de périodes affichées, null = tout l'historique) ----------
  function clampZoom(z) {
    if (!z || !state.ds) return null;
    const n = state.ds.rows.length, len = Math.min(z[1] - z[0], n - 1);
    if (len >= n - 1) return null;
    let lo = Math.round(z[0]);
    lo = Math.max(0, Math.min(n - 1 - len, lo));
    return [lo, lo + len];
  }
  function setSuiviZoom(z) {
    state.suiviZoom = clampZoom(z);
    const c = charts.suivi; if (!c) return;
    c.options.scales.x.min = state.suiviZoom ? state.suiviZoom[0] : undefined;
    c.options.scales.x.max = state.suiviZoom ? state.suiviZoom[1] : undefined;
    c.update('none');
  }
  // Déclaration de fonction (et non const) : référencée par `timelines`, construit au chargement du script
  function suiviView() { return state.suiviZoom || [0, state.ds.rows.length - 1]; }
  // Molette (avec Ctrl, ou pincement sur pavé tactile) : zoom centré sur le curseur
  function zoomSuiviAt(idx, zoomIn) { zoomAt({ view: suiviView, set: setSuiviZoom }, idx, zoomIn); }
  // Zoom centré sur la période idx : z.view() = [début, fin] affichés, z.set([début, fin])
  function zoomAt(z, idx, zoomIn) {
    const [lo, hi] = z.view(), len = hi - lo + 1, n = state.ds.rows.length;
    let nl = Math.round(len * (zoomIn ? 0.8 : 1.25));
    if (nl === len) nl += zoomIn ? -1 : 1;
    nl = Math.max(Math.min(8, n), Math.min(n, nl));
    const nlo = Math.round(idx - ((idx - lo) / len) * nl);
    z.set([nlo, nlo + nl - 1]);
  }
  function panSuivi(delta) {
    const [lo, hi] = suiviView();
    if (state.suiviZoom) setSuiviZoom([lo + delta, hi + delta]);
  }
  function zoomSuiviPreset(kind) {
    if (!charts.suivi || !state.ds) return;
    const [a, b] = getRange('suivi'), ref = charts.suivi.$fixed || [-1, -1];
    if (kind === 'all') return setSuiviZoom(null);
    let lo = a, hi = b;
    if (kind === 'both' && ref[0] >= 0) { lo = Math.min(a, ref[0]); hi = Math.max(b, ref[1]); }
    const pad = Math.max(1, Math.round((hi - lo + 1) * 0.05));
    setSuiviZoom([lo - pad, hi + pad]);
  }

  /**
   * Application d'un IPE enregistré aux données chargées : colonne cible, facteurs (forme figée),
   * réel et attendu pour chaque période. Renvoie { error } si l'IPE n'est pas applicable.
   */
  function ipeContext(m) {
    if (!state.ds) return { error: t("Charge des données dans l'onglet 1.") };
    const tk = resolveKey(m.target, m.targetSid, m.targetItemId);
    const tfs = m.transforms || {};
    const baseOf = f => (tfs[f] ? tfs[f].base : f);
    const missing = [tk ? null : m.target, ...m.factors.map(baseOf).filter(f => !resolveKey(f))].filter(Boolean);
    if (missing.length) return { error: t('Colonnes absentes des données chargées : {cols}', { cols: missing.map(k => colName(k, tfs)).join(', ') }) + (sameSite(m) ? '' : ' ' + t('(cet IPE appartient à un autre site)')) };
    if (m.granularity !== state.ds.granularity) return { error: t('Cet IPE est au pas « {m} », les données au pas « {d} ».', { m: granName(m.granularity), d: granName(state.ds.granularity) }) };
    const unit = m.unit || 'kWh', u = UNITS[unit].label;
    if (!unitAvailable(unit)) return { error: t('Cet IPE est en {u} : renseigne les informations du site nécessaires (onglet Données).', { u }) };
    const rows = state.ds.rows;
    // Valeur d'un facteur selon la forme enregistrée dans l'IPE (seuil figé)
    const fvOf = (r, f) => (tfs[f] ? tfVal(tfs[f], val(r, tfs[f].base, unit), tfs[f].s, r) ?? NaN : val(r, f, unit));
    const inDomain = r => m.factors.every(f => isFinite(fvOf(r, f))) && (!m.nonZero || val(r, m.nonZero, unit) !== 0);
    const fvAt = i => (inDomain(rows[i]) ? Object.fromEntries(m.factors.map(f => [f, fvOf(rows[i], f)])) : null);
    const reel = rows.map(r => val(r, tk, unit));
    const att = rows.map((r, i) => { const fv = fvAt(i); return fv ? Stats.predict(m, fv) : NaN; });
    // Périodes à comparer (périodes exclues du tableau de données ignorées)
    const points = idx => idx.filter(i => !rows[i].excluded).map(i => ({ i, date: rows[i].date, reel: reel[i], fv: fvAt(i) }));
    const formula = `${label(tk, unit)} = ${modelRhs(m)}`;
    // Nombre de périodes dont un facteur sort de la plage de la référence (extrapolation)
    const nExtrapolated = lines => (m.factorRange ? lines.filter(l => Object.entries(m.factorRange).some(([bk, [lo, hi]]) => { const v = val(rows[l.i], bk, unit); return v < lo - 1e-9 || v > hi + 1e-9; })).length : 0);
    const extrapolationNote = k => t('{n} période(s) avec un facteur hors de la plage de la référence : extrapolation, à interpréter avec prudence', { n: k }) + (Object.values(tfs).some(x => x.kind === 'carre') ? ' ' + t('(surtout avec un terme au carré)') : '');
    return {
      m, tk, unit, u, rows, reel, att, fvAt, points, formula, nExtrapolated, extrapolationNote,
      refBand: [firstAtOrAfter(m.refFrom), lastAtOrBefore(m.refTo)],
    };
  }
  const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, k) => a + k);

  // Graphique « comme dans la supervision » : référence + période de suivi, attendu, intervalle de prédiction
  // à 95 % de chaque période, barres du réel colorées selon leur position par rapport à l'intervalle.
  function renderBandChart(ctx, a, b) {
    const { m, rows, reel, att, refBand, fvAt } = ctx;
    const [ra, rb] = refBand;
    const lo = ra >= 0 ? Math.min(a, ra) : a, hi = Math.max(b, rb);
    const idx = range(lo, hi);
    const rmse = m.stats?.rmse, tc = Stats.tCrit(m.df);
    const excluded = new Set(m.excludedDates || []);
    const pts = idx.map(i => {
      const fv = fvAt(i), e = att[i];
      const pi = fv && isFinite(e) && m.inv ? tc * Stats.totalPredictionSE({ ...m, rmse }, [fv]) : NaN;
      return { i, reel: isFinite(reel[i]) ? reel[i] : null, att: isFinite(e) ? e : null, pi: isFinite(pi) ? pi : null, inRef: i >= ra && i <= rb, refExcl: excluded.has(rows[i].date) || rows[i].excluded };
    });
    const KINDS = {
      ref: [t('Réel · référence'), '#00B4B7'], refExcl: [t('Réel · référence (exclu)'), '#d3dadf'], inBand: [t("Réel · dans l'intervalle"), '#a09da8'],
      over: [t("Réel · au-dessus de l'intervalle"), OVER], save: [t("Réel · en dessous de l'intervalle"), SAVE],
    };
    const kind = p => {
      if (p.inRef) return p.refExcl ? 'refExcl' : 'ref';
      if (p.att != null && p.reel != null && p.pi != null) { if (p.reel > p.att + p.pi) return 'over'; if (p.reel < p.att - p.pi) return 'save'; }
      return 'inBand';
    };
    const present = new Set(pts.filter(p => p.reel != null).map(kind));
    const opts = baseOptions({ yTitle: ctx.u });
    opts.animation = false;
    opts.scales.x = { ticks: { autoSkip: true, maxRotation: 60 } };
    opts.plugins.legend = { labels: { generateLabels: chart => {
      const hidden = !chart.isDatasetVisible(3);
      const real = Object.keys(KINDS).filter(k => present.has(k)).map(k => ({ text: KINDS[k][0], fillStyle: KINDS[k][1], strokeStyle: KINDS[k][1], lineWidth: 0, pointStyle: 'rect', hidden, datasetIndex: 3 }));
      const others = Chart.defaults.plugins.legend.labels.generateLabels(chart).filter(l => l.datasetIndex === 1 || l.datasetIndex === 2);
      return [...real, ...others];
    } } };
    opts.plugins.tooltip = {
      filter: it => it.datasetIndex >= 2,
      callbacks: {
        title: items => { const p = pts[items[0].dataIndex]; return periodLabel(rows[p.i].date) + (p.inRef ? ` (${t('référence')})` : ''); },
        label: it => {
          const p = pts[it.dataIndex];
          if (it.datasetIndex === 2) return kv(t('Attendu (modèle)'), autoFmt(p.att) + (p.pi != null ? ` ± ${autoFmt(p.pi)}` : ''));
          return kv(t('Réel'), autoFmt(p.reel) + (p.reel != null && p.att ? ` (${(p.reel > p.att ? '+' : '') + pct((p.reel - p.att) / p.att)})` : ''));
        },
      },
    };
    makeChart('suiviBand', $('chart-suivi-band'), {
      data: {
        labels: pts.map(p => periodLabel(rows[p.i].date)),
        datasets: [
          { type: 'line', label: 'band-high', data: pts.map(p => (p.pi != null ? p.att + p.pi : null)), borderWidth: 0, pointRadius: 0, fill: false, order: 4 },
          { type: 'line', label: t('Intervalle de prédiction 95 %'), data: pts.map(p => (p.pi != null ? p.att - p.pi : null)), borderWidth: 0, pointRadius: 0, backgroundColor: 'rgba(87,49,172,0.13)', fill: '-1', order: 4, pointStyle: 'rect' },
          { type: 'line', label: t('Attendu (modèle)'), data: pts.map(p => p.att), borderColor: EXPECTED_LINE, backgroundColor: EXPECTED_LINE, borderDash: [6, 4], borderWidth: 1.8, pointRadius: 1.5, tension: 0, order: 2, spanGaps: false },
          { type: 'bar', label: t('Réel'), data: pts.map(p => p.reel), backgroundColor: pts.map(p => KINDS[kind(p)][1]), order: 3 },
        ],
      },
      options: opts,
    });
  }

  function renderSuivi(full = true) {
    if (full) renderModelsList();
    const m = activeModel();
    const clear = text => {
      msg('suivi-msg', text, text ? 'err' : ''); $('suivi-kpis').innerHTML = ''; $('suivi-table').innerHTML = ''; $('suivi-picks').innerHTML = '';
      ['suivi', 'suiviDelta', 'suiviBand'].forEach(k => { if (charts[k]) { charts[k].destroy(); delete charts[k]; } });
    };
    if (!m) return clear('');
    const ctx = ipeContext(m);
    if (ctx.error) return clear(ctx.error);
    const { tk, unit, u, rows, reel, att, refBand } = ctx, n = rows.length;
    if (!$('suivi-from').value) {
      // Par défaut : tout ce qui suit la référence ; sinon la même durée juste avant
      const [ra, rb] = refBand, len = Math.max(1, rb - ra + 1);
      if (rb >= 0 && rb + 1 < n) setRange('suivi', rb + 1, n - 1);
      else if (ra > 0) setRange('suivi', Math.max(0, ra - len), ra - 1);
      else setRange('suivi', Math.max(0, n - (DEFAULT_LEN[state.ds.granularity] || 12)), n - 1);
    }
    if (full) renderPicks('suivi');
    const [a, b] = getRange('suivi');
    // Suivi entièrement avant la référence (chaînage post → ante, « backcasting ») : le modèle décrit
    // l'état le plus récent, donc une consommation passée supérieure au modèle (écart > 0) est une économie.
    const backcast = refBand[0] >= 0 && b < refBand[0];
    const isSaving = e => (backcast ? e > 0 : e < 0);
    const overlap = refBand[0] >= 0 && a <= refBand[1] && b >= refBand[0];

    // Écart = réel − attendu
    const res = Savings.compute(m, ctx.points(range(a, b)), { backcast });
    const lines = res.lines, cumArr = rows.map(() => null);
    lines.forEach(l => { cumArr[l.i] = l.cum; });
    const info = [`${ctx.formula} · ${t('référence {from} → {to}', { from: periodLabel(m.refFrom, m.granularity), to: periodLabel(m.refTo, m.granularity) })}`];
    if (backcast) info.push(t("suivi avant la référence (post → ante) : le modèle décrit l'état le plus récent, un écart positif est donc une économie"));
    if (overlap) info.push(t("la période de suivi recoupe la référence : sur ce recouvrement, l'écart n'est que le résidu du modèle"));
    if (res.nOutDomain) info.push(t('{n} période(s) hors domaine du modèle (« {f} » = 0) non comptées', { n: res.nOutDomain, f: colName(m.nonZero, m.transforms) }));
    const nOut = ctx.nExtrapolated(lines);
    if (nOut) info.push(ctx.extrapolationNote(nOut));
    if (!sameSite(m)) info.push(t('attention : IPE créé sur un autre site'));
    msg('suivi-msg', info.join(' · '), sameSite(m) ? '' : 'err');

    // Graphique principal : tout l'historique ; référence en turquoise, suivi en vert (glissable)
    const barColor = i => {
      const [sa, sb] = getRange('suivi');
      if (i >= sa && i <= sb) return SAVE;
      if (i >= refBand[0] && i <= refBand[1]) return '#00B4B7';
      return '#d3dadf';
    };
    if (full || !charts.suivi) {
      const opts = baseOptions({ y2: true, yTitle: u });
      opts.events = ['mousemove', 'mouseout'];
      opts.scales.y2.title = { display: true, text: t('Écart cumulé réel − attendu ({u})', { u }) };
      const z = clampZoom(state.suiviZoom);
      state.suiviZoom = z;
      opts.scales.x = { min: z ? z[0] : undefined, max: z ? z[1] : undefined, ticks: { autoSkip: true, maxRotation: 60 } };
      // Légende : les barres « Réel » changent de couleur selon la période, on détaille donc les trois couleurs
      opts.plugins.legend = { labels: { generateLabels: chart => {
        const hidden = !chart.isDatasetVisible(0);
        const real = [[t('Réel · référence'), '#00B4B7'], [t('Réel · suivi'), SAVE], [t('Réel · hors périodes'), '#d3dadf']]
          .map(([text, c]) => ({ text, fillStyle: c, strokeStyle: c, lineWidth: 0, pointStyle: 'rect', hidden, datasetIndex: 0 }));
        const others = Chart.defaults.plugins.legend.labels.generateLabels(chart).filter(l => l.datasetIndex > 0);
        return [...real, ...others];
      } } };
      makeChart('suivi', $('chart-suivi'), {
        data: {
          labels: rows.map(r => periodLabel(r.date)),
          datasets: [
            { type: 'bar', label: t('Réel'), data: reel, order: 3, backgroundColor: ctx => barColor(ctx.dataIndex) },
            { type: 'line', label: t('Attendu (modèle)'), data: att, borderColor: EXPECTED_LINE, backgroundColor: EXPECTED_LINE, borderDash: [6, 4], borderWidth: 2, pointRadius: 2, pointStyle: 'circle', tension: 0, order: 2, spanGaps: false },
            { type: 'line', label: t('Écart cumulé (réel − attendu)'), data: cumArr, borderColor: '#212b36', backgroundColor: '#212b36', yAxisID: 'y2', tension: 0.2, pointRadius: 1.5, order: 1, spanGaps: false },
          ],
        },
        plugins: [windowPlugin],
        options: opts,
      });
      charts.suivi.$tl = 'suivi';
      bindTimelineMouse('suivi');
    } else {
      charts.suivi.data.datasets[2].data = cumArr;
      charts.suivi.update('none');
    }
    charts.suivi.$fixed = refBand;
    renderBandChart(ctx, a, b);

    if (!lines.length) { $('suivi-kpis').innerHTML = ''; $('suivi-table').innerHTML = ''; if (charts.suiviDelta) { charts.suiviDelta.destroy(); delete charts.suiviDelta; } return; }

    const { totR, totA, totE, se, tc } = res;
    const tag = e => (isSaving(e) ? t('économie') : t('surconsommation'));
    const cls = e => (isSaving(e) ? 'ok' : 'bad');
    $('suivi-kpis').innerHTML =
      kpi(t('Réel ({u})', { u }), autoFmt(totR)) + kpi(t('Attendu ({u})', { u }), autoFmt(totA)) +
      kpi(`${t('Écart réel − attendu ({u})', { u })} · ${tag(totE)}`, signed(totE), cls(totE)) +
      kpi(`${t('Écart relatif')} · ${tag(totE)}`, (totE > 0 ? '+' : '') + pct(totE / totA), cls(totE)) +
      kpi(t('IPE moyen (réel/attendu)'), fmt(totR / totA, 3), cls(totE)) +
      (isFinite(se)
        ? kpi(t('Incertitude 95 % ({u})', { u }), '± ' + autoFmt(tc * se), '', t('t ({tc}) × erreur type ({se}) de la consommation attendue ; suppose des résidus indépendants', { tc: fmt(tc, 2), se: autoFmt(se) })) +
          kpi(t('|Écart| > 2 × erreur type (IPMVP)'), Math.abs(totE) > 2 * se ? t('Oui') : t('Non'), Math.abs(totE) > 2 * se ? 'ok' : 'bad', t('|écart| = {e} ; 2 × erreur type = {se2}', { e: autoFmt(Math.abs(totE)), se2: autoFmt(2 * se) }))
        : kpi(t('Incertitude'), '–', '', t("IPE enregistré avec une version antérieure : réenregistre-le pour calculer l'incertitude")));

    $('suivi-table').innerHTML = `<tr><th>${t('Période')}</th><th>${t('Réel ({u})', { u })}</th><th>${t('Attendu ({u})', { u })}</th><th>${t('Écart réel − attendu ({u})', { u })}</th><th>${t('Écart (%)')}</th><th>${t('IPE réel/attendu')}</th><th>${t('Écart cumulé ({u})', { u })}</th></tr>` +
      lines.map(l => `<tr><td>${periodLabel(l.date)}</td><td>${autoFmt(l.reel)}</td><td>${autoFmt(l.att)}</td><td class="${isSaving(l.ecart) ? 'good' : 'warn'}">${signed(l.ecart)}</td><td>${(l.ecartPct > 0 ? '+' : '') + pct(l.ecartPct)}</td><td>${fmt(l.ipe, 3)}</td><td class="${isSaving(l.cum) ? 'good' : 'warn'}">${signed(l.cum)}</td></tr>`).join('');
    state.suiviLines = lines; state.suiviModel = m;

    // Écart par période : vert = économie, orange = surconsommation
    const delta = baseOptions({ y2: true, yTitle: t('Réel − attendu ({u})', { u }) });
    delta.scales.y2.ticks.callback = v => fmt(v, 0) + PCT;
    delta.scales.y2.title = { display: true, text: t("% de l'attendu") };
    delta.plugins.tooltip.callbacks.label = c => c.dataset.yAxisID === 'y2' ? kv(c.dataset.label, fmt(c.parsed.y, 1) + PCT) : kv(c.dataset.label, `${signed(c.parsed.y)} ${u} (${tag(c.parsed.y)})`);
    makeChart('suiviDelta', $('chart-suivi-delta'), {
      data: {
        labels: lines.map(l => periodLabel(l.date)),
        datasets: [
          { type: 'bar', label: t('Réel − attendu'), data: lines.map(l => l.ecart), backgroundColor: lines.map(l => (isSaving(l.ecart) ? SAVE : OVER)), order: 2 },
          { type: 'line', label: t('Écart (%)'), data: lines.map(l => l.ecartPct * 100), borderColor: '#7f8c8d', backgroundColor: '#7f8c8d', yAxisID: 'y2', pointRadius: 2, tension: 0.2, order: 1 },
        ],
      },
      options: delta,
    });
  }

  function download(name, content, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  // CSV au format Excel de la langue : « ; » et virgule décimale en français, « , » et point décimal en anglais
  const CSV_SEP = FR ? ';' : ',';
  const csvNum = (v, d = 0) => (isFinite(v) ? (FR ? v.toFixed(d).replace('.', ',') : v.toFixed(d)) : '');
  const csvCell = s => (String(s).includes(CSV_SEP) || /["\r\n]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
  function exportSuivi() {
    const L = state.suiviLines; if (!L) return;
    const u = UNITS[state.suiviModel.unit || 'kWh'].label;
    const n = csvNum, d = Math.abs(L[0]?.reel) < 100 ? 3 : 0;
    const csv = [[t('Période'), t('Réel ({u})', { u }), t('Attendu ({u})', { u }), t('Écart réel - attendu ({u})', { u }), t('Écart (%)'), t('IPE réel/attendu'), t('Écart cumulé ({u})', { u })].map(csvCell).join(CSV_SEP),
      ...L.map(l => [l.date, n(l.reel, d), n(l.att, d), n(l.ecart, d), n(l.ecartPct * 100, 2), n(l.ipe, 4), n(l.cum, d)].join(CSV_SEP))].join('\r\n');
    download(`suivi_${state.suiviModel.name.replace(/[^\w-]+/g, '_')}.csv`, '﻿' + csv, 'text/csv');
  }

  // ---------- Actions de performance énergétique ----------
  // Une action pointe vers un IPE (sa référence = SER) et ajoute une période de travaux, une période de suivi,
  // les économies prévues (ex ante) et l'investissement. Les économies se calculent hors travaux, du bon côté des travaux.
  const STATUS = { planned: t('Prévue'), in_progress: t('En cours'), implemented: t('Réalisée'), verified: t('Vérifiée') };
  const IMPL_COLOR = '#E8A93A', IMPL_HATCH = 'rgba(232,169,58,0.45)';
  const activeAction = () => state.actions.find(a => a.id === state.activeActionId);
  const actionOnSite = a => sameSource(a);
  const modelOf = a => state.models.find(m => m.id === a.modelId) || null;

  function renderActionsList() {
    const box = $('actions-list');
    if (!state.actions.length) { box.innerHTML = `<p class="muted">${t('Aucune action. Crée-en une avec « Nouvelle action » : il faut un IPE enregistré dont la référence précède (ou suit) les travaux.')}</p>`; return; }
    const list = [...state.actions].sort((a, b) => actionOnSite(b) - actionOnSite(a) || (a.implFrom || '').localeCompare(b.implFrom || ''));
    box.innerHTML = list.map(a => {
      const m = modelOf(a);
      return `
      <div class="model-item ${a.id === state.activeActionId ? 'active-model' : ''} ${actionOnSite(a) ? '' : 'other-site'}" data-id="${a.id}">
        <div class="model-main">
          <div class="model-name">${esc(a.name)} <span class="status status-${a.status}">${STATUS[a.status] || ''}</span></div>
          <div class="model-meta">
            <span>${esc(a.site)}</span>
            <span>${t('travaux {from} → {to}', { from: periodLabel(a.implFrom, a.granularity), to: periodLabel(a.implTo, a.granularity) })}</span>
            <span>${m ? t('IPE {name}', { name: esc(m.name) }) : `<span class="warn">${t('sans IPE')}</span>`}</span>
          </div>
        </div>
        <button class="link" data-del="${a.id}" title="${esc(t('Supprimer cette action'))}">✕</button>
      </div>`;
    }).join('');
    box.querySelectorAll('.model-item').forEach(el => el.addEventListener('click', async e => {
      const del = e.target.dataset.del;
      if (del) {
        if (!confirm(t('Supprimer cette action ?'))) return;
        state.actions = state.actions.filter(a => a.id !== del);
        if (state.activeActionId === del) state.activeActionId = state.actions[0]?.id || null;
      } else state.activeActionId = el.dataset.id;
      await saveActions(); renderActions(true);
    }));
  }

  async function newAction() {
    if (!state.ds) { msg('act-list-msg', t("Charge d'abord des données (onglet Données)."), 'err'); return; }
    const rows = state.ds.rows, n = rows.length;
    const am = activeModel();
    const m = am && sameSite(am) ? am : state.models.find(sameSite) || am || null;
    const rb = m ? lastAtOrBefore(m.refTo) : -1;
    const ia = rb >= 0 && rb + 1 < n ? rb + 1 : n - 1;
    const act = {
      id: Date.now().toString(36), name: t('Nouvelle action'), status: 'planned', description: '',
      site: state.ds.name, siteUuid: state.ds.siteUuid || null, installationUuid: state.ds.installationUuid || null, granularity: state.ds.granularity, modelId: m ? m.id : null,
      implFrom: rows[ia].date, implTo: rows[ia].date, repFrom: rows[Math.min(n - 1, ia + 1)].date, repTo: null, repOpen: true,
      expected: null, capex: null, created: new Date().toISOString(),
    };
    state.actions.push(act);
    state.activeActionId = act.id;
    await saveActions();
    msg('act-list-msg', '');
    renderActions(true);
    $('act-name').focus(); $('act-name').select();
  }

  const actRefText = m => t("Référence de l'IPE : {from} → {to} · {target}", { from: periodLabel(m.refFrom, m.granularity), to: periodLabel(m.refTo, m.granularity), target: colName(m.target, m.transforms) });
  // Formulaire : remplissage depuis l'action active
  function fillActionForm(act) {
    $('act-name').value = act.name || '';
    $('act-status').value = act.status || 'planned';
    $('act-desc').value = act.description || '';
    $('act-capex').value = act.capex ?? '';
    $('act-exp').value = act.expected ? act.expected.value : '';
    $('act-exp-kind').value = act.expected ? act.expected.kind : 'abs';
    const ms = [...state.models].sort((a, b) => sameSite(b) - sameSite(a));
    $('act-model').innerHTML = `<option value="">${t('(choisir un IPE)')}</option>` +
      ms.map(m => `<option value="${m.id}">${esc(m.name)}${sameSite(m) ? '' : ' ' + t('(autre site)')}</option>`).join('');
    $('act-model').value = modelOf(act) ? act.modelId : '';
    const m = modelOf(act);
    $('act-exp-kind').options[0].textContent = t('{u}/an', { u: m ? UNITS[m.unit || 'kWh'].label : 'kWh' });
    $('act-ref').textContent = m ? actRefText(m) : '';
    const ok = state.ds && actionOnSite(act);
    ['act-impl-from', 'act-impl-to', 'act-rep-from', 'act-rep-to', 'act-rep-len', 'act-rep-open'].forEach(id => { $(id).disabled = !ok; });
    if (!ok) { ['act-impl-from', 'act-impl-to', 'act-rep-from', 'act-rep-to'].forEach(id => { $(id).innerHTML = ''; }); $('act-picks').innerHTML = ''; return; }
    const rows = state.ds.rows, n = rows.length;
    ['act-impl-from', 'act-impl-to', 'act-rep-from', 'act-rep-to'].forEach(fillDateSelect);
    const clampIdx = (i, dflt) => (i < 0 ? dflt : i);
    const ia = clampIdx(firstAtOrAfter(act.implFrom), n - 1), ib = Math.max(ia, clampIdx(lastAtOrBefore(act.implTo), n - 1));
    $('act-impl-from').value = rows[ia].date; $('act-impl-to').value = rows[ib].date;
    const ra = clampIdx(firstAtOrAfter(act.repFrom), n - 1);
    const rb = act.repOpen || !act.repTo ? n - 1 : Math.max(ra, clampIdx(lastAtOrBefore(act.repTo), n - 1));
    setRange('act', ra, rb);
    $('act-rep-open').checked = !!act.repOpen;
    $('act-rep-to').disabled = !!act.repOpen;
    renderActPicks([ia, ib]);
  }

  // Formulaire -> action (enregistrement différé), puis recalcul
  function actionFormChanged(full = true) {
    const act = activeAction(); if (!act) return;
    act.name = $('act-name').value.trim() || t('Action sans nom');
    act.status = $('act-status').value;
    act.description = $('act-desc').value;
    act.modelId = $('act-model').value || null;
    const capex = parseFloat($('act-capex').value);
    act.capex = isFinite(capex) && capex > 0 ? capex : null;
    const ev = parseFloat($('act-exp').value);
    act.expected = isFinite(ev) ? { value: ev, kind: $('act-exp-kind').value } : null;
    if (state.ds && actionOnSite(act) && $('act-impl-from').value) {
      const rows = state.ds.rows, n = rows.length;
      let ia = idxOf($('act-impl-from').value), ib = idxOf($('act-impl-to').value);
      if (ia > ib) [ia, ib] = [ib, ia];
      $('act-impl-from').value = rows[ia].date; $('act-impl-to').value = rows[ib].date;
      act.implFrom = rows[ia].date; act.implTo = rows[ib].date;
      const [ra, rb] = getRange('act');
      if ($('act-rep-open').checked && rb !== n - 1) $('act-rep-open').checked = false; // bord droit déplacé à la main
      act.repOpen = $('act-rep-open').checked;
      $('act-rep-to').disabled = act.repOpen;
      act.repFrom = rows[ra].date; act.repTo = act.repOpen ? null : rows[rb].date;
      if (full) renderActPicks([ia, ib]);
    }
    act.updated = new Date().toISOString();
    saveActionsSoon();
    if (full) {
      renderActionsList();
      const m = modelOf(act);
      $('act-exp-kind').options[0].textContent = t('{u}/an', { u: m ? UNITS[m.unit || 'kWh'].label : 'kWh' });
      $('act-ref').textContent = m ? actRefText(m) : '';
    }
    renderActionResult(full);
  }

  // Raccourcis de la période de suivi, relatifs aux travaux
  function renderActPicks(impl) {
    const rows = state.ds.rows, n = rows.length, N = DEFAULT_LEN[state.ds.granularity] || 12, opts = [];
    const m = modelOf(activeAction() || {});
    const backward = m && firstAtOrAfter(m.refFrom) > impl[1];
    const unitTxt = t(state.ds.granularity === 'semaine' ? '{n} semaines' : state.ds.granularity === 'jour' ? '{n} jours' : '{n} mois', { n: N });
    if (!backward && impl[1] + 1 < n) {
      opts.push({ label: t('{len} après les travaux', { len: unitTxt }), a: impl[1] + 1, b: Math.min(n - 1, impl[1] + N) });
      opts.push({ label: t('Depuis la fin des travaux'), a: impl[1] + 1, b: n - 1, open: true });
    }
    if (backward && impl[0] > 0) opts.push({ label: t('{len} avant les travaux', { len: unitTxt }), a: Math.max(0, impl[0] - N), b: impl[0] - 1 });
    [...new Set(rows.map(r => r.date.slice(0, 4)))].forEach(y => {
      const a = firstAtOrAfter(`${y}-01-01`), b = lastAtOrBefore(`${y}-12-31`);
      if (a >= 0 && b > a && (backward ? b < impl[0] : a > impl[1])) opts.push({ label: y, a, b });
    });
    const box = $('act-picks');
    box.innerHTML = opts.map((o, i) => `<button data-i="${i}" title="${periodLabel(rows[o.a].date)} → ${periodLabel(rows[o.b].date)}">${esc(o.label)}</button>`).join('');
    box.querySelectorAll('button').forEach(btn => btn.addEventListener('click', () => {
      const o = opts[+btn.dataset.i];
      setRange('act', o.a, o.b);
      $('act-rep-open').checked = !!o.open;
      actionFormChanged(true);
    }));
  }

  function renderActions(full = true) {
    if (full) renderActionsList();
    const act = activeAction();
    $('act-detail').classList.toggle('hidden', !act);
    if (!act) { clearActionResult(''); return; }
    if (full) fillActionForm(act);
    renderActionResult(full);
  }

  function clearActionResult(text) {
    msg('act-msg', text, text ? 'err' : '');
    $('act-kpis').innerHTML = ''; $('act-table').innerHTML = '';
    if (charts.action) { charts.action.destroy(); delete charts.action; }
    state.actRes = null;
  }

  // Économies en euros : directement si l'IPE est en €, sinon kWh × coût du kWh en vigueur à chaque période
  function savingsInEuro(lines, unit) {
    if (unit === 'eur') return Stats.sum(lines.map(l => l.saving));
    if (unit !== 'kWh' || !unitAvailable('eur')) return NaN;
    return Stats.sum(lines.map(l => l.saving * (valueAt(state.ds.site.cost, l.date) ?? NaN)));
  }

  function renderActionResult(full = true) {
    const act = activeAction(); if (!act) return;
    const m = modelOf(act);
    if (!m) return clearActionResult(state.models.length ? t("Choisis l'IPE qui sert de référence à cette action.") : t("Crée d'abord un IPE (onglet Modèle & SER) : sa référence sert de situation avant travaux."));
    if (!state.ds) return clearActionResult(t("Charge des données dans l'onglet Données."));
    if (!actionOnSite(act)) return clearActionResult(t('Cette action concerne le site « {site} » : charge ses données pour calculer les économies.', { site: act.site }));
    const ctx = ipeContext(m);
    if (ctx.error) return clearActionResult(ctx.error);
    const { rows, reel, att, refBand, u, unit } = ctx, n = rows.length, gran = state.ds.granularity;
    const impl = [idxOf($('act-impl-from').value), idxOf($('act-impl-to').value)];
    if (impl[0] < 0 || impl[1] < 0) return clearActionResult(t('Période de travaux hors des données chargées.'));
    const rep = getRange('act');
    const sp = Savings.splitPeriods(refBand, impl, rep);
    const res = Savings.compute(m, ctx.points(sp.keep), { backcast: sp.backcast });
    const keep = new Set(res.lines.map(l => l.i));
    state.actView = { keep, impl, refBand, rep };
    state.actRes = { res, act, m, u };

    // Contrôles de cohérence des périodes
    const notes = [], errs = [];
    if (sp.refOverlapsImpl) errs.push(t("la référence de l'IPE ({from} → {to}) recoupe les travaux : elle mélange l'avant et l'après. Choisis un IPE dont la référence s'arrête avant les travaux, ou commence après", { from: periodLabel(m.refFrom), to: periodLabel(m.refTo) }));
    if (refBand[0] < 0) notes.push(t("la référence de l'IPE n'est pas dans les données chargées : elle est supposée antérieure aux travaux"));
    if (sp.backcast) notes.push(t("référence postérieure aux travaux (post → ante) : le suivi porte sur la période avant travaux, une consommation supérieure à l'attendu y est une économie"));
    if (sp.dropped.impl) notes.push(t('{n} période(s) de travaux retirée(s) du suivi', { n: sp.dropped.impl }));
    if (sp.dropped.wrongSide) notes.push(sp.backcast
      ? t("{n} période(s) postérieure(s) aux travaux retirée(s) du suivi : elles ne mesurent pas l'action", { n: sp.dropped.wrongSide })
      : t("{n} période(s) antérieure(s) aux travaux retirée(s) du suivi : elles ne mesurent pas l'action", { n: sp.dropped.wrongSide }));
    if (sp.dropped.ref) notes.push(t('{n} période(s) de la référence retirée(s) du suivi', { n: sp.dropped.ref }));
    if (res.nOutDomain) notes.push(t('{n} période(s) hors domaine du modèle (« {f} » = 0) non comptées', { n: res.nOutDomain, f: colName(m.nonZero, m.transforms) }));
    const nOut = ctx.nExtrapolated(res.lines);
    if (nOut) notes.push(ctx.extrapolationNote(nOut));
    if (res.n && res.n < Savings.perYear(gran) - 0.5) notes.push(t("suivi de {n} période(s), moins d'un an : les valeurs annuelles supposent des économies réparties uniformément sur l'année", { n: res.n }));
    if (!res.n) errs.push(sp.backcast ? t('aucune période de suivi exploitable : place la période de suivi avant les travaux') : t('aucune période de suivi exploitable : place la période de suivi après les travaux'));
    const all = [...errs, ...notes].map(s => s[0].toUpperCase() + s.slice(1));
    msg('act-msg', all.join(' · ') + (all.length ? '.' : ''), errs.length ? 'err' : '');

    renderActionChart(ctx, act, sp.backcast, res, full);

    if (!res.n) { $('act-kpis').innerHTML = ''; $('act-table').innerHTML = ''; return; }
    // Indicateurs : économies mesurées, incertitude, valeurs annuelles, prévu vs mesuré, retour sur investissement
    const save = res.saving, annual = Savings.annualize(save, res.n, gran);
    const expOver = Savings.expectedOver(act.expected, res, gran);
    const eur = savingsInEuro(res.lines, unit), eurYear = Savings.annualize(eur, res.n, gran);
    let html =
      kpi(t('Économies mesurées ({u})', { u }), autoFmt(save), save > 0 ? 'ok' : 'bad', save > 0 ? t('Attendu − réel sur les périodes de suivi retenues') : t('Négatif : surconsommation par rapport à la situation de référence')) +
      kpi(t('Économies relatives'), pct(res.savingPct), save > 0 ? 'ok' : 'bad', t("En % de la consommation attendue sans l'action")) +
      (isFinite(res.se)
        ? kpi(t('Incertitude 95 % ({u})', { u }), '± ' + autoFmt(res.u95), '', t('t ({tc}) × erreur type ({se}) de la consommation attendue ; suppose des résidus indépendants. Incertitude relative : {rel}', { tc: fmt(res.tc, 2), se: autoFmt(res.se), rel: pct(res.u95 / Math.abs(save), 0) })) +
          kpi(t('Significatives (IPMVP)'), res.significant ? t('Oui') : t('Non'), res.significant ? 'ok' : 'bad', t('|économies| = {s} ; 2 × erreur type = {se2}', { s: autoFmt(Math.abs(save)), se2: autoFmt(2 * res.se) }))
        : kpi(t('Incertitude'), '–', '', t("IPE enregistré avec une version antérieure : réenregistre-le pour calculer l'incertitude"))) +
      kpi(t('Économies annuelles ({u}/an)', { u }), autoFmt(annual), '', t('{n} période(s) de suivi ramenée(s) à un an', { n: res.n }));
    if (isFinite(expOver)) {
      const ratio = save / expOver, reached = save + (isFinite(res.u95) ? res.u95 : 0) >= expOver;
      html += kpi(t('Économies prévues ({u}/an)', { u }), autoFmt(Savings.annualize(expOver, res.n, gran)), '', act.expected.kind === 'pct' ? t('{v} % de la consommation attendue', { v: fmt(act.expected.value, 1) }) : t('Valeur saisie')) +
        kpi(t('Taux de réalisation'), pct(ratio, 0), reached ? 'ok' : 'bad', t('Mesuré / prévu sur la période de suivi. Vert si le prévu est atteint, incertitude comprise ({s} ± {u95} contre {exp} prévus)', { s: autoFmt(save), u95: autoFmt(res.u95), exp: autoFmt(expOver) }));
    }
    if (isFinite(eurYear)) {
      html += kpi(t('Économies (€/an)'), fmt(eurYear, 0), '', unit === 'eur' ? '' : t('kWh économisés × coût du kWh du site à chaque période'));
      if (act.capex) html += kpi(t('Temps de retour (ans)'), eurYear > 0 ? fmt(act.capex / eurYear, 1) : '–', eurYear > 0 ? '' : 'bad', t('Investissement {capex} € / économies annuelles', { capex: fmt(act.capex, 0) }));
    }
    $('act-kpis').innerHTML = html;

    const withTarget = !!act.expected;
    $('act-table').innerHTML = `<tr><th>${t('Période')}</th><th>${t('Réel ({u})', { u })}</th><th>${t('Attendu ({u})', { u })}</th><th>${t('Économie ({u})', { u })}</th><th>${t('Économie (%)')}</th><th>${t('Économies cumulées ({u})', { u })}</th>${withTarget ? `<th>${t('Objectif ({u})', { u })}</th>` : ''}</tr>` +
      res.lines.map(l => `<tr><td>${periodLabel(l.date)}</td><td>${autoFmt(l.reel)}</td><td>${autoFmt(l.att)}</td><td class="${l.saving > 0 ? 'good' : 'warn'}">${signed(l.saving)}</td><td>${pct(l.saving / l.att)}</td><td class="${l.cumSaving > 0 ? 'good' : 'warn'}">${signed(l.cumSaving)}</td>${withTarget ? `<td>${autoFmt(Savings.targetAt(act.expected, l.att, gran, res.backcast))}</td>` : ''}</tr>`).join('');
  }

  function renderActionChart(ctx, act, backcast, res, full) {
    const { rows, reel, att, refBand, u } = ctx, gran = state.ds.granularity;
    const cumArr = rows.map(() => null), target = rows.map(() => null);
    res.lines.forEach(l => {
      cumArr[l.i] = l.cumSaving;
      if (act.expected) target[l.i] = Savings.targetAt(act.expected, l.att, gran, backcast);
    });
    const barColor = i => {
      const v = state.actView; if (!v) return '#d3dadf';
      if (v.keep.has(i)) return SAVE;
      if (i >= v.impl[0] && i <= v.impl[1]) return IMPL_COLOR;
      if (i >= v.refBand[0] && i <= v.refBand[1]) return '#00B4B7';
      if (i >= v.rep[0] && i <= v.rep[1]) return rgba(SAVE, 0.35);
      return '#d3dadf';
    };
    const extra = [{ range: state.actView.impl, hatch: IMPL_HATCH, edge: IMPL_COLOR, text: t('Travaux') }];
    if (!full && charts.action) {
      charts.action.data.datasets[2].data = target;
      charts.action.data.datasets[3].data = cumArr;
      charts.action.$extra = extra;
      charts.action.update('none');
      return;
    }
    const opts = baseOptions({ y2: true, yTitle: u });
    opts.events = ['mousemove', 'mouseout'];
    opts.animation = false;
    opts.scales.y2.title = { display: true, text: t('Économies cumulées ({u})', { u }) };
    const az = timelines.action.zoom;
    opts.scales.x = { min: az.zoomed() ? az.view()[0] : undefined, max: az.zoomed() ? az.view()[1] : undefined, ticks: { autoSkip: true, maxRotation: 60 } };
    opts.plugins.legend = { labels: { generateLabels: chart => {
      const hidden = !chart.isDatasetVisible(0);
      const real = [[t('Réel · référence'), '#00B4B7'], [t('Réel · travaux'), IMPL_COLOR], [t('Réel · suivi'), SAVE], [t('Réel · hors périodes'), '#d3dadf']]
        .map(([text, c]) => ({ text, fillStyle: c, strokeStyle: c, lineWidth: 0, pointStyle: 'rect', hidden, datasetIndex: 0 }));
      const others = Chart.defaults.plugins.legend.labels.generateLabels(chart).filter(l => l.datasetIndex > 0 && !(l.datasetIndex === 2 && !act.expected));
      return [...real, ...others];
    } } };
    makeChart('action', $('chart-action'), {
      data: {
        labels: rows.map(r => periodLabel(r.date)),
        datasets: [
          { type: 'bar', label: t('Réel'), data: reel, order: 4, backgroundColor: c => barColor(c.dataIndex) },
          { type: 'line', label: t("Attendu sans l'action (IPE)"), data: att, borderColor: EXPECTED_LINE, backgroundColor: EXPECTED_LINE, borderDash: [6, 4], borderWidth: 2, pointRadius: 2, tension: 0, order: 3, spanGaps: false },
          { type: 'line', label: t('Objectif (attendu − économies prévues)'), data: target, borderColor: '#4f8f14', backgroundColor: '#4f8f14', borderDash: [2, 3], borderWidth: 2, pointRadius: 0, tension: 0, order: 2, spanGaps: false },
          { type: 'line', label: t('Économies cumulées'), data: cumArr, borderColor: '#212b36', backgroundColor: '#212b36', yAxisID: 'y2', tension: 0.2, pointRadius: 1.5, order: 1, spanGaps: false },
        ],
      },
      plugins: [windowPlugin],
      options: opts,
    });
    charts.action.$tl = 'action';
    charts.action.$fixed = refBand;
    charts.action.$extra = extra;
    charts.action.update('none'); // sans animation, le premier rendu a eu lieu avant que les zones soient connues
    bindTimelineMouse('action');
  }

  function exportAction() {
    const r = state.actRes; if (!r || !r.res.n) return;
    const n = csvNum;
    const L = r.res.lines, d = Math.abs(L[0]?.reel) < 100 ? 3 : 0, gran = state.ds.granularity, u = r.u;
    const head = [t('Période'), t('Réel ({u})', { u }), t('Attendu ({u})', { u }), t('Économie ({u})', { u }), t('Économie (%)'), t('Économies cumulées ({u})', { u })]
      .concat(r.act.expected ? [t('Objectif ({u})', { u })] : []);
    const csv = [head.map(csvCell).join(CSV_SEP),
      ...L.map(l => [l.date, n(l.reel, d), n(l.att, d), n(l.saving, d), n(l.saving / l.att * 100, 2), n(l.cumSaving, d)]
        .concat(r.act.expected ? [n(Savings.targetAt(r.act.expected, l.att, gran, r.res.backcast), d)] : []).join(CSV_SEP))].join('\r\n');
    download(`action_${r.act.name.replace(/[^\w-]+/g, '_')}.csv`, '﻿' + csv, 'text/csv');
  }

  // Sauvegarde JSON : IPE et actions (l'ancien format, une simple liste d'IPE, reste lisible)
  function exportAll() {
    download('ipe_modeles.json', JSON.stringify({ models: state.models, actions: state.actions }, null, 2), 'application/json');
  }
  async function importAll(e) {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const models = Array.isArray(data) ? data : data.models || [], actions = Array.isArray(data) ? [] : data.actions || [];
      const ids = new Set(state.models.map(m => m.id)), aids = new Set(state.actions.map(a => a.id));
      models.filter(m => m.id && m.coefs && !ids.has(m.id)).forEach(m => state.models.push(m));
      actions.filter(a => a.id && a.implFrom && !aids.has(a.id)).forEach(a => state.actions.push(a));
      if (!state.activeActionId && state.actions.length) state.activeActionId = state.actions[0].id;
      await saveModels(); await saveActions();
      renderSuivi(true); renderActions(true);
    } catch { alert(t('Fichier JSON invalide.')); }
    e.target.value = '';
  }

  // ---------- Orchestration ----------
  function renderAll(resetDates = true) {
    renderDataTab();
    if (!state.ds) return;
    if (resetDates) initDateSelects();
    renderCorrelations();
    renderModelTab();
    renderSuivi(true);
    renderActions(true);
  }

  function switchTab(name) {
    document.querySelectorAll('nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('.tab').forEach(s => s.classList.toggle('active', s.id === 'tab-' + name));
    if (name === 'suivi' && state.ds) renderSuivi(true);
    if (name === 'actions') renderActions(true);
    Object.values(charts).forEach(c => c.resize()); // Chart.js doit être redimensionné une fois l'onglet visible
  }

  function bind() {
    document.querySelectorAll('nav button').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));
    $('btn-sample').addEventListener('click', () => {
      const ds = SampleData.make();
      ds.site = { ...defaultSite(), surface: 2500, cost: [{ startDate: '1970-01-01', number: 0.18 }], co2: [{ startDate: '1970-01-01', number: 52 }], address: t('Site fictif (données exemple)') };
      loadDataset(ds);
    });
    $('file-csv').addEventListener('change', async e => {
      const f = e.target.files[0]; if (!f) return;
      try { const { ds, warning } = parseCSV(await f.text(), f.name.replace(/\.\w+$/, '')); await loadDataset(ds, warning); }
      catch (err) { msg('import-msg', err.message, 'err'); }
      e.target.value = '';
    });
    $('file-add-csv').addEventListener('change', async e => {
      const f = e.target.files[0]; if (!f) return;
      try { await addColumns(await f.text()); } catch (err) { msg('import-msg', err.message, 'err'); }
      e.target.value = '';
    });
    $('btn-paste-add').addEventListener('click', async () => {
      try { await addColumns($('paste-area').value); } catch (err) { msg('import-msg', err.message, 'err'); }
    });
    $('btn-paste').addEventListener('click', async () => {
      try { const { ds, warning } = parseCSV($('paste-area').value, $('ds-name').value || t('Site importé')); await loadDataset(ds, warning); }
      catch (err) { msg('import-msg', err.message, 'err'); }
    });
    $('ds-name').addEventListener('change', async () => { if (state.ds) { state.ds.name = $('ds-name').value; await saveDs(); renderDataTab(); } });
    $('ds-gran').addEventListener('change', async () => { if (state.ds) await changeGranularity($('ds-gran').value); });
    $('unit').addEventListener('change', async () => { if (state.ds) { state.ds.unit = $('unit').value; await saveDs(); renderAll(false); if (state.fit) fitModel(); } });
    $('site-country').addEventListener('change', async () => { state.ds.site.country = $('site-country').value; await siteChanged(); });
    $('site-holidays').addEventListener('change', async () => { state.ds.site.holidays = $('site-holidays').checked; await siteChanged(); });
    $('site-surface').addEventListener('change', async () => { const v = parseFloat($('site-surface').value); state.ds.site.surface = v > 0 ? v : null; await siteChanged(); });
    [['site-cost', 'cost'], ['site-co2', 'co2']].forEach(([id, k]) => $(id).addEventListener('change', async () => {
      const v = parseFloat($(id).value);
      state.ds.site[k] = v > 0 ? [{ startDate: '1970-01-01', number: v }] : [];
      await siteChanged();
    }));
    $('overview-series').addEventListener('change', renderOverview);

    // Périodes : listes, longueur de fenêtre
    Object.keys(RANGES).forEach(kind => {
      const [f, t, l] = RANGES[kind];
      [f, t].forEach(id => $(id).addEventListener('change', () => { const [a, b] = getRange(kind); setRange(kind, a, b); rangeChanged(kind); }));
      $(l).addEventListener('change', () => {
        const n = state.ds.rows.length, len = Math.max(1, Math.min(n, Math.round(+$(l).value || 1)));
        let [a] = getRange(kind); if (a + len > n) a = n - len;
        setRange(kind, a, a + len - 1); rangeChanged(kind);
      });
    });

    ['scatter-y', 'scatter-x'].forEach(id => $(id).addEventListener('change', () => { renderMatrix(); renderScatter(); }));
    $('corr-form').addEventListener('change', () => renderScatter(false));
    $('rmse-k').addEventListener('change', () => renderScatter(false));
    $('corr-nonzero').addEventListener('change', () => { renderMatrix(); renderScatter(); });
    $('btn-rmse').addEventListener('click', applyRmseFilter);
    $('btn-reset-excl').addEventListener('click', resetExclusions);
    $('chart-scatter').addEventListener('mouseleave', () => highlightBar(null));
    $('btn-to-model').addEventListener('click', sendToModel);

    $('model-y').addEventListener('change', () => { renderTimeline('ref'); if (state.fit) fitModel(); });
    $('fit-y2').addEventListener('change', () => { renderTimeline('ref'); if (state.fit) fitModel(); });
    $('model-nonzero').addEventListener('change', () => { renderTimeline('ref'); if (state.fit) fitModel(); });
    $('model-intercept').addEventListener('change', () => { if (state.fit) fitModel(); });
    $('btn-combo').addEventListener('click', createCombo);
    $('btn-nl-add').addEventListener('click', addTransform);
    $('btn-fit').addEventListener('click', () => { $('model-name').value = ''; fitModel(); });
    $('btn-best').addEventListener('click', bestCombos);
    ['best-nf', 'best-has', 'best-sig', 'best-limit'].forEach(id => $(id).addEventListener('change', renderBest));
    $('best-r2min').addEventListener('input', renderBest);
    $('models-site').addEventListener('change', () => { state.modelSite = $('models-site').value; renderModelsList(); });
    $('models-q').addEventListener('input', () => { state.modelQuery = $('models-q').value; renderModelsList(); });
    $('btn-save').addEventListener('click', saveModel);

    $('btn-export-suivi').addEventListener('click', exportSuivi);
    document.querySelectorAll('#suivi-zoom button').forEach(b => b.addEventListener('click', () => zoomSuiviPreset(b.dataset.zoom)));
    $('btn-export-models').addEventListener('click', exportAll);
    $('file-models').addEventListener('change', importAll);

    // Actions
    $('btn-act-new').addEventListener('click', newAction);
    $('btn-act-export').addEventListener('click', exportAll);
    $('file-act-import').addEventListener('change', importAll);
    $('btn-export-action').addEventListener('click', exportAction);
    ['act-name', 'act-desc', 'act-exp', 'act-capex', 'act-status', 'act-model', 'act-exp-kind']
      .forEach(id => $(id).addEventListener('change', () => actionFormChanged(true)));
    // Travaux : déplacer un bord au-delà de l'autre entraîne l'autre (dates ISO, comparables comme chaînes)
    $('act-impl-from').addEventListener('change', () => { if ($('act-impl-from').value > $('act-impl-to').value) $('act-impl-to').value = $('act-impl-from').value; actionFormChanged(true); });
    $('act-impl-to').addEventListener('change', () => { if ($('act-impl-to').value < $('act-impl-from').value) $('act-impl-from').value = $('act-impl-to').value; actionFormChanged(true); });
    $('act-rep-open').addEventListener('change', () => {
      if ($('act-rep-open').checked && state.ds) { const [a] = getRange('act'); setRange('act', a, state.ds.rows.length - 1); }
      actionFormChanged(true);
    });
  }

  async function init() {
    try { $('app-version').textContent = t('Version {v}', { v: chrome.runtime.getManifest().version }); } catch { $('app-version').textContent = t('Version de test'); }
    // Choix de la langue : rechargement de la page pour tout retraduire
    if ($('lang-pick')) {
      const lp = $('lang-pick');
      lp.innerHTML = Object.entries(I18n.LANGS).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('');
      lp.value = I18n.lang;
      lp.addEventListener('change', () => { I18n.setLang(lp.value); location.reload(); });
    }
    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    Chart.defaults.color = '#637381';
    Chart.defaults.borderColor = 'rgba(145,158,171,0.2)';
    Chart.defaults.plugins.legend.labels.usePointStyle = true;
    Chart.defaults.datasets.bar.categoryPercentage = 0.94;
    Chart.defaults.datasets.bar.barPercentage = 0.94;
    // Beaucoup de barres affichées (jour, semaine) : barres jointives, sinon l'espace entre elles les rend invisibles
    Chart.register({ id: 'denseBars', beforeUpdate(chart) {
      const x = chart.options.scales && chart.options.scales.x, n = (chart.data.labels || []).length;
      const shown = (x && x.max != null ? x.max : n - 1) - (x && x.min != null ? x.min : 0) + 1;
      chart.data.datasets.forEach(d => {
        if (d.type !== 'bar') return;
        d.barPercentage = shown > 120 ? 1 : undefined;
        d.categoryPercentage = shown > 120 ? 1 : undefined;
      });
    } });
    bind();
    state.settings = { crit: 'ipmvp', ...((await store.get('settings')) || {}) };
    state.models = (await store.get('models')) || [];
    state.activeModelId = (await store.get('activeModelId')) || state.models[0]?.id || null;
    state.actions = (await store.get('actions')) || [];
    state.activeActionId = (await store.get('activeActionId')) || state.actions[0]?.id || null;
    const ds = await store.get('ds');
    if (ds) { state.ds = ds; enrich(); }
    renderAll();
    await consumePending();
    if (hasChrome) chrome.storage.onChanged.addListener(ch => { if (ch.pendingImport && ch.pendingImport.newValue) consumePending(); });
  }
  init();
})();
