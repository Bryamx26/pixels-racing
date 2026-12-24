import * as THREE from 'three';
import { CAR_LENGTH, CAR_WIDTH } from '../../shared/constants';
import { CARS } from '../../shared/cars/roster';
import { lerp } from '../../shared/math';
import type { RaceEvent, RaceState, Racer } from '../../shared/race/race';
import { nearestSample, wrapIdx, type Track } from '../../shared/track/track';
import { fxPrefs } from '../render/speedFx';
import { CAR_SCALE_3D, makeCar, type CarRig } from './carModel';
import { buildTrackScene, type TrackScene } from './trackScene';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/** Quantité de détails : réduite sur mobile (ombres plus petites, moins de pixels). */
const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  s0: number;
  s1: number;
  c: THREE.Color;
  /** Monte (fumée, poussière) ou retombe (étincelles). */
  g: number;
}

/** Ensemble de petites formes à facettes réutilisées (poussière, fumée, étincelles). */
class ParticlePool {
  mesh: THREE.InstancedMesh;
  list: Particle[] = [];
  private o = new THREE.Object3D();
  constructor(
    private max: number,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
  ) {
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color());
  }
  add(p: Particle): void {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push(p);
  }
  update(dt: number): void {
    const o = this.o;
    let k = 0;
    this.list = this.list.filter((p) => (p.life -= dt) > 0);
    for (const p of this.list) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const drag = 1 - Math.min(1, dt * 2.5);
      p.vx *= drag;
      p.vz *= drag;
      p.vy += p.g * dt;
      const u = 1 - p.life / p.max;
      o.position.set(p.x, p.y, p.z);
      o.rotation.set(p.x * 0.1, p.z * 0.1, u * 3);
      o.scale.setScalar(p.s0 + (p.s1 - p.s0) * u);
      o.updateMatrix();
      this.mesh.setMatrixAt(k, o.matrix);
      this.mesh.setColorAt(k, p.c);
      k++;
    }
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
  clear(): void {
    this.list = [];
    this.mesh.count = 0;
  }
}

/** Traces de pneus : anneau de quadrilatères posés sur la chaussée. */
class SkidMarks {
  mesh: THREE.Mesh;
  private pos: Float32Array;
  private colr: Float32Array;
  private next = 0;
  constructor(private max = 4000) {
    this.pos = new Float32Array(max * 18);
    this.colr = new Float32Array(max * 18);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.colr, 3).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }),
    );
    this.mesh.frustumCulled = false;
  }
  /** Segment de a vers b (x, hauteur, y du monde), largeur w. */
  add(ax: number, ah: number, ay: number, bx: number, bh: number, by: number, w: number, c: THREE.Color): void {
    const dx = bx - ax, dy = by - ay;
    const l = Math.hypot(dx, dy) || 1;
    const nx = (-dy / l) * (w / 2), ny = (dx / l) * (w / 2);
    const v = [
      [ax - nx, ah, ay - ny], [ax + nx, ah, ay + ny], [bx + nx, bh, by + ny],
      [ax - nx, ah, ay - ny], [bx + nx, bh, by + ny], [bx - nx, bh, by - ny],
    ];
    const o = this.next * 18;
    for (let k = 0; k < 6; k++) {
      this.pos.set(v[k], o + k * 3);
      this.colr[o + k * 3] = c.r;
      this.colr[o + k * 3 + 1] = c.g;
      this.colr[o + k * 3 + 2] = c.b;
    }
    this.next = (this.next + 1) % this.max;
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }
  clear(): void {
    this.pos.fill(0);
    this.next = 0;
    this.mesh.geometry.attributes.position.needsUpdate = true;
  }
}

interface CarView {
  rig: CarRig;
  carId: number;
  label: THREE.Sprite | null;
  shield: THREE.Mesh;
  /** Vitesse longitudinale de l'image précédente (freinage, tangage). */
  vf: number;
  pitch: number;
  roll: number;
  bob: number;
  rear: [number, number, number, number] | null;
  seen: boolean;
}

/**
 * Rendu 3D des courses (Three.js) : caméra de poursuite derrière la voiture, relief, décor
 * low poly, ombres, poussière et traces. Même interface que le rendu isométrique : la
 * simulation, le réseau et l'interface ne changent pas.
 */
export class Renderer3D {
  readonly canvas: HTMLCanvasElement;
  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(62, 1, 2, 12000);
  private sun = new THREE.DirectionalLight('#ffffff', 2.4);
  private hemi = new THREE.HemisphereLight('#ffffff', '#555555', 1.2);
  private world: TrackScene | null = null;
  private track: Track | null = null;
  private trackId = '';
  private cars = new Map<string, CarView>();
  /** Caméra : 0 poursuite, 1 capot, 2 pare-chocs (vues « simulation »). */
  camMode = 0;
  private ghostRig: CarRig | null = null;
  private ghostCar = -1;
  /** Fantôme du contre-la-montre (meilleur tour). */
  ghost: { x: number; y: number; a: number; carId: number } | null = null;
  shake = 0;
  bakeMs = 0;
  private puffs: ParticlePool;
  private sparks: ParticlePool;
  private skids = new SkidMarks();
  private pickups: THREE.Mesh[] = [];
  private oils: THREE.Mesh[] = [];
  private cam = { x: 0, y: 0, h: 0, yaw: 0, init: false, fov: 62 };
  private lastRacers: Racer[] = [];
  private tmpColor = new THREE.Color();

  static supported(): boolean {
    try {
      const c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch {
      return false;
    }
  }

  constructor(parent: HTMLElement, before: Element | null) {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'game3d';
    parent.insertBefore(this.canvas, before);
    this.gl = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: !touch, powerPreference: 'high-performance' });
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    const size = touch ? 1024 : 2048;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(size, size);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -520;
    sc.right = sc.top = 520;
    sc.near = 10;
    sc.far = 2400;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.6;
    this.scene.add(this.sun, this.sun.target, this.hemi);
    // Reflets des matériaux PBR (berline réaliste) ; le décor low poly n'en utilise pas.
    const pmrem = new THREE.PMREMGenerator(this.gl);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();
    const ico = new THREE.IcosahedronGeometry(1, 0);
    this.puffs = new ParticlePool(touch ? 380 : 700, ico, new THREE.MeshLambertMaterial({ flatShading: true, transparent: true, opacity: 0.42, depthWrite: false }));
    this.sparks = new ParticlePool(300, new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95 }));
    this.scene.add(this.puffs.mesh, this.sparks.mesh, this.skids.mesh);
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  set visible(v: boolean) {
    this.canvas.hidden = !v;
  }

  resize(): void {
    const w = innerWidth, h = innerHeight;
    this.gl.setPixelRatio(Math.min(devicePixelRatio || 1, touch ? 1.25 : 1.75));
    this.gl.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  hasTrack(id: string): boolean {
    return this.trackId === id && !!this.world;
  }

  setTrack(track: Track): void {
    const t0 = performance.now();
    if (this.world) {
      this.scene.remove(this.world.group);
      this.world.dispose();
    }
    for (const c of this.cars.values()) this.removeCar(c);
    this.cars.clear();
    this.world = buildTrackScene(track, touch ? 0.6 : 1);
    this.scene.add(this.world.group);
    this.track = track;
    this.trackId = track.def.id;
    const pal = this.world.palette;
    this.scene.background = skyTexture(pal.sky[0], pal.sky[1]);
    const span = Math.max(track.def.width, track.def.height);
    this.scene.fog = new THREE.Fog(pal.fog, 700, Math.max(3200, span * 0.75));
    this.sun.color.set(pal.sun);
    this.hemi.color.set(pal.hemiSky);
    this.hemi.groundColor.set(pal.hemiGround);
    this.sun.intensity = this.world.look === 'snow' ? 2 : 2.5;
    this.hemi.intensity = this.world.look === 'snow' ? 1.4 : 1.15;
    this.puffs.clear();
    this.sparks.clear();
    this.skids.clear();
    for (const m of [...this.pickups, ...this.oils]) this.scene.remove(m);
    this.pickups = [];
    this.oils = [];
    this.cam.init = false;
    this.bakeMs = Math.round(performance.now() - t0);
  }

  private removeCar(c: CarView): void {
    this.scene.remove(c.rig.root);
    if (c.label) {
      this.scene.remove(c.label);
      (c.label.material as THREE.SpriteMaterial).map?.dispose();
      c.label.material.dispose();
    }
  }

  // ---------- Particules ----------
  private puff(x: number, h: number, y: number, c: THREE.Color | string, s0: number, s1: number, life: number, v = 20, up = 14): void {
    this.puffs.add({
      x, y: h, z: y,
      vx: (Math.random() - 0.5) * v, vy: up * (0.5 + Math.random()), vz: (Math.random() - 0.5) * v,
      life, max: life, s0, s1, c: typeof c === 'string' ? new THREE.Color(c) : c, g: -2,
    });
  }

  private spark(x: number, h: number, y: number, c: string, n: number, speed: number, life: number, size = 1.1): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = Math.random() * speed;
      this.sparks.add({ x, y: h, z: y, vx: Math.cos(a) * s, vy: 30 + Math.random() * speed * 0.5, vz: Math.sin(a) * s, life, max: life, s0: size, s1: size * 0.3, c: new THREE.Color(c), g: -160 });
    }
  }

  private hAt(x: number, y: number, idx: number): number {
    return this.world ? this.world.heights.roadAt(x, y, idx) : 0;
  }

  private hNear(x: number, y: number): number {
    const t = this.track;
    if (!t || !this.world) return 0;
    return this.hAt(x, y, nearestSample(t, x, y));
  }

  onEvents(events: RaceEvent[]): void {
    for (const e of events) {
      if (e.type === 'wall' && e.power > 90) {
        const r = this.lastRacers.find((x) => x.id === e.id);
        if (r) this.spark(r.x, this.hAt(r.x, r.y, r.idx) + 6, r.y, Math.random() < 0.5 ? '#ffe14f' : '#ff9a2a', 5 + Math.min(12, e.power / 40), 120, 0.4);
      }
      if (e.type === 'spin') for (let k = 0; k < 8; k++) this.puff(e.x, this.hNear(e.x, e.y) + 3, e.y, '#2a2a30', 3, 9, 0.9, 40);
      if (e.type === 'pickup') {
        const h = this.hNear(e.x, e.y) + 12;
        this.spark(e.x, h, e.y, '#ffe14f', 12, 90, 0.5);
        this.spark(e.x, h, e.y, '#ffffff', 6, 70, 0.4);
      }
      if (e.type === 'bump') {
        const h = this.hNear(e.x, e.y) + 8;
        this.spark(e.x, h, e.y, '#ffd84a', 6 + Math.min(10, e.power / 30), 110, 0.4);
      }
    }
  }

  // ---------- Image ----------
  draw(state: RaceState, focusId: string | null, dt: number): void {
    const world = this.world, t = this.track;
    if (!world || !t) return;
    const hts = world.heights;
    this.lastRacers = state.racers;

    // Voitures.
    const alive = new Set<string>();
    for (const r of state.racers) {
      alive.add(r.id);
      let v = this.cars.get(r.id);
      if (!v || v.carId !== r.carId) {
        if (v) this.removeCar(v);
        v = this.newCar(r, r.id === focusId);
        this.cars.set(r.id, v);
      }
      this.poseCar(v, r, dt, r.id === focusId);
    }
    for (const [id, v] of this.cars) {
      if (!alive.has(id)) {
        this.removeCar(v);
        this.cars.delete(id);
      }
    }

    // Fantôme.
    if (this.ghost) {
      if (!this.ghostRig || this.ghostCar !== this.ghost.carId) {
        if (this.ghostRig) this.scene.remove(this.ghostRig.root);
        this.ghostRig = makeCar(this.ghost.carId, true);
        this.ghostCar = this.ghost.carId;
        this.scene.add(this.ghostRig.root);
      }
      const g = this.ghost;
      const idx = nearestSample(t, g.x, g.y);
      this.ghostRig.root.visible = true;
      this.ghostRig.root.position.set(g.x, hts.roadAt(g.x, g.y, idx) + 0.5, g.y);
      this.ghostRig.root.rotation.set(0, -g.a, 0);
    } else if (this.ghostRig) this.ghostRig.root.visible = false;

    this.drawItems(state, dt);

    // Caméra de poursuite.
    const focus = state.racers.find((r) => r.id === focusId) ?? [...state.racers].sort((p, q) => q.prog - p.prog)[0];
    if (focus) this.updateCamera(focus, dt, !!focusId && state.phase === 'countdown', !focusId);
    this.puffs.update(dt);
    this.sparks.update(dt);
    this.gl.render(this.scene, this.camera);
  }

  private newCar(r: Racer, mine: boolean): CarView {
    const rig = makeCar(r.carId);
    this.scene.add(rig.root);
    let label: THREE.Sprite | null = null;
    if (!mine && r.name) {
      label = nameSprite(r.name, CARS[r.carId]?.color ?? '#ffffff');
      this.scene.add(label);
    }
    const shield = new THREE.Mesh(
      new THREE.IcosahedronGeometry(CAR_LENGTH * 0.62, 1),
      new THREE.MeshBasicMaterial({ color: '#ffe14f', transparent: true, opacity: 0.22, wireframe: false, depthWrite: false }),
    );
    shield.scale.set(1, 0.55, 0.75);
    shield.visible = false;
    rig.root.add(shield);
    return { rig, carId: r.carId, label, shield, vf: 0, pitch: 0, roll: 0, bob: 0, rear: null, seen: false };
  }

  private poseCar(v: CarView, r: Racer, dt: number, mine: boolean): void {
    const t = this.track!, hts = this.world!.heights;
    const cos = Math.cos(r.a), sin = Math.sin(r.a);
    const h = hts.roadAt(r.x, r.y, r.idx);
    const root = v.rig.root;
    root.position.set(r.x, h + 0.4, r.y);
    root.rotation.set(0, -r.a, 0);
    // Pente de la route dans l'axe de la voiture et en travers.
    const i = wrapIdx(t, r.idx);
    const i0 = wrapIdx(t, i - 3), i1 = wrapIdx(t, i + 3);
    const slope = (hts.road[i1] - hts.road[i0]) / 48;
    const along = cos * t.txs[i] + sin * t.tys[i];
    const across = -sin * t.txs[i] + cos * t.tys[i];
    const vf = r.vx * cos + r.vy * sin;
    const acc = dt > 0 ? (vf - v.vf) / dt : 0;
    v.vf = vf;
    // Tangage (accélération / freinage) et roulis (virage), amortis comme une suspension.
    const k = 1 - Math.exp(-dt * 8);
    v.pitch = lerp(v.pitch, Math.max(-0.06, Math.min(0.06, -acc / 6000)), k);
    const lean = Math.max(-1, Math.min(1, (vf * (r.w ?? 0)) / 1050));
    v.roll = lerp(v.roll, -lean * 0.075, k);
    const body = v.rig.body;
    body.rotation.order = 'YZX';
    body.rotation.z = Math.atan(slope * along) + v.pitch;
    body.rotation.x = Math.atan(slope * across) * 0.6 + v.roll;
    // Petites secousses hors de la route et sur la terre.
    const speed = Math.hypot(r.vx, r.vy);
    const rough = r.offroad ? 1 : this.world!.look === 'forest' ? 0.35 : this.world!.look === 'snow' ? 0.25 : 0.05;
    v.bob = lerp(v.bob, (Math.random() - 0.5) * rough * Math.min(1, speed / 200) * 1.6, 0.5);
    body.position.y = v.bob;
    // Roues : rotation et braquage.
    // Simulation : vrai angle des roues ; arcade : déduit de la rotation de la voiture.
    const steer = r.sim
      ? Math.max(-0.95, Math.min(0.95, r.sim.delta))
      : Math.max(-0.55, Math.min(0.55, Math.atan((30 * (r.w ?? 0)) / Math.max(40, Math.abs(vf)))));
    const braking = acc < -150 || !!r.drift;
    if (v.rig.drive) v.rig.drive(dt, vf, steer, braking);
    for (const w of v.rig.wheels) {
      w.spin.rotation.y += (vf * dt) / (v.rig.wheelR * CAR_SCALE_3D);
      if (w.front) w.steer.rotation.z = -steer;
    }
    v.rig.brake.color.set(braking ? '#ff2a2a' : '#7a0d12');
    v.shield.visible = r.shield > 0 && (r.shield > 90 || Math.floor(r.shield / 6) % 2 === 1);
    if (v.label) {
      v.label.position.set(r.x, h + 34, r.y);
    }
    this.carEffects(v, r, h, dt, mine);
  }

  /** Poussière, fumée, flammes du turbo et traces. */
  private carEffects(v: CarView, r: Racer, h: number, dt: number, mine: boolean): void {
    const look = this.world!.look;
    const cos = Math.cos(r.a), sin = Math.sin(r.a);
    const slip = Math.abs(-r.vx * sin + r.vy * cos);
    const speed = Math.hypot(r.vx, r.vy);
    const bx = r.x - cos * CAR_LENGTH * 0.32, by = r.y - sin * CAR_LENGTH * 0.32;
    const ox = -sin * CAR_WIDTH * 0.36, oy = cos * CAR_WIDTH * 0.36;
    const rear: [number, number, number, number] = [bx + ox, by + oy, bx - ox, by - oy];
    const prev = v.rear;
    v.rear = rear;
    const rate = Math.min(1, dt * 60);
    const dirt = look === 'forest' || look === 'snow';
    const dust = this.world!.palette.dust;
    // Nuage de poussière (terre) ou gerbe de neige soulevée par les roues arrière.
    if ((dirt || r.offroad) && speed > 50) {
      const n = rate * Math.min(1.6, speed / 220 + slip / 200) * (mine ? 1 : 0.5);
      const c = r.offroad && !dirt ? '#8f8a5c' : dust;
      for (let q = 0; q < 2; q++) {
        if (Math.random() > n) continue;
        const side = q ? 0 : 2;
        this.puff(rear[side] - cos * 4, h + 2, rear[side + 1] - sin * 4, this.tmpColor.set(c).clone().offsetHSL(0, 0, (Math.random() - 0.5) * 0.1), 1.6, 7 + slip / 30, 0.7 + Math.random() * 0.5, 26, 9);
      }
    }
    const skidding = !r.offroad && (slip > 70 || r.drift);
    if (skidding && !dirt) {
      const puff = Math.min(1, (slip - 50) / 150) + (r.drift ? 0.4 : 0);
      if (Math.random() < puff * rate) {
        this.puff(rear[0], h + 2, rear[1], '#ececf2', 1.6, 7, 0.8, 16, 10);
        this.puff(rear[2], h + 2, rear[3], '#e2e2e8', 1.6, 6.5, 0.7, 16, 10);
      }
    }
    if (r.boostTicks > 0) {
      for (let q = 0; q < 2; q++) {
        this.sparks.add({
          x: r.x - cos * CAR_LENGTH * 0.5, y: h + 5, z: r.y - sin * CAR_LENGTH * 0.5,
          vx: -cos * 120 + r.vx * 0.6 + (Math.random() - 0.5) * 20, vy: Math.random() * 10, vz: -sin * 120 + r.vy * 0.6 + (Math.random() - 0.5) * 20,
          life: 0.18, max: 0.18, s0: 2.6, s1: 0.6, c: new THREE.Color(Math.random() < 0.5 ? '#ffe14f' : '#4fc3ff'), g: 0,
        });
      }
    }
    if (r.damage > 0.45 && Math.random() < r.damage * 0.5 * rate) {
      this.puff(r.x + cos * CAR_LENGTH * 0.3, h + 12, r.y + sin * CAR_LENGTH * 0.3, r.damage > 0.8 ? '#3b3b40' : '#9a9aa4', 2, 8, 1.2, 10, 20);
    }
    if ((r.draft ?? 0) > 0.15 && fxPrefs.on && Math.random() < r.draft * rate) {
      const side = (Math.random() - 0.5) * CAR_WIDTH * 1.6;
      this.sparks.add({
        x: r.x + cos * CAR_LENGTH * 0.5 - sin * side, y: h + 4 + Math.random() * 12, z: r.y + sin * CAR_LENGTH * 0.5 + cos * side,
        vx: -cos * 220 + r.vx * 0.2, vy: 0, vz: -sin * 220 + r.vy * 0.2, life: 0.18, max: 0.18, s0: 0.8, s1: 0.4, c: new THREE.Color('#ffffff'), g: 0,
      });
    }
    // Traces : sur la terre et la neige à chaque passage, sur l'asphalte en glisse.
    if (!prev || Math.hypot(prev[0] - rear[0], prev[1] - rear[1]) > 30) return;
    if (Math.hypot(prev[0] - rear[0], prev[1] - rear[1]) < 3) {
      v.rear = prev;
      return;
    }
    const marks = skidding || (dirt && speed > 40) || r.offroad;
    if (!marks) return;
    let c: THREE.Color;
    if (look === 'snow') c = this.tmpColor.set(skidding ? '#8e9aa8' : '#aab4c0');
    else if (look === 'forest' || r.offroad) c = this.tmpColor.set(skidding ? '#6e4424' : '#8a5a32');
    else c = this.tmpColor.set('#18181c');
    const hh = h + 0.9;
    this.skids.add(prev[0], hh, prev[1], rear[0], hh, rear[1], 3.2, c);
    this.skids.add(prev[2], hh, prev[3], rear[2], hh, rear[3], 3.2, c);
  }

  private drawItems(state: RaceState, dt: number): void {
    const now = performance.now() / 1000;
    const pk = (state.pickups ?? []).filter((p) => !p.respawn);
    while (this.pickups.length < pk.length) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(13, 13, 13), itemBoxMat());
      m.castShadow = true;
      this.scene.add(m);
      this.pickups.push(m);
    }
    this.pickups.forEach((m, k) => {
      const p = pk[k];
      m.visible = !!p;
      if (!p) return;
      m.position.set(p.x, this.hNear(p.x, p.y) + 12 + Math.sin(now * 3 + p.x) * 2.5, p.y);
      m.rotation.set(0.5, now * 1.6 + p.x, 0.3);
    });
    const oils = state.oils ?? [];
    while (this.oils.length < oils.length) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(20, 9), new THREE.MeshLambertMaterial({ color: '#0d0d12', polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
      m.rotation.x = -Math.PI / 2;
      m.scale.set(1, 0.75, 1);
      this.scene.add(m);
      this.oils.push(m);
    }
    this.oils.forEach((m, k) => {
      const o = oils[k];
      m.visible = !!o;
      if (o) m.position.set(o.x, this.hNear(o.x, o.y) + 1, o.y);
    });
    void dt;
  }

  /**
   * Vues embarquées : sur le capot ou au ras du pare-chocs. La caméra est fixée à la voiture
   * (elle suit le nez, pas la trajectoire) et bouge avec la caisse : tangage, roulis, secousses.
   */
  private bonnetCamera(focus: Racer, dt: number): void {
    const hts = this.world!.heights;
    const v = this.cars.get(focus.id);
    const cos = Math.cos(focus.a), sin = Math.sin(focus.a);
    const hood = this.camMode === 1;
    const fwd = hood ? 9 : 27;
    const up = hood ? 12.5 : 5.2;
    const fh = hts.roadAt(focus.x, focus.y, focus.idx);
    const bob = (v?.bob ?? 0) * (hood ? 0.6 : 1);
    let cx = focus.x + cos * fwd, cy = focus.y + sin * fwd, ch = fh + up + bob;
    if (this.shake > 0) {
      cx += (Math.random() - 0.5) * this.shake * 0.4;
      cy += (Math.random() - 0.5) * this.shake * 0.4;
      ch += (Math.random() - 0.5) * this.shake * 0.5;
      this.shake = Math.max(0, this.shake - dt * 30);
    }
    const ahead = 120;
    const ax = focus.x + cos * (fwd + ahead), ay = focus.y + sin * (fwd + ahead);
    const ah = hts.roadAt(ax, ay, focus.idx + 15);
    // Tangage au freinage / à l'accélération, roulis en virage.
    const pitch = (v?.pitch ?? 0) * 1.4, roll = (v?.roll ?? 0) * 0.8;
    this.camera.position.set(cx, ch, cy);
    this.camera.up.set(-sin * roll, 1, cos * roll).normalize();
    this.camera.lookAt(ax, Math.max(ah, fh) + up * 0.75 - Math.tan(pitch) * ahead, ay);
    this.camera.up.set(0, 1, 0);
    const speed = Math.hypot(focus.vx, focus.vy);
    const fov = (hood ? 64 : 68) + (fxPrefs.on ? Math.min(1, speed / 600) * 6 : 0);
    const c = this.cam;
    c.fov = lerp(c.fov, fov, 1 - Math.exp(-dt * 3));
    if (Math.abs(this.camera.fov - c.fov) > 0.01) {
      this.camera.fov = c.fov;
      this.camera.updateProjectionMatrix();
    }
    // La caméra de poursuite repartira derrière la voiture.
    c.init = false;
    const sx = focus.x + cos * 160, sy = focus.y + sin * 160;
    this.sun.position.set(sx - 500, fh + 900, sy - 380);
    this.sun.target.position.set(sx, fh, sy);
  }

  /** Angle de la caméra « télé » des menus (tourne lentement autour du peloton). */
  private orbit = 0;

  private updateCamera(focus: Racer, dt: number, countdown: boolean, cinematic = false): void {
    const hts = this.world!.heights;
    if (cinematic) {
      this.orbit += dt * 0.12;
      const fh = hts.roadAt(focus.x, focus.y, focus.idx);
      const c = this.cam;
      if (!c.init) Object.assign(c, { x: focus.x, y: focus.y, h: fh, init: true });
      const k = 1 - Math.exp(-dt * 3);
      c.x = lerp(c.x, focus.x, k);
      c.y = lerp(c.y, focus.y, k);
      c.h = lerp(c.h, fh, k);
      const a = focus.a + Math.PI * 0.75 + Math.sin(this.orbit) * 0.9;
      const cx = c.x + Math.cos(a) * 150, cy = c.y + Math.sin(a) * 150;
      const ch = Math.max(c.h + 46, hts.ground(cx, cy) + 20);
      this.camera.position.set(cx, ch, cy);
      this.camera.lookAt(c.x, c.h + 8, c.y);
      if (this.camera.fov !== 55) {
        this.camera.fov = 55;
        this.camera.updateProjectionMatrix();
      }
      this.sun.position.set(c.x - 500, fh + 900, c.y - 380);
      this.sun.target.position.set(c.x, fh, c.y);
      return;
    }
    if (this.camMode > 0) {
      this.bonnetCamera(focus, dt);
      return;
    }
    const speed = Math.hypot(focus.vx, focus.vy);
    // La caméra suit la direction de la course (vitesse), pas le nez de la voiture en glisse.
    const velYaw = Math.atan2(focus.vy, focus.vx);
    const vf = focus.vx * Math.cos(focus.a) + focus.vy * Math.sin(focus.a);
    let want = speed > 40 && vf > 0 ? velYaw : focus.a;
    // Mélange : en glisse, on voit un peu la voiture de côté.
    const d = Math.atan2(Math.sin(focus.a - want), Math.cos(focus.a - want));
    want += d * 0.35;
    const c = this.cam;
    const fh = hts.roadAt(focus.x, focus.y, focus.idx);
    if (!c.init) {
      c.yaw = focus.a;
      c.init = true;
      c.x = focus.x;
      c.y = focus.y;
      c.h = fh;
    }
    const dy = Math.atan2(Math.sin(want - c.yaw), Math.cos(want - c.yaw));
    c.yaw += dy * (1 - Math.exp(-dt * (countdown ? 20 : 4.2)));
    const kp = 1 - Math.exp(-dt * 14);
    c.x = lerp(c.x, focus.x, kp);
    c.y = lerp(c.y, focus.y, kp);
    c.h = lerp(c.h, fh, 1 - Math.exp(-dt * 6));
    const dist = 92 + Math.min(1, speed / 470) * 16;
    const height = 34;
    let cx = c.x - Math.cos(c.yaw) * dist, cy = c.y - Math.sin(c.yaw) * dist;
    let ch = c.h + height;
    // Jamais sous le terrain (bosses, talus).
    const g = hts.ground(cx, cy);
    if (ch < g + 14) ch = g + 14;
    if (this.shake > 0) {
      cx += (Math.random() - 0.5) * this.shake * 1.2;
      cy += (Math.random() - 0.5) * this.shake * 1.2;
      ch += (Math.random() - 0.5) * this.shake;
      this.shake = Math.max(0, this.shake - dt * 30);
    }
    // Secousses de la route en terre à haute vitesse.
    if (fxPrefs.on && (this.world!.look === 'forest' || focus.offroad)) ch += (Math.random() - 0.5) * Math.min(1, speed / 400) * 0.8;
    this.camera.position.set(cx, ch, cy);
    this.camera.lookAt(c.x + Math.cos(c.yaw) * 40, c.h + 12, c.y + Math.sin(c.yaw) * 40);
    // Champ de vision qui s'élargit avec la vitesse et le turbo.
    const fov = 60 + (fxPrefs.on ? Math.min(1, speed / 470) * 9 + (focus.boostTicks > 0 ? 7 : 0) : 0);
    c.fov = lerp(c.fov, fov, 1 - Math.exp(-dt * 3));
    if (Math.abs(this.camera.fov - c.fov) > 0.01) {
      this.camera.fov = c.fov;
      this.camera.updateProjectionMatrix();
    }
    // Ombres cadrées autour de la voiture suivie.
    const sx = focus.x + Math.cos(c.yaw) * 160, sy = focus.y + Math.sin(c.yaw) * 160;
    this.sun.position.set(sx - 500, fh + 900, sy - 380);
    this.sun.target.position.set(sx, fh, sy);
  }
}

// ---------- Petites ressources partagées ----------
function skyTexture(top: string, bottom: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, top);
  grad.addColorStop(0.5, bottom);
  grad.addColorStop(1, bottom);
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

let boxMat: THREE.Material[] | null = null;
function itemBoxMat(): THREE.Material[] {
  if (boxMat) return boxMat;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffb21c';
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#fff3b0';
  g.lineWidth = 6;
  g.strokeRect(3, 3, 58, 58);
  g.fillStyle = '#3a1d00';
  g.font = 'bold 44px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('?', 32, 35);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshBasicMaterial({ map: tex });
  boxMat = [m, m, m, m, m, m];
  return boxMat;
}

function nameSprite(name: string, color: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 48;
  const g = c.getContext('2d')!;
  g.font = 'bold 28px "Silkscreen", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const w = Math.min(250, g.measureText(name).width + 22);
  g.fillStyle = 'rgba(10,8,20,0.6)';
  g.fillRect(128 - w / 2, 4, w, 40);
  g.fillStyle = color;
  g.fillText(name, 128, 25);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: false }));
  s.scale.set(48, 9, 1);
  return s;
}

