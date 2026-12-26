/** Circuits et environnements : tracé, relief, mode de jeu et lumière. */
import { LIGHTS } from '../../render/lightShots';
import type { Ambiance } from '../../render/scene';
import { $, $$, num } from '../dom';
import type { CircuitId } from '../../track/circuit';
import { isWorldEvent, listWorlds, worldEvent } from '../../track/worlds';
import type { Game, Screen } from '../game';
import { formatTime } from '../settings';

/** Spéciales par surface, rangées sous le bouton « Spéciales ». */
const STAGES: { id: CircuitId; label: string; surface: string }[] = [
  { id: 'causse', label: 'Causse', surface: 'Gravier' },
  { id: 'lacets', label: 'Lacets', surface: 'Asphalte' },
  { id: 'colblanc', label: 'Col Blanc', surface: 'Neige' },
];
import { curvePath, SECTORS, SPEED_HI, SPEED_LO, trackMap } from '../telemetry';

export function circuitsScreen(game: Game): Screen {
  const { circuit, settings, lap, shots } = game;
  const S = circuit.samples, N = S.length;
  $('circuitName').textContent = circuit.def.name;
  $('circuitName').classList.toggle('long', circuit.def.name.length > 20);
  $('cLength').textContent = `${num(circuit.length / 1000, 2)} km`;
  const ys = S.map((s) => s.y), lo = Math.min(...ys), hi = Math.max(...ys);
  $('cClimb').textContent = `${Math.round(hi - lo)} m`;
  $('cSummit').textContent = `Point haut à ${num((ys.indexOf(hi) / N) * (circuit.length / 1000), 1)} km`;

  // --- Tracé, départ et secteurs ---
  const svg = $<SVGSVGElement>('circuitMap'), map = trackMap(S, 14);
  svg.setAttribute('viewBox', map.viewBox);
  for (const c of ['wide', 'line']) $$<SVGPathElement>(`.${c}`, svg)[0].setAttribute('d', map.d);
  const at = (i: number) => map.at(S[i].x, S[i].z);
  const [sx, sy] = at(0);
  $$<SVGPathElement>('.start', svg)[0].setAttribute('d', `M${sx} ${sy - 8}V${sy + 9}`);
  let marks = `<text x="${sx + 6}" y="${sy + 16}">Départ</text>`;
  for (let k = 0; k < SECTORS; k++) {
    const [x, y] = at(Math.round((k * N) / SECTORS));
    if (k) marks += `<circle cx="${x}" cy="${y}" r="4.5"/>`;
    // Étiquette à l'intérieur du circuit : du côté opposé au centre du plan, elle sortirait du cadre.
    const m = at(Math.round(((k + 0.5) * N) / SECTORS)), b = S[Math.round(((k + 0.5) * N) / SECTORS)];
    const side = Math.sign((200 - m[0]) * b.rx + (80 - m[1]) * b.rz) || 1;
    marks += `<text text-anchor="middle" x="${m[0] + b.rx * side * 18}" y="${m[1] + b.rz * side * 18 + 3}">S${k + 1}</text>`;
  }
  $$('g', svg as unknown as HTMLElement)[0].innerHTML = marks;

  const [white, black] = $$<SVGPathElement>('#relief path');
  $$<SVGSVGElement>('#relief svg')[0].setAttribute('viewBox', `0 0 ${N} 100`);
  black.setAttribute('d', curvePath(ys, lo - 3, hi + 1));

  // --- Mode ---
  const modes = $$<HTMLButtonElement>('#circuitModes button[data-mode]');
  // Épreuve : circuit ou spéciales de rallye.
  const events = $$<HTMLButtonElement>('#events button[data-event]');
  for (const b of events) {
    b.ariaPressed = String(b.dataset.event === settings.event);
    // Les spéciales (Crêtes, Trois Vallées) se courent en Rafale R5.
    b.onclick = () => {
      const event = b.dataset.event as CircuitId;
      game.change(event === 'valdorage' ? { event } : { event, car: 'rafale' });
    };
  }
  // Spéciales par surface : une liste qui s'ouvre sous « Spéciales ».
  const stagesBtn = $<HTMLButtonElement>('stagesBtn'), stagesPop = $('stagesPop');
  const stage = STAGES.find((st) => st.id === settings.event);
  stagesBtn.textContent = stage?.label ?? 'Spéciales';
  stagesBtn.ariaPressed = String(stage !== undefined);
  const showStages = (on: boolean) => {
    stagesPop.hidden = !on;
    stagesBtn.ariaExpanded = String(on);
    if (!on) return;
    const r = stagesBtn.getBoundingClientRect();
    stagesPop.style.left = `${r.left}px`;
    stagesPop.style.top = `${r.bottom + 4}px`;
    $('stagesList').replaceChildren(
      ...STAGES.map((st) => {
        const b = document.createElement('button');
        b.setAttribute('role', 'menuitemradio');
        b.setAttribute('aria-checked', String(settings.event === st.id));
        b.textContent = st.label;
        const info = document.createElement('span');
        info.textContent = st.surface;
        b.append(info);
        b.onclick = () => {
          showStages(false);
          game.change({ event: st.id, car: 'rafale' });
        };
        return b;
      }),
    );
    ($$<HTMLButtonElement>('button', stagesPop)[0] ?? stagesPop).focus();
  };
  stagesBtn.onclick = () => showStages(stagesPop.hidden);
  addEventListener('pointerdown', (e) => {
    if (!stagesPop.hidden && !stagesPop.contains(e.target as Node) && e.target !== stagesBtn) showStages(false);
  });
  addEventListener('resize', () => showStages(false));

  // Mondes de l'éditeur : une liste qui s'ouvre sous « Mes mondes ».
  const worldsBtn = $<HTMLButtonElement>('worldsBtn'), pop = $('worldsPop');
  const current = isWorldEvent(settings.event) ? circuit.def.name : null;
  worldsBtn.textContent = current ?? 'Mes mondes';
  worldsBtn.ariaPressed = String(current !== null);
  const showWorlds = (on: boolean) => {
    pop.hidden = !on;
    worldsBtn.ariaExpanded = String(on);
    if (!on) return;
    const r = worldsBtn.getBoundingClientRect();
    pop.style.left = `${r.left}px`;
    pop.style.top = `${r.bottom + 4}px`;
    const list = $('worldsList');
    const worlds = listWorlds();
    list.replaceChildren(
      ...worlds.map((w) => {
        const b = document.createElement('button');
        b.setAttribute('role', 'menuitemradio');
        b.setAttribute('aria-checked', String(settings.event === worldEvent(w.id)));
        b.textContent = w.track.name;
        const info = document.createElement('span');
        info.textContent = w.track.style === 'rally' ? 'Rallye' : 'Circuit';
        b.append(info);
        b.onclick = () => {
          showWorlds(false);
          game.change({ event: worldEvent(w.id) });
        };
        return b;
      }),
    );
    if (!worlds.length) {
      const p = document.createElement('p');
      p.className = 'sub';
      p.textContent = 'Aucun monde pour l’instant : crée le tien dans l’éditeur.';
      list.append(p);
    }
    ($$<HTMLButtonElement>('button', pop)[0] ?? pop).focus();
  };
  worldsBtn.onclick = () => showWorlds(pop.hidden);
  $('worldsEditor').onclick = () => {
    showWorlds(false);
    game.nav.go('editor');
  };
  addEventListener('pointerdown', (e) => {
    if (!pop.hidden && !pop.contains(e.target as Node) && e.target !== worldsBtn) showWorlds(false);
  });
  addEventListener('resize', () => showWorlds(false));

  for (const b of modes)
    b.onclick = () => {
      settings.free = b.dataset.mode === 'free';
      game.apply();
      sync();
    };

  // --- Lumières : de vraies vues du jeu ---
  const lights = LIGHTS.map(({ id, name }) => {
    const b = document.createElement('button');
    b.setAttribute('role', 'radio');
    const label = document.createElement('span');
    label.textContent = name;
    b.append(label);
    b.onclick = () => choose(id);
    $('lights').append(b);
    return b;
  });
  const choose = (id: Ambiance) => {
    if (settings.ambiance === id) return;
    settings.ambiance = id;
    game.light();
    game.apply();
    sync();
  };
  const place = () =>
    LIGHTS.forEach(({ id }, i) => {
      const c = shots.get(id);
      if (c && !lights[i].querySelector('canvas')) lights[i].prepend(c);
    });
  $('drive').onclick = () => void game.start();

  const sync = () => {
    for (const b of modes) b.ariaPressed = String((b.dataset.mode === 'free') === settings.free);
    LIGHTS.forEach(({ id }, i) => lights[i].setAttribute('aria-checked', String(id === settings.ambiance)));
    const light = LIGHTS.find((l) => l.id === settings.ambiance)!.name.toLowerCase();
    $('driveRecap').textContent = `${game.def.name}, ${settings.free ? 'mode libre, sans chrono' : 'contre-la-montre'}, ${light}`;
  };

  let wait = 0;
  return {
    hide() {
      showWorlds(false);
      showStages(false);
    },
    show() {
      sync();
      place();
      $('cBest').textContent = lap.best === null ? 'Aucun' : formatTime(lap.best);
      const best = lap.bestLap;
      white.setAttribute('d', best ? curvePath(best.speed, SPEED_LO, SPEED_HI) : '');
      $('reliefSpeed').hidden = !best;
      wait = 0.7;
    },
    frame(dt) {
      // On laisse l'écran s'ouvrir avant de prendre les vues, une à la fois.
      if ((wait -= dt) > 0) return;
      wait = 0.15;
      if (shots.step(settings.ambiance)) place();
      else wait = Infinity;
    },
  };
}
