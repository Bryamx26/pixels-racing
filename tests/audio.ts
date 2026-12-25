/**
 * Tests du son (sans navigateur) : le synthétiseur du jeu est rendu sous Node, avec la vraie
 * physique quand il en faut. On mesure des propriétés acoustiques, jamais des valeurs codées en dur.
 */
import { CarSynth } from '../src/audio/dsp/carSynth';
import { EngineSynth } from '../src/audio/dsp/engine';
import { SoundProbe, type AudioFrame } from '../src/audio/frame';
import { I4_RALLY, V8_CROSSPLANE, type EngineProfile } from '../src/audio/profiles';
import { surfaceSounds } from '../src/audio/surfaceSound';
import { flatGround, Surface, type SurfaceId } from '../src/physics/ground';
import { TEMPETE } from '../src/physics/tempete';
import { NO_INPUT, Vehicle } from '../src/physics/vehicle';
import { render, SCENARIOS } from '../tools/audio/render';

let failed = 0;
function check(name: string, ok: boolean, info: string): void {
  console.log(`${ok ? '✓' : '✗'} ${name} — ${info}`);
  if (!ok) failed++;
}
const SR = 48000;
const db = (x: number) => (20 * Math.log10(x + 1e-12)).toFixed(0);

/** Image de simulation figée : moteur à régime et charge constants, voiture arrêtée. */
function still(rpm: number, load: number, over: Partial<AudioFrame> = {}): AudioFrame {
  const wheel = { contact: true, surface: 0, roll: 0, slide: 0, slip: 0, lock: 0, load: 4000, force: 0, texture: 0, thump: 0, bottom: false, side: 1, front: 1 };
  return {
    dt: 1 / 60, rpm, running: true, cranking: false, load, throttle: load, fuelCut: false, limiter: false, spool: 0, gear: 0, clutch: 1, shaftRpm: 0, driveTorque: 0,
    speed: 0, scrape: 0, impact: 0, grind: false, listener: 'exterior', redline: 7000, idle: 900, wheels: [0, 1, 2, 3].map(() => ({ ...wheel })), ...over,
  };
}

/** Échappement seul, `sec` secondes (la première demi-seconde est jetée) ; `side` : sortie gauche seule. */
function exhaust(p: EngineProfile, f: AudioFrame, sec = 2, side = false): Float32Array {
  const e = new EngineSynth(SR, p);
  const out = new Float32Array(Math.round(sec * SR));
  for (let i = 0; i < SR / 2 + out.length; i++) {
    if (i % 128 === 0) e.set(f, 128);
    e.run();
    if (i >= SR / 2) out[i - SR / 2] = side ? e.exL : (e.exL + e.exR) / 2;
  }
  return out;
}

/** Amplitude d'une fréquence (Goertzel). */
function tone(x: Float32Array, hz: number): number {
  const w = (2 * Math.PI * hz) / SR, c = 2 * Math.cos(w);
  let s1 = 0, s2 = 0;
  for (let i = 0; i < x.length; i++) {
    const s = x[i] + c * s1 - s2;
    s2 = s1;
    s1 = s;
  }
  return Math.sqrt(s1 * s1 + s2 * s2 - c * s1 * s2) / x.length;
}
const rms = (x: Float32Array, a = 0, b = x.length) => {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, b - a));
};
/** Part de l'énergie au-dessus de 2 kHz (bandes de 50 Hz). */
function treble(x: Float32Array): number {
  let hi = 0, all = 0;
  for (let hz = 50; hz < 12000; hz += 50) {
    const a = tone(x, hz) ** 2;
    all += a;
    if (hz > 2000) hi += a;
  }
  return hi / all;
}

// 1. Hauteur : la fréquence d'allumage suit le régime (V8 : 4 allumages par tour).
{
  const a = exhaust(V8_CROSSPLANE, still(3000, 0.8));
  const b = exhaust(V8_CROSSPLANE, still(6000, 0.8));
  const fire3 = tone(a, 200), fire6 = tone(b, 400), off = tone(a, 400 * 1.37);
  check('Allumage du V8 au bon régime', fire3 > 4 * off && fire6 > 4 * tone(b, 200 * 1.37), `3000 tr/min : 200 Hz ${db(fire3)} dB ; 6000 tr/min : 400 Hz ${db(fire6)} dB ; hors ordre ${db(off)} dB`);
}
// 2. Signature : chaque ligne du V8 croisé reçoit des allumages irréguliers (180°, 270°, 180°, 90°),
// d'où des ordres 1,5 et 2,5 du vilebrequin à côté de l'allumage (ordre 4). Le 4 cylindres, régulier, n'en a pas.
{
  const v8 = exhaust(V8_CROSSPLANE, still(3000, 0.8), 2, true), i4 = exhaust(I4_RALLY, still(6000, 0.8), 2, true);
  // 3000 tr/min = 50 tours/s : ordre 1,5 = 75 Hz, allumage 200 Hz. 6000 tr/min : ordre 1,5 = 150 Hz, allumage 200 Hz.
  const rV8 = (tone(v8, 75) + tone(v8, 125)) / tone(v8, 200), rI4 = (tone(i4, 150) + tone(i4, 250)) / tone(i4, 200);
  check('Grondement du V8 croisé', rV8 > 0.25 && rV8 > 3 * rI4, `ordres 1,5 + 2,5 / allumage, sortie gauche : V8 ${rV8.toFixed(2)}, 4 cylindres ${rI4.toFixed(2)}`);
}
// 3. Charge : pied levé (injection coupée), l'échappement baisse nettement à régime égal.
{
  const on = rms(exhaust(V8_CROSSPLANE, still(4000, 1))), off = rms(exhaust(V8_CROSSPLANE, still(4000, 0, { throttle: 0, fuelCut: true })));
  check('Pleine charge plus forte que le frein moteur', on > 2.5 * off, `pleine charge ${db(on)} dB, injection coupée ${db(off)} dB`);
}
// 4. Moteur coupé, voiture arrêtée : silence.
{
  const x = exhaust(V8_CROSSPLANE, still(0, 0, { running: false }));
  check('Silence moteur coupé', rms(x) < 1e-4, `${db(rms(x))} dB`);
}

/** Lancée à `v` m/s sur `surface`, puis `input` ; rend le son des pneus seuls (bus pneus). */
function tyres(surface: SurfaceId, v: number, input: Partial<typeof NO_INPUT>, abs: boolean): { tonal: number; peaky: number; grit: number; all: number } {
  const car = new Vehicle(TEMPETE, flatGround(4000, surface));
  car.assists = { ...car.assists, abs };
  car.reset(-1500, 0, 0);
  for (let t = 0; t < 0.5; t += 1 / 60) car.update(1 / 60, NO_INPUT);
  car.vel.set(v, 0, 0);
  for (const w of car.wheels) w.omega = v / TEMPETE.tyre.radius;
  const probe = new SoundProbe(car);
  car.onStep = (dt) => probe.step(dt);
  const synth = new CarSynth(SR, V8_CROSSPLANE);
  const sounds = surfaceSounds();
  const x = new Float32Array(SR);
  let n = 0;
  for (let k = 0; k < 90 && n < x.length; k++) {
    car.update(1 / 60, { ...NO_INPUT, ...input });
    const f = probe.read(1 / 60, 0, 'exterior');
    synth.tyres.forEach((t, i) => t.set(f.wheels[i], sounds[f.wheels[i].surface], 800));
    for (let j = 0; j < 800; j++) {
      let s = 0;
      for (const t of synth.tyres) s += t.run();
      if (k >= 30 && n < x.length) x[n++] = s;
    }
  }
  const y = x.subarray(0, n);
  // Raie : la plus forte composante de 600 à 1300 Hz, rapportée à la moyenne de la bande (bruit = 1 à 2).
  let peak = 0, sum = 0, k = 0;
  for (let hz = 600; hz < 1300; hz += 10, k++) {
    const a = tone(y, hz);
    peak = Math.max(peak, a);
    sum += a;
  }
  return { tonal: peak, peaky: peak / (sum / k), grit: tone(y, 1900) + tone(y, 2300), all: rms(y) };
}
// 5. Crissement : roues bloquées sur l'asphalte = son tonal fort ; sur le gravier, pas de crissement mais des graviers.
{
  const roll = tyres(Surface.Asphalt, 25, { throttle: 0.1 }, true);
  const lock = tyres(Surface.Asphalt, 25, { brake: 1 }, false);
  const grav = tyres(Surface.RallyGravel, 25, { brake: 1 }, false);
  check('Crissement des pneus bloqués', lock.tonal > 6 * roll.tonal, `raie la plus forte 600-1300 Hz : roule ${db(roll.tonal)} dB, bloqué ${db(lock.tonal)} dB`);
  check('Gravier : grains, pas de crissement', grav.peaky < lock.peaky / 2 && grav.grit > 3 * roll.grit, `raie / bande : asphalte bloqué ${lock.peaky.toFixed(1)}, gravier bloqué ${grav.peaky.toFixed(1)} ; grains ${db(grav.grit)} dB (asphalte ${db(roll.grit)} dB)`);
}

// 6. Le son ne touche pas à la conduite : même trajectoire au bit près, sonde branchée ou non.
{
  const run = (probe: boolean) => {
    const car = new Vehicle(TEMPETE, flatGround(3000, Surface.Asphalt));
    car.reset(0, 0, 0);
    const p = probe ? new SoundProbe(car) : null;
    if (p) car.onStep = (dt) => p.step(dt);
    for (let k = 0; k < 300; k++) {
      car.update(1 / 60, { ...NO_INPUT, throttle: 1, steer: k > 150 ? 0.4 : 0 });
      p?.read(1 / 60, 0, 'cockpit');
    }
    return [car.pos.x, car.pos.z, car.vel.x, car.engine.rpm];
  };
  const a = run(false), b = run(true);
  check('Conduite inchangée par le son', a.every((v, i) => v === b[i]), `x ${a[0].toFixed(3)} / ${b[0].toFixed(3)}, régime ${a[3].toFixed(1)} / ${b[3].toFixed(1)}`);
}

// 7. Habitacle : plus sourd que dehors (centre du spectre plus bas).
{
  const s = SCENARIOS.find((x) => x.name === 'tempete-acceleration-exterieur')!;
  const ext = render({ ...s, seconds: 6 }).left, cab = render({ ...s, seconds: 6, listener: () => 'cockpit' }).left;
  // Entre deux passages de rapport (la décharge du turbo, bien audible dedans, fausserait la mesure).
  const te = treble(ext.subarray(SR * 3.6, SR * 4.6)), tc = treble(cab.subarray(SR * 3.6, SR * 4.6));
  check('Habitacle plus sourd', tc < te * 0.5, `énergie au-dessus de 2 kHz : dehors ${(te * 100).toFixed(1)} %, habitacle ${(tc * 100).toFixed(1)} %`);
}

// 8. Tous les extraits : ni NaN ni saturation, et le rendu tient largement dans le temps réel.
{
  let worst = 0, bad = 0, secs = 0, ms = 0;
  for (const s of SCENARIOS.filter((x) => !x.circuit)) {
    const t0 = performance.now();
    const { left, right } = render(s);
    ms += performance.now() - t0;
    secs += s.seconds;
    for (let i = 0; i < left.length; i++) {
      if (!Number.isFinite(left[i]) || !Number.isFinite(right[i])) bad++;
      worst = Math.max(worst, Math.abs(left[i]), Math.abs(right[i]));
    }
  }
  check('Extraits propres', bad === 0 && worst < 0.999, `${SCENARIOS.length} extraits, crête ${worst.toFixed(2)}, ${bad} valeurs invalides`);
  // Synthèse seule (sans physique) : une seconde de son doit coûter bien moins d'une seconde.
  const synth = new CarSynth(SR, V8_CROSSPLANE);
  synth.setSurfaces(surfaceSounds());
  const f = still(5000, 1, { speed: 30 });
  f.wheels.forEach((w) => ((w.roll = 30), (w.slide = 3), (w.slip = 1.3)));
  synth.setFrame(f);
  const L = new Float32Array(128), R = new Float32Array(128);
  const t0 = performance.now();
  for (let i = 0; i < SR / 128; i++) synth.render(L, R, 128);
  const one = performance.now() - t0;
  check('Coût du son', one < 150, `1 s de son en ${one.toFixed(0)} ms (synthèse seule, tout actif) ; extraits avec physique : ${secs} s en ${(ms / 1000).toFixed(1)} s`);
}

if (failed) {
  console.log(`\n${failed} test(s) en échec`);
  process.exit(1);
}
console.log('\nTous les tests du son passent.');
