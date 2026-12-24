/** Garage : la voiture en 3D, sa peinture et sa fiche, calculée depuis la physique. */
import { CARS, type CarId } from '../../cars';
import type { Studio } from '../../render/studio';
import { $, $$, num } from '../dom';
import type { Game, Screen } from '../game';
import { PAINTS } from '../settings';

/** Puissance en chevaux pour un couple (N·m) à un régime (tr/min). */
const HP = 7023.5;

/** Puissance et couple maxi d'une courbe de couple, et les régimes où on les trouve. */
export function peaks(curve: [number, number][]): { hp: number; hpRpm: number; torque: number; from: number; to: number } {
  const torque = Math.max(...curve.map(([, t]) => t));
  const flat = curve.filter(([, t]) => t === torque).map(([r]) => r);
  let hp = 0, hpRpm = 0;
  for (let i = 1; i < curve.length; i++) {
    const [r0, t0] = curve[i - 1], [r1, t1] = curve[i];
    for (let r = r0; r <= r1; r += 10) {
      const p = ((t0 + ((t1 - t0) * (r - r0)) / (r1 - r0)) * r) / HP;
      if (p > hp) (hp = p), (hpRpm = r);
    }
  }
  return { hp, hpRpm, torque, from: flat[0], to: flat[flat.length - 1] };
}

export function garageScreen(game: Game, studio: Studio): Screen {
  const def = game.def;
  const spec = game.car.spec, curve = spec.engine.torqueCurve, k = peaks(curve);
  const lo = curve[0][0], hi = curve[curve.length - 1][0];
  const x = (r: number) => ((r - lo) / (hi - lo)) * 400;

  // --- Fiche ---
  const line = (f: (r: number, t: number) => number) => {
    let d = '';
    for (let i = 1; i < curve.length; i++) {
      const [r0, t0] = curve[i - 1], [r1, t1] = curve[i];
      for (let q = i === 1 ? 0 : 1; q <= 8; q++) {
        const r = r0 + ((r1 - r0) * q) / 8, t = t0 + ((t1 - t0) * q) / 8;
        d += `${d ? 'L' : 'M'}${x(r).toFixed(1)} ${(114 - f(r, t) * 108).toFixed(1)}`;
      }
    }
    return d;
  };
  $$<SVGPathElement>('#power .torque')[0].setAttribute('d', line((_, t) => t / (k.torque * 1.04)));
  $$<SVGPathElement>('#power .kw')[0].setAttribute('d', line((r, t) => (t * r) / HP / (k.hp * 1.1)));
  $('rpmLo').textContent = num(lo);
  $('rpmHi').textContent = num(hi);
  $('factPower').textContent = num(k.hp);
  $('factPowerNote').textContent = `à ${num(Math.round(k.hpRpm / 100) * 100)} tr/min, ${def.engine}`;
  $('factPowerBar').style.width = `${Math.min(100, (k.hp / 700) * 100)}%`;
  $('factTorque').textContent = num(k.torque);
  $('factTorqueNote').textContent = `de ${num(k.from)} à ${num(k.to)} tr/min`;
  $('factTorqueBar').style.left = `${x(k.from) / 4}%`;
  $('factTorqueBar').style.width = `${(x(k.to) - x(k.from)) / 4}%`;
  $('factTop').textContent = num(def.topSpeed);
  $('factAccel').textContent = `${num(def.zeroTo100, 1)} s`;
  $('garageTitle').textContent = def.name;

  // --- Véhicule : changer recharge la scène avec l'autre voiture ---
  const slots = $$<HTMLButtonElement>('#cars button[data-car]');
  for (const b of slots) {
    b.ariaPressed = String(b.dataset.car === def.id);
    b.onclick = () => game.change({ car: b.dataset.car as CarId });
  }
  void CARS;
  $('factMass').textContent = `${num(spec.mass)} kg`;

  // --- Peinture ---
  const dots = PAINTS.map((p) => {
    const b = document.createElement('button');
    b.style.background = p.color;
    b.ariaLabel = p.name;
    b.onclick = () => {
      game.settings.paint = p.color;
      game.apply();
      studio.dirty = true;
      paint();
    };
    $('paints').append(b);
    return b;
  });
  const paint = () => {
    if (!def.paintable) {
      // Décoration de rallye fixe : les teintes unies ne s'appliquent pas.
      $('paints').hidden = true;
      $('paintName').textContent = 'décoration rallye';
      return;
    }
    PAINTS.forEach((p, i) => (dots[i].ariaPressed = String(p.color === game.settings.paint)));
    $('paintName').textContent = PAINTS.find((p) => p.color === game.settings.paint)?.name ?? 'personnalisée';
  };

  // --- Caméra : au doigt, à la souris, au clavier et avec la réglette ---
  const range = $<HTMLInputElement>('orbitRange'), orbit = $('orbit');
  const sync = () => (range.value = String(Math.round(studio.yaw)));
  let id: number | null = null, last = 0, speed = 0;
  orbit.addEventListener('pointerdown', (e) => {
    if (id !== null) return;
    id = e.pointerId;
    orbit.setPointerCapture(id);
    last = e.clientX;
    speed = 0;
  });
  orbit.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    speed = ((last - e.clientX) / orbit.clientWidth) * 200;
    last = e.clientX;
    studio.turn(speed);
    sync();
  });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    orbit.addEventListener(t, (e) => {
      if (e.pointerId === id) id = null;
    });
  orbit.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowLeft' ? -6 : e.key === 'ArrowRight' ? 6 : 0;
    if (!d) return;
    e.preventDefault();
    studio.turn(d);
    sync();
  });
  range.addEventListener('input', () => studio.turn(Number(range.value) - studio.yaw));
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  return {
    show() {
      paint();
      speed = 0;
      const a = game.settings.assists;
      $('factDrive').textContent = `${a.drive === 'AWD' ? '4 × 4' : 'Propulsion'}, ${spec.gearbox.gears.length} rapports`;
      // L'entrée animée déplace le titre : on dessine le fond à sa place finale.
      studio.open();
      sync();
    },
    hide: () => studio.close(),
    frame(dt) {
      // La voiture finit son élan après un geste.
      if (id === null && Math.abs(speed) > 0.02 && !calm.matches) {
        studio.turn(speed);
        speed *= Math.exp(-dt * 5);
        sync();
      }
      studio.render();
    },
  };
}
