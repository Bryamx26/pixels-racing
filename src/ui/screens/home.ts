/** Accueil : le menu, l'état des périphériques et le meilleur tour. */
import { isWheelPad, pads } from '../../input/controls';
import { WheelFfb } from '../../input/ffb';
import { LIGHTS } from '../../render/lightShots';
import { $, $$, num } from '../dom';
import type { Game, Screen } from '../game';
import { formatTime } from '../settings';
import { curvePath, sectorTimes, SPEED_HI, SPEED_LO } from '../telemetry';

const cleanName = (id: string) => id.replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();

export function homeScreen(game: Game, exit: () => Promise<boolean>): Screen {
  $$('#homeNav > *').forEach((e, i) => e.style.setProperty('--n', String(i)));
  const { circuit, settings, lap } = game;
  $('play').onclick = () => {
    settings.free = false;
    void game.start();
  };
  $('freeRide').onclick = () => {
    settings.free = true;
    void game.start();
  };
  $('continue').onclick = () => game.resume();
  // Mode rallye : la spéciale en Rafale R5. Sur une autre épreuve, on y passe d'abord.
  $('rallyMode').onclick = () => {
    if (circuit.def.rally) {
      settings.free = false;
      void game.start();
    } else game.change({ event: 'cretes', car: 'rafale' });
  };

  const ask = (on: boolean) => {
    $('exitAsk').hidden = !on;
    // Derrière la question, plus rien n'est atteignable au clavier ou au lecteur d'écran.
    for (const e of $$('#home > :not(#exitAsk)')) e.inert = on;
    $('exitText').textContent = 'Quitter le jeu ?';
    $('exitYes').hidden = false;
    $('exitNo').textContent = 'Rester';
    $(on ? 'exitNo' : 'exit').focus();
  };
  $('exit').onclick = () => ask(true);
  $('exitNo').onclick = () => ask(false);
  $('exitYes').onclick = async () => {
    if (await exit()) return;
    // Un navigateur ne ferme que les fenêtres ouvertes par la page : on le dit simplement.
    $('exitText').textContent = 'Tu peux fermer cet onglet.';
    $('exitYes').hidden = true;
    $('exitNo').textContent = 'Revenir au jeu';
    $('exitNo').focus();
  };
  game.nav.onBack = ((next) => (from) => {
    if (from === 'home') ask($('exitAsk').hidden);
    else next(from);
  })(game.nav.onBack);

  const [white, black] = $$<SVGPathElement>('#homeBand path');
  $$<SVGSVGElement>('#homeBand svg')[0].setAttribute('viewBox', `0 0 ${circuit.samples.length} 100`);
  const relief = circuit.samples.map((s) => s.y);
  const lo = Math.min(...relief) - 4, hi = Math.max(...relief) + 4;
  const km = `${num(circuit.length / 1000, 2)} km`;

  const refresh = () => {
    const all = pads(), wheel = settings.wheel.enabled ? all.find(isWheelPad) : undefined, pad = all.find((p) => !isWheelPad(p));
    $('chipDevice').textContent = wheel ? cleanName(wheel.id) : pad ? cleanName(pad.id) : game.touch.wanted ? 'Commandes tactiles' : 'Clavier';
    const chip = $('chipFfb');
    chip.hidden = !wheel && !game.ffb.connected;
    chip.textContent = game.ffb.connected ? 'Retour de force' : WheelFfb.supported ? 'Retour de force non connecté' : 'Sans retour de force';
    chip.className = game.ffb.connected ? 'ok' : 'off';
    $('homeWheel').textContent = wheel ? `${settings.wheel.device}°` : '';
  };

  return {
    refresh,
    show() {
      refresh();
      $('exitAsk').hidden = true;
      for (const e of $$('#home > :not(#exitAsk)')) e.inert = false;
      $('playTrack').textContent = `${circuit.def.name}, ${game.def.name}`;
      $('homeCar').textContent = game.def.name;
      $('rallyInfo').textContent = circuit.def.rally ? `${circuit.def.name}, prête` : 'Spéciale des Crêtes, Rafale R5';
      $('homeLight').textContent = LIGHTS.find((l) => l.id === settings.ambiance)!.name;
      const go = $<HTMLButtonElement>('continue');
      go.disabled = !game.paused();
      $('continueInfo').textContent = !game.paused() ? 'Aucune session' : lap.free ? 'Mode libre' : lap.running ? `Tour ${lap.n}, ${formatTime(lap.t)}` : 'Tour de lancement';
      // Meilleur tour : vitesse en noir, relief en blanc. Sans record, le relief seul.
      const best = lap.bestLap;
      black.setAttribute('d', best ? curvePath(best.speed, SPEED_LO, SPEED_HI) : curvePath(relief, lo, hi));
      white.setAttribute('d', best ? curvePath(relief, lo, hi) : '');
      const times = best ? sectorTimes(best.splits, best.t) : [];
      $$('#homeBand p span').forEach((e, i) => (e.textContent = `S${i + 1}${times[i] ? ` ${formatTime(times[i])}` : ''}`));
      $('homeBest').textContent = lap.best === null ? 'Pas encore de temps' : formatTime(lap.best);
      $('homeBest').classList.toggle('none', lap.best === null);
      $('homeBestNote').textContent = best ? `Vitesse sur un tour, ${km}` : `Relief du circuit, ${km}`;
    },
  };
}
