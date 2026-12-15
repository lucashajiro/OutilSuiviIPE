# IPE Builder – Smart Impulse

Extension Chrome pour **construire et suivre des Indicateurs de Performance Énergétique (IPE)** à partir des données du dashboard Smart Impulse ou d'un fichier CSV : corrélations, modèle de régression (situation énergétique de référence, SER), puis suivi réel vs attendu et calcul des économies.

Version actuelle : **0.21.1** (prototype). Interface en français ou en anglais (choix sous le menu latéral). Tout fonctionne hors ligne, dans le navigateur, et aucune donnée n'est envoyée à un serveur. Seul le bouton de mise à jour contacte GitHub, pour télécharger le code.

## Installation

1. Cloner ou télécharger ce dépôt.
2. Dans Chrome, ouvrir `chrome://extensions` et activer le **Mode développeur** (en haut à droite).
3. Cliquer sur **Charger l'extension non empaquetée** et choisir le dossier [`Outil suivi des IPEs/`](Outil%20suivi%20des%20IPEs/) (celui qui contient `manifest.json`).
4. Épingler l'extension « IPE Builder » dans la barre d'outils.

### Mettre à jour

À partir de la v0.10, le bouton **Mettre à jour** (sous le menu latéral) installe la dernière version publiée sur la branche `main` de ce dépôt, sans recharger l'extension à la main. Une pastille orange signale qu'une nouvelle version est disponible.

1. Au premier clic, sélectionner le dossier `Outil suivi des IPEs`, ou le dossier qui le contient (la racine du dépôt ou du ZIP : le bouton trouve le bon sous-dossier), et autoriser Chrome à le modifier. Une copie plus ancienne que la version utilisée par Chrome est refusée. Ce choix est mémorisé, mais Chrome peut redemander l'autorisation d'une session à l'autre.
2. Le bouton compare chaque fichier local à GitHub, télécharge et vérifie les fichiers modifiés, puis demande confirmation avant d'écrire. Si la version locale est plus récente que GitHub, ou a le même numéro avec des fichiers différents, un avertissement signale que des modifications non publiées seront perdues.
3. L'extension se recharge et l'application se rouvre. Les IPE enregistrés sont conservés.

Le dépôt doit être **public**, car le bouton télécharge les fichiers sans authentification. Les fichiers supprimés du dépôt ne sont pas supprimés localement, ce qui ne pose pas de problème. Pour publier une version, pousser sur `main` en augmentant `version` dans `manifest.json` : c'est ce numéro qui allume la pastille.

Pour passer de la v0.9 (sans bouton) à la v0.10, il faut faire la mise à jour une fois à la main : remplacer les fichiers du dossier, puis recharger l'extension.

### Pendant le développement

Après une modification du code, cliquer sur la flèche circulaire de l'extension dans `chrome://extensions` pour la recharger. Le numéro de version affiché sous le menu latéral permet de vérifier que la bonne version est chargée.

Avant de publier, vérifier que les scripts se chargent sans erreur et que le calcul des économies donne les valeurs attendues sur des cas connus (Node.js requis) :

```
node tools/smoke-test.js "Outil suivi des IPEs"
```

Ne pas cliquer sur **Mettre à jour** dans un clone qui contient des modifications non poussées : le bouton remet le dossier à l'identique de GitHub (un avertissement le rappelle).

> **Attention :** les IPE sont enregistrés dans le stockage local de Chrome, rattaché à l'extension. Ils sont perdus si l'extension est supprimée ou si son dossier est déplacé ou renommé. Exporter régulièrement les IPE en JSON (onglet **Suivi**).

## Démarrage rapide

- **Depuis le dashboard** : ouvrir une page *Analysis* sur `dashboard.smart-impulse.com` (énergie par mois, semaine ou jour), puis cliquer sur l'icône de l'extension. Les usages (kWh), les DJU et les informations du site (pays, surface, horaires, coût du kWh, intensité carbone) sont lus et l'application s'ouvre avec ces données.
- **Ailleurs** : un clic sur l'icône ouvre l'application vide. On peut alors cliquer sur **Charger l'exemple**, importer un CSV ou coller un tableau Excel.

### Format CSV / tableau collé

- Une ligne d'en-tête. Séparateur `;`, `,` ou tabulation (détecté automatiquement).
- **Première colonne = date** : `AAAA-MM-JJ`, `JJ/MM/AAAA`, `MM/AAAA` ou `AAAA-MM`.
- Colonnes suivantes : valeurs numériques. La virgule décimale est acceptée.
- La granularité (jour, semaine ou mois) est déduite de l'écart entre les dates. Le rôle de chaque colonne (consommation, facteur d'influence, ignorer) est proposé d'après son nom et peut être modifié.

```csv
Date;Chauffage;Éclairage;DJU chauffage
2024-01-01;12500;3400;380
2024-02-01;10800;3100;320
```

### Ajouter ses propres facteurs d'influence

Le bouton **Ajouter des colonnes (CSV)** (ou **Ajouter aux données chargées** sous le tableau collé) complète les données déjà chargées, par exemple depuis le dashboard, avec des colonnes d'un fichier : occupation, production, DJU d'une autre station… Même format que ci-dessus. Le fichier doit être au même pas de temps que les données : chaque ligne va dans la période qui contient sa date. Les colonnes ajoutées sont des facteurs d'influence par défaut, supprimables (✕) dans le tableau des colonnes, et reprises aux imports suivants de la même installation. « Importer un CSV » remplace au contraire toutes les données.

```csv
Date;Occupation (pers.);Production (t)
01/2024;420;1250
02/2024;435;1310
```

## Parcours dans l'application

| Onglet | Rôle |
|---|---|
| **Données** | Import, ajout de colonnes (facteurs d'influence propres) aux données chargées, rôle des colonnes, exclusion de périodes, consommations combinées (ex. chauffage + ventilation = CVC). Les jours ouvrés, non ouvrés, de relance et calendaires et les heures d'ouverture sont calculés automatiquement, jours fériés du pays compris. |
| **Corrélations** | Matrice des R² entre consommations et variables. Nuage de points lié au graphique temporel, régression linéaire, à seuil ou quadratique, exclusion de points, filtre k × RMSE. |
| **Modèle & SER** | Régression multiple sur la période de référence, avec t de Student, p-value, RMSE, CV(RMSE), NMBE et test F. Facteurs non linéaires (seuil `max(0, X − s)`, `X²`, répartition par type de jour : ouvré, non ouvré, relance). Test de toutes les combinaisons. Validation selon IPMVP, ISO 50001/50006 ou ASHRAE Guideline 14. Enregistrement de l'IPE. |
| **Suivi** | Comparaison réel vs attendu sur une période de suivi, économies par période et cumulées, incertitude à 95 %, alerte d'extrapolation. Export CSV (format Excel français) et export/import des IPE et des actions en JSON. |
| **Actions** | Économies d'une action de performance énergétique : IPE de référence (situation avant travaux), période de travaux exclue du calcul, période de suivi, économies mesurées ± incertitude, valeurs annuelles, comparaison aux économies prévues, économies en € et temps de retour. Contrôles de cohérence des périodes. Export CSV. |

Unités disponibles : kWh, kWh/m², €, €/m², kgCO₂e, kgCO₂e/m².

## Suivi des IPE dans la supervision du back-office

Sur les pages `admin.smart-impulse.com/monitoring/breakdown_supervision/run/…`, l'extension ajoute une section **Suivi des IPE** au panneau « Historique & KPIs » du script de supervision (Tampermonkey, v1.4 ou plus, qui fournit l'emplacement `#edith-ipe-slot`). Sans ce script, rien n'est affiché.

- IPE affichés : ceux enregistrés pour l'installation de la page (`installationUuid`, voir v0.15). L'IPE de l'usage choisi dans le panneau s'affiche ; les autres sont accessibles par leurs boutons.
- Pour chaque IPE : réel, attendu, écart et incertitude à 95 % sur la dernière période, les 4 dernières semaines ou 3 derniers mois, les 52 dernières semaines ou 12 derniers mois, et depuis la fin de la référence ; graphique réel vs attendu avec intervalle de prédiction à 95 % et écart cumulé depuis la référence.
- Données : consommations, DJU (base 18 °C, source météo du dashboard) et température extérieure moyenne lues par les API du back-office ; jours ouvrés, non ouvrés, de relance et heures d'ouverture recalculés avec les horaires et le pays enregistrés dans l'IPE. Calcul identique à l'onglet Suivi (`stats.js`, `savings.js`, `ipe-model.js`).
- Limites : IPE hebdomadaires et mensuels, en kWh ou kWh/m² ; les facteurs importés d'un CSV (production, occupation…) ne sont pas disponibles dans le back-office.

## Structure du code

Tout le code est dans [`Outil suivi des IPEs/`](Outil%20suivi%20des%20IPEs/). C'est du JavaScript sans étape de build ni dépendance npm.

| Fichier | Contenu |
|---|---|
| `manifest.json` | Manifeste Chrome (MV3) : nom, version, permissions (`storage`, `activeTab`, `scripting`, accès à GitHub pour la mise à jour), script de contenu de la supervision du back-office |
| `background.js` | Service worker. Au clic sur l'icône (dashboard ou supervision du back-office) ou sur le lien « Suivi des IPE » de la supervision, récupère les données de l'installation puis ouvre `app.html` |
| `js/fetch-installation.js` | Récupération par l'API Smart Impulse (exécutée dans la page) de l'énergie par usage (itemid) au pas mensuel, hebdomadaire et journalier, des DJU, de la température et des informations du site |
| `js/extract.js` | Lecture des séries du graphique ECharts du dashboard, utilisée seulement si l'API ne répond pas |
| `app.html`, `css/app.css` | Interface |
| `js/app.js` | Logique de l'interface (import, onglets, graphiques, stockage) |
| `js/stats.js` | Moteur de calcul : régressions, corrélations, statistiques, jours ouvrés |
| `js/savings.js` | Calcul des économies : réel vs attendu, incertitude, périodes d'une action (référence, travaux, suivi), prévu vs mesuré |
| `js/ipe-model.js` | Calcul des facteurs d'un IPE, commun à l'application et à la supervision : horaires, jours fériés, facteurs non linéaires |
| `js/supervision.js` | Script de contenu de la supervision du back-office : section « Suivi des IPE » du panneau de supervision |
| `js/i18n.js`, `js/i18n-en.js`, `js/i18n-en-app.js` | Langue de l'interface : moteur de traduction (le texte français sert de clé) et traductions anglaises |
| `js/sample.js` | Jeu de données d'exemple |
| `js/update.js` | Bouton « Mettre à jour » : téléchargement depuis GitHub et écriture dans le dossier de l'extension |
| `lib/chart.umd.js` | [Chart.js](https://www.chartjs.org/) (MIT) |
| `lib/holidays.js` | [date-holidays](https://github.com/commenthol/date-holidays) (ISC, données CC-BY-SA 4.0, voir `lib/holidays-LICENSE.txt`) |

## Limites connues

- L'import dépend des API du dashboard (`/services/api/…`) et du back-office (`/api/…`) : si elles changent, `js/fetch-installation.js` doit être adapté. La lecture du graphique (`js/extract.js`) ne sert plus qu'en secours.
- Jours fériés : niveau national uniquement. Les fêtes locales ne sont pas prises en compte.

## Documentation détaillée

Le guide utilisateur complet et l'historique des versions sont dans [`Outil suivi des IPEs/LISEZMOI.md`](Outil%20suivi%20des%20IPEs/LISEZMOI.md).
