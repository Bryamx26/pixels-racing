import { defineConfig } from 'vite';

// Jeu 100 % navigateur (pas de serveur) : chemins relatifs pour marcher aussi sous
// /pixels-racing/ sur GitHub Pages.
export default defineConfig({
  root: 'src',
  publicDir: 'public',
  base: './',
  // es2022 : main.ts attend le modèle de la voiture (await au premier niveau).
  build: { target: 'es2022', outDir: '../dist', emptyOutDir: true },
  server: { host: true, port: 5173 },
});
