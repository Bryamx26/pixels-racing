import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createSportSedan, type TurnSignal } from '../render3d/vehicles/sportSedan';

/**
 * Garage : vitrine de la berline avec caméra orbitale, pour vérifier le modèle sous tous les angles.
 * `window.garage.view('front')` etc. place la caméra (utilisé pour les captures automatiques).
 */
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#e8ebef');
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.65;

const sun = new THREE.DirectionalLight('#fff4e6', 2.2);
sun.position.set(6, 10, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 30 });
const fill = new THREE.DirectionalLight('#ffffff', 1.1);
fill.position.set(3, 4, -8);
scene.add(fill, sun, new THREE.HemisphereLight('#cfe0ff', '#30343a', 0.5));

const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 64), new THREE.MeshStandardMaterial({ color: '#d9dde2', roughness: 0.8, metalness: 0 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const car = createSportSedan({ color: 0x1262f0, metallic: true, quality: 'high', realLights: true });
scene.add(car.group);

const camera = new THREE.PerspectiveCamera(24, window.innerWidth / window.innerHeight, 0.05, 200);
camera.position.set(5.5, 1.8, 5);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.6, 0);
controls.enableDamping = true;
controls.update();

const VIEWS: Record<string, [number, number, number, number?]> = {
  front: [7.5, 0.9, 0],
  rear: [-7.5, 1.0, 0],
  side: [0, 0.8, -10],
  front34: [7.3, 1.7, -5.2],
  rear34: [-7.2, 2.1, 5.3],
  top: [0.01, 9.5, 0],
  wheel: [1.9, 0.5, 2.6, 1],
  cockpit: [-0.45, 1.2, -0.37, 2],
};
function view(name: string): void {
  const v = VIEWS[name];
  if (!v) return;
  camera.position.set(v[0], v[1], v[2]);
  if (v[3] === 1) controls.target.set(1.49, 0.34, 0.8);
  else if (v[3] === 2) controls.target.set(1.5, 0.9, -0.37);
  else controls.target.set(0, 0.6, 0);
  controls.update();
}

const ui = document.getElementById('ui')!;
const btn = (label: string, fn: (b: HTMLButtonElement) => void) => {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = () => fn(b);
  ui.appendChild(b);
  return b;
};
for (const k of Object.keys(VIEWS)) btn(k, () => view(k));
const toggles = { head: false, high: false, brake: false, reverse: false };
btn('phares', (b) => { toggles.head = !toggles.head; car.setHeadlights(toggles.head); b.classList.toggle('on', toggles.head); });
btn('route', (b) => { toggles.high = !toggles.high; car.setHighBeam(toggles.high); b.classList.toggle('on', toggles.high); });
btn('stop', (b) => { toggles.brake = !toggles.brake; car.setBrakeLights(toggles.brake); b.classList.toggle('on', toggles.brake); });
btn('recul', (b) => { toggles.reverse = !toggles.reverse; car.setReverseLights(toggles.reverse); b.classList.toggle('on', toggles.reverse); });
let turn: TurnSignal = null;
btn('clignotant', () => { turn = turn === null ? 'left' : turn === 'left' ? 'right' : turn === 'right' ? 'hazard' : null; car.setTurnSignal(turn); });
let speed = 0;
btn('rouler', (b) => { speed = speed ? 0 : 6; b.classList.toggle('on', !!speed); });
let steer = 0;
btn('braquer', () => { steer = steer ? 0 : 0.45; car.setSteer(steer); });

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let last = performance.now();
let running = true;
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  controls.update();
  car.update(dt, speed);
  renderer.render(scene, camera);
  if (running) requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

(window as unknown as { garage: unknown }).garage = {
  car, scene, camera, renderer, view,
  /** Arrête la boucle et rend une seule image (captures). */
  still(name?: string) { running = false; if (name) view(name); controls.update(); renderer.render(scene, camera); },
};
