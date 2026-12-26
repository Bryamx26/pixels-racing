/** Ce que les écrans voient du jeu : l'état réel de la simulation et les actions possibles. */
import type { CarDef, CarId } from '../cars';
import type { WheelFfb } from '../input/ffb';
import type { Controls } from '../input/controls';
import type { TouchControls } from '../input/touch';
import type { Vehicle } from '../physics/vehicle';
import type { CarView } from '../render/carView';
import type { LightShots } from '../render/lightShots';
import type { GameScene } from '../render/scene';
import type { Circuit } from '../track/circuit';
import type { EventId } from '../track/worlds';
import type { Hud } from './hud';
import type { Nav, ScreenId } from './nav';
import type { Settings } from './settings';
import type { LapTimer } from './telemetry';
import type { Race } from '../race/race';

export interface Game {
  settings: Settings;
  car: Vehicle;
  circuit: Circuit;
  lap: LapTimer;
  scene: GameScene;
  view: CarView;
  shots: LightShots;
  controls: Controls;
  touch: TouchControls;
  ffb: WheelFfb;
  hud: Hud;
  nav: Nav;
  /** Applique les réglages au jeu et les enregistre. */
  apply(): void;
  /** Change l'heure : lumière, reflets et phares. */
  light(): void;
  /** Nouvelle session depuis la grille ; mode libre ou contre-la-montre selon les réglages. */
  start(): Promise<void>;
  /** Course contre l'IA réglée dans `settings.race`, depuis la grille. */
  startRace(): Promise<void>;
  /** Termine la course contre l'IA : adversaires retirés, retour au jeu seul. */
  endRace(): void;
  /** Course en cours, ou null. */
  readonly race: Race | null;
  /** Reprend la session en pause, exactement là où elle en était. */
  resume(): void;
  /** Répare la voiture, en conduite comme en pause. */
  repair(): void;
  /** Une session est en attente. */
  paused(): boolean;
  /** Cherche de quel côté pousse le moteur du volant ; renvoie le résultat en clair. */
  detect(): Promise<string>;
  /** Fait pousser le moteur du volant et dit s'il répond. */
  testMotor(): Promise<string>;
  /** Voiture en jeu. */
  def: CarDef;
  /**
   * Change de voiture ou d'épreuve : la page se recharge sur le même écran, ou sur `screen`.
   * `reload` recharge même sans changement (monde modifié dans l'éditeur).
   */
  change(p: { car?: CarId; event?: EventId; reload?: boolean; screen?: ScreenId }): void;
}

/** Un écran : `show` à l'ouverture, `refresh` quand un périphérique change, `frame` à chaque image. */
export interface Screen {
  show?(): void;
  refresh?(): void;
  frame?(dt: number): void;
  hide?(): void;
}
