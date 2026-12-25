/**
 * Son de la voiture, côté jeu. Toute la synthèse tourne dans un AudioWorklet (worklet.ts) : le
 * moteur, les pneus, la caisse et le mélange selon la caméra y sont calculés échantillon par
 * échantillon à partir de la physique. Aucun fichier son : rien à télécharger, rien sous licence.
 */
import workletUrl from './worklet.ts?worker&url';
import type { AudioFrame } from './frame';
import type { EngineProfile } from './profiles';
import { surfaceSounds } from './surfaceSound';
import type { WorkletMessage } from './worklet';

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private node: AudioWorkletNode | null = null;
  private meter: AnalyserNode | null = null;
  private meterBuf = new Float32Array(1024);
  volume = 0.8;

  constructor(private profile: EngineProfile) {}

  /** À appeler depuis un clic ou une touche (exigence des navigateurs). */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
    } catch {
      return;
    }
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(c.destination);
    void c.audioWorklet
      .addModule(workletUrl)
      .then(() => {
        const node = new AudioWorkletNode(c, 'pixels-car', { numberOfInputs: 0, outputChannelCount: [2] });
        node.connect(this.master);
        this.meter = c.createAnalyser();
        this.meter.fftSize = 1024;
        node.connect(this.meter);
        this.node = node;
        this.post({ type: 'setup', profile: this.profile, surfaces: surfaceSounds() });
      })
      .catch((err) => console.warn('Son indisponible :', err));
  }

  private post(m: WorkletMessage): void {
    this.node?.port.postMessage(m);
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  suspend(): void {
    void this.ctx?.suspend();
  }

  /** Niveau efficace de la sortie, avant le volume (débogage, captures). */
  level(): number {
    if (!this.meter) return 0;
    this.meter.getFloatTimeDomainData(this.meterBuf);
    let s = 0;
    for (const v of this.meterBuf) s += v * v;
    return Math.sqrt(s / this.meterBuf.length);
  }

  /** Image de la simulation, une fois par image affichée. */
  update(frame: AudioFrame): void {
    if (!this.node || this.ctx?.state !== 'running') return;
    this.post({ type: 'frame', frame });
  }
}
