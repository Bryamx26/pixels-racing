/**
 * Diffusion sous la surface (subsurface scattering), version temps réel : la lumière du soleil
 * qui traverse une matière fine ou laiteuse ressort de l'autre côté ou un peu plus loin.
 *
 * - Transmission : une feuille, un brin d'herbe, un drapeau s'allument quand le soleil est
 *   derrière eux (on regarde vers la lumière à travers).
 * - Diffusion douce : la lumière « enveloppe » la matière au-delà de la limite d'ombre propre
 *   (neige, cire, peau), teintée par ce que la matière laisse passer (bleuté pour la neige).
 *
 * Le soleil est la seule lumière directionnelle de la scène : après la boucle de Three.js,
 * `directLight` contient sa direction et sa couleur, ombre portée comprise. Une feuille à
 * l'ombre d'une autre reste donc sombre. Coût : une dizaine d'opérations par pixel.
 */

/**
 * Remplacement de `#include <lights_fragment_begin>` : `amount` (expression GLSL, 0..1) dose
 * l'effet par pixel ; `tint` (vec3) est la couleur transmise ; `back` et `wrap` les parts de
 * transmission et de diffusion douce.
 */
export function translucency(amount: string, tint: string, back: number, wrap: number): string {
  return /* glsl */ `#include <lights_fragment_begin>
  #if NUM_DIR_LIGHTS > 0 && defined( RE_Direct )
  {
    float sssK = ${amount};
    if (sssK > 0.0) {
      vec3 L = directLight.direction;
      float nl = dot(geometryNormal, L);
      // À travers : vers le soleil, en halo serré, et un peu même de face (lumière diffusée dans l'épaisseur).
      float through = pow(saturate(dot(geometryViewDir, -L)), 3.0) * 0.8 + 0.2 * saturate(-nl);
      float soft = saturate((nl + 0.5) / 1.5) - saturate(nl);
      reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * (${tint}) * sssK * (${back.toFixed(3)} * through + ${wrap.toFixed(3)} * soft);
    }
  }
  #endif`;
}
