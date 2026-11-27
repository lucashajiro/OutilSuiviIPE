// Calcul des économies : consommation attendue par un IPE, écarts réel − attendu, incertitude,
// répartition des périodes d'une action (référence, travaux, suivi), comparaison au prévu.
// Fonctions pures, sans DOM : testables hors navigateur (tools/smoke-test.js).

const Savings = (() => {
  const S = typeof Stats !== 'undefined' ? Stats : require('./stats.js');
  const PER_YEAR = { mois: 12, semaine: 365.25 / 7, jour: 365.25 };
  const perYear = gran => PER_YEAR[gran] || 12;

  /**
   * Compare le réel à l'attendu sur une liste de périodes.
   * pts : [{ i, date, reel, fv }] dans l'ordre chronologique ; fv = valeurs des facteurs (forme figée de l'IPE),
   *       null si la période sort du domaine du modèle (ex. facteur nul alors que l'IPE l'exclut).
   * backcast : la référence est postérieure aux périodes comparées (chaînage post → ante) :
   *       l'IPE décrit l'état le plus récent, une consommation supérieure à l'attendu est donc une économie.
   * Économie = attendu − réel (ou réel − attendu en post → ante) ; positive = énergie économisée.
   */
  function compute(model, pts, { backcast = false } = {}) {
    const sign = backcast ? 1 : -1;
    const lines = [];
    let cum = 0, cumSaving = 0, nOutDomain = 0;
    pts.forEach(p => {
      if (!isFinite(p.reel)) return;
      const att = p.fv ? S.predict(model, p.fv) : NaN;
      if (!isFinite(att)) { nOutDomain++; return; }
      const ecart = p.reel - att, saving = sign * ecart;
      cum += ecart; cumSaving += saving;
      lines.push({ i: p.i, date: p.date, reel: p.reel, att, ecart, ecartPct: ecart / att, ipe: p.reel / att, cum, saving, cumSaving, fv: p.fv });
    });
    const out = { lines, n: lines.length, nOutDomain, backcast, sign };
    if (!lines.length) return out;
    out.totR = S.sum(lines.map(l => l.reel));
    out.totA = S.sum(lines.map(l => l.att));
    out.totE = out.totR - out.totA;
    out.saving = sign * out.totE;
    out.savingPct = out.saving / out.totA;
    // Incertitude de la consommation de référence ajustée (IPMVP : économies significatives si |écart| > 2 × erreur type)
    const rmse = model.stats ? model.stats.rmse : model.rmse;
    out.se = S.totalPredictionSE({ ...model, rmse }, lines.map(l => l.fv));
    out.tc = S.tCrit(model.df || (model.stats ? model.stats.n - model.coefs.length : NaN));
    out.u95 = out.tc * out.se;
    out.significant = isFinite(out.se) ? Math.abs(out.totE) > 2 * out.se : null;
    return out;
  }

  /**
   * Répartit les périodes de suivi d'une action. Indices de périodes [début, fin] :
   * ref = référence de l'IPE ([-1, -1] si absente des données), impl = travaux, rep = suivi choisi.
   * Seules comptent les périodes du bon côté des travaux (après si la référence est avant, avant sinon),
   * hors travaux et hors référence.
   */
  function splitPeriods(ref, impl, rep) {
    const hasRef = ref[0] >= 0 && ref[1] >= ref[0];
    const refOverlapsImpl = hasRef && ref[0] <= impl[1] && ref[1] >= impl[0];
    const backcast = hasRef && !refOverlapsImpl && ref[0] > impl[1];
    const keep = [], dropped = { impl: 0, wrongSide: 0, ref: 0 };
    for (let i = rep[0]; i <= rep[1]; i++) {
      if (i >= impl[0] && i <= impl[1]) { dropped.impl++; continue; }
      if (hasRef && i >= ref[0] && i <= ref[1]) { dropped.ref++; continue; }
      if (backcast ? i > impl[1] : i < impl[0]) { dropped.wrongSide++; continue; }
      keep.push(i);
    }
    return { backcast, refOverlapsImpl, keep, dropped };
  }

  // Valeur sur n périodes ramenée à une année
  const annualize = (v, n, gran) => (n > 0 ? v * perYear(gran) / n : NaN);

  /**
   * Économies prévues (ex ante) ramenées aux périodes comparées.
   * expected = { value, kind } : 'abs' = unité de l'IPE par an, 'pct' = % de la consommation attendue.
   */
  function expectedOver(expected, res, gran) {
    if (!expected || !isFinite(expected.value) || !res.n) return NaN;
    return expected.kind === 'pct' ? expected.value / 100 * res.totA : expected.value * res.n / perYear(gran);
  }
  // Consommation visée sur une période : attendu diminué des économies prévues
  function targetAt(expected, att, gran, backcast = false) {
    if (!expected || !isFinite(expected.value) || !isFinite(att)) return NaN;
    const save = expected.kind === 'pct' ? expected.value / 100 * att : expected.value / perYear(gran);
    return backcast ? att + save : att - save;
  }

  return { compute, splitPeriods, annualize, expectedOver, targetAt, perYear };
})();

if (typeof module !== 'undefined') module.exports = Savings;
