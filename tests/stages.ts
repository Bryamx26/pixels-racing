/**
 * Tests des trois spéciales par surface (Causse : gravier, Lacets : asphalte, Col Blanc : neige),
 * sans navigateur : `npm test`. Format valide, tracé praticable (rayons, pentes, pas de tronçons
 * qui se touchent), matières attendues, et un pilote automatique qui adapte sa vitesse à
 * l'adhérence boucle chaque spéciale avec la Rafale.
 */
import { SURFACES } from '../src/physics/ground';
import { RAFALE } from '../src/physics/rafale';
import { NO_INPUT, Vehicle } from '../src/physics/vehicle';
import { Circuit, CIRCUITS } from '../src/track/circuit';
import { CAUSSE } from '../src/track/stages/causse';
import { COL_BLANC } from '../src/track/stages/colBlanc';
import { LACETS } from '../src/track/stages/lacets';
import { validateTrack, type TrackData } from '../src/track/trackData';

let failed = 0;
function check(name: string, ok: boolean, info: string): void {
  console.log(`${ok ? '✓' : '✗'} ${name} — ${info}`);
  if (!ok) failed++;
}
const DT = 1 / 60;

/** Pilote automatique (le même que pour les Trois Vallées) : temps du tour et écart maxi au centre. */
function autopilot(t: TrackData, c: Circuit): { laps: number; time: number; maxOff: number; maxAir: number } {
  const N = c.samples.length;
  const car = new Vehicle(RAFALE, c.ground);
  const s0 = c.samples[0];
  car.reset(s0.x, s0.z, -Math.atan2(s0.tz, s0.tx));
  let idx = 0, t0 = 0, maxOff = 0, laps = 0, time = 0, prev = 0, air = 0, maxAir = 0;
  while (t0 < 600 && laps < 1) {
    idx = c.nearest(car.pos.x, car.pos.z, idx);
    const look = Math.round(Math.max(5, car.speed * 0.8) / 2);
    const tg = c.samples[(idx + look) % N];
    const f = car.forward;
    const dx = tg.x - car.pos.x, dz = tg.z - car.pos.z;
    const ang = Math.atan2(f.x * dz - f.z * dx, f.x * dx + f.z * dz);
    let vmax = 40;
    const here = c.samples[idx].s;
    for (const ft of t.features ?? []) {
      let d = c.posS(ft.at) - here;
      if (d < -c.length / 2) d += c.length;
      const cap = ft.kind === 'jump' || ft.kind === 'crest' ? 75 / 3.6 : 100 / 3.6;
      if (d > -ft.length / 2 && d < 120) vmax = Math.min(vmax, Math.sqrt(cap * cap + 2 * 4 * Math.max(0, d - ft.length / 2)));
    }
    for (let k = 0; k < Math.max(25, car.speed * 3); k++) {
      const s = c.samples[(idx + k) % N];
      const sf = SURFACES[s.road];
      const mu = 0.6 * Math.min(1, (sf.lateral ?? sf.grip) * 1.15) * (sf.grip < 0.3 ? 0.7 : sf.grip < 0.5 ? 0.75 : 1);
      const v = Math.sqrt((9.81 * mu) / Math.max(Math.abs(s.curv), 1e-4));
      vmax = Math.min(vmax, Math.sqrt(v * v + 2 * 9.81 * mu * 0.6 * k * 2));
    }
    const err = vmax - car.speed;
    const sNow = c.samples[idx], wide = Math.abs((car.pos.x - sNow.x) * sNow.rx + (car.pos.z - sNow.z) * sNow.rz) > 1.5 ? 0.25 : 1;
    const beta = car.speed > 3 ? Math.atan2(car.vel.dot(car.right), car.vel.dot(car.forward)) : 0;
    const counter = (beta / RAFALE.steering.maxAngle) * 0.3 * (900 / RAFALE.steering.lockDeg);
    car.update(DT, { ...NO_INPUT, steer: Math.max(-1, Math.min(1, ang * 1.4 + counter)), throttle: err > 0 ? Math.min(1, err * 0.3) * wide : 0, brake: err < -1 ? Math.min(1, -err * 0.12) : 0 });
    t0 += DT;
    const off = car.wheels.every((w) => !w.contact);
    air = off ? air + DT : 0;
    maxAir = Math.max(maxAir, air);
    const s = c.samples[idx];
    maxOff = Math.max(maxOff, Math.abs((car.pos.x - s.x) * s.rx + (car.pos.z - s.z) * s.rz));
    if (prev > N - 40 && idx < 40) (laps++, (time = t0));
    prev = idx;
  }
  return { laps, time, maxOff, maxAir };
}

const STAGES: { t: TrackData; id: string; road: string }[] = [
  { t: CAUSSE, id: 'causse', road: 'gravier' },
  { t: LACETS, id: 'lacets', road: 'asphalte' },
  { t: COL_BLANC, id: 'colblanc', road: 'neige' },
];

for (const { t, id, road } of STAGES) {
  const c = new Circuit(t);
  const S = c.samples, N = S.length;
  const errors = validateTrack(t);
  check(`${t.name} : format`, errors.length === 0 && (CIRCUITS as Record<string, unknown>)[id] === t, errors.join(', ') || `épreuve « ${id} »`);

  // Tracé : aucun virage plus serré qu'une épingle de 18 m, pentes de route de montagne au plus,
  // et deux tronçons éloignés sur la piste restent à plus de 50 m l'un de l'autre.
  let minR = Infinity, maxGrade = 0, minGap = Infinity;
  for (let i = 0; i < N; i++) {
    minR = Math.min(minR, 1 / Math.max(1e-6, Math.abs(S[i].curv)));
    const a = S[(i + N - 10) % N], b = S[(i + 10) % N];
    maxGrade = Math.max(maxGrade, Math.abs(b.y - a.y) / Math.hypot(b.x - a.x, b.z - a.z));
  }
  for (let i = 0; i < N; i += 2)
    for (let j = i + 60; j < N; j += 2) if (N - (j - i) >= 60) minGap = Math.min(minGap, Math.hypot(S[i].x - S[j].x, S[i].z - S[j].z));
  const ys = S.map((s) => s.y);
  check(`${t.name} : tracé`, minR > 18 && maxGrade < 0.14 && minGap > 50 && c.length > 3000, `${(c.length / 1000).toFixed(2)} km, dénivelé ${(Math.max(...ys) - Math.min(...ys)).toFixed(0)} m, rayon mini ${minR.toFixed(0)} m, pente maxi ${(maxGrade * 100).toFixed(1)} %, tronçons à ${minGap.toFixed(0)} m au plus près`);

  // Matière : la chaussée est majoritairement celle de la spéciale, et les bas-côtés suivent.
  const main = S.filter((s) => SURFACES[s.road].name === road).length / N;
  const kinds = [...new Set(S.map((s) => SURFACES[s.road].name))];
  check(`${t.name} : matières`, main > 0.7 && c.props.length >= 10, `${(main * 100).toFixed(0)} % en ${road} (${kinds.join(', ')}), ${c.props.length} objets`);

  const r = autopilot(t, c);
  check(`${t.name} (pilote auto, Rafale)`, r.laps === 1 && r.maxOff < 4.5, `${Math.floor(r.time / 60)} min ${(r.time % 60).toFixed(1)} s, écart maxi ${r.maxOff.toFixed(1)} m, plus long saut ${r.maxAir.toFixed(2)} s`);
}

console.log(failed ? `\n${failed} test(s) en échec` : '\nTous les tests des spéciales passent');
process.exit(failed ? 1 : 0);
