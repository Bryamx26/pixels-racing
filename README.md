# Pixels Racing — simulation

Simulation de conduite en 3D dans le navigateur, en solo : la **Tempête** (berline sportive
de 632 ch) sur le circuit du **Val d'Orage**, et un **mode rallye** en **Rafale R5** sur une spéciale en terre, avec une physique de véhicule réaliste, une
carrosserie qui se déforme dans les chocs et la prise en charge d'un vrai volant
(Logitech G29 avec pédalier, levier en H et retour de force).

![Accueil](docs/interface-accueil.jpg)
![Conduite](docs/interface-conduite.jpg)
![Garage](docs/interface-garage.jpg)
![Pause](docs/interface-pause.jpg)
![Cockpit](docs/apercu-cockpit.jpg)
![Choc](docs/apercu-choc.jpg)

> La version précédente du jeu (vue de dessus, isométrique, rallye, en ligne) reste dans
> l'historique git : commit `23514ae` de `main`.

## Lancer

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # tests de la physique, de la direction et du retour de force, puis de l'interface
npm run build      # site statique dans dist/ (publié sur GitHub Pages)
```

Le retour de force passe par WebHID : **Chrome ou Edge sur ordinateur**, page servie en
`https` ou en `localhost`.

## La physique (src/physics)

Tout tourne à **1000 pas par seconde**, en unités réelles (mètres, kilogrammes, newtons).

| Élément | Ce qui est simulé |
| --- | --- |
| Caisse | Corps rigide à 6 degrés de liberté, masse 1970 kg, vraies inerties, centre de gravité à 52 cm, 52 % sur l'avant |
| Suspensions | 4 roues indépendantes : ressorts réglés par fréquence propre, amortisseurs compression/détente, butées, barres antiroulis |
| Pneus | Formule de Pacejka par pneu, avant et arrière différents, adhérence combinée, sensibilité à la charge, longueurs de relaxation (plus courtes près de la limite), chasse pneumatique qui s'effondre avant la limite, masse des roues et raideur verticale du pneu |
| Direction | Chasse, inclinaison et déport du pivot ; le couple au volant est le moment de toutes les forces de contact autour du pivot, plus inertie, friction et assistance |
| Roues | Inertie propre : patinage, blocage, frein à main |
| Freins | Pression qui monte en 30 ms, répartiteur arrière (sans ABS, l'avant bloque d'abord), ABS roue par roue qui relâche puis remet la pression autour du pic d'adhérence du sol, avec EBD |
| Moteur | V8 biturbo : courbe de couple, temps de réponse du turbo, frein moteur, ralenti régulé, rupteur, **calage** et démarreur |
| Transmission | Embrayage à friction (point de patinage), boîte 6 rapports **automatique, séquentielle ou en H**, différentiels autobloquants, 4 roues motrices ou propulsion |
| Carrosserie | ~50 nœuds reliés par des poutres (à la manière de BeamNG) : la tôle plie au-delà de sa limite élastique, les zones d'écrasement absorbent l'énergie, l'avant enfoncé abîme le moteur, un choc près d'une roue fausse le parallélisme |
| Sol | 13 surfaces (voir plus bas) : adhérence en long et en travers, freinage, aquaplanage, résistance au roulement, enfoncement, souplesse du sol et micro-relief propres à chacune |

Mesures des tests (`npm test`) : 0-100 km/h en 4,0 s, 0-200 en 11,4 s, 329 km/h en pointe, freinage 100-0 en
37 m avec ABS, 0,95 g en virage, choc frontal à 60 km/h = 62 cm d'écrasement sans rebond.

## Le circuit (src/track)

Val d'Orage : 2,9 km, 32 m de dénivelé, grande ligne droite, épingle en descente, esses en
montée, bosse, chicane. La chaussée, les vibreurs, les dégagements, les murs et le terrain
sont tous générés depuis une ligne centrale (`VAL_DORAGE` dans `circuit.ts`) : ajouter un
circuit = ajouter une liste de points.

## Surfaces et pistes avec relief

### Les surfaces (`src/physics/ground.ts`)

Chaque surface est une ligne de la table `SURFACES` ; le moteur physique ne connaît aucune
surface par son nom. Une nouvelle surface s'ajoute avec `registerSurface({...})`, sans toucher à
la physique.

| Propriété | Effet |
| --- | --- |
| `grip`, `lateral` | adhérence en accélération et en virage (ellipse d'adhérence du pneu) |
| `brake` | adhérence au freinage roue bloquée (bourrelet de gravier ou de neige devant le pneu) |
| `peakScale` | sol meuble : le pneu glisse progressivement au lieu de décrocher net |
| `water` | film d'eau : l'adhérence baisse avec le carré de la vitesse (aquaplanage) |
| `rolling`, `drag` | résistance au roulement et enfoncement (boue, sable, bac à graviers) |
| `stiffness`, `sink` | sol mou : il se tasse sous le pneu (en série avec lui) et la voiture roule plus bas |
| `loose` | part de l'avantage des pneus terre conservée sur cette surface |
| `relief` | micro-relief (couches de bruit : longueur d'onde, amplitude) : c'est lui qui fait vibrer la suspension et le volant |
| `ffb` | réglages du retour de force pour cette surface (gain des vibrations physiques, grain artificiel coupé par défaut) |
| `look` | rendu : matériau de base, couleur, eau, neige, brillance |
| `fx` | traces et particules : nature de la trace, profondeur, couleurs, fumée, poussière, projections, eau |

Surfaces livrées : asphalte, asphalte mouillé, asphalte gravillonné (route mixte), béton, vibreur,
herbe, bac à graviers, gravier, terre, boue, sable, neige, glace. Mesures des tests
(`tests/terrain.ts`, Tempête avec ABS, 80-0 km/h) : asphalte 24 m, gravillons 30 m, mouillé 35 m,
gravier 35 m, neige 49 m, glace 175 m.

### Le format de piste (`src/track/trackData.ts`)

Une piste est un objet JSON (`TrackData`) : nœuds du tracé (position, altitude, largeur,
dégagement, dévers imposé), matière de la chaussée, zones d'autres matières (chaussée ou
bas-côtés), reliefs (`bump`, `dip`, `crest`, `compression`, `jump`, `waves`) et obstacles
(`rock`, `hay`, `cone`, `log`, `sign` ; les rochers, bottes et troncs sont solides). Les positions le long
de la piste sont en « unités de nœud » (4,5 = entre le nœud 4 et le nœud 5) : quand on déplace
un nœud, ce qui est posé autour suit. `validateTrack`, `serializeTrack`, `parseTrack` et les
fonctions d'édition (`insertNode`, `removeNode`, `updateNode`, `addZone`, `addFeature`,
`addProp`, `updateItem`, `removeItem`, `updateTrack`) servent à l'éditeur de mondes. L'ancienne description par liste de points reste
acceptée : le Val d'Orage et les Crêtes donnent exactement la même géométrie qu'avant.

Les reliefs sont de la vraie géométrie : ils passent dans les triangles du sol, donc dans les
roues, la suspension et le volant. Mesures sur la piste d'essai (Rafale) : un tremplin de 1,6 m
ne décolle pas la voiture à 30 km/h, la laisse 1,0 s en l'air à 70 km/h et 1,4 s à 100 km/h, et
la réception écrase la suspension jusqu'à la butée ; une compression de 1,8 m comprime la
suspension de 16 cm à 40 km/h et de 22 cm à 90 km/h.

### Spéciale des Trois Vallées (`src/track/stages/troisVallees.ts`)

La piste de démonstration, écrite entièrement dans ce format : 4,1 km, 60 m de dénivelé.
Asphalte de la vallée, épingle relevée sur un pont mouillé, route gravillonnée puis gravier en
montée (crête, tôle ondulée, saut), col enneigé avec une plaque de glace et un dévers inversé,
descente vers une compression et un second saut, terre et boue en forêt, lit de rivière ensablé.
Le copilote annonce aussi les sauts, crêtes, compressions et les passages sur une matière plus
glissante. Circuits → **Trois Vallées** (en Rafale R5).

![Trois Vallées](docs/terrain-trois-vallees.jpg)
![Pont mouillé](docs/terrain-pont-mouille.jpg)
![Col et glace](docs/terrain-col-glace.jpg)
![Boue](docs/terrain-boue.jpg)
![Sable](docs/terrain-sable.jpg)

## Éditeur de mondes (`src/editor`)

Accueil → **Jouer** → **Mes mondes** (ou Circuits → **Mes mondes** → Éditeur de mondes). On part
d'une boucle vierge ou d'une copie d'un circuit du jeu, puis :

- **Déplacer** (touche 1) : glisser un point du tracé, un relief ou un objet ; clic sur la route
  pour choisir une zone de matière ; glisser dans le vide pour bouger la vue, molette ou deux
  doigts pour zoomer ;
- **Ajouter un virage** (2) : un point s'insère sur le tronçon le plus proche du clic ;
- **Matière** (3) : peindre une zone le long de la route (chaussée ou bas-côtés), parmi toutes les
  surfaces du jeu ;
- **Relief** (4) : bosse, creux, crête, compression, saut, ondulations ;
- **Objet** (5) : rocher, botte de paille, cône, tronc, panneau, au bord ou sur la route ;
- **Gomme** (6), Ctrl+Z / Ctrl+Y, Suppr pour retirer ce qui est choisi, F pour tout voir.

Le **profil** sous le plan montre l'altitude le long de la piste : on monte ou descend un point en
le faisant glisser. Le panneau de droite règle ce qui est choisi (altitude, largeur, dévers,
dégagement d'un point ; position, longueur, hauteur d'un relief ; écart, taille et solidité d'un
objet ; début, fin et matière d'une zone) et le monde lui-même (nom, circuit ou rallye, largeur
et matière de la route).

Chaque modification est enregistrée dans le navigateur (`localStorage`, clé
`pixels-racing.worlds`, module `src/track/worlds.ts`) : les mondes restent après un
rechargement. Une modification qui rendrait la piste invalide (points trop proches, valeur hors
limites) est refusée, donc un monde enregistré se charge toujours. **Exporter** / **Importer**
échangent un monde en fichier JSON (format de `trackData.ts`). **Rouler sur ce monde** construit
le vrai circuit, recharge le jeu sur ce monde et ouvre l'écran Circuits ; les records d'un monde
repartent de zéro quand on le modifie. L'éditeur signale une route qui se croise à la même
hauteur et une piste trop courte.

Pendant un glisser, le plan et le profil viennent d'un aperçu rapide (`editor/preview.ts`, même
spline et mêmes reliefs que le circuit, à 4 m de pas) : le vrai circuit prend ~200 ms à
construire. `tests/worlds.ts` vérifie que l'aperçu colle au circuit (longueur ±0,01 %, altitudes
±0,01 m).

![Éditeur de mondes](docs/editeur-mondes.jpg)

## Mode rallye

Accueil → **Jouer** → **Rallye** : la **Spéciale des Crêtes** (4,2 km de piste en terre étroite dans la
forêt, 31 m de dénivelé, trois épingles et des lacets en descente) au volant de la **Rafale R5**.
On peut aussi choisir l'épreuve dans Circuits (Circuit ou Rallye) et la voiture au garage.

- **Rafale R5** (`src/vehicles/rallyHatch`, `src/physics/rafale.ts`) : compacte de rallye
  cinq portes, copiée des cinq vues envoyées (côté, dessus, face, arrière, trois quarts), sans
  marque ni logo. La carrosserie est sculptée par `tools/rafale/build_model.py` (contours relevés
  en mètres, champ de distance, découpes des vitres, optiques, grilles et joints) et enregistrée
  dans `model.bin`, que `model.ts` lit et complète par symétrie. Teinte unie, au choix au garage
  parmi huit (gris d'origine, rouge, vert, bleu, jaune, orange, blanc, noir) ; chaque voiture garde
  la sienne. Phares et feux s'allument vraiment (jour, clignotants, position, stop, recul), avec deux
  vrais faisceaux (croisement rabattu, route plus loin). Physique R5 : 1 230 kg, 1,6 l turbo
  de 303 ch et 420 N·m, séquentielle 5 rapports, 4 roues motrices à autobloquants, pneus terre,
  frein à main hydraulique, cage de sécurité dans l'habitacle.
- **Terre** : nouvelle surface (`Surface.Dirt`) avec son micro-relief (ornières, cailloux) ; les
  pneus terre y accrochent mieux que des pneus sport (test : 0,81 g contre 0,71 g).
- **Copilote** (`src/ui/paceNotes.ts`) : les virages sont relevés sur le tracé et annoncés
  environ 3,5 s avant, à l'écran et à voix haute (« Gauche 3 long, puis droite épingle »).
  Échelle de 6 (presque à fond) à 1, puis épingle.
- Les records de la Rafale sont gardés à part de ceux de la Tempête.

![Mode rallye](docs/rallye-depart.jpg)
![Rafale R5 au garage](docs/rallye-garage.jpg)
![Spéciale des Crêtes](docs/rallye-speciale.jpg)

## Course contre l'IA (`src/race`)

Page **Jouer → Contre l’IA** : jusqu'à 7 pilotes IA, ou contre-la-montre avec fantômes.

- `racingLine.ts` : trajectoire de course (lissage latéral multi-échelle dans la largeur de route) et profil de vitesse (cercle d'adhérence, bosses, compressions, freinage en remontant).
- `aiDriver.ts` : le pilote. Il conduit une vraie `Vehicle` (mêmes voitures, même physique à 1000 Hz) avec volant, gaz, frein et frein à main limités en vitesse comme des mains et des pieds. Freine avant les virages, réaccélère à la sortie, apprend l'adhérence locale, contre-braque, suit, double par l'intérieur, défend (un seul changement de ligne par virage), fait des erreurs selon son niveau.
- `drivers.ts` : niveaux Débutant, Intermédiaire, Expert, Élite (ou Mixte), styles agressif, prudent, propre ; huit pilotes fictifs.
- `race.ts` : grille, feux (5 s), tours, intermédiaires, classement, remise en piste, résultats. En contre-la-montre, les IA roulent seules (fantômes translucides) et les meilleurs temps par niveau servent de référence.
- `ghost.ts` : fantôme du joueur (localStorage), `raceView.ts` : voitures IA en rendu léger (LOD plus proche, sans vraies lumières, ombres à moins de 45 m, hors champ non dessinées).
- Contacts : `Vehicle.others` ; chaque nœud de caisse est testé contre la boîte des voitures voisines (< 7 m), la poussée et les bosses sont partagées.
- Tests : `tests/race.ts` (trajectoires des 6 circuits, contact, niveaux, course à 6, spéciale avec fantômes).
- Debug : `pixelsRacing.race()` dans la console, `race.autoPlayer = true` fait conduire le joueur par l'IA.

## Volant Logitech G29

1. **Commandes et volant → Calibrer** (une fois) : volant, pédales, levier, palettes.
2. **Paramètres → Retour de force → Connecter**, puis **Détecter le sens** en lâchant le volant.
   Dans G HUB, coupe le **ressort de centrage** et règle la rotation sur 900°.
3. Boîte **Levier en H** : débraie pour passer un rapport, sinon ça craque. Mets « Embrayage
   automatique » sur Non pour pouvoir caler.

Le volant est calé 1:1 sur celui de la voiture (900° butée à butée). **Aucun ressort de rappel**
n'est simulé d'origine : à l'arrêt, le volant reste où on le laisse ; en roulant, il revient parce que les
pneus avant le ramènent, et il s'allège quand l'avant glisse. Le jeu coupe aussi le ressort
interne du G29. Tant que le retour de force n'est pas connecté, ce ressort reste actif : le jeu
l'indique en bas de l'écran.

### Le retour de force : physique d'un côté, effets de l'autre

Le jeu parle au G29 directement depuis le navigateur (WebHID, protocole classique de Logitech) :
aucun programme à installer. Boucle à 250 Hz, indépendante de l'affichage.

1. **Couple physique** (`Vehicle.steerTorque`, détail dans `steerForces`,
   `src/physics/steeringForces.ts`) : moment autour des pivots avant des forces que la simulation
   applique vraiment. Sept origines, dont la somme est exactement le couple : auto-alignement du
   pneu, force latérale et chasse, charge (poids, bosses, suspension), traction et freinage, gomme
   tordue, colonne, chocs sur les roues.
2. **Effets ajoutés** (`src/input/ffbEffects.ts`) : amortissement (40 % d'origine, contre les
   oscillations dues au retard du volant), friction, force de centrage et grain des surfaces
   (tous à 0 % d'origine). Ils ne se mélangent jamais au couple physique.
3. **Mise en forme** (`src/input/ffbSignal.ts`) : effort et détails séparés, lissage, sensibilité,
   gain global, anti-saturation, compression douce, force maximale, protection des chocs.

**Paramètres → Effets ajoutés → Voir les forces en conduite** affiche tout cela en direct.

![Forces au volant en direct](docs/forces-volant.jpg)

Une surface peut régler son grain avec le champ `ffb` de `SURFACES`
(`src/physics/surfaceFfb.ts`) ; ses vraies vibrations viennent de son relief.

Si le volant ne transmet rien : **Paramètres → Retour de force → Tester le moteur**, qui dit s'il
reçoit les ordres et s'il bouge. Quand G HUB n'est pas ouvert, un G29 dont le bouton est sur PS4 (ou
PS3) reste dans un mode qui ignore les forces ; le jeu l'en sort à la connexion, et il faut alors
cliquer une seconde fois sur **Connecter**. S'il refuse, mettre le bouton du volant sur PS3.

Limites : Chrome ou Edge sur ordinateur ; G29, G27, G25, Driving Force et G923 PlayStation (pas
les G920 et G923 Xbox, qui parlent un autre protocole) ; le moteur d'un G29 (environ 2 N·m, 256
niveaux) est plus faible qu'une vraie direction, d'où le gain et la compression.

## Le rendu (src/render)

Aucune image téléchargée : les textures PBR (couleur, relief, rugosité) sont fabriquées au
chargement. Route avec fissures, réparations, gomme et marquages usés aux endroits où la physique
a du relief ; herbe, terre et graviers mélangés dans le shader ; ciel physique avec nuages ;
reflets tirés de la vraie scène ; ombres, occlusion ambiante, halo. Quatre niveaux de qualité,
quatre lumières (matin, après-midi, coucher de soleil, tombée de la nuit) et résolution adaptative.

### Réalisme et ambiance

| Technique | Où | Qualité |
| --- | --- | --- |
| Bruit procédural (sable, terre, rouille) | `textures.ts`, `groundMaterial.ts` (rides de sable : `look.ripples`), rouille du métal du décor (`kit/materials.ts`, option `rust`) | toutes |
| Relief (normal maps) | sols tirés de la hauteur des textures ; lèvres des fissures de l'enrobé ; écailles de rouille | toutes |
| Rugosité par matière | chrome, peinture vernie, plastiques, terre, asphalte, glace, eau ; la saleté rend la caisse mate | toutes |
| Occlusion ambiante (SSAO) | `post.ts`, demi-résolution, tirée de la profondeur | 6 / 10 / 18 tirages (moyenne / haute / ultra) |
| Ombres douces | PCF douce calée sur la grille d'ombre ; ombre de contact sous chaque voiture, adversaires compris, plus sombre sous les pneus (`contactShadow`) | toutes |
| Diffusion sous la surface | `translucency.ts` : feuilles, herbe, drapeaux à contre-jour ; neige (sols et décor) bleutée dans ses ombres propres | toutes |
| Reflets | photo à 360° du décor reprise au-dessus de la voiture tous les 140 m (haute) ou 90 m (ultra), une face par image (`probe.ts`) | haute, ultra |
| Eau et caustiques | flaques et mares (`terrain/eau`, `terrain/mare`) : fond réfracté, absorption, caustiques ombrées, rides du vent, Fresnel | toutes |
| Lumière de contour | `carLook.ts` : liseré du ciel et du soleil, plus fort à contre-jour, réglé par l'heure | toutes |
| Brouillard volumétrique | `atmosphere.ts` : nappe au fond des vallées (intégrale exacte en altitude), poussière ou neige du pays, diffusion du soleil ; bancs qui dérivent au vent | bancs en haute et ultra |
| Bloom et émissifs | halo HDR des feux, plus fort à la nuit tombante | moyenne et plus |
| Tone mapping cinéma | `post.ts` : ACES, balance des blancs, ombres et hautes lumières teintées, contraste, vignettage, tramage anti-bandes, un étalonnage par heure | moyenne et plus |

La caisse se salit vraiment : poussière, boue ou neige projetées par chaque roue au sol, à la
couleur de ce que la surface soulève (`fx` de SURFACES), selon la vitesse et le glissement
(`CarGrime`). Elle est lavée au départ.

#### Les douze effets, un interrupteur chacun

Paramètres > Effets visuels : chaque effet se coupe et se rallume en pleine course
(`src/render/effects.ts`, réglage `effects`). Aucun ne touche à la physique ni au volant.

| Effet | Où | Qualité |
| --- | --- | --- |
| Neige procédurale : deux blancs, congères, rides du vent (sastrugi), paillettes | `groundMaterial.ts` (`snowFx`) | toutes |
| Ornières tassées : sculptures de pneus, bourrelets, fond plus sombre et lisse | `groundMaterial.ts` (route de terre) | toutes |
| Glace brillante : les vraies plaques de glace du Col Blanc, bleues et fissurées | `groundMaterial.ts` | toutes |
| Occlusion ambiante | `post.ts` | moyenne et plus |
| Ombres de contact : sous la caisse et sous chaque pneu, au vrai point de contact | `scene.ts` (`placeContact`) | toutes |
| Ciel photo au couchant (Poly Haven, CC0), tourné sur le soleil du jeu ; sans réseau, ciel calculé | `hdriSky.ts` | toutes |
| Ombres douces (éteint : ombres nettes) | `scene.ts` | toutes |
| Miroir de l'eau : la mare la plus proche reflète vraiment la scène | `mirror.ts` | haute, ultra |
| Neige translucide : le soleil traverse les crêtes | `groundMaterial.ts`, `translucency.ts` | toutes |
| Particules à contre-jour | `particles.ts` | toutes |
| Lumière volumétrique : faisceaux des phares, rayons dans les trous d'ombre (24 pas, demi-résolution) | `post.ts` | haute, ultra |
| Flou de mouvement : reprojection de la profondeur, 16 tirages, 8 % au plus, voitures nettes | `post.ts` | moyenne et plus |
| Étalonnage cinéma : grain de pellicule, aberration de l'objectif, couleurs de l'heure | `post.ts` | moyenne et plus |
| Champ de vision à la vitesse (éteint par défaut) : 58° → 63° de 180 à 230 km/h, caméra de poursuite | `scene.ts` | toutes |

Captures sans écran : `npm run dev`, puis `node tools/rendu/capture.mjs <dossier>
causse:afternoon:high:300` (épreuve, heure, qualité, indice de la piste, caméra : `chase`,
`cockpit`… ou `eau0`, `eau2` pour une flaque ou une mare). `GRIME=0.7` salit la caisse,
`PROBE=0` coupe la reprise des reflets, `OFF=all` (ou `OFF=neige,flou`) coupe des effets, `MOVE=160`
prend la seconde image en roulant (flou), `HDRI=/fichier.hdr` remplace le ciel photo, caméra `soleil`
face au soleil.

### Traces et particules des roues

Rien n'est déclenché par une touche : `src/physics/surfaceFx.ts` lit l'état de chaque pneu (force,
glissement, charge, vitesse, chaleur de la gomme) et la surface sous lui, et en déduit la trace et
le nombre de particules. La direction des projections est celle de la bande de roulement par rapport
au sol : vers l'arrière quand la roue patine, vers l'avant quand elle est bloquée, sur le côté en dérive.

- **Traces** (`tyreMarks.ts`) : gomme sur l'asphalte, ornière sculptée et bourrelet sur la terre, neige
  tassée. C'est un ruban posé sur le sol, fait des mêmes textures ; le creux est donné par
  l'éclairage, la géométrie du sol ne bouge pas. Les plus anciennes s'effacent quand la réserve est pleine.
- **Particules** (`particles.ts`) : fumée, poussière, poudreuse, eau, mottes, cailloux, miettes de gomme.
  Le processeur n'écrit qu'à la naissance ; le mouvement est calculé dans le shader.
- Deux appels de dessin en tout, réserves fixes selon la qualité (basse 5 000 morceaux de trace et 400 particules, moyenne
  14 000 et 1 000, haute 24 000 et 2 000, ultra 40 000 et 3 600). Un morceau fait 0,6 m au plus et il y a quatre roues :
  la qualité haute garde environ 3,6 km de trajet sur la terre ou la neige. L'émission baisse avec la résolution adaptative.
- `tests/effects.ts` vérifie que la conduite est identique au bit près avec et sans les effets.

![Dérive sur la neige](docs/effets-neige.jpg)

## Le son (src/audio)

Aucun fichier son : tout est synthétisé dans un AudioWorklet, échantillon par échantillon, à partir
de la physique. Le même code tourne sous Node pour les tests et les extraits.

- **Moteur** (`dsp/engine.ts`) : synthèse « physiquement informée » (Baldan et al., 2015). Chaque
  cylindre lâche une bouffée de gaz à l'ouverture de sa soupape d'échappement, au bon angle de
  vilebrequin ; les bouffées traversent des tubes (guides d'ondes avec réflexion au bout ouvert),
  le silencieux, puis rayonnent. Le grondement irrégulier du V8 vient de son vilebrequin croisé
  (chaque ligne reçoit ses allumages à 180°, 270°, 180°, 90°), pas d'un effet. Admission, bloc,
  distribution, turbo (sifflement, décharge « pschitt » ou pompage sous anti-lag), retours de flamme
  à la levée de pied et au rupteur (carburant imbrûlé), démarreur, sifflement de boîte (fort sur la
  boîte à crabots de la Rafale), claquement des rapports.
- **Pneus** (`dsp/tyres.ts`) : roulement et résonance de la cavité du pneu, crissement au-delà du pic
  d'adhérence (plus grave roue bloquée), grains écrasés, cailloux qui sonnent dans les passages de
  roue, eau, boue, grain de la route mesuré par la suspension, chocs et talonnages. Ce que chaque sol
  fait entendre : `surfaceSound.ts` (champ facultatif `sound` dans `SURFACES`).
- **Caisse** (`dsp/body.ts`) : vent, chocs (grave sourd, modes de tôle tirés au sort, verre),
  frottement de tôle.
- **Mélange** (`dsp/carSynth.ts`) : selon la caméra. Dehors, l'échappement domine ; dans l'habitacle,
  la caisse filtre le dehors (insonorisation propre à chaque voiture : `cabinDamping`) et l'on entend
  l'admission, la mécanique et la boîte.
- **Signature d'une voiture** (`profiles.ts`, champ `sound` de `cars.ts`) : angles d'allumage,
  lignes d'échappement, longueur des tubes, silencieux, turbo, pignons.
- La sonde (`frame.ts`) lit la voiture à chaque pas de physique, en lecture seule : la conduite est
  identique au bit près (`tests/audio.ts`).

`npm run audio:extraits` rend des extraits WAV/MP3 dans `tools/audio/out/` (la voiture roule sous
Node, au pilote automatique sur deux pistes).

## Téléphone et tablette

Les commandes tactiles apparaissent toutes seules : volant à tourner au doigt (ou flèches, ou
inclinaison du téléphone, dans **Paramètres → Écran tactile**), pédales progressives, frein à main,
rapports et embrayage selon la boîte choisie. Le volant lâché est ramené par les pneus, pas par un
ressort. Le jeu se joue à l'horizontale et démarre en qualité basse.

## L'interface (src/ui)

Blocs plats noirs, blancs et lavande, grands chiffres fins et jauges en code-barres, en DOM et CSS
au-dessus de l'image 3D (police Geist embarquée, aucune requête externe).

- **Tableau de bord** : volant à l'angle réel, sans lissage, pédales, vitesse, régime, rapport,
  chronos par secteurs, carte, limite de vitesse réglable, et la vitesse du tour comparée au
  meilleur tour tout en bas. En vue cockpit, une réglette d'angle remplace le volant dessiné. Les
  alertes (choc, dégâts, moteur calé, « Débraye ! ») n'apparaissent que si elles sont vraies.
- **Accueil** : trois boutons, Jouer, Paramètres et Quitter. **Jouer** ouvre la page des modes
  (`src/ui/screens/modes.ts`) : Course (contre-la-montre), Rallye, Mode libre, Circuits, Mes mondes
  et Garage, plus Continuer quand une session est en pause. Un mode de plus = une carte `.mode`
  dans `#modeGrid` (index.html) et son action dans `modes.ts` ; la grille se range seule.
- **Accueil, garage, circuits, pause** : la vraie scène 3D. Une session mise en pause se reprend
  exactement au même instant, même après un passage par le garage.
- **Paramètres → Personnalisation** : huit couleurs d'interface et l'opacité des panneaux en piste
  (80 % d'origine). Les couleurs se déduisent du dessin lavande dans `src/ui/themes.ts`.
- **Paramètres** : chaque réglage agit aussitôt, avec la vraie courbe de réponse à côté. Les
  nouveaux (sensibilité, retour automatique, assistance de direction, zones mortes et progressivité
  des pédales) sont neutres d'origine : la conduite ne change pas tant qu'on n'y touche pas.
- **Commandes** : clavier, manette et boutons du volant réassignables, matériel affiché en direct.
- Les menus se pilotent à la souris, au doigt, au clavier (flèches, Entrée, Échap), à la manette
  (croix, A, B) et au G29 (croix, ✕, ○).

Tailles en `rem` : 1rem = 16 px sur un écran de 1600 × 900, et tout suit la taille de l'écran.

**Petits écrans** (téléphone, tablette, petite fenêtre) : les mêmes blocs sont rangés autrement pour que
chaque écran tienne en entier, sans défiler, à l'horizontale comme à la verticale. Les textes restent à 11 px
environ ou plus. Le défilement ne revient que si le joueur agrandit lui-même les textes de son téléphone.

**Accessibilité** : tout se fait au clavier avec un focus bien visible, chaque commande a un nom pour les
lecteurs d'écran, les textes se détachent assez du fond (4,5:1, ou 3:1 pour les grands), on peut zoomer dans les menus, et les
réglages « moins d'animations » et « contraste élevé » du système sont respectés.

![Sur téléphone](docs/interface-telephone.jpg)
![Personnalisation : Soleil, panneaux à 50 %](docs/interface-personnalisation.jpg)

## Commandes clavier (AZERTY, mêmes positions en QWERTY)

Réassignables dans **Commandes et volant**. Au départ :


Z/S gaz/frein · Q/D direction · Espace frein à main · Maj gauche embrayage · E/A rapports ·
C caméra · W/X regarder à gauche/droite · V derrière · R remise en piste · I démarreur ·
L phares · H tableau de bord · Retour arrière réparer · Échap pause.

## Organisation

```
src/physics   simulation (sans Three.js, testée sous Node)
src/track     génération du circuit
src/render    scène Three.js, circuit, voiture déformable, caméras
src/vehicles  modèles 3D : Tempête (sportSedan) et Rafale R5 (rallyHatch)
src/cars.ts   fiches des voitures (physique, modèle, caméras, garage)
tools/rafale  sculpture de la carrosserie de la Rafale (model.bin)
src/input     volant / manette / clavier, retour de force WebHID
src/audio     son synthétisé dans un AudioWorklet (moteur, pneus, caisse, mélange selon la caméra)
tools/audio   extraits sonores rendus sous Node (npm run audio:extraits)
src/ui        tableau de bord, navigation, chronos, réglages, calibrage
src/ui/screens  un module par écran
src/editor    éditeur de mondes (plan, profil, panneau) ; mondes enregistrés : src/track/worlds.ts
tests         run.ts (physique), steering.ts (direction et retour de force), interface.ts (chronos,
              réglages, touches, reprise de session), worlds.ts (éditeur et mondes enregistrés), effects.ts (traces et particules),
              audio.ts (son)
```
