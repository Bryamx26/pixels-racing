/**
 * Petite bibliothèque de vecteurs et de quaternions pour la physique (sans Three.js, pour
 * tourner aussi dans les tests sous Node). Unités SI : mètres, secondes, kilogrammes.
 * Monde : y vers le haut. Repère de la voiture : x vers l'avant, y vers le haut, z vers la droite.
 */
export class V3 {
  constructor(public x = 0, public y = 0, public z = 0) {}
  set(x: number, y: number, z: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
  copy(v: V3): this {
    return this.set(v.x, v.y, v.z);
  }
  clone(): V3 {
    return new V3(this.x, this.y, this.z);
  }
  add(v: V3): V3 {
    return new V3(this.x + v.x, this.y + v.y, this.z + v.z);
  }
  sub(v: V3): V3 {
    return new V3(this.x - v.x, this.y - v.y, this.z - v.z);
  }
  scale(s: number): V3 {
    return new V3(this.x * s, this.y * s, this.z * s);
  }
  /** this += v * s (en place). */
  addScaled(v: V3, s: number): this {
    this.x += v.x * s;
    this.y += v.y * s;
    this.z += v.z * s;
    return this;
  }
  /** this = a − b (en place). */
  subOf(a: V3, b: V3): this {
    return this.set(a.x - b.x, a.y - b.y, a.z - b.z);
  }
  /** this = a × b (en place). */
  crossOf(a: V3, b: V3): this {
    return this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  }
  dot(v: V3): number {
    return this.x * v.x + this.y * v.y + this.z * v.z;
  }
  cross(v: V3): V3 {
    return new V3(this.y * v.z - this.z * v.y, this.z * v.x - this.x * v.z, this.x * v.y - this.y * v.x);
  }
  length(): number {
    return Math.hypot(this.x, this.y, this.z);
  }
  normalize(): V3 {
    const l = this.length();
    return l > 1e-12 ? this.scale(1 / l) : new V3();
  }
}

export class Quat {
  constructor(public x = 0, public y = 0, public z = 0, public w = 1) {}
  clone(): Quat {
    return new Quat(this.x, this.y, this.z, this.w);
  }
  static axisAngle(ax: V3, a: number): Quat {
    const s = Math.sin(a / 2);
    const n = ax.normalize();
    return new Quat(n.x * s, n.y * s, n.z * s, Math.cos(a / 2));
  }
  mul(q: Quat): Quat {
    return new Quat(
      this.w * q.x + this.x * q.w + this.y * q.z - this.z * q.y,
      this.w * q.y - this.x * q.z + this.y * q.w + this.z * q.x,
      this.w * q.z + this.x * q.y - this.y * q.x + this.z * q.w,
      this.w * q.w - this.x * q.x - this.y * q.y - this.z * q.z,
    );
  }
  normalizeSelf(): this {
    const l = Math.hypot(this.x, this.y, this.z, this.w) || 1;
    this.x /= l;
    this.y /= l;
    this.z /= l;
    this.w /= l;
    return this;
  }
  /** Tourne un vecteur du repère local vers le monde. */
  rotate(v: V3, out = new V3()): V3 {
    return turn(this.x, this.y, this.z, this.w, v, out);
  }
  /** Tourne un vecteur du monde vers le repère local. */
  unrotate(v: V3, out = new V3()): V3 {
    return turn(-this.x, -this.y, -this.z, this.w, v, out);
  }
  /** Intègre une vitesse angulaire (monde, rad/s) pendant dt. */
  integrate(w: V3, dt: number): void {
    const { x, y, z, w: qw } = this;
    const h = 0.5 * dt;
    this.x += h * (w.x * qw + w.y * z - w.z * y);
    this.y += h * (-w.x * z + w.y * qw + w.z * x);
    this.z += h * (w.x * y - w.y * x + w.z * qw);
    this.w += h * (-w.x * x - w.y * y - w.z * z);
    this.normalizeSelf();
  }
}

/** Rotation d'un vecteur par un quaternion, sans allocation (out peut être v). */
function turn(x: number, y: number, z: number, w: number, v: V3, out: V3): V3 {
  const tx = 2 * (y * v.z - z * v.y);
  const ty = 2 * (z * v.x - x * v.z);
  const tz = 2 * (x * v.y - y * v.x);
  return out.set(v.x + w * tx + (y * tz - z * ty), v.y + w * ty + (z * tx - x * tz), v.z + w * tz + (x * ty - y * tx));
}

export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Rapproche `v` de `target` d'au plus `step`. */
export const approach = (v: number, target: number, step: number): number =>
  v < target ? Math.min(target, v + step) : Math.max(target, v - step);
export const RPM = 60 / (2 * Math.PI);
