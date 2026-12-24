/** Images importées par Vite : l'import donne l'adresse du fichier. */
declare module '*.png' {
  const url: string;
  export default url;
}
