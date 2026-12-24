/**
 * Tests de l'éditeur de mondes (sans navigateur) : `npm test`.
 * Mondes enregistrés et relus, modèles de départ, fonctions d'édition et aperçu de l'éditeur.
 */
import { Circuit } from '../src/track/circuit';
import { buildPreview } from '../src/editor/preview';
import { addFeature, addProp, addZone, insertNode, removeItem, removeNode, updateItem, updateTrack, validateTrack } from '../src/track/trackData';
import { blankTrack, deleteWorld, eventTrack, getWorld, importWorld, listWorlds, makeWorld, saveWorld, TEMPLATES, trackHash, worldEvent, WORLDS_KEY, type KeyValue } from '../src/track/worlds';
import { serializeTrack } from '../src/track/trackData';

let failed = 0;
function check(name: string, ok: boolean, info = ''): void {
  console.log(`${ok ? '✓' : '✗'} ${name}${info ? ` — ${info}` : ''}`);
  if (!ok) failed++;
}

/** Faux localStorage. */
function memory(): KeyValue & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, String(v)) };
}

// --- Modèles de départ : valides, et le jeu sait en construire le circuit ---
for (const t of TEMPLATES) {
  const track = t.make();
  const err = validateTrack(track);
  let built = '';
  try {
    const c = new Circuit(track);
    built = `${(c.length / 1000).toFixed(2)} km, ${c.samples.length} échantillons`;
  } catch (e) {
    built = `erreur : ${(e as Error).message}`;
  }
  check(`Modèle « ${t.label} » valide et constructible`, !err.length && !built.startsWith('erreur'), err[0] ?? built);
}

// --- Enregistrer, relire, supprimer ---
{
  const kv = memory();
  check('Aucun monde au départ', listWorlds(kv).length === 0);
  let a = makeWorld({ ...blankTrack('Ma piste'), style: 'rally' });
  a.track = addZone(a.track, { from: 1, to: 3, surface: 8 /* boue */ });
  a.track = addFeature(a.track, { kind: 'jump', at: 2.5, length: 26, height: 1.8 });
  a.track = addProp(a.track, { kind: 'hay', at: 4.2, offset: 7 });
  a = saveWorld(a, kv);
  const b = saveWorld(makeWorld(blankTrack('Autre')), kv);
  const back = getWorld(a.id, kv);
  check('Le monde relu est identique', !!back && serializeTrack(back.track) === serializeTrack(a.track), back?.track.name ?? 'absent');
  check('Surfaces enregistrées par leur nom', (kv.data.get(WORLDS_KEY) ?? '').includes('"boue"'));
  check('Deux mondes, le plus récent en tête', listWorlds(kv).length === 2 && listWorlds(kv)[0].id === b.id);
  // Un monde abîmé dans le stockage est ignoré, les autres restent.
  const raw = JSON.parse(kv.data.get(WORLDS_KEY)!) as unknown[];
  kv.data.set(WORLDS_KEY, JSON.stringify([...raw, { id: 'x', track: { format: 'autre' } }, 42]));
  check('Monde abîmé ignoré', listWorlds(kv).length === 2);
  kv.data.set(WORLDS_KEY, '{pas du json');
  check('Stockage illisible : liste vide, pas d’erreur', listWorlds(kv).length === 0);
  kv.data.set(WORLDS_KEY, JSON.stringify(raw));
  deleteWorld(b.id, kv);
  check('Suppression', listWorlds(kv).length === 1 && !getWorld(b.id, kv));

  // Épreuve : monde trouvé, monde supprimé → Val d'Orage.
  const ev = eventTrack(worldEvent(a.id), kv);
  check('Épreuve « monde » chargée', !ev.missing && ev.world?.id === a.id && (ev.track as { name: string }).name === 'Ma piste');
  const gone = eventTrack(worldEvent('inconnu'), kv);
  check('Monde disparu : retour au circuit d’origine', gone.missing && (gone.track as { name: string }).name === "Val d'Orage");
  check('Circuit intégré inchangé', !eventTrack('cretes', kv).missing && (eventTrack('cretes', kv).track as { name: string }).name === 'Spéciale des Crêtes');

  // Stockage plein : erreur lisible.
  const full: KeyValue = {
    getItem: () => null,
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  };
  let msg = '';
  try {
    saveWorld(a, full);
  } catch (e) {
    msg = (e as Error).message;
  }
  check('Stockage plein : message clair', msg.startsWith('Plus de place'), msg);

  // Import d'un fichier exporté : nouveau monde, nom libre.
  const imp = importWorld(serializeTrack(a.track), kv);
  check('Import : nouvel identifiant et nom libre', imp.id !== a.id && imp.track.name === 'Ma piste 2', imp.track.name);
  let bad = '';
  try {
    importWorld('{"format":"pixels-racing/track","version":1,"name":"x","style":"circuit","halfWidth":6,"nodes":[]}', kv);
  } catch (e) {
    bad = (e as Error).message;
  }
  check('Import invalide refusé avec la raison', bad.includes('4 nœuds'), bad.split('\n')[0]);
}

// --- Édition : ce qui est posé suit le tracé ---
{
  let t = blankTrack();
  t = addFeature(t, { kind: 'bump', at: 5.5, length: 16, height: 0.6 });
  t = addZone(t, { from: 5, to: 6, surface: 'gravier' });
  const h0 = trackHash(t);
  t = insertNode(t, 2, { x: 200, z: 160, y: 4 });
  check('Insertion : le relief et la zone suivent', t.features![0].at === 6.5 && t.zones![0].from === 6 && t.nodes.length === 9);
  check('Empreinte change avec la piste (records remis à zéro)', trackHash(t) !== h0);
  check('Empreinte ignore le nom', trackHash(t) === trackHash(updateTrack(t, { name: 'Autre nom' })));
  t = removeNode(t, 3);
  check('Suppression d’un point : retour aux positions', t.features![0].at === 5.5 && t.nodes.length === 8);
  t = updateItem(t, 'features', 0, { height: 2, kind: 'jump' });
  check('Modifier un relief', t.features![0].kind === 'jump' && t.features![0].height === 2);
  t = removeItem(t, 'features', 0);
  check('Retirer le dernier relief', t.features === undefined);
  t = updateTrack(t, { road: 'neige', style: 'rally', halfWidth: 4 });
  check('Réglages du monde', validateTrack(t).length === 0 && t.road === 'neige' && t.style === 'rally');
}

// --- Aperçu de l'éditeur fidèle au vrai circuit ---
for (const tpl of TEMPLATES) {
  const t = tpl.make();
  const pv = buildPreview(t), c = new Circuit(t);
  const ys = c.samples.map((s) => s.y);
  const dLen = Math.abs(pv.length - c.length) / c.length;
  const dHi = Math.abs(pv.hi - Math.max(...ys)), dLo = Math.abs(pv.lo - Math.min(...ys));
  check(`Aperçu fidèle : ${tpl.label}`, dLen < 0.01 && dHi < 1.5 && dLo < 1.5, `longueur ±${(dLen * 100).toFixed(2)} %, altitudes ±${Math.max(dHi, dLo).toFixed(2)} m, ${pv.crossings.length} croisement(s)`);
}
{
  // Un tracé en huit à plat se croise ; s'il passe en pont (8 m plus haut), plus d'alerte.
  const eight = (y: number) => ({
    ...blankTrack('Huit'),
    nodes: [
      { x: 0, z: 0, y: 0 },
      { x: 150, z: 100, y: y / 2 },
      { x: 300, z: 0, y },
      { x: 150, z: -100, y: y / 2 },
      { x: 1, z: 6, y: 0 },
      { x: -150, z: 100, y: 0 },
      { x: -300, z: 0, y: 0 },
      { x: -150, z: -100, y: 0 },
    ],
  });
  check('Croisement à plat signalé', buildPreview(eight(0)).crossings.length > 0);
}

console.log(failed ? `\n${failed} test(s) en échec` : '\nTous les tests de l’éditeur passent');
process.exit(failed ? 1 : 0);
