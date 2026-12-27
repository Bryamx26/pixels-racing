// Captures du rendu dans Chromium sans écran (SwiftShader) : une image par épreuve, heure et
// qualité, la boucle de jeu arrêtée (seules les images voulues sont dessinées).
//
//   node tools/rendu/capture.mjs <dossier> [epreuve:heure:qualite:indice:camera ...]
//   ex. node tools/rendu/capture.mjs /tmp/rendu causse:afternoon:high:300:chase
// Variables : OFF=neige,flou (effets coupés, ou OFF=all), MOVE=km/h (deux images en roulant, pour
// le flou de mouvement), HDRI=/chemin.hdr (ciel photo servi par le serveur de développement).
// Le serveur de développement doit tourner (npm run dev, port 5173).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const [out, ...shots] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const W = Number(process.env.W ?? 1280), H = Number(process.env.H ?? 720);
try {
  for (const shot of shots) {
    const [event, ambiance, quality, index, camera = 'chase', car = 'rafale'] = shot.split(':');
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    page.on('pageerror', (e) => console.error('page :', e.message));
    page.on('console', (m) => m.type() === 'error' && console.error('console :', m.text()));
    // Réglages écrits avant le chargement ; la boucle d'images ne démarre jamais.
    await page.addInitScript(([event, ambiance, quality, car, OFF, MIRROR]) => {
      const KEY = 'pixels-racing.settings.v2';
      const s = JSON.parse(localStorage.getItem(KEY) ?? '{}');
      const ids = ['neige', 'ornieres', 'glace', 'occlusion', 'contact', 'ciel', 'ombres', 'miroir', 'translucide', 'contreJour', 'volumetrique', 'flou', 'etalonnage'];
      const off = OFF === 'all' ? ids : OFF.split(',').filter(Boolean);
      const effects = Object.fromEntries(ids.map((id) => [id, !off.includes(id)]));
      Object.assign(s, { event, ambiance, quality, car, resolution: 100, effects });
      localStorage.setItem(KEY, JSON.stringify(s));
      window.requestAnimationFrame = () => 0;
      window.__mirror = MIRROR === '1';
    }, [event, ambiance, quality, car, process.env.OFF ?? '', process.env.MIRROR ?? '']);
    await page.goto(`http://localhost:5173/${process.env.HDRI ? `?hdri=${encodeURIComponent(process.env.HDRI)}` : ''}`);
    // Ciel photo : on attend son chargement (l'heure est refaite quand il arrive).
    if (ambiance === 'sunset') await page.waitForFunction(() => { const h = window.pixelsRacing?.scene.hdri; return !h || !h.enabled || h.look || h.failed || !window.pixelsRacing.scene.fx.ciel; }, null, { timeout: 180000 }).catch(() => {});
    await page.waitForFunction(() => 'pixelsRacing' in window, null, { timeout: 400000 });
    const t0 = Date.now();
    const res = await page.evaluate(async ([index, camera, GRIME, PROBE, MOVE]) => {
      const g = window.pixelsRacing;
      const { car, circuit, scene, view, track, effects } = g;
      g.scene.adaptive = false;
      scene.keepSharp = [car];
      // PROBE=0 : sans reprise des reflets (pour comparer le coût d'une image ordinaire).
      if (PROBE === '0') scene.moving.spacing = 0;
      const N = circuit.samples.length, i = Number(index) % N;
      const s = circuit.samples[i];
      car.reset(s.x, s.z, -Math.atan2(s.tz, s.tx));
      car.repair();
      document.querySelectorAll('section, .screen, #menu, #home').forEach((e) => (e.hidden = true));
      scene.mode = camera;
      const headlights = g.settings.ambiance !== 'afternoon';
      // Quelques pas : la voiture se pose sur ses suspensions.
      car.update(0.4, { throttle: 0, brake: 0.3, clutch: 0, steer: 0, handbrake: 0 });
      const r = scene.renderer;
      r.info.autoReset = false;
      // Caisse salie (GRIME=0..1), à la couleur de la surface sous la voiture.
      const grime = Number(GRIME);
      if (grime > 0) {
        const u = view.grime.u;
        view.grime.amount = grime;
        u.uGrime.value.set(...(car.wheels[0].surface === 10 ? [0.86, 0.9, 0.96] : [0.36, 0.3, 0.22]), grime);
      }
      const t = performance.now();
      const kmh = Number(MOVE);
      for (let k = 0; k < 2; k++) {
        if (kmh > 0 && k === 1) {
          // Seconde image 1/60 s plus loin, à la vitesse demandée (caméra et voiture avancent).
          const v = kmh / 3.6 / 60, l = Math.hypot(s.tx, s.tz) || 1;
          car.pos.x += (s.tx / l) * v;
          car.pos.z += (s.tz / l) * v;
        }
        view.update(1 / 60, { headlights });
        scene.updateCamera(car, 1);
        if (camera.startsWith('eau')) {
          // Vue sur une flaque (eau0, eau1) ou une mare (eau2) proche de l'indice demandé.
          const v = Number(camera.slice(3) || 0);
          const w = track.environment.placements.filter((p) => (v === 2 ? p.id === 'mare' : p.id === 'eau' && p.variant === v)).sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z))[0];
          const d = v === 2 ? 9 : 2.4, dx = s.x - w.x, dz = s.z - w.z, l = Math.hypot(dx, dz) || 1;
          scene.camera.position.set(w.x + (dx / l) * d, w.y + (v === 2 ? 2.2 : 2.0), w.z + (dz / l) * d);
          scene.camera.lookAt(w.x, w.y, w.z);
          scene.camera.updateMatrixWorld();
        }
        if (camera === 'soleil') {
          // Face au soleil du jeu : le soleil du ciel photo doit être au centre de l'image.
          const d = scene.sunDirection, c = scene.camera;
          c.position.set(s.x, s.y + 3, s.z);
          c.lookAt(s.x + d.x * 100, s.y + 3 + d.y * 100, s.z + d.z * 100);
          c.updateMatrixWorld();
        }
        track.tufts.update(i);
        track.environment.update(scene.camera, undefined, scene.shadowVolume);
        track.live.update(1 / 60, scene.camera, scene, [car]);
        effects.update(scene);
        r.info.reset();
        scene.render(kmh > 0 ? 1 / 60 : 0);
      }
      const ms = (performance.now() - t) / 2;
      // MIRROR=1 : l'image du miroir de l'eau à la place de l'image (débogage).
      if (window.__mirror && scene.mirror.rt) {
        const rt = scene.mirror.rt, w = rt.width, h = rt.height, px = new Uint16Array(w * h * 4);
        r.readRenderTargetPixels(rt, 0, 0, w, h, px);
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const g = c.getContext('2d'), img = g.createImageData(w, h);
        const half = (x) => { const e = (x >> 10) & 31, m = x & 1023; return e === 0 ? m / 16777216 : Math.pow(2, e - 15) * (1 + m / 1024); };
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) img.data[((h - 1 - y) * w + x) * 4 + k] = 255 * Math.min(1, Math.pow(half(px[(y * w + x) * 4 + k]) * 0.5, 1 / 2.2));
        for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
        g.putImageData(img, 0, 0);
        return { ms, triangles: 0, calls: 0, url: c.toDataURL('image/jpeg', 0.9) };
      }
      const info = scene.renderer.info.render;
      return { ms, triangles: info.triangles, calls: info.calls, url: scene.renderer.domElement.toDataURL('image/jpeg', 0.9) };
    }, [index, camera, process.env.GRIME ?? '0', process.env.PROBE ?? '1', process.env.MOVE ?? '0']);
    const name = shot.replaceAll(':', '-');
    writeFileSync(join(out, `${name}.jpg`), Buffer.from(res.url.split(',')[1], 'base64'));
    console.log(`${name} : ${res.calls} dessins, ${(res.triangles / 1e6).toFixed(2)} M triangles, ${res.ms.toFixed(0)} ms/image (SwiftShader), ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    await page.close();
  }
} finally {
  await browser.close();
}
