/** Fichiers importés par Vite : l'import donne l'adresse du fichier. */
declare module '*.bin?url' {
  const url: string;
  export default url;
}
declare module '*?worker&url' {
  const url: string;
  export default url;
}
