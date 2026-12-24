import { HAS_SERVER } from '../net/hosting';
import { CARS } from '../../shared/cars/roster';
import { MAX_LAPS, MAX_PLAYERS, MIN_LAPS } from '../../shared/constants';
import { COUNTDOWN_TICKS } from '../../shared/constants';
import { carClass } from '../../shared/cars/stats';
import { formatTime, standings, type RaceState } from '../../shared/race/race';
import type { TrackDef } from '../../shared/track/tracks';
import type { LapRecord } from '../../shared/net/protocol';
import { SURFACE_NAMES, TRACKS } from '../../shared/track/tracks';
import type { RoomInfo } from '../../shared/net/protocol';
import { thumbAtlasUrl } from '../render/isoCar';
import { currentPadKind, padHelp, padName } from '../input/gamepad';

const root = document.getElementById('screens')!;

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Remplace l'écran courant ; `on` associe des gestionnaires aux éléments [data-a]. */
export function show(html: string, on: Record<string, (el: HTMLElement) => void> = {}): HTMLElement {
  root.innerHTML = html;
  root.querySelectorAll<HTMLElement>('[data-a]').forEach((el) => {
    const fn = on[el.dataset.a!];
    if (!fn) return;
    el.addEventListener(el.tagName === 'SELECT' || el.tagName === 'INPUT' ? 'change' : 'click', () => fn(el));
  });
  return root;
}

export function clear(): void {
  root.innerHTML = '';
}

/** Source des vignettes de voitures : pixel art (vue isométrique) ou modèles 3D. */
export const thumbs = { url: thumbAtlasUrl, hd: false };

export function carThumb(carId: number, scale?: number): string {
  return `<div class="car-thumb${thumbs.hd ? ' hd' : ''}" style="--atlas:url(${thumbs.url()});--cx:${carId % 4};--cy:${Math.floor(carId / 4)};--rows:${Math.ceil(CARS.length / 4)}${scale ? `;--s:${scale}` : ''}"></div>`;
}

/** Grille de choix des 16 voitures. `taken` : voitures déjà prises par d'autres joueurs. */
export function carPicker(selected: number, taken: Set<number> = new Set()): string {
  return `<div class="cars">${CARS.map(
    (c) => `<button class="car-pick ${c.id === selected ? 'sel' : ''} ${taken.has(c.id) ? 'taken' : ''}" data-a="car" data-car="${c.id}">
      ${carThumb(c.id)}<span>${esc(c.name)}</span><small class="cls ${carClass(c.id).id}">${carClass(c.id).name}</small></button>`,
  ).join('')}</div>${carInfo(selected)}`;
}

/** Barres de caractéristiques de la voiture choisie. */
export function carInfo(carId: number): string {
  const k = carClass(carId);
  const bar = (label: string, v: number, lo: number, hi: number) =>
    `<div class="stat"><span>${label}</span><i><b style="width:${Math.round(((v - lo) / (hi - lo)) * 80 + 20)}%"></b></i></div>`;
  return `<div class="car-info" id="car-info"><div><b>${esc(CARS[carId]?.name ?? '')}</b> · ${k.name} — ${esc(k.hint)}</div>
    ${bar('Accélération', k.stats.accel, 0.88, 1.1)}${bar('Vitesse', k.stats.top, 0.94, 1.08)}${bar('Tenue de route', k.stats.grip, 0.86, 1.14)}${bar('Poids', k.stats.mass, 0.8, 1.55)}
  </div>`;
}

export function trackOptions(selected: string, custom: TrackDef | null = null): string {
  const list = custom ? [...TRACKS, custom] : TRACKS;
  return list
    .map((t) => `<option value="${t.id}" ${t.id === selected ? 'selected' : ''}>${esc(t.name)}${t === custom ? ' (perso)' : ''}</option>`)
    .join('');
}

export function lapOptions(selected: number): string {
  let s = '';
  for (let i = MIN_LAPS; i <= MAX_LAPS; i++) s += `<option value="${i}" ${i === selected ? 'selected' : ''}>${i} tour${i > 1 ? 's' : ''}</option>`;
  return s;
}

export function botOptions(selected: number, max: number): string {
  let s = '';
  for (let i = 0; i <= max; i++) s += `<option value="${i}" ${i === selected ? 'selected' : ''}>${i} bot${i > 1 ? 's' : ''}</option>`;
  return s;
}

/** Aide des commandes ; la ligne manette suit la manette branchée (Xbox ou PlayStation). */
export function keysHelp(): string {
  const kind = currentPadKind();
  const pad = kind
    ? `Manette ${padName(kind)} : ${padHelp(kind)}.`
    : `Manette Xbox : ${padHelp('xbox')}. PlayStation : ${padHelp('ps')}.`;
  return `<div class="keys">
  PC : <b>↑</b>/<b>Z</b> gaz · <b>↓</b>/<b>S</b> frein · <b>←→</b>/<b>Q D</b> diriger · <b>ESPACE</b> turbo · <b>E</b> objet · <b>V</b> vue 3D / iso · <b>ÉCHAP</b> menu.<br>
  ${pad}<br>
  Conduite <b>Simulation</b> (Réglages) : <b>Maj</b>/<b>Ctrl</b> rapports, <b>Espace</b> frein à main, <b>C</b> caméra capot. Volant G29 : levier en H + embrayage, palettes, <b>OPTIONS</b> pause, <b>SHARE</b> caméra.<br>
  Freiner à pleine vitesse fait déraper ; déraper et rouler dans l'aspiration remplit le turbo. Voiture abîmée ? Arrête-toi sur la bande jaune des STANDS.<br>
  Mobile : volant ou ◀ ▶ à gauche ; GAZ, FREIN, TURBO et OBJET à droite. Tiens le téléphone à l'horizontale.
</div>`;
}

export function homeScreen(name: string, joinCode: string, autoGas: boolean, muted: boolean): string {
  return `<div class="screen">
    <div class="title">PIXELS RACING</div>
    <p class="subtitle">Course et rallye en 3D${HAS_SERVER ? ', en ligne' : ''} · PC et mobile</p>
    <label class="field">Ton pseudo<input data-a="name" id="name" maxlength="12" value="${esc(name)}" placeholder="Pilote" autocomplete="off"></label>
    <div class="row">
      <button class="rally-btn" data-a="rally">RALLYE · ${esc(stageOfTheDay().name.toUpperCase())}</button>
      <button class="roam-btn" data-a="roam">MONDE OUVERT</button>
    </div>
    <div class="row">
      <button data-a="solo">COURSE SOLO</button>
      <button data-a="trial">CONTRE-LA-MONTRE</button>
      <button data-a="drift">MODE DRIFT</button>
      ${HAS_SERVER ? '<button data-a="create">CRÉER UNE SALLE</button>' : ''}
    </div>
    ${HAS_SERVER ? `<div class="row">
      <input class="code" id="code" maxlength="5" placeholder="CODE" value="${esc(joinCode)}" autocomplete="off">
      <button class="secondary" data-a="join">REJOINDRE</button>
    </div>` : ''}
    <div class="row">
      <button class="secondary" data-a="editor">ÉDITEUR DE CIRCUIT</button>
      ${HAS_SERVER ? '<button class="secondary" data-a="records">CLASSEMENT</button>' : ''}
      <button class="secondary" data-a="settings">RÉGLAGES / VOLANT</button>
    </div>
    <div class="row">
      <label class="check"><input type="checkbox" data-a="autogas" ${autoGas ? 'checked' : ''}> Accélération automatique</label>
      <label class="check"><input type="checkbox" data-a="mute" ${muted ? 'checked' : ''}> Couper le son</label>
    </div>
    ${keysHelp()}
  </div>`;
}

/** Monde ouvert : choix de la voiture, puis seul ou avec les autres joueurs connectés. */
export function roamScreen(carId: number): string {
  return `<div class="screen">
    <div class="title small">MONDE OUVERT</div>
    <p class="subtitle">Une immense carte libre : Pixel City, l'aérodrome, les docks et leur arène de drift, le Grand Parc, les collines, la campagne et la plage.
    Franchis les arches pour lancer les défis (zones de drift, radars, zones de vitesse, sprints) et casse les 30 panneaux bonus.</p>
    ${carPicker(carId)}
    <div class="row">
      <button class="secondary" data-a="back">RETOUR</button>
      <button data-a="solo">ROULER SEUL</button>
      ${HAS_SERVER ? '<button data-a="online">EN LIGNE (LIBRE)</button>' : ''}
    </div>
  </div>`;
}

export interface SettingsView {
  wheel: boolean;
  rotation: number;
  device: number;
  vibrate: boolean;
  fx: boolean;
  autoGas: boolean;
  touchWheel: boolean;
  touchLock: number;
  /** Vue 3D disponible (WebGL) et choisie. */
  view3d: boolean;
  has3d: boolean;
  sim: boolean;
  gearbox: number;
  abs: boolean;
  tcs: boolean;
  carLock: boolean;
  camera: number;
  ffbSupported: boolean;
  ffbConnected: boolean;
  ffbStatus: string;
  ffbStrength: number;
  ffbInvert: boolean;
}

/** Réglages : volant (rotation, calibrage), vibrations, effets de vitesse. */
export function settingsScreen(v: SettingsView): string {
  const opt = (list: number[], sel: number) => list.map((n) => `<option value="${n}" ${n === sel ? 'selected' : ''}>${n}°</option>`).join('');
  return `<div class="screen">
    <div class="title small">RÉGLAGES</div>
    <h3>CONDUITE</h3>
    <div class="row settings-sim">
      <label class="field">Physique<select data-a="sim">
        <option value="0" ${v.sim ? '' : 'selected'}>Arcade (turbo, dérapages faciles)</option>
        <option value="1" ${v.sim ? 'selected' : ''}>Simulation (vraie voiture)</option>
      </select></label>
      <label class="field">Boîte de vitesses<select data-a="gearbox">
        ${['Automatique', 'Séquentielle (palettes)', 'Manuelle en H + embrayage'].map((n, i) => `<option value="${i}" ${i === v.gearbox ? 'selected' : ''}>${n}</option>`).join('')}
      </select></label>
      ${v.has3d ? `<label class="field">Caméra<select data-a="camera">${['Poursuite', 'Capot', 'Pare-chocs'].map((n, i) => `<option value="${i}" ${i === v.camera ? 'selected' : ''}>${n}</option>`).join('')}</select></label>` : ''}
    </div>
    <label class="check"><input type="checkbox" data-a="abs" ${v.abs ? 'checked' : ''}> ABS (les roues ne se bloquent pas au freinage)</label>
    <label class="check"><input type="checkbox" data-a="tcs" ${v.tcs ? 'checked' : ''}> Antipatinage et contrôle de stabilité (à couper pour drifter)</label>
    <p class="hint">Simulation : pneus qui décrochent au-delà de la limite, transfert de poids au freinage, moteur avec frein moteur et rupteur, embrayage qui patine, calage si on lâche l'embrayage sans gaz.
    En H : on ne passe un rapport qu'embrayage enfoncé (sinon la boîte craque). Clavier : <b>Maj</b> rapport +, <b>Ctrl</b> rapport −, <b>Espace</b> frein à main, <b>C</b> caméra.</p>
    <h3>VOLANT ET PÉDALIER</h3>
    <label class="check"><input type="checkbox" data-a="wheel" ${v.wheel ? 'checked' : ''}> Mode volant (direction linéaire, pédales séparées)</label>
    <label class="check"><input type="checkbox" data-a="carlock" ${v.carLock ? 'checked' : ''}> En simulation, rotation du volant de chaque voiture (540° roadster, 720° drift, 900° berline…)</label>
    <div class="row">
      <label class="field">Rotation en jeu<select data-a="rotation">${opt([270, 360, 540, 720, 900, 1080], v.rotation)}</select></label>
      <label class="field">Ton volant (butée à butée)<select data-a="device">${opt([270, 540, 900, 1080], v.device)}</select></label>
    </div>
    <p class="hint">900° comme une vraie voiture : il faut tourner beaucoup, c'est précis. Moins de degrés = direction plus vive.</p>
    <h3>RETOUR DE FORCE (LOGITECH G29, G27, G25)</h3>
    <div class="ffb-status" id="ffb-status">${v.ffbStatus}</div>
    ${
      v.ffbSupported
        ? `<div class="row">
      <button class="secondary" data-a="ffb">${v.ffbConnected ? 'DÉCONNECTER' : 'CONNECTER LE RETOUR DE FORCE'}</button>
      <button class="secondary" data-a="ffbtest">TESTER</button>
      <label class="field">Force<select data-a="ffbstrength">${[20, 40, 55, 70, 85, 100].map((n) => `<option value="${n}" ${n === v.ffbStrength ? 'selected' : ''}>${n} %</option>`).join('')}</select></label>
    </div>
    <label class="check"><input type="checkbox" data-a="ffbinvert" ${v.ffbInvert ? 'checked' : ''}> Inverser le sens (si TESTER tourne le volant vers la gauche)</label>
    <p class="hint">Choisis ton volant dans la fenêtre de Chrome. Le volant devient léger quand l'avant glisse, lourd à l'arrêt, tremble sur les vibreurs et la terre ; les LED du G29 affichent le régime. Sa butée suit la rotation de la voiture.</p>`
        : ''
    }
    <div class="wheel-live" id="wheel-live">Branche ton volant et touche-le pour qu'il soit détecté.</div>
    <div class="row"><button class="secondary" data-a="calib">CALIBRER LE VOLANT</button></div>
    <div class="calib" id="calib" hidden></div>
    <h3>MOBILE</h3>
    <label class="check"><input type="checkbox" data-a="touchwheel" ${v.touchWheel ? 'checked' : ''}> Volant à l'écran (à la place des flèches ◀ ▶)</label>
    <div class="row">
      <label class="field">Braquage du volant tactile<select data-a="touchlock">${[90, 135, 180, 270].map((n) => `<option value="${n}" ${n === v.touchLock ? 'selected' : ''}>±${n}°</option>`).join('')}</select></label>
    </div>
    <p class="hint">Pose le pouce sur le volant et tourne-le. Lâché, il revient tout seul au centre. Moins de degrés = direction plus vive.</p>
    <h3>SENSATIONS</h3>
    ${v.has3d ? `<label class="check"><input type="checkbox" data-a="view3d" ${v.view3d ? 'checked' : ''}> Vue 3D derrière la voiture (sinon vue isométrique) · touche V en course</label>` : ''}
    <label class="check"><input type="checkbox" data-a="vibrate" ${v.vibrate ? 'checked' : ''}> Vibrations (manette, téléphone)</label>
    <label class="check"><input type="checkbox" data-a="fx" ${v.fx ? 'checked' : ''}> Effets de vitesse (traits, halo du turbo)</label>
    <label class="check"><input type="checkbox" data-a="autogas" ${v.autoGas ? 'checked' : ''}> Accélération automatique</label>
    <div class="row"><button data-a="back">RETOUR</button></div>
  </div>`;
}

export type SoloMode = 'race' | 'trial' | 'drift';

/** Spéciales de rallye : circuits avec un revêtement de rallye ou un décor de pleine nature. */
export const RALLY_STAGES = TRACKS.filter((t) => t.theme === 'forest' || t.theme === 'snow' || t.theme === 'coast');

/** Spéciale du jour : la même pour tout le monde, change chaque jour. */
export function stageOfTheDay(date = new Date()): TrackDef {
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
  return RALLY_STAGES[day % RALLY_STAGES.length];
}

/** Tracé du circuit en SVG (vignette des spéciales). */
export function trackSvg(def: TrackDef): string {
  const pts = def.points;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 || 1, h = Math.max(...ys) - y0 || 1;
  const k = 90 / Math.max(w, h);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${((p[0] - x0) * k + 5).toFixed(1)} ${((p[1] - y0) * k + 5).toFixed(1)}`).join('') + 'Z';
  const [sx, sy] = [(pts[0][0] - x0) * k + 5, (pts[0][1] - y0) * k + 5];
  return `<svg viewBox="0 0 100 100" class="stage-map"><path d="${d}" /><circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="5" /></svg>`;
}

/** Rallye : une spéciale chronométrée, seul contre la montre et son fantôme, classement en ligne. */
export function rallyScreen(carId: number, stageId: string, bests: Record<string, string>): string {
  const today = stageOfTheDay();
  const cards = RALLY_STAGES.map((t) => {
    const surf = t.surface ?? 'asphalte';
    return `<button class="stage ${t.id === stageId ? 'sel' : ''} ${surf}" data-a="stage" data-id="${t.id}">
      ${trackSvg(t)}
      <span class="stage-txt"><b>${esc(t.name)}</b><small class="surf">${SURFACE_NAMES[surf]}</small>
      ${t.id === today.id ? '<small class="today">SPÉCIALE DU JOUR</small>' : ''}
      <small>Record : ${bests[t.id] ?? '--'}</small></span>
    </button>`;
  }).join('');
  return `<div class="screen wide">
    <div class="title small">RALLYE</div>
    <p class="hint">Une spéciale, un seul passage chronométré, seul en piste contre ton fantôme. Terre et neige glissent : freine plus tôt et laisse l'arrière décrocher.${HAS_SERVER ? ' Ton temps part dans le classement en ligne.' : ''}</p>
    <div class="stages">${cards}</div>
    <h3>TA VOITURE</h3>
    ${carPicker(carId)}
    <div class="row">
      <button class="secondary" data-a="back">RETOUR</button>
      ${HAS_SERVER ? '<button class="secondary" data-a="records">CLASSEMENT</button>' : ''}
      <button data-a="go">CORRER !</button>
    </div>
  </div>`;
}

export function soloScreen(
  carId: number,
  trackId: string,
  laps: number,
  bots: number,
  items: boolean,
  custom: TrackDef | null,
  mode: SoloMode,
  best: string,
): string {
  const trial = mode !== 'race';
  const title = mode === 'trial' ? 'CONTRE-LA-MONTRE' : mode === 'drift' ? 'MODE DRIFT' : 'COURSE SOLO';
  const hint =
    mode === 'trial'
      ? `Seul en piste contre ton fantôme (ton meilleur tour). Record perso : ${best}`
      : mode === 'drift'
        ? `Enchaîne les glisses pour marquer des points : un coup de frein pour faire décrocher l'arrière, puis gaz et contre-braquage pour tenir la glisse. Plus tu restes en travers, plus le multiplicateur monte (×5) ; un mur fait perdre le combo. Les voitures DRIFT (Kaido, Touge, Ronin, Sakura) sont faites pour ça. Record perso : ${best}`
        : '';
  return `<div class="screen wide">
    <h2>${title}</h2>
    ${hint ? `<p class="hint">${hint}</p>` : ''}
    <div class="row">
      <label class="field">Circuit<select data-a="track">${trackOptions(trackId, custom)}</select></label>
      <label class="field">Tours<select data-a="laps">${lapOptions(laps)}</select></label>
      ${
        trial
          ? ''
          : `<label class="field">Adversaires<select data-a="bots">${botOptions(bots, MAX_PLAYERS - 1)}</select></label>`
      }
    </div>
    ${trial ? '' : `<div class="row"><label class="check"><input type="checkbox" data-a="items" ${items ? 'checked' : ''}> Boîtes d'objets (nitro, huile, bouclier)</label></div>`}
    <h3>TA VOITURE</h3>
    ${carPicker(carId)}
    <div class="row">
      <button class="secondary" data-a="back">RETOUR</button>
      <button data-a="go">DÉPART !</button>
    </div>
  </div>`;
}

export function lobbyScreen(room: RoomInfo, myId: string, myCustom: TrackDef | null): string {
  const me = room.players.find((p) => p.id === myId);
  const host = !!me?.host;
  const link = `${location.origin}/?salle=${room.code}`;
  const taken = new Set(room.players.filter((p) => p.id !== myId).map((p) => p.carId));
  const track = TRACKS.find((t) => t.id === room.trackId) ?? room.custom;
  const customOpt = room.custom ?? myCustom;
  const players = room.players
    .map(
      (p) => `<div class="player" style="--c:${CARS[p.carId]?.color}">
        ${carThumb(p.carId)}<span class="name">${esc(p.name)}</span>
        ${p.host ? '<span class="tag">HÔTE</span>' : ''}${p.connected ? '' : '<span class="tag off">DÉCO</span>'}
      </div>`,
    )
    .join('');
  const bots = room.bots
    ? `<div class="player"><span class="name">+ ${room.bots} bot${room.bots > 1 ? 's' : ''}</span></div>`
    : '';
  const settings = host
    ? `<div class="row">
        <label class="field">Circuit<select data-a="track">${trackOptions(room.trackId, customOpt)}</select></label>
        <label class="field">Tours<select data-a="laps">${lapOptions(room.laps)}</select></label>
        <label class="field">Bots<select data-a="bots">${botOptions(room.bots, MAX_PLAYERS - room.players.length)}</select></label>
      </div>
      <div class="row"><label class="check"><input type="checkbox" data-a="items" ${room.items ? 'checked' : ''}> Boîtes d'objets</label></div>
      <div class="row"><label class="check"><input type="checkbox" data-a="roomsim" ${room.sim ? 'checked' : ''}> Conduite simulation (vraie voiture)</label></div>`
    : `<p class="hint">${esc(track?.name ?? '')} · ${room.laps} tour${room.laps > 1 ? 's' : ''} · objets ${room.items ? 'oui' : 'non'} · ${room.sim ? 'simulation' : 'arcade'} · l'hôte lance la course</p>`;
  return `<div class="screen wide">
    <h2>SALLE</h2>
    <div class="code-box">${room.code}</div>
    <p class="hint">${esc(link)}</p>
    <div class="row"><button class="secondary" data-a="share">PARTAGER LE LIEN</button></div>
    <div class="players">${players}${bots}</div>
    ${settings}
    <h3>TA VOITURE</h3>
    ${carPicker(me?.carId ?? 0, taken)}
    <div class="row">
      <button class="secondary" data-a="leave">QUITTER</button>
      ${host ? '<button data-a="start">LANCER LA COURSE</button>' : ''}
    </div>
  </div>`;
}

export function pauseScreen(online: boolean): string {
  return `<div class="screen overlay">
    <h2>PAUSE</h2>
    ${online ? '<p class="hint">La course continue en ligne pendant que ce menu est ouvert.</p>' : ''}
    <div class="row"><button data-a="resume">REPRENDRE</button></div>
    ${online ? '' : '<div class="row"><button class="secondary" data-a="restart">RECOMMENCER</button></div>'}
    <div class="row"><button class="danger" data-a="quit">${online ? 'QUITTER LA SALLE' : 'QUITTER'}</button></div>
    ${keysHelp()}
  </div>`;
}

export interface DriftResult {
  score: number;
  best: number;
  bestCombo: number;
  record: boolean;
}

export function resultsScreen(state: RaceState, myId: string, online: boolean, drift?: DriftResult): string {
  if (drift) {
    const fmt = (n: number) => Math.round(n).toLocaleString('fr-FR');
    return `<div class="screen overlay">
    <h2>${drift.record ? 'NOUVEAU RECORD !' : 'MODE DRIFT'}</h2>
    <div class="results-drift">
      <div class="big">${fmt(drift.score)} pts</div>
      <div>Meilleur combo : ${fmt(drift.bestCombo)}</div>
      <div>Record perso : ${fmt(drift.best)}</div>
    </div>
    <div class="row"><button class="secondary" data-a="menu">MENU</button><button data-a="again">REJOUER</button></div>
  </div>`;
  }
  const rows = standings(state)
    .map((r, i) => {
      const time = r.finishTick >= 0 ? formatTime(r.finishTick - COUNTDOWN_TICKS) : 'NC';
      return `<tr class="${r.id === myId ? 'me' : ''}">
        <td class="place">${i + 1}</td>
        <td>${carThumb(r.carId, 0.6)}</td>
        <td style="color:${CARS[r.carId]?.color}">${esc(r.name)}</td>
        <td class="t">${time}<br><small>MT ${r.bestLap ? formatTime(r.bestLap) : '--'}</small></td>
      </tr>`;
    })
    .join('');
  return `<div class="screen overlay">
    <h2>RÉSULTATS</h2>
    <table class="results">${rows}</table>
    ${
      online
        ? '<p class="hint">Retour au salon dans quelques secondes…</p>'
        : '<div class="row"><button class="secondary" data-a="menu">MENU</button><button data-a="again">REJOUER</button></div>'
    }
  </div>`;
}

export function recordsScreen(trackId: string, records: LapRecord[] | null, mine: string): string {
  const tabs = TRACKS.map(
    (t) => `<button class="${t.id === trackId ? '' : 'secondary'}" data-a="tab" data-track="${t.id}">${esc(t.name)}</button>`,
  ).join('');
  const rows =
    records === null
      ? '<p class="hint">Chargement…</p>'
      : records.length === 0
        ? '<p class="hint">Aucun temps pour l\'instant. À toi de jouer !</p>'
        : `<table class="results">${records
            .map(
              (r, i) => `<tr class="${r.name === mine ? 'me' : ''}"><td class="place">${i + 1}</td><td>${carThumb(r.carId, 0.6)}</td>
              <td>${esc(r.name)}${r.online ? ' <small class="tag">EN LIGNE</small>' : ''}</td><td class="t">${formatTime(r.ticks)}<br><small>${esc(r.at)}</small></td></tr>`,
            )
            .join('')}</table>`;
  return `<div class="screen wide">
    <h2>MEILLEURS TOURS</h2>
    <div class="row">${tabs}</div>
    ${rows}
    <div class="row"><button class="secondary" data-a="back">RETOUR</button></div>
  </div>`;
}
