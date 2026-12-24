/**
 * Pixels Racing — simulation de conduite, mode 1 joueur.
 * Boucle : commandes → physique (1000 Hz) → retour de force, son → rendu.
 */
import { Sound } from './audio/sound';
import { WheelFfb } from './input/ffb';
import { Controls, isWheelPad, pads } from './input/controls';
import { TouchControls, type TouchShow, type TouchSteer } from './input/touch';
import { RPM } from './physics/math';
import { TEMPETE } from './physics/tempete';
import { SURFACES } from './physics/ground';
import { NO_INPUT, Vehicle, type DriverInput, type GearboxMode } from './physics/vehicle';
import { CarView } from './render/carView';
import type { FfbTuning } from './input/ffbSignal';
import { CAMERA_MODES, CAMERA_NAMES, GameScene, type Ambiance, type Quality } from './render/scene';
import { buildTrack } from './render/trackView';
import { Circuit, VAL_DORAGE } from './track/circuit';
import { calibrate } from './ui/calibrate';
import { Hud } from './ui/hud';
import { formatTime, loadBest, loadSettings, saveBest, saveSettings, type Settings } from './ui/settings';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const settings: Settings = loadSettings();
const circuit = new Circuit(VAL_DORAGE);
const scene = new GameScene($<HTMLCanvasElement>('view'), { quality: settings.quality, ambiance: settings.ambiance, resolution: settings.resolution / 100, cockpitFov: settings.fov });
const track = buildTrack(circuit, Math.min(8, scene.renderer.capabilities.getMaxAnisotropy()));
scene.scene.add(track.group);
const car = new Vehicle(TEMPETE, circuit.ground);
car.assists = settings.assists;
const view = new CarView(car);
scene.scene.add(view.group);
// Reflets pris au-dessus de la grille, sans la voiture ni l'herbe 3D.
scene.dynamic.add(view.group).add(track.tufts.group);
scene.probe.set(circuit.samples[0].x, circuit.samples[0].y + 2.2, circuit.samples[0].z);
scene.setAmbiance(settings.ambiance);
const controls = new Controls();
controls.wheel = settings.wheel;
controls.carLockDeg = TEMPETE.steering.lockDeg;
const touch = new TouchControls($('touch'), settings.touch);
controls.touch = touch;
const ffb = new WheelFfb();
ffb.range = TEMPETE.steering.lockDeg;
ffb.signal.tuning = settings.ffb;
ffb.invert = settings.ffbInvert;
void ffb.resume();
const sound = new Sound();
sound.setVolume(settings.volume / 100);
const hud = new Hud(circuit);

type State = 'menu' | 'drive' | 'pause';
let state: State = 'menu';
let headlights = settings.ambiance !== 'afternoon';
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
  if (touch.wanted && innerHeight > innerWidth && !document.fullscreenElement) {
    // En portrait : le verrouillage à l'horizontale est asynchrone, on attend qu'il ait agi.
    void enterMobile().then(() => {
      if (innerHeight <= innerWidth) return launch();
      $('rotate').hidden = false;
      const turned = () => {
        if (innerHeight > innerWidth) return;
        removeEventListener('resize', turned);
        launch();
      };
      addEventListener('resize', turned);
    });
    return;
  }
  void enterMobile();
  launch();
}
function launch(): void {
  if (state === 'menu') toGrid();
  state = 'drive';
  showScreen(null);
  hud.show(true);
  hud.camera(CAMERA_NAMES[scene.mode]);
  syncTouch();
}
function pause(): void {
  if (state !== 'drive') return;
  state = 'pause';
  showScreen('pause');
  ffb.stop();
  sound.suspend();
  syncTouch();
}
let askedFfb = false;
$('play').onclick = async () => {
  // Premier départ avec un volant : on propose tout de suite de connecter le retour de force.
  if (!askedFfb && settings.wheel.enabled && WheelFfb.supported && !ffb.connected && pads().some(isWheelPad)) {
    askedFfb = true;
    await ffb.connect();
    if (ffb.connected && !settings.ffbChecked) await detectSense();
  }
  startDriving();
};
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
  syncTouch();
};
document.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((b) =>
  b.addEventListener('click', () => {
    returnTo = state === 'pause' ? 'pause' : 'menu';
    showScreen(b.dataset.open!);
    syncSettings();
  }),
);
document.querySelectorAll<HTMLButtonElement>('[data-close]').forEach((b) => b.addEventListener('click', () => showScreen(returnTo)));

// --- Écran tactile --------------------------------------------------------------------------------
/** Affiche ou cache les commandes à l'écran selon l'appareil, l'état du jeu et les réglages. */
function syncTouch(): void {
  const on = touch.wanted;
  const portrait = on && innerHeight > innerWidth;
  document.body.classList.toggle('touch', on);
  if (!portrait) $('rotate').hidden = true;
  if (portrait && state === 'drive') return pause();
  const live = on && state === 'drive';
  if (!live && !$('touch').hidden) touch.release();
  $('touch').hidden = !live;
  const a = settings.assists;
  $('tSteer').hidden = settings.touch.steer !== 'wheel';
  $('tArrows').hidden = settings.touch.steer !== 'arrows';
  $('tGears').hidden = a.gearbox === 'auto';
  $('tClutch').hidden = a.gearbox !== 'manual' || a.autoClutch;
}
/** Plein écran à l'horizontale et écran maintenu allumé (là où le navigateur le permet). */
async function enterMobile(): Promise<void> {
  if (!touch.wanted) return;
  if (settings.touch.steer === 'tilt') void checkTilt();
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape');
  } catch {
    /* iPhone : pas de plein écran, le jeu marche dans la page */
  }
  try {
    await navigator.wakeLock?.request('screen');
  } catch {
    /* économie d'énergie : tant pis */
  }
}
async function checkTilt(): Promise<void> {
  const ok = await touch.enableTilt();
  $('touchNote').textContent = ok ? 'Tiens le téléphone comme un volant : à plat de gauche à droite = tout droit.' : "Ce téléphone ne donne pas accès à l'inclinaison : choisis le volant ou les flèches.";
}
for (const e of ['resize', 'pointerdown', 'keydown', 'gamepadconnected']) addEventListener(e, () => syncTouch());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});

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
  for (const [k, v] of Object.entries(settings.ffb)) set(`ff-${k}`, Math.round(v * 100));
  set('touchShow', settings.touch.show);
  set('touchSteer', settings.touch.steer);
  set('touchLock', settings.touch.lock);
  set('ffbInvert', settings.ffbInvert);
  set('fov', settings.fov);
  set('resolution', settings.resolution);
  set('quality', settings.quality);
  set('ambiance', settings.ambiance);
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
  for (const [k, v] of Object.entries(settings.ffb)) o(`ff-${k}`, `${Math.round(v * 100)} %`);
  o('touchLock', settings.touch.steer === 'tilt' ? `${Math.round(settings.touch.lock / 4)}° d'inclinaison` : `${settings.touch.lock}°`);
  o('fov', `${settings.fov}°`);
  o('resolution', `${settings.resolution} %`);
  o('volume', `${settings.volume} %`);
}
document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-s]').forEach((el) =>
  el.addEventListener('input', () => {
    const k = el.dataset.s!;
    const v = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el.value;
    const a = settings.assists;
    if (k.startsWith('ff-')) settings.ffb[k.slice(3) as keyof FfbTuning] = Number(v) / 100;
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
      case 'touchShow':
        settings.touch.show = v as TouchShow;
        break;
      case 'touchSteer':
        settings.touch.steer = v as TouchSteer;
        $('touchNote').textContent = '';
        if (v === 'tilt') void checkTilt();
        break;
      case 'touchLock':
        settings.touch.lock = Number(v);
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
      case 'quality':
        settings.quality = v as Quality;
        scene.setQuality(settings.quality);
        break;
      case 'ambiance':
        settings.ambiance = v as Ambiance;
        scene.setAmbiance(settings.ambiance);
        headlights = settings.ambiance !== 'afternoon';
        break;
      case 'volume':
        settings.volume = Number(v);
        sound.setVolume(settings.volume / 100);
        break;
    }
    car.assists = settings.assists;
    saveSettings(settings);
    outputs();
    syncTouch();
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
/** Cherche de quel côté pousse le moteur (volant lâché une seconde) et retient le réglage. */
async function detectSense(): Promise<void> {
  const el = $('notice');
  el.hidden = false;
  el.textContent = $('ffbState').textContent = 'Lâche le volant une seconde : il va bouger un peu, le jeu vérifie le sens du moteur.';
  await new Promise((r) => setTimeout(r, 1200));
  const msg = await ffb.detect(() => {
    controls.read(0.02, 0, 1, 1, 0);
    return controls.wheelDeg;
  });
  settings.ffbInvert = ffb.invert;
  settings.ffbChecked = !msg.startsWith('Le volant');
  saveSettings(settings);
  syncSettings();
  wheelNotice();
  $('ffbState').textContent = msg;
}
document.querySelector('[data-a=ffbTest]')!.addEventListener('click', () => void detectSense());

ffb.onChange = () => {
  controls.hardwareRange = ffb.connected ? ffb.range : null;
  syncSettings();
  wheelNotice();
};

/** Sans connexion WebHID, c'est le ressort de Logitech qui recentre le volant : on le dit. */
function wheelNotice(): void {
  const wheel = settings.wheel.enabled && pads().some(isWheelPad);
  const el = $('notice');
  el.hidden = !wheel || ffb.connected;
  el.textContent = WheelFfb.supported
    ? 'Retour de force non connecté : ton volant est recentré par son ressort interne. Réglages → Connecter le retour de force.'
    : 'Ce navigateur ne pilote pas le retour de force : ton volant garde son ressort interne. Utilise Chrome ou Edge sur ordinateur.';
}

function deviceHint(): void {
  const w = pads().find(isWheelPad);
  const p = pads().find((x) => !isWheelPad(x));
  $('deviceHint').textContent = w
    ? `Volant détecté : ${w.id.replace(/\(.*?\)/g, '').trim()}`
    : p
      ? `Manette détectée : ${p.id.replace(/\(.*?\)/g, '').trim()}`
      : touch.wanted
        ? 'Volant et pédales tactiles prêts. Joue à l’horizontale.'
        : 'Branche ton volant (G29) ou une manette, ou joue au clavier.';
  wheelNotice();
}
addEventListener('gamepadconnected', deviceHint);
addEventListener('gamepaddisconnected', deviceHint);
deviceHint();
addEventListener('blur', pause);
addEventListener('pagehide', () => ffb.stop());

// --- Boucle ------------------------------------------------------------------------------------------
// Simulation et affichage sont séparés. `tick` lit le volant, avance la physique (pas fixes de
// 1 ms) et envoie la force ; un minuteur l'appelle toutes les 4 ms (250 Hz), et chaque image
// aussi, juste avant de dessiner. Une image lente ne change donc ni la physique ni la force.
toGrid();
let simTime = performance.now();
let lastFrame = simTime;
let menuAngle = 0;
let nearSample = -1;
let impactPeak = 0;
let lastInput: DriverInput = NO_INPUT;
/** Mesure de la cadence réelle de la boucle de force (Hz). */
const rate = { ticks: 0, since: simTime, hz: 0 };

function tick(): void {
  const now = performance.now();
  let dt = (now - simTime) / 1000;
  if (dt < 0.0015) return;
  simTime = now;
  // Onglet ralenti ou blocage : on perd du temps de jeu plutôt que d'emballer la physique.
  dt = Math.min(dt, 0.1);
  if (state !== 'drive') {
    if (state === 'menu') car.update(dt, NO_INPUT);
    return;
  }
  const { input, actions } = controls.read(dt, car.speed, TEMPETE.steering.maxAngle, TEMPETE.wheelbase, car.steerInput);
  lastInput = input;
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
  for (const i of car.impacts) impactPeak = Math.max(impactPeak, i.power);
  if (controls.usingWheel) ffb.update(car.steerTorque, (controls.wheelVel * Math.PI) / 180, car.speed, dt);
  // Volant débranché ou désactivé en pleine conduite : jamais de force oubliée.
  else if (ffb.driving) ffb.stop();
  rate.ticks++;
  if (now - rate.since > 1000) {
    rate.hz = (rate.ticks * 1000) / (now - rate.since);
    rate.ticks = 0;
    rate.since = now;
  }
}
setInterval(tick, 4);
syncTouch();

function frame(now: number): void {
  requestAnimationFrame(frame);
  tick();
  const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  if (state === 'drive') {
    const e = car.engine;
    ffb.setLeds((e.rpm - 5000) / (TEMPETE.engine.redline - 5000), e.rpm > TEMPETE.engine.redline - 100);
    let slide = 0, rough = 0, kerb = false;
    for (const w of car.wheels) {
      slide += w.slideSpeed;
      if (!w.contact) continue;
      if (w.front) rough = Math.max(rough, SURFACES[w.surface].rough);
      kerb ||= w.surface === 1;
    }
    sound.update({
      rpm: e.rpm,
      load: car.throttleOut,
      boost: e.boost,
      running: e.running || e.omega * RPM > 300,
      speed: car.vel.length(),
      slide,
      rough,
      kerb,
      scrape: car.scrape,
      impact: impactPeak,
      grind: car.grinding,
      limiter: e.limiting,
    });
    impactPeak = 0;
    hud.update(
      dt,
      car,
      { n: Math.max(1, lap.n), cur: lap.running ? lap.t : 0, last: lap.last, best: lap.best, delta: lap.delta() },
      { throttle: lastInput.throttle, brake: lastInput.brake, clutch: lastInput.clutch, steer: car.steerInput, ffb: ffb.force, clip: ffb.signal.clipping },
    );
    $('tStart').hidden = e.running;
    view.update(dt, { headlights });
    scene.updateCamera(car, dt);
  } else if (state === 'menu') {
    // Menu : la voiture attend sur la grille, la caméra tourne autour.
    view.update(dt, { headlights });
    menuAngle += dt * 0.15;
    const o = car.modelOrigin();
    const cam = scene.camera;
    cam.position.set(o.x + Math.cos(menuAngle) * 6.2, o.y + 1.5, o.z + Math.sin(menuAngle) * 5.4);
    cam.up.set(0, 1, 0);
    cam.lookAt(o.x, o.y + 0.7, o.z);
    cam.fov = 45;
    cam.updateProjectionMatrix();
    scene.follow(car);
  }
  track.tufts.range = scene.tuftRange;
  nearSample = circuit.nearest(car.pos.x, car.pos.z, nearSample);
  // Voiture replacée ailleurs (retour à la grille) : recherche complète.
  const near = circuit.samples[nearSample];
  if (Math.hypot(near.x - car.pos.x, near.z - car.pos.z) > 60) nearSample = circuit.nearest(car.pos.x, car.pos.z);
  track.tufts.update(nearSample);
  scene.render(dt);
}
requestAnimationFrame(frame);

// Accès de débogage depuis la console du navigateur (et pour les captures automatiques).
(window as unknown as { pixelsRacing: object }).pixelsRacing = { car, circuit, lap, scene, settings, ffb, controls, view, rate, track, touch };
