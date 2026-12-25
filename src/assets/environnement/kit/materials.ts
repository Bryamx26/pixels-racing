/**
 * Matériaux PBR partagés par tous les assets : un seul exemplaire par nom, réutilisé par chaque
 * arbre, rocher ou barrière (pas de matériau créé par objet). Le nom du matériau sert aussi de
 * clé quand un modèle GLB le remplace : un modèle détaillé qui nomme ses matériaux « ecorce »,
 * « feuillage »… reprend ceux d'ici (mêmes réglages, mêmes nuanciers).
 *
 * Trois retouches de shader, toutes optionnelles :
 * - feuillage : les deux faces d'une carte gardent la normale du volume (sinon l'envers est noir) ;
 * - triplanaire : texture projetée selon les trois axes de l'objet (roche, terre, neige), sans dépliage ;
 * - couche : `aCover` (rgb, part) recouvre la matière (mousse, neige, poussière) et la rend plus ou moins brillante.
 */
import * as THREE from 'three';
import * as T from './textures';

interface Patch {
  foliage?: boolean;
  /** Mètres par répétition de la texture projetée. */
  triplanar?: number;
  cover?: boolean;
  /** Rugosité de la couche (neige plus lisse, poussière plus mate). */
  coverRoughness?: number;
}

/**
 * Niveau de détail par instance : un lot instancié ne dessine que les instances dont la distance
 * à la caméra tombe dans sa plage [x, y[ (`uLod`, réglée avant chaque dessin du lot). Chaque
 * objet est ainsi dessiné une fois, au bon niveau, même quand deux niveaux d'une case sont
 * affichés en même temps.
 */
const LOD_VERTEX = `#include <begin_vertex>
  #ifdef USE_INSTANCING
    {
      vec4 lodC = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float lodD = distance(lodC.xyz, cameraPosition);
      if (lodD < uLod.x || lodD >= uLod.y) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    }
  #endif`;

export interface LodUniform {
  value: THREE.Vector2;
}

/** Ajoute la plage de niveau de détail à un matériau (et garde ses retouches éventuelles). */
export function withLod<T extends THREE.Material>(m: T): T {
  if (m.userData.lod) return m;
  m.userData.lod = { value: new THREE.Vector2(0, 1e9) } satisfies LodUniform;
  const before = m.onBeforeCompile.bind(m);
  // Fonction ordinaire : `this` est le matériau compilé (l'original ou une de ses copies par plage).
  m.onBeforeCompile = function (this: THREE.Material, sh, r) {
    before(sh, r);
    sh.uniforms.uLod = this.userData.lod as LodUniform;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uLod;').replace('#include <begin_vertex>', LOD_VERTEX);
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}-lod`;
  return m;
}

const ranged = new WeakMap<THREE.Material, Map<THREE.Vector2, THREE.Material>>();

/**
 * Copie d'un matériau dont la plage de niveau de détail est `range` (vecteur partagé : le
 * modifier change la plage de toutes les copies qui l'utilisent). Les copies partagent textures
 * et programme ; seule la valeur de `uLod` diffère, envoyée quand Three.js change de matériau.
 */
export function rangedMaterial(m: THREE.Material, range: THREE.Vector2): THREE.Material {
  withLod(m);
  let byRange = ranged.get(m);
  if (!byRange) ranged.set(m, (byRange = new Map()));
  let c = byRange.get(range);
  if (!c) {
    c = m.clone();
    c.onBeforeCompile = m.onBeforeCompile;
    c.customProgramCacheKey = m.customProgramCacheKey;
    c.userData = { ...m.userData, lod: { value: range } satisfies LodUniform };
    byRange.set(range, c);
  }
  return c;
}

function patch(m: THREE.MeshStandardMaterial, key: string, p: Patch): THREE.MeshStandardMaterial {
  m.name = key;
  if (!p.foliage && !p.triplanar && !p.cover) return m;
  m.onBeforeCompile = (sh) => {
    if (p.triplanar) {
      sh.uniforms.uTri = { value: 1 / p.triplanar };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTriPos;\nvarying vec3 vTriNor;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTriPos = position;\nvTriNor = normal;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTriPos;\nvarying vec3 vTriNor;\nuniform float uTri;')
        .replace(
          '#include <map_fragment>',
          `vec3 tw = pow(abs(normalize(vTriNor)), vec3(4.0));
           tw /= (tw.x + tw.y + tw.z);
           vec4 tx = texture2D(map, vTriPos.zy * uTri), ty = texture2D(map, vTriPos.xz * uTri), tz = texture2D(map, vTriPos.xy * uTri);
           diffuseColor *= tx * tw.x + ty * tw.y + tz * tw.z;`,
        );
    }
    if (p.cover) {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aCover;\nvarying vec4 vCover;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCover = aCover;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec4 vCover;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vCover.rgb, vCover.a);')
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, ${(p.coverRoughness ?? 0.6).toFixed(3)}, vCover.a);`);
    }
    if (p.foliage)
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
  };
  m.customProgramCacheKey = () => `env-${key}`;
  return m;
}

const cache = new Map<string, THREE.Material>();

type Maker = () => THREE.Material;

const std = (key: string, params: THREE.MeshStandardMaterialParameters, p: Patch = {}) => () => patch(new THREE.MeshStandardMaterial(params), key, p);
const withTex = (key: string, tex: () => T.Pbr, params: THREE.MeshStandardMaterialParameters, p: Patch = {}, normalScale = 1) => () => {
  const t = tex();
  return patch(new THREE.MeshStandardMaterial({ ...t, normalScale: new THREE.Vector2(normalScale, normalScale), ...params }), key, p);
};

const MAKERS: Record<string, Maker> = {
  ecorce: withTex('ecorce', T.barkTexture, { roughness: 0.95, vertexColors: true }, { cover: true, coverRoughness: 0.7 }, 1.2),
  ecorce_pin: withTex('ecorce_pin', T.pineBarkTexture, { roughness: 0.93, vertexColors: true }, { cover: true, coverRoughness: 0.6 }, 1.3),
  feuillage: () =>
    patch(
      new THREE.MeshStandardMaterial({ map: T.foliageAtlas(), alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.82, vertexColors: true }),
      'feuillage',
      { foliage: true },
    ),
  roche: withTex('roche', T.rockTexture, { roughness: 0.9, vertexColors: true }, { triplanar: 2.4, cover: true, coverRoughness: 0.62 }, 1.1),
  terre: withTex('terre', T.soilTexture, { roughness: 0.97, vertexColors: true }, { triplanar: 1.2, cover: true, coverRoughness: 0.6 }, 1.2),
  neige: withTex('neige', T.snowTexture, { roughness: 0.62, vertexColors: true, color: 0xdfe4ea }, { triplanar: 2.4 }, 0.6),
  beton: withTex('beton', T.concreteTexture, { roughness: 0.88, vertexColors: true }),
  bois: withTex('bois', T.woodTexture, { roughness: 0.9, vertexColors: true }, {}, 1.4),
  paille: withTex('paille', T.strawTexture, { roughness: 0.96, vertexColors: true }, {}, 1.3),
  caoutchouc: withTex('caoutchouc', T.rubberTexture, { roughness: 0.86, vertexColors: true }, {}, 1.5),
  metal: withTex('metal', T.metalTexture, { metalness: 0.75, roughness: 1, vertexColors: true }),
  tissu: withTex('tissu', T.fabricTexture, { roughness: 0.92, vertexColors: true }, {}, 0.6),
  signaletique: () => patch(new THREE.MeshStandardMaterial({ map: T.signAtlas(), roughness: 0.55, metalness: 0.05, vertexColors: true }), 'signaletique', {}),
  drapeau: () => patch(new THREE.MeshStandardMaterial({ map: T.signAtlas(), roughness: 0.8, side: THREE.DoubleSide, vertexColors: true }), 'drapeau', { foliage: true }),
  herbe: std('herbe', { vertexColors: true, roughness: 0.88, side: THREE.DoubleSide }, { foliage: true }),
  plastique: std('plastique', { vertexColors: true, roughness: 0.6 }),
  brume: () => billboard(),
};

/**
 * Brume et particules : quadrilatères toujours tournés vers la caméra. Chaque sommet porte le
 * centre de sa bouffée (position), son coin (aCover.xy, en mètres), la distance où elle commence à
 * apparaître (aCover.z) et son opacité (aCover.w) ; l'échelle de l'instance
 * agrandit la bouffée. Éclairée comme un sol (normale vers le haut) : elle prend la couleur du
 * ciel et du soleil du moment. Elle s'efface près de la caméra (pas de plan qui traverse l'écran).
 */
function billboard(): THREE.Material {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, transparent: true, depthWrite: false, alphaMap: T.fogTexture(), side: THREE.DoubleSide });
  m.name = 'brume';
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aCover;\nvarying float vFade;')
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = vec4(transformed, 1.0);
        float bs = 1.0;
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
          bs = length(instanceMatrix[0].xyz);
        #endif
        mvPosition = modelViewMatrix * mvPosition;
        mvPosition.xy += aCover.xy * bs * length(modelMatrix[0].xyz);
        gl_Position = projectionMatrix * mvPosition;
        vFade = smoothstep(aCover.z, aCover.z * 5.0 + 0.5, -mvPosition.z) * aCover.w;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFade;')
      .replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.a *= vFade;');
  };
  m.customProgramCacheKey = () => 'env-brume';
  return m;
}

/** Matériau partagé `key` (créé au premier appel). */
export function material(key: keyof typeof MAKERS | string): THREE.Material {
  let m = cache.get(key);
  if (!m) {
    const make = MAKERS[key];
    if (!make) throw new Error(`Matériau d'environnement inconnu : ${key}`);
    cache.set(key, (m = withLod(make())));
  }
  return m;
}

export const materials = (...keys: string[]) => keys.map(material);

/** Tous les noms de matériaux connus (remplacement par GLB). */
export const MATERIAL_KEYS = Object.keys(MAKERS);
