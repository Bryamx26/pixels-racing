# Pixels Racing — simulation

Simulation de conduite en 3D dans le navigateur, en solo : la **Tempête** (berline sportive
de 600 ch) sur le circuit du **Val d'Orage**, avec une physique de véhicule réaliste, une
carrosserie qui se déforme dans les chocs et la prise en charge d'un vrai volant
(Logitech G29 avec pédalier, levier en H et retour de force).

![Poursuite](docs/apercu-poursuite.jpg)
![Cockpit](docs/apercu-cockpit.jpg)
![Choc](docs/apercu-choc.jpg)

> La version précédente du jeu (vue de dessus, isométrique, rallye, en ligne) reste dans
> l'historique git : commit `23514ae` de `main`.

## Lancer

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # tests de la physique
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
| Pneus | Formule de Pacejka, adhérence combinée freinage/virage, sensibilité à la charge, longueurs de relaxation, couple d'auto-alignement |
| Roues | Inertie propre : patinage, blocage, ABS, frein à main |
| Moteur | V8 biturbo : courbe de couple, temps de réponse du turbo, frein moteur, ralenti régulé, rupteur, **calage** et démarreur |
| Transmission | Embrayage à friction (point de patinage), boîte 6 rapports **automatique, séquentielle ou en H**, différentiels autobloquants, 4 roues motrices ou propulsion |
| Carrosserie | ~50 nœuds reliés par des poutres (à la manière de BeamNG) : la tôle plie au-delà de sa limite élastique, les zones d'écrasement absorbent l'énergie, l'avant enfoncé abîme le moteur, un choc près d'une roue fausse le parallélisme |
| Sol | Asphalte, vibreurs, herbe, graviers : adhérence, résistance et secousses différentes |

Mesures des tests (`npm test`) : 0-100 km/h en 3,9 s, 0-200 en 11,1 s, freinage 100-0 en
37 m avec ABS, 0,95 g en virage, choc frontal à 60 km/h = 62 cm d'écrasement sans rebond.

## Le circuit (src/track)

Val d'Orage : 2,9 km, 32 m de dénivelé, grande ligne droite, épingle en descente, esses en
montée, bosse, chicane. La chaussée, les vibreurs, les dégagements, les murs et le terrain
sont tous générés depuis une ligne centrale (`VAL_DORAGE` dans `circuit.ts`) : ajouter un
circuit = ajouter une liste de points.

## Volant Logitech G29

1. **Réglages → Volant → Calibrer** (une fois) : volant, pédales, levier, palettes.
2. **Réglages → Retour de force → Connecter**, puis **Test** : le volant doit tirer à droite,
   sinon coche « Inverser le sens ».
3. Boîte **Manuelle** pour le levier en H : débraie pour passer un rapport, sinon ça craque.
   Décoche « Embrayage automatique » pour pouvoir caler.

Le volant est calé 1:1 sur celui de la voiture (900° butée à butée). Le retour de force
vient des pneus avant (auto-alignement, allègement quand l'avant glisse), plus vibreurs,
herbe et chocs. Les LED du G29 servent de témoins de passage.

## Commandes clavier (AZERTY, mêmes positions en QWERTY)

Z/S gaz/frein · Q/D direction · Espace frein à main · Maj gauche embrayage · E/A rapports ·
C caméra · W/X regarder à gauche/droite · V derrière · R remise en piste · I démarreur ·
L phares · H tableau de bord · Retour arrière réparer · Échap pause.

## Organisation

```
src/physics   simulation (sans Three.js, testée sous Node)
src/track     génération du circuit
src/render    scène Three.js, circuit, voiture déformable, caméras
src/vehicles  modèle 3D de la Tempête (conservé de la version précédente)
src/input     volant / manette / clavier, retour de force WebHID
src/audio     sons synthétisés
src/ui        tableau de bord, réglages, calibrage
tests         tests de la physique
```
