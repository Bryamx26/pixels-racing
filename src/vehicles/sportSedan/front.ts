import * as THREE from 'three';
import { mesh, type Quality } from './body';
import type { SedanMaterials } from './materials';
import { DETAIL, FLANK, type P2, Sheet, frame, inset, onFront, onSide, patch, path, ribbon, rounded } from './shape';

/** Contours de la face avant, relevés sur la vue de face (z, y) et de profil (x, y). */
export const KIDNEY = rounded(onFront([[0.012, 0.64], [0.024, 0.745], [0.1, 0.772], [0.4, 0.77], [0.49, 0.748], [0.528, 0.7], [0.495, 0.64], [0.385, 0.556], [0.1, 0.55], [0.035, 0.575]]), 0.03);
export const HEADLIGHT = rounded(
  [...onFront([[0.535, 0.702], [0.565, 0.752], [0.7, 0.772]]), ...onSide([[2.13, 0.785], [2.035, 0.772], [2.03, 0.752], [2.13, 0.675]]), ...onFront([[0.79, 0.622], [0.65, 0.612], [0.56, 0.645]])],
  0.02,
);
export const LOWER = rounded(onFront([[-0.4, 0.425], [0.4, 0.425], [0.5, 0.315], [0.42, 0.212], [-0.42, 0.212], [-0.5, 0.315]]), 0.03);
export const INTAKE = rounded(onFront([[0.58, 0.425], [0.7, 0.452], [0.868, 0.468], [0.874, 0.3], [0.65, 0.268], [0.605, 0.285]]), 0.025);

/** Ouvertures percées dans la coque. */
export const FRONT_HOLES: P2[][] = [inset(KIDNEY, 0.012), inset(HEADLIGHT, 0.006), inset(LOWER, 0.01), inset(INTAKE, 0.008)];

/** Portion d'une verticale (s constant) comprise dans un contour. */
export function chord(o: P2[], s: number): [number, number] | null {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < o.length; i++) {
    const a = o[i], b = o[(i + 1) % o.length];
    if (a[0] > s === b[0] > s) continue;
    const y = a[1] + ((b[1] - a[1]) * (s - a[0])) / (b[0] - a[0]);
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  return hi > lo ? [lo, hi] : null;
}

export function buildFront(m: SedanMaterials, q: Quality): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Front';
  const deep = q === 'high', cell = DETAIL[q].cell * 1.5;
  const back = (d: number) => (deep ? -d : q === 'low' ? 0.014 : 0.002);

  // ----- Double calandre noire à lames verticales -----
  const grille = new THREE.Group();
  grille.name = 'Grille';
  const kF = new Sheet(), kW = new Sheet(), kB = new Sheet();
  patch(kB, FLANK, inset(KIDNEY, 0.004), back(0.07), cell * 1.5);
  if (q !== 'low') {
    frame(kF, FLANK, KIDNEY, 0.02, 0.014, deep ? 0.07 : 0, kW);
    const s0 = KIDNEY.reduce((a, p) => Math.min(a, p[0]), 9), s1 = KIDNEY.reduce((a, p) => Math.max(a, p[0]), -9);
    const n = deep ? 9 : 7;
    for (let k = 1; k <= n; k++) {
      const s = s0 + ((s1 - s0) * k) / (n + 1), c = chord(KIDNEY, s);
      if (c) ribbon(kW, FLANK, path([[s, c[0] + 0.012], [s, (c[0] + c[1]) / 2], [s, c[1] - 0.012]], 6), 0.013, deep ? -0.006 : 0.008, deep ? 0.045 : 0);
    }
  }
  grille.add(mesh(kF.geometry(), m.blackGloss, 'KidneyFrames'), mesh(kW.geometry(), m.grille), mesh(kB.geometry(), m.cavity));
  g.add(grille);

  // ----- Phares : fond sombre, deux optiques à LED en C, sourcil, glace transparente -----
  const lights = new THREE.Group();
  lights.name = 'FrontLights';
  const hB = new Sheet(), hW = new Sheet(), hF = new Sheet(), led = new Sheet(), beam = new Sheet(), chrome = new Sheet(), turn = new Sheet(), cover = new Sheet();
  patch(hB, FLANK, inset(HEADLIGHT, 0.002), back(0.045), cell);
  if (q !== 'low') {
    const rin = frame(hF, FLANK, HEADLIGHT, 0.007, 0.002, deep ? 0.045 : 0, hW);
    const z = deep ? -0.022 : 0.005;
    for (const [zc, yc, w] of [[0.655, 0.69, 0.066], [0.8, 0.7, 0.058]] as const) {
      const hex = onFront([[zc + w, yc + 0.042], [zc - w * 0.75, yc + 0.038], [zc - w, yc - 0.002], [zc - w * 0.55, yc - 0.05], [zc + w * 0.7, yc - 0.052], [zc + w, yc - 0.02]]);
      ribbon(led, FLANK, hex, 0.012, z, 0.006);
      const c = onFront([[zc, yc]])[0], r = 0.024, circle: P2[] = [];
      for (let k = 0; k < 18; k++) circle.push([c[0] + Math.cos((k / 18) * Math.PI * 2) * r, c[1] - 0.004 + Math.sin((k / 18) * Math.PI * 2) * r]);
      patch(beam, FLANK, circle, z - 0.002, 0.03);
      ribbon(chrome, FLANK, circle, 0.008, z + 0.001, 0.01, true);
    }
    // Sourcil clair en haut, clignotant en bas à l'extérieur.
    ribbon(chrome, FLANK, path([...onFront([[0.565, 0.744], [0.7, 0.761]]), ...onSide([[2.13, 0.772], [2.06, 0.764]])], 24), 0.018, z + 0.006, 0.012);
    ribbon(turn, FLANK, path([...onSide([[2.075, 0.752], [2.13, 0.7], [2.2, 0.655]])], 14), 0.01, z, 0.006);
    if (deep) patch(cover, FLANK, rin, 0.001, cell);
  } else patch(led, FLANK, inset(HEADLIGHT, 0.03), 0.018, 0.06);
  for (const s of [1, -1] as const) {
    const u = new THREE.Group();
    u.name = s < 0 ? 'HeadlightLeft' : 'HeadlightRight';
    u.add(mesh(hB.geometry(s), m.housing), mesh(hW.geometry(s), m.housing), mesh(hF.geometry(s), m.blackGloss), mesh(led.geometry(s), m.headLed), mesh(beam.geometry(s), m.headBeam), mesh(chrome.geometry(s), m.metal), mesh(turn.geometry(s), s < 0 ? m.turnL : m.turnR));
    if (deep) u.add(mesh(cover.geometry(s), m.lensClear));
    lights.add(u);
  }
  g.add(lights);

  // ----- Bouclier : grande prise hexagonale, deux prises latérales, arêtes peintes, lame -----
  const bumper = new THREE.Group();
  bumper.name = 'FrontBumper';
  const cav = new Sheet(), wall = new Sheet(), edge = new Sheet(), slat = new Sheet(), sideP = new Sheet(), sideW = new Sheet(), sideB = new Sheet(), black = new Sheet();
  patch(cav, FLANK, inset(LOWER, 0.004), back(0.1), cell * 1.5);
  patch(sideB, FLANK, inset(INTAKE, 0.004), back(0.07), cell * 1.5);
  if (q !== 'low') {
    frame(edge, FLANK, LOWER, 0.012, 0.006, deep ? 0.1 : 0, wall);
    frame(sideP, FLANK, INTAKE, 0.01, 0.006, deep ? 0.07 : 0, sideW);
    for (const y of [0.265, 0.315, 0.365]) {
      const w = y === 0.315 ? 0.45 : 0.415;
      ribbon(slat, FLANK, path(onFront([[-w, y], [-w / 2, y], [0, y], [w / 2, y], [w, y]]), 24), 0.012, deep ? -0.03 : 0.005, deep ? 0.03 : 0);
    }
    // Arête en relief qui dessine l'hexagone autour de la prise centrale.
    ribbon(edge, FLANK, rounded(onFront([[-0.42, 0.5], [0.42, 0.5], [0.555, 0.318], [0.445, 0.196], [-0.445, 0.196], [-0.555, 0.318]]), 0.03), 0.026, 0.018, 0.022, true);
    ribbon(sideP, FLANK, path([...onFront([[0.6, 0.468], [0.72, 0.492], [0.86, 0.506]]), ...onSide([[2.05, 0.5]])], 20), 0.02, 0.01, 0.014);
    ribbon(black, FLANK, path([...onFront([[0, 0.187], [0.4, 0.187], [0.7, 0.184]]), ...onSide([[2.06, 0.176]])], 30), 0.022, 0.012, 0.03);
  }
  bumper.add(mesh(cav.geometry(1), m.cavity), mesh(wall.geometry(1), m.grille), mesh(edge.geometry(1), m.paint), mesh(slat.geometry(1), m.grille));
  bumper.add(mesh(sideB.geometry(), m.cavity), mesh(sideW.geometry(), m.grille), mesh(sideP.geometry(), m.paint), mesh(black.geometry(), m.blackGloss, 'Lip'));
  g.add(bumper);
  return g;
}
