// Clic sur l'icône de l'extension :
//  - sur une page d'un site du dashboard Smart Impulse (quel que soit le graphique affiché) ou sur une page
//    de supervision du back-office : on récupère l'énergie par usage au pas mensuel, hebdomadaire et journalier
//    de l'installation, avec DJU, température et informations du site, puis on ouvre l'application qui les charge ;
//  - ailleurs : on ouvre simplement l'application.
// Le lien « Suivi des IPE » de la supervision (js/supervision.js) fait de même et ouvre l'onglet Suivi sur l'IPE choisi.
importScripts('js/extract.js', 'js/fetch-installation.js');

const DASHBOARD = /^https:\/\/dashboard\.smart-impulse\.com\//;
const SUPERVISION = /^https:\/\/admin\.smart-impulse\.com\/monitoring\/breakdown_supervision\/run\//;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Après une mise à jour lancée depuis l'application (js/update.js), l'extension se recharge
// et ferme ses onglets : on rouvre l'application.
chrome.runtime.onInstalled.addListener(async () => {
  const { reopenAfterUpdate } = await chrome.storage.local.get('reopenAfterUpdate');
  if (!reopenAfterUpdate) return;
  await chrome.storage.local.remove('reopenAfterUpdate');
  chrome.tabs.create({ url: chrome.runtime.getURL('app.html') });
});

const run = async (tabId, func, args = []) => {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args });
  return res ? res.result : null;
};

async function importFromTab(tab, focus = null) {
  let pending;
  try {
    if (SUPERVISION.test(tab.url)) {
      const inst = await run(tab.id, readSupervisionInstallation);
      pending = !inst || inst.error ? (inst || { error: 'Aucune donnée renvoyée par la page.' })
        : await run(tab.id, fetchInstallationData, [{ apiBase: '/api', ...inst, preferred: focus && focus.granularity || 'semaine', source: tab.url }]);
    } else {
      const path = new URL(tab.url).pathname.split('/');
      const uuids = path.filter(p => UUID.test(p));
      const gran = { month: 'mois', week: 'semaine', day: 'jour' }[path.find(p => ['month', 'week', 'day'].includes(p))] || null;
      pending = uuids.length
        ? await run(tab.id, fetchInstallationData, [{ apiBase: '/services/api', siteUuid: uuids[0], installationUuid: uuids[1] || null, preferred: gran, source: tab.url.split('?')[0] }])
        : { error: "Ouvre une page d'un site du dashboard (l'adresse doit contenir l'identifiant du site)." };
      // API indisponible : lecture du graphique affiché, comme avant
      if (!pending || pending.error) {
        const chart = await run(tab.id, extractSmartImpulseData).catch(() => null);
        if (chart && chart.ds) pending = chart;
      }
    }
    if (!pending) pending = { error: 'Aucune donnée renvoyée par la page.' };
  } catch (e) {
    pending = { error: 'Lecture impossible : ' + e.message };
  }
  if (focus) pending.focus = focus;
  pending.at = Date.now();
  await chrome.storage.local.set({ pendingImport: pending });
}

chrome.action.onClicked.addListener(async tab => {
  if (tab && tab.url && (DASHBOARD.test(tab.url) || SUPERVISION.test(tab.url))) await importFromTab(tab);
  chrome.tabs.create({ url: chrome.runtime.getURL('app.html') });
});

// Lien « Suivi des IPE » de la supervision : import de l'installation, puis onglet Suivi sur l'IPE choisi
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== 'openIpe' || !sender.tab) return;
  (async () => {
    await importFromTab(sender.tab, { tab: 'suivi', modelId: msg.modelId || null, granularity: msg.granularity || null });
    chrome.tabs.create({ url: chrome.runtime.getURL('app.html'), index: sender.tab.index + 1 });
    reply({ ok: true });
  })();
  return true;
});
