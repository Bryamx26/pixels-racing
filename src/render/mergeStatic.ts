/**
 * Fusion des pièces fixes d'un modèle : les maillages qui ne bougent pas les uns par rapport aux
 * autres et partagent la même matière deviennent un seul maillage, donc un seul appel de dessin
 * (et un seul dans la passe d'ombre). L'image ne change pas : mêmes sommets, mêmes matières, même
 * place. Sur téléphone, c'est le nombre d'appels qui coûte le plus au processeur, pas les triangles.
 *
 * Chaque pièce est rattachée à son « ancre » la plus proche (un nœud qui bouge : roue qui tourne,
 * pivot de braquage, volant, caisse suspendue…) ; on ne fusionne que les pièces d'une même ancre.
 * Restent à part : les matières transparentes (elles sont triées une à une, de l'arrière vers
 * l'avant), les pièces retournées en miroir, les maillages instanciés ou animés, et tout ce qui
 * pend directement d'un LOD (chaque niveau est fusionné à part).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const local = new THREE.Matrix4();
const inv = new THREE.Matrix4();

/** Signature des attributs : seules des géométries de même forme peuvent être fusionnées. */
function shape(g: THREE.BufferGeometry): string {
  const a = Object.keys(g.attributes)
    .sort()
    .map((k) => {
      const at = g.attributes[k] as THREE.BufferAttribute;
      return `${k}${at.itemSize}${at.normalized ? 'n' : ''}${(at as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? 'i' : ''}`;
    });
  return `${a.join(',')}|${g.index ? 'idx' : 'raw'}|${Object.keys(g.morphAttributes).length}`;
}

function mergeable(mesh: THREE.Mesh): boolean {
  const m = mesh.material;
  if (!mesh.isMesh || Array.isArray(m) || m.transparent) return false;
  if ((mesh as unknown as THREE.InstancedMesh).isInstancedMesh || (mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh) return false;
  if (mesh.children.length || mesh.morphTargetInfluences?.length) return false;
  if (mesh.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return false;
  const g = mesh.geometry;
  return !!g.attributes.position && !Object.keys(g.morphAttributes).length && Object.values(g.attributes).every((a) => !(a as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute);
}

/**
 * Fusionne, sous `root`, les pièces fixes de même matière. `anchors` : les nœuds qui bougent ou
 * que le code retrouve (root en fait toujours partie). Renvoie le nombre de maillages retirés et les
 * géométries créées (à libérer avec le modèle).
 */
export function mergeStatic(root: THREE.Object3D, anchors: Iterable<THREE.Object3D>): { removed: number; geometries: THREE.BufferGeometry[] } {
  const keep = new Set<THREE.Object3D>([root]);
  // Une ancre bouge avec ses parents : eux aussi en sont.
  for (let a of anchors) for (let o: THREE.Object3D | null = a; o && o !== root; o = o.parent) keep.add(o);
  root.updateMatrixWorld(true);
  // Pièces par (ancre, matière, réglages, forme).
  const sets = new Map<string, { anchor: THREE.Object3D; meshes: THREE.Mesh[] }>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || keep.has(mesh) || !mergeable(mesh)) return;
    // Un niveau de LOD est sa propre ancre : ses pièces ne se mêlent pas aux autres niveaux.
    let anchor = mesh.parent;
    while (anchor && !keep.has(anchor) && !(anchor.parent as THREE.LOD | null)?.isLOD) anchor = anchor.parent;
    if (!anchor || (anchor as THREE.LOD).isLOD) return;
    inv.copy(anchor.matrixWorld).invert();
    local.multiplyMatrices(inv, mesh.matrixWorld);
    if (local.determinant() <= 0) return;
    const mat = mesh.material as THREE.Material;
    const key = [anchor.uuid, mat.uuid, mesh.castShadow, mesh.receiveShadow, mesh.renderOrder, mesh.visible, mesh.frustumCulled, mesh.layers.mask, shape(mesh.geometry)].join('/');
    let s = sets.get(key);
    if (!s) sets.set(key, (s = { anchor, meshes: [] }));
    s.meshes.push(mesh);
  });
  let removed = 0;
  const geometries: THREE.BufferGeometry[] = [];
  for (const { anchor, meshes } of sets.values()) {
    if (meshes.length < 2) continue;
    inv.copy(anchor.matrixWorld).invert();
    const parts = meshes.map((m) => m.geometry.clone().applyMatrix4(local.multiplyMatrices(inv, m.matrixWorld)));
    // Groupes de matières inutiles ici (une seule matière par lot).
    for (const p of parts) p.clearGroups();
    const geo = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (!geo) continue;
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    const first = meshes[0];
    const merged = new THREE.Mesh(geo, first.material);
    merged.name = `${first.name || 'Pieces'}×${meshes.length}`;
    merged.castShadow = first.castShadow;
    merged.receiveShadow = first.receiveShadow;
    merged.renderOrder = first.renderOrder;
    merged.frustumCulled = first.frustumCulled;
    merged.layers.mask = first.layers.mask;
    for (const m of meshes) m.removeFromParent();
    anchor.add(merged);
    removed += meshes.length - 1;
    geometries.push(geo);
  }
  // Groupes vidés par la fusion.
  const empty: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (!keep.has(o) && o.type === 'Group' && !o.children.length) empty.push(o);
  });
  for (const o of empty) o.removeFromParent();
  return { removed, geometries };
}
