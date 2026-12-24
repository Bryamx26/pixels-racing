/** Tableau de bord : compte-tours, rapport, vitesse, pédales, chronos, dégâts, carte. */
import type { Vehicle } from '../physics/vehicle';
import { zoneDamage } from '../physics/softbody';
import type { Circuit } from '../track/circuit';
import { formatTime } from './settings';

const $ = (id: string) => document.getElementById(id)!;

export class Hud {
  private root = $('hud');
  private leds = [...$('leds').querySelectorAll('i')];
  private map = ($('map') as HTMLCanvasElement).getContext('2d')!;
  private mapBg: ImageData | null = null;
  private mapT = { s: 1, ox: 0, oz: 0 };
  private flagsHtml = '';
  private toastTimer = 0;
  private camTimer = 0;

  constructor(private circuit: Circuit) {
    this.leds.forEach((l, i) => l.classList.add(i < 4 ? 'g' : i < 7 ? 'y' : 'r'));
    this.drawMap();
  }

  show(on: boolean): void {
    this.root.hidden = !on;
  }

  toggleMin(): void {
    this.root.classList.toggle('min');
  }

  toast(text: string, s = 2): void {
    const el = $('toast');
    el.textContent = text;
    el.classList.add('show');
    this.toastTimer = s;
  }

  camera(name: string): void {
    const el = $('camName');
    el.textContent = name;
    el.classList.add('show');
    this.camTimer = 1.5;
  }

  private drawMap(): void {
    const c = this.map.canvas;
    const S = this.circuit.samples;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const s of S) {
      x0 = Math.min(x0, s.x);
      x1 = Math.max(x1, s.x);
      z0 = Math.min(z0, s.z);
      z1 = Math.max(z1, s.z);
    }
    const sc = Math.min((c.width - 20) / (x1 - x0), (c.height - 20) / (z1 - z0));
    this.mapT = { s: sc, ox: (c.width - (x1 - x0) * sc) / 2 - x0 * sc, oz: (c.height - (z1 - z0) * sc) / 2 - z0 * sc };
    const g = this.map;
    g.clearRect(0, 0, c.width, c.height);
    g.lineJoin = 'round';
    for (const [w, col] of [[7, '#0008'], [4, '#d9dee8']] as const) {
      g.lineWidth = w;
      g.strokeStyle = col;
      g.beginPath();
      S.forEach((s, i) => (i ? g.lineTo(...this.mp(s.x, s.z)) : g.moveTo(...this.mp(s.x, s.z))));
      g.closePath();
      g.stroke();
    }
    const [sx, sz] = this.mp(S[0].x, S[0].z);
    g.fillStyle = '#ffd23d';
    g.fillRect(sx - 2, sz - 6, 4, 12);
    this.mapBg = g.getImageData(0, 0, c.width, c.height);
  }

  private mp(x: number, z: number): [number, number] {
    return [x * this.mapT.s + this.mapT.ox, z * this.mapT.s + this.mapT.oz];
  }

  update(dt: number, car: Vehicle, lap: { n: number; cur: number; last: number | null; best: number | null; delta: number | null }, input: { throttle: number; brake: number; clutch: number; steer: number; ffb: number; clip: number }): void {
    const e = car.engine;
    const spec = car.spec.engine;
    const rpm = e.rpm;
    $('speed').textContent = String(Math.round(Math.abs(car.speed) * 3.6));
    $('gear').textContent = car.gear < 0 ? 'R' : car.gear === 0 ? 'N' : String(car.gear);
    $('rpm').textContent = String(Math.round(rpm / 10) * 10);
    $('boost').textContent = Math.max(0, (e.boost - spec.turboBase) * 2.2).toFixed(1);
    ($('rpmBar') as HTMLElement).style.width = `${Math.min(100, (rpm / 7600) * 100)}%`;
    // Témoins de passage : s'allument de 5000 tr/min au rupteur.
    const lit = Math.round(((rpm - 5000) / (spec.redline - 5000)) * this.leds.length);
    this.leds.forEach((l, i) => l.classList.toggle('on', i < lit));
    $('leds').classList.toggle('flash', rpm > spec.redline - 100 && Math.floor(performance.now() / 80) % 2 === 0);
    const a = car.assists;
    $('gbMode').textContent = a.gearbox === 'auto' ? 'AUTO' : a.gearbox === 'sequential' ? 'SÉQUENTIELLE' : 'MANUELLE';
    const flags: string[] = [];
    if (a.abs) flags.push(`<span class="${car.wheels.some((w) => w.brakeTorque > 0 && w.kappa < -0.11) ? 'on' : ''}">ABS</span>`);
    if (a.tcs) flags.push(`<span class="${car.throttleOut < car.engine.torque && car.wheels.some((w) => w.kappa > 0.12) ? 'on' : ''}">TCS</span>`);
    flags.push(`<span>${a.drive === 'AWD' ? '4×4' : 'PROP.'}</span>`);
    if (!e.running) flags.push('<span class="warn">MOTEUR CALÉ · I / ENTRÉE</span>');
    if (car.grinding) flags.push('<span class="warn">DÉBRAYE !</span>');
    if (car.engineDamage > 0.05) flags.push(`<span class="warn">MOTEUR ${Math.round(100 - car.engineDamage * 60)} %</span>`);
    const html = flags.join('');
    if (html !== this.flagsHtml) $('flags').innerHTML = this.flagsHtml = html;
    ($('pGas') as HTMLElement).style.height = `${input.throttle * 100}%`;
    ($('pBrake') as HTMLElement).style.height = `${input.brake * 100}%`;
    ($('pClutch') as HTMLElement).style.height = `${input.clutch * 100}%`;
    const bar = $('ffbBar');
    bar.style.width = `${Math.abs(input.ffb) * 50}%`;
    bar.style.transform = input.ffb < 0 ? 'translateX(-100%)' : '';
    const info = bar.parentElement!.parentElement!;
    info.classList.toggle('clip', input.clip > 0.15);
    $('ffbText').textContent = input.clip > 0.15 ? 'FORCE SATURÉE : BAISSE-LA' : `FORCE ${Math.round(Math.abs(input.ffb) * 100)} %`;
    ($('steerDot') as HTMLElement).style.left = `${67 + input.steer * 67}px`;
    $('lapNo').textContent = String(lap.n);
    $('lapCur').textContent = formatTime(lap.cur);
    $('lapLast').textContent = formatTime(lap.last);
    $('lapBest').textContent = formatTime(lap.best);
    const d = $('delta');
    if (lap.delta === null) d.textContent = '';
    else {
      d.textContent = `${lap.delta > 0 ? '+' : '−'}${Math.abs(lap.delta).toFixed(2)}`;
      d.className = lap.delta > 0 ? 'bad' : 'good';
    }
    // Dégâts par zone : vert → rouge.
    const zones: [string, number][] = [
      ['dmgFront', zoneDamage(car.nodes, 'front') / 0.4],
      ['dmgRear', zoneDamage(car.nodes, 'rear') / 0.35],
      ['dmgRoof', zoneDamage(car.nodes, 'roof') / 0.25],
    ];
    const side = (s: number) => car.nodes.filter((n) => n.zone === 'side' && Math.sign(n.z0) === s).reduce((m, n) => Math.max(m, Math.hypot(n.dx, n.dy, n.dz)), 0) / 0.2;
    zones.push(['dmgLeft', side(-1)], ['dmgRight', side(1)]);
    for (const [id, v] of zones) {
      const k = Math.min(1, v);
      ($(id) as unknown as SVGRectElement).style.fill = `hsla(${120 - k * 120},85%,50%,${0.35 + k * 0.5})`;
    }
    // Carte.
    if (this.mapBg) {
      this.map.putImageData(this.mapBg, 0, 0);
      const [x, z] = this.mp(car.pos.x, car.pos.z);
      this.map.fillStyle = '#2f7bff';
      this.map.strokeStyle = '#fff';
      this.map.lineWidth = 2;
      this.map.beginPath();
      this.map.arc(x, z, 5, 0, Math.PI * 2);
      this.map.fill();
      this.map.stroke();
    }
    if (this.toastTimer > 0 && (this.toastTimer -= dt) <= 0) $('toast').classList.remove('show');
    if (this.camTimer > 0 && (this.camTimer -= dt) <= 0) $('camName').classList.remove('show');
  }
}
