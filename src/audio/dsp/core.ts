/**
 * Briques de traitement du signal, échantillon par échantillon, sans Web Audio : le même code
 * tourne dans l'AudioWorklet du navigateur et sous Node (tests, extraits WAV).
 * Aucune allocation pendant le rendu.
 */

/** Générateur pseudo-aléatoire rapide (xorshift32), graine fixe : un rendu est reproductible. */
export class Rng {
  private s: number;
  constructor(seed = 0x9e3779b9) {
    this.s = seed >>> 0 || 1;
  }
  /** 0..1 */
  next(): number {
    let x = this.s;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.s = x >>> 0;
    return this.s / 4294967296;
  }
  /** −1..1 */
  bi(): number {
    return this.next() * 2 - 1;
  }
}

/** Filtre biquadratique (formules RBJ), forme directe transposée II. */
export class Biquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private z1 = 0;
  private z2 = 0;
  constructor(readonly sr: number) {}

  private set(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): this {
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = a1 / a0;
    this.a2 = a2 / a0;
    return this;
  }
  private w(f: number): [number, number] {
    const w = (2 * Math.PI * Math.min(Math.max(f, 5), this.sr * 0.45)) / this.sr;
    return [Math.cos(w), Math.sin(w)];
  }
  lowpass(f: number, q = 0.707): this {
    const [c, s] = this.w(f);
    const a = s / (2 * q);
    return this.set((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + a, -2 * c, 1 - a);
  }
  highpass(f: number, q = 0.707): this {
    const [c, s] = this.w(f);
    const a = s / (2 * q);
    return this.set((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + a, -2 * c, 1 - a);
  }
  /** Passe-bande à gain unité au centre. */
  bandpass(f: number, q: number): this {
    const [c, s] = this.w(f);
    const a = s / (2 * q);
    return this.set(a, 0, -a, 1 + a, -2 * c, 1 - a);
  }
  /** Correcteur en cloche (gain en dB). */
  peak(f: number, q: number, db: number): this {
    const [c, s] = this.w(f);
    const A = Math.pow(10, db / 40);
    const a = s / (2 * q);
    return this.set(1 + a * A, -2 * c, 1 - a * A, 1 + a / A, -2 * c, 1 - a / A);
  }
  /** Plateau grave (gain en dB). */
  lowshelf(f: number, db: number): this {
    const [c, s] = this.w(f);
    const A = Math.pow(10, db / 40);
    const a = (s / 2) * Math.SQRT2;
    const r = 2 * Math.sqrt(A) * a;
    return this.set(A * (A + 1 - (A - 1) * c + r), 2 * A * (A - 1 - (A + 1) * c), A * (A + 1 - (A - 1) * c - r), A + 1 + (A - 1) * c + r, -2 * (A - 1 + (A + 1) * c), A + 1 + (A - 1) * c - r);
  }
  /** Plateau aigu (gain en dB). */
  highshelf(f: number, db: number): this {
    const [c, s] = this.w(f);
    const A = Math.pow(10, db / 40);
    const a = (s / 2) * Math.SQRT2;
    const r = 2 * Math.sqrt(A) * a;
    return this.set(A * (A + 1 + (A - 1) * c + r), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - r), A + 1 - (A - 1) * c + r, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - r);
  }
  run(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
  reset(): void {
    this.z1 = this.z2 = 0;
  }
}

/** Filtre du premier ordre (passe-bas), coefficient recalculable à chaque bloc. */
export class OnePole {
  y = 0;
  private a = 1;
  constructor(readonly sr: number, f = 1000) {
    this.freq(f);
  }
  freq(f: number): this {
    this.a = 1 - Math.exp((-2 * Math.PI * Math.min(f, this.sr * 0.45)) / this.sr);
    return this;
  }
  run(x: number): number {
    return (this.y += this.a * (x - this.y));
  }
}

/** Ligne à retard fractionnaire (interpolation linéaire), longueur maximale fixée. */
export class Delay {
  private buf: Float32Array;
  private i = 0;
  constructor(max: number) {
    this.buf = new Float32Array(Math.max(4, Math.ceil(max) + 2));
  }
  write(x: number): void {
    this.buf[this.i] = x;
    this.i = (this.i + 1) % this.buf.length;
  }
  /** Valeur écrite il y a `d` échantillons (d ≥ 1). */
  read(d: number): number {
    const n = this.buf.length;
    const di = Math.floor(d), f = d - di;
    let a = this.i - di;
    if (a < 0) a += n;
    let b = a - 1;
    if (b < 0) b += n;
    return this.buf[a] * (1 - f) + this.buf[b] * f;
  }
}

/**
 * Tube acoustique (guide d'ondes) : l'onde aller met `len / c` à atteindre le bout ouvert, une
 * partie y est réfléchie (inversée, adoucie) et revient. Les résonances de l'échappement en
 * découlent : leur fréquence dépend de la longueur du tube, pas d'un réglage d'égaliseur.
 */
export class Pipe {
  private fwd: Delay;
  private back: Delay;
  private lp: OnePole;
  private d: number;
  private ret = 0;
  constructor(sr: number, len: number, readonly reflect: number, damp = 2500, readonly c = 480) {
    this.d = Math.max(1, (len / c) * sr);
    this.fwd = new Delay(this.d + 2);
    this.back = new Delay(this.d + 2);
    this.lp = new OnePole(sr, damp);
  }
  /** Entrée côté moteur, sortie : pression rayonnée au bout du tube. */
  run(x: number): number {
    // Le bout fermé (soupapes) renvoie l'onde de retour sans inversion.
    this.fwd.write(x + this.ret * 0.9);
    const end = this.fwd.read(this.d);
    const r = this.lp.run(end) * this.reflect;
    this.back.write(r);
    this.ret = this.back.read(this.d);
    return end * (1 + this.reflect);
  }
}

/** Valeur lissée vers une cible (constante de temps en secondes). */
export class Smooth {
  v: number;
  private k = 1;
  constructor(v = 0) {
    this.v = v;
  }
  /** Prépare un bloc de `n` échantillons. */
  coef(tau: number, sr: number): this {
    this.k = 1 - Math.exp(-1 / Math.max(1, tau * sr));
    return this;
  }
  to(target: number): number {
    return (this.v += this.k * (target - this.v));
  }
}

export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
