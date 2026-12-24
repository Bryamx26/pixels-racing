import { CARS } from '../shared/cars/roster';
import { COUNTDOWN_TICKS, DEFAULT_LAPS } from '../shared/constants';
import { formatTime, type Entrant, type RaceEvent } from '../shared/race/race';
import type { RoomInfo, ServerMsg } from '../shared/net/protocol';
import { TRACKS, customTrackDef, getTrackDef, isOfficialTrack, registerTrack, type TrackDef } from '../shared/track/tracks';
import { validateTrack } from '../shared/track/validate';
import { Sound } from './audio';
import { Editor, loadCustom } from './editor/editor';
import { Ghost } from './game/ghost';
import { DriftScore, type DriftEvent } from '../shared/race/driftScore';
import { LocalRace } from './game/localRace';
import { OnlineRace } from './game/onlineRace';
import type { RaceView } from './game/raceView';
import { GamepadUi, isWheelPad } from './input/gamepad';
import { Controls, DEFAULT_WHEEL, firstPad, isTouchDevice, pedal, type WheelConfig } from './input/controls';
import { CarFeel } from './feel';
import { WheelFfb } from './input/ffb';
import { simSpecOf } from '../shared/cars/sim';
import { fxPrefs } from './render/speedFx';
import { lateralOffset } from '../shared/track/track';
import { KERB_WIDTH, ROAD_WIDTH } from '../shared/constants';
import { Connection } from './net/connection';
import { HAS_SERVER } from './net/hosting';
import { fetchRecords, submitRecord } from './net/records';
import { Renderer } from './render/renderer';
import { Renderer3D } from './render3d/renderer3d';
import { thumbAtlas3dUrl } from './render3d/carModel';
import { thumbAtlasUrl } from './render/isoCar';
import { LocalRoam, OnlineRoam } from './game/roamView';
import { RoamMode } from './roam/roamMode';
import { Hud } from './ui/hud';
import * as ui from './ui/screens';

// ---------- Préférences (localStorage, facultatif) ----------
const store = {
  get(k: string, d: string): string {
    try {
      return localStorage.getItem('pr.' + k) ?? d;
    } catch {
      return d;
    }
  },
  set(k: string, v: string): void {
    try {
      localStorage.setItem('pr.' + k, v);
    } catch {
      /* stockage indisponible */
    }
  },
};

const touch = isTouchDevice();
const prefs = {
  name: store.get('name', ''),
  carId: Number(store.get('car', String(Math.floor(Math.random() * CARS.length)))) % CARS.length,
  trackId: store.get('track', TRACKS[0].id),
  laps: Number(store.get('laps', String(DEFAULT_LAPS))),
  bots: Number(store.get('bots', '5')),
  items: store.get('items', '1') === '1',
  autoGas: store.get('autogas', touch ? '1' : '0') === '1',
  muted: store.get('mute', '0') === '1',
  vibrate: store.get('vibrate', '1') === '1',
  fx: store.get('fx', '1') === '1',
  touchWheel: store.get('touchwheel', '1') === '1',
  touchLock: Number(store.get('touchlock', '135')) || 135,
  /** Vue des courses : 3D (caméra derrière la voiture) ou isométrique. */
  view3d: store.get('view', '3d') === '3d',
  /** Conduite simulation (pneus, moteur, boîte réels) ou arcade. */
  sim: store.get('sim', '0') === '1',
  /** Boîte : 0 automatique, 1 séquentielle, 2 levier en H + embrayage. */
  gearbox: Number(store.get('gearbox', '0')) || 0,
  abs: store.get('abs', '1') === '1',
  tcs: store.get('tcs', '1') === '1',
  /** Caméra 3D : 0 poursuite, 1 capot, 2 pare-chocs. */
  camera: Number(store.get('camera', '0')) || 0,
  ffbStrength: Number(store.get('ffb', '70')),
  ffbInvert: store.get('ffbinv', '0') === '1',
};
/** Clé des records locaux et du fantôme : la simulation a ses propres chronos. */
const modeKey = (trackId: string) => (prefs.sim ? trackId + '~sim' : trackId);

// ---------- Circuit perso (éditeur) ----------
let customDef: TrackDef | null = null;
function loadCustomDef(): void {
  const saved = loadCustom();
  customDef = null;
  if (!saved) return;
  const def = customTrackDef(saved.name, saved.points);
  if (validateTrack(def).length === 0) {
    registerTrack(def);
    customDef = def;
  }
}
loadCustomDef();
if (!TRACKS.some((t) => t.id === prefs.trackId) && prefs.trackId !== (customDef as TrackDef | null)?.id) prefs.trackId = TRACKS[0].id;

// ---------- Modules ----------
const canvas = document.getElementById('game') as HTMLCanvasElement;
const touchEl = document.getElementById('touch')!;
const hudEl = document.getElementById('hud')!;
const toastEl = document.getElementById('toast')!;
const renderer2d = new Renderer(canvas);
const renderer3d = Renderer3D.supported() ? new Renderer3D(document.getElementById('app')!, hudEl) : null;
let renderer: Renderer | Renderer3D = prefs.view3d && renderer3d ? renderer3d : renderer2d;

/** Change de vue (3D ou isométrique) en gardant la course en cours. */
function setView3d(on: boolean): void {
  prefs.view3d = on;
  store.set('view', on ? '3d' : 'iso');
  const next = on && renderer3d ? renderer3d : renderer2d;
  useThumbs();
  if (next === renderer) return;
  renderer = next;
  const view = race ?? demo;
  renderer.ghost = null;
  if (view) renderer.setTrack(view.track);
  renderer.resize();
}

function useThumbs(): void {
  const hd = prefs.view3d && !!renderer3d;
  ui.thumbs.hd = hd;
  ui.thumbs.url = hd ? () => thumbAtlas3dUrl() || thumbAtlasUrl() : thumbAtlasUrl;
}
useThumbs();

/** Un seul canevas visible : la 3D pour les courses, le canevas 2D pour le monde ouvert. */
function syncCanvases(): void {
  const show3d = renderer === renderer3d && !roam && !editor;
  if (renderer3d) renderer3d.visible = show3d;
  canvas.style.visibility = show3d ? 'hidden' : '';
}
const controls = new Controls(touchEl);
controls.autoGas = prefs.autoGas;
controls.setTouchWheel(prefs.touchWheel, prefs.touchLock);
try {
  controls.wheel = { ...DEFAULT_WHEEL, ...(JSON.parse(store.get('wheel', '{}')) as Partial<WheelConfig>) };
} catch {
  /* réglages illisibles : valeurs par défaut */
}
fxPrefs.on = prefs.fx;
const saveWheel = () => store.set('wheel', JSON.stringify(controls.wheel));
const hud = new Hud(hudEl);
const sound = new Sound();
sound.muted = prefs.muted;
const syncSim = () => {
  controls.sim = { on: prefs.sim, gearbox: prefs.gearbox, abs: prefs.abs, tcs: prefs.tcs };
};
syncSim();
// Retour de force (volants Logitech, WebHID) : repris automatiquement s'il a déjà été autorisé.
const ffb = new WheelFfb();
ffb.strength = prefs.ffbStrength / 100;
ffb.invert = prefs.ffbInvert;
/** Rotation du volant : celle de la voiture pilotée en simulation ; la butée physique suit. */
function applyWheelLock(carId = prefs.carId): void {
  controls.carLockDeg = simSpecOf(carId).lock;
  if (ffb.connected) {
    const deg = controls.steerRotation();
    ffb.setRange(deg);
    controls.hardwareRange = deg;
  } else controls.hardwareRange = null;
}
ffb.onChange = () => {
  applyWheelLock();
  const el = document.getElementById('ffb-status');
  if (el) el.innerHTML = ffbStatus();
};
void ffb.resume();
const ffbStatus = () =>
  !WheelFfb.supported
    ? 'Retour de force : utilise Chrome ou Edge sur ordinateur (WebHID).'
    : ffb.connected
      ? `Retour de force actif : <b>${ui.esc(ffb.name)}</b>`
      : 'Retour de force non connecté.';
const feel = new CarFeel(sound, () => prefs.vibrate, {
  ffb,
  read: () => ({ deg: controls.wheelDeg, vel: controls.wheelVel, rotation: controls.steerRotation(), active: controls.wheelActive }),
});
const padUi = new GamepadUi();
padUi.onConnect = (_kind, name) => toast(`Manette ${name} connectée`.replace('  ', ' '), true);

let conn: Connection | null = null;
let room: RoomInfo | null = null;
let race: RaceView | null = null;
let demo: LocalRace | null = null;
let ghost: Ghost | null = null;
let editor: Editor | null = null;
let resultsShown = false;
let pauseOpen = false;
interface SoloConfig {
  trackId: string;
  laps: number;
  bots: number;
  items: boolean;
  trial: boolean;
  /** Mode drift : seul en piste, score de glisse. */
  drift?: boolean;
}
let lastSolo: SoloConfig | null = null;

let toastTimer = 0;
function toast(msg: string, info = false): void {
  toastEl.textContent = msg;
  toastEl.className = 'show' + (info ? ' info' : '');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toastEl.className = ''), 2600);
}

/** Plein écran + paysage sur mobile (doit partir d'un geste de l'utilisateur). */
function goFullscreen(): void {
  sound.unlock();
  if (!touch || document.fullscreenElement) return;
  const el = document.documentElement;
  el.requestFullscreen?.({ navigationUI: 'hide' })
    .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
    .catch(() => {});
}

// ---------- Course de démonstration en fond des menus ----------
function startDemo(): void {
  const track = TRACKS[Math.floor(Math.random() * TRACKS.length)].id;
  const entrants: Entrant[] = Array.from({ length: 6 }, (_, i) => ({ id: 'demo' + i, name: '', carId: (i * 3 + 1) % CARS.length, bot: true }));
  demo = new LocalRace(track, 99, entrants, '', controls);
  renderer.ghost = null;
  renderer.setTrack(demo.track);
}

// ---------- Écrans ----------
function readName(): string {
  const el = document.getElementById('name') as HTMLInputElement | null;
  const n = (el?.value ?? prefs.name).trim().slice(0, 12);
  prefs.name = n;
  store.set('name', n);
  return n || 'Pilote';
}

function showHome(): void {
  const params = new URLSearchParams(location.search);
  ui.show(ui.homeScreen(prefs.name, params.get('salle') ?? '', prefs.autoGas, prefs.muted), {
    name: () => readName(),
    solo: () => {
      readName();
      sound.unlock();
      showSolo('race');
    },
    roam: () => {
      readName();
      sound.unlock();
      showRoam();
    },
    rally: () => {
      readName();
      sound.unlock();
      showRally();
    },
    trial: () => {
      readName();
      sound.unlock();
      showSolo('trial');
    },
    drift: () => {
      readName();
      sound.unlock();
      showSolo('drift');
    },
    create: () => {
      goFullscreen();
      online().send({ t: 'create', trackId: isOfficialTrack(prefs.trackId) ? prefs.trackId : TRACKS[0].id, laps: prefs.laps });
      // La salle reprend la conduite choisie par l'hôte (modifiable dans le salon).
      if (prefs.sim) online().send({ t: 'config', sim: true });
    },
    join: () => {
      const code = (document.getElementById('code') as HTMLInputElement).value.trim().toUpperCase();
      if (code.length < 4) return toast('Entre le code de la salle.');
      goFullscreen();
      online().send({ t: 'join', code });
    },
    editor: () => {
      readName();
      openEditor();
    },
    settings: () => {
      readName();
      sound.unlock();
      showSettings();
    },
    records: () => {
      readName();
      showRecords(isOfficialTrack(prefs.trackId) ? prefs.trackId : TRACKS[0].id);
    },
    autogas: (el) => {
      prefs.autoGas = controls.autoGas = (el as HTMLInputElement).checked;
      store.set('autogas', prefs.autoGas ? '1' : '0');
    },
    mute: (el) => {
      prefs.muted = sound.muted = (el as HTMLInputElement).checked;
      store.set('mute', prefs.muted ? '1' : '0');
    },
  });
}

function pickCar(el: HTMLElement): void {
  prefs.carId = Number(el.dataset.car);
  store.set('car', String(prefs.carId));
  document.querySelectorAll('.car-pick').forEach((b) => b.classList.toggle('sel', b === el));
  document.getElementById('car-info')!.outerHTML = ui.carInfo(prefs.carId);
}

function showSolo(mode: ui.SoloMode): void {
  const trial = mode !== 'race';
  const tBest = Ghost.bestTicks(modeKey(prefs.trackId));
  const best = mode === 'drift' ? driftBest(prefs.trackId).toLocaleString('fr-FR') : tBest ? formatTime(tBest) : '--';
  ui.show(ui.soloScreen(prefs.carId, prefs.trackId, prefs.laps, prefs.bots, prefs.items, customDef, mode, best), {
    car: pickCar,
    track: (el) => {
      store.set('track', (prefs.trackId = (el as HTMLSelectElement).value));
      if (trial) showSolo(mode);
    },
    laps: (el) => store.set('laps', String((prefs.laps = Number((el as HTMLSelectElement).value)))),
    bots: (el) => store.set('bots', String((prefs.bots = Number((el as HTMLSelectElement).value)))),
    items: (el) => store.set('items', (prefs.items = (el as HTMLInputElement).checked) ? '1' : '0'),
    back: showHome,
    go: () => {
      goFullscreen();
      startSolo({
        trackId: prefs.trackId,
        laps: prefs.laps,
        bots: trial ? 0 : prefs.bots,
        items: !trial && prefs.items,
        trial: mode === 'trial',
        drift: mode === 'drift',
      });
    },
  });
}

/** Rallye : choix de la spéciale (une seule manche chronométrée, fantôme, classement). */
let rallyStage = '';
function showRally(): void {
  if (!ui.RALLY_STAGES.some((t) => t.id === rallyStage)) rallyStage = ui.stageOfTheDay().id;
  const bests: Record<string, string> = {};
  for (const t of ui.RALLY_STAGES) {
    const b = Ghost.bestTicks(modeKey(t.id));
    if (b) bests[t.id] = formatTime(b);
  }
  ui.show(ui.rallyScreen(prefs.carId, rallyStage, bests), {
    car: pickCar,
    stage: (el) => {
      rallyStage = el.dataset.id!;
      showRally();
    },
    back: showHome,
    records: () => showRecords(rallyStage),
    go: () => {
      goFullscreen();
      startSolo({ trackId: rallyStage, laps: 1, bots: 0, items: false, trial: true });
    },
  });
}

// ---------- Réglages et volant ----------
let settingsTimer = 0;
function showSettings(): void {
  const w = controls.wheel;
  ui.show(
    ui.settingsScreen({
      wheel: w.enabled, rotation: w.rotation, device: w.device, vibrate: prefs.vibrate, fx: prefs.fx, autoGas: prefs.autoGas,
      touchWheel: prefs.touchWheel, touchLock: prefs.touchLock, view3d: prefs.view3d, has3d: !!renderer3d,
      sim: prefs.sim, gearbox: prefs.gearbox, abs: prefs.abs, tcs: prefs.tcs, carLock: w.carLock, camera: prefs.camera,
      ffbSupported: WheelFfb.supported, ffbConnected: ffb.connected, ffbStatus: ffbStatus(), ffbStrength: prefs.ffbStrength, ffbInvert: prefs.ffbInvert,
    }),
    {
      view3d: (el) => setView3d((el as HTMLInputElement).checked),
      sim: (el) => {
        prefs.sim = (el as HTMLSelectElement).value === '1';
        store.set('sim', prefs.sim ? '1' : '0');
        syncSim();
        applyWheelLock();
      },
      gearbox: (el) => {
        prefs.gearbox = Number((el as HTMLSelectElement).value);
        store.set('gearbox', String(prefs.gearbox));
        syncSim();
      },
      abs: (el) => {
        prefs.abs = (el as HTMLInputElement).checked;
        store.set('abs', prefs.abs ? '1' : '0');
        syncSim();
      },
      tcs: (el) => {
        prefs.tcs = (el as HTMLInputElement).checked;
        store.set('tcs', prefs.tcs ? '1' : '0');
        syncSim();
      },
      camera: (el) => {
        prefs.camera = Number((el as HTMLSelectElement).value);
        store.set('camera', String(prefs.camera));
      },
      carlock: (el) => {
        w.carLock = (el as HTMLInputElement).checked;
        saveWheel();
        applyWheelLock();
      },
      wheel: (el) => {
        w.enabled = (el as HTMLInputElement).checked;
        saveWheel();
      },
      rotation: (el) => {
        w.rotation = Number((el as HTMLSelectElement).value);
        saveWheel();
        applyWheelLock();
      },
      device: (el) => {
        w.device = Number((el as HTMLSelectElement).value);
        saveWheel();
      },
      ffb: () => {
        if (ffb.connected) void ffb.disconnect().then(showSettings);
        else
          void ffb.connect().then((err) => {
            if (err) toast(err);
            else toast('Retour de force connecté', true);
            showSettings();
          });
      },
      ffbtest: () => {
        if (!ffb.connected) return toast('Connecte d\'abord le retour de force.');
        ffb.test();
        toast('Le volant doit tourner vers la DROITE. Sinon, coche « Inverser le sens ».', true);
      },
      ffbstrength: (el) => {
        prefs.ffbStrength = Number((el as HTMLSelectElement).value);
        store.set('ffb', String(prefs.ffbStrength));
        ffb.strength = prefs.ffbStrength / 100;
      },
      ffbinvert: (el) => {
        prefs.ffbInvert = ffb.invert = (el as HTMLInputElement).checked;
        store.set('ffbinv', prefs.ffbInvert ? '1' : '0');
      },
      vibrate: (el) => {
        prefs.vibrate = (el as HTMLInputElement).checked;
        store.set('vibrate', prefs.vibrate ? '1' : '0');
        if (prefs.vibrate) feel.impact(250);
      },
      fx: (el) => {
        prefs.fx = fxPrefs.on = (el as HTMLInputElement).checked;
        store.set('fx', prefs.fx ? '1' : '0');
      },
      autogas: (el) => {
        prefs.autoGas = controls.autoGas = (el as HTMLInputElement).checked;
        store.set('autogas', prefs.autoGas ? '1' : '0');
      },
      touchwheel: (el) => {
        prefs.touchWheel = (el as HTMLInputElement).checked;
        store.set('touchwheel', prefs.touchWheel ? '1' : '0');
        controls.setTouchWheel(prefs.touchWheel, prefs.touchLock);
      },
      touchlock: (el) => {
        prefs.touchLock = Number((el as HTMLSelectElement).value);
        store.set('touchlock', String(prefs.touchLock));
        controls.setTouchWheel(prefs.touchWheel, prefs.touchLock);
      },
      calib: () => calibrate(),
      back: () => {
        clearInterval(settingsTimer);
        showHome();
      },
    },
  );
  // Lecture en direct du volant, des pédales et du levier.
  clearInterval(settingsTimer);
  settingsTimer = window.setInterval(() => {
    const el = document.getElementById('wheel-live');
    if (!el) return clearInterval(settingsTimer);
    const pad = firstPad();
    if (!pad) return;
    const deg = ((pad.axes[w.steerAxis] ?? 0) - w.steerCenter) * w.steerSign * ((controls.hardwareRange ?? w.device) / 2);
    const gas = pedal(pad.axes[w.gasAxis] ?? w.gasRest, w.gasRest), brk = pedal(pad.axes[w.brakeAxis] ?? w.brakeRest, w.brakeRest);
    const clu = w.clutchAxis >= 0 && w.clutchAxis < pad.axes.length ? pedal(pad.axes[w.clutchAxis], w.clutchRest) : -1;
    const gi = w.gearButtons.findIndex((b) => b >= 0 && (pad.buttons[b]?.value ?? 0) > 0.5);
    const pressed = pad.buttons.map((b, i) => (b.pressed || b.value > 0.5 ? i : -1)).filter((i) => i >= 0);
    const bar = (v: number) => `<i style="width:${Math.round(v * 100)}%"></i>`;
    const rot = controls.steerRotation();
    el.innerHTML = `<b>${ui.esc(pad.id.slice(0, 48))}</b><br>Volant ${Math.round(deg)}° · direction ${Math.round(Math.max(-1, Math.min(1, deg / (rot / 2))) * 100)} % (rotation ${rot}°)
      <div class="pbar">GAZ<span>${bar(gas)}</span></div><div class="pbar">FREIN<span>${bar(brk)}</span></div>
      ${clu >= 0 ? `<div class="pbar">EMBR.<span>${bar(clu)}</span></div>` : ''}
      Levier : <b>${gi < 0 ? 'N' : gi === 6 ? 'R' : gi + 1}</b> · boutons appuyés : ${pressed.length ? pressed.join(', ') : '—'}`;
  }, 80);
}

/**
 * Calibrage : repos, volant à droite, accélérateur, frein, puis (facultatif) embrayage,
 * levier en H (1re et marche arrière), palettes et frein à main.
 */
function calibrate(): void {
  const box = document.getElementById('calib')!;
  box.hidden = false;
  const w = controls.wheel;
  let rest: number[] = [];
  let restButtons: boolean[] = [];
  const steps: { text: string; optional?: boolean }[] = [
    { text: 'Lâche le volant (au centre) et les pédales, levier au point mort, puis SUIVANT.' },
    { text: "Tourne le volant d'un quart de tour vers la DROITE et garde-le, puis SUIVANT." },
    { text: "Appuie à fond sur l'ACCÉLÉRATEUR et garde-le, puis SUIVANT." },
    { text: 'Appuie à fond sur le FREIN et garde-le, puis SUIVANT.' },
    { text: "Appuie à fond sur l'EMBRAYAGE et garde-le, puis SUIVANT.", optional: true },
    { text: 'Passe la 1re au levier et garde-la, puis SUIVANT.', optional: true },
    { text: 'Passe la MARCHE ARRIÈRE (levier enfoncé, en bas à droite sur le G29) et garde-la, puis SUIVANT.', optional: true },
    { text: 'Tiens la palette du rapport + (à droite), puis SUIVANT.', optional: true },
    { text: 'Tiens la palette du rapport − (à gauche), puis SUIVANT.', optional: true },
    { text: 'Tiens le bouton qui servira de FREIN À MAIN, puis SUIVANT.', optional: true },
  ];
  let k = 0;
  const moved = (pad: Gamepad, skip: number[], min = 0.25) => {
    let best = -1, bd = min;
    pad.axes.forEach((v, i) => {
      if (skip.includes(i)) return;
      const d = Math.abs(v - (rest[i] ?? 0));
      if (d > bd) (bd = d), (best = i);
    });
    return best;
  };
  const newButton = (pad: Gamepad) => pad.buttons.findIndex((b, i) => (b.pressed || b.value > 0.5) && !restButtons[i]);
  const render = () => {
    const st = steps[k];
    box.innerHTML = `<p>Étape ${k + 1}/${steps.length} : ${st.text}</p><button data-c="next">SUIVANT</button>${st.optional ? ' <button class="secondary" data-c="skip">JE N\'EN AI PAS</button>' : ''}`;
    box.querySelector('[data-c=next]')!.addEventListener('click', next);
    box.querySelector('[data-c=skip]')?.addEventListener('click', skip);
  };
  const finish = () => {
    w.enabled = true;
    saveWheel();
    box.innerHTML = '<p>Volant calibré ! Le mode volant est activé. Passe la physique en « Simulation » pour la vraie conduite.</p>';
    (document.querySelector('[data-a=wheel]') as HTMLInputElement).checked = true;
  };
  const skip = () => {
    if (k === 4) w.clutchAxis = -1;
    if (k === 5) w.gearButtons = [-1, -1, -1, -1, -1, -1, -1];
    if (k === 6) w.gearButtons[6] = -1;
    if (k === 7) w.shiftUpButton = -1;
    if (k === 8) w.shiftDownButton = -1;
    if (k === 9) w.handbrakeButton = -1;
    // Sans levier, inutile de demander la marche arrière.
    k += k === 5 ? 2 : 1;
    if (k >= steps.length) return finish();
    render();
  };
  const next = () => {
    const pad = firstPad();
    if (!pad) {
      box.innerHTML = '<p>Aucun volant détecté : branche-le et touche une pédale.</p>';
      return;
    }
    if (k === 0) {
      rest = [...pad.axes];
      restButtons = pad.buttons.map((b) => b.pressed || b.value > 0.5);
    }
    if (k === 1) {
      const i = moved(pad, [], 0.08);
      if (i < 0) return toast('Tourne le volant plus franchement.');
      w.steerAxis = i;
      w.steerCenter = rest[i];
      w.steerSign = pad.axes[i] > rest[i] ? 1 : -1;
    }
    if (k === 2) {
      const i = moved(pad, [w.steerAxis]);
      if (i < 0) return toast("Appuie à fond sur l'accélérateur.");
      w.gasAxis = i;
      w.gasRest = rest[i];
    }
    if (k === 3) {
      const i = moved(pad, [w.steerAxis, w.gasAxis]);
      if (i < 0) return toast('Appuie à fond sur le frein.');
      w.brakeAxis = i;
      w.brakeRest = rest[i];
    }
    if (k === 4) {
      const i = moved(pad, [w.steerAxis, w.gasAxis, w.brakeAxis]);
      if (i < 0) return toast("Appuie à fond sur l'embrayage (ou « Je n'en ai pas »).");
      w.clutchAxis = i;
      w.clutchRest = rest[i];
    }
    if (k >= 5) {
      const b = newButton(pad);
      if (b < 0) return toast('Aucun bouton détecté : garde-le enfoncé, puis SUIVANT.');
      // Le levier en H des Logitech donne des boutons consécutifs (1re à 6e).
      if (k === 5) w.gearButtons = [b, b + 1, b + 2, b + 3, b + 4, b + 5, b + 6];
      if (k === 6) w.gearButtons[6] = b;
      if (k === 7) w.shiftUpButton = b;
      if (k === 8) w.shiftDownButton = b;
      if (k === 9) w.handbrakeButton = b;
    }
    k++;
    if (k >= steps.length) return finish();
    render();
  };
  render();
}

// ---------- Monde ouvert ----------
let roam: RoamMode | null = null;
let roamPending = false;

function showRoam(): void {
  ui.show(ui.roamScreen(prefs.carId), {
    car: pickCar,
    back: showHome,
    solo: () => {
      goFullscreen();
      roamIsOnline = false;
      ui.show('<div class="screen"><div class="title small">CHARGEMENT DU MONDE…</div></div>');
      // Laisse l'écran de chargement s'afficher avant la génération du monde.
      setTimeout(() => enterRoam(new LocalRoam(prefs.name || 'Pilote', prefs.carId, controls, undefined, prefs.sim)), 50);
    },
    online: () => {
      goFullscreen();
      roamPending = true;
      ui.show('<div class="screen"><div class="title small">CONNEXION…</div></div>');
      online().send({ t: 'roam', carId: prefs.carId });
    },
  });
}

function enterRoam(view: LocalRoam | OnlineRoam): void {
  race?.dispose();
  race = null;
  demo = null;
  hud.show(false);
  ui.clear();
  roamPending = false;
  roam = new RoamMode(view, {
    canvas,
    touchEl,
    sound,
    toast,
    onQuit: leaveRoam,
    onCar: (id) => {
      prefs.carId = id;
      store.set('car', String(id));
      applyWheelLock(id);
    },
    brag: (text) => {
      if (view.online) conn?.send({ t: 'brag', text });
    },
    rtt: () => (view.online && conn ? conn.rtt : null),
    feel,
  });
  if (touch && innerHeight > innerWidth) toast("Tourne ton téléphone à l'horizontale 📱", true);
}

function leaveRoam(): void {
  if (!roam) return;
  const wasOnline = roamOnline();
  roam.dispose();
  roam = null;
  if (wasOnline) conn?.send({ t: 'leave' });
  renderer.resize();
  startDemo();
  showHome();
}
const roamOnline = () => !!roam && roamIsOnline;
let roamIsOnline = false;

// ---------- Mode drift ----------
let drift: DriftScore | null = null;
let driftWall = 0;
const driftBest = (trackId: string) => Number(store.get('drift.' + trackId, '0'));

function driftEvent(e: DriftEvent | null): void {
  if (!e) return;
  const fmt = e.points.toLocaleString('fr-FR');
  if (e.type === 'banked') {
    hud.message(`+${fmt}`, 900, true);
    sound.beep(e.points > 3000 ? 1320 : 990, 0.12, 'triangle', 0.09);
  } else {
    hud.message(`COMBO PERDU (−${fmt})`, 1200, true);
    sound.beep(150, 0.35, 'sawtooth', 0.1);
  }
}

function startSolo(cfg: SoloConfig): void {
  lastSolo = cfg;
  const others = CARS.map((c) => c.id).filter((id) => id !== prefs.carId).sort(() => Math.random() - 0.5);
  const names = ['Turbo', 'Nitro', 'Drift', 'Pistons', 'Chrome', 'Bolide', 'Rallye'];
  const entrants: Entrant[] = [
    { id: 'me', name: prefs.name || 'Pilote', carId: prefs.carId, bot: false },
    ...Array.from({ length: cfg.bots }, (_, i) => ({ id: 'bot' + i, name: names[i], carId: others[i], bot: true })),
  ];
  // Le joueur part en fond de grille : il faut remonter !
  entrants.reverse();
  const view = new LocalRace(cfg.trackId, cfg.laps, entrants, 'me', controls, { items: cfg.items, damage: !cfg.trial && !cfg.drift, sim: prefs.sim });
  ghost = new Ghost(modeKey(cfg.trackId), 'me');
  view.onTick = (s) => ghost?.record(s);
  enterRace(view);
  drift = cfg.drift ? new DriftScore() : null;
}

function openEditor(): void {
  ui.clear();
  editor = new Editor(
    (def) => {
      registerTrack(def);
      customDef = def;
      closeEditor();
      prefs.trackId = def.id;
      startSolo({ trackId: def.id, laps: 2, bots: 3, items: prefs.items, trial: false });
      drift = null;
    },
    () => {
      closeEditor();
      showHome();
    },
  );
}

function closeEditor(): void {
  editor?.destroy();
  editor = null;
  loadCustomDef();
}

let recordsReq = 0;
function showRecords(trackId: string): void {
  const req = ++recordsReq;
  const render = (list: Parameters<typeof ui.recordsScreen>[1]) =>
    ui.show(ui.recordsScreen(trackId, list, prefs.name), {
      tab: (el) => showRecords(el.dataset.track!),
      back: showHome,
    });
  render(null);
  fetchRecords(trackId)
    .then((list) => req === recordsReq && render(list))
    .catch(() => req === recordsReq && toast('Classement indisponible (serveur injoignable).'));
}

function showLobby(): void {
  if (!room || !conn?.playerId) return;
  if (room.custom) registerTrack(room.custom);
  ui.show(ui.lobbyScreen(room, conn.playerId, customDef), {
    car: (el) => {
      pickCar(el);
      conn!.send({ t: 'car', carId: prefs.carId });
    },
    track: (el) => {
      const id = (el as HTMLSelectElement).value;
      if (customDef && id === customDef.id) conn!.send({ t: 'config', custom: { name: customDef.name, points: customDef.points } });
      else conn!.send({ t: 'config', trackId: id });
    },
    laps: (el) => conn!.send({ t: 'config', laps: Number((el as HTMLSelectElement).value) }),
    bots: (el) => conn!.send({ t: 'config', bots: Number((el as HTMLSelectElement).value) }),
    items: (el) => conn!.send({ t: 'config', items: (el as HTMLInputElement).checked }),
    roomsim: (el) => conn!.send({ t: 'config', sim: (el as HTMLInputElement).checked }),
    share: async () => {
      const url = `${location.origin}/?salle=${room!.code}`;
      try {
        if (navigator.share) await navigator.share({ title: 'Pixels Racing', text: `Rejoins ma course ! Code ${room!.code}`, url });
        else {
          await navigator.clipboard.writeText(url);
          toast('Lien copié !', true);
        }
      } catch {
        /* partage annulé */
      }
    },
    leave: () => conn!.send({ t: 'leave' }),
    start: () => {
      goFullscreen();
      conn!.send({ t: 'start' });
    },
  });
}

// ---------- En ligne ----------
function online(): Connection {
  if (conn) return conn;
  const c = new Connection(readName());
  conn = c;
  c.onStatus = (s) => {
    if (s === 'reconnecting') toast('Connexion perdue, reconnexion…');
    if (s === 'offline') toast('Serveur injoignable.');
  };
  c.on(onServer);
  c.connect();
  // Mesure du ping.
  setInterval(() => c.send({ t: 'ping', c: performance.now() }), 2000);
  return c;
}

function onServer(msg: ServerMsg): void {
  switch (msg.t) {
    case 'welcome':
      return;
    case 'error':
      toast(msg.message);
      return;
    case 'info':
      toast(msg.message, true);
      return;
    case 'room': {
      if (!msg.room && (roam || roamPending)) return;
      const wasIn = !!room;
      room = msg.room;
      if (!room) {
        if (race?.online) leaveRace();
        if (wasIn) history.replaceState(null, '', '/');
        showHome();
        return;
      }
      if (room.custom) registerTrack(room.custom);
      history.replaceState(null, '', `/?salle=${room.code}`);
      if (!wasIn) {
        const me = room.players.find((p) => p.id === conn!.playerId);
        if (me && me.carId !== prefs.carId && !room.players.some((p) => p.id !== me.id && p.carId === prefs.carId)) {
          conn!.send({ t: 'car', carId: prefs.carId });
        }
      }
      if (room.phase === 'lobby') {
        if (race?.online) leaveRace();
        if (!editor) showLobby();
      }
      return;
    }
    case 'rsnap':
      if (roamPending && !roam && conn?.playerId) {
        roamIsOnline = true;
        enterRoam(new OnlineRoam(conn, controls, conn.playerId, msg.state));
      }
      return;
    case 'roamLeft':
      return;
    case 'snap':
      if (!race && room?.phase === 'race' && conn?.playerId) {
        ghost = null;
        drift = null;
        enterRace(new OnlineRace(conn, controls, conn.playerId, msg.state));
      }
      return;
  }
}

// ---------- Course ----------
function enterRace(view: RaceView): void {
  race?.dispose();
  race = view;
  demo = null;
  resultsShown = false;
  pauseOpen = false;
  renderer.ghost = null;
  hud.extra = '';
  renderer.setTrack(view.track);
  const mine = view.state.racers.find((r) => r.id === view.myId);
  if (mine) applyWheelLock(mine.carId);
  if (renderer3d) renderer3d.camMode = prefs.camera;
  ui.clear();
  hud.show(true);
  touchEl.hidden = !touch;
  touchEl.classList.toggle('no-items', !view.state.options.items);
  if (touch && innerHeight > innerWidth) toast('Tourne ton téléphone à l\'horizontale 📱', true);
}

function leaveRace(): void {
  race?.dispose();
  race = null;
  drift = null;
  ghost = null;
  hud.show(false);
  touchEl.hidden = true;
  sound.setEngine(0, false, false);
  startDemo();
}

function openPause(): void {
  if (!race || resultsShown) return;
  pauseOpen = true;
  if (!race.online) race.paused = true;
  touchEl.hidden = true;
  ui.show(ui.pauseScreen(race.online), {
    resume: closePause,
    restart: () => {
      if (lastSolo) startSolo(lastSolo);
    },
    quit: () => {
      if (race?.online) conn?.send({ t: 'leave' });
      else {
        leaveRace();
        showHome();
      }
    },
  });
}

function closePause(): void {
  pauseOpen = false;
  if (race) race.paused = false;
  touchEl.hidden = !touch;
  ui.clear();
}

hud.onMenu = () => (pauseOpen ? closePause() : openPause());
// V : bascule entre la vue 3D et la vue isométrique pendant une course.
addEventListener('keydown', (e) => {
  if (e.code !== 'KeyV' || e.repeat || roam || editor || !renderer3d) return;
  if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
  setView3d(renderer !== renderer3d);
  toast(renderer === renderer3d ? 'Vue 3D' : 'Vue isométrique', true);
});
// C : caméra de poursuite, capot ou pare-chocs (vue 3D).
const CAMERAS = ['Caméra poursuite', 'Caméra capot', 'Caméra pare-chocs'];
addEventListener('keydown', (e) => {
  if (e.code !== 'KeyC' || e.repeat || roam || editor || !renderer3d || renderer !== renderer3d) return;
  if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
  prefs.camera = (prefs.camera + 1) % CAMERAS.length;
  store.set('camera', String(prefs.camera));
  renderer3d.camMode = prefs.camera;
  toast(CAMERAS[prefs.camera], true);
});
controls.onEscape = () => {
  if (race) hud.onMenu();
};

/** Meilleurs tours en solo : fantôme du contre-la-montre et classement en ligne. */
function onMyLap(view: RaceView, ticks: number): void {
  const me = view.state.racers.find((r) => r.id === view.myId);
  if (!me) return;
  if (ghost && lastSolo?.trial) {
    const prev = ghost.bestTicks;
    if (ghost.lapDone(ticks, me.carId)) {
      hud.message(prev ? `RECORD ! −${formatTime(prev - ticks)}` : 'PREMIER TOUR ENREGISTRÉ', 2000, true);
    } else {
      hud.message(`+${formatTime(ticks - prev)} SUR LE FANTÔME`, 1600, true);
    }
  }
  const key = 'best.' + modeKey(view.state.trackId);
  const best = Number(store.get(key, '0'));
  // Le classement en ligne reste celui de la conduite arcade (mêmes règles pour tous).
  if (!view.state.options.sim && isOfficialTrack(view.state.trackId) && (!best || ticks < best)) {
    store.set(key, String(ticks));
    void submitRecord(view.state.trackId, prefs.name || 'Pilote', ticks, me.carId).then((place) => {
      if (place) toast(`Classement : ${place}e meilleur tour sur ${getTrackDef(view.state.trackId).name} !`, true);
    });
  }
}

// ---------- Boucle principale ----------
let last = performance.now();
let lastCountdown = -1;
function soundEvents(events: RaceEvent[], myId: string, meX: number, meY: number): void {
  for (const e of events) {
    if (e.type === 'bump' && Math.hypot(e.x - meX, e.y - meY) < 80) {
      sound.bump(e.power);
      feel.impact(e.power);
      renderer.shake = Math.min(8, e.power / 40);
    }
    if (e.type === 'go') sound.beep(880, 0.4);
    if (e.type === 'finish' && e.id === myId) sound.beep(660, 0.5, 'triangle');
    if (e.type === 'pickup' && e.id === myId) sound.beep(1200, 0.08, 'square', 0.08);
    if (e.type === 'boost' && e.id === myId) sound.beep(180, 0.3, 'sawtooth', 0.1);
    if (e.type === 'item' && e.id === myId) sound.beep(e.item === 'shield' ? 990 : 500, 0.15, 'triangle', 0.1);
    if (e.type === 'spin' && e.id === myId) sound.beep(140, 0.5, 'sawtooth', 0.12);
  }
}

/** Boutons du volant (les menus restent à la souris) : OPTIONS pause, SHARE caméra. */
const wheelPrev: boolean[] = [];
function pollWheelButtons(): void {
  if (!controls.wheel.enabled) return;
  const pad = [...(navigator.getGamepads?.() ?? [])].find((p): p is Gamepad => !!p && isWheelPad(p));
  if (!pad) return;
  const hit = (i: number) => {
    const on = (pad.buttons[i]?.value ?? 0) > 0.5;
    const was = wheelPrev[i];
    wheelPrev[i] = on;
    return on && !was;
  };
  const used = new Set([...controls.wheel.gearButtons, controls.wheel.shiftUpButton, controls.wheel.shiftDownButton, controls.wheel.handbrakeButton]);
  if (!used.has(9) && hit(9) && race) hud.onMenu();
  if (!used.has(8) && hit(8)) {
    dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC', key: 'c' }));
    dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyC', key: 'c' }));
  }
}

function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  padUi.poll(now);
  pollWheelButtons();
  syncCanvases();
  if (roam) {
    roam.frame(now, dt);
    requestAnimationFrame(frame);
    return;
  }
  const view = race ?? demo;
  if (view && !editor) {
    view.update(now);
    const state = view.frame(now);
    const events = view.drainEvents();
    renderer.onEvents(events);
    if (race && ghost && lastSolo?.trial) renderer.ghost = ghost.pose(race.state);
    renderer.draw(state, race ? view.myId : null, dt);
    if (race) {
      hud.onEvents(events, state, race.myId);
      hud.update(race.track, state, race.myId, dt, race.online && conn ? { rtt: conn.rtt } : undefined);
      const me = state.racers.find((r) => r.id === race!.myId);
      soundEvents(events, race.myId, me?.x ?? 0, me?.y ?? 0);
      // Mode drift : score de glisse, encaissé à l'arrivée.
      let driftResult: ui.DriftResult | undefined;
      if (drift && me) {
        for (const e of events) if (e.type === 'wall' && e.id === race.myId) driftWall = Math.max(driftWall, e.power);
        if (state.phase === 'race' && me.finishTick < 0 && !race.paused) {
          driftEvent(drift.step(me, driftWall, dt));
          driftWall = 0;
        }
        if (events.some((e) => e.type === 'finish' && e.id === race!.myId)) driftEvent(drift.bank());
        const best = driftBest(state.trackId);
        hud.drift(drift, best);
        if (state.phase === 'done') {
          const record = drift.total > best;
          if (record) store.set('drift.' + state.trackId, String(drift.total));
          driftResult = { score: drift.total, best: Math.max(best, drift.total), bestCombo: drift.bestCombo, record };
        }
      } else hud.drift(null, 0);
      for (const e of events) {
        if (e.type === 'lap' && e.id === race.myId && !race.online) onMyLap(race, e.ticks);
        if (e.type === 'finish' && e.id === race.myId && !race.online) onMyLap(race, e.lapTicks);
      }
      if (lastSolo?.trial && ghost?.bestTicks && !race.online) hud.extra = `FANTÔME ${formatTime(ghost.bestTicks)}`;
      if (state.phase === 'countdown') {
        const sec = Math.ceil((COUNTDOWN_TICKS - state.tick) / 60);
        if (sec !== lastCountdown && sec > 0) sound.beep(440, 0.15);
        lastCountdown = sec;
      }
      let kerb = false;
      if (me && !me.offroad) {
        const lat = Math.abs(lateralOffset(race.track, me.idx, me.x, me.y));
        kerb = lat > ROAD_WIDTH / 2 - 6 && lat < ROAD_WIDTH / 2 + KERB_WIDTH + 4 && Math.hypot(me.vx, me.vy) > 40;
      }
      feel.update(me ?? null, dt, { kerb, on: state.phase !== 'done' && !pauseOpen });
      hud.gaugeHtml = feel.gauge();
      for (const e of events) {
        if (e.type === 'wall' && e.id === race.myId) {
          feel.impact(e.power);
          renderer.shake = Math.max(renderer.shake, Math.min(7, e.power / 50));
        }
        if (e.type === 'boost' && e.id === race.myId) feel.impact(120);
      }
      if (state.phase === 'done' && !resultsShown) {
        resultsShown = true;
        touchEl.hidden = true;
        ui.show(ui.resultsScreen(race.state, race.myId, race.online, driftResult), {
          again: () => lastSolo && startSolo(lastSolo),
          menu: () => {
            leaveRace();
            showHome();
          },
        });
      }
    } else if (demo && demo.state.phase === 'done') startDemo();
  }
  requestAnimationFrame(frame);
}

startDemo();
showHome();
// Lien d'invitation : on rejoint directement si le pseudo est connu.
const invite = HAS_SERVER ? new URLSearchParams(location.search).get('salle') : null;
if (invite && prefs.name) online().send({ t: 'join', code: invite.toUpperCase() });
requestAnimationFrame(frame);

// Débogage : ?debug expose l'état dans la console.
if (new URLSearchParams(location.search).has('debug')) {
  Object.assign(window, {
    pixelsRacing: {
      get race() {
        return race;
      },
      get room() {
        return room;
      },
      get roam() {
        return roam;
      },
      controls,
      renderer,
    },
  });
}
