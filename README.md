# Pixels Racing

Jeu de course et de **rallye en 3D**, **multijoueur en ligne** dans le navigateur, jouable sur **PC et mobile**.

- **Vue 3D** (Three.js, style low poly) : caméra derrière la voiture qui suit la trajectoire et laisse voir la glisse, relief, route qui monte et descend, arbres, rochers, spectateurs dans les virages, arche de départ, ciel, ombres, montagnes au loin. Voitures à facettes avec livrée, aileron, bavettes, roues qui tournent et braquent, feux stop ; poussière sur la terre, gerbes de neige, fumée des pneus, traces au sol, flammes du turbo. Barrières selon le décor : rubalise (terre, neige), rail (corniche), pneus (circuits), béton (ville). La vue isométrique pixel art reste disponible (RÉGLAGES, ou touche **V** en course) et sert au monde ouvert.
![Spéciale de la Pinède en 3D](docs/apercu-3d-pinede.png)

- **RALLYE** (accueil) : trois spéciales chronométrées en un seul passage, seul contre ton fantôme, temps envoyé au classement en ligne. **Spéciale de la Pinède** (terre, forêt), **Col des Neiges** (neige, lacets qui montent vers le col) et **La Corniche** (asphalte, falaise au-dessus de la mer). Une spéciale du jour change chaque jour. Le revêtement compte : la terre (×0,84) et la neige (×0,72) accrochent moins que l'asphalte.

- Vue isométrique : voitures en voxels inspirées de vrais modèles (muscle car à prise d'air et pare-chocs chromés, sportive, citadine, berline, SUV, monster truck), vitres bleutées, phares, couleurs reprises des anciens designs. Elles sont dessinées un peu plus petites (la hitbox reste à 1/4 de la chaussée) avec une caméra légèrement reculée. Circuits entourés d'une ville en blocs et d'arbres, pont surélevé sur pilotis. Un décor qui cache ta voiture devient transparent.
- 21 voitures en 5 familles (dont **Tempête**, grande berline sportive bleue au modèle 3D réaliste à l'échelle 1:1, voir plus bas) : **Équilibrée**, **Vitesse** (pointe haute, moins d'adhérence), **Agile** (accélère et tourne mieux), **Lourde** (pousse les autres, encaisse mieux les chocs) et **Drift** (Kaido, Touge, Ronin, Sakura : propulsions à ailes et ailes élargies qui tiennent la glisse à l'accélérateur).
- **Mode drift** (accueil → MODE DRIFT) : un coup de frein pour lancer la glisse, puis gaz et contre-braquage. Les points montent avec la vitesse et l'angle, le multiplicateur grimpe tant que la glisse s'enchaîne (×5 max), un mur fait perdre le combo. Record par circuit.
- **Monde ouvert** (accueil → MONDE OUVERT), façon Forza Horizon : une carte de 20 000 × 20 000 avec Pixel City (rues en damier, tours, parc central), l'aérodrome (piste d'envol, hangars, avions, tour de contrôle), les docks et leur arène de drift (cônes, conteneurs), le Grand Parc (lac, pont, chemins de terre), la route de montagne en lacets des collines, la campagne, le village de Port-Joli et la plage, reliés par un périphérique et deux autoroutes. Seul ou **en ligne en balade libre** (jusqu'à 16 joueurs par monde, on entre et on sort quand on veut).
  - 14 défis lancés en franchissant une arche : zones de drift (violet), arène de drift chronométrée, radars et zones de vitesse (bleu), sprints à points de passage (orange). Résultat en étoiles, record gardé, exploit annoncé aux autres joueurs en ligne.
  - 30 panneaux bonus ★ à casser, carte plein écran (M) avec voyage rapide et itinéraire, minicarte, R pour se remettre sur la route.
- 4 circuits : Circuit Néon, Anneau du Lac, **Le Grand Huit** (en huit avec un pont) et **Centre-Ville** (circuit urbain entre les immeubles, deux ponts sur la rivière, un pont surélevé et un parc avec étang), plus ton **circuit perso** fait dans l'éditeur.
- Une voiture fait exactement **1/4 de la largeur de la chaussée** : quatre voitures de front, la piste est marquée en quatre voies.
- Course solo contre 0 à 7 bots, ou salles privées en ligne par code (jusqu'à 8 pilotes, bots en option), lien d'invitation `/?salle=CODE`.
- Conduite : rotation avec inertie, rayon de braquage selon la vitesse (sous-virage si on entre trop vite), roulis visible, dérapage au freinage à haute vitesse, **aspiration** derrière une voiture (plus d'accélération et de vitesse de pointe, pour tous, bots compris).
- **Turbo** : la jauge se remplit en dérapant et en profitant de l'aspiration, on la vide d'un coup avec le bouton TURBO.
- **Boîtes d'objets** (désactivables) : nitro, flaque d'huile (tête-à-queue), bouclier. Les derniers ont plus de chances de tomber sur du nitro.
- **Dégâts et stands** : les chocs contre les murs et les voitures abîment la voiture (moins de vitesse et d'accélération) ; s'arrêter sur la bande jaune « STANDS » juste avant la ligne la répare.
- **Contre-la-montre** : seul en piste, avec le **fantôme** de ton meilleur tour sur ce circuit (enregistré dans le navigateur).
- **Classement en ligne** des meilleurs tours par circuit (top 10, un temps par pseudo), alimenté par les tours en solo, contre-la-montre et en ligne.
- **Éditeur de circuit** : on pose et déplace des points, les mêmes règles que les circuits officiels sont vérifiées en direct ; le circuit sert en solo et dans les salles en ligne (envoyé aux autres joueurs).
- Serveur autoritaire 60 Hz ; voiture du joueur prédite localement, autres voitures interpolées ; reconnexion automatique (pilote auto pendant la coupure).
- Mobile : volant à l'écran (on le tourne avec le pouce, il revient seul au centre, braquage ±90° à ±270° dans RÉGLAGES) ou flèches ◀ ▶, boutons GAZ / FREIN / TURBO / OBJET, accélération automatique en option, plein écran paysage, installable sur l'écran d'accueil.

## Lancer

```bash
npm install
npm start          # compile le client et lance le serveur sur http://localhost:3000
```

Sur un téléphone du même réseau Wi-Fi : `http://<ip-du-PC>:3000`.

Développement (rechargement à chaud) : `npm run dev` puis http://localhost:5173.
Docker : `docker compose up -d --build` (le classement est gardé dans le volume `records`). Sans Docker, il est écrit dans `data/records.json` (ou le chemin de `RECORDS_FILE`).

## Commandes

| | PC | Mobile | Manette Xbox | Manette PlayStation |
|---|---|---|---|---|
| Gaz (progressif à la gâchette) | ↑ ou Z (W en QWERTY) | GAZ | RT / A | R2 / ✕ |
| Frein, marche arrière | ↓ ou S | FREIN | LT / B | L2 / ○ |
| Diriger | ← → ou Q D | volant à l'écran ou ◀ ▶ | stick gauche, croix | stick gauche, croix |
| Dérapage | freiner à grande vitesse | FREIN | LT | L2 |
| Turbo | Espace ou Maj | TURBO | X / LB | □ / L1 |
| Objet | E, F, Entrée ou Ctrl | OBJET | Y / RB | △ / R1 |
| Menu, pause | Échap | II | MENU | OPTIONS |
| Vue 3D / isométrique | V | RÉGLAGES | | |
| Carte (monde ouvert) | M | CARTE | VIEW | CREATE |
| Remise sur la route | R | ROUTE ↺ | L3 / R3 | L3 / R3 |

**Manettes** : Xbox (One, Series, 360), PlayStation (DualShock 4, DualSense) et compatibles, en USB ou Bluetooth. Le jeu reconnaît la manette, affiche ses propres boutons dans l'aide et se pilote entièrement sans souris : stick ou croix pour se déplacer dans les menus, A/✕ pour valider (ou changer une liste), B/○ pour revenir. Vibrations sur les chocs, les vibreurs et en glisse.

**Volant** (Logitech, Thrustmaster, Fanatec…) : Accueil → RÉGLAGES / VOLANT. Calibrage en 4 étapes (repos, volant à droite, accélérateur, frein), direction linéaire sans zone morte, rotation en jeu réglable de 270° à 1080° (900° par défaut, comme une vraie voiture), pédales séparées, palettes = turbo.

**Sensations** : transfert de charge (l'avant braque mieux au freinage), pneus qui lâchent progressivement en glisse, boîte à 6 rapports simulée (compte-tours, son), crissement des pneus, vent, vibreurs, fumée de drift, étincelles, traits de vitesse et halo du turbo, vibrations de la manette et du téléphone (désactivables dans les réglages).

## Conduite simulation et volant Logitech G29

Dans **Réglages → Conduite**, passe la physique en **Simulation** (sinon : arcade). Les bots roulent alors avec la même physique.

- **Voiture réelle** (`src/shared/cars/sim.ts`) : une fiche technique par famille (masse, empattement, centre de gravité, courbe de couple, 6 rapports, freins, angle de braquage, rotation du volant). Pneus de type Pacejka avec glissement combiné, transfert de charge, frein moteur, rupteur, roues motrices qui patinent, blocage des roues sans ABS. 10 unités de jeu = 1 m ; le compteur affiche la vraie vitesse.
- **Boîte** : automatique, séquentielle (palettes, Maj / Ctrl au clavier, RB / LB à la manette) ou **manuelle en H + embrayage** : le rapport ne passe qu'embrayage enfoncé (sinon la boîte craque), et on cale si on lâche l'embrayage sans gaz (redémarrage embrayage enfoncé ou au point mort).
- **Aides** : ABS et antipatinage / contrôle de stabilité, désactivables (à couper pour drifter). Frein à main : Espace, X/□, ou un bouton du volant choisi au calibrage.
- **G29** : embrayage sur l'axe 1, levier en H sur les boutons 12 à 17 + 18 (marche arrière), palettes 4 (+) et 5 (−), OPTIONS = pause, SHARE = caméra. Le calibrage (Réglages → CALIBRER) les retrouve sur un autre volant. En simulation, la rotation du volant est celle de la voiture (540° roadster, 720° drift, 800° GT, 900° berline et V8).
- **Retour de force** (`src/client/input/ffb.ts`, Chrome ou Edge sur ordinateur, WebHID) : bouton « Connecter le retour de force » dans les réglages. Couple d'auto-alignement des pneus (le volant s'allège quand l'avant glisse), volant lourd à l'arrêt, amortissement, vibreurs et terre, chocs, butée physique à la rotation de la voiture, LED du compte-tours. Bouton TESTER + case « Inverser le sens » si le volant tire à l'envers.
- **Caméras** (touche C) : poursuite, capot, pare-chocs.
- Les records locaux et le fantôme de la simulation sont séparés de ceux de l'arcade ; le classement en ligne reste celui de l'arcade. En ligne, l'hôte coche « Conduite simulation » dans le salon.

## Organisation

- `src/shared` : simulation commune client/serveur — physique (`cars/physics.ts`), circuits (`track/`), course, tours et bots (`race/`).
- `src/shared/world` : monde ouvert — plan de la carte (`layout.ts`), revêtements et collisions avec le décor (`world.ts`), balade partagée (`roam.ts`), défis (`challenges.ts`).
- `src/server` : HTTP + WebSocket, salles par code, mondes ouverts (`rooms/roamRoom.ts`), classement (`records/records.ts`, API `GET/POST /api/records`).
- `src/client/render3d` : vue 3D des courses — relief (`heights.ts`, visuel seulement : la simulation reste à plat), décor du circuit (`trackScene.ts`), voitures low poly et vignettes (`carModel.ts`), caméra, particules et traces (`renderer3d.ts`).
- `src/client` : éditeur (`editor/`, vu de dessus), fantôme (`game/ghost.ts`), rendu isométrique (`render/iso*.ts`, monde ouvert cuit en tuiles à la demande dans `render/world*.ts`, interface dans `roam/`) en Canvas basse résolution agrandi sans lissage, HUD, écrans, commandes.
- `tools/sprites/extract.py` : découpe la planche `voitures-sheet.png` en atlas (`pip install pillow numpy`).

Ajouter un circuit : une entrée dans `src/shared/track/tracks.ts` (boucle de points de contrôle ; `theme` forest/snow/coast/city choisit le décor 3D, `surface` terre/neige l'adhérence ; une spéciale de rallye est un circuit avec le thème forest, snow ou coast). `npm test` vérifie que la piste ne se chevauche pas, que les virages sont assez larges et que 8 bots bouclent la course ; il teste aussi le turbo, les objets et les dégâts.

## Berline réaliste (Tempête) et garage 3D

La voiture n° 20 utilise un modèle modulaire en mètres dans `src/client/render3d/vehicles/sportSedan/` :
`spec.ts` (dimensions 4,97 × 1,90 × 1,49 m, empattement 2,98 m, données physiques, points de caméra),
`shape.ts` (surface relevée sur les cinq vues de l'image de référence et outils pour y poser les pièces), `body.ts` (coque percée, vitres, joints, passages de roues), `front.ts`, `rear.ts`,
`wheels.ts` (dix branches en Y), `interior.ts`, `details.ts`, `materials.ts` (PBR) et `lights.ts`.

```ts
import { createSportSedan } from './render3d/vehicles/sportSedan';
const car = createSportSedan({ color: 0x075be8, metallic: true, quality: 'high' });
scene.add(car.group);
car.setHeadlights(true); car.setBrakeLights(true); car.setTurnSignal('left'); car.setReverseLights(false);
car.update(dt, vitesseEnMs); // roues et clignotants
```

Le garage (`/garage.html`, caméra orbitale) montre la voiture sous tous les angles avec les boutons des feux.

![Garage](docs/apercu-garage-berline.png)

## Héberger sur GitHub Pages (solo)

`.github/workflows/pages.yml` publie le client à chaque mise à jour de `main` sur
https://bryamx26.github.io/pixels-racing/ (Settings → Pages → Source : **GitHub Actions**).
Pages ne fait pas tourner de serveur : le build `VITE_STATIC=1` masque les salles, le monde
ouvert en ligne et le classement. Pour le multijoueur, héberge l'image Docker.
