/**
 * Tests des traces et des particules (sans navigateur) : elles viennent bien du travail des pneus,
 * ne changent rien à la conduite et ne dépassent jamais leur budget.
 */
import * as THREE from 'three';
import { flatGround, registerSurface, Surface, SURFACES, type SurfaceId } from '../src/physics/ground';
import { RAFALE } from '../src/physics/rafale';
import { heatUp, newWork, surfaceFx, tyreWork } from '../src/physics/surfaceFx';
import { TEMPETE, type CarSpec } from '../src/physics/tempete';
import { NO_INPUT, Vehicle, type DriverInput } from '../src/physics/vehicle';
import type { GroundTextures } from '../src/render/textures';
import { TyreEffects } from '../src/render/tyreEffects';

let failed = 0;
function check(name: string, ok: boolean, info: string): void {
  console.log(`${ok ? '✓' : '✗'} ${name} — ${info}`);
  if (!ok) failed++;
}
const DT = 1 / 60;
const TEX = { albedo: new THREE.DataArrayTexture(), normal: new THREE.DataArrayTexture(), macro: new THREE.DataTexture() } as GroundTextures;

interface Total {
  mark: number;
  smoke: number;
  dust: number;
  debris: number;
  spray: number;
}
/** Roule `T` secondes et additionne ce que produisent les quatre pneus (trace : maximum), une fois passé `after`. */
function drive(surface: SurfaceId, v: number, T: number, input: (t: number) => Partial<DriverInput>, spec: CarSpec = RAFALE, abs = false, after = 0): Total {
  const car = new Vehicle(spec, flatGround(3000, surface));
  car.assists = { ...car.assists, abs, tcs: false };
  car.reset(-1200, 0, 0);
  for (let t = 0; t < 0.5; t += DT) car.update(DT, NO_INPUT);
  car.vel.set(v, 0, 0);
  for (const w of car.wheels) w.omega = v / spec.tyre.radius;
  const sum: Total = { mark: 0, smoke: 0, dust: 0, debris: 0, spray: 0 };
  const heat = [0, 0, 0, 0], k = newWork();
  let time = 0;
  car.onStep = (dt) => {
    time += dt;
    car.wheels.forEach((w, i) => {
      heat[i] = heatUp(heat[i], w, dt);
      if (time < after) return;
      tyreWork(w, surfaceFx(w.surface), Math.hypot(car.vel.x, car.vel.z), heat[i], k);
      sum.mark = Math.max(sum.mark, k.mark);
      sum.smoke += k.smoke * dt;
      sum.dust += k.dust * dt;
      sum.debris += k.debris * dt;
      sum.spray += k.spray * dt;
    });
  };
  for (let t = 0; t < T; t += DT) car.update(DT, { ...NO_INPUT, ...input(t) });
  return sum;
}
const cruise = () => ({ throttle: 0.15 });
const f = (n: number) => n.toFixed(2);

// 1. Asphalte : rouler ne laisse rien ; bloquer les roues marque et fume ; l'ABS marque moins.
{
  // La première seconde (boîte qui passe du point mort au bon rapport) ne compte pas.
  const roll = drive(Surface.Asphalt, 25, 3, cruise, TEMPETE, false, 1);
  const lock = drive(Surface.Asphalt, 25, 1.5, () => ({ brake: 1 }), TEMPETE);
  const abs = drive(Surface.Asphalt, 25, 1.5, () => ({ brake: 1 }), TEMPETE, true);
  const soft = drive(Surface.Asphalt, 25, 1.5, () => ({ brake: 0.25 }), TEMPETE);
  check('Asphalte : rien en roulant', roll.mark < 0.03 && roll.smoke < 0.1 && roll.dust === 0, `trace ${f(roll.mark)}, fumée ${f(roll.smoke)}`);
  check('Asphalte : roues bloquées', lock.mark > 0.8 && lock.smoke > 15, `trace ${f(lock.mark)}, fumée ${f(lock.smoke)}`);
  check('Plus le freinage est fort, plus il marque', soft.mark < abs.mark && abs.mark < lock.mark && abs.smoke < lock.smoke * 0.6, `doux ${f(soft.mark)}, ABS ${f(abs.mark)}, bloqué ${f(lock.mark)}`);
}
// 2. Terre et neige : une roue qui patine projette plus qu'une roue qui roule.
for (const [name, s] of [['Terre', Surface.Dirt], ['Neige', Surface.Snow]] as const) {
  const roll = drive(s, 6, 1.5, cruise), spin = drive(s, 6, 1.5, () => ({ throttle: 1 }));
  const drift = drive(s, 18, 1.5, (t) => ({ steer: 0.8, handbrake: t < 0.8 ? 1 : 0 })), straight = drive(s, 18, 1.5, cruise);
  check(`${name} : trace même en roulant`, roll.mark > 0.4, f(roll.mark));
  check(`${name} : patinage`, spin.debris > roll.debris * 3 && spin.dust > roll.dust * 1.5, `projections ${f(roll.debris)} → ${f(spin.debris)}, nuage ${f(roll.dust)} → ${f(spin.dust)}`);
  check(`${name} : dérive`, drift.debris > straight.debris * 2 && drift.dust > straight.dust, `projections ${f(straight.debris)} → ${f(drift.debris)}`);
}
// 3. La vitesse épaissit le nuage ; l'eau gicle sur le mouillé, la boue ne fait pas de poussière.
{
  const slow = drive(Surface.Dirt, 10, 1, cruise), fast = drive(Surface.Dirt, 30, 1, cruise);
  check('Vitesse et poussière', fast.dust > slow.dust * 2.5, `${f(slow.dust)} → ${f(fast.dust)}`);
  const wet = drive(Surface.WetAsphalt, 25, 1, cruise), mud = drive(Surface.Mud, 15, 1, () => ({ throttle: 1 }));
  check('Sols humides', wet.spray > 20 && mud.dust === 0 && mud.debris > 5, `eau ${f(wet.spray)}, boue ${f(mud.debris)}`);
}
// 4. Surface ajoutée au registre sans champ `fx` : des effets quand même, sans code.
{
  const id = registerSurface({ name: 'cendre', grip: 0.5, rolling: 0.05, rough: 0.2, drag: 0, peakScale: 2, loose: 1, look: { base: 'dirt', color: [0.2, 0.2, 0.2] } });
  check('Surface sans réglage', drive(id, 10, 1, () => ({ throttle: 1 })).dust > 1 && SURFACES.every((_, i) => surfaceFx(i).color.length === 3), surfaceFx(id).mark);
}

/** Session agitée avec ou sans les effets branchés. */
function session(withFx: boolean, surface: SurfaceId, T: number, budget = { marks: 300, particles: 200 }) {
  const car = new Vehicle(RAFALE, flatGround(3000, surface));
  car.reset(0, 0, 0);
  const fx = withFx ? new TyreEffects(car, TEX, 0.235, 4.07, budget) : null;
  let most = 0;
  for (let t = 0; t < T; t += DT) {
    car.update(DT, { ...NO_INPUT, throttle: Math.sin(t) > -0.5 ? 1 : 0, brake: Math.sin(t) < -0.8 ? 1 : 0, steer: Math.sin(t * 0.7) * 0.8 });
    fx?.marks.flush();
    if (fx) most = Math.max(most, fx.particles.alive);
  }
  return { car, fx, most };
}
// 5. Les effets lisent la physique sans la toucher : trajectoire identique au bit près.
{
  const a = session(false, Surface.Dirt, 12).car, b = session(true, Surface.Dirt, 12).car;
  check('Conduite identique avec et sans effets', a.pos.x === b.pos.x && a.pos.z === b.pos.z && a.steerTorque === b.steerTorque, `x ${a.pos.x.toFixed(3)}, volant ${a.steerTorque.toFixed(4)} N·m`);
}
// 6. Budget fixe : la réserve tourne en rond sans grandir, même après des milliers de naissances.
{
  const { fx, most } = session(true, Surface.Snow, 25);
  const g = fx!.marks.mesh.geometry;
  check('Réserves bornées', most <= 200 && fx!.particles.born > 1000 && fx!.marks.count > 600 && g.attributes.position.count === 1200 && g.drawRange.count === 1800, `${fx!.particles.born} naissances, ${most} vivantes au plus ; ${fx!.marks.count} morceaux posés, 300 gardés`);
  let bad = 0;
  for (const name of Object.keys(g.attributes)) for (const v of g.attributes[name].array) if (!Number.isFinite(v)) bad++;
  check('Aucune valeur invalide', bad === 0, `${bad}`);
}
// 7. La trace suit la roue : son bout est sous le contact, à la largeur du pneu, sans trou.
{
  const car = new Vehicle(RAFALE, flatGround(3000, Surface.Snow));
  car.reset(0, 0, 0);
  const fx = new TyreEffects(car, TEX, 0.235, 4.07, { marks: 4000, particles: 50 });
  let gap = 0, off = 0;
  const P = fx.marks.mesh.geometry.attributes.position, I = fx.marks.mesh.geometry.attributes.aInfo;
  for (let t = 0; t < 6; t += DT) car.update(DT, { ...NO_INPUT, throttle: 0.6, steer: t > 2 ? 0.7 : 0 });
  const mid = (v: number) => [(P.getX(v) + P.getX(v + 1)) / 2, (P.getZ(v) + P.getZ(v + 1)) / 2];
  for (let i = 0; i < 4; i++) {
    const c = car.contactOf(i).point;
    let best = 9;
    for (let s = 0; s < fx.marks.count; s++) {
      const [x, z] = mid(s * 4 + 2);
      best = Math.min(best, Math.hypot(x - c.x, z - c.z));
    }
    off = Math.max(off, best);
  }
  // Chaque morceau commence là où un autre finit.
  const ends = new Set(Array.from({ length: fx.marks.count }, (_, s) => mid(s * 4 + 2).map((v) => v.toFixed(3)).join()));
  for (let s = 8; s < fx.marks.count; s++) if (!ends.has(mid(s * 4).map((v) => v.toFixed(3)).join())) gap++;
  check('Trace sous la roue, continue', off < 0.08 && gap <= 4 && I.getZ((fx.marks.count - 1) * 4) === fx.marks.count - 1, `écart ${(off * 100).toFixed(1)} cm à ${(car.speed * 3.6).toFixed(0)} km/h, ${gap} coupure(s) sur ${fx.marks.count}`);
}
// 8. Coût : les effets doivent rester petits devant la physique.
{
  const time = (on: boolean) => {
    const t0 = performance.now();
    session(on, Surface.Dirt, 20, { marks: 24000, particles: 2000 });
    return performance.now() - t0;
  };
  time(true);
  const off = Math.min(time(false), time(false)), on = Math.min(time(true), time(true));
  console.log(`  Coût processeur : ${((on - off) / 20 / 60).toFixed(3)} ms par image (physique seule ${(off / 20 / 60).toFixed(3)} ms)`);
}

console.log(failed ? `\n${failed} test(s) en échec` : '\nTous les tests des effets passent');
process.exit(failed ? 1 : 0);
