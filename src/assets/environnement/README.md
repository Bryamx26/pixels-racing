# Bibliothèque d'environnement

Décor des épreuves : végétation, terrain, infrastructures, objets de rallye et ambiance.
Chaque objet est un **asset** autonome, rangé dans son dossier, que le jeu place tout seul
selon la piste. Planche générale : [`planche.jpg`](planche.jpg).

```
environnement/
  catalogue.ts      registre des assets (ASSETS, info(id))
  types.ts          AssetInfo, AssetDef, BuiltModel
  ambiances.ts      cadres d'ambiance (forêt, montagne, neige, campagne, collines) : paysage, essences, air
  biomes.ts         règles de placement par milieu (forêt, terre, neige, asphalte, circuit)
  placement.ts      placement procédural (pur, testable sans navigateur : tests/environnement.ts)
  scatter.ts        dessin instancié, cases, niveaux de détail, construction progressive
  live.ts           ce qui bouge à chaque image : vent, public, lumière sous les arbres, rayons
  loader.ts         modèles : procéduraux (asset.ts) ou GLB (modele.glb)
  kit/              géométrie, textures procédurales, matériaux PBR partagés
  vegetation/       arbre, sapin, buisson, herbe
  terrain/          rocher, pierre, terre, neige, eau (flaques), mare
  infrastructure/   barriere, panneau, poteau, cloture, lampadaire
  rallye/           spectateur (et commissaires), botte_de_paille, pneu, signalisation, drapeau,
                    caisse, rubalise, controle (panneaux de contrôle horaire, arrivée, stop, zone public)
  ambiance/         brouillard, particules (+ ambient.ts), debris, rayons.ts (rayons de soleil)
```

Chaque dossier d'asset contient :

- `asset.ts` : sa fiche (`info`) et son constructeur `build(variante, niveau)` ;
- `reference.jpg` : sa planche de référence. Vue de face, vue de dos et vue basse en perspective
  (gauche, près du sol), même objet, même lumière, fond neutre ; puis les variantes et les
  niveaux de détail avec leur nombre de triangles ;
- `modele.glb` (facultatif, non versionné) : le même modèle exporté, ou un modèle détaillé qui
  le remplace.

## Conventions

- Unités en mètres, origine au pied de l'objet, au sol. La face avant regarde **+Z**.
- Objets en ligne (barrière, clôture) : longueur selon **X** (`info.segment` = longueur d'un
  élément), face côté route en +Z.
- Niveaux de détail : `info.lods = [d1, d2]` → niveau 0 jusqu'à d1 m, niveau 1 jusqu'à d2 m,
  niveau 2 (silhouette, quelques triangles) jusqu'à `info.drawDistance`. Le réglage de qualité
  multiplie ces distances (`QualityLevel.decor` dans render/scene.ts).
- `info.align` : `vertical` (arbres, poteaux : toujours droits), `ground` (pierres, tas : suivent
  la pente), `lean` (entre les deux). `info.sink` : enfoncement au pied, pour ne jamais flotter
  sur une pente.
- Matériaux : clés partagées (`ecorce`, `feuillage`, `roche`, `terre`, `neige`, `beton`, `bois`,
  `paille`, `caoutchouc`, `metal`, `tissu`, `signaletique`, `drapeau`, `herbe`, `plastique`,
  `brume`, `eau`), créés une fois (kit/materials.ts). Options de retouche : `sss` (lumière qui
  traverse feuilles, herbe, drapeaux, neige), `rust` (rouille procédurale du métal).
- Eau : `info.level` garde la surface de niveau (jamais enfoncée selon la pente) et
  `info.maxSlope` ne la pose que sur du plat ; profondeur relative dans `aCover.x`. Les géométries portent un groupe par matériau.
- Attributs : `position`, `normal`, `uv`, `color` (teinte, occlusion peinte) et `aCover`
  (couche de neige, mousse ou poussière : rgb + force).

## Remplacer un asset par un modèle détaillé

1. Modéliser chaque variante et chaque niveau ; nommer les nœuds `v<variante>_lod<niveau>`
   (`v0_lod0`, `v0_lod1`, `v0_lod2`, `v1_lod0`…).
2. Nommer les matériaux avec une clé partagée pour reprendre ceux du jeu (sinon le matériau du
   fichier est gardé tel quel).
3. Déposer le fichier en `modele.glb` dans le dossier de l'asset.
4. Lancer le jeu avec `?decor=glb` : les assets qui ont un `modele.glb` le prennent, les autres
   restent procéduraux. Placement, instances et niveaux de détail ne changent pas.

`npm run assets:glb` exporte les modèles procéduraux actuels en GLB (≈ 24 Mo pour les 21 assets,
d'où leur absence du dépôt) : un bon point de départ pour les retoucher dans Blender.
`npm run assets:planches` refait les planches de référence et la planche générale
(`-- arbre sapin` pour certains assets seulement).

## Ajouter un asset

1. Créer `categorie/nom/asset.ts` qui exporte un `AssetDef` (prendre un asset voisin comme modèle).
2. L'ajouter à `catalogue.ts`.
3. Le placer : règle `scatter` ou `lines` d'un milieu dans `biomes.ts`, ou règle dédiée dans
   `placement.ts`.
4. `npm run assets:planches -- nom` pour sa planche, `npm test` pour vérifier le placement.

## Cadres d'ambiance

Chaque épreuve a un cadre (`ambiances.ts`, table `EVENTS`) ; un monde de l'éditeur reçoit celui
que désignent sa matière et son relief (`settingFor`).

| Cadre | Épreuve | Paysage |
|---|---|---|
| Rallye en forêt | Crêtes | grands bois mêlés (chênes, frênes, bouleaux, épicéas, pins), sous-bois, brume, rayons |
| Circuit de montagne | Lacets | résineux et pins, chaîne lointaine haute, roche et neige au sommet, air sec |
| Route enneigée en forêt | Col Blanc | sapins enneigés serrés, sommets blancs, brume froide |
| Rallye dans la campagne | Causse | prés, haies de bocage, peupliers, chênes isolés, bosquets |
| Collines et vallons | Trois Vallées, Val d'Orage | bois et prés en alternance, collines douces |

Un cadre règle : le nombre d'arbres et la part du sol boisé (`forest`), les essences et leurs
poids (`species`), les arbres remarquables à l'extérieur des virages (`specimens`), les haies
(`hedges`), la brume (`mist`), les rayons de soleil (`shafts`), l'ombre sous les arbres
(`canopy`), les reliefs lointains (`hills`) et l'air (`air` : brume lointaine, voile, nuages).
Ajouter un cadre = une entrée dans `SETTINGS`, rien d'autre.

## Vie du décor (live.ts)

- **Vent** : troncs qui ploient (au carré de la hauteur), feuilles qui frémissent, herbe qui
  ondule, drapeaux et rubalise qui flottent (part mobile dans `aCover.w`). Shader de sommets,
  uniformes partagés `WIND` (kit/materials.ts).
- **Public** (`foule`) : piétine, suit des yeux la voiture la plus proche (moins de 140 m), lève
  les bras et saute quand une voiture rapide passe à moins de 70 m. Quatre voitures au plus
  (`CROWD.uCars`) : `track.live.update(dt, camera, scene, [joueur, ...adversaires])`.
- **Lumière sous les arbres** : couvert calculé par cases de 16 m ; sous un bois fermé, moins de
  lumière du ciel et un peu moins de soleil, l'œil compense un peu (`GameScene.setCanopy`).
- **Rayons de soleil** : un seul lot instancié, mélange additif ; visibles à contre-jour, soleil
  bas ou moyen, éteints la nuit.

## Placement

`placeEnvironment(circuit)` rend une liste de poses (asset, variante, position, orientation,
normale du sol, échelle, teinte), toujours la même pour une piste donnée. Dans l'ordre :

1. Obstacles de la piste (`circuit.props`) : redessinés avec les assets (rocher, botte, cône,
   tronc, panneau) ; leur collision physique ne change pas.
2. Zones spectateurs : sauts, crêtes, virages serrés et départ. Barrières plastiques, groupes de
   spectateurs tournés vers la route, drapeaux, banderole, caisses, pneus, bottes.
3. Signalisation : panneaux de danger avant les virages serrés, chevrons à l'extérieur, poteau
   directionnel au départ.
4. Objets en ligne par milieu (barrières, clôtures, lampadaires).
5. Semis par milieu, de chaque côté, par pas de 2 m (buissons, herbes, rochers, pierres, tas…).
6. Forêt : bois et clairières (`forestMask`), 60 % des arbres dans les 140 m autour de la route,
   troncs espacés selon l'essence, lisières plus basses (jeunes arbres, bouleaux, buissons),
   sous-bois au pied des arbres proches ; quelques arbres épars dans les prés ; arbres
   remarquables à l'extérieur des virages ; haies de bocage. Milieu neige : résineux seulement.
7. Bancs de brume dans les creux, sur les cols enneigés et en nappes basses dans les bois.

Avant tout cela, sur une spéciale : décor de départ (drapeaux plume, rubalise, panneaux de
contrôle horaire, d'arrivée et de stop ; le portique est dans trackView.ts), rubalise devant
chaque zone de public avec un commissaire à chaque bout, rubalise « zone interdite » à
l'extérieur des virages serrés et après les sauts, postes de commissaires tous les 800 m environ.

**Dégagement de visibilité** : à l'intérieur des virages, rien de haut (arbre, buisson) dans la
flèche de la corde de 55 m (`sightClearance`, jusqu'à 16 m) : on voit la sortie.

Chaque pose est refusée si elle tombe sur la plateforme d'une portion de piste (épingles et
croisements compris), trop près du bord pour sa taille (houppier), sur une pente trop forte, ou
sur un objet déjà posé. La hauteur vient du sol **dessiné** (plateforme, talus, terrain), pas du
sol physique, pour que rien ne flotte ni ne s'enfonce.

Le décor n'a pas de collision propre : les murs de la piste sont au bord de la plateforme, la
voiture ne peut pas l'atteindre. Les champs `collision` des fiches sont prêts pour un monde
ouvert.

## Performances

- Une géométrie et un jeu de matériaux par (asset, variante, niveau), partagés par toutes les
  instances (`InstancedMesh`).
- Niveau de détail **par instance** : chaque lot ne dessine que les instances dont la distance
  tombe dans sa plage (test dans le shader de sommets) ; niveaux proches par cases de 96 m, un
  seul lot pour toute la carte au dernier niveau. Environ 280 lots par image sur les spéciales.
- Ombres portées par un seul niveau : le 0, sauf pour les arbres (le 1, six fois plus léger : la
  passe d'ombre dessine tout le lot, sans tri par distance) ; transparence limitée à la brume.
- Densité progressive (`info.thin`) : sur la fin du dernier niveau, une part des objets s'efface
  peu à peu (herbes, pierres, débris, buissons, et un peu les arbres), sans coupure nette.
- Construction progressive (2,5 ms par image au plus), les cases proches d'abord.
- Densité et distances suivent le réglage de qualité (bas : 40 % des objets, distances × 0,6).
- Particules d'ambiance (poussière, neige, pollen) émises dans la réserve de particules de la
  voiture (render/particles.ts), sans second système.
