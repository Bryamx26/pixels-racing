/**
 * Carrosserie de la Rafale : model.bin, sculpté par tools/rafale/build_model.py d'après les cinq
 * vues du joueur. Le fichier ne contient que la moitié droite (z ≥ 0) ; l'autre est son reflet.
 *
 * Format : « RAF1 », nombre de pièces, puis par pièce : matière (12 octets), drapeau « entière »
 * (pas de reflet), nombres de sommets et de triangles, positions (int16, 0,1 mm), normales (int8),
 * remplissage à 4 octets, indices (uint32).
 */
import * as THREE from 'three';
import modelUrl from './model.bin?url';

export interface BodyParts {
  /** Géométrie des deux côtés réunis, par matière. */
  both: Map<string, THREE.BufferGeometry>;
  /** Clignotants : un côté chacun. */
  left: Map<string, THREE.BufferGeometry>;
  right: Map<string, THREE.BufferGeometry>;
}

/** Matières qui diffèrent d'un côté à l'autre. */
const SIDED = new Set(['turn']);

function geometry(pos: Float32Array, nor: Float32Array, idx: Uint32Array): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

export function parseModel(data: ArrayBuffer): BodyParts {
  const view = new DataView(data);
  const name = (o: number, n: number) => String.fromCharCode(...new Uint8Array(data, o, n)).replace(/\0+$/, '');
  if (name(0, 4) !== 'RAF1') throw new Error('model.bin : format inconnu');
  const parts: BodyParts = { both: new Map(), left: new Map(), right: new Map() };
  let o = 8;
  for (let k = view.getUint32(4, true); k > 0; k--) {
    const mat = name(o, 12);
    const full = view.getUint32(o + 12, true) === 1;
    const n = view.getUint32(o + 16, true), t = view.getUint32(o + 20, true);
    o += 24;
    const p = new Int16Array(data.slice(o, o + n * 6));
    o += n * 6;
    const q = new Int8Array(data, o, n * 3);
    o += n * 3;
    o += (4 - (o % 4)) % 4;
    const f = new Uint32Array(data, o, t * 3);
    o += t * 12;

    const build = (sides: number[]) => {
      const pos = new Float32Array(n * 3 * sides.length), nor = new Float32Array(n * 3 * sides.length), idx = new Uint32Array(t * 3 * sides.length);
      sides.forEach((s, j) => {
        const v0 = j * n * 3;
        for (let i = 0; i < n * 3; i += 3) {
          const l = Math.hypot(q[i], q[i + 1], q[i + 2]) || 1;
          pos[v0 + i] = p[i] / 1e4;
          pos[v0 + i + 1] = p[i + 1] / 1e4;
          pos[v0 + i + 2] = (s * p[i + 2]) / 1e4;
          nor[v0 + i] = q[i] / l;
          nor[v0 + i + 1] = q[i + 1] / l;
          nor[v0 + i + 2] = (s * q[i + 2]) / l;
        }
        // Le reflet retourne les triangles : on inverse leur sens.
        const f0 = j * t * 3;
        for (let i = 0; i < t * 3; i += 3) {
          idx[f0 + i] = f[i] + j * n;
          idx[f0 + i + 1] = f[i + (s > 0 ? 1 : 2)] + j * n;
          idx[f0 + i + 2] = f[i + (s > 0 ? 2 : 1)] + j * n;
        }
      });
      return geometry(pos, nor, idx);
    };
    if (SIDED.has(mat)) {
      parts.right.set(mat, build([1]));
      parts.left.set(mat, build([-1]));
    } else parts.both.set(mat, build(full ? [1] : [1, -1]));
  }
  return parts;
}

let parts: BodyParts | null = null;

/** À attendre une fois avant createRallyHatch. */
export async function loadRallyModel(): Promise<void> {
  if (parts) return;
  const r = await fetch(modelUrl);
  if (!r.ok) throw new Error(`Modèle de la Rafale introuvable (${r.status})`);
  parts = parseModel(await r.arrayBuffer());
}

export function rallyModel(): BodyParts {
  if (!parts) throw new Error('loadRallyModel() doit être attendu avant createRallyHatch()');
  return parts;
}
