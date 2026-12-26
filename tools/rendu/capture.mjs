// Captures du rendu dans Chromium sans écran (SwiftShader) : une image par épreuve, heure et
// qualité, la boucle de jeu arrêtée (seules les images voulues sont dessinées).
//
//   node tools/rendu/capture.mjs <dossier> [epreuve:heure:qualite:indice:camera ...]
//   ex. node tools/rendu/capture.mjs /tmp/rendu causse:afternoon:high:300:chase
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
    await page.addInitScript(([event, ambiance, quality, car]) => {
      const KEY = 'pixels-racing.settings.v2';
      const s = JSON.parse(localStorage.getItem(KEY) ?? '{}');
      Object.assign(s, { event, ambiance, quality, car, resolution: 100 });
      localStorage.setItem(KEY, JSON.stringify(s));
      window.requestAnimationFrame = () => 0;
    }, [event, ambiance, quality, car]);
    await page.goto('http://localhost:5173/');
    await page.waitForFunction(() => 'pixelsRacing' in window, null, { timeout: 180000 });
    const t0 = Date.now();
    const res = await page.evaluate(([index, camera, GRIME, PROBE]) => {
      const g = window.pixelsRacing;
      const { car, circuit, scene, view, track, effects } = g;
      g.scene.adaptive = false;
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
      for (let k = 0; k < 2; k++) {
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
        track.tufts.update(i);
        track.environment.update(scene.camera);
        track.live.update(1 / 60, scene.camera, scene, [car]);
        effects.update(scene);
        r.info.reset();
        scene.render(0);
      }
      const ms = (performance.now() - t) / 2;
      const info = scene.renderer.info.render;
      return { ms, triangles: info.triangles, calls: info.calls, url: scene.renderer.domElement.toDataURL('image/jpeg', 0.9) };
    }, [index, camera, process.env.GRIME ?? '0', process.env.PROBE ?? '1']);
    const name = shot.replaceAll(':', '-');
    writeFileSync(join(out, `${name}.jpg`), Buffer.from(res.url.split(',')[1], 'base64'));
    console.log(`${name} : ${res.calls} dessins, ${(res.triangles / 1e6).toFixed(2)} M triangles, ${res.ms.toFixed(0)} ms/image (SwiftShader), ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    await page.close();
  }
} finally {
  await browser.close();
}
