/**
 * Processeur audio : tourne sur le fil audio du navigateur et rend la voiture échantillon par
 * échantillon. Le jeu lui envoie la fiche du moteur, la table des surfaces, puis une image de la
 * simulation à chaque image affichée.
 */
import { CarSynth } from './dsp/carSynth';
import type { AudioFrame } from './frame';
import type { EngineProfile } from './profiles';
import type { SurfaceSound } from './surfaceSound';

declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

export type WorkletMessage =
  | { type: 'setup'; profile: EngineProfile; surfaces: SurfaceSound[] }
  | { type: 'frame'; frame: AudioFrame }
  | { type: 'silence' };

class CarProcessor extends AudioWorkletProcessor {
  private synth: CarSynth | null = null;
  private surfaces: SurfaceSound[] = [];
  private spare = new Float32Array(128);

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<WorkletMessage>) => {
      const m = e.data;
      if (m.type === 'setup') {
        this.surfaces = m.surfaces;
        this.synth = new CarSynth(sampleRate, m.profile);
        this.synth.setSurfaces(this.surfaces);
      } else if (m.type === 'frame') this.synth?.setFrame(m.frame);
    };
  }

  process(_in: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    const l = out[0], r = out[1] ?? out[0];
    if (!this.synth) return true;
    if (r === l && this.spare.length < l.length) this.spare = new Float32Array(l.length);
    this.synth.render(l, r === l ? this.spare : r, l.length);
    return true;
  }
}

registerProcessor('pixels-car', CarProcessor);
