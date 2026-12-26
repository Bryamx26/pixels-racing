/**
 * Tests des pilotes IA et du système de course, sans navigateur : `npm test`.
 * Trajectoire tenue dans la chaussée, contacts entre voitures, quatre niveaux qui bouclent le
 * circuit dans l'ordre attendu, une vraie course à six (le joueur confié à un pilote), un
 * contre-la-montre en spéciale avec fantômes, et le fantôme du joueur.
 */
import { V3 } from '../src/physics/math';
import { RAFALE } from '../src/physics/rafale';
import { TEMPETE, type CarSpec } from '../src/physics/tempete';
import { NO_INPUT, PHYS_DT, Vehicle } from '../src/physics/vehicle';
import { GhostRecorder, poseGhost } from '../src/race/ghost';
import { LEVELS, type Level } from '../src/race/drivers';
import { Race, type RaceConfig } from '../src/race/race';
import { buildRacingLine } from '../src/race/racingLine';
import { Circuit, CIRCUITS, type CircuitId } from '../src/track/circuit';

let failed = 0;
function check(name: string, ok: boolean, info: string): void {
  console.log(`${ok ? '✓' : '✗'} ${name} — ${info}`);
  if (!ok) failed++;
}
const t0 = performance.now();

function setup(id: CircuitId, spec: CarSpec) {
  const c = new Circuit(CIRCUITS[id]);
  const player = new Vehicle(spec, c.ground);
  const line = buildRacingLine(c, spec, (player.hull.z1 - player.hull.z0) / 2);
  return { c, player, line };
}

/** Fait rouler une course jusqu'à l'arrivée de tous (ou `limit` s) ; le joueur est confié à un pilote. */
function run(id: CircuitId, spec: CarSpec, cfg: Partial<RaceConfig>, limit = 900) {
  const { c, player, line } = setup(id, spec);
  const race = new Race(c, line, player, { mode: 'race', opponents: 5, difficulty: 'mixte', laps: 1, grid: 'back', seed: 4, ...cfg }, () => new Vehicle(spec, c.ground));
  race.autoPlayer = true;
  let maxOff = 0, steps = 0, impacts = 0;
  const events: string[] = [];
  while (race.clock < limit && !race.entrants.every((e) => e.finish !== null)) {
    player.update(PHYS_DT, race.control(PHYS_DT, NO_INPUT));
    race.step();
    if (++steps % 100 === 0 && race.started)
      for (const e of race.entrants) {
        const s = c.samples[e.runner.idx];
        maxOff = Math.max(maxOff, Math.abs(e.runner.u) - s.hw);
        if (e.car.impacts.length) impacts++;
      }
    for (const ev of race.events.splice(0)) events.push(ev.kind);
  }
  return { race, maxOff, impacts, events, c, line };
}

// 1. Trajectoire : dans la chaussée partout, et ses virages tournent du même côté que la piste.
for (const id of Object.keys(CIRCUITS) as CircuitId[]) {
  const spec = CIRCUITS[id] === CIRCUITS.valdorage ? TEMPETE : RAFALE;
  const { c, line } = setup(id, spec);
  let out = 0, agree = 0, turns = 0;
  for (let i = 0; i < line.n; i++) {
    if (Math.abs(line.offset[i]) > c.samples[i].hw - 0.9) out++;
    if (Math.abs(c.samples[i].curv) > 0.01) {
      turns++;
      if (Math.sign(c.samples[i].curv) === Math.sign(line.curv[i])) agree++;
    }
  }
  check(`Trajectoire ${c.def.name}`, out === 0 && agree === turns, `${out} points hors chaussée, ${agree}/${turns} virages du bon côté, écart maxi ${Math.max(...line.offset.map(Math.abs)).toFixed(1)} m`);
}

// 2. Contact : une voiture lancée à 40 km/h dans l'arrière d'une autre l'emporte, sans la traverser.
{
  const c = new Circuit(CIRCUITS.valdorage);
  const s = c.samples[60], h = -Math.atan2(s.tz, s.tx);
  const a = new Vehicle(TEMPETE, c.ground), b = new Vehicle(TEMPETE, c.ground);
  b.reset(s.x, s.z, h);
  const back = c.samples[54];
  a.reset(back.x, back.z, h);
  a.others = [b];
  b.others = [a];
  for (let i = 0; i < 300; i++) (a.update(PHYS_DT, NO_INPUT), b.update(PHYS_DT, NO_INPUT));
  a.vel = new V3(s.tx, 0, s.tz).scale(40 / 3.6);
  let minGap = Infinity;
  for (let i = 0; i < 1500; i++) {
    a.update(PHYS_DT, NO_INPUT);
    b.update(PHYS_DT, NO_INPUT);
    minGap = Math.min(minGap, (b.pos.x - a.pos.x) * s.tx + (b.pos.z - a.pos.z) * s.tz);
  }
  const vb = b.vel.dot(new V3(s.tx, 0, s.tz)) * 3.6;
  const dmg = (v: Vehicle) => v.nodes.reduce((m, n) => Math.max(m, Math.hypot(n.dx, n.dy, n.dz)), 0);
  check('Contact entre voitures', vb > 12 && minGap > 3.5, `voiture poussée à ${vb.toFixed(0)} km/h, centres jamais à moins de ${minGap.toFixed(2)} m, tôle pliée ${(dmg(a) * 100).toFixed(0)} et ${(dmg(b) * 100).toFixed(0)} cm`);
}

// 3. Les quatre niveaux, chacun seul sur le Val d'Orage : ils bouclent le tour, dans l'ordre.
{
  const times: Partial<Record<Level, number>> = {};
  let worst = 0, rescues = 0;
  for (const level of LEVELS) {
    const r = run('valdorage', TEMPETE, { mode: 'trial', opponents: 1, difficulty: level, laps: 1 }, 300);
    const e = r.race.entrants.find((x) => x.ai)!;
    times[level] = e.finish ?? Infinity;
    worst = Math.max(worst, r.maxOff);
    rescues += e.rescues;
  }
  const t = LEVELS.map((l) => times[l]!);
  const ordered = t.every((x, i) => i === 0 || x < t[i - 1]);
  check('Quatre niveaux (Val d\'Orage, Tempête)', ordered && t.every(isFinite) && rescues === 0 && worst < 1.5, `${LEVELS.map((l, i) => `${l} ${t[i].toFixed(1)} s`).join(', ')} ; sortie maxi ${Math.max(0, worst).toFixed(1)} m, ${rescues} remise(s) en piste`);
}

// 4. Une course : six voitures, deux tours, contacts ; tout le monde arrive.
{
  const r = run('valdorage', TEMPETE, { mode: 'race', opponents: 5, difficulty: 'mixte', laps: 2, grid: 'middle' }, 600);
  const st = r.race.standings();
  const done = st.filter((e) => e.finish !== null).length;
  const sorted = st.every((e, i) => i === 0 || (e.finish ?? Infinity) >= (st[i - 1].finish ?? 0));
  const resc = st.reduce((a, e) => a + e.rescues, 0);
  check('Course à six, 2 tours (Val d\'Orage)', done === 6 && sorted && r.events.includes('go') && r.events.filter((k) => k === 'finish').length === 6 && resc <= 2, `${st.map((e) => `${e.tag} ${e.finish?.toFixed(1)}`).join(', ')} ; ${resc} remise(s) en piste, sortie maxi ${r.maxOff.toFixed(1)} m`);
}

// 5. Contre-la-montre sur une spéciale : fantômes sans contact, intermédiaires pour tous.
{
  const r = run('causse', RAFALE, { mode: 'trial', opponents: 4, difficulty: 'expert' }, 600);
  const all = r.race.entrants;
  const ghosts = all.every((e) => e.car.others.length === 0);
  const splits = all.every((e) => e.splits.length === 2);
  check('Contre-la-montre, Causse (Rafale, fantômes)', ghosts && splits && all.every((e) => e.finish !== null) && r.maxOff < 3, `${all.map((e) => `${e.tag} ${e.finish?.toFixed(1)}`).join(', ')} ; ${r.events.filter((k) => k === 'split').length} intermédiaires, sortie maxi ${r.maxOff.toFixed(1)} m`);
}

// 6. Fantôme du joueur : ce qui est enregistré est rejoué au même endroit.
{
  const c = new Circuit(CIRCUITS.valdorage);
  const car = new Vehicle(TEMPETE, c.ground), puppet = new Vehicle(TEMPETE, c.ground);
  const s = c.samples[10];
  car.reset(s.x, s.z, -Math.atan2(s.tz, s.tx));
  const rec = new GhostRecorder();
  let at5: V3 | null = null;
  for (let t = 0; t < 10; t += 0.01) {
    car.update(0.01, { ...NO_INPUT, throttle: 0.6 });
    rec.record(t, car);
    if (!at5 && t >= 5) at5 = car.pos.clone();
  }
  const ghost = rec.finish(10);
  poseGhost(ghost, 5, puppet);
  const err = Math.hypot(puppet.pos.x - at5!.x, puppet.pos.z - at5!.z);
  check('Fantôme du joueur', err < 0.5 && ghost.frames.length === 8 * 200, `${ghost.frames.length / 8} images, écart à 5 s : ${(err * 100).toFixed(0)} cm`);
}

console.log(`(${((performance.now() - t0) / 1000).toFixed(0)} s)`);
console.log(failed ? `\n${failed} test(s) en échec` : '\nTous les tests de course passent');
process.exit(failed ? 1 : 0);
