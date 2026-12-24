/**
 * Sons synthétisés (aucun fichier) : V8 biturbo (fréquence d'allumage = régime / 60 × 4),
 * sifflement du turbo, crissement des pneus, vent, vibreurs, graviers, chocs et craquement
 * de boîte. Tout suit la simulation à chaque image.
 */
export interface SoundFrame {
  rpm: number;
  /** Charge moteur 0..1 (gaz réellement donnés). */
  load: number;
  boost: number;
  running: boolean;
  speed: number;
  /** Glisse des pneus (m/s), surface rugueuse 0..1, vibreur. */
  slide: number;
  rough: number;
  kerb: boolean;
  /** Frottement de tôle (N), choc (0..1), boîte qui craque. */
  scrape: number;
  impact: number;
  grind: boolean;
  limiter: boolean;
}

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private eng!: { oscs: OscillatorNode[]; gains: GainNode[]; filter: BiquadFilterNode; gain: GainNode };
  private turbo!: { osc: OscillatorNode; gain: GainNode };
  private noiseBuf!: AudioBuffer;
  private tyre!: { gain: GainNode; filter: BiquadFilterNode };
  private wind!: { gain: GainNode; filter: BiquadFilterNode };
  private rumble!: { gain: GainNode; filter: BiquadFilterNode };
  private scrapeN!: { gain: GainNode; filter: BiquadFilterNode };
  private grindN!: { gain: GainNode };
  volume = 0.8;

  /** À appeler depuis un clic ou une touche (exigence des navigateurs). */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
    } catch {
      return;
    }
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = this.volume;
    const comp = c.createDynamicsCompressor();
    this.master.connect(comp).connect(c.destination);

    // Moteur : fondamentale d'allumage + demi-ordre (le grondement du V8) + harmoniques.
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 2.5;
    const shaper = c.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1;
      curve[i] = Math.tanh(x * 2.2);
    }
    shaper.curve = curve;
    const gain = c.createGain();
    gain.gain.value = 0;
    const oscs: OscillatorNode[] = [];
    const gains: GainNode[] = [];
    const parts: [OscillatorType, number][] = [['sawtooth', 0.5], ['square', 0.35], ['sawtooth', 0.22], ['triangle', 0.3], ['sawtooth', 0.08]];
    for (const [type, g] of parts) {
      const o = c.createOscillator();
      o.type = type;
      const gg = c.createGain();
      gg.gain.value = g;
      o.connect(gg).connect(shaper);
      o.start();
      oscs.push(o);
      gains.push(gg);
    }
    shaper.connect(filter).connect(gain).connect(this.master);
    this.eng = { oscs, gains, filter, gain };

    const tOsc = c.createOscillator();
    tOsc.type = 'sine';
    const tGain = c.createGain();
    tGain.gain.value = 0;
    tOsc.connect(tGain).connect(this.master);
    tOsc.start();
    this.turbo = { osc: tOsc, gain: tGain };

    // Bruits filtrés.
    this.noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = (type: BiquadFilterType, freq: number, q: number) => {
      const src = c.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = c.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master);
      src.start();
      return { gain: g, filter: f };
    };
    this.tyre = noise('bandpass', 1100, 6);
    this.wind = noise('lowpass', 500, 0.5);
    this.rumble = noise('lowpass', 120, 4);
    this.scrapeN = noise('bandpass', 2400, 1.5);
    this.grindN = noise('highpass', 3000, 2);
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx) this.master.gain.value = v;
  }

  suspend(): void {
    void this.ctx?.suspend();
  }

  private bang(power: number): void {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 300 + power * 1500;
    const g = c.createGain();
    const t = c.currentTime;
    g.gain.setValueAtTime(Math.min(1.2, power * 1.5), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25 + power * 0.4);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 0.8);
  }

  update(f: SoundFrame): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const t = c.currentTime;
    const k = 0.05;
    const fire = (Math.max(f.rpm, 0) / 60) * 4;
    const mult = [1, 0.5, 2, 1.5, 3];
    this.eng.oscs.forEach((o, i) => o.frequency.setTargetAtTime(Math.max(1, fire * mult[i] * (1 + (Math.random() - 0.5) * 0.01)), t, 0.012));
    const on = f.running && f.rpm > 200 ? 1 : 0;
    const load = 0.35 + 0.65 * f.load;
    // Rupteur : coupures audibles.
    const cut = f.limiter && Math.random() < 0.5 ? 0.35 : 1;
    this.eng.gain.gain.setTargetAtTime(on * (0.12 + 0.2 * load) * cut, t, k);
    this.eng.filter.frequency.setTargetAtTime(300 + f.rpm * (0.18 + 0.32 * f.load), t, k);
    this.turbo.osc.frequency.setTargetAtTime(2500 + f.boost * 5500, t, 0.1);
    this.turbo.gain.gain.setTargetAtTime(on * Math.max(0, f.boost - 0.7) * 0.05 * f.load, t, 0.1);
    this.tyre.gain.gain.setTargetAtTime(Math.min(0.5, f.slide * 0.05) * (f.rough > 0.3 ? 0.2 : 1), t, k);
    this.tyre.filter.frequency.setTargetAtTime(900 + Math.min(f.slide, 10) * 60, t, k);
    this.wind.gain.gain.setTargetAtTime(Math.min(0.35, (f.speed / 80) ** 2 * 0.35), t, 0.2);
    this.wind.filter.frequency.setTargetAtTime(300 + f.speed * 12, t, 0.2);
    this.rumble.gain.gain.setTargetAtTime((f.kerb ? 0.6 : 0) + f.rough * 0.25 * Math.min(1, f.speed / 10), t, 0.03);
    this.scrapeN.gain.gain.setTargetAtTime(Math.min(0.5, f.scrape / 30000) * Math.min(1, f.speed / 3), t, 0.03);
    this.grindN.gain.gain.setTargetAtTime(f.grind ? 0.25 : 0, t, 0.02);
    if (f.impact > 0.04) this.bang(f.impact);
  }
}
