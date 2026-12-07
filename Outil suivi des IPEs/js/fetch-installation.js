// Fonctions injectées par background.js dans une page Smart Impulse (dashboard ou supervision du back-office).
// Elles doivent rester autonomes (aucune référence à des variables extérieures) : Chrome les sérialise.

// Installation affichée sur une page de supervision du back-office (…/breakdown_supervision/run/<id>)
function readSupervisionInstallation() {
  const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  let list = [];
  try { list = JSON.parse(document.getElementById('list').textContent); } catch (e) { /* page pas encore prête */ }
  const label = (document.querySelector('#react-form-container .display-label span') || {}).textContent;
  const inst = list.find(i => label && (i.display_label === label.trim() || i.full_label === label.trim())) || list[0];
  if (!inst) return { error: "Installation introuvable sur cette page de supervision (page pas encore chargée ?)." };
  const site = UUID.exec(inst.dashboard_link || '');
  return { installationUuid: inst.uuid, siteUuid: site ? site[0] : null, timezone: inst.timezone, dateBeginMs: inst.date_begin_ms || null, label: inst.display_label || inst.full_label || '' };
}

// Énergie par usage (itemid) au pas mensuel, hebdomadaire et journalier, DJU, température extérieure moyenne
// et informations du site, depuis l'API de la page : '/services/api' sur le dashboard, '/api' dans le back-office.
// a = { apiBase, siteUuid, installationUuid, timezone, dateBeginMs, label, preferred, source }
async function fetchInstallationData(a) {
  const GRANS = { mois: ['month', 'len1month'], semaine: ['week', 'len1week'], jour: ['day', 'len1day'] };
  const DAYMS = 86400000;
  const get = async (path, optional) => {
    const r = await fetch(a.apiBase + path, { credentials: 'include', headers: { Accept: 'application/json' } });
    if (!r.ok) { if (optional) return null; throw new Error(`${r.status} : ${path.split('?')[0]}`); }
    return r.json();
  };
  const asList = x => (Array.isArray(x) ? x : []);
  try {
    const siteJ = a.siteUuid ? await get(`/rest/site/${a.siteUuid}/v10/`, true) : null;
    const inst = a.installationUuid || (siteJ && siteJ.default_installation);
    if (!inst) return { error: "Installation introuvable : ouvre une page d'un site du dashboard." };
    const tz = a.timezone || (siteJ && siteJ.timezone) || 'Europe/Paris';
    const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const local = ts => { const p = {}; fmt.formatToParts(new Date(ts)).forEach(x => { p[x.type] = x.value; }); return { date: `${p.year}-${p.month}-${p.day}`, midnight: p.hour === '00' && p.minute === '00' }; };
    const nextDay = d => new Date(Date.parse(d + 'T00:00:00Z') + DAYMS).toISOString().slice(0, 10);
    const q = (from, to) => `date_start=${encodeURIComponent(from + ' 00:00:00')}&date_end=${encodeURIComponent(to + ' 00:00:00')}`;
    const end = local(Date.now() + 2 * DAYMS).date;

    // 1. Énergie mensuelle depuis 2010 : début des données, puis le reste à partir de ce mois
    const month = asList(await get(`/dashboard/aggregation/energy_per_month/${inst}?${q('2010-01-01', end)}`));
    const firstTs = Math.min(...month.flatMap(s => asList(s && s.data).filter(p => Array.isArray(p) && p[1] != null).map(p => p[0])));
    if (!isFinite(firstTs)) return { error: "Aucune donnée d'énergie pour cette installation." };
    const start = local(firstTs).date.slice(0, 8) + '01';
    const R = q(start, end);
    const [week, day, ...wx] = await Promise.all([
      get(`/dashboard/aggregation/energy_per_week/${inst}?${R}`),
      get(`/dashboard/aggregation/energy_per_day/${inst}?${R}`),
      ...Object.values(GRANS).flatMap(([, iv]) => [
        get(`/dashboard/temperature/degree-day/${inst}?${R}&interval=${iv}`, true).catch(() => null),
        get(`/dashboard/temperature/${inst}?${R}&interval=${iv}`, true).catch(() => null),
      ]),
    ]);
    const energy = { mois: month, semaine: asList(week), jour: asList(day) };

    // Périodes entièrement couvertes : du premier jour complet de mesure à hier (période en cours exclue)
    let beginMs = a.dateBeginMs;
    if (!beginMs && siteJ && Array.isArray(siteJ.metering_plan)) {
      const t = siteJ.metering_plan.map(m => Date.parse(m.date_begin_customer)).filter(isFinite);
      if (t.length) beginMs = Math.min(...t);
    }
    const firstDay = local(Math.min(...energy.jour.flatMap(s => asList(s && s.data).filter(p => Array.isArray(p) && p[1] != null).map(p => p[0])), firstTs)).date;
    let from = firstDay;
    if (beginMs) { const b = local(beginMs); from = b.midnight ? b.date : nextDay(b.date); }
    else from = nextDay(firstDay);   // premier jour peut-être partiel
    if (from < firstDay) from = firstDay;
    const coverage = { from, to: local(Date.now() - DAYMS).date };

    const site = siteInfo(siteJ, tz);
    const name = (siteJ && siteJ.label) || a.label || 'Site Smart Impulse';
    const datasets = {};
    Object.keys(GRANS).forEach((g, k) => {
      const dd = asList(wx[2 * k]), temp = asList(wx[2 * k + 1]);
      const columns = [], byDate = {};
      const put = (key, date, v) => { (byDate[date] = byDate[date] || {})[key] = v; };
      energy[g].filter(s => s && (s.type === 'stacked_element' || s.type === 'total')).forEach(s => {
        const total = s.type === 'total';
        let key = `${s.label || (total ? 'Total' : s.itemid)} (kWh)`;
        if (columns.some(c => c.key === key)) key = `${s.label} [${s.itemid}] (kWh)`;
        columns.push({ key, type: 'conso', color: total ? '#8f8d96' : (s.color || null), sid: 'item:' + s.itemid, itemId: s.itemid, ...(total ? { total: true } : {}) });
        asList(s.data).forEach(p => { if (Array.isArray(p)) put(key, local(p[0]).date, p[1] == null || !isFinite(p[1]) ? null : p[1] / 1000); });
      });
      const conso = columns.map(c => c.key);
      const dates = Object.keys(byDate).filter(d => conso.some(k => byDate[d][k] != null)).sort();
      const inRange = new Set(dates);
      const factor = (key, s, color) => {
        if (!s || !asList(s.data).length) return;
        columns.push({ key, type: 'facteur', color, sid: key });
        asList(s.data).forEach(p => { if (Array.isArray(p)) { const d = local(p[0]).date; if (inRange.has(d)) put(key, d, p[1] == null || !isFinite(p[1]) ? null : +p[1]); } });
      };
      factor('DJU chauffage', dd.find(s => s && s.type === 'hdd'), '#990033');
      factor('DJU climatisation', dd.find(s => s && s.type === 'cdd'), '#6BAED6');
      factor('Température moyenne extérieure', temp.find(s => s && s.type === 'temperature'), '#3182bd');
      // DJU d'un seul type renvoyé pour une période : l'autre vaut 0
      const hasH = columns.some(c => c.key === 'DJU chauffage'), hasC = columns.some(c => c.key === 'DJU climatisation');
      const rows = dates.map(date => {
        const values = byDate[date];
        if (hasH && hasC) {
          if (values['DJU chauffage'] == null && values['DJU climatisation'] != null) values['DJU chauffage'] = 0;
          if (values['DJU climatisation'] == null && values['DJU chauffage'] != null) values['DJU climatisation'] = 0;
        }
        return { date, values };
      });
      datasets[g] = { name, siteUuid: a.siteUuid || null, installationUuid: inst, granularity: g, columns, rows, coverage, site, source: a.source || null };
    });
    return { datasets, preferred: a.preferred || null };
  } catch (e) {
    return { error: 'Lecture impossible : ' + e.message };
  }

  // Informations du site (même format que l'onglet « Site information » du dashboard)
  function siteInfo(j, tz) {
    if (!j) return null;
    const md = j.metadata || {}, loc = j.location || {};
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const sched = md.openingSchedule || null;
    const kpi = n => (md.otherKPI || []).filter(k => k.kpi === n && isFinite(k.number))
      .map(k => ({ startDate: k.startDate, number: +k.number })).sort((x, y) => x.startDate.localeCompare(y.startDate));
    return {
      country: loc.country || null, address: loc.address || '', coordinates: loc.coordinates || null,
      timezone: j.timezone || tz || '', activity: md.mainActivity || '',
      surface: isFinite(md.buildingSurface) && md.buildingSurface > 0 ? +md.buildingSurface : null,
      schedule: sched ? days.map(d => {
        const s = sched[d];
        return s && s.openingTime && s.closingTime ? { open: true, from: s.openingTime, to: s.closingTime } : { open: false, from: '', to: '' };
      }) : null,
      cost: kpi('averagekWhCost'), co2: kpi('averageCO2Impact'), holidays: true,
    };
  }
}
