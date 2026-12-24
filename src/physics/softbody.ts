/**
 * Carrosserie déformable, à la manière des nœuds et poutres de BeamNG : la coque est un
 * maillage de nœuds reliés par des poutres. Chaque nœud touche le sol et les murs par un
 * contact élastique ; quand la force dépasse la limite élastique du nœud, la tôle plie :
 * le nœud recule pour de bon (déformation plastique) et entraîne ses voisins par les poutres.
 *
 * La force d'un nœud étant plafonnée à sa limite tant qu'il peut encore plier, les zones de
 * déformation absorbent l'énergie du choc (force × distance d'écrasement) au lieu de la
 * renvoyer : la voiture s'écrase et s'arrête au lieu de rebondir.
 *
 * Les positions sont dans le repère du modèle (m, x avant, y haut, z droite).
 */

export interface CrashNode {
  /** Position d'origine. */
  x0: number;
  y0: number;
  z0: number;
  /** Déformation permanente (m). */
  dx: number;
  dy: number;
  dz: number;
  /** Limite élastique (N) et écrasement maximal (m) avant de devenir rigide. */
  yield: number;
  maxDeform: number;
  /** Zone, pour les dégâts mécaniques. */
  zone: 'front' | 'rear' | 'side' | 'roof' | 'floor';
  /** Voisins (indices) et longueur de repos des poutres. */
  beams: { j: number; rest: number }[];
}

/** Demi-largeur de la caisse selon x (plus étroite aux extrémités, comme la carrosserie). */
function halfWidth(x: number, y: number): number {
  const end = Math.max(0, Math.abs(x) - 1.6) / 0.9;
  const w = 0.94 - 0.16 * end * end;
  return y > 1 ? w - 0.26 : w;
}

/** Construit la coque de la berline (≈ 50 nœuds). */
export function sedanCrashNodes(): CrashNode[] {
  const nodes: CrashNode[] = [];
  const add = (x: number, y: number, z: number, zone: CrashNode['zone'], yieldN: number, maxD: number) =>
    nodes.push({ x0: x, y0: y, z0: z, dx: 0, dy: 0, dz: 0, yield: yieldN, maxDeform: maxD, zone, beams: [] });
  const stations = [-2.46, -1.95, -1.2, -0.4, 0.4, 1.2, 1.95, 2.46];
  for (const y of [0.28, 0.74]) {
    for (const x of stations) {
      const zone = x > 1.5 ? 'front' : x < -1.5 ? 'rear' : 'side';
      const yieldN = zone === 'side' ? 42000 : 60000;
      const maxD = zone === 'front' ? 0.62 : zone === 'rear' ? 0.5 : 0.3;
      for (const s of [-1, 1]) add(x, y, s * halfWidth(x, y), zone, yieldN, maxD);
      if (Math.abs(x) > 2.4) add(x + Math.sign(x) * 0.02, y, 0, zone, yieldN * 1.2, maxD);
    }
  }
  // Pavillon et montants (ils plient sous la voiture en cas de tonneau).
  for (const x of [-1.15, -0.35, 0.45]) for (const s of [-1, 1]) add(x, 1.42, s * 0.66, 'roof', 30000, 0.38);
  for (const x of [1.0, -1.65]) for (const s of [-1, 1]) add(x, 1.08, s * 0.8, 'roof', 34000, 0.3);
  // Soubassement (frotte le sol après un saut ou un vibreur haut).
  for (const x of [-1.4, 0, 1.4]) add(x, 0.14, 0, 'floor', 90000, 0.08);
  // Poutres entre nœuds proches.
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      const d = Math.hypot(a.x0 - b.x0, a.y0 - b.y0, a.z0 - b.z0);
      if (d < 1.05) {
        a.beams.push({ j, rest: d });
        b.beams.push({ j: i, rest: d });
      }
    }
  return nodes;
}

/**
 * Plie le nœud `i` de `amount` mètres le long de (nx, ny, nz) (repère du modèle, vers
 * l'intérieur) et propage l'écrasement aux voisins par les poutres. Renvoie la longueur
 * réellement pliée (0 si le nœud est déjà à bout d'écrasement).
 */
export function bend(nodes: CrashNode[], i: number, nx: number, ny: number, nz: number, amount: number): number {
  const n = nodes[i];
  const before = Math.hypot(n.dx, n.dy, n.dz);
  if (before >= n.maxDeform) return 0;
  const k = Math.min(amount, n.maxDeform - before);
  n.dx += nx * k;
  n.dy += ny * k;
  n.dz += nz * k;
  // Les poutres tirent les voisins : la tôle se froisse sur une zone, pas en un point.
  for (const b of n.beams) {
    const m = nodes[b.j];
    const w = Math.max(0, 1 - b.rest / 1.05) * 0.55;
    const md = Math.hypot(m.dx, m.dy, m.dz);
    if (md >= m.maxDeform) continue;
    const kk = Math.min(k * w, m.maxDeform - md);
    m.dx += nx * kk;
    m.dy += ny * kk;
    m.dz += nz * kk;
  }
  return k;
}

/** Écrasement moyen des nœuds d'une zone (m). */
export function zoneDamage(nodes: CrashNode[], zone: CrashNode['zone']): number {
  let s = 0, c = 0;
  for (const n of nodes)
    if (n.zone === zone) {
      s += Math.hypot(n.dx, n.dy, n.dz);
      c++;
    }
  return c ? s / c : 0;
}

/** Coque de la citadine de rallye (4,06 m, cage de sécurité : pavillon et montants plus durs). */
export function hatchCrashNodes(): CrashNode[] {
  const nodes: CrashNode[] = [];
  const add = (x: number, y: number, z: number, zone: CrashNode['zone'], yieldN: number, maxD: number) =>
    nodes.push({ x0: x, y0: y, z0: z, dx: 0, dy: 0, dz: 0, yield: yieldN, maxDeform: maxD, zone, beams: [] });
  const half = (x: number, y: number) => {
    const end = Math.max(0, Math.abs(x) - 1.3) / 0.75;
    const w = 0.9 - 0.14 * end * end;
    return y > 1 ? w - 0.24 : w;
  };
  const stations = [-1.99, -1.55, -0.95, -0.3, 0.35, 0.95, 1.5, 2.0];
  for (const y of [0.3, 0.76]) {
    for (const x of stations) {
      const zone = x > 1.2 ? 'front' : x < -1.3 ? 'rear' : 'side';
      const yieldN = zone === 'side' ? 40000 : 52000;
      const maxD = zone === 'front' ? 0.5 : zone === 'rear' ? 0.38 : 0.26;
      for (const s of [-1, 1]) add(x, y, s * half(x, y), zone, yieldN, maxD);
      if (Math.abs(x) > 1.9) add(x + Math.sign(x) * 0.02, y, 0, zone, yieldN * 1.2, maxD);
    }
  }
  for (const x of [-1.05, -0.3, 0.4]) for (const s of [-1, 1]) add(x, 1.38, s * 0.62, 'roof', 45000, 0.25);
  for (const x of [0.85, -1.6]) for (const s of [-1, 1]) add(x, 1.05, s * 0.76, 'roof', 48000, 0.22);
  for (const x of [-1.1, 0, 1.1]) add(x, 0.16, 0, 'floor', 90000, 0.08);
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      const d = Math.hypot(a.x0 - b.x0, a.y0 - b.y0, a.z0 - b.z0);
      if (d < 1.05) {
        a.beams.push({ j, rest: d });
        b.beams.push({ j: i, rest: d });
      }
    }
  return nodes;
}
