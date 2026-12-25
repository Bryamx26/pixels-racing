/**
 * Tests de l'interface, sans navigateur : chronos par secteurs, trace du meilleur tour, nouveaux
 * réglages, touches, reprise de session et fiche de la voiture. Surtout : avec les réglages
 * d'origine, la voiture se comporte exactement comme avant.
 */
import { readFileSync } from 'node:fs';
import { conflicts, defaultBindings, keyLabel, mergeBindings } from '../src/input/bindings';
import { Controls, shapePedal } from '../src/input/controls';
import { flatGround, Surface } from '../src/physics/ground';
import { TEMPETE, TOP_SPEED_KMH, ZERO_TO_100_S } from '../src/physics/tempete';
import { RAFALE, RAFALE_TOP_SPEED_KMH, RAFALE_ZERO_TO_100_S } from '../src/physics/rafale';
import { DEFAULT_ASSISTS, NO_INPUT, Vehicle, type Assists } from '../src/physics/vehicle';
import { Circuit, VAL_DORAGE } from '../src/track/circuit';
import { hat } from '../src/ui/nav';
import { peaks } from '../src/ui/screens/garage';
import { defaultSettings, mergeSettings } from '../src/ui/settings';
import { BASE, colorIn, OPACITY, PANELS, panelOpacity, themeOf, THEMES } from '../src/ui/themes';
import { decodeLap, encodeLap, fill, LapTimer, sectorTimes } from '../src/ui/telemetry';

let failed = 0;
function check(name: string, ok: boolean, info: string): void {
  console.log(`${ok ? '✓' : '✗'} ${name} — ${info}`);
  if (!ok) failed++;
}
const near = (a: number, b: number, e = 1e-9) => Math.abs(a - b) <= e;

// Le peu de navigateur dont ces modules ont besoin.
let gamepads: object[] = [];
Object.assign(globalThis, { addEventListener: () => {}, matchMedia: () => ({ matches: false }) });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => gamepads } });

// 1. Chronos : un tour de 300 points, 10 points par seconde.
{
  const N = 300, lap = new LapTimer(N);
  const go = (points: number, speed = 100) => {
    let done = null;
    for (let i = 0; i < points; i++) done = lap.update(0.1, (lap.idx + 1 + N) % N, speed) ?? done;
    return done;
  };
  lap.update(0.1, N - 5, 0);
  go(5);
  check('Départ du chrono sur la ligne', lap.running && lap.n === 1 && lap.t === 0, `tour ${lap.n}, ${lap.t} s`);
  const done = go(N);
  const times = sectorTimes(lap.bestLap!.splits, lap.bestLap!.t);
  check('Tour et secteurs', !!done?.best && near(done.t, 30, 0.001) && times.every((t) => near(t!, 10, 0.11)) && near(times[0]! + times[1]! + times[2]!, done.t), `${done?.t.toFixed(2)} s = ${times.map((t) => t!.toFixed(1)).join(' + ')}`);
  go(150);
  check('Écart au meilleur tour', near(lap.delta()!, 0, 0.001), `${lap.delta()!.toFixed(3)} s à mi-tour, au même rythme`);
  lap.invalid = true;
  const bad = go(N);
  check('Tour non compté après une remise en piste', bad === null && lap.best === done!.t && !lap.invalid, `record inchangé : ${lap.best!.toFixed(2)} s`);
  const kept = lap.save();
  const before = JSON.stringify([lap.t, lap.n, lap.idx, lap.splits]);
  go(80);
  lap.restore(kept);
  check('Reprise du chrono', JSON.stringify([lap.t, lap.n, lap.idx, lap.splits]) === before && !isNaN(lap.trace[lap.idx]), `tour ${lap.n}, ${lap.t.toFixed(1)} s`);
  lap.free = true;
  const t = lap.t;
  check('Mode libre : rien n\'est chronométré', go(2 * N) === null && lap.t === t && lap.best === done!.t, 'deux tours, aucun temps');

  const back = decodeLap(encodeLap(lap.bestLap!), N)!;
  check('Trace enregistrée puis relue', near(back.t, 30, 0.001) && near(back.time[200], lap.bestLap!.time[200], 0.001) && near(back.speed[200], 100, 0.05), `${(encodeLap(lap.bestLap!).length / 1000).toFixed(1)} ko`);
  check('Trace illisible ou d\'un autre circuit ignorée', decodeLap('{oups', N) === null && decodeLap(null, N) === null && decodeLap(encodeLap(back), N + 1) === null, 'null, sans erreur');
  const holes = fill(Float32Array.from([NaN, 1, NaN, NaN, 4, NaN]), 5);
  check('Points sautés à grande vitesse', [0.5, 1, 2, 3, 4, 4.5].every((v, i) => near(holes[i], v, 1e-6)), [...holes].join(' '));
}

// 2. Réglages d'origine : même trajectoire, au bit près, qu'avant la nouvelle interface.
const script = (a: Partial<Assists> = {}) => {
  const c = new Circuit(VAL_DORAGE), s = c.samples[0], car = new Vehicle(TEMPETE, c.ground);
  car.assists = { ...DEFAULT_ASSISTS, ...a };
  car.reset(s.x, s.z, -Math.atan2(s.tz, s.tx));
  for (let i = 0; i < 240; i++) car.update(1 / 60, { ...NO_INPUT, throttle: 0.8 });
  for (let i = 0; i < 60; i++) car.update(1 / 60, { ...NO_INPUT, throttle: 0.3, steer: 0.06, hands: 'driver' });
  return car;
};
{
  const car = script();
  for (let i = 0; i < 60; i++) car.update(1 / 60, { ...NO_INPUT, brake: 0.4, hands: 'free' });
  const now = [car.pos.x, car.pos.z, car.vel.length(), car.steerInput, car.steerTorque, car.engine.rpm];
  // Valeurs relevées après les freins à pression, le répartiteur, l'ABS modulé et la relaxation
  // variable des pneus (2026-12-25), puis le raccord des bas-côtés (les roues droites finissent
  // sur le bord de la piste). Les réglages de l'interface ne doivent rien y changer.
  const ref = [-260.09201284674015, 5.6863020769462675, 17.15259107263542, 0.0032907279733584258, -0.15637113160285013, 2521.7719587878514];
  check('Conduite inchangée avec les réglages d\'origine', now.every((v, i) => near(v, ref[i], 1e-9)), `${now[0].toFixed(3)} m, ${(now[2] * 3.6).toFixed(2)} km/h, volant ${(now[3] * 450).toFixed(3)}°`);
}
// 3. Retour automatique et assistance : agissent seulement si on les règle.
{
  const still = (auto: number) => {
    const car = new Vehicle(TEMPETE, flatGround(500));
    car.assists = { ...DEFAULT_ASSISTS, autoCenter: auto };
    car.reset(0, 0, 0);
    for (let i = 0; i < 90; i++) car.update(1 / 60, { ...NO_INPUT, steer: 0.4, hands: 'driver' });
    for (let i = 0; i < 240; i++) car.update(1 / 60, { ...NO_INPUT, hands: 'free' });
    return car.steerInput * 450;
  };
  const off = still(0), on = still(1);
  check('Retour automatique', off > 120 && Math.abs(on) < off * 0.5, `à l'arrêt, volant lâché de 180° : ${off.toFixed(0)}° sans, ${on.toFixed(0)}° avec`);
  const hold = (assist: number) => {
    const car = script({ steerAssist: assist });
    for (let i = 0; i < 60; i++) car.update(1 / 60, { ...NO_INPUT, throttle: 0.3, steer: 0.06 });
    return Math.abs(car.steerTorque);
  };
  const soft = hold(1), normal = hold(0.5), hard = hold(0);
  check('Assistance de direction', soft < normal * 0.8 && hard > normal * 1.6, `${hard.toFixed(1)} / ${normal.toFixed(1)} / ${soft.toFixed(1)} N·m à 0, 50 et 100 %`);
}
// 4. Session quittée puis reprise : la voiture repart exactement du même instant.
{
  const car = script(), saved = car.save();
  const run = () => {
    for (let i = 0; i < 120; i++) car.update(1 / 60, { ...NO_INPUT, throttle: 0.6, steer: -0.03 });
    return [car.pos.x, car.pos.z, car.engine.rpm, car.gear, car.wheels[0].omega];
  };
  const a = run();
  car.reset(100, 100, 1);
  car.repair();
  car.restore(saved);
  const b = run();
  check('Reprise de la voiture', a.every((v, i) => v === b[i]), `même position après 2 s : ${a[0].toFixed(4)} m`);
}
// 5. Pédales : neutres d'origine, zone morte et progressivité.
{
  const raw = [0, 0.13, 0.5, 0.87, 1];
  check('Pédales brutes d\'origine', raw.every((v) => shapePedal(v, 0) === v && shapePedal(v, 0, 1) === v), 'course identique');
  check('Zone morte et progressivité', shapePedal(0.1, 0.1) === 0 && near(shapePedal(0.55, 0.1), 0.5) && shapePedal(1, 0.2, 2) === 1 && near(shapePedal(0.5, 0, 2), 0.25), '10 % : 0 puis 50 % à mi-course');
}
// 6. Direction : linéaire, bornée, calée 1:1 par défaut.
{
  const read = (axis: number, sensitivity: number) => {
    gamepads = [{ id: 'G29 Driving Force', index: 0, connected: true, mapping: '', axes: [axis, 1, 1, 0, 0, 1], buttons: [] }];
    const c = new Controls();
    c.sensitivity = sensitivity;
    return c.read(0.004, 30, 0.6, 2.98, 0).input.steer;
  };
  const one = [-0.8, -0.2, 0, 0.1, 0.5, 1].every((v) => near(read(v, 1), v));
  check('Sensibilité de direction', one && near(read(0.2, 1.5), 0.3) && near(read(0.4, 1.5), 0.6) && read(0.9, 1.5) === 1, '1:1 à 100 %, linéaire à 150 %, butée à 1');
  gamepads = [];
  const h = [-1, -3 / 7, 1 / 7, 5 / 7, 9 / 7, 0].map((v) => hat(v).join(','));
  check('Croix du volant', h.join(' ') === '0,-1 1,0 0,1 -1,0 0,0 0,0', 'haut, droite, bas, gauche, repos');
}
// 7. Réglages déjà enregistrés par l'ancienne version.
{
  const old = JSON.stringify({ assists: { gearbox: 'manual', autoClutch: false, abs: true, tcs: false, drive: 'RWD' }, wheel: { device: 540, handbrakeButton: 7 }, volume: 35, ambiance: 'dusk' });
  const s = mergeSettings(old, defaultSettings());
  check('Anciens réglages conservés', s.assists.gearbox === 'manual' && s.assists.drive === 'RWD' && s.wheel.device === 540 && s.wheel.handbrakeButton === 7 && s.volume === 35, 'boîte, transmission, volant, volume');
  check('Nouveaux réglages neutres', s.assists.autoCenter === 0 && s.assists.steerAssist === 0.5 && s.sensitivity === 1 && s.pedals.brakeGamma === 1 && s.pedals.brakeDead === 0 && s.bindings.keys.throttle[0] === 'KeyW', 'retour 0 %, assistance 50 %, sensibilité 100 %');
  {
    // Volant enregistré avant la réparation : ✕ frein à main, □ réparer, sauf bouton déjà pris.
    const old = (w: object) => mergeSettings(JSON.stringify({ wheel: { device: 900, handbrakeButton: -1, cameraButton: 3, ...w } }), defaultSettings()).wheel;
    const a = old({}), taken = old({ cameraButton: 1 }), mine = mergeSettings(JSON.stringify({ wheel: { handbrakeButton: -1, repairButton: -1 } }), defaultSettings()).wheel;
    const fresh = defaultSettings().wheel, uses = Object.entries(fresh).filter(([k, v]) => k.endsWith('Button') && (v as number) >= 0).map(([, v]) => v as number);
    check(
      'Frein à main et réparation au volant',
      a.handbrakeButton === 0 && a.repairButton === 1 && taken.repairButton === -1 && mine.handbrakeButton === -1 && mine.repairButton === -1 && new Set(uses).size === uses.length && !uses.some((b) => fresh.gearButtons.includes(b)) && conflicts(defaultBindings().pad, 'repair').length === 0,
      '✕ et □ par défaut, sans doublon, choix du joueur gardé',
    );
  }
  check('Réglages illisibles', mergeSettings('{oups', defaultSettings()).volume === 80 && mergeSettings('null', defaultSettings()).volume === 80, "valeurs d'origine");
  const b = mergeBindings({ keys: { ...defaultBindings().keys, camera: ['KeyL'] } });
  check('Touches en double signalées', conflicts(b.keys, 'camera').join() === 'lights' && conflicts(defaultBindings().keys, 'camera').length === 0 && keyLabel('KeyW') === 'Z' && keyLabel('Space') === 'Espace', 'caméra et phares');
}
// 8. Fiche du garage : calculée ou mesurée, jamais recopiée à la main sans contrôle.
{
  const p = peaks(TEMPETE.engine.torqueCurve);
  check('Puissance et couple', Math.round(p.hp) === 632 && p.torque === 750 && p.from === 1900 && p.to === 5600, `${p.hp.toFixed(0)} ch à ${p.hpRpm} tr/min, ${p.torque} N·m`);
  const car = new Vehicle(TEMPETE, flatGround(14000));
  car.reset(-6900, 0, 0);
  let t100 = 0, top = 0;
  for (let i = 0; i < 60 * 100; i++) {
    car.update(1 / 60, { ...NO_INPUT, throttle: 1 });
    if (!t100 && car.speed * 3.6 >= 100) t100 = (i + 1) / 60;
    top = Math.max(top, car.speed * 3.6);
  }
  {
    const r = new Vehicle(RAFALE, flatGround(14000));
    r.reset(-6900, 0, 0);
    let r100 = 0, rTop = 0;
    for (let i = 0; i < 60 * 60; i++) {
      r.update(1 / 60, { ...NO_INPUT, throttle: 1 });
      if (!r100 && r.speed * 3.6 >= 100) r100 = (i + 1) / 60;
      rTop = Math.max(rTop, r.speed * 3.6);
    }
    check('Fiche de la Rafale R5', near(rTop, RAFALE_TOP_SPEED_KMH, 3) && near(r100, RAFALE_ZERO_TO_100_S, 0.15), `${rTop.toFixed(0)} km/h, ${r100.toFixed(2)} s`);
  }
  check('Vitesse maximale et 0-100 affichés', car.wheels.every((w) => w.surface === Surface.Asphalt) && near(top, TOP_SPEED_KMH, 3) && near(t100, ZERO_TO_100_S, 0.1), `${top.toFixed(0)} km/h, ${t100.toFixed(2)} s`);
}

// --- Couleurs et opacité de l'interface ---
{
  const css = readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');
  check('Lavande : couleurs d\'origine', Object.entries(BASE).every(([k, v]) => colorIn(v, THEMES[0]) === v && css.includes(`${k}: ${v};`)) && Object.entries(PANELS).every(([k, v]) => near(panelOpacity(v, OPACITY.default), v) && css.includes(`${k}: ${v};`)), `${Object.keys(BASE).length} couleurs, ${Object.keys(PANELS).length} opacités`);
  const lum = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  // Textes sur leurs fonds, dans chaque couleur.
  const pairs: [string, string][] = [['#000000', BASE['--lav-3']], [BASE['--mute-lav'], BASE['--lav-1']], [BASE['--mute-ink'], '#fafafa'], [BASE['--lav-2'], '#000000'], [BASE['--mute'], '#000000'], ['#000000', BASE['--alert']]];
  const worst = Math.min(...THEMES.flatMap((t) => pairs.map(([a, b]) => ratio(colorIn(a, t), colorIn(b, t)))));
  check('Textes lisibles dans les huit couleurs', worst >= 4.5, `contraste le plus faible : ${worst.toFixed(2)}:1`);
  check('Opacité', panelOpacity(0.8, 100) === 1 && near(panelOpacity(0.8, 40), 0.4) && panelOpacity(0.8, 0) === panelOpacity(0.8, OPACITY.min), 'de 40 % à 100 %');
  const old = mergeSettings('{"volume":30}', defaultSettings());
  check('Anciens réglages : lavande à 80 %', old.theme === 'lavande' && old.opacity === 80 && themeOf('inconnu') === THEMES[0], 'inchangé');
}

console.log(failed ? `\n${failed} test(s) d'interface en échec` : "\nTous les tests d'interface passent");
process.exit(failed ? 1 : 0);
