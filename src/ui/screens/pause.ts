/** Pause : reprendre, et l'état exact du tour et de la voiture. */
import { carDamage, silhouette } from '../damage';
import { $, $$, num } from '../dom';
import type { Game, Screen } from '../game';
import { formatTime } from '../settings';
import { curvePath, level, sectorTimes, SPEED_HI, SPEED_LO } from '../telemetry';

export function pauseScreen(game: Game, restart: () => void, leave: () => void): Screen {
  $$('#pause .list > *').forEach((e, i) => e.style.setProperty('--n', String(i)));
  $('resume').onclick = () => game.resume();
  $('repair').onclick = () => {
    game.repair();
    screen.show!();
  };
  $('restart').onclick = restart;
  $('quit').onclick = leave;
  const paint = silhouette($<SVGSVGElement>('pShape'));
  const [white, black] = $$<SVGPathElement>('#pauseBand path');
  const N = game.circuit.samples.length;
  $$<SVGSVGElement>('#pauseBand svg')[0].setAttribute('viewBox', `0 0 ${N} 100`);

  const screen: Screen = {
    show() {
      const { lap, car } = game, a = car.assists;
      $('pauseLap').hidden = $('pauseBand').hidden = lap.free;
      $('pLap').textContent = lap.running ? `TOUR ${lap.n} EN COURS${lap.invalid ? ', NON COMPTÉ' : ''}` : 'TOUR DE LANCEMENT';
      $('pTime').textContent = formatTime(lap.t);
      const now = sectorTimes(lap.splits, null), best = lap.bestLap ? sectorTimes(lap.bestLap.splits, lap.bestLap.t) : [null, null, null];
      const running = lap.t - (lap.splits[lap.splits.length - 1] ?? 0);
      $('pSectors').innerHTML = best
        .map((b, i) => {
          const live = lap.running && i === lap.splits.length;
          const t = now[i], d = t !== null && b !== null ? t - b : null;
          return `<tr><th scope="row">S${i + 1}</th><td class="${live ? 'now' : ''}">${live ? formatTime(running) : t === null ? '' : formatTime(t)}</td><td>${formatTime(b)}</td><td>${d === null ? '' : `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(3)}`}</td></tr>`;
        })
        .join('');

      // Vitesse point par point jusqu'à la voiture, et le meilleur tour en entier.
      let d = '', top = 0, end = 0;
      for (let i = 0; i < N; i += 3) {
        const v = lap.speed[i];
        if (isNaN(v)) continue;
        d += `${d ? 'L' : 'M'}${i} ${level(v, SPEED_LO, SPEED_HI).toFixed(1)}`;
        top = Math.max(top, v);
        end = i;
      }
      black.setAttribute('d', d);
      white.setAttribute('d', lap.bestLap ? curvePath(lap.bestLap.speed, SPEED_LO, SPEED_HI) : '');
      $('pauseHead').hidden = !d;
      $('pauseHead').style.left = `${(end / N) * 100}%`;
      $('pBest').hidden = lap.best === null;
      $('pBest').textContent = `Meilleur tour, ${formatTime(lap.best)}`;
      $('pTop').textContent = top ? `Pointe à ${Math.round(top)} km/h` : 'La courbe commence sur la ligne de départ';

      paint(carDamage(car));
      $('pHealth').textContent = num(100 - car.engineDamage * 60);
      $('pGearbox').textContent = a.gearbox === 'auto' ? 'Automatique' : a.gearbox === 'sequential' ? 'Séquentielle' : 'Levier en H';
      $('pDrive').textContent = a.drive === 'AWD' ? '4 × 4' : 'Propulsion';
      $('pAbs').textContent = a.abs ? 'ABS actif' : 'Sans ABS';
      $('pTcs').textContent = a.tcs ? 'Antipatinage' : 'Sans antipatinage';
    },
  };
  return screen;
}
