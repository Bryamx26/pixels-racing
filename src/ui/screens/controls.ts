/** Commandes : le matériel en direct, le calibrage et les touches réassignables. */
import { conflicts, defaultBindings, KEY_NAMES, keyLabel, padLabel, readLayout, wheelLabel, type KeyAction, type PadAction } from '../../input/bindings';
import { G29_DEFAULT, isWheelPad, pads, type WheelConfig } from '../../input/controls';
import { calibrate } from '../calibrate';
import { $, liveDash, liveTurn, num } from '../dom';
import type { Game, Screen } from '../game';

type WheelButton = 'shiftUpButton' | 'shiftDownButton' | 'handbrakeButton' | 'cameraButton' | 'resetButton' | 'starterButton' | 'repairButton' | 'pauseButton';
const WHEEL: [WheelButton, string][] = [
  ['shiftUpButton', 'Rapport\u00a0+'], ['shiftDownButton', 'Rapport\u00a0−'], ['handbrakeButton', 'Frein à main'], ['cameraButton', 'Caméra'],
  ['resetButton', 'Remise en piste'], ['starterButton', 'Démarreur'], ['repairButton', 'Réparer'], ['pauseButton', 'Pause'],
];
const PAD: [PadAction, string][] = [
  ['throttle', 'Accélérer'], ['brake', 'Freiner'], ['handbrake', 'Frein à main'], ['clutch', 'Embrayage'], ['shiftUp', 'Rapport\u00a0+'],
  ['shiftDown', 'Rapport\u00a0−'], ['camera', 'Caméra'], ['reset', 'Remise en piste'], ['repair', 'Réparer'], ['pause', 'Pause'],
];
const TABS = ['Volant', 'Clavier', 'Manette', 'Tactile'] as const;
/** Place des rapports sur la grille du levier. */
const GATE: Record<number, [number, number]> = { 0: [96, 75], 1: [24, 38], 2: [24, 112], 3: [96, 38], 4: [96, 112], 5: [168, 38], 6: [168, 112], [-1]: [240, 112] };

interface Line { name: string; /** Texte fixe (non réassignable). */ fixed?: string; label?: string; empty?: boolean; clash?: string[]; assign?: 'key' | 'button'; set?(v: string | number): void }

export function controlsScreen(game: Game): Screen & { calibrate(): void } {
  const { settings: s, controls, nav } = game;
  let tab = 0;
  let waiting: { el: HTMLButtonElement; line: Line; rest: Set<string> } | null = null;
  let message = '';

  const tabs = TABS.map((name, i) => {
    const b = document.createElement('button');
    b.setAttribute('role', 'tab');
    b.textContent = name;
    b.onclick = () => {
      tab = i;
      message = '';
      render();
    };
    b.id = `devTab${i}`;
    b.setAttribute('aria-controls', 'binds');
    $('devTabs').append(b);
    return b;
  });

  function lines(): Line[] {
    if (tab === 1)
      return (Object.keys(KEY_NAMES) as KeyAction[]).map((a) => ({
        name: KEY_NAMES[a],
        label: s.bindings.keys[a].map(keyLabel).join(' ou '),
        clash: conflicts(s.bindings.keys, a).map((k) => KEY_NAMES[k]),
        assign: 'key',
        set: (code) => (s.bindings.keys[a] = [String(code), ...s.bindings.keys[a].slice(1).filter((c) => c !== code)]),
      }));
    if (tab === 2)
      return [
        { name: 'Direction', fixed: 'Stick gauche' },
        ...PAD.map(([a, name]): Line => ({ name, label: padLabel(s.bindings.pad[a]), clash: conflicts(s.bindings.pad, a).map((k) => PAD.find(([p]) => p === k)![1]), assign: 'button', set: (b) => (s.bindings.pad[a] = Number(b)) })),
      ];
    if (tab === 3)
      return [
        { name: 'Direction', fixed: s.touch.steer === 'wheel' ? 'Volant à tourner' : s.touch.steer === 'arrows' ? 'Flèches' : 'Inclinaison' },
        { name: 'Pédales', fixed: 'Doigt plus haut : plus fort' },
        { name: 'Reculer', fixed: "Frein gardé à l'arrêt" },
        { name: 'Boutons', fixed: 'Vue, phares, pause' },
        { name: 'Rapports', fixed: 'Selon la boîte choisie' },
        { name: 'Volant lâché', fixed: 'Ramené par les pneus' },
      ];
    const w = s.wheel, uses = Object.fromEntries(WHEEL.map(([k]) => [k, w[k]])) as Record<WheelButton, number>;
    return [
      { name: 'Direction', fixed: 'Volant' },
      { name: 'Accélérer', fixed: 'Pédale droite' },
      { name: 'Freiner', fixed: 'Pédale centrale' },
      { name: 'Embrayage', fixed: w.clutchAxis < 0 ? 'Sans pédale' : 'Pédale gauche' },
      { name: 'Rapports 1 à 6, R', fixed: w.gearButtons.some((b) => b >= 0) ? 'Levier en H' : 'Sans levier' },
      ...WHEEL.map(([k, name]): Line => ({ name, label: wheelLabel(w[k]), empty: w[k] < 0, clash: conflicts(uses, k).map((c) => WHEEL.find(([a]) => a === c)![1]), assign: 'button', set: (b) => (w[k as keyof WheelConfig & WheelButton] = Number(b)) })),
    ];
  }

  function render(): void {
    stop();
    tabs.forEach((b, i) => b.setAttribute('aria-selected', String(i === tab)));
    $('controls').dataset.tab = String(tab);
    const all = lines(), grid = document.createElement('div'), foot = document.createElement('div');
    grid.className = 'grid';
    grid.style.setProperty('--rows', String(Math.ceil(all.length / 2)));
    let clash = '';
    for (const l of all) {
      const row = document.createElement('div'), name = document.createElement('span');
      name.textContent = l.name;
      row.append(name);
      if (l.fixed !== undefined) {
        const e = document.createElement('em');
        e.textContent = l.fixed;
        row.append(e);
      } else {
        const b = document.createElement('button');
        b.textContent = l.label!;
        b.ariaLabel = `${l.name} : ${l.label}, modifier`;
        b.classList.toggle('empty', !!l.empty);
        b.classList.toggle('clash', !!l.clash?.length);
        if (l.clash?.length) clash = `« ${l.name} » partage sa touche avec « ${l.clash[0]} ».`;
        b.onclick = () => wait(b, l);
        row.append(b);
      }
      grid.append(row);
    }
    foot.className = 'foot';
    const text = document.createElement('span');
    text.textContent = clash || message || ['Les pédales et le levier se règlent avec « Calibrer le volant ».', 'Choisis une action, puis appuie sur la nouvelle touche. Échap annule.', 'Choisis une action, puis appuie sur le nouveau bouton.', 'La direction et la sensibilité se changent dans Paramètres, Écran tactile.'][tab];
    foot.append(text);
    if (tab < 3) {
      const b = document.createElement('button');
      b.textContent = "Rétablir les touches d'origine";
      b.onclick = () => {
        const d = defaultBindings();
        if (tab === 1) s.bindings.keys = d.keys;
        else if (tab === 2) s.bindings.pad = d.pad;
        else for (const [k] of WHEEL) s.wheel[k] = G29_DEFAULT[k];
        game.apply();
        render();
      };
      foot.append(b);
    }
    $('binds').setAttribute('aria-labelledby', `devTab${tab}`);
    $('binds').replaceChildren(grid, foot);
  }

  // --- Choix d'une touche ou d'un bouton ---
  const pressed = (): Set<string> => {
    const out = new Set<string>();
    for (const p of pads()) if (isWheelPad(p) === (tab === 0)) p.buttons.forEach((b, i) => b.value > 0.5 && out.add(String(i)));
    return out;
  };
  function wait(el: HTMLButtonElement, line: Line): void {
    const same = waiting?.el === el;
    stop();
    if (same) return;
    waiting = { el, line, rest: pressed() };
    el.classList.add('wait');
    el.textContent = 'Appuie…';
    nav.mute = line.assign === 'button';
  }
  function stop(): void {
    if (!waiting) return;
    waiting.el.classList.remove('wait');
    waiting.el.textContent = waiting.line.label!;
    waiting = null;
    nav.mute = false;
  }
  function assign(v: string | number): void {
    const { line, el } = waiting!, i = [...$('binds').querySelectorAll('button')].indexOf(el);
    line.set!(v);
    game.apply();
    message = '';
    render();
    [...$('binds').querySelectorAll('button')][i]?.focus();
  }
  // Avant tout le reste : la touche choisie ne doit pas aussi naviguer.
  addEventListener('keydown', (e) => {
    if (!waiting || nav.screen !== 'controls') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.key === 'Escape' && waiting.line.name !== KEY_NAMES.pause) return stop();
    if (waiting.line.assign === 'key') assign(e.code);
  }, true);

  // --- Calibrage (les étapes existantes) ---
  function begin(): void {
    tab = 0;
    render();
    $('calibStart').hidden = true;
    nav.mute = true;
    calibrate(
      $('calib'),
      s.wheel,
      () => {
        nav.mute = false;
        $('calibStart').hidden = false;
        $('calibStart').textContent = 'Recommencer le calibrage';
        game.apply();
        render();
      },
      (t) => game.hud.toast(t),
    );
    $('calib').querySelector('button')?.focus();
  }
  $('calibStart').onclick = begin;

  // --- Matériel en direct ---
  const rim = liveTurn('liveRim'), dot = liveTurn('liveDot'), arc = liveDash('liveArc');
  const [deg, unit] = [$('liveDeg').querySelector('b')!, $('liveDeg').querySelector('span')!];
  const gauge = (id: string) => (v: number) => $(id).style.setProperty('--v', v.toFixed(2));
  const bars = { clutch: gauge('lClutch'), brake: gauge('lBrake'), throttle: gauge('lGas') };
  const shift = $<SVGCircleElement>('shiftDot');

  const refresh = () => {
    const w = pads().find(isWheelPad);
    $('liveState').textContent = w ? `Détecté : ${w.id.replace(/\(.*?\)/g, '').trim()}` : 'Aucun volant détecté. Branche-le, puis appuie sur une pédale.';
    unit.textContent = `sur ±${game.car.spec.steering.lockDeg / 2}°, ${s.sensitivity === 1 ? '1:1 avec la voiture' : `sensibilité ${Math.round(s.sensitivity * 100)} %`}`;
  };

  return {
    calibrate: begin,
    refresh,
    show() {
      void readLayout().then(render);
      const pad = pads().some((p) => !isWheelPad(p)), wheel = pads().some(isWheelPad);
      tab = wheel ? 0 : pad ? 2 : game.touch.wanted ? 3 : tab;
      $('calib').hidden = true;
      $('calibStart').hidden = false;
      message = '';
      refresh();
      render();
    },
    hide() {
      stop();
      nav.mute = false;
    },
    frame(dt) {
      if (waiting?.line.assign === 'button') {
        const now = pressed();
        for (const b of waiting.rest) if (!now.has(b)) waiting.rest.delete(b);
        const hit = [...now].find((b) => !waiting!.rest.has(b));
        if (hit !== undefined) assign(Number(hit));
      }
      // Lecture réelle des commandes, comme en piste, sans rien envoyer à la voiture.
      const { input } = controls.read(Math.max(dt, 0.001), 0, 1, 1, 0);
      const x = input.hands === 'free' ? 0 : input.steer;
      const half = game.car.spec.steering.lockDeg / 2;
      rim(x * half);
      dot(x * 120);
      const seg = x * 50;
      arc(seg >= 0 ? `0 50 ${seg.toFixed(1)} 100` : `0 ${(50 + seg).toFixed(1)} ${(-seg).toFixed(1)} 100`);
      const d = `${num(x * half)}°`;
      if (deg.textContent !== d) deg.textContent = d;
      bars.clutch(input.clutch);
      bars.brake(input.brake);
      bars.throttle(input.throttle);
      const [gx, gy] = GATE[input.hGear ?? 0];
      shift.setAttribute('cx', String(gx));
      shift.setAttribute('cy', String(gy));
    },
  };
}
