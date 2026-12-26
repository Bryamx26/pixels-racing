/**
 * Paramètres. Chaque réglage agit aussitôt et s'enregistre. À droite, la vraie réponse du jeu,
 * tracée avec les mêmes fonctions que la simulation.
 */
import { DEFAULT_PEDALS, G29_DEFAULT, shapePedal, type PedalTuning } from '../../input/controls';
import { WheelFfb } from '../../input/ffb';
import { dampingTorque, frictionTorque } from '../../input/ffbEffects';
import { DEFAULT_TUNING, FULL_NM, sensitive, softClip, type FfbTuning } from '../../input/ffbSignal';
import { shape, TOUCH_DEFAULT } from '../../input/touch';
import { DEFAULT_ASSISTS } from '../../physics/vehicle';
import { applyEffects, defaultEffects, EFFECTS, setEffect } from '../../render/effects';
import { LIGHTS } from '../../render/lightShots';
import { $, $$, html, num } from '../dom';
import type { Game, Screen } from '../game';
import { defaultSettings } from '../settings';
import { applyTheme, colorIn, OPACITY, themeOf, THEMES, type ThemeId } from '../themes';

type Value = string | boolean | number;
interface Range { label: string; hint?: string; min: number; max: number; step: number; unit: string; get(): number; set(v: number): void; text?(v: number): string }
interface Choice { label: string; hint?: string; opts: [string, Value][]; get(): Value; set(v: Value): void }
interface Colors { label: string; colors: true }
type Row = Range | Choice | Colors;
interface Act { label: string; run(): void | Promise<void> }
interface Curve { text: string; f(x: number): number; x0: string; x1: string; /** Partie mise en avant (0..1). */ hot(): number }
interface Group { name: string; rows: Row[]; reset(): void; curve?(): Curve; text?(): string; /** Aperçu des panneaux sur la piste. */ demo?: boolean; acts?(): Act[] }

/** Aides de typage : un curseur, un choix. */
const range = (r: Range): Row => r;
const choice = (r: Choice): Row => r;
const YES: [string, Value][] = [['Oui', true], ['Non', false]];

export function settingsScreen(game: Game, calibrate: () => void, tilt: () => Promise<string>): Screen {
  const { settings: s, car, scene } = game;
  const pct = (label: string, get: () => number, set: (v: number) => void, max = 100, step = 5, hint?: string, min = 0): Range => ({ label, hint, min, max, step, unit: '%', get: () => Math.round(get() * 100), set: (v) => set(v / 100) });
  const ff = (k: Exclude<keyof FfbTuning, 'autoGain'>, label: string, max = 100, step = 5, hint?: string, min = 0) => pct(label, () => s.ffb[k], (v) => (s.ffb[k] = v), max, step, hint, min);
  const dead = (k: keyof PedalTuning, label: string) => pct(label, () => s.pedals[k], (v) => (s.pedals[k] = v), 20, 1);
  const pick = <T extends object, K extends keyof T>(o: T, k: K, label: string, opts: [string, Value][], hint?: string): Choice => ({ label, hint, opts, get: () => o[k] as Value, set: (v) => void ((o as Record<K, Value>)[k] = v) });
  let note = '';

  const groups: Group[] = [
    {
      name: 'Direction',
      rows: [
        pct('Sensibilité', () => s.sensitivity, (v) => (s.sensitivity = v), 150, 5, '100 % : calé 1:1 sur la voiture', 50),
        range({ label: 'Rotation du volant', hint: 'Butée à butée', min: 180, max: 1080, step: 10, unit: '°', get: () => s.wheel.device, set: (v) => (s.wheel.device = v) }),
        pct('Retour automatique', () => s.assists.autoCenter, (v) => (s.assists.autoCenter = v), 100, 5, '0 % : seuls les pneus le ramènent'),
        pct('Assistance de direction', () => s.assists.steerAssist, (v) => (s.assists.steerAssist = v), 100, 5, 'Plus haut : volant plus léger'),
        pick(s.wheel, 'enabled', 'Utiliser le volant', YES),
      ],
      reset() {
        s.sensitivity = 1;
        s.wheel.device = G29_DEFAULT.device;
        s.wheel.enabled = true;
        s.assists.autoCenter = DEFAULT_ASSISTS.autoCenter;
        s.assists.steerAssist = DEFAULT_ASSISTS.steerAssist;
      },
      curve() {
        const lock = car.spec.steering.lockDeg / 2, max = (car.spec.steering.maxAngle * 180) / Math.PI, half = (game.controls.hardwareRange ?? s.wheel.device) / 2;
        return {
          text: `Réponse linéaire : 1° au volant braque les roues de ${num((max / lock) * s.sensitivity, 3)}°.`,
          f: (x) => Math.min(1, ((x * half) / lock) * s.sensitivity),
          x0: '0°',
          x1: `${Math.round(half)}° au volant`,
          hot: () => (game.controls.usingWheel ? Math.abs(game.controls.wheelDeg) / half : 0),
        };
      },
      acts: () => [{ label: 'Calibrer le volant', run: calibrate }],
    },
    {
      name: 'Retour de force',
      rows: [
        ff('strength', 'Gain global', 150),
        ff('sensitivity', 'Sensibilité', 100, 5, 'Relève les petites forces'),
        ff('detail', 'Détails de la route', 300, 10, '100 % : tels que simulés'),
        ff('smoothing', 'Lissage'),
        ff('parkingCut', "Allègement à l'arrêt"),
        ff('maxForce', 'Force maximale', 100, 5, 'Limite de sécurité', 10),
        ff('guard', 'Protection des chocs', 100, 5, 'Plus haut : plus doux'),
        pick(s.ffb, 'autoGain', 'Anti-saturation', YES, 'Baisse le gain si ça sature'),
        ff('minForce', 'Compensation du jeu', 10, 1),
        pick(s, 'ffbInvert', 'Inverser le sens', YES),
      ],
      reset() {
        const { damping, friction, grain } = s.ffb;
        Object.assign(s.ffb, DEFAULT_TUNING, { damping, friction, grain });
        s.ffbInvert = false;
      },
      curve: () => ({
        text: note || (!WheelFfb.supported ? 'Le retour de force demande Chrome ou Edge sur ordinateur.' : game.ffb.problem ? game.ffb.problem : game.ffb.connected ? `Connecté : ${game.ffb.name} (mode ${game.ffb.mode}, ${num(game.ffb.sent)} ordres reçus, ${num(game.ffb.failed)} refusés).` : 'Non connecté. Le volant marche sans, mais il est bien meilleur avec.'),
        f: (x) => Math.min(s.ffb.maxForce, softClip(sensitive((x * 12) / FULL_NM, s.ffb.sensitivity) * s.ffb.strength)),
        x0: '0 N·m',
        x1: '12 N·m au volant de la voiture',
        // Au-delà, la force est comprimée au lieu d'être coupée net.
        hot: () => kneeAt(s.ffb.strength, s.ffb.sensitivity),
      }),
      acts: () => [
        {
          label: game.ffb.connected ? 'Reconnecter le volant' : 'Connecter le retour de force',
          async run() {
            note = (await game.ffb.connect()) ?? '';
            aside();
          },
        },
        {
          label: 'Tester le moteur',
          async run() {
            note = 'Tiens le volant sans forcer : il doit pousser à droite, puis à gauche.';
            aside();
            note = await game.testMotor();
            aside();
          },
        },
        {
          label: 'Détecter le sens, volant lâché',
          async run() {
            note = 'Lâche le volant une seconde : il va bouger un peu.';
            aside();
            note = await game.detect();
            render();
          },
        },
      ],
    },
    {
      name: 'Effets ajoutés',
      rows: [
        ff('damping', 'Amortissement', 100, 5, 'Freine le volant, évite les oscillations'),
        ff('friction', 'Friction', 100, 5, 'Résistance constante'),
        pct('Force de centrage', () => s.assists.autoCenter, (v) => (s.assists.autoCenter = v), 100, 5, '0 % : seuls les pneus le ramènent'),
        ff('grain', 'Grain des surfaces', 100, 5, '0 % : seules les vraies bosses'),
        pick(s, 'showForces', 'Voir les forces en conduite', YES, "D'où vient ce que tu sens"),
      ],
      reset() {
        const { damping, friction, grain } = DEFAULT_TUNING;
        Object.assign(s.ffb, { damping, friction, grain });
        s.assists.autoCenter = DEFAULT_ASSISTS.autoCenter;
        s.showForces = false;
      },
      curve: () => ({
        text: 'Ces effets ne viennent pas de la voiture : ils s’ajoutent au couple physique. À 0 %, ils ne font rien.',
        // Freinage ajouté selon la vitesse du volant, à 100 km/h.
        f: (x) => Math.min(1, -(dampingTorque(x * 10, 28, s.ffb.damping) + frictionTorque(x * 10, s.ffb.friction)) / 22),
        x0: 'Volant immobile',
        x1: 'Résistance, volant tourné vite',
        hot: () => (game.controls.usingWheel ? Math.abs(game.controls.wheelVel) / 573 : 0),
      }),
    },
    {
      name: 'Aides et boîte',
      rows: [
        pick(s.assists, 'gearbox', 'Boîte de vitesses', [['Automatique', 'auto'], ['Palettes', 'sequential'], ['Levier en H', 'manual']]),
        pick(s.assists, 'autoClutch', 'Embrayage automatique', YES, 'Non : tu peux caler'),
        pick(s.assists, 'abs', 'ABS', YES, 'Évite le blocage des roues'),
        pick(s.assists, 'tcs', 'Antipatinage', YES, 'Coupe les gaz si ça patine'),
        pick(s.assists, 'drive', 'Transmission', [['4 roues motrices', 'AWD'], ['Propulsion', 'RWD']]),
      ],
      reset() {
        const { gearbox, autoClutch, abs, tcs, drive } = DEFAULT_ASSISTS;
        Object.assign(s.assists, { gearbox, autoClutch, abs, tcs, drive });
      },
      text: () => 'Répartition du couple moteur entre les essieux.',
    },
    {
      name: 'Pédales',
      rows: [
        dead('gasDead', "Zone morte de l'accélérateur"),
        dead('brakeDead', 'Zone morte du frein'),
        pct('Progressivité du frein', () => s.pedals.brakeGamma, (v) => (s.pedals.brakeGamma = v), 200, 10, 'Plus haut : plus doux au début', 50),
        dead('clutchDead', "Zone morte de l'embrayage"),
      ],
      reset: () => void Object.assign(s.pedals, DEFAULT_PEDALS),
      curve: () => ({
        text: 'Freinage obtenu selon la course de la pédale.',
        f: (x) => shapePedal(x, s.pedals.brakeDead, s.pedals.brakeGamma),
        x0: '0 %',
        x1: '100 % de la course',
        hot: () => game.controls.rawBrake,
      }),
      acts: () => [{ label: 'Calibrer les pédales', run: calibrate }],
    },
    {
      name: 'Écran tactile',
      rows: [
        pick(s.touch, 'show', "Commandes à l'écran", [['Automatique', 'auto'], ['Toujours', 'on'], ['Jamais', 'off']]),
        choice({
          label: 'Direction',
          opts: [['Volant', 'wheel'], ['Flèches', 'arrows'], ['Inclinaison', 'tilt']],
          get: () => s.touch.steer,
          set(v) {
            s.touch.steer = v as typeof s.touch.steer;
            note = '';
            if (v === 'tilt') void tilt().then((t) => ((note = t), aside()));
          },
        }),
        range({ label: 'Angle pour braquer à fond', min: 80, max: 270, step: 10, unit: '°', get: () => s.touch.lock, set: (v) => (s.touch.lock = v), text: (v) => `${s.touch.steer === 'tilt' ? Math.round(v / 4) : v}°` }),
      ],
      reset: () => void Object.assign(s.touch, TOUCH_DEFAULT),
      curve: () => ({
        text: note || 'Précis autour du centre, rapide vers la butée.',
        f: shape,
        x0: '0°',
        x1: s.touch.steer === 'tilt' ? `${Math.round(s.touch.lock / 4)}° d'inclinaison` : `${s.touch.lock}° au doigt`,
        hot: () => 0,
      }),
    },
    {
      name: 'Image et son',
      rows: [
        choice({ ...pick(s, 'quality', 'Qualité graphique', [['Basse', 'low'], ['Moyenne', 'medium'], ['Haute', 'high'], ['Ultra', 'ultra']]), set: (v) => ((s.quality = v as typeof s.quality), scene.setQuality(s.quality)) }),
        choice({ ...pick(s, 'ambiance', 'Lumière', [['Matin', 'morning'], ['Après-midi', 'afternoon'], ['Coucher', 'sunset'], ['Nuit', 'dusk']]), set: (v) => ((s.ambiance = v as typeof s.ambiance), game.light()) }),
        range({ label: 'Champ de vision cockpit', min: 40, max: 90, step: 1, unit: '°', get: () => s.fov, set: (v) => (s.fov = v) }),
        range({ label: 'Résolution', min: 50, max: 100, step: 5, unit: '%', get: () => s.resolution, set: (v) => ((s.resolution = v), (scene.options.resolution = v / 100), scene.resize()) }),
        range({ label: 'Volume', min: 0, max: 100, step: 5, unit: '%', get: () => s.volume, set: (v) => (s.volume = v) }),
        range({ label: 'Limite de vitesse affichée', min: 20, max: 300, step: 10, unit: 'km/h', get: () => s.speedLimit || 20, set: (v) => (s.speedLimit = v <= 20 ? 0 : v), text: (v) => (v <= 20 ? 'Aucune' : String(v)) }),
      ],
      reset() {
        const d = defaultSettings();
        Object.assign(s, { quality: d.quality, ambiance: d.ambiance, fov: d.fov, resolution: d.resolution, volume: d.volume, speedLimit: d.speedLimit });
        scene.options.resolution = d.resolution / 100;
        scene.setQuality(s.quality);
        game.light();
      },
      text: () => LIGHTS.find((l) => l.id === s.ambiance)!.name,
    },
    {
      name: 'Effets visuels',
      rows: EFFECTS.map((e) => choice({ label: e.name, hint: e.hint, opts: YES, get: () => s.effects[e.id], set: (v) => ((s.effects[e.id] = v as boolean), setEffect(scene, e.id, v as boolean)) })),
      reset() {
        s.effects = defaultEffects();
        applyEffects(scene, s.effects);
      },
      text: () => 'Chaque effet se coupe en pleine course. La conduite ne change pas.',
    },
    {
      name: 'Personnalisation',
      rows: [
        { label: "Couleur de l'interface", colors: true },
        range({ label: 'Opacité des panneaux', hint: 'En piste ; plus bas : on voit mieux la route', min: OPACITY.min, max: OPACITY.max, step: 5, unit: '%', get: () => s.opacity, set: (v) => ((s.opacity = v), applyTheme(s.theme, v)) }),
      ],
      reset() {
        const d = defaultSettings();
        Object.assign(s, { theme: d.theme, opacity: d.opacity });
        applyTheme(s.theme, s.opacity);
      },
      demo: true,
      text: () => 'Aperçu en piste. Les textes restent toujours pleins.',
    },
  ];

  // --- Page ---
  let tab = 0;
  const tabs = groups.map((g, i) => {
    const b = html<HTMLButtonElement>('<button role="tab"></button>');
    b.textContent = g.name;
    b.onclick = () => {
      tab = i;
      note = '';
      render();
    };
    b.id = `setTab${i}`;
    b.setAttribute('aria-controls', 'setRows');
    $$('#setTabs [role=tablist]')[0].append(b);
    return b;
  });
  const reset = html<HTMLButtonElement>('<button class="reset">Valeurs d’origine de cette page</button>');
  reset.onclick = () => {
    groups[tab].reset();
    game.apply();
    render();
  };
  $('setTabs').append(reset);

  const changed = () => {
    game.apply();
    aside();
  };

  /** Une pastille par couleur ; le choix s'applique aussitôt partout. */
  function colors(label: string): HTMLElement {
    const el = html('<div class="row pick"><span></span><div class="swatches" role="group"></div></div>'), box = el.lastElementChild as HTMLElement;
    const name = document.createElement('span'), chosen = document.createElement('span');
    name.textContent = label;
    el.firstElementChild!.append(name, chosen);
    box.ariaLabel = label;
    const all = THEMES.map((t) => {
      const b = document.createElement('button');
      b.textContent = t.name;
      b.style.setProperty('--c', colorIn('#c2a5fb', t));
      b.onclick = () => {
        s.theme = t.id as ThemeId;
        applyTheme(s.theme, s.opacity);
        sync();
        changed();
      };
      box.append(b);
      return b;
    });
    const sync = () => {
      chosen.textContent = themeOf(s.theme).name;
      all.forEach((b, i) => (b.ariaPressed = String(THEMES[i].id === s.theme)));
    };
    sync();
    return el;
  }

  function row(r: Row, i: number): HTMLElement {
    if ('colors' in r) return colors(r.label);
    const el = html('<div class="row"><span></span></div>');
    const name = el.firstElementChild as HTMLElement;
    name.textContent = r.label;
    if (r.hint) {
      const h = document.createElement('small');
      h.id = `hint${i}`;
      h.textContent = r.hint;
      name.append(h);
    }
    if ('opts' in r) {
      const box = html('<div class="opts" role="group"></div>');
      box.ariaLabel = r.label;
      if (r.hint) box.setAttribute('aria-describedby', `hint${i}`);
      const all = r.opts.map(([text, v]) => {
        const b = document.createElement('button');
        b.textContent = text;
        b.onclick = () => {
          r.set(v);
          sync();
          changed();
        };
        box.append(b);
        return b;
      });
      const sync = () => all.forEach((b, i) => (b.ariaPressed = String(r.opts[i][1] === r.get())));
      sync();
      el.append(box);
    } else {
      const input = html<HTMLInputElement>('<input type="range">'), out = document.createElement('output');
      Object.assign(input, { min: String(r.min), max: String(r.max), step: String(r.step), value: String(r.get()) });
      input.ariaLabel = r.label;
      if (r.hint) input.setAttribute('aria-describedby', `hint${i}`);
      const sync = () => {
        const v = Number(input.value), text = r.text?.(v);
        input.style.setProperty('--p', `${((v - r.min) / (r.max - r.min)) * 100}%`);
        out.textContent = text ?? `${v}${r.unit === '°' ? '°' : ''}`;
        if (r.unit === '%') out.append(html('<small>%</small>'));
        input.setAttribute('aria-valuetext', text ?? `${v} ${r.unit}`);
      };
      input.addEventListener('input', () => {
        r.set(Number(input.value));
        sync();
        changed();
      });
      sync();
      el.append(input, out);
    }
    return el;
  }

  function render(): void {
    const g = groups[tab];
    $('setTitle').textContent = g.name;
    tabs.forEach((b, i) => b.setAttribute('aria-selected', String(i === tab)));
    const rows = $('setRows');
    rows.setAttribute('aria-labelledby', `setTab${tab}`);
    rows.replaceChildren(...g.rows.map(row));
    // Petit écran : la mise en page dépend du nombre de lignes.
    rows.classList.toggle('many', g.rows.length > 5);
    rows.classList.toggle('lots', g.rows.length > 8);
    $('settings').style.setProperty('--n', String(g.rows.length));
    aside();
  }

  let hot: { path: SVGPathElement; c: Curve; last: string } | null = null;
  function aside(): void {
    const g = groups[tab], box = $('setView');
    // On ne perd pas le focus d'un bouton du panneau quand il se redessine.
    const focused = [...box.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement);
    box.replaceChildren();
    hot = null;
    const p = document.createElement('p');
    box.append(p);
    if (g.curve) {
      const c = g.curve();
      p.textContent = c.text;
      const plot = html(`<div class="plot"><svg viewBox="0 0 400 280" preserveAspectRatio="none" aria-hidden="true"><path class="grid" d="M0 280H400M0 210H400M0 140H400M0 70H400M0 0H400"/><path class="curve" d="${line(c.f, 1)}"/><path class="hot"/></svg><p class="split sub"><span></span><span></span></p></div>`);
      const [a, b] = plot.querySelectorAll('span');
      a.textContent = c.x0;
      b.textContent = c.x1;
      box.append(plot);
      hot = { path: plot.querySelector<SVGPathElement>('.hot')!, c, last: '' };
      glow();
    } else if (g.name === 'Aides et boîte') {
      p.textContent = g.text!();
      const d = car.drivenShares(), front = Math.round((d[0] + d[1]) * 100);
      for (const [v, name] of [[front, "à l'avant"], [100 - front, "à l'arrière"]] as const) box.append(html(`<div class="share"><div class="split"><b>${v}</b><span class="sub">% ${name}</span></div><div class="ticks"><i style="width:${v}%"></i></div></div>`));
    } else {
      p.textContent = g.text!();
      const shot = game.shots.get(s.ambiance);
      if (shot) {
        const c = document.createElement('canvas');
        c.width = shot.width;
        c.height = shot.height;
        c.getContext('2d')!.drawImage(shot, 0, 0);
        const demo = g.demo ? html('<div class="demo" aria-hidden="true"><div class="time">1:33.819</div><div class="kmh">131</div><div class="gear">3</div></div>') : null;
        demo?.prepend(c);
        box.append(demo ?? c);
      }
    }
    const acts = html('<div class="acts"></div>');
    for (const a of g.acts?.() ?? []) {
      const b = html<HTMLButtonElement>('<button class="lav"></button>');
      b.textContent = a.label;
      b.onclick = () => void a.run();
      acts.append(b);
    }
    box.append(acts);
    if (focused >= 0) acts.querySelectorAll('button')[focused]?.focus();
  }

  /** Partie mise en avant : position réelle du volant ou de la pédale, en direct. */
  function glow(): void {
    if (!hot) return;
    const v = Math.min(1, Math.max(0, hot.c.hot())).toFixed(3);
    if (v === hot.last) return;
    hot.last = v;
    hot.path.setAttribute('d', Number(v) > 0.004 ? line(hot.c.f, Number(v)) : '');
  }

  let wait = 0;
  return {
    show() {
      note = '';
      render();
      wait = 0.7;
    },
    refresh: () => aside(),
    frame(dt) {
      game.controls.read(Math.max(dt, 0.001), 0, 1, 1, 0);
      glow();
      if ((groups[tab].name === 'Image et son' || groups[tab].demo) && (wait -= dt) <= 0 && !game.shots.get(s.ambiance)) {
        game.shots.step(s.ambiance);
        aside();
      }
    },
  };
}

/** Couple (part de 12 N·m) où la compression commence. */
function kneeAt(gain: number, k: number): number {
  let x = 0;
  while (x < 1 && sensitive((x * 12) / FULL_NM, k) * gain < 0.7) x += 0.005;
  return x;
}

/** Courbe de y = f(x), de 0 à `end`, dans un cadre de 400 × 280. */
function line(f: (x: number) => number, end: number): string {
  let d = '';
  for (let i = 0; i <= 60; i++) {
    const x = (i / 60) * end;
    d += `${d ? 'L' : 'M'}${(x * 400).toFixed(1)} ${(280 - f(x) * 276).toFixed(1)}`;
  }
  return d;
}
