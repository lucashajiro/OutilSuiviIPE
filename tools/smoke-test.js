// Charge les scripts de app.html dans Node avec un DOM factice pour détecter les erreurs au chargement
// (ReferenceError, TDZ, etc.) que `node --check` ne voit pas. Usage : node tools/smoke-test.js "Outil suivi des IPEs"
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = process.argv[2];

const stub = () => {
  const f = function () {};
  return new Proxy(f, {
    get(t, k) {
      if (k === 'then') return undefined;
      if (k === Symbol.toPrimitive) return () => '';
      if (k === Symbol.iterator) return function* () {};
      if (k === 'length') return 0;
      if (k in t && typeof k === 'symbol') return t[k];
      return stub();
    },
    set() { return true; },
    apply() { return stub(); },
    construct() { return stub(); },
  });
};

const errors = [];
const ctx = {
  console, setTimeout, clearTimeout, Promise, Math, JSON, Date, Intl, Set, Map, Number, String, Array, Object, Symbol, Error, RegExp, isFinite, isNaN, parseFloat, parseInt, URL, TextEncoder, TextDecoder,
  document: stub(), localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  Chart: stub(), requestAnimationFrame: () => 0, getComputedStyle: () => ({ fontFamily: 'x' }),
  indexedDB: stub(), crypto: stub(), fetch: async () => ({ ok: false, status: 0 }), alert() {}, confirm: () => false,
};
ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
vm.createContext(ctx);
process.on('unhandledRejection', e => errors.push('rejet async : ' + (e && e.stack || e)));

const html = fs.readFileSync(path.join(dir, 'app.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(s => !s.startsWith('lib/'));
for (const s of scripts) {
  try { vm.runInContext(fs.readFileSync(path.join(dir, s), 'utf8'), ctx, { filename: s }); console.log('chargé', s); }
  catch (e) { errors.push(`${s} : ${e.stack.split('\n').slice(0, 2).join(' | ')}`); }
}
// Calcul des économies (js/savings.js) sur des cas connus
const checks = `(() => {
  const eq = (a, b, what) => { if (!(Math.abs(a - b) < 1e-9)) throw new Error(what + ' : ' + a + ' au lieu de ' + b); };
  const m = { intercept: true, factors: ['x'], coefs: [10, 2], inv: [[0.5, 0], [0, 0.01]], df: 10, stats: { rmse: 1, n: 12 } };
  const pts = [1, 2, 3].map(i => ({ i, date: '2025-0' + i + '-01', reel: 10 + 20 * i - 5, fv: { x: 10 * i } }));
  pts.push({ i: 4, date: '2025-04-01', reel: 50, fv: null });
  const r = Savings.compute(m, pts);
  eq(r.n, 3, 'périodes'); eq(r.nOutDomain, 1, 'hors domaine'); eq(r.saving, 15, 'économies'); eq(r.lines[2].cumSaving, 15, 'cumul');
  eq(r.se, Math.sqrt(3 + 9 * 0.5 + 3600 * 0.01), 'erreur type');
  eq(Savings.compute(m, pts, { backcast: true }).saving, -15, 'économies post → ante');
  const a = Savings.splitPeriods([0, 11], [12, 13], [10, 20]);
  eq(a.keep.length, 7, 'suivi retenu'); eq(a.dropped.impl, 2, 'travaux retirés'); eq(a.dropped.ref, 2, 'référence retirée'); eq(+a.backcast, 0, 'sens');
  const b = Savings.splitPeriods([12, 23], [8, 9], [0, 15]);
  eq(+b.backcast, 1, 'sens post → ante'); eq(b.keep.length, 8, 'suivi avant travaux'); eq(b.dropped.wrongSide, 2, 'mauvais côté'); eq(b.dropped.ref, 4, 'référence retirée (post → ante)');
  eq(+Savings.splitPeriods([0, 12], [12, 13], [14, 20]).refOverlapsImpl, 1, 'référence sur les travaux');
  eq(Savings.expectedOver({ value: 120, kind: 'abs' }, { n: 6, totA: 1000 }, 'mois'), 60, 'prévu absolu');
  eq(Savings.expectedOver({ value: 10, kind: 'pct' }, { n: 6, totA: 1000 }, 'mois'), 100, 'prévu en %');
  eq(Savings.targetAt({ value: 120, kind: 'abs' }, 500, 'mois'), 490, 'objectif');
  // Jours de relance : premier jour ouvré après une fermeture (lundi, lendemain de férié)
  eq(Stats.calendarCounts('2025-02-10', 'jour').rel, 1, 'relance un lundi');
  eq(Stats.calendarCounts('2025-02-11', 'jour').rel, 0, 'pas de relance un mardi');
  eq(Stats.calendarCounts('2025-04-21', 'jour').rel, 0, 'pas de relance un lundi férié');
  eq(Stats.calendarCounts('2025-04-22', 'jour').rel, 1, 'relance au lendemain du lundi de Pâques');
  eq(Stats.calendarCounts('2025-02-01', 'mois').rel, 4, 'relances en février 2025');
  return 'ok';
})()`;
try { vm.runInContext(checks, ctx, { filename: 'controles' }); console.log('contrôles du calcul des économies : ok'); }
catch (e) { errors.push('contrôles : ' + e.message); }

// Dictionnaire anglais (js/i18n-en*.js) : mêmes {variables} dans le texte français et sa traduction
for (const f of fs.readdirSync(path.join(dir, 'js')).filter(f => /^i18n-en.*\.js$/.test(f))) {
  const entries = {};
  try { vm.runInNewContext(fs.readFileSync(path.join(dir, 'js', f), 'utf8'), { I18n: { add: (l, e) => Object.assign(entries, e) } }); }
  catch (e) { errors.push(`${f} : ${e.message}`); continue; }
  const vars = s => [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');
  const bad = Object.entries(entries).filter(([k, v]) => typeof v !== 'string' || vars(k) !== vars(v)).map(([k]) => k);
  if (bad.length) errors.push(`${f} : variables différentes entre français et anglais pour ${bad.length} texte(s) : ${bad.slice(0, 5).join(' | ')}`);
  else console.log(`traductions ${f} : ${Object.keys(entries).length} textes, variables cohérentes`);
}

setTimeout(() => {
  if (errors.length) { console.log('ERREURS :\n' + errors.join('\n')); process.exit(1); }
  console.log('Aucune erreur au chargement');
}, 300);
