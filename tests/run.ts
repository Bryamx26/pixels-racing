/**
 * Tests de la physique (sans navigateur) : `npm test`.
 * Chaque test vérifie un comportement mesurable d'une vraie voiture de ce gabarit.
 */
import { flatGround, Surface } from '../src/physics/ground';
import { Circuit, CRETES, VAL_DORAGE } from '../src/track/circuit';
import { RAFALE } from '../src/physics/rafale';
import { corners } from '../src/ui/paceNotes';
import type { CarSpec } from '../src/physics/tempete';
import { TEMPETE } from '../src/physics/tempete';
import { NO_INPUT, Vehicle, type DriverInput } from '../src/physics/vehicle';

let failed = 0;
function check(name: string, ok: boolean, info: string): void {
  console.log(`${ok ? '✓' : '✗'} ${name} — ${info}`);
  if (!ok) failed++;
}

function newCar(walls = flatGround(8000).walls, surface = Surface.Asphalt) {
  const car = new Vehicle(TEMPETE, flatGround(8000, surface, walls));
  car.reset(-3000, 0, 0);
  return car;
}
const run = (car: Vehicle, s: number, inp: Partial<DriverInput>, each?: (t: number) => boolean | void) => {
  const input = { ...NO_INPUT, ...inp };
  for (let t = 0; t < s; t += 1 / 60) {
    car.update(1 / 60, input);
    if (each?.(t)) return t;
  }
  return s;
};
/** Monte en vitesse jusqu'à `kmh`. */
const reach = (car: Vehicle, kmh: number) => run(car, 60, { throttle: 1 }, () => car.speed * 3.6 >= kmh);

// 1. Au repos : hauteur de caisse et charges.
{
  const car = newCar();
  run(car, 2, {});
  const loads = car.wheels.map((w) => w.load);
  const total = loads.reduce((a, b) => a + b, 0);
  check('Repos', Math.abs(total - TEMPETE.mass * 9.81) < 300 && car.vel.length() < 0.01, `charge ${total.toFixed(0)} N, avant ${((100 * (loads[0] + loads[1])) / total).toFixed(0)} %`);
}
// 2. Accélérations.
{
  const car = newCar();
  const t100 = reach(car, 100);
  const t200 = t100 + reach(car, 200);
  check('0-100 km/h', t100 > 3 && t100 < 4.8, `${t100.toFixed(2)} s`);
  check('0-200 km/h', t200 > 9.5 && t200 < 14, `${t200.toFixed(2)} s`);
}
// 3. Freinage 100 → 0 avec ABS.
{
  const car = newCar();
  reach(car, 100);
  const x0 = car.pos.x;
  run(car, 10, { brake: 1 }, () => car.speed < 0.3);
  const d = car.pos.x - x0;
  check('Freinage 100-0 (ABS)', d > 30 && d < 42, `${d.toFixed(1)} m`);
}
// 3 bis. Freins sans ABS : le répartiteur fait bloquer l'avant avant l'arrière, et un freinage
// appuyé en courbe ne fait pas partir la voiture en tête-à-queue.
{
  const noAbs = () => {
    const car = newCar();
    car.assists = { ...car.assists, abs: false };
    reach(car, 100);
    return car;
  };
  let car = noAbs(), frontFirst = false, rearFirst = false;
  run(car, 4, { brake: 1 }, () => {
    const f = car.wheels[0].omega < 1, r = car.wheels[2].omega < 1;
    if (r && !frontFirst) rearFirst = true;
    if (f && !rearFirst) frontFirst = true;
    return f || r;
  });
  check('Sans ABS : l\'avant bloque d\'abord', frontFirst && !rearFirst, frontFirst ? 'roues avant' : 'roues arrière');
  let worst = 0;
  for (const brake of [0.6, 0.8, 1]) {
    car = noAbs();
    run(car, 3, { steer: 0.07, throttle: 0.35, hands: 'position' });
    run(car, 3, { steer: 0.07, brake, hands: 'position' }, () => {
      worst = Math.max(worst, Math.abs(Math.atan2(car.vel.dot(car.right), car.vel.dot(car.forward))));
      return car.speed < 3;
    });
  }
  check('Sans ABS : freinage appuyé en courbe', worst < 0.2, `dérive maxi ${((worst * 180) / Math.PI).toFixed(1)}°`);
}
// 4. Virage stabilisé : accélération latérale maxi.
{
  const car = newCar();
  reach(car, 80);
  let maxG = 0;
  run(car, 6, { steer: 0.12, throttle: 0.35 }, (t) => {
    if (t > 2) maxG = Math.max(maxG, Math.abs(car.speed * car.angVel.y) / 9.81);
  });
  check('Virage (g latéral)', maxG > 0.8 && maxG < 1.25 && car.up.y > 0.95, `${maxG.toFixed(2)} g, ${(car.speed * 3.6).toFixed(0)} km/h`);
}
// 5. Coup de volant à 120 km/h puis volant au centre : la voiture se rétablit.
{
  const car = newCar();
  reach(car, 120);
  run(car, 0.6, { steer: 0.1, throttle: 0.2 });
  run(car, 4, { steer: 0, throttle: 0.2 });
  check('Stabilité (coup de volant)', Math.abs(car.angVel.y) < 0.05 && car.up.y > 0.98, `lacet ${car.angVel.y.toFixed(3)} rad/s, ${(car.speed * 3.6).toFixed(0)} km/h`);
}
// 6. Frein à main : l'arrière décroche.
{
  const car = newCar();
  reach(car, 70);
  let maxYaw = 0;
  run(car, 1.2, { steer: 0.2, handbrake: 1 }, () => void (maxYaw = Math.max(maxYaw, Math.abs(car.angVel.y))));
  check('Frein à main (survirage)', maxYaw > 0.6, `lacet maxi ${maxYaw.toFixed(2)} rad/s`);
}
// 7. Herbe : moins d'adhérence et plus de résistance.
{
  const car = newCar(undefined, Surface.Grass);
  const t = reach(car, 100);
  check('Herbe (0-100 plus lent)', t > 5, `${t.toFixed(2)} s`);
}
// 8. Boîte en H : passer la 1re sans débrayer craque, en débrayant ça passe.
{
  const car = newCar();
  car.assists = { ...car.assists, gearbox: 'manual', autoClutch: false };
  run(car, 0.2, { hGear: 1 });
  const refused = car.gear === 0;
  run(car, 0.2, { hGear: 0 });
  run(car, 0.3, { hGear: 1, clutch: 1 });
  const engaged = car.gear === 1;
  // Démarrage en lâchant l'embrayage avec un filet de gaz.
  let c = 1;
  run(car, 3, { hGear: 1, clutch: 1, throttle: 0.3 }, () => {
    c = Math.max(0, c - 1 / 90);
    car.update(0, { ...NO_INPUT, hGear: 1, clutch: c, throttle: 0.3 });
  });
  for (let i = 0; i < 180; i++) {
    c = Math.max(0, c - 1 / 90);
    car.update(1 / 60, { ...NO_INPUT, hGear: 1, clutch: c, throttle: 0.35 });
  }
  check('Boîte en H', refused && engaged && car.speed > 3 && car.engine.running, `refus sans embrayage ${refused}, 1re ${engaged}, ${(car.speed * 3.6).toFixed(0)} km/h`);
  // Calage : embrayage lâché d'un coup sans gaz, en 3e, à l'arrêt.
  const car2 = newCar();
  car2.assists = { ...car2.assists, gearbox: 'manual', autoClutch: false };
  run(car2, 0.3, { hGear: 3, clutch: 1 });
  run(car2, 2, { hGear: 3, clutch: 0 });
  check('Calage', !car2.engine.running, `moteur ${car2.engine.running ? 'tourne' : 'calé'}`);
}
// 9. Choc frontal contre un mur à 60 km/h : l'avant s'écrase, la voiture s'arrête sans rebondir.
{
  // Mur perpendiculaire à x en x = -2960 (normale vers −x, côté voiture).
  const wall = [{ ax: -2960, az: -50, bx: -2960, bz: 50, y0: -1, y1: 2 }];
  const car = newCar(wall);
  run(car, 30, { throttle: 1 }, () => car.speed * 3.6 >= 60);
  car.update(1 / 60, NO_INPUT);
  let minV = 99;
  run(car, 3, { brake: 0 }, () => void (minV = Math.min(minV, car.speed)));
  const front = car.nodes.filter((n) => n.zone === 'front').reduce((a, n) => Math.max(a, Math.hypot(n.dx, n.dy, n.dz)), 0);
  check('Choc frontal 60 km/h', front > 0.15 && minV > -4 && car.engineDamage > 0, `écrasement ${(front * 100).toFixed(0)} cm, rebond ${(-minV * 3.6).toFixed(0)} km/h, moteur ${(car.engineDamage * 100).toFixed(0)} %`);
}

// 10. Circuit : un pilote automatique prudent boucle un tour sans toucher les murs.
{
  const c = new Circuit(VAL_DORAGE);
  const car = new Vehicle(TEMPETE, c.ground);
  const N = c.samples.length;
  const s0 = c.samples[0];
  car.reset(s0.x, s0.z, -Math.atan2(s0.tz, s0.tx));
  let idx = 0, t = 0, maxOff = 0, laps = 0, lapTime = 0, prev = 0;
  while (t < 200 && laps < 1) {
    idx = c.nearest(car.pos.x, car.pos.z, idx);
    const look = Math.round(Math.max(6, car.speed * 0.9) / 2);
    const tg = c.samples[(idx + look) % N];
    const f = car.forward;
    const dx = tg.x - car.pos.x, dz = tg.z - car.pos.z;
    const ang = Math.atan2(f.x * dz - f.z * dx, f.x * dx + f.z * dz);
    let maxC = 0;
    for (let k = 0; k < Math.max(20, car.speed * 2.2); k++) maxC = Math.max(maxC, Math.abs(c.samples[(idx + k) % N].curv));
    const err = Math.sqrt((9.81 * 0.95) / Math.max(maxC, 1e-4)) - car.speed;
    car.update(1 / 60, { ...NO_INPUT, steer: Math.max(-1, Math.min(1, ang * 1.2)), throttle: err > 0 ? Math.min(1, err * 0.3) : 0, brake: err < -1 ? Math.min(1, -err * 0.12) : 0 });
    t += 1 / 60;
    const s = c.samples[idx];
    maxOff = Math.max(maxOff, Math.abs((car.pos.x - s.x) * s.rx + (car.pos.z - s.z) * s.rz));
    if (prev > N - 40 && idx < 40) (laps++, (lapTime = t));
    prev = idx;
  }
  const dmg = Math.max(...car.nodes.map((n) => Math.hypot(n.dx, n.dy, n.dz)));
  check('Tour du Val d\'Orage (pilote auto)', laps === 1 && maxOff < 4 && dmg === 0, `${lapTime.toFixed(1)} s, écart maxi ${maxOff.toFixed(1)} m, dégâts ${dmg.toFixed(2)} m`);
  // Murs orientés vers la piste : on fonce dans le rail extérieur de l'épingle, la voiture reste dedans.
  const sh = c.samples[330];
  car.repair();
  car.reset(sh.x, sh.z, -Math.atan2(sh.tz, sh.tx));
  run(car, 12, { throttle: 1 });
  idx = c.nearest(car.pos.x, car.pos.z);
  const s = c.samples[idx];
  const off = (car.pos.x - s.x) * s.rx + (car.pos.z - s.z) * s.rz;
  const lim = c.def.halfWidth + 1.3 + Math.max(s.runL, s.runR);
  check('Rails de sécurité', Math.abs(off) < lim + 0.5 && car.engineDamage > 0, `écart ${off.toFixed(1)} m (mur à ${lim.toFixed(1)} m), moteur ${(car.engineDamage * 100).toFixed(0)} %`);
}

// 11. Rallye : la Rafale R5 tient mieux la terre que la Tempête (pneus terre, 4 roues motrices).
{
  // Volant fixe, gaz de plus en plus ouverts : accélération latérale maxi tenue avant la glisse.
  const grip = (spec: CarSpec) => {
    const car = new Vehicle(spec, flatGround(4000, Surface.Dirt));
    car.reset(0, 0, 0);
    let best = 0;
    for (let t = 0; t < 40; t += 1 / 60) {
      const v = car.vel.length();
      const target = 6 + t * 0.6;
      car.update(1 / 60, { ...NO_INPUT, steer: 0.12 * (900 / spec.steering.lockDeg), throttle: Math.max(0, Math.min(1, (target - v) * 0.4)) });
      const slip = Math.abs(Math.atan2(car.vel.dot(car.right), car.vel.dot(car.forward)));
      if (v > 5 && slip > 0.12) break;
      best = Math.max(best, Math.abs(car.angVel.y) * v);
    }
    return best / 9.81;
  };
  const r = grip(RAFALE), tp = grip(TEMPETE);
  check('Terre : adhérence latérale', r > tp + 0.03 && r > 0.55, `Rafale ${r.toFixed(2)} g, Tempête ${tp.toFixed(2)} g`);
}
// 12. Spéciale des Crêtes : tracé en terre, notes du copilote, et un tour au pilote automatique.
{
  const c = new Circuit(CRETES);
  const N = c.samples.length;
  const s0 = c.samples[0];
  const surf = c.ground.sample(s0.x, s0.z, s0.y + 2).surface;
  const notes = corners(c);
  const hair = notes.filter((n) => n.call.includes('épingle')).length;
  check('Spéciale : route en terre et notes', surf === Surface.Dirt && notes.length > 20 && hair >= 2, `${(c.length / 1000).toFixed(2)} km, ${notes.length} notes dont ${hair} épingles, ex. « ${notes[3].call} »`);
  const car = new Vehicle(RAFALE, c.ground);
  car.reset(s0.x, s0.z, -Math.atan2(s0.tz, s0.tx));
  let idx = 0, t = 0, maxOff = 0, laps = 0, lapTime = 0, prev = 0;
  while (t < 400 && laps < 1) {
    idx = c.nearest(car.pos.x, car.pos.z, idx);
    const look = Math.round(Math.max(5, car.speed * 0.8) / 2);
    const tg = c.samples[(idx + look) % N];
    const f = car.forward;
    const dx = tg.x - car.pos.x, dz = tg.z - car.pos.z;
    const ang = Math.atan2(f.x * dz - f.z * dx, f.x * dx + f.z * dz);
    let maxC = 0;
    for (let k = 0; k < Math.max(20, car.speed * 2.4); k++) maxC = Math.max(maxC, Math.abs(c.samples[(idx + k) % N].curv));
    const err = Math.sqrt((9.81 * 0.62) / Math.max(maxC, 1e-4)) - car.speed;
    car.update(1 / 60, { ...NO_INPUT, steer: Math.max(-1, Math.min(1, ang * 1.4)), throttle: err > 0 ? Math.min(1, err * 0.3) : 0, brake: err < -1 ? Math.min(1, -err * 0.12) : 0 });
    t += 1 / 60;
    const s = c.samples[idx];
    maxOff = Math.max(maxOff, Math.abs((car.pos.x - s.x) * s.rx + (car.pos.z - s.z) * s.rz));
    if (prev > N - 40 && idx < 40) (laps++, (lapTime = t));
    prev = idx;
  }
  const dmg = Math.max(...car.nodes.map((n) => Math.hypot(n.dx, n.dy, n.dz)));
  check('Spéciale des Crêtes (pilote auto, Rafale)', laps === 1 && maxOff < c.def.halfWidth && dmg === 0, `${Math.floor(lapTime / 60)} min ${(lapTime % 60).toFixed(1)} s, écart maxi ${maxOff.toFixed(1)} m, dégâts ${dmg.toFixed(2)} m`);
}

console.log(failed ? `\n${failed} test(s) en échec` : '\nTous les tests passent');
process.exit(failed ? 1 : 0);
