/**
 * Touffes d'herbe proches de la voiture. Les arbres, buissons et le reste du décor viennent de la
 * bibliothèque d'environnement (src/assets/environnement).
 */
import * as THREE from 'three';
import { roadWear } from '../physics/relief';
import { Surface } from '../physics/ground';
import { Circuit, KERB_W } from '../track/circuit';
import { seeded } from './noise';
import { translucency } from './translucency';

const CHUNK = 20; // échantillons par tronçon (40 m)

/** Touffes d'herbe en 3D au bord de la piste, créées tronçon par tronçon autour de la voiture. */
export class GrassTufts {
  readonly group = new THREE.Group();
  private chunks = new Map<number, THREE.InstancedMesh>();
  private geo: THREE.BufferGeometry;
  private mat = translucentGrass(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }));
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

/** Brins fins : le soleil les traverse à contre-jour (render/translucency.ts). */
function translucentGrass(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', translucency('1.0', 'vec3(1.0, 1.15, 0.55)', 1.2, 0.3));
  };
  m.customProgramCacheKey = () => 'touffes-sss';
  return m;
}
