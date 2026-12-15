# IPE Builder – extension Chrome (prototype v0.21.2)

## Installer l'extension dans Chrome (2 minutes)

1. Ouvre Chrome et tape `chrome://extensions` dans la barre d'adresse.
2. En haut à droite, active **Mode développeur**.
3. Clique sur **Charger l'extension non empaquetée** et sélectionne le dossier `Outil suivi des IPEs` (celui qui contient `manifest.json`).
4. Épingle l'extension (icône puzzle en haut à droite de Chrome, puis la punaise à côté de « IPE Builder »).
5. Clique sur l'icône : l'application s'ouvre dans un nouvel onglet.

Après une modification des fichiers, retourne sur `chrome://extensions` et clique sur la flèche circulaire de l'extension pour la recharger.

Pour installer une nouvelle version publiée sur GitHub, clique sur le bouton **Mettre à jour** sous le menu latéral (à partir de la v0.10, voir « Nouveautés v0.10 »).

## Récupérer les données du dashboard Smart Impulse

1. Ouvre une page **Analysis** du dashboard (énergie par mois, semaine ou jour, sur la période voulue, par ex. « All history »).
2. Clique sur l'icône de l'extension : les séries du graphique (usages en kWh, DJU chauffage et climatisation) sont lues, ainsi que les informations du site (pays, surface, horaires d'ouverture, coût moyen du kWh, intensité carbone), et l'application s'ouvre avec ces données.
3. Les périodes que les mesures ne couvrent pas entièrement (début d'instrumentation, mois en cours) sont exclues automatiquement. Tu peux aussi exclure une période à la main (case « Inclure » du tableau de données).

## Jours ouvrés, non ouvrés, heures d'ouverture

- Jours ouvrés : jours ouverts selon les horaires du site, hors jours fériés du pays (si la case est cochée).
- Jours non ouvrés : les autres jours de la période.
- Jours de relance : premier jour ouvré après un ou plusieurs jours fermés (en général le lundi, ou le lendemain d'un jour férié). En journalier, 1 ce jour-là et 0 sinon ; en hebdomadaire ou mensuel, leur nombre dans la période.
- Heures d'ouverture : somme des plages horaires des jours ouvrés (utile pour un site ouvert 7j/7 aux horaires variables).
- Jours calendaires : nombre total de jours de la période (ignoré par défaut).
- Jours fériés : bibliothèque date-holidays (207 pays, calculés pour n'importe quelle année, hors ligne). Niveau national uniquement : les fêtes locales (ex. saint patron d'une ville) ne sont pas prises en compte.

## Unités

Sélecteur « Unité » en haut : kWh, kWh/m², €, €/m², kgCO₂e, kgCO₂e/m². Les conversions utilisent la surface, le coût et l'intensité carbone du site, avec la valeur en vigueur à chaque période. Un IPE enregistré garde son unité.

## Utilisation

1. **Données** : données du dashboard, « Charger l'exemple », ou importer un CSV / coller un tableau Excel. Indiquer le rôle de chaque colonne (consommation, facteur d'influence, ignorer). Les jours ouvrés / non ouvrés / calendaires sont calculés automatiquement (jours fériés français inclus).
2. **Corrélations** : matrice des R² entre chaque consommation et toutes les variables ; clic sur une case pour voir le nuage de points et le graphique temporel lié (survoler un point surligne la période correspondante, et inversement). Clic sur un point ou une barre pour l'exclure / le réinclure ; filtre automatique des points au-delà de k × RMSE de la droite. Exclusions propres à chaque consommation, reprises dans l'onglet Modèle et mémorisées dans l'IPE enregistré.
   Période d'étude : listes déroulantes, longueur de fenêtre (en périodes), ou glisser la zone bleutée sur le graphique temporel (bords = redimensionner). Bouton « Utiliser dans Modèle & SER » : reprend la consommation, le facteur et la période.
3. **Modèle & SER** : même frise glissable pour la période de référence, avec les exclusions (clic pour exclure / réinclure ; le modèle se recalcule). Statistiques : t de Student signé, p-value, degrés de liberté, RMSE, t critique à 95 %, et contribution de chaque terme (constante × n, coefficient × somme du facteur) en part de la consommation de référence.
    choisir la période de référence, la consommation et les facteurs. « Tester toutes les combinaisons » classe les modèles par R² ajusté et indique ceux qui sont valides (|t| > 2 pour chaque facteur, CV(RMSE) et NMBE dans les seuils ASHRAE Guideline 14). Enregistrer l'IPE retenu.
4. **Suivi** : choisir un IPE enregistré et la période de suivi ; comparaison réel vs attendu, graphique des économies par période (kWh et %), économies cumulées, export CSV (format Excel français).
5. **Actions** : décrire une action de performance énergétique (relamping, réglage de consignes…) et mesurer ses économies. Voir « Nouveautés v0.12 ».

## Structure des fichiers

- `manifest.json` : carte d'identité de l'extension (nom, version, permissions)
- `background.js` : ouvre l'application quand on clique sur l'icône
- `app.html`, `css/app.css` : l'interface
- `js/stats.js` : moteur de calcul (régression, corrélations, jours ouvrés)
- `js/savings.js` : calcul des économies (réel vs attendu, incertitude, périodes d'une action, prévu vs mesuré)
- `js/app.js` : logique de l'interface
- `js/sample.js` : jeu de données exemple
- `lib/chart.umd.js` : bibliothèque de graphiques Chart.js (licence MIT)
- `lib/holidays.js` : bibliothèque de jours fériés date-holidays (licence ISC, données CC-BY-SA 4.0, voir `lib/holidays-LICENSE.txt`)

Les IPE et les dernières données chargées sont conservés localement dans Chrome.

- `js/update.js` : bouton « Mettre à jour » (téléchargement depuis GitHub et écriture dans le dossier de l'extension)

- `js/extract.js` : lecture des données du graphique du dashboard (injectée dans la page au clic)

## Limite connue

La lecture s'appuie sur la façon dont le dashboard affiche son graphique (bibliothèque ECharts). Si l'équipe dashboard change cette structure, l'extension affichera un message d'erreur et `js/extract.js` sera à adapter.

## Nouveautés v0.5

- Couleurs des usages reprises du dashboard ; identifiant d'usage indépendant de la langue (un IPE créé sur « CVC » fonctionne si le dashboard passe en anglais « HVAC »). Exclusions conservées d'un import à l'autre pour le même site.
- Corrélations : matrice en haut ; variable X sur l'axe secondaire de la frise ; option « Ignorer les périodes où X = 0 » ; raccourcis de période (années, 52 dernières semaines / 12 derniers mois, tout).
- Modèle & SER : raccourcis de période ; filtre « Ignorer les périodes où [facteur] = 0 » (modèle valable seulement dans ce domaine) ; facteur sur l'axe secondaire ; critères de validation au choix (IPMVP, ISO 50001/50006 avec seuils SEP/EnPI Lite, ASHRAE Guideline 14) ; test F ; graphique de décomposition talon / part de chaque facteur.
- Suivi : tout l'historique avec période de référence (gris) et période de suivi glissable (bleu) ; raccourcis (années, juste après la référence, même période l'année suivante, depuis la fin de la référence) ; écart réel − attendu par période (vert #7BC622 = économie, orange #DF5327 = surconsommation) ; incertitude à 95 % et test IPMVP « économies > 2 × erreur type ».

## Conservation des IPE

Les IPE sont enregistrés dans le stockage local de Chrome et restent disponibles d'une semaine à l'autre (fermeture de Chrome, redémarrage, rechargement de l'extension). Ils sont perdus si l'extension est supprimée, ou si le dossier de l'extension est déplacé ou renommé (Chrome la considère alors comme une nouvelle extension). Garder le dossier au même endroit et exporter régulièrement les IPE en JSON (onglet Suivi) comme sauvegarde.

## Nouveautés v0.6

- Présentation alignée sur le dashboard Smart Impulse (bandeau turquoise, menu latéral, cartes arrondies, boutons pilule).
- Données : création de consommations combinées (somme de plusieurs usages, ex. chauffage + ventilation = CVC), recalculées à chaque import et conservées pour le même site.
- Modèle & SER : indicateurs réduits à R² (après filtres), RMSE, CV(RMSE), degrés de liberté et nombre de points ; tableau des termes : coefficient, erreur std, t de Student, contribution et part. Le test de toutes les combinaisons s'affiche sous les boutons et indique le nombre de combinaisons testées. Axe secondaire du graphique réel vs modélisé : « Facteur d'influence choisi ».

## Nouveautés v0.7

- Corrélations : axes du nuage de points à partir de (0, 0).
- Modèle & SER : seuils en couleur (R² ≥ 0,75, CV(RMSE) < 20 %, |t| > 2) ; indicateurs sur une ligne ; facteurs sur deux colonnes.
- Suivi : écart = réel − attendu partout (tableau, indicateurs, graphiques, export) ; économie ou surconsommation selon le signe ; suivi possible avant la référence (chaînage post → ante : un écart positif est alors une économie) ; raccourcis « juste avant la référence » et « même période, année précédente » ; référence en turquoise, suivi en vert.
- Aperçu : un seul axe vertical quand seules des variables du même type sont affichées.

## Nouveautés v0.8

- Facteurs non linéaires (Modèle & SER, encadré « Facteurs non linéaires ») :
  - Seuil max(0, X − s) : modèle à point de changement (talon puis pente au-delà du seuil). Le seuil s est recherché automatiquement (minimisation de l'erreur, avec les autres facteurs cochés), modifiable à la main ou réoptimisable (« Optimiser »). Il compte comme un paramètre estimé : un degré de liberté en moins.
  - Carré X² : ajouté avec X pour une courbe (ex. rendement de pompe à chaleur qui baisse par grand froid).
  - Ces facteurs apparaissent partout comme les autres (corrélations, combinaisons, décomposition, suivi). Option « Réoptimiser les seuils dans chaque combinaison » ; cliquer une ligne applique le seuil correspondant.
  - L'IPE enregistré fige la forme et le seuil : le suivi n'est pas modifié si le facteur est réglé ensuite. Le suivi signale les périodes dont les facteurs sortent de la plage de la référence (extrapolation).
- Barres des graphiques plus larges.

## Nouveautés v0.9

- Corrélations : choix de la forme de la régression à une variable (linéaire, seuil max(0, X − s) avec recherche du seuil, quadratique), tracée sur le nuage de points. Le filtre k × RMSE utilise la forme choisie. « Utiliser dans Modèle & SER » crée le facteur non linéaire correspondant (avec le seuil trouvé).
- Numéro de version affiché sous le menu latéral, pour vérifier que la mise à jour est bien chargée.

## Nouveautés v0.10

- Bouton « Mettre à jour » sous le menu latéral : installe la dernière version publiée sur GitHub (branche `main`) sans recharger l'extension à la main. Au premier clic, sélectionner le dossier de l'extension et autoriser Chrome à le modifier (choix mémorisé). Seuls les fichiers modifiés sont téléchargés et vérifiés, puis écrits après confirmation. L'extension se recharge ensuite et les IPE enregistrés sont conservés. Une pastille orange signale qu'une nouvelle version est disponible.

## Correctif v0.10.1

- Bouton « Mettre à jour » : le choix du dossier échouait au premier clic (« Must be handling a user gesture »). Corrigé : les consignes s'affichent maintenant sous le bouton. Depuis la v0.10.0, cette mise à jour est à faire une fois à la main.

## Nouveautés v0.11

- Suivi, IPE enregistrés : liste compacte à la place du tableau (nom en gras sur toute la largeur, puis site, référence et R² en dessous). La carte ne déborde plus.
- Suivi, graphique « Consommation réelle vs attendue » :
  - zoom avec **Ctrl + molette** (ou pincement sur pavé tactile), centré sur le curseur ; déplacement en glissant hors de la zone verte, ou par défilement horizontal ;
  - raccourcis « Période de suivi », « Référence + suivi », « Tout l'historique » ;
  - l'attendu est une ligne violette pointillée (et non plus des barres grises, faciles à confondre avec les barres hors période) ; la légende détaille les couleurs des barres réelles (référence, suivi, hors périodes).

## Correctif v0.11.1

- L'application ne démarrait plus en v0.11.0 (erreur au chargement de `js/app.js`), ce qui empêchait notamment l'import automatique depuis le dashboard. Corrigé.
- Bouton « Mettre à jour » : avertissement avant d'écraser des fichiers locaux quand la version installée est plus récente que GitHub (avec une seconde confirmation) ou a le même numéro avec des fichiers différents. Cas typique : un clone git avec des modifications pas encore poussées.

## Nouveautés v0.12

- Nouvel onglet **Actions**, pour mesurer les économies d'une action de performance énergétique :
  - une action s'appuie sur un IPE enregistré, dont la référence décrit la situation avant travaux (ou après travaux, en chaînage post → ante) ;
  - **période de travaux** (installation, mise en service, réglages) : hachurée en orange sur le graphique et exclue du calcul des économies ;
  - **période de suivi** : listes déroulantes, zone verte glissable sur le graphique, raccourcis « 12 mois après les travaux » et « Depuis la fin des travaux », option « Jusqu'à la dernière période » qui suit les nouvelles données ;
  - seules comptent les périodes de suivi du bon côté des travaux, hors travaux et hors référence ; les périodes écartées sont signalées ;
  - contrôle de cohérence : alerte si la référence de l'IPE recoupe les travaux ;
  - indicateurs : économies mesurées (attendu − réel) et relatives, incertitude à 95 % et test IPMVP, économies ramenées à l'année, économies en €/an (coût du kWh du site) ;
  - **économies prévues** (en kWh/an ou en % de l'attendu) : taux de réalisation (vert si le prévu est atteint, incertitude comprise) et courbe d'objectif sur le graphique ;
  - **investissement** : temps de retour simple ;
  - statut de l'action (prévue, en cours, réalisée, vérifiée), notes, export CSV du détail par période.
- L'export JSON contient maintenant les IPE et les actions (« Exporter IPE et actions »). Les anciens fichiers, avec seulement des IPE, s'importent toujours.
- Le calcul réel vs attendu est regroupé dans `js/savings.js`, commun aux onglets Suivi et Actions, et vérifié par `tools/smoke-test.js`. Les résultats de l'onglet Suivi sont inchangés.

## Nouveautés v0.13

- **Répartition d'un facteur par type de jour** (Modèle & SER, « Facteurs non linéaires », données journalières) : un facteur X, typiquement les DJU, est remplacé par :
  - X les jours ouvrés (0 les autres jours) ;
  - X les jours non ouvrés ;
  - X les jours de relance, en supplément des jours ouvrés.

  Un bâtiment occupé, inoccupé ou en relance après une fermeture ne réagit pas de la même façon au froid. On obtient par exemple : conso = a + b × jours ouvrés + c × DJU[ouvré] + d × DJU[non ouvré] + e × DJU[relance]. Les trois termes sont cochés avec « Jours ouvrés » et le facteur d'origine est décoché (il est la somme des deux premiers termes). Décocher le terme de relance s'il n'est pas significatif.
- Nouvelle variable calculée **Jours de relance** (voir « Jours ouvrés, non ouvrés, heures d'ouverture »).
- La répartition par type de jour n'est proposée qu'en données journalières : sur une semaine ou un mois, on ne sait pas quels jours portent le facteur.

## Nouveautés v0.14

- **Interface en français ou en anglais** : choix de la langue sous le menu latéral (icône globe). Au premier lancement, la langue suit celle de Chrome. Le choix est mémorisé.
- En anglais, les nombres sont au format anglais (point décimal) et les exports CSV utilisent la virgule comme séparateur et le point décimal. En français, rien ne change (format Excel français).
- Les noms internes des colonnes (« Jours ouvrés », « DJU chauffage »…) restent en français dans les données et les IPE enregistrés : seul l'affichage est traduit. Un IPE créé dans une langue s'utilise dans l'autre.
- Code : `js/i18n.js` (moteur de traduction, le texte français sert de clé), `js/i18n-en.js` et `js/i18n-en-app.js` (traductions anglaises). Un texte sans traduction reste en français. `tools/smoke-test.js` vérifie que chaque traduction garde les mêmes variables.

## Nouveautés v0.15

Préparation du suivi des IPE dans la supervision du back-office Smart Impulse, qui identifie les installations et les usages autrement que le graphique du dashboard.

- **Installation** : les données lues sur le dashboard gardent l'identifiant de l'installation (second uuid de l'adresse de la page), en plus de celui du site. Un site peut avoir plusieurs installations (ex. « Total by end-use » et « Total by Area ») : les IPE, les actions, les exclusions et les consommations combinées sont désormais rattachés à l'installation.
- **Usages** : chaque consommation garde l'identifiant de l'usage (itemid, -1 pour le total), le même dans le dashboard et le back-office et indépendant de la langue. Les identifiants des séries du graphique du dashboard ne sont que leur position, et les noms suivent la langue de l'utilisateur (« Bungalow HVAC » sur le dashboard, « Base vie : CVC » dans le back-office).
- Un IPE enregistré garde l'installation (`installationUuid`), l'usage suivi (`targetItemId`) et, pour une consommation combinée, les usages qui la composent (`targetParts`).
- **IPE existants** : ils sont complétés automatiquement au prochain chargement de données de leur site depuis le dashboard, si le modèle recalculé sur ces données redonne les mêmes coefficients (même nombre de périodes, coefficients à 0,01 % près). Cette vérification évite de rattacher un IPE à la mauvaise installation d'un site. Un message indique le nombre d'IPE rattachés. Un IPE dont les données de référence ont changé depuis (données recalculées, horaires du site modifiés) n'est pas rattaché : il reste utilisable dans l'application.

## Nouveautés v0.16

- **Suivi des IPE dans la supervision du back-office** : sur les pages de supervision (`admin.smart-impulse.com/monitoring/breakdown_supervision/run/…`), une section « Suivi des IPE » s'ajoute au panneau « Historique & KPIs » du script de supervision Tampermonkey (v1.4 ou plus). Elle montre les IPE enregistrés pour l'installation affichée et suit l'usage choisi dans le panneau.
- Pour chaque IPE : réel, attendu, écart (kWh et %), incertitude à 95 % et verdict (surconsommation, économie ou dans l'incertitude) sur la dernière période, les 4 dernières semaines (3 derniers mois), les 52 dernières semaines (12 derniers mois) et depuis la fin de la référence. Graphique : réel (en rouge ou vert hors de l'intervalle de prédiction à 95 %, en turquoise sur la référence), attendu, intervalle de prédiction, écart cumulé depuis la référence.
- Les données viennent des API du back-office : consommations par usage (itemid), DJU (base 18 °C) et température extérieure moyenne, source météo du dashboard. Les jours ouvrés, non ouvrés, de relance et les heures d'ouverture sont recalculés avec les horaires et le pays enregistrés dans l'IPE.
- Le calcul des facteurs (horaires, jours fériés, seuil, carré, type de jour) est dans `js/ipe-model.js`, commun à l'application et à la supervision : l'attendu est le même que dans l'onglet Suivi.
- Non suivis dans la supervision : IPE journaliers, IPE en € ou kgCO₂e, IPE dont un facteur vient d'un CSV. La section l'indique.
- Le premier rechargement de l'extension après la mise à jour peut demander d'autoriser l'accès à `admin.smart-impulse.com`.

## Nouveautés v0.17

- **Comparaison des combinaisons de facteurs** : tri par colonne (clic sur l'en-tête de R², R² ajusté, RMSE, CV(RMSE) ou Facteurs pour le nombre de facteurs ; second clic pour inverser), tri par R² ajusté décroissant par défaut. Filtres : nombre de facteurs, facteur présent, R² minimum, facteurs tous significatifs (|t| > 2), nombre de lignes affichées (20, 50 ou toutes). Le tri choisi est gardé d'un calcul à l'autre.
- **IPE enregistrés** : la liste a la même hauteur que la carte « Période de suivi » et défile au-delà. Un filtre de site montre par défaut les IPE du site chargé (« Site chargé »), ou tous les sites, ou un site précis ; une recherche filtre par nom, site ou consommation. Au chargement de données d'un autre site, la liste revient sur ce site et sélectionne son dernier IPE.

## Nouveautés v0.18

- **Équation des IPE** : la liste « IPE enregistrés » affiche l'équation complète de chaque IPE (ex. `Pompes à chaleur (kWh) = 1 494,2 + 11,895 × DJU chauffage`), au lieu de `f(DJU chauffage)`. L'équation figure aussi dans la ligne d'information de l'onglet Suivi et dans la section « Suivi des IPE » de la supervision.
- **Graphique de la supervision** : la courbe et l'axe « Écart cumulé » sont retirés (l'écart depuis la fin de la référence reste dans le tableau). La légende détaille les couleurs des barres du réel : référence (turquoise), dans l'intervalle de prédiction (gris), au-dessus (rouge), en dessous (vert). Seules les couleurs présentes sur le graphique sont listées. Les barres dans l'intervalle sont toujours grises, quelle que soit la couleur de l'usage, pour ne pas se confondre avec la référence.

## Nouveautés v0.19

- **Onglet Suivi : graphique « Réel, attendu et intervalle de prédiction »**, le même que dans la supervision du back-office. Il couvre la référence et la période de suivi choisie, et suit les changements de période. Bande violette : intervalle de prédiction à 95 % de chaque période. Barres du réel : turquoise sur la référence, rouge au-dessus de l'intervalle, vert en dessous, gris dans l'intervalle. Survol : attendu ± incertitude et écart en %. Le graphique « Consommation réelle vs attendue » (période de suivi glissable, écart cumulé) est conservé au-dessus.

## Nouveautés v0.20

- **Import depuis n'importe quelle page du dashboard** : le bouton de l'extension ne lit plus le graphique affiché. Sur toute page d'un site (puissance, énergie, profils…), il récupère par l'API du dashboard l'énergie par usage au **pas mensuel, hebdomadaire et journalier** de l'installation, avec les DJU (chauffage et climatisation), la température extérieure moyenne et les informations du site. Le pas de la page est chargé s'il s'agit d'une page d'énergie, sinon le dernier pas utilisé ou le mois. La liste « Pas de temps » de l'onglet Données passe d'un pas à l'autre sans réimporter (exclusions, formes non linéaires et consommations combinées conservées). Les périodes avant le début des mesures et la période en cours sont exclues. Si l'API ne répond pas, l'extension lit le graphique affiché, comme avant.
- **Import depuis la supervision du back-office** : sur une page `…/breakdown_supervision/run/…`, le bouton de l'extension importe de la même façon l'installation affichée (pas hebdomadaire par défaut).
- **Lien vers IPE Builder dans la supervision** : le titre « Suivi des IPE ↗ » importe l'installation et ouvre l'onglet Suivi sur l'IPE affiché, à son pas de temps.
- **Langue de la supervision** : la section « Suivi des IPE » suit la langue du back-office (« Changer la langue » : français ou anglais), y compris les noms de mois, les nombres et les facteurs.
- Nouvelles autorisations : accès à `dashboard.smart-impulse.com` et `admin.smart-impulse.com`, stockage illimité (données journalières). Chrome peut demander de les accepter au rechargement de l'extension.
- Script Tampermonkey « Supervision - Historique & KPIs » v1.5 (fichier séparé) : langue du back-office, et graphique de puissance au pas de 10 min sur la dernière semaine, les 2 ou les 4 dernières semaines selon le choix « Comparer » (4 semaines chargées une fois : changer de choix ne refait aucune requête).

## Correctif v0.20.1

- Nom proposé pour un IPE : il suit la consommation et les facteurs du dernier calcul. Avant, le nom proposé au premier calcul restait affiché après un changement de consommation ou de facteurs (ex. un IPE « Chauffage résistif ~ DJU chauffage » enregistré sous le nom « CVC (kWh) – DJU climatisation »). Un nom saisi à la main est conservé.

## v0.20.2

- **Renommer un IPE** : bouton ✎ à côté de ✕ dans la liste « IPE enregistrés ». Le nouveau nom apparaît aussi dans la supervision du back-office.

## Nouveautés v0.21

- **Ajouter ses propres facteurs d'influence aux données chargées** (onglet Données) : bouton « Ajouter des colonnes (CSV) », ou « Ajouter aux données chargées » sous le tableau collé. Les colonnes du fichier (occupation, production, DJU d'une autre station…) complètent les données déjà chargées, par exemple depuis le dashboard, au lieu de les remplacer.
  - Même format qu'un import : première colonne = date, puis des valeurs numériques.
  - Chaque ligne va dans la période des données qui contient sa date. Le fichier doit être au même pas de temps que les données : un fichier plus fin (plusieurs lignes dans une même période) ou plus large (mensuel pour des données journalières) est refusé.
  - Les colonnes ajoutées sont des facteurs d'influence par défaut (rôle modifiable), marquées « (ajoutée) » et supprimables (✕) dans le tableau des colonnes. Une colonne ajoutée du même nom est remplacée ; une colonne déjà présente dans les données importées n'est pas ajoutée.
  - Elles sont conservées et réappliquées aux imports suivants de la même installation, au pas de temps où elles ont été ajoutées.

## Correctif v0.21.1

- Bouton « Mettre à jour » : le choix du dossier accepte aussi le dossier qui contient « Outil suivi des IPEs » (la racine du dépôt, ou le dossier d'un ZIP téléchargé depuis GitHub) ; le bon sous-dossier est trouvé automatiquement, jusqu'à deux niveaux.
- Une copie plus ancienne que la version utilisée par Chrome (ex. un ancien téléchargement) est refusée, avec le chemin à choisir. Un dossier mémorisé dans ce cas est oublié et redemandé.
- Les messages d'erreur indiquent le nom du dossier choisi.

## Correctif v0.21.2

- Bouton « Mettre à jour » : quand Chrome ou l'antivirus de Windows refuse d'écrire un fichier, le message l'indique (« Écriture de … refusée ») au lieu de « Mise à jour annulée ». La mise à jour s'arrête et les fichiers déjà remplacés sont remis dans leur état d'origine, pour ne pas laisser un mélange de deux versions. Mettre alors à jour à la main : « git pull » dans le clone, ou ZIP téléchargé depuis GitHub, puis recharger l'extension.
