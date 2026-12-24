/** Végétation : arbres en cartes de feuillage (par zones, pour ne dessiner que le visible) et touffes d'herbe proches. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { roadWear } from '../physics/relief';
import { Surface } from '../physics/ground';
import { Circuit, KERB_W } from '../track/circuit';
import { seeded } from './noise';
import { foliageTexture } from './textures';

/** Quadrilatère de la planche de végétation, avec une normale imposée (éclairage doux du volume). */
function card(w: number, h: number, uv: [number, number, number, number], m: THREE.Matrix4, normal: (p: THREE.Vector3) => THREE.Vector3): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const [u0, v0, u1, v1] = uv;
  const t = g.attributes.uv, p = g.attributes.position, n = g.attributes.normal;
  g.applyMatrix4(m);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    t.setXY(i, u0 + (u1 - u0) * t.getX(i), v0 + (v1 - v0) * t.getY(i));
    v.fromBufferAttribute(p, i);
    const o = normal(v);
    n.setXYZ(i, o.x, o.y, o.z);
  }
  return g;
}

function trunk(r0: number, r1: number, h: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, h, 7, 1, true);
  g.translate(0, h / 2, 0);
  const t = g.attributes.uv;
  for (let i = 0; i < t.count; i++) t.setXY(i, t.getX(i), 0.52 + t.getY(i) * 0.46);
  return g;
}

function broadleaf(seed: number): THREE.BufferGeometry {
  const rnd = seeded(seed);
  const parts = [trunk(0.26, 0.13, 4.6)];
  const c = new THREE.Vector3(0, 5.4, 0);
  const lobes = Array.from({ length: 5 }, () => new THREE.Vector3((rnd() - 0.5) * 3, 5 + (rnd() - 0.4) * 2.8, (rnd() - 0.5) * 3));
  for (let i = 0; i < 46; i++) {
    const l = lobes[i % lobes.length];
    const d = new THREE.Vector3(rnd() - 0.5, rnd() - 0.35, rnd() - 0.5).normalize().multiplyScalar(0.9 + rnd() * 0.7);
    const pos = l.clone().add(d);
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler((rnd() - 0.5) * 1.6, rnd() * 6.28, (rnd() - 0.5) * 1.6)).setPosition(pos);
    const s = 2 + rnd() * 0.9;
    parts.push(card(s, s, [0, 0, 0.5, 0.5], m, (p) => p.clone().sub(c).normalize().add(new THREE.Vector3(0, 0.35, 0)).normalize()));
  }
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}

function pine(seed: number): THREE.BufferGeometry {
  const rnd = seeded(seed);
  const H = 10.5;
  const parts = [trunk(0.22, 0.05, H * 0.95)];
  for (let l = 0; l < 10; l++) {
    const t = l / 10, y = 1.7 + t * (H - 2.2), len = 2.9 * (1 - t) + 0.55;
    const n = l < 6 ? 6 : 5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rnd() * 0.7 + l;
      const m = new THREE.Matrix4()
        .makeTranslation(0, y + rnd() * 0.4, 0)
        .multiply(new THREE.Matrix4().makeRotationY(a))
        .multiply(new THREE.Matrix4().makeRotationZ(-0.32 - rnd() * 0.25))
        .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2 + (rnd() - 0.5) * 0.9))
        .multiply(new THREE.Matrix4().makeTranslation(len / 2, 0, 0));
      parts.push(card(len, len * 0.85, [0.5, 0, 1, 0.5], m, (p) => new THREE.Vector3(p.x, 0.9, p.z).normalize()));
    }
  }
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}

export interface TreeSpot {
  x: number;
  y: number;
  z: number;
  k: number;
  kind: number;
}

/** Emplacements des arbres : hors des dégagements, en bosquets. */
export function treeSpots(c: Circuit, count: number): TreeSpot[] {
  const rnd = seeded(101);
  const { x0, z0, x1, z1 } = c.bounds;
  const out: TreeSpot[] = [];
  for (let tries = 0; out.length < count && tries < count * 20; tries++) {
    const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0);
    const s = c.samples[c.nearest(x, z, -1)];
    const side = (x - s.x) * s.rx + (z - s.z) * s.rz;
    const d = Math.hypot(x - s.x, z - s.z);
    const lim = s.hw + KERB_W + (side < 0 ? s.runL : s.runR) + (c.def.rally ? 2.5 : 7);
    if (d < lim) continue;
    // Tribune et stands, le long de la ligne droite de départ.
    if (!c.def.rally && z > -45 && z < 45 && x > -330 && x < 200 && d < 46) continue;
    const grove = Math.sin(x * 0.02) * Math.cos(z * 0.025);
    if (grove < -0.2 && rnd() < 0.75) continue;
    // Plus d'arbres près de la piste, là où on les voit.
    if (d > 170 && rnd() < 0.45) continue;
    out.push({ x, y: c.ground.sample(x, z).y - 0.1, z, k: 0.75 + rnd() * 0.65, kind: rnd() < 0.55 + grove * 0.35 ? 0 : 1 });
  }
  return out;
}

export function buildTrees(spots: TreeSpot[]): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Arbres';
  const mat = new THREE.MeshStandardMaterial({ map: foliageTexture(), alphaTest: 0.35, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.85 });
  // Les deux faces d'une carte gardent la normale du volume (sinon l'envers devient noir).
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
  };
  mat.customProgramCacheKey = () => 'feuillage';
  const geos = [pine(1), broadleaf(2)];
  const rnd = seeded(103);
  const zones = new Map<string, TreeSpot[]>();
  for (const t of spots) {
    const k = `${t.kind}:${Math.floor(t.x / 160)}:${Math.floor(t.z / 160)}`;
    zones.set(k, [...(zones.get(k) ?? []), t]);
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  for (const list of zones.values()) {
    const im = new THREE.InstancedMesh(geos[list[0].kind], mat, list.length);
    list.forEach((t, i) => {
      q.setFromAxisAngle(up, rnd() * 6.28);
      m.compose(new THREE.Vector3(t.x, t.y, t.z), q, new THREE.Vector3(t.k, t.k * (0.9 + rnd() * 0.25), t.k));
      im.setMatrixAt(i, m);
      const l = 0.8 + rnd() * 0.45;
      im.setColorAt(i, col.setRGB(l * (0.95 + rnd() * 0.35), l, l * 0.95));
    });
    im.castShadow = im.receiveShadow = true;
    im.computeBoundingSphere();
    root.add(im);
  }
  return root;
}

const CHUNK = 20; // échantillons par tronçon (40 m)

/** Touffes d'herbe en 3D au bord de la piste, créées tronçon par tronçon autour de la voiture. */
export class GrassTufts {
  readonly group = new THREE.Group();
  private chunks = new Map<number, THREE.InstancedMesh>();
  private geo: THREE.BufferGeometry;
  private mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  private count: number;
  /** Portée en tronçons (0 = pas d'herbe 3D). */
  range = 2;

  constructor(private c: Circuit) {
    this.group.name = 'Touffes';
    this.count = Math.ceil(c.samples.length / CHUNK);
    const rnd = seeded(201);
    const pos: number[] = [], col: number[] = [], nor: number[] = [];
    for (let i = 0; i < 11; i++) {
      const a = rnd() * 6.28, r = rnd() * 0.14, x = Math.cos(a) * r, z = Math.sin(a) * r;
      const d = rnd() * 6.28, w = 0.006 + rnd() * 0.005, h = 0.05 + rnd() * 0.085, lean = 0.02 + rnd() * 0.05;
      const dx = Math.cos(d), dz = Math.sin(d);
      pos.push(x - dz * w, 0, z + dx * w, x + dz * w, 0, z - dx * w, x + dx * lean, h, z + dz * lean);
      const dry = rnd() < 0.15 ? 1.5 : 1;
      col.push(0.028 * dry, 0.042, 0.012, 0.028 * dry, 0.042, 0.012, 0.115 * dry, 0.15, 0.04);
      for (let k = 0; k < 3; k++) nor.push(dx * 0.25, 0.95, dz * 0.25);
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    this.mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
    };
    this.mat.customProgramCacheKey = () => 'touffes';
  }

  private build(id: number): THREE.InstancedMesh {
    const c = this.c, S = c.samples, rnd = seeded(300 + id);
    const PER = 1500;
    const im = new THREE.InstancedMesh(this.geo, this.mat, PER);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
    let n = 0;
    for (let i = 0; i < PER; i++) {
      const s = S[(id * CHUNK + Math.floor(rnd() * CHUNK)) % S.length];
      const right = rnd() < 0.5, gravel = right ? s.gravelR : s.gravelL, kerb = right ? s.kerbR : s.kerbL, run = right ? s.runR : s.runL;
      // Dense au ras de la piste, clairsemé ensuite ; rien dans les graviers.
      const d = (kerb ? KERB_W + 0.05 : 0.12) + rnd() ** 1.6 * (gravel ? 0.75 : Math.min(9, KERB_W + run));
      // Pas d'herbe sur des bas-côtés d'une autre matière (neige, sable, boue).
      if (s.verge >= 0 || s.road === Surface.Snow || s.road === Surface.Ice) continue;
      const prof = c.profile(s), u = (s.hw + d) * (right ? 1 : -1);
      let h = 0;
      for (let k = 0; k < prof.length - 1; k++) if (u >= prof[k].u && u <= prof[k + 1].u) h = prof[k].h + ((prof[k + 1].h - prof[k].h) * (u - prof[k].u)) / (prof[k + 1].u - prof[k].u);
      const pt = c.lateral(s, u, h), along = (rnd() - 0.5) * 2;
      p.set(pt.x + s.tx * along, pt.y - 0.012, pt.z + s.tz * along);
      q.setFromAxisAngle(up, rnd() * 6.28);
      const k = (0.55 + rnd() * 0.8) * (1.15 - 0.4 * roadWear(p.x, p.z));
      im.setMatrixAt(n, m.compose(p, q, sc.set(k * 1.5, k, k * 1.5)));
      im.setColorAt(n++, col.setRGB(0.8 + rnd() * 0.7, 0.8 + rnd() * 0.4, 0.8));
    }
    im.count = n;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    return im;
  }

  /** Affiche les tronçons proches ; en crée un au plus par appel (pas d'à-coup). */
  update(sample: number): void {
    const cur = Math.floor(sample / CHUNK);
    let built = false;
    for (const [id, im] of this.chunks) {
      const d = Math.abs(id - cur);
      im.visible = Math.min(d, this.count - d) <= this.range && this.range > 0;
    }
    if (!this.range) return;
    for (let k = 0; k <= this.range && !built; k++)
      for (const s of [1, -1]) {
        const id = (cur + k * s + this.count) % this.count;
        if (built || this.chunks.has(id)) continue;
        const im = this.build(id);
        this.chunks.set(id, im);
        this.group.add(im);
        built = true;
      }
  }
}
