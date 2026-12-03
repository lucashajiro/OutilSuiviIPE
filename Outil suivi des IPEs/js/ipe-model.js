// Calcul des facteurs d'un IPE, commun à l'application (js/app.js) et à la supervision du back-office
// (js/supervision.js) : horaires et jours fériés du site, facteurs non linéaires (seuil, carré, type de jour).
// Fonctions pures, sans DOM. Jours fériés : bibliothèque date-holidays (lib/holidays.js) si elle est chargée.

const IpeModel = (() => {
  const S = typeof Stats !== 'undefined' ? Stats : require('./stats.js');

  // Heures d'ouverture d'un créneau { open, from: 'HH:MM', to: 'HH:MM' } (passage de minuit accepté)
  const toH = t => { const [h, m] = (t || '0:0').split(':').map(Number); return h + (m || 0) / 60; };
  const slotHours = s => { if (!s.open || !s.from || !s.to) return 0; let h = toH(s.to) - toH(s.from); if (h <= 0) h += 24; return h; };

  // Jours fériés publics du pays du site ; undefined = repli sur les jours fériés français de stats.js
  const holidayCache = {};
  function holidayChecker(site) {
    if (!site.holidays) return () => false;
    if (typeof Holidays === 'undefined' || !site.country) return undefined;
    const key = site.country;
    let hd;
    try { hd = new Holidays(key); } catch { return () => false; }
    return iso => {
      const y = iso.slice(0, 4), ck = key + y;
      if (!holidayCache[ck]) holidayCache[ck] = new Set((hd.getHolidays(+y) || []).filter(h => h.type === 'public').map(h => h.date.slice(0, 10)));
      return holidayCache[ck].has(iso);
    };
  }
  // Options de Stats.calendarCounts pour un site { schedule, country, holidays }
  const calendarOptions = site => ({
    open: site.schedule.map(s => !!s.open),
    hours: site.schedule.map(slotHours),
    isHoliday: holidayChecker(site),
  });

  // Facteurs calculés à partir du calendrier (clés en français, communes aux données et aux IPE)
  const DERIVED = ['Jours ouvrés', 'Jours non ouvrés', 'Jours de relance', "Heures d'ouverture", 'Jours calendaires'];
  function calendarValues(date, gran, opts) {
    const c = S.calendarCounts(date, gran, opts);
    return { 'Jours ouvrés': c.jo, 'Jours non ouvrés': c.jno, 'Jours de relance': c.rel, "Heures d'ouverture": c.hours, 'Jours calendaires': c.total };
  }

  // ---------- Facteurs non linéaires ----------
  // seuil : max(0, X − s) (modèle à point de changement, « 3P ») ; carre : X²
  // jo, jno, rel : X les jours ouvrés, non ouvrés ou de relance, 0 les autres jours (données journalières :
  // la réponse au climat d'un bâtiment occupé, inoccupé ou en relance après fermeture n'est pas la même)
  const DAY_TYPES = {
    jo: { col: 'Jours ouvrés', key: 'jours ouvrés', label: 'jour ouvré' },
    jno: { col: 'Jours non ouvrés', key: 'jours non ouvrés', label: 'jour non ouvré' },
    rel: { col: 'Jours de relance', key: 'jours de relance', label: 'jour de relance' },
  };
  // t : forme { kind, s } ; x : valeur du facteur de base ; r : ligne { values } (indicateurs de type de jour)
  function tfVal(t, x, sv = t.s, r = null) {
    if (x == null || !isFinite(x)) return null;
    const dt = DAY_TYPES[t.kind];
    if (dt) { const ind = r ? r.values[dt.col] : null; return ind == null || !isFinite(ind) ? null : x * ind; }
    return t.kind === 'seuil' ? Math.max(0, x - sv) : x * x;
  }

  return { slotHours, holidayChecker, calendarOptions, calendarValues, DERIVED, DAY_TYPES, tfVal };
})();

if (typeof module !== 'undefined') module.exports = IpeModel;
