/**
 * Tests du volant et du retour de force : les 12 situations demandées, sans navigateur.
 *
 * « G29 virtuel » : un volant avec son inertie, son frottement et un moteur de 2,1 N·m, branché
 * sur la VRAIE chaîne du jeu (physique → FfbSignal → moteur → angle → physique) avec le retard
 * d'une liaison USB. Lâcher les mains veut donc dire ici la même chose que sur le vrai volant.
 */
import { shape, tiltSteer, unshape } from '../src/input/touch';
import { FfbEffects } from '../src/input/ffbEffects';
import { FfbSignal, sensitive, softClip, type FfbTuning } from '../src/input/ffbSignal';
import { flatGround, Surface, type Wall } from '../src/physics/ground';
import { RAFALE } from '../src/physics/rafale';
import { circuitRelief } from '../src/physics/relief';
import { FORCE_KEYS } from '../src/physics/steeringForces';
import { surfaceFfb } from '../src/physics/surfaceFfb';
import { TEMPETE } from '../src/physics/tempete';
import { NO_INPUT, Vehicle, type DriverInput } from '../src/physics/vehicle';

let failed = 0;
export function check(name: string, ok: boolean, info: string): void {
  console.log(`${ok ? '✓' : '✗'} ${name} — ${info}`);
  if (!ok) failed++;
}
const DEG = 180 / Math.PI;

class Rig {
  car: Vehicle;
  sig = new FfbSignal();
  angle = 0;
  vel = 0;
  motor = 0;
  queue: number[] = [0, 0, 0]; // 3 × 4 ms de retard
  log: { t: number; deg: number; f: number; nm: number; yaw: number }[] = [];
  t = 0;
  /** Demi-course du volant de cette voiture (rad). */
  readonly half: number;
  constructor(readonly surface = Surface.Asphalt, spec = TEMPETE, tuning: Partial<FfbTuning> = {}, walls: Wall[] = []) {
    this.half = (spec.steering.lockDeg / 360) * Math.PI;
    Object.assign(this.sig.tuning, tuning);
    this.car = new Vehicle(spec, flatGround(3000, surface, walls));
    this.car.reset(-1200, 0, 0);
  }
  /** `hold` : angle tenu par le pilote (degrés), ou null = mains lâchées. */
  run(s: number, hold: number | null | ((t: number) => number), inp: Partial<DriverInput> = {}, target?: number): this {
    const dt = 0.004;
    for (let t = 0; t < s; t += dt) {
      const prev = this.angle;
      if (hold === null) {
        for (let k = 0; k < 4; k++) {
          const h = 0.001, J = 0.022;
          this.vel += ((this.motor * 2.1) / J) * h;
          const dry = (0.12 / J) * h;
          this.vel = Math.abs(this.vel) < dry ? 0 : this.vel - Math.sign(this.vel) * dry;
          this.angle += this.vel * h;
        }
      } else {
        const want = (typeof hold === 'number' ? hold : hold(t)) / DEG;
        this.angle += Math.max(-10 * dt, Math.min(10 * dt, want - this.angle));
        this.vel = (this.angle - prev) / dt;
      }
      let th = inp.throttle ?? 0, br = inp.brake ?? 0;
      if (target !== undefined) {
        const e = target / 3.6 - this.car.speed;
        th = Math.max(0, Math.min(1, e * 0.4));
        br = 0;
      }
      this.car.update(dt, { ...NO_INPUT, ...inp, throttle: th, brake: br, steer: this.angle / this.half });
      this.queue.push(this.sig.update(this.car.steerTorque, this.vel, this.car.speed, dt, { center: this.car.centerTorque, surface: surfaceFfb(this.surface) }));
      this.motor = this.queue.shift()!;
      this.t += dt;
      this.log.push({ t: this.t, deg: this.angle * DEG, f: this.motor, nm: this.car.steerTorque, yaw: this.car.angVel.y });
    }
    return this;
  }
  to(kmh: number): this {
    while (this.car.speed * 3.6 < kmh) this.run(0.2, 0, { throttle: 1 });
    this.log = [];
    return this;
  }
  get deg() { return this.angle * DEG; }
  last(s: number) { return this.log.slice(-Math.round(s / 0.004)); }
  mean(s: number, k: 'f' | 'nm' | 'deg' = 'nm') { const l = this.last(s); return l.reduce((a, b) => a + b[k], 0) / l.length; }
  /** Vibration : écart-type après retrait de la moyenne glissante (60 ms). */
  buzz(s: number) {
    const l = this.last(s).map((x) => x.nm);
    let e = 0, n = 0;
    for (let i = 8; i < l.length - 8; i++) { let m = 0; for (let k = -7; k <= 7; k++) m += l[i + k]; e += (l[i] - m / 15) ** 2; n++; }
    return Math.sqrt(e / n);
  }
}
const f1 = (x: number) => x.toFixed(1), f2 = (x: number) => x.toFixed(2);

// 1. Immobile, volant tourné puis lâché : il reste où il est (à l'élasticité des pneus près).
{
  const r = new Rig().run(1, 0).run(1.5, 180);
  r.run(4, null);
  check('1. Arrêt, volant lâché à 180°', r.deg > 135 && r.deg < 190 && Math.abs(r.vel) < 0.05, `reste à ${f1(r.deg)}°, force ${f2(r.motor)}`);
  const z = new Rig().run(3, null);
  check('   Arrêt, volant droit', Math.abs(z.deg) < 2 && Math.abs(z.motor) < 0.03, `${f2(z.deg)}°, force ${f2(z.motor)}`);
}
// 2. Ligne droite, mains lâchées, sur route usée.
{
  const r = new Rig();
  r.car.ground.relief = circuitRelief;
  r.to(130).run(5, null, {}, 130);
  const m = Math.max(...r.log.map((x) => Math.abs(x.deg)));
  check('2. Ligne droite à 130 km/h, mains lâchées', m < 12 && Math.abs(r.car.pos.z) < 6, `volant à ±${f1(m)}°, écart ${f1(Math.abs(r.car.pos.z))} m`);
}
// 3 et 4. Virages : la résistance vient des pneus, et s'oppose au braquage.
let hiNm = 0;
{
  const a = new Rig().to(30).run(3, 200, {}, 30);
  const b = new Rig().to(120).run(3, 45, {}, 120);
  hiNm = Math.abs(b.mean(1));
  const g = (r: Rig) => Math.abs(r.car.speed * r.car.angVel.y) / 9.81;
  check('3. Virage lent (30 km/h, 200°)', a.mean(1) < -0.8 && a.mean(1) > -5, `${f1(a.mean(1))} N·m, ${f2(g(a))} g`);
  check('4. Virage rapide (120 km/h, 45°)', b.mean(1) < -2 && b.mean(1) > -8, `${f1(b.mean(1))} N·m, ${f2(g(b))} g, moteur ${f2(b.mean(1, 'f'))}`);
}
// 5 et 12. Volant lâché en virage : il revient par les pneus, sans oscillation entretenue.
{
  const back = (kmh: number, deg: number) => {
    const r = new Rig().to(kmh).run(2, deg, {}, kmh);
    const d0 = r.deg;
    r.log = [];
    r.run(5, null, {}, kmh);
    const half = r.log.find((x) => Math.abs(x.deg) < Math.abs(d0) / 2);
    return { t: half ? half.t - r.log[0].t : 99, end: Math.max(...r.last(1).map((x) => Math.abs(x.deg))), over: -Math.min(...r.log.map((x) => x.deg)), yaw: Math.abs(r.car.angVel.y) };
  };
  const s = back(12, 120), m = back(50, 90), h = back(110, 45), v = back(170, 25);
  check('5. Lâché en virage : retour selon la vitesse', s.t > m.t && m.t < 1.5, `moitié du retour en ${s.t > 9 ? '> 5' : f2(s.t)} s à 12 km/h, ${f2(m.t)} s à 50, ${f2(h.t)} s à 110`);
  check('12. Trajectoire stable après le virage', h.end < 4 && h.yaw < 0.03 && h.over < 25 && v.end < 6 && v.over < 35, `à 110 km/h : volant à ±${f1(h.end)}° au bout de 5 s, dépassement ${f1(Math.max(0, h.over))}° ; à 170 : ±${f1(v.end)}°, ${f1(v.over)}°`);
}
// 6 et 7. Freinages.
{
  const r = new Rig().to(130).run(2, null, { brake: 0.8 });
  check('6. Freinage en ligne droite, mains lâchées', Math.abs(r.car.pos.z) < 1 && Math.abs(r.deg) < 5, `écart ${f2(Math.abs(r.car.pos.z))} m, volant ${f1(r.deg)}°`);
  const a = new Rig().to(90).run(1.5, 45, {}, 90);
  const l0 = a.car.wheels[0].load + a.car.wheels[1].load, t0 = a.mean(0.3);
  a.run(0.5, 45, { brake: 0.45 });
  const l1 = a.car.wheels[0].load + a.car.wheels[1].load;
  check('7. Freinage en virage : transfert de charge ressenti', l1 > l0 * 1.12 && Math.abs(a.mean(0.2) - t0) > 0.15, `charge avant ${f1(l0 / 1000)} → ${f1(l1 / 1000)} kN, volant ${f1(t0)} → ${f1(a.mean(0.2))} N·m`);
}
// 8. Sous-virage : au-delà de la limite, le volant s'allège.
{
  let peak = 0, peakDeg = 0;
  const r = new Rig().to(80);
  for (let d = 10; d <= 260; d += 10) {
    r.run(0.25, d, {}, 80);
    const n = Math.abs(r.mean(0.1));
    if (n > peak) (peak = n), (peakDeg = d);
  }
  const end = Math.abs(r.mean(0.3));
  const slip = Math.max(r.car.wheels[0].slip, r.car.wheels[1].slip);
  check("8. Perte d'adhérence avant : volant allégé", end < peak * 0.75 && slip > 1, `pic ${f1(peak)} N·m à ${peakDeg}°, puis ${f1(end)} N·m à 260° (glissement ${f1(slip)})`);
}
// 9. Drift : l'arrière décroche, le volant lâché part tout seul en contre-braquage.
{
  const r = new Rig();
  r.car.assists = { ...r.car.assists, drive: 'RWD', tcs: false };
  r.to(65);
  // En 3e, quel que soit le moment où la boîte automatique a passé les rapports : en 2e, le frein
  // moteur retient les roues arrière et le frein à main ne les bloque pas.
  r.car.assists = { ...r.car.assists, gearbox: 'sequential' };
  if (r.car.gear < 3) r.run(0.05, 120, { shiftUp: true }).run(0.3, 120, {});
  r.run(0.5, 120, { throttle: 0.4 }).run(0.45, 140, { throttle: 0.6, handbrake: 1 });
  const rear = Math.max(r.car.wheels[2].slip, r.car.wheels[3].slip);
  const yaw = -r.car.angVel.y;
  r.run(1, null, { throttle: 0.5 });
  const min = Math.min(...r.last(1).map((x) => x.deg));
  check('9. Drift : contre-braquage naturel', rear > 1.5 && yaw > 0.4 && min < -20, `glissement arrière ${f1(rear)}, volant lâché de 140° à ${f1(min)}°`);
}
// 10 et 11. Route dégradée, surfaces et bosses : les vibrations viennent du relief.
{
  const on = (rel: ((x: number, z: number, s: Surface) => number) | null, sf = Surface.Asphalt) => {
    const r = new Rig(sf);
    r.car.ground.relief = rel;
    return r.to(38).run(3, 20, {}, 38);
  };
  const flat = on(null).buzz(1.5), road = on(circuitRelief).buzz(1.5), gravel = on(circuitRelief, Surface.Gravel).buzz(1.5);
  check('10. Route dégradée et graviers', flat < 0.02 && road > flat * 2 && gravel > road * 1.5, `vibration ${flat.toFixed(3)} (lisse), ${road.toFixed(3)} (circuit), ${gravel.toFixed(3)} N·m (graviers)`);
  const b = new Rig();
  b.to(50);
  const x0 = b.car.pos.x + 25;
  // Dos d'âne de 6 cm, sous la roue gauche seulement.
  b.car.ground.relief = (x, z) => (z < 0 && x > x0 && x < x0 + 0.8 ? 0.06 * Math.sin(((x - x0) / 0.8) * Math.PI) : 0);
  let comp = 0, lift = 0;
  const y0 = b.car.pos.y, c0 = b.car.wheels[0].compression;
  for (let i = 0; i < 120; i++) {
    b.run(0.02, 0, {}, 50);
    comp = Math.max(comp, b.car.wheels[0].compression - c0);
    lift = Math.max(lift, b.car.pos.y - y0);
  }
  const kick = Math.max(...b.last(2.4).map((x) => Math.abs(x.nm)));
  check('11. Bosse de 6 cm à gauche', comp > 0.02 && lift < 0.05 && kick > 0.1 && b.car.up.y > 0.999, `suspension ${f1(comp * 100)} cm, caisse ${f1(lift * 100)} cm, coup au volant ${f2(kick)} N·m`);
}
// Chaîne de force : pas de ressort caché, pas de coupure nette, sécurité.
{
  const s = new FfbSignal();
  let y = 0;
  for (let i = 0; i < 500; i++) y = s.update(0, 0, 0, 0.004);
  check('Aucune force sans couple physique', y === 0, `sortie ${y}`);
  s.tuning.strength = 1;
  let prev = 0, jump = 0, max = 0;
  for (let i = 0; i < 500; i++) {
    y = s.update(i % 100 < 50 ? 80 : -80, 0, 30, 0.004);
    jump = Math.max(jump, Math.abs(y - prev));
    max = Math.max(max, Math.abs(y));
    prev = y;
  }
  check('Sécurité du couple', max <= 0.9001 && jump <= 0.0721 && s.update(NaN, 0, 0, 0.004) === 0, `maxi ${f2(max)}, variation maxi ${f2(jump)} par 4 ms, NaN → 0`);
  check('Compression progressive', softClip(1.2) > softClip(1) && softClip(3) < 1 && hiNm < 7, `1,0 → ${f2(softClip(1))}, 1,2 → ${f2(softClip(1.2))}, 3 → ${f2(softClip(3))}`);
}
// Couple physique : la somme de ses origines, et rien d'autre.
{
  let worst = 0, off = 0;
  const r = new Rig(), c = new Rig();
  r.car.ground.relief = c.car.ground.relief = circuitRelief;
  c.car.assists = { ...c.car.assists, autoCenter: 1 };
  for (const x of [r, c]) x.run(0.5, 120).to(60);
  for (const [deg, inp] of [[0, { throttle: 1 }], [90, { throttle: 0.5 }], [220, {}], [45, { brake: 0.7 }], [-150, { handbrake: 1 }]] as const)
    for (let i = 0; i < 50; i++) {
      r.run(0.01, deg, inp);
      c.run(0.01, deg, inp);
      worst = Math.max(worst, Math.abs(r.car.steerTorque - FORCE_KEYS.reduce((a, k) => a + r.car.steerForces[k], 0)));
      off = Math.max(off, Math.abs(r.car.steerTorque - c.car.steerTorque));
    }
  check('Couple physique = somme de ses origines', worst < 1e-9, `écart maxi ${worst.toExponential(1)} N·m`);
  check('Centrage artificiel hors du couple physique', off === 0 && r.car.centerTorque === 0 && Math.abs(c.car.centerTorque) > 1, `couple physique identique avec et sans ; centrage 0 d'origine, ${f1(c.car.centerTorque)} N·m à 100 %`);
}
// Sous-virage : c'est l'auto-alignement du pneu qui s'effondre en premier.
{
  const at = (deg: number) => {
    const r = new Rig().to(80).run(0.8, deg, {}, 80);
    return { ...r.car.steerForces };
  };
  const a = at(50), b = at(260);
  check("Origine de l'allègement en sous-virage", Math.abs(b.align) < Math.abs(a.align) * 0.4, `auto-alignement ${f2(a.align)} → ${f2(b.align)} N·m, chasse ${f2(a.trail)} → ${f2(b.trail)} N·m`);
}
// Adhérence : moins de grip, moins de résistance.
{
  const on = (sf: Surface) => Math.abs(new Rig(sf).to(60).run(1.5, 110, {}, 60).mean(0.5));
  const dry = on(Surface.Asphalt), dirt = on(Surface.Dirt), grass = on(Surface.Grass);
  check("La résistance suit l'adhérence", dry > dirt * 1.1 && dirt > grass, `${f1(dry)} N·m sur asphalte, ${f1(dirt)} sur terre, ${f1(grass)} sur herbe`);
}
// Chocs : le mur pousse la roue, la roue tourne le volant.
{
  // Mur à une face le long de la voiture (à droite), abordé de biais.
  const wall: Wall[] = [{ ax: 1400, az: 3, bx: -1400, bz: 3, y0: 0, y1: 1 }];
  const hit = (yaw: number) => {
    const r = new Rig(Surface.Asphalt, TEMPETE, {}, wall);
    r.car.reset(-1200, 0, yaw);
    let peak = 0, sent = 0;
    for (let i = 0; i < 400; i++) {
      r.run(0.01, 0, { throttle: 0.6 });
      if (Math.abs(r.car.steerForces.impact) > Math.abs(peak)) peak = r.car.steerForces.impact;
      sent = Math.max(sent, Math.abs(r.motor));
    }
    return { peak, sent, touched: r.car.deformDirty };
  };
  const side = hit(-0.25), clear = hit(0);
  check('Choc contre un mur transmis par la roue', Math.abs(side.peak) > 2 && clear.peak === 0 && side.sent <= 0.9, `coup de ${f1(side.peak)} N·m au volant, moteur ${f2(side.sent)} ; sans contact 0`);
}
// Effets artificiels : à zéro ils ne poussent rien ; réglés, ils restent stables.
{
  const e = new FfbEffects(), none = { damping: 0, friction: 0, grain: 0 }, road = { center: 0, surface: surfaceFfb(Surface.Gravel) };
  let any = 0, grain = 0, still = 0, slow = 0;
  for (let i = 0; i < 500; i++) {
    any = Math.max(any, Math.abs(e.update(5, 20, 0.004, none, road)));
    grain = Math.max(grain, Math.abs(e.update(0, 10, 0.004, { ...none, grain: 1 }, road)));
    still = Math.max(still, Math.abs(e.update(0, 0, 0.004, { ...none, grain: 1 }, road)));
    slow = e.update(3, 0, 0.004, { ...none, friction: 1 }, road);
  }
  check('Effets ajoutés nuls à 0 %', any === 0 && still === 0 && grain > 0.1 && grain < 0.8 && slow < -1, `0 N·m ; grain ${f2(grain)} N·m en roulant, 0 à l'arrêt ; friction ${f2(slow)} N·m`);
  const calm = (t: Partial<FfbTuning>, auto: number, kmh: number, spec = TEMPETE) => {
    const r = new Rig(Surface.Asphalt, spec, t);
    r.car.assists = { ...r.car.assists, autoCenter: auto };
    r.to(kmh).run(1, 25, {}, kmh).run(5, null, {}, kmh);
    return Math.max(...r.last(1).map((x) => Math.abs(x.deg)));
  };
  const max: Partial<FfbTuning> = { strength: 1.5, detail: 3, damping: 1, friction: 1, grain: 1 };
  const a = calm(max, 1, 60), b = calm(max, 1, 160), c = calm({ damping: 1 }, 0, 160), d = calm({ friction: 1 }, 0, 160);
  check('Aucune oscillation, réglages poussés', Math.max(a, b, c, d) < 8, `volant à ±${f1(a)}° (60 km/h, tout à fond), ±${f1(b)}° (160), ±${f1(c)}° (amorti), ±${f1(d)}° (friction)`);
  const ra = calm({}, 0, 60, RAFALE), rb = calm({}, 0, 130, RAFALE);
  check('Rafale (540°) : stable mains lâchées', ra < 5 && rb < 8, `±${f1(ra)}° à 60 km/h, ±${f1(rb)}° à 130`);
}
// Réglages de la chaîne : sensibilité, protection, anti-saturation.
{
  check('Sensibilité', sensitive(0.3, 0) === 0.3 && sensitive(0.1, 1) > 0.17 && Math.abs(sensitive(1, 1) - 1) < 1e-9 && sensitive(-0.1, 1) < -0.17, `0,1 → ${f2(sensitive(0.1, 1))}, 1 → ${f2(sensitive(1, 1))}, linéaire à 0 %`);
  const jump = (guard: number) => {
    const s = new FfbSignal();
    s.tuning.guard = guard;
    for (let i = 0; i < 300; i++) s.update(0, 0, 30, 0.004);
    let prev = 0, m = 0;
    for (let i = 0; i < 50; i++) {
      const y = s.update(60, 0, 30, 0.004);
      m = Math.max(m, y - prev);
      prev = y;
    }
    return m;
  };
  check('Protection contre les chocs', jump(1) <= 0.0241 && jump(0) > jump(1) * 2, `variation maxi par 4 ms : ${f2(jump(0))} sans, ${f2(jump(1))} à fond`);
  const sat = (autoGain: boolean, nm: number, s: number) => {
    const g = new FfbSignal();
    Object.assign(g.tuning, { autoGain, strength: 1 });
    for (let i = 0; i < s * 250; i++) g.update(nm, 0, 30, 0.004);
    return g;
  };
  const on = sat(true, 11, 4), off = sat(false, 11, 4), shock = sat(true, 11, 0.06), normal = sat(true, 5, 4);
  check('Anti-saturation', on.clipping < 0.2 && off.clipping > 0.9 && shock.auto > 0.98 && normal.auto === 1, `effort de 11 N·m tenu : saturé ${f2(off.clipping)} sans, ${f2(on.clipping)} avec (gain ${f2(on.auto)}) ; un choc ne change rien`);
}
// Coût : la chaîne de force ne doit rien peser dans une image.
{
  const s = new FfbSignal(), road = { center: 0.5, surface: surfaceFfb(Surface.Gravel) };
  Object.assign(s.tuning, { friction: 0.5, grain: 0.5 });
  const t0 = performance.now();
  for (let i = 0; i < 100000; i++) s.update(Math.sin(i * 0.01) * 4, 1, 20, 0.004, road);
  const us = (performance.now() - t0) / 100;
  check('Coût du retour de force', us < 20, `${f2(us)} µs par mise à jour, ${f2((us * 250) / 1000)} ms par seconde`);
}
// Même résultat quelle que soit la fréquence d'affichage.
{
  const go = (fps: number) => {
    const c = new Vehicle(TEMPETE, flatGround(1500));
    c.reset(-600, 0, 0);
    for (let i = 0; i < 6 * fps; i++) c.update(1 / fps, { ...NO_INPUT, throttle: 0.7, steer: 0.02 });
    return c.pos;
  };
  const a = go(30), b = go(144);
  const d = Math.hypot(a.x - b.x, a.z - b.z);
  check("Indépendant de la fréquence d'image", d < 0.2, `écart de ${(d * 100).toFixed(1)} cm après 6 s entre 30 et 144 images/s`);
}
// Téléphone : direction par inclinaison, dans les deux sens de tenue à l'horizontale.
{
  // Tenu droit (écran vertical), incliné de 20° vers la droite ; puis à plat ; puis l'autre sens.
  const r = [tiltSteer(20, -70, 90, 35), tiltSteer(0, -60, 90, 35), tiltSteer(-20, 70, 270, 35), tiltSteer(-20, -70, 90, 35)];
  check("Inclinaison du téléphone", r[0] > 0.4 && r[1] === 0 && r[2] > 0.4 && r[3] < -0.4, r.map(f2).join(' / '));
  check('Courbe du volant tactile', Math.abs(unshape(shape(-0.37)) + 0.37) < 1e-9 && shape(1) === 1, 'aller-retour exact, butée à 1');
}
console.log(failed ? `\n${failed} test(s) de direction en échec` : '\nTous les tests de direction passent');
process.exit(failed ? 1 : 0);
