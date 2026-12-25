/**
 * Tests des surfaces, du format de piste et du relief (sans navigateur) : `npm test`.
 * Chaque test mesure un effet physique : rien n'est vérifié sur des valeurs codées en dur.
 */
import { flatGround, registerSurface, Surface, SURFACES, type SurfaceId } from '../src/physics/ground';
import { RAFALE } from '../src/physics/rafale';
import { TEMPETE, type CarSpec } from '../src/physics/tempete';
import { NO_INPUT, surfaceGrip, Vehicle, type DriverInput } from '../src/physics/vehicle';
import { Circuit, VAL_DORAGE } from '../src/track/circuit';
import { TROIS_VALLEES } from '../src/track/stages/troisVallees';
import { addFeature, fromCircuitDef, insertNode, parseTrack, serializeTrack, TRACK_FORMAT, validateTrack, type TerrainFeature, type TrackData } from '../src/track/trackData';

let failed = 0;
function check(name: string, ok: boolean, info: string): void {
  console.log(`${ok ? '✓' : '✗'} ${name} — ${info}`);
  if (!ok) failed++;
}
const DT = 1 / 60;
const step = (car: Vehicle, inp: Partial<DriverInput>) => car.update(DT, { ...NO_INPUT, ...inp });

/** Lancée à `kmh` puis freinage à fond (ABS) : distance d'arrêt (m). */
function brakeDistance(spec: CarSpec, surface: SurfaceId, kmh: number): number {
  const car = new Vehicle(spec, flatGround(6000, surface));
  car.reset(-2500, 0, 0);
  car.assists = { ...car.assists, abs: true, tcs: true };
  // On lance la voiture à la vitesse voulue (sans dépendre de la motricité de la surface).
  for (let t = 0; t < 1; t += DT) step(car, {});
  car.vel.set(kmh / 3.6, 0, 0);
  for (const w of car.wheels) w.omega = kmh / 3.6 / spec.tyre.radius;
  const x0 = car.pos.x;
  for (let t = 0; t < 40 && car.speed > 0.3; t += DT) step(car, { brake: 1 });
  return car.pos.x - x0;
}

/** Roue libre depuis `kmh` (point mort) : distance parcourue en 6 s (résistance au roulement). */
function coast(surface: SurfaceId, kmh: number): number {
  const car = new Vehicle(RAFALE, flatGround(6000, surface));
  car.reset(-2500, 0, 0);
  for (let t = 0; t < 1; t += DT) step(car, {});
  car.vel.set(kmh / 3.6, 0, 0);
  for (const w of car.wheels) w.omega = kmh / 3.6 / RAFALE.tyre.radius;
  car.gear = 0;
  const x0 = car.pos.x;
  for (let t = 0; t < 6; t += DT) step(car, {});
  return car.pos.x - x0;
}

// 1. Freinage selon la surface : l'ordre et l'écart viennent de la seule table des surfaces.
{
  const order: [string, SurfaceId][] = [
    ['asphalte', Surface.Asphalt],
    ['gravillons', Surface.DustyAsphalt],
    ['mouillé', Surface.WetAsphalt],
    ['gravier', Surface.RallyGravel],
    ['neige', Surface.Snow],
    ['glace', Surface.Ice],
  ];
  const d = order.map(([, s]) => brakeDistance(TEMPETE, s, 80));
  const sorted = d.every((v, i) => i === 0 || v > d[i - 1]);
  check('Freinage 80-0 par surface', sorted && d[5] > 4 * d[0], order.map(([n], i) => `${n} ${d[i].toFixed(0)} m`).join(', '));
}
// 2. Boue et sable : la voiture s'enfonce, roule moins loin en roue libre.
{
  const a = coast(Surface.Asphalt, 60), m = coast(Surface.Mud, 60), s = coast(Surface.Sand, 60);
  check('Résistance au roulement (roue libre 6 s)', m < a * 0.8 && s < m, `asphalte ${a.toFixed(0)} m, boue ${m.toFixed(0)} m, sable ${s.toFixed(0)} m`);
}
// 3. Asphalte mouillé : l'adhérence baisse avec la vitesse (film d'eau), pas sur le sec.
{
  const wet = SURFACES[Surface.WetAsphalt], dry = SURFACES[Surface.Asphalt];
  const w50 = surfaceGrip(wet, undefined, 0, 14).lateral, w150 = surfaceGrip(wet, undefined, 0, 42).lateral;
  const d150 = surfaceGrip(dry, undefined, 0, 42).lateral;
  check('Aquaplanage progressif', w150 < w50 * 0.85 && d150 === 1, `mouillé ${w50.toFixed(2)} à 50 km/h, ${w150.toFixed(2)} à 150 km/h ; sec ${d150.toFixed(2)}`);
}
// 4. Virage sur glace : sous-virage net (la voiture tourne bien moins que sur l'asphalte).
{
  const yaw = (surface: SurfaceId) => {
    const car = new Vehicle(RAFALE, flatGround(4000, surface));
    car.reset(0, 0, 0);
    for (let t = 0; t < 1; t += DT) step(car, {});
    car.vel.set(14, 0, 0);
    for (const w of car.wheels) w.omega = 14 / RAFALE.tyre.radius;
    let best = 0;
    for (let t = 0; t < 2; t += DT) {
      step(car, { steer: 0.35, throttle: 0.2 });
      best = Math.max(best, Math.abs(car.angVel.y));
    }
    return best;
  };
  const a = yaw(Surface.Asphalt), i = yaw(Surface.Ice), sn = yaw(Surface.Snow);
  check('Glace et neige : sous-virage', i < a * 0.45 && sn < a * 0.85 && sn > i, `lacet maxi asphalte ${a.toFixed(2)}, neige ${sn.toFixed(2)}, glace ${i.toFixed(2)} rad/s à 50 km/h`);
}
// 5. Nouvelle surface ajoutée sans toucher au moteur : elle agit tout de suite sur la voiture.
{
  const slick = registerSurface({ name: 'test : verglas huileux', grip: 0.08, rolling: 0.01, rough: 0, drag: 0, peakScale: 1, relief: [{ wavelength: 2, amp: 0.002 }] });
  const d = brakeDistance(TEMPETE, slick, 60), ref = brakeDistance(TEMPETE, Surface.Asphalt, 60);
  check('Surface ajoutée par registerSurface', d > ref * 6, `${d.toFixed(0)} m contre ${ref.toFixed(0)} m sur l'asphalte`);
}

// --- Format de piste ---------------------------------------------------------------------------
// 6. L'ancienne description et le nouveau format donnent exactement la même piste.
{
  const a = new Circuit(VAL_DORAGE), b = new Circuit(fromCircuitDef(VAL_DORAGE));
  const same = a.tris.length === b.tris.length && a.tris.every((v, i) => v === b.tris[i]) && a.surfaces.every((v, i) => v === b.surfaces[i]);
  check('Ancien format = nouveau format', same, `${a.tris.length / 9} triangles identiques`);
}
// 7. Enregistrement, relecture, validation, édition.
{
  const json = serializeTrack(TROIS_VALLEES);
  const back = parseTrack(json);
  const a = new Circuit(TROIS_VALLEES), b = new Circuit(back);
  const same = a.tris.length === b.tris.length && a.tris.every((v, i) => v === b.tris[i]);
  const bad = validateTrack({ ...TROIS_VALLEES, nodes: TROIS_VALLEES.nodes.slice(0, 2), features: [{ kind: 'jump', at: 99, length: 2, height: 30 }] });
  const ins = insertNode(TROIS_VALLEES, 10, { x: 160, z: -185, y: 22 });
  const moved = ins.features!.find((f) => f.kind === 'crest')!.at === 14.5 && ins.zones![0].from === 5.5;
  check('Format de piste : JSON, validation, édition', same && bad.length >= 3 && moved && validateTrack(ins).length === 0, `${(json.length / 1024).toFixed(1)} Ko, relu à l'identique ; ${bad.length} erreurs repérées sur une piste fausse ; insertion de nœud : reliefs décalés`);
}

// --- Relief et suspension ------------------------------------------------------------------------
/** Piste d'essai : ovale allongé avec une ligne droite de 900 m, plate. */
function testTrack(features: TerrainFeature[]): TrackData {
  return {
    format: TRACK_FORMAT,
    version: 1,
    name: 'Banc d’essai',
    style: 'rally',
    halfWidth: 5,
    road: 'asphalte',
    nodes: [
      { x: -450, z: 0, y: 0 },
      { x: -150, z: 0, y: 0 },
      { x: 150, z: 0, y: 0 },
      { x: 450, z: 0, y: 0 },
      { x: 600, z: 150, y: 0 },
      { x: 450, z: 300, y: 0 },
      { x: -450, z: 300, y: 0 },
      { x: -600, z: 150, y: 0 },
    ],
    features,
  };
}

/** Roule tout droit à vitesse constante sur la ligne droite ; mesures au passage. */
function drive(t: TrackData, kmh: number, spec: CarSpec = RAFALE) {
  const c = new Circuit(t);
  const car = new Vehicle(spec, c.ground);
  const s0 = c.samples[c.nearest(-330, 0)];
  car.reset(s0.x, s0.z, -Math.atan2(s0.tz, s0.tx));
  const v = kmh / 3.6;
  for (let k = 0; k < 60; k++) step(car, {});
  car.vel.set(v, 0, 0);
  for (const w of car.wheels) w.omega = v / spec.tyre.radius;
  let air = 0, longest = 0, maxComp = 0, maxH = -Infinity, rest = 0, maxPitch = 0;
  rest = car.wheels.reduce((a, w) => a + w.compression, 0) / 4;
  for (let t = 0; t < 60 && car.pos.x < 300; t += DT) {
    // Régulateur de vitesse et maintien du cap (on ne mesure que le relief).
    const err = v - car.speed;
    step(car, { throttle: err > 0 ? Math.min(1, err * 0.5) : 0, brake: err < -1 ? 0.2 : 0, steer: Math.max(-1, Math.min(1, -car.pos.z * 0.1 - car.forward.z * 2)) });
    const off = car.wheels.every((w) => !w.contact);
    air = off ? air + DT : 0;
    longest = Math.max(longest, air);
    // Compression mesurée autour du relief (x de −40 à +60 m), pas pendant la mise en vitesse.
    if (car.pos.x > -40 && car.pos.x < 60) maxComp = Math.max(maxComp, ...car.wheels.map((w) => w.compression));
    maxH = Math.max(maxH, car.pos.y);
    maxPitch = Math.max(maxPitch, Math.abs(car.forward.y));
  }
  const dmg = Math.max(...car.nodes.map((n) => Math.hypot(n.dx, n.dy, n.dz)));
  return { air: longest, comp: maxComp, rest, maxH, dmg, pitch: maxPitch, upright: car.up.y, x: car.pos.x, v: car.speed * 3.6 };
}

// 8. Saut : le temps en l'air dépend de la vitesse ; la réception écrase les suspensions.
{
  const jump = testTrack([{ kind: 'jump', at: 1.5, length: 30, height: 1.6 }]);
  const slow = drive(jump, 30), mid = drive(jump, 70), fast = drive(jump, 100);
  check(
    'Saut : trajectoire selon la vitesse',
    slow.air < 0.1 && mid.air > 0.25 && fast.air > mid.air + 0.15 && fast.comp > slow.comp && fast.upright > 0.9,
    `en l'air ${slow.air.toFixed(2)} s à 30 km/h, ${mid.air.toFixed(2)} s à 70, ${fast.air.toFixed(2)} s à 100 ; compression maxi ${(slow.comp * 100).toFixed(0)} → ${(fast.comp * 100).toFixed(0)} cm`,
  );
}
// 9. Compression : fond de cuvette, les suspensions s'écrasent d'autant plus qu'on va vite.
{
  const comp = testTrack([{ kind: 'compression', at: 1.5, length: 34, height: 1.8 }]);
  const flat = drive(testTrack([]), 90), slow = drive(comp, 40), fast = drive(comp, 90);
  // À la sortie, la remontée qui rejoint le plat agit comme une petite crête : la voiture peut s'alléger.
  check('Compression', fast.comp > slow.comp + 0.04 && slow.comp > flat.comp + 0.03 && fast.upright > 0.95, `compression maxi ${(flat.comp * 100).toFixed(0)} cm à plat, ${(slow.comp * 100).toFixed(0)} cm à 40 km/h, ${(fast.comp * 100).toFixed(0)} cm à 90 km/h (course ${RAFALE.suspension.travel * 100} cm) ; ${fast.air.toFixed(2)} s allégée en sortie`);
}
// 10. Crête : la voiture s'allège puis décolle au-delà d'une vitesse ; bosse : la caisse est soulevée.
{
  const crest = testTrack([{ kind: 'crest', at: 1.5, length: 40, height: 2.2 }]);
  const bump = testTrack([{ kind: 'bump', at: 1.5, length: 8, height: 0.25 }]);
  const cs = drive(crest, 50), cf = drive(crest, 110), b = drive(bump, 60), flat = drive(testTrack([]), 60);
  check('Crête et bosse', cs.air < 0.05 && cf.air > 0.1 && b.comp > flat.comp + 0.03, `crête : ${cs.air.toFixed(2)} s en l'air à 50 km/h, ${cf.air.toFixed(2)} s à 110 ; bosse de 25 cm à 60 km/h : +${((b.comp - flat.comp) * 100).toFixed(0)} cm de compression`);
}
// 11. Ondulations : la suspension travaille sans que la voiture quitte sa ligne.
{
  const w = drive(testTrack([{ kind: 'waves', at: 1.5, length: 40, height: 0.16, count: 8 }]), 60);
  check('Tôle ondulée', w.upright > 0.95 && w.dmg === 0, `compression maxi ${(w.comp * 100).toFixed(0)} cm, caisse droite (${w.upright.toFixed(3)})`);
}

// 12. Spéciale des Trois Vallées : la matière suit les zones, la largeur et le dévers les nœuds, et un
// pilote automatique qui adapte sa vitesse à l'adhérence boucle la spéciale.
{
  const c = new Circuit(TROIS_VALLEES);
  const N = c.samples.length;
  const at = (p: number) => c.samples[Math.round((c.posS(p) / c.length) * N) % N];
  const sOf = (p: number) => SURFACES[c.ground.sample(at(p).x, at(p).z, at(p).y + 2).surface].name;
  const names = [2, 7, 10, 15, 21, 21.6, 25, 28.9, 31].map(sOf);
  const kinds = new Set(c.samples.map((s) => s.road)).size;
  const hair = at(7);
  check('Trois Vallées : matières, largeur, dévers', kinds >= 9 && names[1] === 'asphalte mouillé' && names[5] === 'glace' && hair.bank < -0.08 && at(21).hw < 3.7 && c.props.length > 10, `${(c.length / 1000).toFixed(2)} km, ${kinds} matières (${names.join(', ')}), dévers de l'épingle ${((hair.bank * 180) / Math.PI).toFixed(1)}°, ${c.props.length} objets`);
  const car = new Vehicle(RAFALE, c.ground);
  const s0 = c.samples[0];
  car.reset(s0.x, s0.z, -Math.atan2(s0.tz, s0.tx));
  let idx = 0, t = 0, maxOff = 0, laps = 0, lapTime = 0, prev = 0, air = 0, maxAir = 0;
  while (t < 500 && laps < 1) {
    idx = c.nearest(car.pos.x, car.pos.z, idx);
    const look = Math.round(Math.max(5, car.speed * 0.8) / 2);
    const tg = c.samples[(idx + look) % N];
    const f = car.forward;
    const dx = tg.x - car.pos.x, dz = tg.z - car.pos.z;
    const ang = Math.atan2(f.x * dz - f.z * dx, f.x * dx + f.z * dz);
    // Vitesse visée : selon le virage à venir ET l'adhérence de la matière qui l'attend.
    let vmax = 40;
    // Comme un pilote prévenu par ses notes : on lève le pied avant les sauts et les crêtes.
    const here = c.samples[idx].s;
    for (const f of TROIS_VALLEES.features ?? []) {
      let d = c.posS(f.at) - here;
      if (d < -c.length / 2) d += c.length;
      const cap = f.kind === 'jump' || f.kind === 'crest' ? 75 / 3.6 : 100 / 3.6;
      if (d > -f.length / 2 && d < 120) vmax = Math.min(vmax, Math.sqrt(cap * cap + 2 * 4 * Math.max(0, d - f.length / 2)));
    }
    for (let k = 0; k < Math.max(25, car.speed * 3); k++) {
      const s = c.samples[(idx + k) % N];
      const sf = SURFACES[s.road];
      const mu = 0.6 * Math.min(1, (sf.lateral ?? sf.grip) * 1.15) * (sf.grip < 0.3 ? 0.7 : sf.grip < 0.5 ? 0.75 : 1);
      const v = Math.sqrt((9.81 * mu) / Math.max(Math.abs(s.curv), 1e-4));
      // Il faut pouvoir freiner jusque-là : v² = v_virage² + 2·a·d.
      vmax = Math.min(vmax, Math.sqrt(v * v + 2 * 9.81 * mu * 0.6 * k * 2));
    }
    const err = vmax - car.speed;
    // Hors de sa trajectoire, le pilote lève le pied le temps de revenir.
    const sNow = c.samples[idx], wide = Math.abs((car.pos.x - sNow.x) * sNow.rx + (car.pos.z - sNow.z) * sNow.rz) > 1.5 ? 0.25 : 1;
    // Il contre-braque un peu quand l'arrière glisse, comme un pilote : sans cela, sa trajectoire
    // dépendait du hasard (1 % de frein en plus ou en moins suffisait à le faire sortir).
    const beta = car.speed > 3 ? Math.atan2(car.vel.dot(car.right), car.vel.dot(car.forward)) : 0;
    const counter = (beta / RAFALE.steering.maxAngle) * 0.3 * (900 / RAFALE.steering.lockDeg);
    car.update(DT, { ...NO_INPUT, steer: Math.max(-1, Math.min(1, ang * 1.4 + counter)), throttle: err > 0 ? Math.min(1, err * 0.3) * wide : 0, brake: err < -1 ? Math.min(1, -err * 0.12) : 0 });
    t += DT;
    const off = car.wheels.every((w) => !w.contact);
    air = off ? air + DT : 0;
    maxAir = Math.max(maxAir, air);
    const s = c.samples[idx];
    maxOff = Math.max(maxOff, Math.abs((car.pos.x - s.x) * s.rx + (car.pos.z - s.z) * s.rz));
    if (prev > N - 40 && idx < 40) (laps++, (lapTime = t));
    prev = idx;
  }
  check('Trois Vallées (pilote auto, Rafale)', laps === 1 && maxOff < 4.5, `${Math.floor(lapTime / 60)} min ${(lapTime % 60).toFixed(1)} s, écart maxi ${maxOff.toFixed(1)} m, plus long saut ${maxAir.toFixed(2)} s`);
}

// 13. Le saut de démonstration s'ajoute aussi par une fonction d'édition (pour l'éditeur).
{
  const t = addFeature(testTrack([]), { kind: 'jump', at: 1.5, length: 30, height: 1.6 });
  check('Saut ajouté par addFeature', drive(t, 90).air > 0.3, `en l'air ${drive(t, 90).air.toFixed(2)} s à 90 km/h`);
}

console.log(failed ? `\n${failed} test(s) en échec` : '\nTous les tests du terrain passent');
process.exit(failed ? 1 : 0);
