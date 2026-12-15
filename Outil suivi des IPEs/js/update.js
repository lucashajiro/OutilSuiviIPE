// IPE Builder — mise à jour depuis GitHub
//
// Une extension ne peut pas réécrire ses propres fichiers. On passe donc par l'accès aux dossiers
// du navigateur (File System Access) : l'utilisateur désigne une fois le dossier de l'extension,
// on y écrit les fichiers modifiés de la dernière version publiée sur GitHub, puis l'extension se recharge.
// Le chemin du dossier ne change pas : les IPE enregistrés (stockage local de Chrome) sont conservés.
(() => {
  'use strict';
  const REPO = 'lucashajiro/OutilSuiviIPE';
  const BRANCH = 'main';
  const DIR = 'Outil suivi des IPEs'; // dossier de l'extension dans le dépôt
  const API = `https://api.github.com/repos/${REPO}`;
  const RAW = `https://raw.githubusercontent.com/${REPO}`;
  const t = (s, v) => (typeof I18n !== 'undefined' ? I18n.t(s, v) : s);
  const enc = p => p.split('/').map(encodeURIComponent).join('/');

  const $ = id => document.getElementById(id);
  const hasChrome = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id;
  const localVersion = () => (hasChrome ? chrome.runtime.getManifest().version : '0');

  function setStatus(text, kind = '') {
    const el = $('update-status');
    el.textContent = text;
    el.className = 'update-status' + (kind ? ' ' + kind : '');
  }

  // Compare deux numéros de version "a.b.c" (> 0 si a est plus récent)
  function cmpVersion(a, b) {
    const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d;
    }
    return 0;
  }

  // Identifiant git d'un fichier : SHA-1 de "blob <taille>\0<contenu>"
  async function gitSha(bytes) {
    const head = new TextEncoder().encode(`blob ${bytes.byteLength}\0`);
    const buf = new Uint8Array(head.length + bytes.byteLength);
    buf.set(head); buf.set(new Uint8Array(bytes), head.length);
    const h = await crypto.subtle.digest('SHA-1', buf);
    return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // Un clone git sous Windows (core.autocrlf) a des fins de ligne CRLF alors que GitHub stocke LF :
  // on retire les \r avant de comparer, pour ne pas voir tous les fichiers texte comme modifiés.
  function toLF(bytes) {
    const a = new Uint8Array(bytes), out = new Uint8Array(a.length);
    let n = 0;
    for (let i = 0; i < a.length; i++) if (!(a[i] === 13 && a[i + 1] === 10)) out[n++] = a[i];
    return out.slice(0, n).buffer;
  }

  async function getJSON(url) {
    const r = await fetch(url, { cache: 'no-store' });
    if (r.status === 404) throw new Error(t('dépôt introuvable (est-il bien public ?)'));
    if (r.status === 403) throw new Error(t('limite de requêtes GitHub atteinte, réessayer dans une heure'));
    if (!r.ok) throw new Error(t('GitHub a répondu {s}', { s: r.status }));
    return r.json();
  }

  // ---------- Mémorisation du dossier choisi (IndexedDB : seul stockage qui garde un handle) ----------
  const idb = (mode, fn) => new Promise((resolve, reject) => {
    const open = indexedDB.open('ipe-update', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    };
  });
  const loadHandle = () => idb('readonly', s => s.get('dir')).catch(() => null);
  const saveHandle = h => idb('readwrite', s => s.put(h, 'dir'));

  async function readFile(dir, path) {
    try {
      const parts = path.split('/');
      let d = dir;
      for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
      const f = await (await d.getFileHandle(parts.at(-1))).getFile();
      return await f.arrayBuffer();
    } catch { return null; }
  }

  async function writeFile(dir, path, bytes) {
    const parts = path.split('/');
    let d = dir;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
    const w = await (await d.getFileHandle(parts.at(-1), { create: true })).createWritable();
    await w.write(bytes);
    await w.close();
  }

  // Manifest du dossier s'il contient une copie de cette extension, sinon null
  async function readManifest(dir) {
    const m = await readFile(dir, 'manifest.json');
    if (!m) return null;
    try {
      const j = JSON.parse(new TextDecoder().decode(m));
      return j.name === chrome.runtime.getManifest().name ? j : null;
    } catch { return null; }
  }

  // Le dossier choisi s'il contient l'extension, sinon le premier sous-dossier qui la contient,
  // jusqu'à 2 niveaux : la racine du dépôt, ou OutilSuiviIPE-main/OutilSuiviIPE-main d'un ZIP GitHub
  async function findExtensionDir(dir, depth = 2) {
    if (await readManifest(dir)) return dir;
    if (!depth) return null;
    const subs = [];
    try {
      for await (const h of dir.values()) if (h.kind === 'directory' && !h.name.startsWith('.')) subs.push(h);
    } catch { return null; }
    subs.sort((a, b) => (b.name === DIR) - (a.name === DIR)); // « Outil suivi des IPEs » en premier
    for (const s of subs) {
      const found = await findExtensionDir(s, depth - 1);
      if (found) return found;
    }
    return null;
  }

  // Une copie plus ancienne que la version lancée par Chrome n'est pas le dossier chargé
  // (ex. un ancien téléchargement) : la mettre à jour ne changerait rien à l'extension utilisée
  async function isOlderCopy(dir) {
    const m = await readManifest(dir);
    return !m || cmpVersion(m.version, localVersion()) < 0;
  }

  async function getDir() {
    let dir = await loadHandle();
    if (dir && (await dir.queryPermission({ mode: 'readwrite' })) !== 'granted' &&
        (await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') dir = null;
    if (dir && (await isOlderCopy(dir))) dir = null; // dossier mémorisé déplacé, supprimé ou mauvais
    if (!dir) {
      // Pas d'alert() ici : la boîte de dialogue consomme le clic et Chrome refuse ensuite le sélecteur
      setStatus(t('Sélectionne le dossier « {dir} » (ou le dossier qui le contient), puis autorise la modification. Ce choix est mémorisé.', { dir: DIR }));
      const picked = await window.showDirectoryPicker({ id: 'ipe-extension', mode: 'readwrite' });
      dir = await findExtensionDir(picked);
      if (!dir) throw new Error(t("« {name} » ne contient pas l'extension (manifest.json introuvable, même dans ses sous-dossiers)", { name: picked.name }));
      const m = await readManifest(dir);
      if (cmpVersion(m.version, localVersion()) < 0) {
        throw new Error(t("« {name} » contient une ancienne copie (version {old}) alors que Chrome utilise la version {v} : choisis le dossier indiqué dans chrome://extensions → Détails → Chargée depuis", { name: dir.name, old: m.version, v: localVersion() }));
      }
      await saveHandle(dir);
    }
    return dir;
  }

  // Écriture des fichiers. Chrome fait analyser chaque fichier écrit (Safe Browsing, antivirus de Windows) ;
  // un fichier refusé fait échouer l'écriture (AbortError, comme une annulation). On s'arrête alors et on remet
  // les fichiers déjà remplacés dans leur état d'origine, pour ne pas laisser un mélange de deux versions.
  async function install(dir, files) {
    const done = [];
    for (const f of files) {
      try { await writeFile(dir, f.path, f.bytes); done.push(f); }
      catch (e) {
        let restored = 0;
        for (const g of done.reverse()) {
          try {
            if (g.old) await writeFile(dir, g.path, g.old);
            else {
              const parts = g.path.split('/');
              let d = dir;
              for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
              await d.removeEntry(parts.at(-1));
            }
            restored++;
          } catch { /* fichier laissé dans la nouvelle version */ }
        }
        const left = done.length - restored;
        const err = new Error(
          t("Écriture de {f} refusée par Chrome ou l'antivirus de Windows ({e}).", { f: f.path, e: (e && (e.message || e.name)) || e }) + ' ' +
          (left ? t('{n} fichier(s) déjà remplacé(s) n\'ont pas pu être remis à l\'état d\'origine : mets à jour à la main.', { n: left })
                : t('Aucun fichier modifié, la version {v} reste installée.', { v: localVersion() })) + ' ' +
          t('Mise à jour manuelle : « git pull » dans le clone, ou ZIP téléchargé depuis GitHub, puis recharger l\'extension.'));
        err.name = 'WriteBlocked';
        throw err;
      }
    }
  }

  // ---------- Mise à jour ----------
  let busy = false;
  async function update() {
    if (busy) return;
    busy = true; $('btn-update').disabled = true;
    try {
      // En premier : le sélecteur de dossier et la demande d'autorisation exigent un clic récent
      const dir = await getDir();

      setStatus(t('Recherche de la dernière version…'));
      const commit = await getJSON(`${API}/commits/${BRANCH}`);
      const tree = await getJSON(`${API}/git/trees/${commit.sha}?recursive=1`);
      if (tree.truncated) throw new Error(t('liste de fichiers GitHub incomplète'));
      const prefix = DIR + '/';
      const remote = tree.tree
        .filter(e => e.type === 'blob' && e.path.startsWith(prefix))
        .map(e => ({ path: e.path.slice(prefix.length), repoPath: e.path, sha: e.sha }));
      if (!remote.some(f => f.path === 'manifest.json')) throw new Error(t('manifest.json introuvable dans « {dir} » sur GitHub', { dir: DIR }));

      setStatus(t('Comparaison des fichiers…'));
      const changed = [];
      for (const f of remote) {
        const local = await readFile(dir, f.path);
        if (!local || ((await gitSha(local)) !== f.sha && (await gitSha(toLF(local))) !== f.sha)) changed.push({ ...f, old: local });
      }
      if (!changed.length) { setStatus(t('À jour (version {v})', { v: localVersion() }), 'ok'); return; }

      // Téléchargement complet et vérifié avant toute écriture : en cas d'échec, rien n'est modifié
      setStatus(t('Téléchargement de {n} fichier(s)…', { n: changed.length }));
      const files = await Promise.all(changed.map(async f => {
        const r = await fetch(`${RAW}/${commit.sha}/${enc(f.repoPath)}`, { cache: 'no-store' });
        if (!r.ok) throw new Error(t('téléchargement de {f} impossible ({s})', { f: f.path, s: r.status }));
        const bytes = await r.arrayBuffer();
        if ((await gitSha(bytes)) !== f.sha) throw new Error(t('fichier {f} corrompu au téléchargement', { f: f.path }));
        return { ...f, bytes };
      }));
      const mf = files.find(f => f.path === 'manifest.json');
      const newVersion = mf ? JSON.parse(new TextDecoder().decode(mf.bytes)).version : localVersion();

      const list = changed.map(f => '• ' + f.path).slice(0, 15).join('\n') + (changed.length > 15 ? '\n…' : '');
      // Garde-fou : la synchronisation écrase tout fichier local différent de GitHub, y compris des
      // modifications pas encore publiées (ex. dans un clone git où l'on développe).
      const cmp = cmpVersion(localVersion(), newVersion);
      const warning = cmp > 0
        ? t('⚠ ATTENTION : la version installée ({v}) est PLUS RÉCENTE que celle de GitHub ({nv}).', { v: localVersion(), nv: newVersion }) + '\n' +
          t('Si ce dossier contient des modifications pas encore publiées sur GitHub, elles seront DÉFINITIVEMENT PERDUES.') + '\n\n'
        : cmp === 0
          ? t('⚠ Même numéro de version ({nv}) mais des fichiers diffèrent de GitHub.', { nv: newVersion }) + '\n' +
            t("S'il s'agit de modifications locales pas encore publiées, elles seront perdues.") + '\n\n'
          : '';
      if (!confirm(warning + t('Version installée : {v}', { v: localVersion() }) + '\n' + t('Version GitHub : {nv}', { nv: newVersion }) + '\n\n' +
                   t('{n} fichier(s) à remplacer par la version GitHub :', { n: changed.length }) + `\n${list}\n\n` +
                   t("L'extension se rechargera ensuite (les IPE enregistrés sont conservés). Continuer ?"))) {
        setStatus(t('Mise à jour annulée')); return;
      }
      // Version locale plus récente : seconde confirmation, la perte de travail étant irréversible
      if (cmp > 0 && !confirm(t('Confirmer le retour à la version {nv} de GitHub ? Les fichiers locaux listés seront écrasés.', { nv: newVersion }))) {
        setStatus(t('Mise à jour annulée')); return;
      }

      setStatus(t('Installation…'));
      files.sort((a, b) => (a.path === 'manifest.json') - (b.path === 'manifest.json')); // manifest en dernier
      await install(dir, files);

      setStatus(t('Version {nv} installée, redémarrage…', { nv: newVersion }), 'ok');
      await chrome.storage.local.set({ reopenAfterUpdate: true }); // background.js rouvre l'application
      setTimeout(() => chrome.runtime.reload(), 800);
    } catch (e) {
      if (e && e.name === 'AbortError') setStatus(t('Mise à jour annulée'));
      else if (e && (e.name === 'SecurityError' || e.name === 'NotAllowedError')) setStatus(t('Chrome a bloqué le choix du dossier : clique à nouveau sur « Mettre à jour ».'), 'err');
      else setStatus(t('Échec : {e}', { e: e && e.message ? e.message : e }), 'err');
    } finally {
      busy = false; $('btn-update').disabled = false;
    }
  }

  // Vérification légère à l'ouverture (fichier brut, hors quota API) : signale une nouvelle version
  async function checkSilently() {
    try {
      const r = await fetch(`${RAW}/${BRANCH}/${enc(DIR)}/manifest.json`, { cache: 'no-store' });
      if (!r.ok) return;
      const v = (await r.json()).version;
      if (cmpVersion(v, localVersion()) > 0) {
        $('btn-update').classList.add('has-update');
        setStatus(t('Version {v} disponible', { v }));
      }
    } catch { /* hors ligne : rien à signaler */ }
  }

  function initUpdate() {
    const btn = $('btn-update');
    if (!btn) return;
    if (!hasChrome || !window.showDirectoryPicker) { btn.hidden = true; return; }
    btn.addEventListener('click', update);
    checkSilently();
  }
  initUpdate();
})();
