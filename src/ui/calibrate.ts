/**
 * Calibrage du volant : repos, volant à droite, accélérateur, frein, puis (facultatif)
 * embrayage, levier en H (1re et marche arrière), palettes et frein à main.
 */
import { isWheelPad, pads, type WheelConfig } from '../input/controls';

export function calibrate(box: HTMLElement, w: WheelConfig, done: () => void, toast: (t: string) => void): void {
  box.hidden = false;
  let rest: number[] = [];
  let restButtons: boolean[] = [];
  const steps: { text: string; optional?: boolean }[] = [
    { text: 'Lâche le volant (au centre) et les pédales, levier au point mort, puis SUIVANT.' },
    { text: "Tourne le volant d'un quart de tour vers la DROITE et garde-le, puis SUIVANT." },
    { text: "Appuie à fond sur l'ACCÉLÉRATEUR et garde-le, puis SUIVANT." },
    { text: 'Appuie à fond sur le FREIN et garde-le, puis SUIVANT.' },
    { text: "Appuie à fond sur l'EMBRAYAGE et garde-le, puis SUIVANT.", optional: true },
    { text: 'Passe la 1re au levier et garde-la, puis SUIVANT.', optional: true },
    { text: 'Passe la MARCHE ARRIÈRE (levier enfoncé, en bas à droite sur le G29) et garde-la, puis SUIVANT.', optional: true },
    { text: 'Tiens la palette du rapport + (à droite), puis SUIVANT.', optional: true },
    { text: 'Tiens la palette du rapport − (à gauche), puis SUIVANT.', optional: true },
    { text: 'Tiens le bouton qui servira de FREIN À MAIN, puis SUIVANT.', optional: true },
  ];
  let k = 0;
  const pad = () => pads().find(isWheelPad) ?? pads()[0] ?? null;
  const moved = (p: Gamepad, skip: number[], min = 0.25) => {
    let best = -1, bd = min;
    p.axes.forEach((v, i) => {
      if (skip.includes(i)) return;
      const d = Math.abs(v - (rest[i] ?? 0));
      if (d > bd) (bd = d), (best = i);
    });
    return best;
  };
  const newButton = (p: Gamepad) => p.buttons.findIndex((b, i) => (b.pressed || b.value > 0.5) && !restButtons[i]);
  const render = () => {
    const st = steps[k];
    box.innerHTML = `<p>Étape ${k + 1}/${steps.length} : ${st.text}</p><div><button data-c="next" class="small">SUIVANT</button>${st.optional ? ' <button class="small" data-c="skip">JE N\'EN AI PAS</button>' : ''}</div>`;
    box.querySelector('[data-c=next]')!.addEventListener('click', next);
    box.querySelector('[data-c=skip]')?.addEventListener('click', skip);
  };
  const finish = () => {
    w.enabled = true;
    box.innerHTML = '<p>Volant calibré ! Choisis « Manuelle » dans la boîte pour conduire au levier en H.</p>';
    done();
  };
  const skip = () => {
    if (k === 4) w.clutchAxis = -1;
    if (k === 5) w.gearButtons = [-1, -1, -1, -1, -1, -1, -1];
    if (k === 6) w.gearButtons[6] = -1;
    if (k === 7) w.shiftUpButton = -1;
    if (k === 8) w.shiftDownButton = -1;
    if (k === 9) w.handbrakeButton = -1;
    k += k === 5 ? 2 : 1;
    if (k >= steps.length) return finish();
    render();
  };
  const next = () => {
    const p = pad();
    if (!p) {
      box.innerHTML = '<p>Aucun volant détecté : branche-le, appuie sur une pédale, puis recommence.</p>';
      return;
    }
    if (k === 0) {
      rest = [...p.axes];
      restButtons = p.buttons.map((b) => b.pressed || b.value > 0.5);
    }
    if (k === 1) {
      const i = moved(p, [], 0.08);
      if (i < 0) return toast('Tourne le volant plus franchement.');
      w.steerAxis = i;
      w.steerCenter = rest[i];
      w.steerSign = p.axes[i] > rest[i] ? 1 : -1;
    }
    if (k === 2 || k === 3 || k === 4) {
      const i = moved(p, [w.steerAxis, ...(k > 2 ? [w.gasAxis] : []), ...(k > 3 ? [w.brakeAxis] : [])]);
      if (i < 0) return toast('Pédale non détectée : appuie à fond.');
      if (k === 2) (w.gasAxis = i), (w.gasRest = rest[i]);
      if (k === 3) (w.brakeAxis = i), (w.brakeRest = rest[i]);
      if (k === 4) (w.clutchAxis = i), (w.clutchRest = rest[i]);
    }
    if (k === 5 || k === 6) {
      const b = newButton(p);
      if (b < 0) return toast('Rapport non détecté.');
      if (k === 5) {
        // Sur les leviers Logitech, les rapports suivent : 1re, 2e… 6e puis la marche arrière.
        w.gearButtons = [0, 1, 2, 3, 4, 5, 6].map((j) => b + j);
      } else w.gearButtons[6] = b;
    }
    if (k >= 7) {
      const b = newButton(p);
      if (b < 0) return toast('Bouton non détecté.');
      if (k === 7) w.shiftUpButton = b;
      if (k === 8) w.shiftDownButton = b;
      if (k === 9) w.handbrakeButton = b;
    }
    k++;
    if (k >= steps.length) return finish();
    render();
  };
  render();
}
