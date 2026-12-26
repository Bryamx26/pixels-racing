/** Page des modes de jeu : course chronométrée, rallye, mode libre, circuits et éditeur de mondes. */
import { LIGHTS } from '../../render/lightShots';
import { $, $$ } from '../dom';
import type { Game, Screen } from '../game';
import { formatTime } from '../settings';

export function modesScreen(game: Game): Screen {
  $$('#modeGrid > *').forEach((e, i) => e.style.setProperty('--n', String(i)));
  const { circuit, settings, lap } = game;
  $('chrono').onclick = () => {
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
    } else game.change({ event: 'cretes', car: 'rafale', screen: 'circuits' });
  };
  // Course contre les pilotes IA : ses réglages d'abord.
  $('aiRace').onclick = () => game.nav.go('race');
  $('modesBack').onclick = () => game.nav.go('home');

  return {
    show() {
      const where = `${circuit.def.name}, ${game.def.name}`;
      $('playTrack').textContent = where;
      $('freeInfo').textContent = where;
      const r = settings.race;
      $('aiRaceInfo').textContent = r.mode === 'trial' ? `Contre-la-montre, ${r.opponents} fantômes` : `${r.opponents + 1} voitures, ${r.laps} tour${r.laps > 1 ? 's' : ''}, ${circuit.def.name}`;
      $('homeCar').textContent = game.def.name;
      $('rallyInfo').textContent = circuit.def.rally ? `${circuit.def.name}, prête` : 'Spéciale des Crêtes';
      $('homeLight').textContent = LIGHTS.find((l) => l.id === settings.ambiance)!.name;
      // Une session en pause : on peut la reprendre, et c'est ce qu'on propose en premier.
      const paused = game.paused();
      $('continue').hidden = !paused;
      $('continue').toggleAttribute('data-first', paused);
      $('chrono').toggleAttribute('data-first', !paused);
      $('continueInfo').textContent = !paused ? '' : lap.free ? 'Mode libre' : lap.running ? `Tour ${lap.n}, ${formatTime(lap.t)}` : 'Tour de lancement';
    },
  };
}
