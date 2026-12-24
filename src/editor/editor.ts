/**
 * Éditeur de mondes : créer une piste, modifier son tracé et ses hauteurs, poser des bosses, des
 * sauts, des matières et des objets, puis y rouler. Chaque modification est enregistrée dans le
 * navigateur (track/worlds.ts) : les mondes restent après un rechargement.
 *
 * Tout passe par le format de piste (track/trackData.ts) et ses fonctions d'édition : l'éditeur
 * ne fabrique que des données, que le jeu transforme en circuit au chargement.
 */
import { Surface, surfaceId } from '../physics/ground';
import { Circuit } from '../track/circuit';
import {
  addFeature,
  addProp,
  addZone,
  defaultRoad,
  insertNode,
  removeItem,
  removeNode,
  serializeTrack,
  updateItem,
  updateNode,
  updateTrack,
  validateTrack,
  type FeatureKind,
  type PropKind,
  type TrackData,
  type TrackNode,
} from '../track/trackData';
import { deleteWorld, freeName, getWorld, importWorld, isWorldEvent, listWorlds, makeWorld, saveWorld, TEMPLATES, WORLD_PREFIX, worldEvent, type SavedWorld } from '../track/worlds';
import { $, num } from '../ui/dom';
import type { Game, Screen } from '../ui/game';
import { saveSettings } from '../ui/settings';
import { cap, editableSurfaces, FEATURE_DEFAULTS, FEATURE_HINTS, FEATURE_NAMES, PROP_DEFAULTS, PROP_NAMES, surfaceColor } from './labels';
import { buildPreview, nearestPt, type Preview } from './preview';
import { PlanView, ProfileView, type Hit, type Sel } from './views';

const LAST = 'pixels-racing.editor.last';

type Tool = 'move' | 'node' | 'surface' | 'feature' | 'prop' | 'erase';
const TOOLS: { id: Tool; name: string; key: string; hint: string }[] = [
  { id: 'move', name: 'Déplacer', key: '1', hint: 'Fais glisser un point, un relief ou un objet. Clique sur la route pour choisir une zone de matière. Glisse dans le vide pour bouger la vue, molette pour zoomer.' },
  { id: 'node', name: 'Ajouter un virage', key: '2', hint: 'Clique là où la route doit passer : un point s’ajoute au tracé entre les deux points les plus proches. Garde le bouton enfoncé pour l’ajuster.' },
  { id: 'surface', name: 'Matière', key: '3', hint: 'Choisis une matière, puis fais glisser le long de la route pour la peindre, du début à la fin de la zone.' },
  { id: 'feature', name: 'Relief', key: '4', hint: 'Choisis un relief, puis clique sur la route pour le poser. Ses dimensions se règlent à droite.' },
  { id: 'prop', name: 'Objet', key: '5', hint: 'Choisis un objet, puis clique sur la route ou sur le bas-côté pour le poser à cet endroit.' },
  { id: 'erase', name: 'Gomme', key: '6', hint: 'Clique sur un point, un relief, un objet ou une zone pour le retirer.' },
];

export function editorScreen(game: Game): Screen {
  const { settings, nav } = game;
  const plan = new PlanView($<HTMLCanvasElement>('edPlan'));
  const profile = new ProfileView($<HTMLCanvasElement>('edProfile'));

  let world: SavedWorld;
  let track: TrackData;
  let pv: Preview;
  let sel: Sel = null;
  let tool: Tool = 'move';
  let surface: number = Surface.WetAsphalt;
  let surfacePart: 'road' | 'verge' = 'road';
  let featureKind: FeatureKind = 'bump';
  let propKind: PropKind = 'rock';
  const undo: TrackData[] = [], redo: TrackData[] = [];
  let mergeKey = '';
  let saveTimer = 0;
  let open = false;

  // --- Mondes : ouvrir, enregistrer --------------------------------------------------------------

  function load(w: SavedWorld): void {
    world = w;
    track = w.track;
    pv = buildPreview(track);
    sel = null;
    undo.length = redo.length = 0;
    mergeKey = '';
    try {
      localStorage.setItem(LAST, w.id);
    } catch {
      /* rien */
    }
    plan.fit(pv);
    renderAll();
  }

  /** Premier monde à ouvrir : celui en jeu, sinon le dernier modifié, sinon un nouveau. */
  function pickWorld(): SavedWorld {
    const ev = settings.event as string;
    const inGame = isWorldEvent(ev) ? getWorld(ev.slice(WORLD_PREFIX.length)) : null;
    let last: string | null = null;
    try {
      last = localStorage.getItem(LAST);
    } catch {
      /* rien */
    }
    return inGame ?? (last ? getWorld(last) : null) ?? listWorlds()[0] ?? create(TEMPLATES[0].make());
  }

  function create(t: TrackData): SavedWorld {
    const w = makeWorld({ ...t, name: freeName(t.name) });
    try {
      return saveWorld(w);
    } catch (e) {
      status((e as Error).message, true);
      return w;
    }
  }

  function save(): void {
    clearTimeout(saveTimer);
    saveTimer = 0;
    try {
      world = saveWorld({ ...world, track });
      status('Enregistré dans ce navigateur');
    } catch (e) {
      status((e as Error).message, true);
    }
    listWorldsUi();
  }
  const saveSoon = () => {
    clearTimeout(saveTimer);
    status('Modifications…');
    saveTimer = window.setTimeout(save, 400);
  };

  function status(text: string, bad = false): void {
    const el = $('edStatus');
    el.textContent = text;
    el.classList.toggle('bad', bad);
  }

  // --- Modifications, annuler, rétablir -----------------------------------------------------------

  /**
   * Applique une modification. Une piste invalide (points trop proches, valeur hors limites) est
   * refusée : la piste enregistrée reste toujours jouable. `merge` regroupe une suite de petites
   * modifications (un glisser, un curseur) en une seule étape d'annulation.
   */
  function set(next: TrackData, merge = '', opts: { panel?: boolean } = {}): boolean {
    const err = validateTrack(next);
    if (err.length) {
      status(err[0], true);
      return false;
    }
    if (!merge || merge !== mergeKey) {
      undo.push(track);
      if (undo.length > 200) undo.shift();
    }
    mergeKey = merge;
    redo.length = 0;
    track = next;
    pv = buildPreview(track);
    if (opts.panel !== false) renderPanel();
    renderStats();
    draw();
    saveSoon();
    return true;
  }
  const endMerge = () => (mergeKey = '');

  function step(from: TrackData[], to: TrackData[]): void {
    const t = from.pop();
    if (!t) return;
    to.push(track);
    track = t;
    mergeKey = '';
    pv = buildPreview(track);
    if (sel && !itemExists(sel)) sel = null;
    renderAll();
    saveSoon();
  }

  const itemExists = (s: NonNullable<Sel>) =>
    s.k === 'node' ? s.i < track.nodes.length : s.k === 'zone' ? !!track.zones?.[s.i] : s.k === 'feature' ? !!track.features?.[s.i] : !!track.props?.[s.i];

  function remove(s: NonNullable<Sel>): void {
    if (s.k === 'node') {
      if (track.nodes.length <= 4) return status('Une piste garde au moins 4 points', true), undefined;
      set(removeNode(track, s.i));
    } else set(removeItem(track, s.k === 'zone' ? 'zones' : s.k === 'feature' ? 'features' : 'props', s.i));
    sel = null;
    renderPanel();
    draw();
  }

  // --- Dessin -----------------------------------------------------------------------------------

  let paint: { from: number; to: number } | null = null;
  let ghost: { x: number; z: number } | null = null;
  let frameAsked = false;
  function draw(): void {
    if (frameAsked || !open) return;
    frameAsked = true;
    requestAnimationFrame(() => {
      frameAsked = false;
      plan.draw(track, pv, sel, paint ? { ...paint, color: surfaceColor(surface) } : null, ghost);
      profile.draw(track, pv, sel);
    });
  }

  function renderStats(): void {
    $('edStats').textContent = `${num(pv.length / 1000, 2)} km · ${Math.round(pv.hi - pv.lo)} m de dénivelé · ${track.nodes.length} points`;
    const warn = $('edWarn');
    warn.hidden = !pv.crossings.length && pv.length >= 250;
    warn.textContent = pv.length < 250 ? 'Piste trop courte pour rouler (250 m au moins).' : 'La route se croise à la même hauteur (cercle rouge) : monte une des deux branches d’au moins 6 m, ou écarte-les.';
    ($('edUndo') as HTMLButtonElement).disabled = !undo.length;
    ($('edRedo') as HTMLButtonElement).disabled = !redo.length;
  }

  function renderAll(): void {
    const name = $<HTMLInputElement>('edName');
    if (document.activeElement !== name) name.value = track.name;
    renderTools();
    renderPanel();
    renderStats();
    listWorldsUi();
    draw();
  }

  // --- Liste des mondes -------------------------------------------------------------------------

  function listWorldsUi(): void {
    const box = $('edWorlds');
    const all = listWorlds();
    box.replaceChildren(
      ...all.map((w) => {
        const b = document.createElement('button');
        b.setAttribute('aria-pressed', String(w.id === world.id));
        const name = document.createElement('b');
        name.textContent = w.track.name;
        const info = document.createElement('span');
        info.textContent = `${w.track.style === 'rally' ? 'Rallye' : 'Circuit'} · ${w.track.nodes.length} points`;
        b.append(name, info);
        b.onclick = () => {
          if (w.id === world.id) return;
          if (saveTimer) save();
          load(w);
        };
        return b;
      }),
    );
    const home = $('homeWorlds');
    if (home) home.textContent = all.length ? `${all.length} monde${all.length > 1 ? 's' : ''}` : 'Crée ta piste';
  }

  for (const t of TEMPLATES) {
    const b = document.createElement('button');
    b.textContent = t.label;
    b.onclick = () => {
      if (saveTimer) save();
      load(create(t.make()));
      status('Nouveau monde créé et enregistré');
    };
    $('edTemplates').append(b);
  }

  $('edCopy').onclick = () => {
    if (saveTimer) save();
    load(create({ ...track, name: `${track.name} (copie)` }));
    status('Copie enregistrée');
  };
  $('edExport').onclick = () => {
    const blob = new Blob([serializeTrack(track)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${track.name.normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'monde'}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    status('Fichier exporté');
  };
  $('edImport').onclick = () => $<HTMLInputElement>('edFileInput').click();
  $<HTMLInputElement>('edFileInput').onchange = async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const w = importWorld(await file.text());
      if (saveTimer) save();
      load(saveWorld(w));
      status(`« ${w.track.name} » importé`);
    } catch (err) {
      status((err as Error).message.split('\n')[0], true);
    }
  };
  let deleteArmed = 0;
  $('edDelete').onclick = () => {
    const b = $('edDelete');
    if (!deleteArmed) {
      b.textContent = 'Confirmer';
      b.classList.add('danger');
      deleteArmed = window.setTimeout(() => {
        deleteArmed = 0;
        b.textContent = 'Supprimer';
        b.classList.remove('danger');
      }, 3000);
      return;
    }
    clearTimeout(deleteArmed);
    deleteArmed = 0;
    b.textContent = 'Supprimer';
    b.classList.remove('danger');
    clearTimeout(saveTimer);
    saveTimer = 0;
    const gone = track.name;
    try {
      deleteWorld(world.id);
    } catch (err) {
      return status((err as Error).message, true);
    }
    // Le monde supprimé était l'épreuve choisie : on revient au circuit d'origine au prochain chargement.
    if (settings.event === worldEvent(world.id)) {
      settings.event = 'valdorage';
      saveSettings(settings);
    }
    load(listWorlds()[0] ?? create(TEMPLATES[0].make()));
    status(`« ${gone} » supprimé`);
  };

  // --- Outils -----------------------------------------------------------------------------------

  function renderTools(): void {
    const box = $('edTools');
    box.replaceChildren(
      ...TOOLS.map((t) => {
        const b = document.createElement('button');
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(t.id === tool));
        b.title = `${t.name} (${t.key})`;
        b.innerHTML = `<i>${t.key}</i>`;
        b.append(t.name);
        b.onclick = () => chooseTool(t.id);
        return b;
      }),
    );
    $('edHint').textContent = TOOLS.find((t) => t.id === tool)!.hint;
    renderToolOptions();
  }

  function chooseTool(t: Tool): void {
    tool = t;
    ghost = null;
    renderTools();
    draw();
  }

  function renderToolOptions(): void {
    const box = $('edToolOpts');
    box.replaceChildren();
    if (tool === 'surface') {
      box.append(caption('Matière à peindre'), swatches(surface, (id) => ((surface = id), renderToolOptions())));
      box.append(
        segmented(
          [
            ['road', 'Chaussée'],
            ['verge', 'Bas-côtés'],
          ],
          surfacePart,
          (v) => ((surfacePart = v as 'road' | 'verge'), renderToolOptions()),
        ),
      );
    } else if (tool === 'feature') {
      box.append(caption('Relief à poser'));
      box.append(
        chips(
          (Object.keys(FEATURE_NAMES) as FeatureKind[]).map((k) => [k, FEATURE_NAMES[k]]),
          featureKind,
          (v) => ((featureKind = v as FeatureKind), renderToolOptions()),
        ),
      );
      const p = document.createElement('p');
      p.className = 'sub';
      p.textContent = FEATURE_HINTS[featureKind];
      box.append(p);
    } else if (tool === 'prop') {
      box.append(caption('Objet à poser'));
      box.append(
        chips(
          (Object.keys(PROP_NAMES) as PropKind[]).map((k) => [k, PROP_NAMES[k]]),
          propKind,
          (v) => ((propKind = v as PropKind), renderToolOptions()),
        ),
      );
    }
    box.hidden = !box.childElementCount;
  }

  // --- Panneau des propriétés ---------------------------------------------------------------------

  function renderPanel(): void {
    const box = $('edProps');
    box.replaceChildren();
    if (sel && !itemExists(sel)) sel = null;
    if (!sel) {
      box.append(caption('Rien de choisi'));
      const p = document.createElement('p');
      p.className = 'sub';
      p.textContent = 'Clique sur un point du tracé, un relief, un objet ou une zone de matière pour le régler ici.';
      box.append(p);
    } else if (sel.k === 'node') nodePanel(box, sel.i);
    else if (sel.k === 'feature') featurePanel(box, sel.i);
    else if (sel.k === 'prop') propPanel(box, sel.i);
    else zonePanel(box, sel.i);
    worldPanel();
  }

  /** Abscisse (m) ↔ position en unités de nœud, pour afficher les positions en mètres. */
  const sToP = (s: number) => pv.atS(Math.max(0, Math.min(pv.length - 0.01, s))).p;

  function nodePanel(box: HTMLElement, i: number): void {
    const nd = () => track.nodes[i];
    box.append(caption(`Point ${i + 1} sur ${track.nodes.length}`));
    box.append(slider('Altitude', -40, 200, 0.5, 'm', () => nd().y, (v) => updateNode(track, i, { y: v }), `y${i}`));
    box.append(
      optional('Largeur de la route', 'Comme la piste', 2, 15, 0.1, 'm', () => nd().width, () => track.halfWidth, (v) => updateNode(track, i, { width: v } as Partial<TrackNode>), `w${i}`, (v) => v * 2),
    );
    box.append(optional('Dévers', 'Naturel', -25, 25, 1, '°', () => nd().bank, () => 0, (v) => updateNode(track, i, { bank: v } as Partial<TrackNode>), `b${i}`));
    box.append(optional('Dégagement', 'Normal', 2, 40, 1, 'm', () => nd().run, () => 8, (v) => updateNode(track, i, { run: v } as Partial<TrackNode>), `r${i}`));
    box.append(actionRow([['Supprimer ce point', () => remove({ k: 'node', i })]]));
  }

  function featurePanel(box: HTMLElement, i: number): void {
    const f = () => track.features![i];
    box.append(caption(FEATURE_NAMES[f().kind]));
    box.append(
      chips(
        (Object.keys(FEATURE_NAMES) as FeatureKind[]).map((k) => [k, FEATURE_NAMES[k]]),
        f().kind,
        (v) => set(updateItem(track, 'features', i, { kind: v as FeatureKind, ...(v === 'waves' && !f().count ? { count: 8 } : {}) })),
      ),
    );
    box.append(slider('Position', 0, Math.floor(pv.length), 1, 'm', () => pv.posS(f().at), (v) => updateItem(track, 'features', i, { at: sToP(v) }), `fa${i}`));
    box.append(slider('Longueur', 4, 200, 1, 'm', () => f().length, (v) => updateItem(track, 'features', i, { length: v }), `fl${i}`));
    box.append(slider('Hauteur', 0.05, 8, 0.05, 'm', () => f().height, (v) => updateItem(track, 'features', i, { height: v }), `fh${i}`));
    if (f().kind === 'waves') box.append(slider('Ondulations', 2, 30, 1, '', () => f().count ?? 4, (v) => updateItem(track, 'features', i, { count: v }), `fc${i}`));
    box.append(actionRow([['Supprimer ce relief', () => remove({ k: 'feature', i })]]));
  }

  function propPanel(box: HTMLElement, i: number): void {
    const p = () => track.props![i];
    box.append(caption(PROP_NAMES[p().kind]));
    box.append(
      chips(
        (Object.keys(PROP_NAMES) as PropKind[]).map((k) => [k, PROP_NAMES[k]]),
        p().kind,
        (v) => set(updateItem(track, 'props', i, { kind: v as PropKind, size: undefined, solid: undefined })),
      ),
    );
    box.append(slider('Position', 0, Math.floor(pv.length), 1, 'm', () => pv.posS(p().at), (v) => updateItem(track, 'props', i, { at: sToP(v) }), `pa${i}`));
    box.append(slider('Écart au centre', -25, 25, 0.1, 'm', () => p().offset, (v) => updateItem(track, 'props', i, { offset: v }), `po${i}`));
    box.append(slider('Taille', 0.2, 4, 0.05, 'm', () => p().size ?? PROP_DEFAULTS[p().kind].size, (v) => updateItem(track, 'props', i, { size: v }), `ps${i}`));
    box.append(toggle('La voiture le percute', () => p().solid ?? PROP_DEFAULTS[p().kind].solid, (v) => set(updateItem(track, 'props', i, { solid: v }))));
    box.append(actionRow([['Supprimer cet objet', () => remove({ k: 'prop', i })]]));
  }

  function zonePanel(box: HTMLElement, i: number): void {
    const z = () => track.zones![i];
    box.append(caption(`Zone de ${surfaceName(z().surface)}`));
    box.append(swatches(surfaceId(z().surface), (id) => set(updateItem(track, 'zones', i, { surface: id }))));
    box.append(
      segmented(
        [
          ['road', 'Chaussée'],
          ['verge', 'Bas-côtés'],
        ],
        z().part ?? 'road',
        (v) => set(updateItem(track, 'zones', i, { part: v as 'road' | 'verge' })),
      ),
    );
    box.append(slider('Début', 0, Math.floor(pv.length), 1, 'm', () => pv.posS(z().from), (v) => updateItem(track, 'zones', i, { from: sToP(v) }), `zf${i}`));
    box.append(slider('Fin', 0, Math.floor(pv.length), 1, 'm', () => pv.posS(z().to), (v) => updateItem(track, 'zones', i, { to: sToP(v) }), `zt${i}`));
    box.append(actionRow([['Supprimer cette zone', () => remove({ k: 'zone', i })]]));
  }

  function worldPanel(): void {
    const box = $('edWorld');
    box.replaceChildren(caption('Réglages du monde'));
    box.append(
      segmented(
        [
          ['circuit', 'Circuit'],
          ['rally', 'Rallye'],
        ],
        track.style,
        (v) => set(updateTrack(track, { style: v as 'circuit' | 'rally' })),
      ),
    );
    const p = document.createElement('p');
    p.className = 'sub';
    p.textContent = track.style === 'rally' ? 'Route bombée, accotements meubles et fossés, copilote.' : 'Enrobé, vibreurs dans les virages serrés, bacs à graviers.';
    box.append(p);
    box.append(slider('Largeur de la route', 4, 30, 0.2, 'm', () => track.halfWidth * 2, (v) => updateTrack(track, { halfWidth: v / 2 }), 'hw'));
    box.append(caption(`Matière de la route : ${surfaceName(defaultRoad(track))}`));
    box.append(swatches(defaultRoad(track), (id) => set(updateTrack(track, { road: id }))));
  }

  const surfaceName = (ref: number | string) => {
    try {
      return editableSurfaces().find((s) => s.id === surfaceId(ref))?.name ?? String(ref);
    } catch {
      return String(ref);
    }
  };

  // --- Petits éléments du panneau ---------------------------------------------------------------

  function caption(text: string): HTMLElement {
    const c = document.createElement('span');
    c.className = 'cap2';
    c.textContent = text;
    return c;
  }

  const fmt = (v: number, stepv: number) => num(v, stepv < 0.1 ? 2 : stepv < 1 ? 1 : 0);

  /** Curseur réglé en direct ; une valeur qui rendrait la piste invalide est refusée. */
  function slider(label: string, min: number, max: number, stepv: number, unit: string, get: () => number, put: (v: number) => TrackData, merge: string, shown = (v: number) => v): HTMLElement {
    const row = document.createElement('label');
    row.className = 'edRow';
    const top = document.createElement('span');
    top.className = 'split';
    const name = document.createElement('span');
    name.textContent = label;
    const out = document.createElement('b');
    top.append(name, out);
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(Math.max(min + stepv, max));
    input.step = String(stepv);
    const fill = () => input.style.setProperty('--p', `${((Number(input.value) - min) / (Number(input.max) - min)) * 100}%`);
    const sync = () => {
      const v = get();
      input.value = String(v);
      fill();
      out.textContent = `${fmt(shown(v), stepv)}${unit ? ` ${unit}` : ''}`;
    };
    sync();
    input.oninput = () => {
      if (!set(put(Number(input.value)), merge, { panel: false })) sync();
      else {
        out.textContent = `${fmt(shown(Number(input.value)), stepv)}${unit ? ` ${unit}` : ''}`;
        fill();
      }
    };
    input.onchange = endMerge;
    row.append(top, input);
    return row;
  }

  /** Réglage facultatif : « automatique » tant que la case n'est pas cochée. */
  function optional(
    label: string,
    autoText: string,
    min: number,
    max: number,
    stepv: number,
    unit: string,
    get: () => number | undefined,
    fallback: () => number,
    put: (v: number | undefined) => TrackData,
    merge: string,
    shown = (v: number) => v,
  ): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'edOpt';
    const on = get() !== undefined;
    const box = toggle(on ? label : `${label} : ${autoText.toLowerCase()}`, () => on, (v) => {
      if (set(put(v ? fallback() : undefined))) renderPanel();
    });
    wrap.append(box);
    if (on) wrap.append(slider(label, min, max, stepv, unit, () => get() ?? fallback(), (v) => put(v), merge, shown));
    return wrap;
  }

  function toggle(label: string, get: () => boolean, put: (v: boolean) => void): HTMLElement {
    const row = document.createElement('label');
    row.className = 'edCheck';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = get();
    input.onchange = () => put(input.checked);
    const t = document.createElement('span');
    t.textContent = label;
    row.append(input, t);
    return row;
  }

  function segmented(items: [string, string][], value: string, pick: (v: string) => void): HTMLElement {
    const box = document.createElement('div');
    box.className = 'seg edSeg';
    for (const [v, text] of items) {
      const b = document.createElement('button');
      b.textContent = text;
      b.setAttribute('aria-pressed', String(v === value));
      b.onclick = () => pick(v);
      box.append(b);
    }
    return box;
  }

  function chips(items: [string, string][], value: string, pick: (v: string) => void): HTMLElement {
    const box = segmented(items, value, pick);
    box.className = 'edChips';
    return box;
  }

  function swatches(value: number, pick: (id: number) => void): HTMLElement {
    const box = document.createElement('div');
    box.className = 'edSwatches';
    for (const s of editableSurfaces()) {
      const b = document.createElement('button');
      b.setAttribute('aria-pressed', String(s.id === value));
      const dot = document.createElement('i');
      dot.style.background = surfaceColor(s.id);
      b.append(dot, cap(s.name));
      b.onclick = () => pick(s.id);
      box.append(b);
    }
    return box;
  }

  function actionRow(items: [string, () => void][]): HTMLElement {
    const box = document.createElement('div');
    box.className = 'edActions';
    for (const [text, go] of items) {
      const b = document.createElement('button');
      b.className = 'soft';
      b.textContent = text;
      b.onclick = go;
      box.append(b);
    }
    return box;
  }

  // --- Plan : souris, doigts --------------------------------------------------------------------

  const canvas = plan.canvas;
  const pointers = new Map<number, { x: number; y: number }>();
  type Drag =
    | { kind: 'pan'; x: number; y: number; cx: number; cz: number }
    | { kind: 'node'; i: number }
    | { kind: 'feature'; i: number }
    | { kind: 'prop'; i: number }
    | { kind: 'paint'; p0: number; acc: number; last: number }
    | { kind: 'pinch'; d: number; mx: number; my: number; k: number; cx: number; cz: number }
    | null;
  let drag: Drag = null;
  let dragKey = '';
  const local = (e: PointerEvent | WheelEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const select = (s: Sel) => {
    sel = s;
    renderPanel();
    draw();
  };
  const NN = () => track.nodes.length;

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    const at = local(e);
    pointers.set(e.pointerId, at);
    if (pointers.size === 2) {
      // Deux doigts : zoom et déplacement de la vue ; l'outil en cours est abandonné.
      const [a, b] = [...pointers.values()];
      drag = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, k: plan.k, cx: plan.cx, cz: plan.cz };
      paint = null;
      return;
    }
    if (pointers.size > 2) return;
    const hit = plan.hit(track, pv, at.x, at.y);
    // Les outils qui posent quelque chose visent la route, même sous un point du tracé.
    const road = plan.road(pv, at.x, at.y);
    const w = plan.toWorld(at.x, at.y);
    dragKey = `drag${Date.now()}`;
    const pan = () => (drag = { kind: 'pan', x: at.x, y: at.y, cx: plan.cx, cz: plan.cz });
    if (e.button === 1 || e.button === 2) return pan(), undefined;
    switch (tool) {
      case 'move':
        if (hit && hit.k !== 'road') {
          select({ k: hit.k, i: hit.i });
          drag = hit.k === 'node' ? { kind: 'node', i: hit.i } : hit.k === 'feature' ? { kind: 'feature', i: hit.i } : hit.k === 'prop' ? { kind: 'prop', i: hit.i } : null;
        } else if (hit?.k === 'road') {
          const z = zoneAt(hit);
          select(z >= 0 ? { k: 'zone', i: z } : null);
          pan();
        } else {
          select(null);
          pan();
        }
        break;
      case 'node': {
        if (hit?.k === 'node') {
          select({ k: 'node', i: hit.i });
          drag = { kind: 'node', i: hit.i };
          break;
        }
        // Le nouveau point s'insère sur le tronçon le plus proche du clic.
        const r = nearestPt(pv, w.x, w.z), p = pv.pts[r.i].p;
        const after = Math.floor(p) % NN(), u = p - Math.floor(p);
        const a = track.nodes[after], b = track.nodes[(after + 1) % NN()];
        if (set(insertNode(track, after, { x: Math.round(w.x), z: Math.round(w.z), y: Math.round((a.y + (b.y - a.y) * u) * 2) / 2 }), dragKey)) {
          select({ k: 'node', i: after + 1 });
          drag = { kind: 'node', i: after + 1 };
        }
        break;
      }
      case 'surface':
        if (road) {
          drag = { kind: 'paint', p0: road.p, acc: 0, last: road.p };
          paint = { from: road.p, to: road.p };
          draw();
        } else pan();
        break;
      case 'feature':
        if (hit?.k === 'feature') {
          select({ k: 'feature', i: hit.i });
          drag = { kind: 'feature', i: hit.i };
        } else if (road) {
          if (set(addFeature(track, { kind: featureKind, at: road.p, ...FEATURE_DEFAULTS[featureKind] }), dragKey)) {
            const i = track.features!.length - 1;
            select({ k: 'feature', i });
            drag = { kind: 'feature', i };
          }
        } else pan();
        break;
      case 'prop':
        if (hit?.k === 'prop') {
          select({ k: 'prop', i: hit.i });
          drag = { kind: 'prop', i: hit.i };
        } else if (road) {
          if (set(addProp(track, { kind: propKind, at: road.p, offset: Math.round(road.side * 10) / 10 }), dragKey)) {
            const i = track.props!.length - 1;
            select({ k: 'prop', i });
            drag = { kind: 'prop', i };
          }
        } else pan();
        break;
      case 'erase':
        if (hit && hit.k !== 'road') remove({ k: hit.k, i: hit.i });
        else if (hit?.k === 'road') {
          const z = zoneAt(hit);
          if (z >= 0) remove({ k: 'zone', i: z });
          else pan();
        } else pan();
        break;
    }
  });

  /** Dernière zone (celle qui l'emporte) sous un point de la piste. */
  function zoneAt(hit: Extract<Hit, { k: 'road' }>): number {
    const zs = track.zones ?? [];
    for (let i = zs.length - 1; i >= 0; i--) {
      const z = zs[i];
      const inside = z.from <= z.to ? hit.p >= z.from && hit.p < z.to : hit.p >= z.from || hit.p < z.to;
      if (inside && (z.part === 'verge') === !hit.onRoad) return i;
    }
    return -1;
  }

  canvas.addEventListener('pointermove', (e) => {
    const at = local(e);
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, at);
    if (!drag) {
      // Aperçu du point qui serait ajouté.
      if (tool === 'node' && e.pointerType === 'mouse') {
        ghost = plan.toWorld(at.x, at.y);
        draw();
      }
      return;
    }
    const w = plan.toWorld(at.x, at.y);
    switch (drag.kind) {
      case 'pinch': {
        if (pointers.size < 2) return;
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        plan.k = drag.k;
        plan.cx = drag.cx;
        plan.cz = drag.cz;
        plan.zoom(drag.mx, drag.my, d / Math.max(1, drag.d));
        plan.cx -= (mx - drag.mx) / plan.k;
        plan.cz -= (my - drag.my) / plan.k;
        draw();
        break;
      }
      case 'pan':
        plan.cx = drag.cx - (at.x - drag.x) / plan.k;
        plan.cz = drag.cz - (at.y - drag.y) / plan.k;
        draw();
        break;
      case 'node':
        set(updateNode(track, drag.i, { x: Math.round(w.x * 2) / 2, z: Math.round(w.z * 2) / 2 }), dragKey, { panel: false });
        break;
      case 'feature': {
        const r = nearestPt(pv, w.x, w.z);
        set(updateItem(track, 'features', drag.i, { at: pv.pts[r.i].p }), dragKey, { panel: false });
        break;
      }
      case 'prop': {
        const r = nearestPt(pv, w.x, w.z);
        set(updateItem(track, 'props', drag.i, { at: pv.pts[r.i].p, offset: Math.round(r.side * 10) / 10 }), dragKey, { panel: false });
        break;
      }
      case 'paint': {
        const r = nearestPt(pv, w.x, w.z), p = pv.pts[r.i].p;
        let d = p - drag.last;
        if (d > NN() / 2) d -= NN();
        else if (d < -NN() / 2) d += NN();
        drag.acc += d;
        drag.last = p;
        paint = zoneSpan(drag.p0, drag.acc);
        draw();
        break;
      }
    }
  });

  /** Zone peinte depuis `p0` sur `acc` unités (vers l'avant ou l'arrière), ramenée dans 0..N. */
  function zoneSpan(p0: number, acc: number): { from: number; to: number } {
    const n = NN(), wrap = (v: number) => ((v % n) + n) % n;
    const a = acc >= 0 ? p0 : p0 + acc, b = acc >= 0 ? p0 + acc : p0;
    return { from: wrap(a), to: Math.abs(acc) >= n ? wrap(a) - 1e-3 : wrap(b) };
  }

  const finish = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (drag?.kind === 'pinch') {
      // Un doigt reste posé : il ne fait plus rien jusqu'à ce qu'on le lève.
      drag = pointers.size ? { kind: 'pan', x: [...pointers.values()][0].x, y: [...pointers.values()][0].y, cx: plan.cx, cz: plan.cz } : null;
      return;
    }
    if (drag?.kind === 'paint' && paint) {
      const span = paint;
      paint = null;
      if (Math.abs(drag.acc) > 0.02 && set(addZone(track, { from: span.from, to: span.to, surface, part: surfacePart }))) select({ k: 'zone', i: track.zones!.length - 1 });
      else draw();
    }
    if (drag && drag.kind !== 'pan') renderPanel();
    drag = null;
    endMerge();
  };
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);
  canvas.addEventListener('pointerleave', () => {
    if (ghost) (ghost = null), draw();
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const at = local(e);
      plan.zoom(at.x, at.y, Math.exp(-e.deltaY * 0.0015));
      draw();
    },
    { passive: false },
  );

  // --- Profil : monter et descendre les points --------------------------------------------------

  const pc = profile.canvas;
  let lift = -1;
  pc.addEventListener('pointerdown', (e) => {
    const r = pc.getBoundingClientRect();
    const i = profile.hitNode(track, pv, e.clientX - r.left, e.clientY - r.top);
    if (i < 0) return;
    pc.setPointerCapture(e.pointerId);
    lift = i;
    dragKey = `lift${Date.now()}`;
    select({ k: 'node', i });
  });
  pc.addEventListener('pointermove', (e) => {
    if (lift < 0) return;
    const r = pc.getBoundingClientRect();
    const y = Math.round(profile.altAt(e.clientY - r.top) * 2) / 2;
    set(updateNode(track, lift, { y: Math.max(-40, Math.min(200, y)) }), dragKey, { panel: false });
  });
  const drop = () => {
    if (lift < 0) return;
    lift = -1;
    endMerge();
    renderPanel();
  };
  pc.addEventListener('pointerup', drop);
  pc.addEventListener('pointercancel', drop);

  // --- Barre du haut ----------------------------------------------------------------------------

  $<HTMLInputElement>('edName').oninput = (e) => {
    const v = (e.target as HTMLInputElement).value.trim();
    if (v) set(updateTrack(track, { name: v.slice(0, 40) }), 'name', { panel: false });
  };
  $<HTMLInputElement>('edName').onchange = endMerge;
  $('edUndo').onclick = () => step(undo, redo);
  $('edRedo').onclick = () => step(redo, undo);
  $('edFit').onclick = () => {
    plan.fit(pv);
    draw();
  };
  $('edBack').onclick = () => nav.go('home');
  $('edDrive').onclick = () => {
    if (saveTimer) save();
    if (pv.length < 250) return status('Piste trop courte pour rouler (250 m au moins)', true);
    // Vrai circuit construit ici : une piste que le jeu ne saurait pas charger n'est pas lancée.
    try {
      new Circuit(track);
    } catch (err) {
      return status(`Ce monde ne se construit pas : ${(err as Error).message}`, true);
    }
    game.change({ event: worldEvent(world.id), reload: true, screen: 'circuits' });
  };

  // Raccourcis (hors champs de saisie). Ils passent avant la navigation des menus.
  // Écouté sur la fenêtre, avant la navigation des menus : un bouton du panneau redessiné perd le focus.
  addEventListener('keydown', (e) => {
    if (!open || e.defaultPrevented) return;
    const typing = (e.target as HTMLElement).matches('input[type=text], input:not([type]), textarea');
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') {
      e.preventDefault();
      step(e.shiftKey ? redo : undo, e.shiftKey ? undo : redo);
    } else if ((e.ctrlKey || e.metaKey) && k === 'y') {
      e.preventDefault();
      step(redo, undo);
    } else if (typing) {
      if (e.key === 'Escape') (e.target as HTMLElement).blur(), e.preventDefault();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) {
      e.preventDefault();
      remove(sel);
    } else if (e.key === 'Escape' && sel) {
      e.preventDefault();
      select(null);
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && TOOLS.some((t) => t.key === e.key)) {
      e.preventDefault();
      chooseTool(TOOLS.find((t) => t.key === e.key)!.id);
    } else if (k === 'f' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      plan.fit(pv);
      draw();
    }
  }, true);
  const ro = new ResizeObserver(() => draw());
  ro.observe(canvas);
  ro.observe(pc);

  // Compte des mondes à l'accueil dès le chargement.
  world = pickWorldQuiet();
  track = world.track;
  pv = buildPreview(track);
  listWorldsUi();

  /** Comme pickWorld, sans créer de monde tant que l'éditeur n'est pas ouvert. */
  function pickWorldQuiet(): SavedWorld {
    const ev = settings.event as string;
    return (isWorldEvent(ev) ? getWorld(ev.slice(WORLD_PREFIX.length)) : null) ?? listWorlds()[0] ?? makeWorld(TEMPLATES[0].make());
  }

  // Accès de débogage (console, captures automatiques) : position à l'écran d'un point de la piste.
  (window as unknown as { pixelsEditor: object }).pixelsEditor = {
    track: () => track,
    world: () => world,
    screenAt(s: number, side = 0) {
      const q = pv.atS(s);
      const r = canvas.getBoundingClientRect(), [x, y] = plan.toScreen(q.x + q.rx * side, q.z + q.rz * side);
      return { x: r.left + x, y: r.top + y };
    },
  };

  return {
    show() {
      open = true;
      load(pickWorld());
      status('Chaque modification est enregistrée dans ce navigateur');
    },
    hide() {
      if (saveTimer) save();
      open = false;
    },
  };
}
