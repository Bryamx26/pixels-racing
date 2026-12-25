/**
 * Extraits sonores rendus hors navigateur, à partir de la vraie physique : la voiture roule sous
 * Node, la sonde lit chaque pas, le synthétiseur du jeu rend l'audio. `npm run audio:extraits`
 * écrit des WAV (et des MP3 si ffmpeg est là) dans tools/audio/out/.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SoundProbe, type Listener } from '../../src/audio/frame';
import { CarSynth } from '../../src/audio/dsp/carSynth';
import { I4_RALLY, V8_CROSSPLANE, type EngineProfile } from '../../src/audio/profiles';
import { surfaceSounds } from '../../src/audio/surfaceSound';
import { flatGround, Surface, type SurfaceId, type Wall } from '../../src/physics/ground';
import { RAFALE } from '../../src/physics/rafale';
import { TEMPETE, type CarSpec } from '../../src/physics/tempete';
import { NO_INPUT, Vehicle, type DriverInput } from '../../src/physics/vehicle';
import { Circuit, CRETES, VAL_DORAGE } from '../../src/track/circuit';

const SR = 48000;
const DT = 1 / 60;
const OUT = join(dirname(fileURLToPath(import.meta.url)), 'out');

export interface Scenario {
  name: string;
  spec: CarSpec;
  profile: EngineProfile;
  surface: SurfaceId;
  seconds: number;
  input: (t: number, car: Vehicle) => Partial<DriverInput>;
  listener?: (t: number) => Listener;
  setup?: (car: Vehicle) => void;
  walls?: Wall[];
  abs?: boolean;
  /** Sur une vraie piste (relief, bas-côtés, vibreurs) plutôt qu'un sol plat. */
  circuit?: Circuit;
}

/** Pilote automatique (comme tests/run.ts), plus engagé : `grip` = virage visé, en g. */
function pilot(c: Circuit, grip: number): (t: number, car: Vehicle) => Partial<DriverInput> {
  const N = c.samples.length;
  let idx = 0;
  return (_t, car) => {
    idx = c.nearest(car.pos.x, car.pos.z, idx);
    const tg = c.samples[(idx + Math.round(Math.max(5, car.speed * 0.8) / 2)) % N];
    const f = car.forward, dx = tg.x - car.pos.x, dz = tg.z - car.pos.z;
    const ang = Math.atan2(f.x * dz - f.z * dx, f.x * dx + f.z * dz);
    let maxC = 0;
    for (let k = 0; k < Math.max(20, car.speed * 2.4); k++) maxC = Math.max(maxC, Math.abs(c.samples[(idx + k) % N].curv));
    const err = Math.sqrt((9.81 * grip) / Math.max(maxC, 1e-4)) - car.speed;
    return { steer: Math.max(-1, Math.min(1, ang * 1.4)), throttle: err > 0 ? Math.min(1, err * 0.3) : 0, brake: err < -1 ? Math.min(1, -err * 0.12) : 0 };
  };
}

/** Rend un scénario : signal stéréo et courbes de la simulation, pour les tests. */
export function render(s: Scenario): { left: Float32Array; right: Float32Array; log: { t: number; rpm: number; speed: number; gear: number; slide: number; impact: number }[] } {
  const car = new Vehicle(s.spec, s.circuit?.ground ?? flatGround(8000, s.surface, s.walls ?? []));
  car.assists = { ...car.assists, abs: s.abs ?? true };
  const s0 = s.circuit?.samples[0];
  if (s0) car.reset(s0.x, s0.z, -Math.atan2(s0.tz, s0.tx));
  else car.reset(-3500, 0, 0);
  for (let t = 0; t < 0.5; t += DT) car.update(DT, NO_INPUT);
  s.setup?.(car);
  const probe = new SoundProbe(car);
  car.onStep = (dt) => probe.step(dt);
  const synth = new CarSynth(SR, s.profile);
  synth.setSurfaces(surfaceSounds());
  const frames = Math.round(s.seconds / DT);
  const per = SR * DT;
  const left = new Float32Array(Math.ceil(frames * per) + 1), right = new Float32Array(left.length);
  const log = [];
  let pos = 0, acc = 0;
  for (let k = 0; k < frames; k++) {
    const t = k * DT;
    car.update(DT, { ...NO_INPUT, ...s.input(t, car) });
    let impact = 0;
    for (const i of car.impacts) impact = Math.max(impact, i.power);
    const f = probe.read(DT, impact, s.listener?.(t) ?? 'exterior');
    synth.setFrame(f);
    acc += per;
    const n = Math.floor(acc);
    acc -= n;
    // Blocs de 128 comme dans le navigateur.
    for (let j = 0; j < n; j += 128) {
      const m = Math.min(128, n - j);
      synth.render(left, right, m, pos);
      pos += m;
    }
    log.push({ t, rpm: f.rpm, speed: f.speed, gear: f.gear, slide: f.wheels.reduce((a, w) => a + w.slide, 0), impact });
  }
  return { left: left.subarray(0, pos), right: right.subarray(0, pos), log };
}

export function wav(left: Float32Array, right: Float32Array): Buffer {
  const n = left.length;
  const b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 4, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(2, 22);
  b.writeUInt32LE(SR, 24);
  b.writeUInt32LE(SR * 4, 28);
  b.writeUInt16LE(4, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, left[i])) * 32767), 44 + i * 4);
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, right[i])) * 32767), 46 + i * 4);
  }
  return b;
}

const ramp = (t: number, a: number, b: number) => Math.max(0, Math.min(1, (t - a) / (b - a)));

export const SCENARIOS: Scenario[] = [
  {
    name: 'tempete-demarrage-coups-de-gaz',
    spec: TEMPETE,
    profile: V8_CROSSPLANE,
    surface: Surface.Asphalt,
    seconds: 11,
    setup: (car) => {
      car.engine.running = false;
      car.engine.omega = 0;
      car.gear = 0;
      car.assists = { ...car.assists, gearbox: 'manual', autoClutch: true };
    },
    // Démarreur, ralenti, trois coups de gaz, rupteur, puis levée de pied.
    input: (t) => ({
      starter: t > 0.3 && t < 1.2,
      brake: 1,
      throttle: (t > 3 && t < 3.25) || (t > 4.5 && t < 4.9) ? 1 : t > 6 && t < 8.6 ? 1 : 0,
      hGear: 0,
    }),
  },
  {
    name: 'tempete-acceleration-exterieur',
    spec: TEMPETE,
    profile: V8_CROSSPLANE,
    surface: Surface.Asphalt,
    seconds: 16,
    abs: false,
    // Pleine charge de 0 à ~230 km/h, levée de pied, puis freinage roues bloquées (sans ABS).
    input: (t) => ({ throttle: t < 10.5 ? Math.min(1, t * 2) : 0, brake: t > 12 ? 1 : 0 }),
  },
  {
    name: 'tempete-acceleration-habitacle',
    spec: TEMPETE,
    profile: V8_CROSSPLANE,
    surface: Surface.Asphalt,
    seconds: 12,
    listener: () => 'cockpit',
    input: (t) => ({ throttle: t < 9 ? Math.min(1, t * 2) : 0, brake: t > 10 ? 0.6 : 0 }),
  },
  {
    name: 'tempete-derapage-asphalte',
    spec: TEMPETE,
    profile: V8_CROSSPLANE,
    surface: Surface.Asphalt,
    seconds: 9,
    setup: (car) => {
      car.vel.set(22, 0, 0);
      for (const w of car.wheels) w.omega = 22 / TEMPETE.tyre.radius;
    },
    input: (t) => ({ steer: t > 1 && t < 6 ? 0.9 * Math.sin(Math.min(1, (t - 1) * 2) * 1.57) : 0, throttle: t > 1.2 && t < 5.5 ? 0.9 : 0.1 }),
  },
  {
    name: 'rafale-speciale-gravier',
    spec: RAFALE,
    profile: I4_RALLY,
    surface: Surface.RallyGravel,
    seconds: 16,
    // Départ arraché, montée des rapports, levée (anti-lag), frein à main et glisse, relance.
    input: (t) => ({
      throttle: t < 7 ? 1 : t < 8.2 ? 0 : t < 11 ? 0.9 : t < 12 ? 0 : 1,
      steer: t > 8 && t < 11 ? 0.7 : t > 11 && t < 12.5 ? -0.5 : 0,
      handbrake: t > 8.2 && t < 8.9 ? 1 : 0,
      brake: t > 7 && t < 8 ? 0.7 : 0,
    }),
  },
  {
    name: 'rafale-habitacle-terre',
    spec: RAFALE,
    profile: I4_RALLY,
    surface: Surface.Dirt,
    seconds: 12,
    listener: () => 'cockpit',
    input: (t) => ({ throttle: t < 6 ? 1 : t < 7 ? 0 : t < 12 ? 1 : 0, steer: t > 7 && t < 10 ? 0.5 * Math.sin(t * 2) : 0 }),
  },
  {
    name: 'rafale-neige',
    spec: RAFALE,
    profile: I4_RALLY,
    surface: Surface.Snow,
    seconds: 10,
    input: (t) => ({ throttle: t < 6 ? 0.8 : t < 7 ? 0 : 0.7, steer: t > 5 && t < 9 ? 0.6 : 0 }),
  },
  {
    name: 'tempete-choc-mur',
    spec: TEMPETE,
    profile: V8_CROSSPLANE,
    surface: Surface.Asphalt,
    seconds: 7,
    walls: [{ ax: -3400, az: -20, bx: -3400, bz: 20, y0: 0, y1: 1.2 }].map((w) => ({ ...w, ax: -3480, bx: -3480 })),
    setup: (car) => {
      car.vel.set(16, 0, 0);
      for (const w of car.wheels) w.omega = 16 / TEMPETE.tyre.radius;
    },
    input: (t) => ({ throttle: t < 2 ? 0.3 : 0 }),
  },
];
void ramp;

// Deux pistes complètes, avec leur relief, au pilote automatique : la caméra passe de dehors à dedans.
{
  const cretes = new Circuit(CRETES), val = new Circuit(VAL_DORAGE);
  SCENARIOS.push(
    { name: 'rafale-cretes-pilote-auto', spec: RAFALE, profile: I4_RALLY, surface: Surface.Dirt, circuit: cretes, seconds: 40, input: pilot(cretes, 0.72), listener: (t) => (t < 20 ? 'exterior' : 'cockpit') },
    { name: 'tempete-val-dorage-pilote-auto', spec: TEMPETE, profile: V8_CROSSPLANE, surface: Surface.Asphalt, circuit: val, seconds: 40, input: pilot(val, 1.05), listener: (t) => (t < 20 ? 'exterior' : 'cockpit') },
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(OUT, { recursive: true });
  const only = process.argv[2];
  for (const s of SCENARIOS) {
    if (only && !s.name.includes(only)) continue;
    const t0 = performance.now();
    const { left, right, log } = render(s);
    const ms = performance.now() - t0;
    const file = join(OUT, `${s.name}.wav`);
    writeFileSync(file, wav(left, right));
    let peak = 0, sum = 0;
    for (let i = 0; i < left.length; i++) {
      peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
      sum += left[i] * left[i];
    }
    const last = log[log.length - 1];
    const maxKmh = Math.max(...log.map((l) => l.speed)) * 3.6;
    const impacts = log.filter((l) => l.impact > 0.04).length;
    console.log(`${s.name}: ${s.seconds} s rendues en ${(ms / 1000).toFixed(1)} s, crête ${peak.toFixed(2)}, RMS ${Math.sqrt(sum / left.length).toFixed(3)}, ${maxKmh.toFixed(0)} km/h maxi, rapport final ${last.gear}, chocs ${impacts}`);
    try {
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-b:a', '192k', file.replace(/\.wav$/, '.mp3')]);
    } catch {
      /* pas de ffmpeg : les WAV suffisent */
    }
  }
}
