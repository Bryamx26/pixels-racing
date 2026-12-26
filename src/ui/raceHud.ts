/**
 * Tableau de bord de course : feux de départ, position et tour, classement en direct avec les
 * écarts, adversaires sur la carte, annonces (intermédiaires, tours, arrivée). Les éléments
 * sont créés ici, dans #hud, et n'existent qu'en course.
 */
import type { Circuit } from '../track/circuit';
import type { Entrant, Race } from '../race/race';
import { LEVEL_NAMES } from '../race/drivers';
import { $ } from './dom';
import { formatTime } from './settings';
import { trackMap, type TrackMap } from './telemetry';

const SVG = 'http://www.w3.org/2000/svg';

export function gapText(s: number | null): string {
  if (s === null || !isFinite(s)) return '';
  const sign = s < 0 ? '−' : '+';
  const a = Math.abs(s);
  return a >= 60 ? `${sign}${formatTime(a)}` : `${sign}${a.toFixed(a < 10 ? 3 : 1).replace('.', ',')}`;
}

export class RaceHud {
  private readonly root: HTMLElement;
  private readonly tower: HTMLElement;
  private readonly rows: HTMLElement[] = [];
  private readonly lights: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly dots: SVGCircleElement[] = [];
  private readonly map: TrackMap;
  private bannerTimer = 0;
  private wait = 0;

  constructor(private readonly race: Race, circuit: Circuit, private readonly toast: (text: string, s?: number) => void) {
    const hud = $('hud');
    this.root = document.createElement('div');
    this.root.id = 'raceHud';
    this.tower = document.createElement('section');
    this.tower.id = 'raceTower';
    this.tower.setAttribute('aria-label', 'Classement');
    const head = document.createElement('div');
    head.className = 'head';
    head.innerHTML = '<div><span class="cap">Position</span><b id="racePos"></b></div><div><span class="cap" id="raceLapCap"></span><b id="raceLap"></b></div>';
    this.tower.append(head);
    const list = document.createElement('ol');
    for (let i = 0; i < race.entrants.length; i++) {
      const li = document.createElement('li');
      li.innerHTML = '<i></i><span></span><em></em>';
      list.append(li);
      this.rows.push(li);
    }
    this.tower.append(list);
    this.lights = document.createElement('div');
    this.lights.id = 'raceLights';
    this.lights.setAttribute('aria-hidden', 'true');
    this.lights.innerHTML = '<i></i><i></i><i></i><i></i><i></i>';
    this.banner = document.createElement('div');
    this.banner.id = 'raceBanner';
    this.banner.setAttribute('role', 'status');
    this.root.append(this.tower, this.lights, this.banner);
    hud.append(this.root);
    $('hud').classList.add('racing');
    // Adversaires sur la carte du coin : des points colorés, sous celui du joueur.
    this.map = trackMap(circuit.samples, 24);
    const svg = $('map') as unknown as SVGSVGElement;
    const me = svg.querySelector('circle');
    for (const e of race.entrants) {
      if (e.player) continue;
      const c = document.createElementNS(SVG, 'circle');
      c.setAttribute('r', '9');
      c.classList.add('rival');
      c.style.fill = e.paint;
      svg.insertBefore(c, me);
      this.dots.push(c);
    }
  }

  dispose(): void {
    this.root.remove();
    for (const d of this.dots) d.remove();
    $('hud').classList.remove('racing');
  }

  private say(text: string, s = 1.6): void {
    this.banner.textContent = text;
    this.banner.classList.add('show');
    this.bannerTimer = s;
  }

  update(dt: number): void {
    const r = this.race, trial = r.config.mode === 'trial';
    // --- Feux : un de plus chaque seconde, tous éteints au départ ---
    const lit = r.clock < 0 ? Math.min(5, Math.floor(r.clock + 6)) : 0;
    this.lights.hidden = r.clock >= 0.8 || r.clock < -5.5;
    this.lights.classList.toggle('go', r.clock >= 0);
    [...this.lights.children].forEach((l, i) => l.classList.toggle('on', i < lit));
    for (const ev of r.events.splice(0)) this.event(ev);
    if (this.bannerTimer > 0 && (this.bannerTimer -= dt) <= 0) this.banner.classList.remove('show');

    // --- Classement (rafraîchi 5 fois par seconde : il ne bouge pas plus vite à l'œil) ---
    if ((this.wait -= dt) > 0) return;
    this.wait = 0.2;
    const st = r.standings();
    const me = st.indexOf(r.player);
    $('racePos').innerHTML = `${me + 1}<sub>/${st.length}</sub>`;
    $('raceLapCap').textContent = trial ? 'Spéciale' : 'Tour';
    const laps = r.config.laps;
    $('raceLap').innerHTML = trial
      ? `${Math.round((Math.max(0, r.player.runner.progress) / r.circuit.length) * 100)}<sub> %</sub>`
      : `${Math.min(laps, Math.max(1, r.player.laps + 1))}<sub>/${laps}</sub>`;
    const lead = st[0];
    st.forEach((e, i) => {
      const li = this.rows[i];
      const [num, name, gap] = li.children as unknown as HTMLElement[];
      num.textContent = String(i + 1);
      name.textContent = e.player ? 'TOI' : e.tag;
      li.style.setProperty('--paint', e.player ? 'var(--lav-2)' : e.paint);
      li.classList.toggle('me', e.player);
      li.classList.toggle('done', e.finish !== null);
      // Devant toi : ton retard sur eux ; derrière : leur retard sur toi. Le premier : temps de course.
      const g = i === 0 ? null : r.gap(e, lead);
      gap.textContent = i === 0 ? (e.finish !== null ? formatTime(e.finish) : '') : gapText(g);
    });
    // Carte : position des adversaires.
    let k = 0;
    for (const e of r.entrants) {
      if (e.player) continue;
      const [x, y] = this.map.at(e.car.pos.x, e.car.pos.z);
      const d = this.dots[k++];
      d.setAttribute('cx', String(x));
      d.setAttribute('cy', String(y));
    }
  }

  private event(ev: Race['events'][number]): void {
    const r = this.race, e = ev.e;
    if (ev.kind === 'go') this.say(r.config.mode === 'trial' ? 'Top départ !' : 'Partez !', 1.2);
    else if (ev.kind === 'rescue' && !e.player) this.toast(`${e.name} remis en piste`, 2);
    else if (ev.kind === 'split' && e.player) {
      // Intermédiaire : place et écart sur le meilleur adversaire passé à ce point.
      const others = r.entrants.filter((o) => !o.player && o.splits.length > ev.i!).map((o) => o.splits[ev.i!]);
      const rank = 1 + others.filter((t) => t < ev.t!).length;
      const ref = others.length ? Math.min(...others) : null;
      this.toast(`Intermédiaire ${ev.i! + 1} : ${rank}e${ref !== null ? `, ${gapText(ev.t! - ref)}` : ''}`, 3);
    } else if (ev.kind === 'lap' && e.player) {
      const last = r.config.laps - e.laps === 1;
      this.say(last ? 'Dernier tour' : `Tour ${e.laps + 1}`, 1.6);
    } else if (ev.kind === 'finish' && e.player) {
      const place = r.standings().indexOf(e) + 1;
      this.say(place === 1 ? 'Victoire !' : `Arrivée : ${place}e`, 3);
    }
  }
}

/** Ligne de résultat (écran de fin). */
export interface ResultRow {
  place: number;
  e: Entrant;
  time: number | null;
  projected: boolean;
  gap: number | null;
  best: number | null;
  level: string;
}

export function results(race: Race): ResultRow[] {
  const st = race.standings();
  const rows = st.map((e) => {
    const done = e.finish !== null;
    const t = done ? e.finish : race.projected(e);
    return { e, time: t, projected: !done, best: e.best, level: e.level ? LEVEL_NAMES[e.level] : '' };
  });
  // Les estimations peuvent changer l'ordre de ceux qui n'ont pas fini.
  rows.sort((a, b) => (a.projected === b.projected ? (a.time ?? Infinity) - (b.time ?? Infinity) : a.projected ? 1 : -1));
  const first = rows[0]?.time ?? null;
  return rows.map((r, i) => ({ ...r, place: i + 1, gap: i === 0 || r.time === null || first === null ? null : r.time - first }));
}
