/**
 * Planches de référence et export GLB des assets d'environnement.
 *
 * Chaque planche montre LE MÊME modèle (même géométrie, mêmes matériaux) sous trois angles :
 * face, arrière, et gauche en perspective basse (caméra presque au ras du sol), sur fond neutre,
 * avec un éclairage studio qui suit la caméra (chaque vue est éclairée de la même façon).
 * Dessous : les variantes vues de face, et les niveaux de détail.
 *
 * Lancer : `npm run assets:planches` (tools/environnement/build.mjs pilote cette page).
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { ASSETS, ASSET_IDS } from '../../src/assets/environnement/catalogue';
import { triangles } from '../../src/assets/environnement/kit/geometry';
import type { AssetDef } from '../../src/assets/environnement/types';

const PW = 600, PH = 600;
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(PW, PH);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.32;
const key = new THREE.DirectionalLight(0xfff4e6, 2.8);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.02;
const fill = new THREE.DirectionalLight(0xdfe8ff, 0.55);
scene.add(key, key.target, fill, fill.target, new THREE.HemisphereLight(0xdde6f0, 0x4a4640, 0.5));
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.38 }));
ground.receiveShadow = true;
scene.add(ground);

function model(def: AssetDef, variant: number, lod: number): THREE.Mesh {
  const { geometry, material } = def.build(variant, lod);
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = m.receiveShadow = true;
  return m;
}

type View = 'front' | 'back' | 'low';

/** Rend une vue de l'objet ; la lumière principale reste en haut à gauche de la caméra. */
function shot(mesh: THREE.Mesh, view: View, w = PW, h = PH): HTMLCanvasElement {
  renderer.setSize(w, h);
  const box = new THREE.Box3().setFromObject(mesh);
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const fov = view === 'low' ? 40 : 28;
  const cam = new THREE.PerspectiveCamera(fov, w / h, 0.01, 2000);
  const t = Math.tan((fov * Math.PI) / 360);
  const span = view === 'low' ? Math.max(size.y, Math.max(size.x, size.z) / cam.aspect) : Math.max(size.y, size.x / cam.aspect);
  const dist = (span / 2 / t) * 1.22 + (view === 'low' ? Math.max(size.x, size.z) / 2 : size.z / 2);
  // Objet plat (litière, débris) : vues de face et de dos prises de plus haut, sinon on ne voit rien.
  const rise = size.y < 0.25 * Math.max(size.x, size.z) ? dist * 0.6 : size.y * 0.12;
  if (view === 'front') cam.position.set(c.x, c.y + rise, c.z + dist);
  else if (view === 'back') cam.position.set(c.x, c.y + rise, c.z - dist);
  else {
    // Côté gauche de l'objet (il regarde +z : sa gauche est en +x), caméra presque au sol.
    const low = Math.max(0.12, size.y * 0.05);
    cam.position.set(c.x + dist * 0.92, low, c.z + dist * 0.38);
  }
  cam.lookAt(c.x, view === 'low' ? c.y * 0.95 : c.y, c.z);
  cam.updateMatrixWorld();
  const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
  const back = new THREE.Vector3().subVectors(cam.position, c).setY(0).normalize();
  const R = Math.max(size.x, size.y, size.z) * 2 + 4;
  key.position.copy(c).addScaledVector(right, -0.65 * R).addScaledVector(back, 0.55 * R).add(new THREE.Vector3(0, R, 0));
  key.target.position.copy(c);
  const sc = key.shadow.camera;
  sc.left = sc.bottom = -R;
  sc.right = sc.top = R;
  sc.near = 0.1;
  sc.far = R * 4;
  sc.updateProjectionMatrix();
  fill.position.copy(c).addScaledVector(right, R).addScaledVector(back, 0.3 * R).add(new THREE.Vector3(0, 0.3 * R, 0));
  fill.target.position.copy(c);
  scene.add(mesh);
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, cam);
  scene.remove(mesh);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d')!.drawImage(renderer.domElement, 0, 0);
  return out;
}

function panel(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const gr = g.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, '#6a6d72');
  gr.addColorStop(0.72, '#4a4c50');
  gr.addColorStop(1, '#3c3e42');
  g.fillStyle = gr;
  g.fillRect(x, y, w, h);
  g.strokeStyle = 'rgba(255,255,255,0.12)';
  g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

function dims(def: AssetDef): string {
  const g = def.build(0, 0).geometry;
  g.computeBoundingBox();
  const s = g.boundingBox!.getSize(new THREE.Vector3());
  return `${s.x.toFixed(2)} × ${s.y.toFixed(2)} × ${s.z.toFixed(2)} m`;
}

/** Planche complète d'un asset (JPEG en data URL). */
function sheet(id: string): string {
  const def = ASSETS[id];
  const inf = def.info;
  const G = 14, HEAD = 74, LAB = 34;
  const V = inf.variants, small = Math.min(220, Math.floor((3 * PW + 2 * G) / Math.max(V, 3)) - G);
  const W = 3 * PW + 4 * G, Ht = HEAD + PH + LAB + G + (small + LAB) + G + 60;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = Ht;
  const g = c.getContext('2d')!;
  g.fillStyle = '#26282b';
  g.fillRect(0, 0, W, Ht);
  g.fillStyle = '#f2f2f2';
  g.font = 'bold 34px sans-serif';
  g.fillText(inf.name, G, 46);
  g.font = '18px sans-serif';
  g.fillStyle = '#a9adb3';
  g.fillText(`assets/environnement/${inf.folder} · planche de référence · face, arrière, gauche basse`, G, 68);
  const views: [View, string][] = [['front', 'Vue de face'], ['back', 'Vue arrière'], ['low', 'Vue gauche (basse)']];
  const mesh = model(def, 0, 0);
  views.forEach(([v, label], i) => {
    const x = G + i * (PW + G);
    panel(g, x, HEAD, PW, PH);
    g.drawImage(shot(mesh, v), x, HEAD);
    g.fillStyle = '#e8e8e8';
    g.font = '20px sans-serif';
    g.textAlign = 'center';
    g.fillText(label, x + PW / 2, HEAD + PH + 25);
    g.textAlign = 'left';
  });
  // Variantes (vue de face), puis niveaux de détail de la variante 0.
  let x = G;
  const y = HEAD + PH + LAB + G;
  for (let v = 0; v < V; v++) {
    panel(g, x, y, small, small);
    g.drawImage(shot(model(def, v, 0), 'front', small, small), x, y);
    g.fillStyle = '#c9ccd1';
    g.font = '15px sans-serif';
    g.textAlign = 'center';
    g.fillText(inf.variantNames?.[v] ?? `variante ${v + 1}`, x + small / 2, y + small + 22);
    g.textAlign = 'left';
    x += small + G;
  }
  const lods = inf.lods.length + 1;
  const tris = Array.from({ length: lods }, (_, l) => triangles(def.build(0, l).geometry));
  for (let l = 0; l < lods && x + small <= W - G; l++) {
    panel(g, x, y, small, small);
    g.drawImage(shot(model(def, 0, l), 'front', small, small), x, y);
    g.fillStyle = '#9fd0ff';
    g.font = '15px sans-serif';
    g.textAlign = 'center';
    g.fillText(`LOD ${l} · ${tris[l]} tri.`, x + small / 2, y + small + 22);
    g.textAlign = 'left';
    x += small + G;
  }
  g.fillStyle = '#a9adb3';
  g.font = '17px sans-serif';
  const lodText = tris.map((t, l) => `LOD${l} ${t}`).join(' · ');
  g.fillText(
    `Dimensions (variante 1) : ${dims(def)}   ·   Triangles : ${lodText}   ·   Bascule LOD : ${inf.lods.join(' / ')} m   ·   Affichage jusqu'à ${inf.drawDistance} m${inf.collision ? `   ·   Collision : cylindre r ${inf.collision.radius} m` : ''}`,
    G,
    Ht - 24,
  );
  return c.toDataURL('image/jpeg', 0.9);
}

/** Planche générale : la vue gauche basse de chaque asset. */
function overview(): string {
  const cols = 6, T = 300, G = 10, LAB = 30;
  const rows = Math.ceil(ASSET_IDS.length / cols);
  const c = document.createElement('canvas');
  c.width = cols * (T + G) + G;
  c.height = 70 + rows * (T + LAB + G) + G;
  const g = c.getContext('2d')!;
  g.fillStyle = '#26282b';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#f2f2f2';
  g.font = 'bold 30px sans-serif';
  g.fillText('Environnement — bibliothèque d’assets', G, 44);
  ASSET_IDS.forEach((id, i) => {
    const x = G + (i % cols) * (T + G), y = 70 + Math.floor(i / cols) * (T + LAB + G);
    panel(g, x, y, T, T);
    g.drawImage(shot(model(ASSETS[id], 0, 0), 'low', T, T), x, y);
    g.fillStyle = '#e0e0e0';
    g.font = '17px sans-serif';
    g.textAlign = 'center';
    g.fillText(ASSETS[id].info.name, x + T / 2, y + T + 22);
    g.textAlign = 'left';
  });
  return c.toDataURL('image/jpeg', 0.88);
}

/** Texture de données → texture de canevas (l'exportateur GLTF ne sait combiner que des images). */
const asCanvas = new Map<THREE.Texture, THREE.Texture>();
function canvasOf(t: THREE.Texture): THREE.Texture {
  const d = t as THREE.DataTexture;
  if (!d.isDataTexture) return t;
  let c = asCanvas.get(t);
  if (!c) {
    const { width: w, height: h, data } = d.image as { width: number; height: number; data: Uint8Array };
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    cv.getContext('2d')!.putImageData(new ImageData(Uint8ClampedArray.from(data.subarray(0, w * h * 4)), w, h), 0, 0);
    c = new THREE.CanvasTexture(cv);
    c.wrapS = t.wrapS;
    c.wrapT = t.wrapT;
    c.repeat.copy(t.repeat);
    c.flipY = t.flipY;
    asCanvas.set(t, c);
  }
  return c;
}

/** Copie des matériaux pour l'export : cartes de rugosité et de métal en images. */
function exportable(m: THREE.Material): THREE.Material {
  const s = m as THREE.MeshStandardMaterial;
  if (!s.roughnessMap && !s.metalnessMap) return m;
  const c = s.clone();
  c.name = s.name;
  if (c.roughnessMap) c.roughnessMap = canvasOf(c.roughnessMap);
  if (c.metalnessMap) c.metalnessMap = canvasOf(c.metalnessMap);
  return c;
}

/** Modèle GLB : chaque variante, chaque niveau de détail (nœuds `v<variante>_lod<niveau>`). */
async function glb(id: string): Promise<string> {
  const def = ASSETS[id];
  const root = new THREE.Group();
  root.name = id;
  for (let v = 0; v < def.info.variants; v++)
    for (let l = 0; l <= def.info.lods.length; l++) {
      const m = model(def, v, l);
      m.name = `v${v}_lod${l}`;
      m.visible = l === 0 && v === 0;
      m.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) mesh.material = Array.isArray(mesh.material) ? mesh.material.map(exportable) : exportable(mesh.material);
      });
      root.add(m);
    }
  const buf = (await new GLTFExporter().parseAsync(root, { binary: true, maxTextureSize: 256, onlyVisible: false })) as ArrayBuffer;
  let s = '';
  const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

(window as unknown as { envTool: object }).envTool = { ids: ASSET_IDS, folders: Object.fromEntries(ASSET_IDS.map((id) => [id, ASSETS[id].info.folder])), sheet, overview, glb };

// Aperçu direct quand la page est ouverte à la main : ?id=arbre
const want = new URLSearchParams(location.search).get('id');
if (want) {
  const img = document.createElement('img');
  img.src = sheet(want);
  document.getElementById('out')!.append(img);
}
