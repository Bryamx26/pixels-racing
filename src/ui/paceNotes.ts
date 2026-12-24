/**
 * Notes du copilote pour les spéciales de rallye : les virages sont relevés une fois sur le tracé
 * (sens, rayon le plus serré, longueur), puis annoncés à l'avance, assez tôt pour freiner :
 * « Gauche 3 long, puis droite épingle ». Échelle des rallyes : 6 = presque à fond,
 * 1 = très lent, épingle = demi-tour.
 */
import { SURFACES } from '../physics/ground';
import type { Circuit } from '../track/circuit';
import type { FeatureKind } from '../track/trackData';

export interface Corner {
  /** Échantillons de début et de fin du virage. */
  start: number;
  end: number;
  right: boolean;
  /** Rayon mini (m). */
  radius: number;
  /** Longueur (m). */
  length: number;
  /** Texte de la note, sans enchaînement. */
  call: string;
  /** Enchaînement serré avec le virage suivant (« puis … »). */
  into: Corner | null;
}

/** Note d'un rayon (m). */
export function grade(radius: number): string {
  if (radius < 22) return 'épingle';
  if (radius < 32) return '1';
  if (radius < 45) return '2';
  if (radius < 65) return '3';
  if (radius < 95) return '4';
  if (radius < 140) return '5';
  return '6';
}

const WORD: Record<string, string> = { '1': 'un', '2': 'deux', '3': 'trois', '4': 'quatre', '5': 'cinq', '6': 'six' };

export function corners(c: Circuit): Corner[] {
  const S = c.samples, N = S.length;
  const STEP = c.length / N;
  const out: Corner[] = [];
  const on = (i: number) => Math.abs(S[(i + N) % N].curv) > 1 / 220;
  // On commence sur une partie droite, pour ne pas couper un virage en deux.
  let i0 = 0;
  while (on(i0) && i0 < N) i0++;
  for (let k = 0; k < N; ) {
    const i = (i0 + k) % N;
    if (!on(i)) {
      k++;
      continue;
    }
    const right = S[i].curv > 0;
    let j = k, maxC = 0;
    while (j < N && on(i0 + j) && S[(i0 + j) % N].curv > 0 === right) {
      maxC = Math.max(maxC, Math.abs(S[(i0 + j) % N].curv));
      j++;
    }
    const length = (j - k) * STEP;
    // Les courbes très légères et courtes ne sont pas annoncées.
    if (maxC > 1 / 200 && length > 8) {
      const radius = 1 / maxC, g = grade(radius);
      const tags = [right ? 'droite' : 'gauche', g];
      if (length > 70 && g !== 'épingle') tags.push('long');
      out.push({ start: i, end: (i0 + j) % N, right, radius, length, call: tags.join(' '), into: null });
    }
    k = j;
  }
  // Reliefs et changements de matière annoncés comme des virages : « Saut », « Attention, glace ».
  out.push(...hazards(c));
  out.sort((a, b) => ((a.start - i0 + N) % N) - ((b.start - i0 + N) % N));
  for (let n = 0; n < out.length; n++) {
    const a = out[n], b = out[(n + 1) % out.length];
    const gap = (((b.start - a.end + N) % N) * c.length) / N;
    if (gap < 35 && out.length > 1) a.into = b;
  }
  return out;
}

const FEATURE_CALL: Record<FeatureKind, string> = { jump: 'saut', crest: 'crête', compression: 'compression', bump: 'bosse', dip: 'creux', waves: 'ondulations' };

/** Notes des reliefs (bosses, sauts) et des passages sur une matière plus glissante. */
function hazards(c: Circuit): Corner[] {
  const S = c.samples, N = S.length, out: Corner[] = [];
  const at = (s: number) => Math.round((((s % c.length) + c.length) % c.length) / (c.length / N)) % N;
  const note = (start: number, call: string): Corner => ({ start, end: start, right: false, radius: Infinity, length: 0, call, into: null });
  for (const f of c.data.features ?? []) {
    const s = c.posS(f.at) - (f.kind === 'jump' || f.kind === 'crest' ? 0.4 * f.length : f.length / 2);
    out.push(note(at(s), FEATURE_CALL[f.kind]));
  }
  for (let i = 0; i < N; i++) {
    const a = SURFACES[S[(i - 1 + N) % N].road], b = SURFACES[S[i].road];
    if (a === b || (b.lateral ?? b.grip) > (a.lateral ?? a.grip) - 0.05) continue;
    out.push(note(i, `attention, ${b.name}`));
  }
  return out;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Texte affiché d'une note (avec l'enchaînement). */
export const noteText = (c: Corner) => capital(c.call) + (c.into ? `, puis ${c.into.call}` : '');
/** Texte prononcé (chiffres en toutes lettres). */
export const noteSpeech = (c: Corner) => noteText(c).replace(/\b[1-6]\b/g, (d) => WORD[d]);

/** Annonce les virages à venir selon la position et la vitesse de la voiture. */
export class CoDriver {
  readonly list: Corner[];
  private next = 0;
  voice = true;
  volume = 1;
  constructor(private c: Circuit, private show: (text: string, corner: Corner) => void) {
    this.list = corners(c);
  }

  /** Repart du premier virage devant l'échantillon `idx`. */
  reset(idx: number): void {
    const N = this.c.samples.length;
    let best = 0, bd = Infinity;
    this.list.forEach((k, n) => {
      const d = (k.start - idx + N) % N;
      if (d < bd) (bd = d), (best = n);
    });
    this.next = best;
  }

  /** À chaque image : idx = échantillon le plus proche de la voiture, speed en m/s. */
  update(idx: number, speed: number): void {
    if (!this.list.length) return;
    const N = this.c.samples.length;
    const k = this.list[this.next];
    const ahead = (((k.start - idx + N) % N) * this.c.length) / N;
    // La note tombe environ 3,5 s avant le virage (au moins 45 m, au plus 220 m).
    const lead = Math.min(220, Math.max(45, Math.abs(speed) * 3.5));
    if (ahead > lead) return;
    this.show(noteText(k), k);
    this.say(noteSpeech(k));
    // Un enchaînement annoncé d'un coup : on saute le virage suivant.
    this.next = (this.next + (k.into ? 2 : 1)) % this.list.length;
  }

  private say(text: string): void {
    if (!this.voice || this.volume <= 0 || typeof speechSynthesis === 'undefined') return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'fr-FR';
    u.rate = 1.35;
    u.volume = this.volume;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  silence(): void {
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }
}
