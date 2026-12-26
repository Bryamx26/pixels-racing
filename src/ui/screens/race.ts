/**
 * Course contre l'IA : réglages (formule, adversaires, niveau, tours, place sur la grille),
 * plateau des pilotes et temps de référence, puis écran des résultats.
 */
import { field, LEVEL_NAMES, LEVELS, STYLE_NAMES, type Difficulty } from '../../race/drivers';
import { loadGhost, loadRefs } from '../../race/ghost';
import type { GridSpot, RaceConfig, RaceMode } from '../../race/race';
import { $ } from '../dom';
import type { Game, Screen } from '../game';
import { results } from '../raceHud';
import { formatTime } from '../settings';
import { gapText } from '../raceHud';

interface Choice<T> {
  label: string;
  value: T;
}

export function raceScreen(game: Game, refKey: () => string): Screen {
  const { settings, circuit } = game;
  const cfg = settings.race;
  const opts = $('raceOpts');
  const groups: { key: keyof RaceConfig; el: HTMLElement; when?: () => boolean }[] = [];

  const group = <T extends RaceConfig[keyof RaceConfig]>(key: keyof RaceConfig, title: string, choices: Choice<T>[], when?: () => boolean) => {
    const box = document.createElement('div');
    box.className = 'opt';
    const cap = document.createElement('span');
    cap.className = 'cap';
    cap.textContent = title;
    const seg = document.createElement('div');
    seg.className = 'seg';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', title);
    for (const c of choices) {
      const b = document.createElement('button');
      b.textContent = c.label;
      b.dataset.value = String(c.value);
      b.onclick = () => {
        (cfg as unknown as Record<string, unknown>)[key] = c.value;
        game.apply();
        sync();
      };
      seg.append(b);
    }
    box.append(cap, seg);
    opts.append(box);
    groups.push({ key, el: box, when });
  };
  group<RaceMode>('mode', 'Formule', [
    { label: 'Course', value: 'race' },
    { label: 'Contre-la-montre', value: 'trial' },
  ]);
  group<number>('opponents', 'Adversaires', [1, 2, 3, 4, 5, 6, 7].map((n) => ({ label: String(n), value: n })));
  group<Difficulty>('difficulty', 'Niveau', [...LEVELS.map((l) => ({ label: LEVEL_NAMES[l], value: l as Difficulty })), { label: 'Mixte', value: 'mixte' }]);
  group<number>('laps', 'Tours', [1, 2, 3, 5, 10].map((n) => ({ label: String(n), value: n })), () => cfg.mode === 'race');
  group<GridSpot>('grid', 'Départ', [
    { label: 'Pole', value: 'pole' },
    { label: 'Milieu', value: 'middle' },
    { label: 'Dernier', value: 'back' },
  ], () => cfg.mode === 'race');

  function sync(): void {
    for (const g of groups) {
      g.el.hidden = g.when ? !g.when() : false;
      for (const b of g.el.querySelectorAll('button')) b.ariaPressed = String(b.dataset.value === String(cfg[g.key]));
    }
    const trial = cfg.mode === 'trial';
    $('raceWhere').textContent = `${circuit.def.name}, ${game.def.name}`;
    const list = field(cfg.opponents, cfg.difficulty, cfg.seed);
    $('raceCount').textContent = `${list.length + 1} voitures`;
    $('raceList').replaceChildren(
      ...list.map(({ profile, level }) => {
        const li = document.createElement('li');
        li.style.setProperty('--paint', profile.paint);
        li.innerHTML = `<i>${profile.number}</i><b></b><span></span>`;
        (li.children[1] as HTMLElement).textContent = profile.name;
        (li.children[2] as HTMLElement).textContent = `${LEVEL_NAMES[level]} · ${STYLE_NAMES[profile.style]}`;
        return li;
      }),
    );
    // Contre-la-montre : temps de référence déjà réalisés sur cette épreuve, et ton fantôme.
    const refs = loadRefs(refKey());
    const mine = loadGhost(refKey());
    const parts = LEVELS.filter((l) => refs[l] !== undefined).map((l) => `${LEVEL_NAMES[l]} ${formatTime(refs[l]!)}`);
    $('raceRef').textContent = trial
      ? `${mine ? `Ton fantôme : ${formatTime(mine.t)}. ` : 'Ton meilleur passage deviendra ton fantôme. '}${parts.length ? `Références : ${parts.join(', ')}.` : 'Les pilotes roulent en fantômes, sans contact.'}`
      : 'Contacts entre voitures, dégâts et remises en piste comme pour toi.';
    $('raceRecap').textContent = trial
      ? `Spéciale chronométrée contre ${list.length} fantôme${list.length > 1 ? 's' : ''}`
      : `${cfg.laps} tour${cfg.laps > 1 ? 's' : ''}, ${list.length + 1} voitures, départ ${cfg.grid === 'pole' ? 'en pole' : cfg.grid === 'middle' ? 'au milieu' : 'en fond de grille'}`;
  }

  $('raceGo').onclick = () => void game.startRace();
  $('raceBack').onclick = () => game.nav.go('modes');
  $('raceEvent').onclick = () => game.nav.go('circuits');
  return {
    show() {
      // Une spéciale de rallye se court plutôt contre la montre (route étroite).
      sync();
    },
  };
}

/** Écran de fin : classement, temps, écarts, meilleurs tours. Il se met à jour tant que d'autres roulent. */
export function resultsScreen(game: Game): Screen {
  let wait = 0;
  const draw = () => {
    const race = game.race;
    if (!race) return;
    const rows = results(race);
    const me = rows.find((r) => r.e.player)!;
    const trial = race.config.mode === 'trial';
    $('resCap').textContent = `${race.circuit.def.name} · ${trial ? 'Contre-la-montre' : `${race.config.laps} tour${race.config.laps > 1 ? 's' : ''}`}`;
    $('resTitle').textContent = me.place === 1 ? 'Victoire' : me.place <= 3 ? `Podium, ${me.place}e` : `${me.place}e sur ${rows.length}`;
    const waiting = rows.some((r) => r.projected);
    $('resSub').textContent = waiting ? 'Les autres pilotes terminent : les temps marqués ≈ sont estimés.' : me.place === 1 ? 'Tu as battu tous les pilotes IA.' : `${gapText(me.gap)} sur ${rows[0].e.name}.`;
    $('resBestHead').hidden = trial;
    const body = $('resTable').querySelector('tbody')!;
    body.replaceChildren(
      ...rows.map((r) => {
        const tr = document.createElement('tr');
        tr.classList.toggle('me', r.e.player);
        tr.style.setProperty('--paint', r.e.player ? 'var(--lav-2)' : r.e.paint);
        const cells = [String(r.place), r.e.player ? 'Toi' : r.e.name, r.level, r.time === null ? '—' : `${r.projected ? '≈ ' : ''}${formatTime(r.time)}`, gapText(r.gap), formatTime(r.best)];
        cells.forEach((c, i) => {
          const td = document.createElement('td');
          td.textContent = c;
          if (i === 5) td.hidden = trial;
          tr.append(td);
        });
        return tr;
      }),
    );
  };
  $('resAgain').onclick = () => void game.startRace();
  $('resSetup').onclick = () => {
    game.endRace();
    game.nav.go('race');
  };
  $('resMenu').onclick = () => {
    game.endRace();
    game.nav.go('modes');
  };
  return {
    show: draw,
    frame(dt) {
      if ((wait -= dt) > 0) return;
      wait = 0.5;
      draw();
    },
  };
}
