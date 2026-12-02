// IPE Builder — langue de l'interface (français ou anglais)
//
// Le français est la langue source : chaque texte s'écrit en français dans le code et sert de clé au
// dictionnaire anglais (js/i18n-en.js). Un texte sans traduction reste en français.
// Les clés internes des données (noms de colonnes comme « Jours ouvrés », pas « mois »/« semaine »/« jour »)
// restent en français pour que les IPE enregistrés restent valables : seul l'affichage est traduit.
const I18n = (() => {
  'use strict';
  const LANGS = { fr: 'Français', en: 'English' };
  const dict = { en: {} };
  const missing = new Set();

  function detect() {
    try { const s = localStorage.getItem('ipe-lang'); if (LANGS[s]) return s; } catch { /* stockage indisponible */ }
    const nav = (typeof navigator !== 'undefined' && navigator.language) || 'fr';
    return /^fr\b/i.test(nav) ? 'fr' : 'en';
  }
  let lang = detect();

  const norm = s => String(s).replace(/\s+/g, ' ').trim();
  // t('Texte avec {n} valeurs', { n: 3 }) : traduit puis remplace les {variables}
  function t(s, vars) {
    if (s == null) return s;
    let out = String(s);
    if (lang !== 'fr') {
      const k = norm(out), tr = dict[lang][k];
      if (tr != null) out = tr;
      else if (/[a-zà-ÿ]{2}/i.test(k)) missing.add(k);
    }
    return vars ? out.replace(/\{(\w+)\}/g, (m, v) => (vars[v] != null ? vars[v] : m)) : out;
  }
  // Traduction seulement si le texte est au dictionnaire (noms de colonnes : ceux de l'utilisateur restent tels quels)
  const tk = s => (lang !== 'fr' && s != null && dict[lang][norm(s)] != null ? dict[lang][norm(s)] : s);

  // Traduction des textes et attributs statiques d'une page (app.html), au chargement
  const ATTRS = ['placeholder', 'title', 'aria-label'];
  function translateDom(root) {
    if (lang === 'fr' || !root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: n => (n.parentNode && /^(SCRIPT|STYLE)$/.test(n.parentNode.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(n => {
      const k = norm(n.nodeValue); if (!k) return;
      const tr = t(k); if (tr === k) return;
      const lead = /^\s*/.exec(n.nodeValue)[0], trail = /\s*$/.exec(n.nodeValue)[0];
      n.nodeValue = lead + tr + trail;
    });
    root.querySelectorAll('*').forEach(el => ATTRS.forEach(a => { if (el.hasAttribute(a)) el.setAttribute(a, t(el.getAttribute(a))); }));
    if (root === document.body || root === document.documentElement) document.documentElement.lang = lang;
  }

  function setLang(l) {
    if (!LANGS[l]) return;
    try { localStorage.setItem('ipe-lang', l); } catch { /* ignore */ }
    lang = l;
  }

  return {
    t, tk, translateDom, setLang, LANGS, missing,
    get lang() { return lang; },
    get locale() { return lang === 'fr' ? 'fr-FR' : 'en-GB'; },
    add(l, entries) { Object.entries(entries).forEach(([k, v]) => { dict[l][norm(k)] = v; }); },
  };
})();
if (typeof module !== 'undefined') module.exports = I18n;
