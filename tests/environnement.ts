/**
 * Tests du décor (sans navigateur) : `npm test`.
 * Placement procédural sur les trois épreuves : rien sur la plateforme, rien qui flotte ou
 * s'enfonce, tirage reproductible, milieux respectés ; et catalogue cohérent (niveaux de détail).
 */
import { ASSETS, info } from '../src/assets/environnement/catalogue';
import { biomeOf, forestMask, lightShaftSpots, placeEnvironment, sightClearance, TrackQuery } from '../src/assets/environnement/placement';
import { SETTING_IDS, settingFor } from '../src/assets/environnement/ambiances';
import { Circuit, CIRCUITS } from '../src/track/circuit';

let failed = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failed++;
}

// --- Catalogue : chaque asset déclare des niveaux de détail croissants et une distance d'affichage ---
for (const a of Object.values(ASSETS)) {
  const i = a.info;
  const lodsOk = i.lods.every((d, k) => d > 0 && (k === 0 || d > i.lods[k - 1])) && i.drawDistance > (i.lods.at(-1) ?? 0);
  check(`Catalogue « ${i.name} » (${i.folder})`, lodsOk && i.variants > 0 && i.radius > 0 && i.height > 0, `${i.variants} variantes, détail ${i.lods.join('/')} → ${i.drawDistance} m`);
}

for (const id of Object.keys(CIRCUITS) as (keyof typeof CIRCUITS)[]) {
  const c = new Circuit(CIRCUITS[id]);
  const t0 = performance.now();
  const list = placeEnvironment(c);
  const ms = performance.now() - t0;
  const q = new TrackQuery(c);
  const counts = new Map<string, number>();
  for (const p of list) counts.set(p.id, (counts.get(p.id) ?? 0) + 1);
  check(`${c.def.name} : décor placé`, list.length > 1000, `${list.length} objets en ${ms.toFixed(0)} ms, ${[...counts].map(([k, n]) => `${k} ${n}`).join(', ')}`);

  check(`${c.def.name} : valeurs finies`, list.every((p) => [p.x, p.y, p.z, p.yaw, p.nx, p.ny, p.nz, p.scale].every(Number.isFinite) && p.scale > 0 && p.ny > 0.5));

  // Même tirage à chaque chargement (aucun hasard non graine).
  const again = placeEnvironment(c);
  check(`${c.def.name} : tirage reproductible`, JSON.stringify(again) === JSON.stringify(list));

  // Rien sur la plateforme roulable (sauf les obstacles de la piste elle-même, déjà dans la physique).
  const props = new Set(c.props.map((p) => `${p.x.toFixed(2)}:${p.z.toFixed(2)}`));
  const onRoad = list.filter((p) => !props.has(`${p.x.toFixed(2)}:${p.z.toFixed(2)}`) && p.id !== 'brouillard' && q.beyond(p.x, p.z).beyond < 0);
  check(`${c.def.name} : rien sur la plateforme`, onRoad.length === 0, onRoad.slice(0, 3).map((p) => `${p.id} (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`).join(' '));

  // Posé sur le sol dessiné : ni en l'air, ni enfoui de plus que son ancrage prévu.
  const bad = list.filter((p) => {
    if (p.id === 'brouillard' || p.id === 'particules') return false;
    const g = q.heightAt(p.x, p.z).y;
    return p.y > g + 0.05 || p.y < g - 0.6 * p.scale - 0.3;
  });
  check(`${c.def.name} : objets posés au sol`, bad.length === 0, bad.slice(0, 3).map((p) => `${p.id} écart ${(p.y - q.heightAt(p.x, p.z).y).toFixed(2)} m`).join(' '));

  // Arbres : jamais à moins de leur couronne du bord (les branches ne doivent pas surplomber la route).
  const close = list.filter((p) => (p.id === 'arbre' || p.id === 'sapin') && q.beyond(p.x, p.z).beyond < info(p.id).radius * p.scale);
  check(`${c.def.name} : arbres à distance de la route`, close.length === 0, `${close.length} trop près`);

  // Spectateurs derrière les barrières.
  const fans = list.filter((p) => p.id === 'spectateur');
  const tooClose = fans.filter((p) => q.beyond(p.x, p.z).beyond < 2);
  if (c.def.rally) check(`${c.def.name} : spectateurs à l'écart`, fans.length > 0 && tooClose.length === 0, `${fans.length} spectateurs, ${tooClose.length} à moins de 2 m`);

  // Milieu neigeux : pas de feuillus.
  const leafyInSnow = list.filter((p) => {
    if (p.id !== 'arbre') return false;
    const i = q.nearest(p.x, p.z);
    return i >= 0 && biomeOf(c, c.samples[i]) === 'neige' && q.beyond(p.x, p.z).beyond < 30;
  });
  check(`${c.def.name} : pas de feuillus dans la neige`, leafyInSnow.length === 0, `${leafyInSnow.length}`);

  // Pas deux gros objets au même endroit.
  const big = list.filter((p) => ['arbre', 'sapin', 'rocher', 'lampadaire', 'panneau', 'poteau'].includes(p.id));
  let overlaps = 0;
  const cell = new Map<string, typeof big>();
  for (const p of big) {
    const k = `${Math.floor(p.x / 4)}:${Math.floor(p.z / 4)}`;
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++)
        for (const o of cell.get(`${Math.floor(p.x / 4) + di}:${Math.floor(p.z / 4) + dj}`) ?? [])
          if (Math.hypot(o.x - p.x, o.z - p.z) < 0.35 * (info(o.id).radius * o.scale + info(p.id).radius * p.scale)) overlaps++;
    let l = cell.get(k);
    if (!l) cell.set(k, (l = []));
    l.push(p);
  }
  check(`${c.def.name} : pas d'objets imbriqués`, overlaps === 0, `${overlaps}`);

  // Cadre d'ambiance et vraie forêt : beaucoup d'arbres, plusieurs essences, des bois et des clairières.
  const st = settingFor(c);
  const trees = list.filter((p) => p.id === 'arbre' || p.id === 'sapin');
  const species = new Set(trees.map((p) => `${p.id}:${p.variant}`));
  const wood = forestMask(st);
  const inWood = trees.filter((p) => wood(p.x, p.z) > 0).length / Math.max(1, trees.length);
  check(`${c.def.name} : forêt (${st.name})`, trees.length > st.forest.trees * 0.6 && species.size >= 4 && inWood > (st.forest.cover < -0.3 ? 0.5 : 0.8), `${trees.length} arbres, ${species.size} essences, ${(inWood * 100).toFixed(0)} % dans les bois`);

  // Visibilité : rien de haut à l'intérieur des virages, dans le dégagement de la corde.
  const sight = sightClearance(c);
  const blocking = list.filter((p) => {
    if (!['arbre', 'sapin', 'buisson'].includes(p.id)) return false;
    const b = q.beyond(p.x, p.z);
    return b.sample >= 0 && b.beyond < sight[b.u < 0 ? 0 : 1][b.sample] - 0.01;
  });
  check(`${c.def.name} : sorties de virage dégagées`, blocking.length === 0, `${blocking.length} objets hauts dans le dégagement`);

  if (c.def.rally) {
    const marshals = fans.filter((p) => p.variant >= 8).length, tape = list.filter((p) => p.id === 'rubalise').length, boards = list.filter((p) => p.id === 'controle').length;
    check(`${c.def.name} : commissaires, rubalise, panneaux de contrôle`, marshals >= 4 && tape > 50 && boards >= 3, `${marshals} commissaires, ${tape} éléments de rubalise, ${boards} panneaux`);
    const shafts = lightShaftSpots(c, st);
    const shaftOnRoad = shafts.filter((p) => q.beyond(p.x, p.z).beyond < 2).length;
    check(`${c.def.name} : rayons de soleil hors de la route`, shaftOnRoad === 0 && (st.shafts === 0 || shafts.length > 3), `${shafts.length} rayons`);
  }
}

// Chaque cadre d'ambiance sert au moins à une épreuve.
const used = new Set((Object.keys(CIRCUITS) as (keyof typeof CIRCUITS)[]).map((id) => settingFor(new Circuit(CIRCUITS[id])).id));
check('Cinq cadres d’ambiance utilisés', SETTING_IDS.every((id) => used.has(id)), [...used].join(', '));

if (failed) {
  console.log(`\n${failed} test(s) en échec`);
  process.exit(1);
}
console.log('\nDécor : tous les tests passent');
