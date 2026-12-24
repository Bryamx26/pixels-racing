/** Petits outils pour la page : accès aux éléments et écritures seulement quand la valeur change. */

export const $ = <T extends Element = HTMLElement>(id: string): T => document.getElementById(id) as unknown as T;
export const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T[] => [...root.querySelectorAll<T>(sel)];

/** Écrit dans la page uniquement si la valeur a changé (le tableau de bord tourne à chaque image). */
export function live<V>(apply: (v: V) => void): (v: V) => void {
  let last: V | undefined;
  return (v) => {
    if (v === last) return;
    last = v;
    apply(v);
  };
}
export const liveText = (id: string): ((v: string) => void) => {
  const el = $(id);
  return live<string>((v) => (el.textContent = v));
};
export const liveClass = (id: string, name: string): ((on: boolean) => void) => {
  const el = $(id);
  return live<boolean>((on) => el.classList.toggle(name, on));
};
export const liveTurn = (id: string): ((deg: number) => void) => {
  const el = $(id);
  const put = live<string>((v) => (el.style.transform = v));
  return (deg) => put(`rotate(${deg.toFixed(2)}deg)`);
};
/** Partie visible d'un arc : suite de pleins et de vides, l'arc entier valant 100. */
export const liveDash = (id: string): ((v: string) => void) => {
  const el = $<SVGPathElement>(id);
  return live<string>((v) => (el.style.strokeDasharray = v));
};

/** Nœud HTML à partir d'un texte écrit dans le code (jamais d'une donnée extérieure). */
export function html<T extends HTMLElement>(text: string): T {
  const t = document.createElement('template');
  t.innerHTML = text.trim();
  return t.content.firstElementChild as T;
}

/** Nombre à la française : espace pour les milliers, virgule pour les décimales. */
export function num(v: number, decimals = 0): string {
  const [a, b] = Math.abs(v).toFixed(decimals).split('.');
  return `${v < 0 && Number(v.toFixed(decimals)) !== 0 ? '−' : ''}${a.replace(/\B(?=(\d{3})+$)/g, '\u00a0')}${b ? `,${b}` : ''}`;
}
