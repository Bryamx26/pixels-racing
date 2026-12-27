/**
 * Pixels Racing — simulation de conduite, mode 1 joueur.
 * Boucle : commandes → physique (1000 Hz) → retour de force, son → rendu.
 * Les écrans (src/ui/screens) agissent sur le jeu à travers l'objet `game`.
 */
import { applyEffects } from './render/effects';
import { SoundProbe, type Listener } from './audio/frame';
import { Sound } from './audio/sound';
import { keyLabel, wheelLabel } from './input/bindings';
import { WheelFfb } from './input/ffb';
import { Controls, isWheelPad, pads } from './input/controls';
import { TouchControls } from './input/touch';
import { carDef, type CarId } from './cars';
import { surfaceFfb } from './physics/surfaceFfb';
import type { Road } from './input/ffbEffects';
import { NO_INPUT, Vehicle, type DriverInput, type VehicleState } from './physics/vehicle';
import { CarView } from './render/carView';
import { LightShots } from './render/lightShots';
import { CAMERA_MODES, CAMERA_NAMES, GameScene, type CameraMode } from './render/scene';
import { Studio } from './render/studio';
import { buildTrack } from './render/trackView';
import { AmbientParticles } from './assets/environnement/ambiance/particules/ambient';
import { TyreEffects } from './render/tyreEffects';
import { loadRallyModel } from './vehicles/rallyHatch';
import { Circuit } from './track/circuit';
import { eventTrack, trackHash, type EventId } from './track/worlds';
import { editorScreen } from './editor/editor';
import { CoDriver } from './ui/paceNotes';
import { $ } from './ui/dom';
import type { Game, Screen } from './ui/game';
import { ForcePanel } from './ui/forcePanel';
import { Hud } from './ui/hud';
import { Nav, type ScreenId } from './ui/nav';
import { circuitsScreen } from './ui/screens/circuits';
import { controlsScreen } from './ui/screens/controls';
import { garageScreen } from './ui/screens/garage';
import { homeScreen } from './ui/screens/home';
import { modesScreen } from './ui/screens/modes';
import { pauseScreen } from './ui/screens/pause';
import { settingsScreen } from './ui/screens/settings';
import { applyTheme } from './ui/themes';
import { formatTime, loadBest, loadSettings, saveBest, saveSettings, type Settings } from './ui/settings';
import { LapTimer } from './ui/telemetry';
import { buildRacingLine, type RacingLine } from './race/racingLine';
import { Race } from './race/race';
import { RaceView } from './race/raceView';
import { GhostRecorder, loadGhost, poseGhost, saveGhost, saveRef, type GhostRun } from './race/ghost';
import { RaceHud } from './ui/raceHud';
import { raceScreen, resultsScreen } from './ui/screens/race';

const settings: Settings = loadSettings();
applyTheme(settings.theme, settings.opacity);
const RETURN = 'pixels-racing.return';
const def = carDef(settings.car);
const CAR = def.spec;
// Épreuve : circuit intégré ou monde de l'éditeur (un monde supprimé redonne Val d'Orage).
const event = eventTrack(settings.event);
if (event.missing) settings.event = 'valdorage';
const circuit = new Circuit(event.track);
const stage = { name: event.world ? `monde:${event.world.id}:${trackHash(event.world.track)}` : circuit.def.name };
/** Les records restent par circuit (un monde modifié repart de zéro) ; avec la Rafale, ils sont à part. */
const bestKey = def.id === 'tempete' ? stage.name : `${stage.name} · ${def.name}`;
const scene = new GameScene($<HTMLCanvasElement>('view'), { quality: settings.quality, ambiance: settings.ambiance, resolution: settings.resolution / 100, cockpitFov: settings.fov });
// Décor : modèles fabriqués par le code, ou fichiers modele.glb de la bibliothèque (?decor=glb).
const decorSource = new URLSearchParams(location.search).get('decor') === 'glb' ? 'glb' : 'procedural';
const track = buildTrack(circuit, Math.min(8, scene.renderer.capabilities.getMaxAnisotropy()), decorSource);
track.environment.setQuality(scene.decor);
const ambient = new AmbientParticles();
scene.scene.add(track.group);
const car = new Vehicle(CAR, circuit.ground);
if (def.id === 'rafale') await loadRallyModel();
const view = new CarView(car, def.id);
scene.cams = def.cameras;
scene.bumperX = def.bumperX;
scene.scene.add(view.group);
// Traces et projections des roues : elles suivent la simulation et disparaissent avec la piste (garage).
const effects = new TyreEffects(car, track.textures, def.tyreWidth, def.length, scene.effects, (x, z) => {
  if (circuit.def.rally) return 0;
  const s = circuit.samples[circuit.nearest(x, z, nearSample)];
  return Math.max(0, Math.min(1, (Math.abs((x - s.x) * s.rx + (z - s.z) * s.rz) - s.hw + 1.5) / 1.2));
});
track.group.add(effects.group);
scene.dynamic.add(effects.group);
// Reflets pris au-dessus de la grille, sans la voiture ni l'herbe 3D.
scene.dynamic.add(view.group).add(track.tufts.group);
scene.probe.set(circuit.samples[0].x, circuit.samples[0].y + 2.2, circuit.samples[0].z);
// Le décor proche de la grille figure dans les reflets.
track.environment.prime(scene.probe);
// Air du cadre d'ambiance (forêt, montagne, neige, campagne, collines) : brume, voile, nuages.
scene.air = track.setting.air;
{
  // Nappe de brume posée au fond des vallées de l'épreuve ; poussière du pays (terre, neige).
  const ys = circuit.samples.map((s) => s.y).sort((a, b) => a - b);
  scene.atmosphere.floor = ys[Math.floor(ys.length * 0.1)] - 4;
  const count = { terre: 0, neige: 0 } as Record<string, number>;
  for (const b of track.biomes) count[b] = (count[b] ?? 0) + 1;
  const n = track.biomes.length || 1;
  if (count.neige > n * 0.4) scene.dust = [0.78, 0.83, 0.9, 0.35];
  else if (count.terre > n * 0.4) scene.dust = [0.42, 0.34, 0.24, 0.3];
}
// Interrupteurs des effets (Paramètres > Effets visuels), avant la première heure : le ciel photo en dépend.
applyEffects(scene, settings.effects);
// Les eaux du décor, candidates au miroir (surface au point posé, rayon de l'asset × échelle).
scene.setWaters(track.environment.placements.filter((p) => p.id === 'eau' || p.id === 'mare').map((p) => ({ x: p.x, y: p.y, z: p.z, r: (p.id === 'mare' ? 3.2 : 1.1) * p.scale })));
scene.beams = view.beams;
scene.setAmbiance(settings.ambiance);
{
  // Préparation : un exemplaire de chaque objet du décor, dessiné une fois avec la scène, fait
  // compiler tous les shaders maintenant plutôt qu'en course (sur téléphone, un shader neuf
  // bloque l'image plusieurs dixièmes de seconde).
  const warm = track.environment.warm(scene.probe);
  scene.warmShaders(warm.group);
  warm.dispose();
}
const controls = new Controls();
controls.carLockDeg = CAR.steering.lockDeg;
const touch = new TouchControls($('touch'), settings.touch);
controls.touch = touch;
const ffb = new WheelFfb();
ffb.range = CAR.steering.lockDeg;
void ffb.resume();
const sound = new Sound(def.sound);
// Le son suit chaque pas de physique (lecture seule), après les traces de pneus.
const soundProbe = new SoundProbe(car);
{
  const before = car.onStep;
  car.onStep = (dt) => {
    before?.(dt);
    soundProbe.step(dt);
    // Course : les voitures IA avancent au même pas de 1 ms que celle du joueur.
    race?.step(dt);
  };
}
const LISTENERS: Record<CameraMode, Listener> = { chase: 'exterior', far: 'far', cockpit: 'cockpit', hood: 'front', bumper: 'front' };
const hud = new Hud(circuit, CAR.engine.redline, CAR.gearbox.gears.length);
const forces = new ForcePanel();
const nav = new Nav();
const shots = new LightShots(scene, car, view, circuit);

// --- Copilote (spéciales de rallye) -------------------------------------------------------------
let noteTimer = 0;
const coDriver = circuit.def.rally
  ? new CoDriver(circuit, (text) => {
      const el = $('paceNote');
      el.textContent = text;
      el.hidden = false;
      noteTimer = 2.6;
    })
  : null;

type State = 'menu' | 'drive' | 'pause' | 'cool';
let state: State = 'menu';
let headlights = settings.ambiance !== 'afternoon';
let cameraIndex = 0;

/** Pousse les réglages vers la simulation, les commandes, l'image et le son. */
function apply(): void {
  car.assists = settings.assists;
  controls.wheel = settings.wheel;
  controls.pedals = settings.pedals;
  controls.bindings = settings.bindings;
  controls.sensitivity = settings.sensitivity;
  ffb.signal.tuning = settings.ffb;
  ffb.invert = settings.ffbInvert;
  forces.show(settings.showForces);
  scene.options.cockpitFov = settings.fov;
  sound.setVolume(settings.volume / 100);
  view.sedan.materials.paint.color.set(settings.paints[def.id]);
  if (coDriver) {
    coDriver.voice = settings.coDriverVoice;
    coDriver.volume = settings.volume / 100;
  }
  saveSettings(settings);
  syncTouch();
}

// --- Chronométrage ------------------------------------------------------------------------------
const N = circuit.samples.length;
const lap = new LapTimer(N);
{
  const saved = loadBest(bestKey, N);
  lap.best = saved.t;
  lap.bestLap = saved.lap;
  hud.setBest(saved.lap?.speed ?? null);
}
function timeLap(dt: number): void {
  const done = lap.update(dt, circuit.nearest(car.pos.x, car.pos.z, lap.idx), Math.abs(car.speed) * 3.6);
  if (!done) return;
  if (done.best) {
    saveBest(bestKey, lap.bestLap!);
    hud.setBest(lap.bestLap!.speed);
    hud.toast(`${circuit.def.rally ? 'Arrivée, meilleur temps' : 'Meilleur tour'}, ${formatTime(done.t)}`, 3);
  } else hud.toast(circuit.def.rally ? `Arrivée, ${formatTime(done.t)}` : formatTime(done.t), 2.5);
}

// --- Placement --------------------------------------------------------------------------------
const heading = (i: number) => -Math.atan2(circuit.samples[i].tz, circuit.samples[i].tx);
function place(i: number, side: number): void {
  const p = circuit.lateral(circuit.samples[i], side);
  car.reset(p.x, p.z, heading(i));
}
function toGrid(): void {
  // Spéciale : départ arrêté au milieu de la piste, juste avant la ligne.
  if (circuit.def.rally) place(N - 4, 0);
  else place(N - 6, -2.6);
  coDriver?.reset(0);
  car.repair();
  view.grime.wash();
  hud.clearAlert();
  lap.reset();
}
/** Accueil : la voiture attend au bord de la piste, dans une ligne droite boisée. */
function toShowcase(): void {
  // Sur un monde de l'éditeur, plus court, l'indice est ramené sur la piste.
  place((circuit.def.rally ? 120 : 1090) % N, circuit.def.rally ? 1.2 : 1.5);
  car.repair();
  view.grime.wash();
}
/** Remise en piste au plus près (touche R). */
function respawn(): void {
  const i = circuit.nearest(car.pos.x, car.pos.z, lap.idx);
  place(i, 0);
  coDriver?.reset(i);
  lap.invalid = true;
  hud.toast(lap.free ? 'Remise en piste' : 'Remise en piste, tour non compté');
}

// --- Session : départ, pause, reprise ----------------------------------------------------------------
let session: { car: VehicleState; lap: object } | null = null;

function begin(prepare: () => void): void {
  sound.unlock();
  if (touch.wanted && innerHeight > innerWidth) {
    // En portrait : le verrouillage à l'horizontale est asynchrone, on attend qu'il ait agi.
    void enterMobile().then(() => {
      if (innerHeight <= innerWidth) return launch(prepare);
      $('rotate').hidden = false;
      $('rotateBack').focus();
      const turned = () => {
        if (innerHeight > innerWidth) return;
        removeEventListener('resize', turned);
        launch(prepare);
      };
      addEventListener('resize', turned);
      // Téléphone fixé à la verticale : on peut toujours revenir au menu.
      $('rotateBack').onclick = () => {
        removeEventListener('resize', turned);
        $('rotate').hidden = true;
        $(nav.screen).focus();
      };
    });
    return;
  }
  void enterMobile();
  launch(prepare);
}
function launch(prepare: () => void): void {
  prepare();
  state = 'drive';
  controls.flush();
  controls.active = true;
  hud.redraw();
  hud.show(true);
  hud.camera(CAMERA_NAMES[scene.mode]);
  nav.go('drive');
  syncTouch();
}
function pause(): void {
  if (state !== 'drive') return;
  state = 'pause';
  session = { car: car.save(), lap: lap.save() };
  controls.active = false;
  controls.flush();
  nav.hold();
  nav.go('pause');
  hud.show(false);
  coDriver?.silence();
  $('paceNote').hidden = true;
  ffb.stop();
  sound.suspend();
  syncTouch();
}
/** Remet la voiture et le chrono comme à l'instant de la pause. */
function recall(): void {
  if (!session) return;
  car.restore(session.car);
  lap.restore(session.lap);
}

// --- Course contre l'IA (src/race) ---------------------------------------------------------------
let race: Race | null = null;
let raceView: RaceView | null = null;
let raceHud: RaceHud | null = null;
let racingLine: RacingLine | null = null;
/** Fantôme du meilleur passage du joueur (contre-la-montre) : enregistrement et relecture. */
const ghostRec = new GhostRecorder();
let ghost: { run: GhostRun; puppet: Vehicle } | null = null;
/** Temps avant l'écran des résultats, une fois la ligne franchie. */
let finishWait = -1;
const savedRefs = new Set<object>();
/** Voitures que le public suit : le joueur d'abord, puis les adversaires. */
let crowdCars: Vehicle[] = [car];

/** Prépare une course : adversaires sur la grille, tableau de bord, fantôme. */
function prepareRace(): void {
  endRace();
  racingLine ??= buildRacingLine(circuit, CAR, (car.hull.z1 - car.hull.z0) / 2);
  const cfg = { ...settings.race, seed: (settings.race.seed + 1) % 1000 };
  settings.race.seed = cfg.seed;
  race = new Race(circuit, racingLine, car, cfg, () => new Vehicle(CAR, circuit.ground));
  // Le public suit toutes les voitures en course (les quatre plus proches de la caméra).
  crowdCars = race.entrants.map((e) => e.car);
  raceView = new RaceView(race, def.id, cfg.mode);
  if (cfg.mode === 'trial') {
    const run = loadGhost(bestKey);
    if (run) {
      const puppet = new Vehicle(CAR, circuit.ground);
      raceView.add(puppet, def.id, settings.paints[def.id], null, true);
      ghost = { run, puppet };
    }
  }
  scene.scene.add(raceView.group);
  // Ni les adversaires ni leurs ombres ne figurent dans les reflets du décor.
  scene.dynamic.add(raceView.group);
  crowdCars = [car, ...race.entrants.filter((e) => !e.player).map((e) => e.car)];
  raceHud = new RaceHud(race, circuit, (t, d) => hud.toast(t, d));
  ghostRec.reset();
  finishWait = -1;
  savedRefs.clear();
  lap.free = false;
  lap.reset();
  coDriver?.reset(0);
  hud.clearAlert();
  race.placeGrid();
}
function endRace(): void {
  race?.dispose();
  if (raceView) scene.dynamic.delete(raceView.group);
  raceView?.dispose();
  crowdCars = [car];
  raceHud?.dispose();
  race = null;
  crowdCars = [car];
  raceView = null;
  raceHud = null;
  ghost = null;
}
/** Après l'arrivée : temps de référence des pilotes, fantôme, puis les résultats. */
function raceProgress(dt: number): void {
  if (!race) return;
  const trial = race.config.mode === 'trial';
  for (const e of race.entrants)
    if (e.finish !== null && !savedRefs.has(e)) {
      savedRefs.add(e);
      if (trial && e.level) saveRef(bestKey, e.level, e.finish);
      if (trial && e.player) {
        const old = loadGhost(bestKey);
        if (!old || e.finish < old.t) saveGhost(bestKey, ghostRec.finish(e.finish));
      }
    }
  if (race.player.finish === null) ghostRec.record(race.clock, car);
  else if (finishWait < 0 && state === 'drive') finishWait = 3;
  if (finishWait > 0 && (finishWait -= dt) <= 0) showResults();
}
function showResults(): void {
  state = 'cool';
  controls.active = false;
  controls.flush();
  ffb.stop();
  coDriver?.silence();
  $('paceNote').hidden = true;
  hud.show(false);
  nav.go('results');
  syncTouch();
}

let askedFfb = false;
/**
 * Premier départ avec un volant : on propose tout de suite de connecter le retour de force.
 * Faux si rien n'arrive au volant (le joueur est envoyé aux réglages).
 */
async function wheelReady(): Promise<boolean> {
  if (!askedFfb && settings.wheel.enabled && WheelFfb.supported && !ffb.connected && pads().some(isWheelPad)) {
    askedFfb = true;
    const refused = await ffb.connect();
    let trouble = refused;
    if (ffb.connected && !settings.ffbChecked) {
      const msg = await detect();
      if (!settings.ffbChecked) trouble = msg;
    }
    // Rien n'arrive au volant : on le dit avant de rouler, au lieu de partir sans force.
    if (trouble) {
      nav.go('settings');
      $('setTab1').click();
      hud.toast(`${trouble} Pour jouer sans retour de force, clique encore sur Conduire.`, 12);
      return false;
    }
  }
  return true;
}
const game: Game = {
  settings, car, circuit, lap, scene, view, shots, controls, touch, ffb, hud, nav, apply,
  light() {
    scene.setAmbiance(settings.ambiance);
    headlights = settings.ambiance !== 'afternoon';
    stale = true;
  },
  async start() {
    if (!(await wheelReady())) return;
    endRace();
    begin(() => {
      session = null;
      lap.free = settings.free;
      saveSettings(settings);
      toGrid();
    });
  },
  async startRace() {
    if (!(await wheelReady())) return;
    begin(() => {
      session = null;
      saveSettings(settings);
      prepareRace();
    });
  },
  endRace() {
    endRace();
  },
  get race() {
    return race;
  },
  resume() {
    if (session) begin(recall);
  },
  repair() {
    car.repair();
    hud.clearAlert();
    hud.toast('Voiture réparée');
    // En pause : la reprise repart de la voiture réparée, et l'image figée est redessinée.
    if (session) session.car = car.save();
    stale = true;
  },
  paused: () => session !== null,
  detect,
  testMotor: () => ffb.test(readWheel),
  def,
  change(p: { car?: CarId; event?: EventId; reload?: boolean; screen?: ScreenId }) {
    if (!p.reload && (p.car ?? settings.car) === settings.car && (p.event ?? settings.event) === settings.event) return;
    if (p.car) settings.car = p.car;
    if (p.event) settings.event = p.event;
    saveSettings(settings);
    // Voiture ou épreuve : la scène est reconstruite au chargement, on revient sur le même écran.
    sessionStorage.setItem(RETURN, p.screen ?? (nav.screen === 'home' ? 'circuits' : nav.screen));
    $('loading').hidden = false;
    setTimeout(() => location.reload(), 30);
  },
};

/** Angle du volant (degrés, + = droite), lu hors conduite. */
function readWheel(): number {
  controls.read(0.02, 0, 1, 1, 0);
  return controls.wheelDeg;
}

/** Cherche de quel côté pousse le moteur (volant lâché une seconde) et retient le réglage. */
async function detect(): Promise<string> {
  const el = $('notice');
  el.hidden = false;
  el.textContent = 'Lâche le volant une seconde : il va bouger un peu, le jeu vérifie le sens du moteur.';
  await new Promise((r) => setTimeout(r, 1200));
  const msg = await ffb.detect(readWheel);
  settings.ffbInvert = ffb.invert;
  settings.ffbChecked = !msg.startsWith('Le volant');
  apply();
  wheelNotice();
  return msg;
}

/** Quitte pour de bon : volant libéré, son coupé. Faux si le navigateur garde la page ouverte. */
async function exit(): Promise<boolean> {
  await ffb.disconnect();
  sound.suspend();
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  window.close();
  await new Promise((r) => setTimeout(r, 250));
  return window.closed;
}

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
  if (settings.touch.steer === 'tilt') void tilt();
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
/** Active l'inclinaison du téléphone ; renvoie quoi dire au joueur. */
async function tilt(): Promise<string> {
  const ok = await touch.enableTilt();
  return ok ? 'Tiens le téléphone comme un volant : à plat de gauche à droite, tu vas tout droit.' : "Ce téléphone ne donne pas accès à l'inclinaison : choisis le volant ou les flèches.";
}
for (const e of ['resize', 'pointerdown', 'keydown', 'gamepadconnected']) addEventListener(e, () => syncTouch());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});

// --- Écrans ---------------------------------------------------------------------------------------
nav.onBack = (from) => {
  if (from === 'pause') game.resume();
  else if (from === 'modes') nav.go('home');
  else if (from === 'editor') nav.go(nav.origin === 'modes' ? 'modes' : 'home');
};
const studio = new Studio(scene, view, [track.group], $('garageTitle'), $('garageBand'), $('orbit'));
const commands = controlsScreen(game);
const screens: Partial<Record<ScreenId, Screen>> = {
  home: homeScreen(game, exit),
  modes: modesScreen(game),
  race: raceScreen(game, () => bestKey),
  results: resultsScreen(game),
  garage: garageScreen(game, studio),
  circuits: circuitsScreen(game),
  settings: settingsScreen(game, () => {
    nav.go('controls');
    commands.calibrate();
  }, tilt),
  controls: commands,
  editor: editorScreen(game),
  pause: pauseScreen(
    game,
    () =>
      begin(() => {
        session = null;
        if (race) prepareRace();
        else toGrid();
      }),
    () => {
      state = 'menu';
      nav.go('home');
    },
  ),
};
/** Écrans posés sur la voiture en vitrine. */
const MENU: ScreenId[] = ['home', 'modes', 'race'];
/** La vue 3D figée derrière la pause doit être redessinée. */
let stale = false;
nav.onChange = (to, from) => {
  screens[from]?.hide?.();
  // Retour aux menus : la course contre l'IA s'arrête (les adversaires quittent la piste).
  if (race && (MENU.includes(to) || to === 'race')) endRace();
  if (MENU.includes(to)) {
    state = 'menu';
    // Entre l'accueil et les modes, la voiture reste où elle est : la vue ne saute pas.
    if (!MENU.includes(from) || from === to) toShowcase();
  } else if (to === 'pause') {
    // Revenu d'un autre écran : la voiture a pu bouger (garage, vues du circuit).
    if (from !== 'drive') recall();
    stale = from !== 'drive';
  }
  const done = $('innerDone');
  done.hidden = to === 'circuits';
  done.textContent = to !== 'garage' ? 'Terminé' : nav.origin === 'pause' ? 'Reprendre' : 'Conduire';
  done.onclick = () => (to !== 'garage' ? nav.back() : nav.origin === 'pause' ? game.resume() : void game.start());
  screens[to]?.show?.();
  wheelNotice();
};
$('hudPause').onclick = pause;

/** Volant branché, débranché, connecté : chaque écran se met à jour. */
function devices(): void {
  controls.hardwareRange = ffb.connected ? ffb.range : null;
  screens[nav.screen]?.refresh?.();
  wheelNotice();
}
ffb.onChange = devices;
addEventListener('gamepadconnected', devices);
addEventListener('gamepaddisconnected', devices);

/** Sans connexion WebHID, c'est le ressort de Logitech qui recentre le volant : on le dit. */
function wheelNotice(): void {
  const wheel = settings.wheel.enabled && pads().some(isWheelPad);
  const el = $('notice');
  el.hidden = !wheel || (ffb.connected && !ffb.problem);
  if (ffb.problem) el.textContent = ffb.problem;
  else el.textContent = WheelFfb.supported
    ? 'Retour de force non connecté : ton volant est recentré par son ressort interne. Paramètres, Retour de force, Connecter.'
    : 'Ce navigateur ne pilote pas le retour de force : ton volant garde son ressort interne. Utilise Chrome ou Edge sur ordinateur.';
}
addEventListener('blur', pause);
addEventListener('pagehide', () => ffb.stop());
addEventListener('resize', () => (stale = true));

// --- Boucle ------------------------------------------------------------------------------------------
// Simulation et affichage sont séparés. `tick` lit le volant, avance la physique (pas fixes de
// 1 ms) et envoie la force ; un minuteur l'appelle toutes les 4 ms (250 Hz), et chaque image
// aussi, juste avant de dessiner. Une image lente ne change donc ni la physique ni la force.
/** Ce que les effets artificiels du volant utilisent : centrage demandé, surface sous l'avant. */
const road: Road = { center: 0, surface: null };
function feelRoad(): Road {
  road.center = car.centerTorque;
  road.surface = null;
  for (const w of car.wheels) {
    if (!w.front || !w.contact) continue;
    const s = surfaceFfb(w.surface);
    if (!road.surface || s.texture > road.surface.texture) road.surface = s;
  }
  return road;
}
let simTime = performance.now();
let lastFrame = simTime;
let nearSample = -1;
let impactPeak = 0;
let lastInput: DriverInput = NO_INPUT;
/** À l'accueil, le frein à main tient la voiture. */
const PARKED: DriverInput = { ...NO_INPUT, handbrake: 1 };
/** Mesure de la cadence réelle de la boucle de force (Hz). */
const rate = { ticks: 0, since: simTime, hz: 0 };

function tick(): void {
  const now = performance.now();
  let dt = (now - simTime) / 1000;
  if (dt < 0.0015) return;
  simTime = now;
  // Onglet ralenti ou blocage : on perd du temps de jeu plutôt que d'emballer la physique.
  dt = Math.min(dt, 0.1);
  if (state === 'cool' && race) {
    // Après l'arrivée, un pilote ramène la voiture au pas pendant que les autres finissent.
    car.update(dt, race.control(dt, NO_INPUT));
    return;
  }
  if (state !== 'drive') {
    if (MENU.includes(nav.screen)) car.update(dt, PARKED);
    return;
  }
  const { input, actions } = controls.read(dt, car.speed, CAR.steering.maxAngle, CAR.wheelbase, car.steerInput);
  lastInput = input;
  if (actions.pause) return pause();
  if (actions.camera) {
    cameraIndex = (cameraIndex + 1) % CAMERA_MODES.length;
    scene.mode = CAMERA_MODES[cameraIndex];
    hud.camera(CAMERA_NAMES[scene.mode]);
  }
  if (actions.reset) respawn();
  if (actions.repair) game.repair();
  if (actions.hud) hud.toggleMin();
  if (actions.lights) headlights = !headlights;
  scene.look = actions.look;
  car.update(dt, race ? race.control(dt, input) : input);
  timeLap(dt);
  if (car.impacts.length) {
    for (const i of car.impacts) impactPeak = Math.max(impactPeak, i.power);
    hud.impacts(car.impacts, car);
  }
  if (controls.usingWheel) ffb.update(car.steerTorque, (controls.wheelVel * Math.PI) / 180, car.speed, dt, feelRoad());
  // Volant débranché ou désactivé en pleine conduite : jamais de force oubliée.
  else if (ffb.driving) ffb.stop();
  rate.ticks++;
  if (now - rate.since > 1000) {
    rate.hz = (rate.ticks * 1000) / (now - rate.since);
    rate.ticks = 0;
    rate.since = now;
  }
}

/** Valeurs réutilisées à chaque image par le tableau de bord. */
const shown = { throttle: 0, brake: 0, clutch: 0, ffb: 0, clip: 0 };
const options = { cockpit: false, speedLimit: 0, starterKey: '', repairKey: '' };
const starterName = () => (controls.usingWheel && settings.wheel.starterButton >= 0 ? wheelLabel(settings.wheel.starterButton) : keyLabel(settings.bindings.keys.starter[0]));
/** Durée de la mise à jour du tableau de bord (ms, moyenne glissante). */
const cost = { hud: 0 };

function driveFrame(dt: number): void {
  const e = car.engine;
  ffb.setLeds((e.rpm - 5000) / (CAR.engine.redline - 5000), e.rpm > CAR.engine.redline - 100);
  sound.update(soundProbe.read(dt, impactPeak, LISTENERS[scene.mode]));
  impactPeak = 0;
  if (coDriver && nearSample >= 0) coDriver.update(nearSample, car.speed);
  if (noteTimer > 0 && (noteTimer -= dt) <= 0) $('paceNote').hidden = true;
  shown.throttle = lastInput.throttle;
  shown.brake = lastInput.brake;
  shown.clutch = lastInput.clutch;
  shown.ffb = ffb.force;
  shown.clip = ffb.signal.clipping;
  options.cockpit = scene.mode === 'cockpit';
  options.speedLimit = settings.speedLimit;
  options.starterKey = starterName();
  options.repairKey = controls.usingWheel && settings.wheel.repairButton >= 0 ? wheelLabel(settings.wheel.repairButton) : keyLabel(settings.bindings.keys.repair[0]);
  const t0 = performance.now();
  hud.update(dt, car, lap, shown, options);
  forces.update(dt, car, ffb, controls.usingWheel, rate.hz);
  cost.hud += (performance.now() - t0 - cost.hud) * 0.02;
  $('tStart').hidden = e.running;
  raceHud?.update(dt);
  raceProgress(dt);
  view.update(dt, { headlights });
  scene.updateCamera(car, dt);
}

/** Dessine la scène : l'herbe suit la voiture. */
function drawScene(dt: number): void {
  track.tufts.range = scene.tuftRange;
  nearSample = circuit.nearest(car.pos.x, car.pos.z, nearSample);
  // Voiture replacée ailleurs (retour à la grille) : recherche complète.
  const near = circuit.samples[nearSample];
  if (Math.hypot(near.x - car.pos.x, near.z - car.pos.z) > 60) nearSample = circuit.nearest(car.pos.x, car.pos.z);
  track.tufts.update(nearSample);
  track.environment.setQuality(scene.decor);
  track.environment.update(scene.camera, undefined, scene.renderer.shadowMap.enabled ? scene.shadowVolume : null);
  // Vent, public qui suit les voitures, lumière sous les arbres, rayons de soleil.
  track.live.update(dt, scene.camera, scene, crowdCars);
  if (state === 'drive' && nearSample >= 0)
    ambient.update(dt, scene.camera, track.biomes[nearSample], effects.particles, scene.effects.particles * scene.decor.density, (x, z) => circuit.ground.sample(x, z).y);
  effects.update(scene);
  if (ghost && race) poseGhost(ghost.run, Math.max(0, race.clock), ghost.puppet);
  raceView?.update(dt, scene.camera, headlights);
  // Flou de mouvement : le joueur et les adversaires restent nets.
  if (keepFor !== crowdCars) {
    keepFor = crowdCars;
    scene.keepSharp = [car, ...crowdCars.filter((c) => c !== car)];
  }
  scene.render(dt);
}
let keepFor: Vehicle[] | null = null;

/** Cases du décor encore à construire (-1 : pas encore compté). */
let decorLeft = -1;

function frame(now: number): void {
  requestAnimationFrame(frame);
  tick();
  const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  hud.tick(dt);
  // Hors course (menus, garage, pause) : le reste du décor se construit en fond, pour que la
  // course n'ait presque plus rien à fabriquer.
  if (state !== 'drive' && decorLeft !== 0) decorLeft = track.environment.prepare(scene.probe, 6);
  if (state === 'drive') {
    driveFrame(dt);
    drawScene(dt);
    return;
  }
  if (state === 'cool') {
    // Résultats : la course continue derrière, vue de la caméra de poursuite.
    nav.poll(now);
    screens[nav.screen]?.frame?.(dt);
    sound.update(soundProbe.read(dt, 0, LISTENERS[scene.mode]));
    raceProgress(dt);
    view.update(dt, { headlights });
    scene.updateCamera(car, dt);
    drawScene(dt);
    return;
  }
  nav.poll(now);
  screens[nav.screen]?.frame?.(dt);
  if (MENU.includes(nav.screen)) {
    view.update(dt, { headlights: true });
    scene.showcase(car, now / 1000);
    drawScene(dt);
  } else if (nav.screen === 'pause' && stale) {
    // En pause, l'image est figée : une seule suffit.
    stale = false;
    view.update(1, { headlights });
    scene.updateCamera(car, 1);
    drawScene(0);
  }
}

apply();
nav.go('home');
{
  // Retour sur l'écran d'où l'on a changé de voiture ou d'épreuve.
  const back = sessionStorage.getItem(RETURN) as ScreenId | null;
  sessionStorage.removeItem(RETURN);
  if (back && back !== 'home' && back !== 'drive' && back !== 'pause') nav.go(back);
}
setInterval(tick, 4);
requestAnimationFrame(frame);

// Accès de débogage depuis la console du navigateur (et pour les captures automatiques).
(window as unknown as { pixelsRacing: object }).pixelsRacing = { car, circuit, lap, scene, settings, ffb, controls, view, rate, cost, track, effects, ambient, touch, hud, nav, game, studio, shots, pause, place, sound, race: () => race, showResults };
