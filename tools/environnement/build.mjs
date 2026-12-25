// Fabrique les planches de référence (reference.jpg), les modèles (modele.glb) de chaque asset
// d'environnement et la planche générale, en pilotant tools/environnement/index.html dans
// Chromium sans écran.
//
//   npm run assets:planches                 planches de tous les assets (sans GLB)
//   npm run assets:glb                      planches et modèles GLB
//   npm run assets:planches -- arbre sapin  seulement ceux-là
//   node tools/environnement/build.mjs --sans-glb   planches seulement
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createServer } from 'vite';

// Playwright : installé dans le projet ou globalement (npm i -g playwright).
const { chromium } = createRequire(import.meta.url)('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const lib = resolve(here, '../../src/assets/environnement');
const args = process.argv.slice(2);
const noGlb = args.includes('--sans-glb');
const only = args.filter((a) => !a.startsWith('--'));

const server = await createServer({ root: here, configFile: false, logLevel: 'error', server: { port: 5199, strictPort: false } });
await server.listen();
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  page.on('pageerror', (e) => console.error('page :', e.message));
  await page.goto(url);
  await page.waitForFunction(() => 'envTool' in window, null, { timeout: 120000 });
  const { ids, folders } = await page.evaluate(() => ({ ids: window.envTool.ids, folders: window.envTool.folders }));
  const todo = only.length ? ids.filter((id) => only.includes(id)) : ids;
  for (const id of todo) {
    const t0 = Date.now();
    const jpg = await page.evaluate((i) => window.envTool.sheet(i), id);
    writeFileSync(join(lib, folders[id], 'reference.jpg'), Buffer.from(jpg.split(',')[1], 'base64'));
    if (!noGlb) {
      const b64 = await page.evaluate((i) => window.envTool.glb(i), id);
      writeFileSync(join(lib, folders[id], 'modele.glb'), Buffer.from(b64, 'base64'));
    }
    console.log(`${id} : planche${noGlb ? '' : ' et modèle'} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  }
  if (!only.length) {
    const jpg = await page.evaluate(() => window.envTool.overview());
    writeFileSync(join(lib, 'planche.jpg'), Buffer.from(jpg.split(',')[1], 'base64'));
    console.log('planche générale');
  }
} finally {
  await browser.close();
  await server.close();
}
