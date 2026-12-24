/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** '1' pour un hébergement sans serveur de jeu (GitHub Pages). */
  readonly VITE_STATIC?: string;
}
