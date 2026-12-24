/**
 * Pixels Racing — simulation de conduite, mode 1 joueur.
 * Boucle : commandes → physique (1000 Hz) → retour de force, son → rendu.
 */
import { Sound } from './audio/sound';
import { WheelFfb } from './input/ffb';
import { Controls, isWheelPad, pads } from './input/controls';
import { RPM } from './physics/math';
import { TEMPETE } from './physics/tempete';
import { SURFACES } from './physics/ground';
import { NO_INPUT, Vehicle, type GearboxMode } from './physics/vehicle';
import { CarView } from './render/carView';
import { CAMERA_MODES, CAMERA_NAMES, GameScene } from './render/scene';
import { buildTrack } from './render/trackView';
import { Circuit, VAL_DORAGE } from './track/circuit';
import { calibrate } from './ui/calibrate';
import { Hud } from './ui/hud';
import { formatTime, loadBest, loadSettings, saveBest, saveSettings, type Settings } from './ui/settings';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const settings: Settings = loadSettings();
const circuit = new Circuit(VAL_DORAGE);
const scene = new GameScene($<HTMLCanvasElement>('view'), { shadows: settings.shadows, resolution: settings.resolution / 100, cockpitFov: settings.fov });
scene.scene.add(buildTrack(circuit));
const car = new Vehicle(TEMPETE, circuit.ground);
car.assists = settings.assists;
const view = new CarView(car);
scene.scene.add(view.group);
const controls = new Controls();
controls.wheel = settings.wheel;
controls.carLockDeg = TEMPETE.steering.lockDeg;
const ffb = new WheelFfb();
ffb.range = TEMPETE.steering.lockDeg;
ffb.strength = settings.ffbStrength / 100;
ffb.invert = settings.ffbInvert;
void ffb.resume();
const sound = new Sound();
sound.setVolume(settings.volume / 100);
const hud = new Hud(circuit);

type State = 'menu' | 'drive' | 'pause';
let state: State = 'menu';
let headlights = false;
let cameraIndex = 0;

// --- Placement --------------------------------------------------------------------------------
const N = circuit.samples.length;
const heading = (i: number) => -Math.atan2(circuit.samples[i].tz, circuit.samples[i].tx);
function toGrid(): void {
  const i = N - 6;
  const p = circuit.lateral(circuit.samples[i], -2.6);
  car.reset(p.x, p.z, heading(i));
  car.repair();
  lap.reset();
}
/** Remise en piste au plus près (touche R). */
function respawn(): void {
  const i = circuit.nearest(car.pos.x, car.pos.z, lap.idx);
  const s = circuit.samples[i];
  car.reset(s.x, s.z, heading(i));
  lap.invalid = true;
  hud.toast('Remise en piste — tour non chronométré');
}

// --- Chronométrage ------------------------------------------------------------------------------
const lap = {
  idx: -1,
  n: 0,
  t: 0,
  running: false,
  invalid: false,
  halfway: false,
  last: null as number | null,
  best: loadBest(VAL_DORAGE.name),
  trace: new Float32Array(N).fill(NaN),
  bestTrace: null as Float32Array | null,
  reset() {
    this.idx = -1;
    this.n = 0;
    this.t = 0;
    this.running = false;
    this.invalid = false;
    this.halfway = false;
    this.trace.fill(NaN);
  },
  update(dt: number) {
    const prev = this.idx;
    this.idx = circuit.nearest(car.pos.x, car.pos.z, this.idx);
    if (this.running) this.t += dt;
    if (prev < 0) return;
    if (this.idx > N * 0.45 && this.idx < N * 0.55) this.halfway = true;
    if (this.running && isNaN(this.trace[this.idx])) this.trace[this.idx] = this.t;
    // Ligne franchie vers l'avant.
    if (prev > N - 40 && this.idx < 40) {
      if (this.running && this.halfway) {
        if (!this.invalid) {
          this.last = this.t;
          if (this.best === null || this.t < this.best) {
            this.best = this.t;
            this.bestTrace = this.trace.slice();
            saveBest(VAL_DORAGE.name, this.t);
            hud.toast(`MEILLEUR TOUR ${formatTime(this.t)}`, 3);
          } else hud.toast(formatTime(this.t), 2.5);
        }
      }
      this.running = true;
      this.n++;
      this.t = 0;
      this.invalid = false;
      this.halfway = false;
      this.trace.fill(NaN);
    }
  },
  delta(): number | null {
    if (!this.running || !this.bestTrace) return null;
    const b = this.bestTrace[this.idx];
    return isNaN(b) || isNaN(this.trace[this.idx]) ? null : this.trace[this.idx] - b;
  },
};

// --- Écrans ---------------------------------------------------------------------------------------
let returnTo: string | null = null;
function showScreen(id: string | null): void {
  for (const s of ['menu', 'pause', 'settings', 'help']) $(s).hidden = s !== id;
}
function startDriving(): void {
  sound.unlock();
  if (state === 'menu') toGrid();
  state = 'drive';
  showScreen(null);
  hud.show(true);
  hud.camera(CAMERA_NAMES[scene.mode]);
}
function pause(): void {
  if (state !== 'drive') return;
  state = 'pause';
  showScreen('pause');
  sound.suspend();
}
$('play').onclick = startDriving;
$('resume').onclick = startDriving;
$('restart').onclick = () => {
  toGrid();
  startDriving();
};
$('quit').onclick = () => {
  state = 'menu';
  hud.show(false);
  showScreen('menu');
  sound.suspend();
};
document.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((b) =>
  b.addEventListener('click', () => {
    returnTo = state === 'pause' ? 'pause' : 'menu';
    showScreen(b.dataset.open!);
    syncSettings();
  }),
);
document.querySelectorAll<HTMLButtonElement>('[data-close]').forEach((b) => b.addEventListener('click', () => showScreen(returnTo)));

// --- Réglages -------------------------------------------------------------------------------------
function syncSettings(): void {
  const set = (k: string, v: string | boolean | number) => {
    const el = document.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-s="${k}"]`);
    if (!el) return;
    if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = !!v;
    else el.value = String(v);
  };
  const a = settings.assists;
  set('gearbox', a.gearbox);
  set('autoClutch', a.autoClutch);
  set('abs', a.abs);
  set('tcs', a.tcs);
  set('drive', a.drive);
  set('wheel', settings.wheel.enabled);
  set('device', settings.wheel.device);
  set('ffbStrength', settings.ffbStrength);
  set('ffbInvert', settings.ffbInvert);
  set('fov', settings.fov);
  set('resolution', settings.resolution);
  set('shadows', settings.shadows);
  set('volume', settings.volume);
  outputs();
  $('ffbState').textContent = !WheelFfb.supported
    ? 'Retour de force : Chrome ou Edge sur ordinateur requis (WebHID).'
    : ffb.connected
      ? `Connecté : ${ffb.name}`
      : 'Non connecté. Le volant marche sans, mais il est bien meilleur avec.';
}
function outputs(): void {
  const o = (k: string, t: string) => {
    const el = document.querySelector(`[data-o="${k}"]`);
    if (el) el.textContent = t;
  };
  o('device', `${settings.wheel.device}°`);
  o('ffbStrength', `${settings.ffbStrength} %`);
  o('fov', `${settings.fov}°`);
  o('resolution', `${settings.resolution} %`);
  o('volume', `${settings.volume} %`);
}
document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-s]').forEach((el) =>
  el.addEventListener('input', () => {
    const k = el.dataset.s!;
    const v = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el.value;
    const a = settings.assists;
    switch (k) {
      case 'gearbox':
        a.gearbox = v as GearboxMode;
        break;
      case 'autoClutch':
      case 'abs':
      case 'tcs':
        a[k] = !!v;
        break;
      case 'drive':
        a.drive = v as 'AWD' | 'RWD';
        break;
      case 'wheel':
        settings.wheel.enabled = !!v;
        break;
      case 'device':
        settings.wheel.device = Number(v);
        break;
      case 'ffbStrength':
        settings.ffbStrength = Number(v);
        ffb.strength = settings.ffbStrength / 100;
        break;
      case 'ffbInvert':
        settings.ffbInvert = !!v;
        ffb.invert = !!v;
        break;
      case 'fov':
        settings.fov = Number(v);
        scene.options.cockpitFov = settings.fov;
        break;
      case 'resolution':
        settings.resolution = Number(v);
        scene.options.resolution = settings.resolution / 100;
        scene.resize();
        break;
      case 'shadows':
        settings.shadows = !!v;
        scene.setShadows(!!v);
        break;
      case 'volume':
        settings.volume = Number(v);
        sound.setVolume(settings.volume / 100);
        break;
    }
    car.assists = settings.assists;
    saveSettings(settings);
    outputs();
  }),
);
document.querySelector('[data-a=calib]')!.addEventListener('click', () =>
  calibrate($('calib'), settings.wheel, () => {
    saveSettings(settings);
    syncSettings();
  }, (t) => hud.toast(t)),
);
document.querySelector('[data-a=ffb]')!.addEventListener('click', async () => {
  const err = await ffb.connect();
  if (err) $('ffbState').textContent = err;
  else syncSettings();
});
document.querySelector('[data-a=ffbTest]')!.addEventListener('click', () => ffb.test());
ffb.onChange = () => syncSettings();

function deviceHint(): void {
  const w = pads().find(isWheelPad);
  const p = pads().find((x) => !isWheelPad(x));
  $('deviceHint').textContent = w
    ? `Volant détecté : ${w.id.replace(/\(.*?\)/g, '').trim()}`
    : p
      ? `Manette détectée : ${p.id.replace(/\(.*?\)/g, '').trim()}`
      : 'Branche ton volant (G29) ou une manette, ou joue au clavier.';
}
addEventListener('gamepadconnected', deviceHint);
addEventListener('gamepaddisconnected', deviceHint);
deviceHint();
addEventListener('blur', pause);

// --- Boucle ------------------------------------------------------------------------------------------
toGrid();
let last = performance.now();
let menuAngle = 0;
function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const { input, actions } = controls.read(dt, car.speed, TEMPETE.steering.maxAngle, TEMPETE.wheelbase);
  if (state === 'drive') {
    if (actions.pause) return pause();
    if (actions.camera) {
      cameraIndex = (cameraIndex + 1) % CAMERA_MODES.length;
      scene.mode = CAMERA_MODES[cameraIndex];
      hud.camera(CAMERA_NAMES[scene.mode]);
    }
    if (actions.reset) respawn();
    if (actions.repair) {
      car.repair();
      hud.toast('Voiture réparée');
    }
    if (actions.hud) hud.toggleMin();
    if (actions.lights) headlights = !headlights;
    scene.look = actions.look;
    car.update(dt, input);
    lap.update(dt);
    // Retour de force et témoins du volant.
    const front = car.wheels.filter((w) => w.front);
    const rough = Math.max(...front.map((w) => (w.contact ? SURFACES[w.surface].rough : 0)));
    const impact = car.impacts.reduce((m, i) => Math.max(m, i.power), 0);
    if (impact > 0.05) ffb.impact(impact);
    ffb.update(
      {
        align: -car.steerTorque / 650,
        speed: Math.abs(car.speed),
        slipFront: Math.max(...front.map((w) => w.slip)),
        wheelVel: controls.wheelVel,
        wheelDeg: controls.wheelDeg,
        rough: rough * Math.min(1, Math.abs(car.speed) / 8),
        driving: true,
      },
      dt,
    );
    const e = car.engine;
    ffb.setLeds((e.rpm - 5000) / (TEMPETE.engine.redline - 5000), e.rpm > TEMPETE.engine.redline - 100);
    sound.update({
      rpm: e.rpm,
      load: car.throttleOut,
      boost: e.boost,
      running: e.running || e.omega * RPM > 300,
      speed: car.vel.length(),
      slide: car.wheels.reduce((s, w) => s + w.slideSpeed, 0),
      rough,
      kerb: car.wheels.some((w) => w.contact && w.surface === 1),
      scrape: car.scrape,
      impact,
      grind: car.grinding,
      limiter: e.limiting,
    });
    hud.update(dt, car, { n: Math.max(1, lap.n), cur: lap.running ? lap.t : 0, last: lap.last, best: lap.best, delta: lap.delta() }, { throttle: input.throttle, brake: input.brake, clutch: input.clutch, steer: input.steer });
    view.update(dt, { headlights });
    scene.updateCamera(car, dt);
  } else {
    // Menu et pause : la voiture attend sur la grille, caméra qui tourne autour.
    ffb.update({ align: 0, speed: 0, slipFront: 0, wheelVel: 0, wheelDeg: 0, rough: 0, driving: false }, dt);
    if (state === 'menu') {
      car.update(dt, NO_INPUT);
      view.update(dt, { headlights });
      menuAngle += dt * 0.15;
      const o = car.modelOrigin();
      const cam = scene.camera;
      cam.position.set(o.x + Math.cos(menuAngle) * 7.5, o.y + 1.6, o.z + Math.sin(menuAngle) * 7.5);
      cam.up.set(0, 1, 0);
      cam.lookAt(o.x, o.y + 0.7, o.z);
      cam.fov = 45;
      cam.updateProjectionMatrix();
    }
  }
  scene.render();
}
requestAnimationFrame(frame);

// Accès de débogage depuis la console du navigateur (et pour les captures automatiques).
(window as unknown as { pixelsRacing: object }).pixelsRacing = { car, circuit, lap, scene, settings };
