/**
 * Outils de modelage partagés par les assets : tubes le long d'une courbe (troncs, branches,
 * tiges), cartes de feuillage, formes de révolution, volumes déformés par un bruit (rochers,
 * neige, terre), et l'assemblage final en une géométrie à groupes (un par matériau).
 *
 * Toutes les parties d'un modèle portent les mêmes attributs : position, normal, uv, color
 * (teinte et occlusion par sommet) et aCover (rgb = couleur de la couche, a = part : mousse,
 * neige, poussière), pour pouvoir être fusionnées.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seeded } from '../../../render/noise';

export type Rnd = () => number;
export const rng = (seed: number): Rnd => seeded(seed);
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const range = (r: Rnd, a: number, b: number) => a + (b - a) * r();

// --- Bruit 3D (valeur lissée), déterministe ----------------------------------------------------

function hash3(i: number, j: number, k: number, seed: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Bruit de valeur 3D lissé, −0,5..0,5. */
export function noise3(x: number, y: number, z: number, seed = 0): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const fx = x - i, fy = y - j, fz = z - k;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const c = (a: number, b: number, d: number) => hash3(i + a, j + b, k + d, seed);
  const x00 = lerp(c(0, 0, 0), c(1, 0, 0), u), x10 = lerp(c(0, 1, 0), c(1, 1, 0), u);
  const x01 = lerp(c(0, 0, 1), c(1, 0, 1), u), x11 = lerp(c(0, 1, 1), c(1, 1, 1), u);
  return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w) - 0.5;
}

/** Bruit fractal 3D (somme d'octaves), environ −0,5..0,5. */
export function fbm3(x: number, y: number, z: number, octaves: number, seed = 0, gain = 0.5): number {
  let s = 0, a = 1, f = 1, n = 0;
  for (let o = 0; o < octaves; o++, a *= gain, f *= 2.03) {
    s += noise3(x * f, y * f, z * f, seed + o * 17) * a;
    n += a;
  }
  return s / n;
}

/** Bruit « en arêtes » (cassures franches de la roche), 0..1. */
export function ridged3(x: number, y: number, z: number, octaves: number, seed = 0): number {
  let s = 0, a = 1, f = 1, n = 0;
  for (let o = 0; o < octaves; o++, a *= 0.5, f *= 2.1) {
    s += (1 - Math.abs(noise3(x * f, y * f, z * f, seed + o * 31) * 2)) * a;
    n += a;
  }
  return s / n;
}

// --- Attributs communs ----------------------------------------------------------------------------

/** Ajoute à une géométrie les attributs manquants (couleur blanche, aucune couche), non indexée. */
export function finish(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  const n = geo.attributes.position.count;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  if (!geo.attributes.color) geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  if (!geo.attributes.aCover) geo.setAttribute('aCover', new THREE.Float32BufferAttribute(new Float32Array(n * 4), 4));
  for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv', 'color', 'aCover'].includes(k)) geo.deleteAttribute(k);
  return geo;
}

/** Couleur par sommet calculée depuis la position et la normale (occlusion, dégradés). */
export function shade(g: THREE.BufferGeometry, f: (p: THREE.Vector3, n: THREE.Vector3, i: number) => [number, number, number] | number): THREE.BufferGeometry {
  const geo = finish(g);
  const P = geo.attributes.position, N = geo.attributes.normal, C = geo.attributes.color;
  const p = V(), n = V();
  for (let i = 0; i < P.count; i++) {
    p.fromBufferAttribute(P, i);
    n.fromBufferAttribute(N, i);
    const c = f(p, n, i);
    if (typeof c === 'number') C.setXYZ(i, c, c, c);
    else C.setXYZ(i, c[0], c[1], c[2]);
  }
  return geo;
}

/** Couche par sommet (mousse, neige, poussière) : couleur et part 0..1. */
export function cover(g: THREE.BufferGeometry, f: (p: THREE.Vector3, n: THREE.Vector3) => [number, number, number, number]): THREE.BufferGeometry {
  const geo = finish(g);
  const P = geo.attributes.position, N = geo.attributes.normal, A = geo.attributes.aCover;
  const p = V(), n = V();
  for (let i = 0; i < P.count; i++) {
    p.fromBufferAttribute(P, i);
    n.fromBufferAttribute(N, i);
    const [r, gg, b, a] = f(p, n);
    A.setXYZW(i, r, gg, b, Math.max(0, Math.min(1, a)));
  }
  return geo;
}

export const tint = (g: THREE.BufferGeometry, r: number, gg: number, b: number) => shade(g, () => [r, gg, b]);

/** Normales imposées (feuillage : la lumière glisse sur le volume, pas sur chaque carte). */
export function normals(g: THREE.BufferGeometry, f: (p: THREE.Vector3) => THREE.Vector3): THREE.BufferGeometry {
  const geo = finish(g);
  const P = geo.attributes.position, N = geo.attributes.normal, p = V();
  for (let i = 0; i < P.count; i++) {
    const o = f(p.fromBufferAttribute(P, i)).normalize();
    N.setXYZ(i, o.x, o.y, o.z);
  }
  return geo;
}

// --- Assemblage ----------------------------------------------------------------------------------

/** Pièces [géométrie, indice de matériau] → une géométrie, un groupe par matériau (ordre croissant). */
export function assemble(parts: [THREE.BufferGeometry, number][]): THREE.BufferGeometry {
  const by = new Map<number, THREE.BufferGeometry[]>();
  for (const [g, m] of parts) by.set(m, [...(by.get(m) ?? []), finish(g)]);
  const keys = [...by.keys()].sort((a, b) => a - b);
  const merged = keys.map((k) => mergeGeometries(by.get(k)!, false)!);
  const out = mergeGeometries(merged, true)!;
  // Les groupes suivent l'ordre des clés : on y range le vrai numéro de matériau.
  out.groups.forEach((gr, i) => (gr.materialIndex = keys[i]));
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

export function triangles(g: THREE.BufferGeometry): number {
  return (g.index ? g.index.count : g.attributes.position.count) / 3;
}

// --- Primitives ----------------------------------------------------------------------------------

/**
 * Tube le long d'une courbe (repères transportés, sans torsion) : troncs, branches, tiges, mâts.
 * `uvScale` = mètres par répétition de la texture le long du tube.
 */
export function tube(path: THREE.Vector3[], radii: number[], radial: number, uvScale = 1, cap = false): THREE.BufferGeometry {
  const n = path.length;
  const T: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) T.push(path[Math.min(n - 1, i + 1)].clone().sub(path[Math.max(0, i - 1)]).normalize());
  let N0 = Math.abs(T[0].y) < 0.9 ? V(0, 1, 0).cross(T[0]).normalize() : V(1, 0, 0).cross(T[0]).normalize();
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let along = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      along += path[i].distanceTo(path[i - 1]);
      // Transport du repère : on retire de la normale sa part le long de la nouvelle tangente.
      N0 = N0.clone().sub(T[i].clone().multiplyScalar(N0.dot(T[i]))).normalize();
    }
    const B = T[i].clone().cross(N0).normalize();
    for (let k = 0; k <= radial; k++) {
      const a = (k / radial) * Math.PI * 2;
      const d = N0.clone().multiplyScalar(Math.cos(a)).add(B.clone().multiplyScalar(Math.sin(a)));
      const p = path[i].clone().add(d.multiplyScalar(radii[i]));
      pos.push(p.x, p.y, p.z);
      uv.push(k / radial, along / uvScale);
    }
  }
  for (let i = 0; i < n - 1; i++)
    for (let k = 0; k < radial; k++) {
      const a = i * (radial + 1) + k, b = a + radial + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  if (cap) {
    const c = pos.length / 3, e = path[n - 1];
    pos.push(e.x, e.y, e.z);
    uv.push(0.5, along / uvScale);
    for (let k = 0; k < radial; k++) idx.push((n - 1) * (radial + 1) + k, (n - 1) * (radial + 1) + k + 1, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Courbe d'une branche : départ, direction, longueur, courbure vers le haut (ou le bas) et nervosité. */
export function bough(r: Rnd, start: THREE.Vector3, dir: THREE.Vector3, length: number, steps: number, lift: number, wobble: number): THREE.Vector3[] {
  const pts = [start.clone()];
  const d = dir.clone().normalize();
  const p = start.clone();
  for (let i = 1; i <= steps; i++) {
    d.y += lift / steps;
    d.x += (r() - 0.5) * wobble;
    d.z += (r() - 0.5) * wobble;
    d.normalize();
    p.add(d.clone().multiplyScalar(length / steps));
    pts.push(p.clone());
  }
  return pts;
}

/** Carte (quadrilatère) de taille w × h, posée par la matrice `m`, avec un rectangle de texture. */
export function card(w: number, h: number, uv: readonly [number, number, number, number], m: THREE.Matrix4, anchorBottom = false): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  if (anchorBottom) g.translate(0, h / 2, 0);
  const t = g.attributes.uv;
  const [u0, v0, u1, v1] = uv;
  for (let i = 0; i < t.count; i++) t.setXY(i, u0 + (u1 - u0) * t.getX(i), v0 + (v1 - v0) * t.getY(i));
  g.applyMatrix4(m);
  return g;
}

/** Forme de révolution autour de y : profil [rayon, hauteur] de bas en haut. */
export function lathe(profile: [number, number][], segments: number, uvScale = 1): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  const t = g.attributes.uv;
  for (let i = 0; i < t.count; i++) t.setXY(i, t.getX(i) * uvScale, t.getY(i));
  return g;
}

/** Pavé w × h × d, posé sur son fond, centré en (x, z). */
export function block(w: number, h: number, d: number, x = 0, y = 0, z = 0, uvScale = 1): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  // Texture à l'échelle du monde (une répétition = `uvScale` m) sur chaque face.
  const P = g.attributes.position, N = g.attributes.normal, T = g.attributes.uv;
  for (let i = 0; i < P.count; i++) {
    const px = P.getX(i), py = P.getY(i), pz = P.getZ(i), nx = Math.abs(N.getX(i)), ny = Math.abs(N.getY(i));
    const [u, v] = nx > 0.5 ? [pz, py] : ny > 0.5 ? [px, pz] : [px, py];
    T.setXY(i, u / uvScale + 0.5, v / uvScale + 0.5);
  }
  g.translate(x, y + h / 2, z);
  return g;
}

/**
 * Volume fermé déformé : une sphère subdivisée (`detail`) dont chaque sommet est poussé par
 * `radius(direction)`. Sommets partagés : la surface reste continue, sans fissure.
 */
export function blob(detail: number, radius: (d: THREE.Vector3) => THREE.Vector3): THREE.BufferGeometry {
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, detail));
  const P = g.attributes.position, d = V();
  for (let i = 0; i < P.count; i++) {
    d.fromBufferAttribute(P, i).normalize();
    const p = radius(d.clone());
    P.setXYZ(i, p.x, p.y, p.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Fusionne les sommets confondus d'une géométrie (positions seules). */
export function mergeVertices(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const src = g.index ? g.toNonIndexed() : g;
  const P = src.attributes.position;
  const map = new Map<string, number>(), pos: number[] = [], idx: number[] = [];
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const k = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    let v = map.get(k);
    if (v === undefined) {
      v = pos.length / 3;
      map.set(k, v);
      pos.push(x, y, z);
    }
    idx.push(v);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setIndex(idx);
  return out;
}

/** Coordonnées de texture par projection sur la face dominante (volumes sans dépliage). */
export function boxUv(g: THREE.BufferGeometry, scale: number): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.computeVertexNormals();
  const P = geo.attributes.position, uv = new Float32Array(P.count * 2);
  const a = V(), b = V(), c = V(), n = V();
  for (let t = 0; t < P.count; t += 3) {
    a.fromBufferAttribute(P, t);
    b.fromBufferAttribute(P, t + 1);
    c.fromBufferAttribute(P, t + 2);
    n.subVectors(b, a).cross(c.clone().sub(a));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) {
      const p = [a, b, c][k];
      const [u, v] = ay >= ax && ay >= az ? [p.x, p.z] : ax >= az ? [p.z, p.y] : [p.x, p.y];
      uv[(t + k) * 2] = u / scale;
      uv[(t + k) * 2 + 1] = v / scale;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/** Occlusion approchée d'un volume : creux (sommet rentré par rapport à la forme lisse) et pied. */
export function cavityShade(g: THREE.BufferGeometry, base: (p: THREE.Vector3) => number, f: (ao: number, p: THREE.Vector3, n: THREE.Vector3) => [number, number, number]): THREE.BufferGeometry {
  return shade(g, (p, n) => {
    const ao = Math.max(0.35, Math.min(1, base(p)));
    return f(ao, p, n);
  });
}

/** Matrice de pose : position, rotations (YXZ) et échelle uniforme. */
export function pose(x: number, y: number, z: number, ry = 0, rx = 0, rz = 0, s = 1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), V(s, s, s));
}

export function moved(g: THREE.BufferGeometry, m: THREE.Matrix4): THREE.BufferGeometry {
  return g.applyMatrix4(m);
}

/** Sépare les triangles d'une géométrie selon leur normale : [ceux qui passent le test, les autres]. */
export function splitBy(g: THREE.BufferGeometry, keep: (n: THREE.Vector3, c: THREE.Vector3) => boolean): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const geo = g.index ? g.toNonIndexed() : g;
  const names = Object.keys(geo.attributes);
  const a: Record<string, number[]> = {}, b: Record<string, number[]> = {};
  for (const k of names) (a[k] = []), (b[k] = []);
  const P = geo.attributes.position;
  const p0 = V(), p1 = V(), p2 = V();
  for (let t = 0; t < P.count; t += 3) {
    p0.fromBufferAttribute(P, t);
    p1.fromBufferAttribute(P, t + 1);
    p2.fromBufferAttribute(P, t + 2);
    const n = p1.clone().sub(p0).cross(p2.clone().sub(p0)).normalize();
    const c = p0.clone().add(p1).add(p2).multiplyScalar(1 / 3);
    const dst = keep(n, c) ? a : b;
    for (const k of names) {
      const at = geo.attributes[k];
      for (let i = 0; i < 3; i++) for (let e = 0; e < at.itemSize; e++) dst[k].push(at.array[(t + i) * at.itemSize + e]);
    }
  }
  const make = (src: Record<string, number[]>) => {
    const out = new THREE.BufferGeometry();
    for (const k of names) out.setAttribute(k, new THREE.Float32BufferAttribute(src[k], geo.attributes[k].itemSize));
    return out;
  };
  return [make(a), make(b)];
}

/** Réécrit les coordonnées de texture de chaque sommet. */
export function remapUv(g: THREE.BufferGeometry, f: (p: THREE.Vector3, n: THREE.Vector3) => [number, number]): THREE.BufferGeometry {
  const geo = finish(g);
  const P = geo.attributes.position, N = geo.attributes.normal, T = geo.attributes.uv;
  const p = V(), n = V();
  for (let i = 0; i < P.count; i++) {
    const [u, v] = f(p.fromBufferAttribute(P, i), n.fromBufferAttribute(N, i));
    T.setXY(i, u, v);
  }
  return geo;
}

/** Prisme d'un contour 2D (x, y) extrudé le long de z sur `depth`, centré en z. */
export function prism(shape: [number, number][], depth: number, bevel = 0): THREE.BufferGeometry {
  const s = new THREE.Shape(shape.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: depth - 2 * bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -depth / 2 + bevel);
  return g.toNonIndexed();
}
