import { defineConfig } from 'vite';

// Le client est servi par Vite en dev (port 5173) et le WebSocket est proxifié
// vers le serveur de jeu (port 3000). En prod, le serveur sert directement dist/.
export default defineConfig({
  root: 'src/client',
  publicDir: 'public',
  // Chemins relatifs : le même build marche à la racine (serveur) et sous /pixels-racing/ (GitHub Pages).
  base: './',
  build: {
    outDir: '../../dist',
    emptyOutDir: true,
    rollupOptions: {
      // Page principale et garage (vitrine 3D de la berline, caméra orbitale).
      input: { main: 'src/client/index.html', garage: 'src/client/garage.html' },
    },
  },
  server: {
    host: true, // accessible depuis un téléphone sur le même réseau
    port: 5173,
    proxy: {
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
});
