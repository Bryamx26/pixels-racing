/**
 * Matériaux PBR partagés par tous les assets : un seul exemplaire par nom, réutilisé par chaque
 * arbre, rocher ou barrière (pas de matériau créé par objet). Le nom du matériau sert aussi de
 * clé quand un modèle GLB le remplace : un modèle détaillé qui nomme ses matériaux « ecorce »,
 * « feuillage »… reprend ceux d'ici (mêmes réglages, mêmes nuanciers).
 *
 * Retouches de shader, toutes optionnelles :
 * - feuillage : les deux faces d'une carte gardent la normale du volume (sinon l'envers est noir) ;
 * - triplanaire : texture projetée selon les trois axes de l'objet (roche, terre, neige), sans dépliage ;
 * - couche : `aCover` (rgb, part) recouvre la matière (mousse, neige, poussière) et la rend plus ou moins brillante ;
 * - vent : les arbres ploient (plus fort en haut), les feuilles frémissent, l'herbe ondule, les
 *   drapeaux et la rubalise flottent (part mobile dans aCover.w). Un seul jeu d'uniformes (WIND),
 *   avancé une fois par image (live.ts) ;
 * - foule : le public piétine, suit des yeux la voiture qui approche, lève les bras et saute à
 *   son passage (positions des voitures dans CROWD).
 */
import * as THREE from 'three';
import * as T from './textures';

interface Patch {
  foliage?: boolean;
  /** Vent : arbre (tronc et branches), feuilles (arbre + frémissement), herbe, tissu (aCover.w). */
  wind?: 'tree' | 'leaves' | 'grass' | 'cloth';
  /** Public animé. */
  crowd?: boolean;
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
      // Densité progressive (dernier niveau) : au loin, une part des objets s'efface peu à peu,
      // toujours les mêmes (tirage sur la position), jusqu'à uLod.z au bout de la plage.
      if (uLod.z > 0.0) {
        float lodH = fract(sin(dot(lodC.xz, vec2(12.9898, 78.233))) * 43758.5453);
        if (lodH < uLod.z * smoothstep(mix(uLod.x, uLod.y, 0.3), uLod.y, lodD)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      }
    }
  #endif`;

/** Plage [x, y[ de distance du lot ; z = part effacée au bout de la plage (dernier niveau seulement). */
export interface LodUniform {
  value: THREE.Vector3;
}

/** Ajoute la plage de niveau de détail à un matériau (et garde ses retouches éventuelles). */
export function withLod<T extends THREE.Material>(m: T): T {
  if (m.userData.lod) return m;
  m.userData.lod = { value: new THREE.Vector3(0, 1e9, 0) } satisfies LodUniform;
  const before = m.onBeforeCompile.bind(m);
  // Fonction ordinaire : `this` est le matériau compilé (l'original ou une de ses copies par plage).
  m.onBeforeCompile = function (this: THREE.Material, sh, r) {
    before(sh, r);
    sh.uniforms.uLod = this.userData.lod as LodUniform;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uLod;').replace('#include <begin_vertex>', LOD_VERTEX);
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}-lod`;
  return m;
}

const ranged = new WeakMap<THREE.Material, Map<THREE.Vector3, THREE.Material>>();

/**
 * Copie d'un matériau dont la plage de niveau de détail est `range` (vecteur partagé : le
 * modifier change la plage de toutes les copies qui l'utilisent). Les copies partagent textures
 * et programme ; seule la valeur de `uLod` diffère, envoyée quand Three.js change de matériau.
 */
export function rangedMaterial(m: THREE.Material, range: THREE.Vector3): THREE.Material {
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

/** Vent, partagé par tous les matériaux qui bougent : temps (s), direction (unitaire), force (0..1+). */
export const WIND = {
  uTime: { value: 0 },
  uWindDir: { value: new THREE.Vector3(0.83, 0, 0.55) },
  uWind: { value: 0.55 },
};

/** Voitures vues par le public : xyz, vitesse (m/s) ; w < 0 = case libre. */
export const CROWD = {
  uCars: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 0, -1)) },
};

/** Origine de l'instance (monde), son repère et le vent dans le repère de l'objet. */
const INSTANCE_FRAME = `
  #ifdef USE_INSTANCING
    vec3 envO = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    mat3 envR = mat3(instanceMatrix);
  #else
    vec3 envO = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    mat3 envR = mat3(1.0);
  #endif
  float envS2 = max(1e-4, dot(envR[0], envR[0]));
  float envPh = dot(envO.xz, vec2(0.071, 0.053));`;

const WIND_PARS = `uniform float uTime, uWind;\nuniform vec3 uWindDir;`;

/** Déplacement par le vent, dans le repère de l'objet (transformed). */
function windVertex(kind: NonNullable<Patch['wind']>): string {
  const head = `${INSTANCE_FRAME}
  vec3 windL = (transpose(envR) * uWindDir) / envS2;
  vec3 windS = vec3(-windL.z, 0.0, windL.x);
  float gust = 0.55 + 0.45 * sin(uTime * 0.37 + envPh * 0.6) * sin(uTime * 0.11 + envPh * 0.21 + 1.3);`;
  if (kind === 'cloth')
    return `${head}
  float flap = aCover.w * (0.35 + uWind * gust);
  transformed.z += flap * (sin(uTime * 7.3 + transformed.x * 3.1 + transformed.y * 2.0 + envPh * 9.0) * 0.07 + sin(uTime * 13.1 + transformed.x * 7.0) * 0.02);`;
  if (kind === 'grass')
    return `${head}
  float gh = max(transformed.y, 0.0);
  float sway = uWind * gust * gh * gh * (0.22 + 0.1 * sin(uTime * 2.3 + envPh * 5.0 + transformed.x * 4.0));
  transformed += windL * sway + windS * sway * 0.3 * sin(uTime * 3.1 + envPh * 7.0);`;
  // Arbre : le tronc ploie (carré de la hauteur), lentement, avec des rafales ; les feuilles frémissent en plus.
  return `${head}
  float th = max(transformed.y, 0.0);
  float bend = uWind * gust * th * th * 0.0016 * (0.75 + 0.25 * sin(uTime * 1.05 + envPh * 3.0));
  transformed += windL * bend + windS * bend * 0.35 * sin(uTime * 0.83 + envPh * 4.0);${
    kind === 'leaves'
      ? `
  transformed += objectNormal * sin(uTime * 6.7 + dot(position, vec3(3.1, 2.3, 1.7)) + envPh * 11.0) * 0.03 * (0.3 + uWind * gust) * min(1.0, th * 0.25);`
      : ''
  }`;
}

/**
 * Public : piétine sur place ; quand une voiture approche (moins de 70 m, et rapide), il se tourne
 * vers elle, une partie lève les bras et saute. Tout se passe dans le shader de sommets, sans
 * squelette : les bras sont reconnus à leur écart de l'axe du corps.
 */
const CROWD_PARS = `uniform vec4 uCars[4];\nuniform float uTime;`;
const CROWD_NORMAL = `#include <beginnormal_vertex>
  ${INSTANCE_FRAME}
  float crowdHash = fract(sin(dot(envO.xz, vec2(12.9898, 78.233))) * 43758.5453);
  float excite = 0.0;
  vec3 crowdLook = vec3(0.0, 0.0, 1.0);
  float nearest = 1e9;
  for (int i = 0; i < 4; i++) {
    vec4 car = uCars[i];
    if (car.w < 0.0) continue;
    vec3 d = car.xyz - envO;
    float dist = length(d.xz);
    float e = smoothstep(75.0, 14.0, dist) * clamp((car.w - 3.0) / 14.0, 0.0, 1.0);
    excite = max(excite, e);
    if (dist < nearest && dist < 140.0) { nearest = dist; crowdLook = d; }
  }
  // Cap vers la voiture la plus proche (repère de l'objet), borné : on tourne la tête et le buste.
  vec3 lookL = transpose(envR) * crowdLook;
  float follow = smoothstep(140.0, 50.0, nearest);
  float turn = clamp(atan(lookL.x, lookL.z), -1.2, 1.2) * follow * (0.55 + 0.45 * crowdHash);
  float ct = cos(turn), st = sin(turn);
  objectNormal = vec3(objectNormal.x * ct + objectNormal.z * st, objectNormal.y, -objectNormal.x * st + objectNormal.z * ct);`;
const CROWD_VERTEX = `#include <begin_vertex>
  {
    float t = uTime + crowdHash * 40.0;
    // Bras levés (une partie du public) : rotation autour de l'épaule.
    float arm = smoothstep(0.23, 0.31, abs(transformed.x)) * step(0.95, transformed.y);
    float cheer = excite * step(0.35, crowdHash) * (0.85 + 0.15 * sin(t * 9.0));
    float a = sign(transformed.x) * 2.5 * cheer * arm;
    vec2 sh = vec2(sign(transformed.x) * 0.215, 1.4);
    vec2 q = transformed.xy - sh;
    transformed.xy = sh + vec2(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a));
    // Piétinement et balancement au repos, sauts au passage.
    float k = transformed.y / 1.7;
    transformed.x += sin(t * 0.9) * 0.018 * k;
    transformed.z += sin(t * 0.63 + 1.7) * 0.012 * k;
    transformed.y += max(0.0, sin(t * 7.5)) * 0.14 * excite * step(0.6, crowdHash);
    transformed = vec3(transformed.x * ct + transformed.z * st, transformed.y, -transformed.x * st + transformed.z * ct);
  }`;

function patch(m: THREE.MeshStandardMaterial, key: string, p: Patch): THREE.MeshStandardMaterial {
  m.name = key;
  if (!p.foliage && !p.triplanar && !p.cover && !p.wind && !p.crowd) return m;
  m.onBeforeCompile = (sh) => {
    if (p.wind) {
      Object.assign(sh.uniforms, WIND);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${WIND_PARS}${p.wind === 'cloth' && !p.cover ? '\nattribute vec4 aCover;' : ''}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n{${windVertex(p.wind)}\n}`);
    }
    if (p.crowd) {
      Object.assign(sh.uniforms, CROWD, { uTime: WIND.uTime });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${CROWD_PARS}`)
        .replace('#include <beginnormal_vertex>', CROWD_NORMAL)
        .replace('#include <begin_vertex>', CROWD_VERTEX);
    }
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
  ecorce: withTex('ecorce', T.barkTexture, { roughness: 0.95, vertexColors: true }, { cover: true, coverRoughness: 0.7, wind: 'tree' }, 1.2),
  ecorce_pin: withTex('ecorce_pin', T.pineBarkTexture, { roughness: 0.93, vertexColors: true }, { cover: true, coverRoughness: 0.6, wind: 'tree' }, 1.3),
  ecorce_bouleau: withTex('ecorce_bouleau', T.birchBarkTexture, { roughness: 0.8, vertexColors: true }, { cover: true, coverRoughness: 0.7, wind: 'tree' }, 0.8),
  feuillage: () =>
    patch(
      new THREE.MeshStandardMaterial({ map: T.foliageAtlas(), alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.82, vertexColors: true }),
      'feuillage',
      { foliage: true, wind: 'leaves' },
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
  foule: withTex('foule', T.fabricTexture, { roughness: 0.92, vertexColors: true }, { crowd: true }, 0.6),
  signaletique: () => patch(new THREE.MeshStandardMaterial({ map: T.signAtlas(), roughness: 0.55, metalness: 0.05, vertexColors: true }), 'signaletique', {}),
  drapeau: () => patch(new THREE.MeshStandardMaterial({ map: T.signAtlas(), roughness: 0.8, side: THREE.DoubleSide, vertexColors: true }), 'drapeau', { foliage: true, wind: 'cloth' }),
  herbe: std('herbe', { vertexColors: true, roughness: 0.88, side: THREE.DoubleSide }, { foliage: true, wind: 'grass' }),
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
