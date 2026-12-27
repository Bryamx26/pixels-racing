/**
 * Matériaux des sols : MeshStandardMaterial (lumière, ombres, reflets et brume de Three.js)
 * dont la couleur, la rugosité et le relief sont calculés dans le shader à partir des textures
 * tuilables. Les textures sont plaquées en coordonnées du monde, à deux échelles tournées l'une
 * par rapport à l'autre, puis teintées par un bruit à grande échelle : pas de motif visible.
 */
import * as THREE from 'three';
import type { SurfaceLook } from '../physics/ground';
import type { GroundTextures } from './textures';
import { translucency } from './translucency';
import { FX } from './effects';

const COMMON = /* glsl */ `
  precision highp sampler2DArray;
  uniform sampler2DArray tAlbedo;
  uniform sampler2DArray tSlope;
  uniform sampler2D tMacro;
  varying vec2 vXZ;
  vec4 gSlope;
  float gRough;
  // Part de neige du pixel : la lumière s'y diffuse sous la surface (bleutée dans les ombres propres).
  float gSss = 0.0;
  // Finesse de la neige sur une crête (congère, sastrugi) : le soleil la traverse à contre-jour.
  float gCrest = 0.0;
  // Interrupteurs des effets (render/effects.ts), 0 = éteint.
  uniform float uFxSnow, uFxRuts, uFxIce, uFxGlow;
  float sHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float sNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(sHash(i), sHash(i + vec2(1, 0)), f.x), mix(sHash(i + vec2(0, 1)), sHash(i + vec2(1, 1)), f.x), f.y);
  }
  float sFbm(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 4; i++) { s += a * sNoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.1; a *= 0.5; }
    return s;
  }
  /**
   * Neige procédurale : x = part du blanc froid (deux blancs mêlés par un fbm), yz = pente des
   * congères (20 m) et des sastrugi (rides de vent de 2 m, couchées dans le vent), w = finesse
   * des crêtes. Rien ne bouge la géométrie : la hauteur roulable reste celle de la physique.
   */
  vec4 snowDetail(vec2 p) {
    float big = sFbm(p / 20.0);
    float e = 0.8;
    vec2 g = vec2(sFbm((p + vec2(e, 0.0)) / 20.0) - big, sFbm((p + vec2(0.0, e)) / 20.0) - big) / e;
    vec2 w = vec2(0.83, 0.55), q = vec2(dot(p, w), dot(p, vec2(-w.y, w.x)));
    float r1 = sNoise(q * vec2(0.45, 2.6)), r2 = sNoise((q + vec2(0.05, 0.0)) * vec2(0.45, 2.6));
    float rx = sNoise((q + vec2(0.0, 0.04)) * vec2(0.45, 2.6));
    vec2 gs = vec2(r2 - r1, rx - r1) / vec2(0.05, 0.04);
    vec2 sast = (w * gs.x + vec2(-w.y, w.x) * gs.y) * 0.035;
    float tint = smoothstep(0.3, 0.7, sFbm(p / 6.0 + 3.0) * 0.7 + big * 0.3);
    gCrest = smoothstep(0.55, 0.85, big) * 0.6 + smoothstep(0.65, 0.95, r1) * 0.4;
    // Congères : 1,5 m de creux à bosse sur 20 m (pente ~0,3 au plus raide), sastrugi en plus.
    return vec4(tint, -(g * 1.5 * 6.0 + sast) * 0.35, gCrest);
  }
  /**
   * Neige bosselée (image de référence de bryam) : poudreuse soufflée en coussins de 0,5 à 4 m,
   * sommets ronds et creux pincés, qui prennent la lumière rasante. Pente en x, y ; z = creux (0..1).
   */
  // Chaque échelle s'efface quand le pixel devient trop gros pour elle (fw : taille du pixel au sol).
  vec3 pillowW;
  float pillow(vec2 p) {
    float a = abs(sNoise(p / 3.8) * 2.0 - 1.0), b = abs(sNoise(p / 1.2 + 5.3) * 2.0 - 1.0), c = abs(sNoise(p / 0.55 + 2.1) * 2.0 - 1.0);
    // Creux adoucis (pas de pli net) : la neige soufflée s'arrondit partout.
    a = sqrt(a * a + 0.02);
    b = sqrt(b * b + 0.02);
    c = sqrt(c * c + 0.02);
    return a * 0.5 * pillowW.x + b * 0.32 * pillowW.y + c * 0.12 * pillowW.z;
  }
  vec3 snowLumps(vec2 p, float fw) {
    pillowW = 1.0 - smoothstep(vec3(0.35, 0.1, 0.05), vec3(1.4, 0.4, 0.18), vec3(fw));
    float h = pillow(p), e = 0.05;
    vec2 g = vec2(pillow(p + vec2(e, 0.0)) - h, pillow(p + vec2(0.0, e)) - h) / e;
    float top = pillowW.x * 0.5 + pillowW.y * 0.32 + pillowW.z * 0.12 + 1e-3;
    // Coussins d'environ 60 cm de creux à bosse.
    return vec3(-g * 2.2, (1.0 - smoothstep(0.2, 0.7, h / top)) * max(pillowW.x, pillowW.y));
  }
  /** Applique la neige procédurale à la couleur, la pente et la rugosité du pixel (part k). */
  float uLumps = 1.0;
  void snowFx(inout vec3 col, inout vec3 n, inout float rough, float k) {
    if (uFxSnow <= 0.0 || k <= 0.01) return;
    float kk = k * uFxSnow;
    vec4 sd = snowDetail(vXZ);
    col *= mix(vec3(1.0), mix(vec3(1.04, 1.02, 0.97), vec3(0.88, 0.94, 1.05), sd.x), kk);
    n.xy += sd.yz * kk;
    gCrest = sd.w * kk;
    // Coussins : effacés quand un pixel couvre plus de 6 cm (au loin ils scintilleraient).
    float fw = max(abs(dFdx(vXZ)).x + abs(dFdx(vXZ)).y, abs(dFdy(vXZ)).x + abs(dFdy(vXZ)).y);
    float lk = kk * (1.0 - smoothstep(0.6, 1.6, fw)) * uLumps;
    if (lk > 0.01) {
      vec3 lp = snowLumps(vXZ, fw);
      n.xy += lp.xy * lk;
      // Creux : la lumière du ciel y entre moins, ils bleuissent.
      col *= mix(vec3(1.0), vec3(0.76, 0.83, 0.95), lp.z * lk);
    }
    // Paillettes : quelques grains très lisses et mal orientés renvoient le soleil (effacés au loin).
    vec2 cell = floor(vXZ * 55.0);
    float near = 1.0 - smoothstep(0.004, 0.02, length(fwidth(vXZ)));
    float glint = step(0.985, sHash(cell)) * near * kk;
    rough = mix(rough, 0.04, glint);
    n.xy += (vec2(sHash(cell + 3.1), sHash(cell + 7.7)) - 0.5) * 1.6 * glint;
  }
  /** Pente (dh/dx, dh/dz) d'une hauteur h calculée dans le shader, tirée de ses dérivées écran. */
  vec2 worldSlope(float h) {
    vec2 dx = dFdx(vXZ), dy = dFdy(vXZ);
    float det = dx.x * dy.y - dx.y * dy.x;
    if (abs(det) < 1e-10) return vec2(0.0);
    float hx = dFdx(h), hy = dFdy(h);
    return vec2(hx * dy.y - hy * dx.y, hy * dx.x - hx * dy.x) / det;
  }
  // Deux échelles de la même matière, mélangées selon le bruit m : la répétition disparaît.
  vec4 matter(float layer, float size, float m) {
    vec2 a = vXZ / size;
    vec2 b = mat2(0.79, 0.61, -0.61, 0.79) * vXZ / (size * 2.7) + 0.37;
    return mix(texture(tAlbedo, vec3(a, layer)), texture(tAlbedo, vec3(b, layer)), smoothstep(0.35, 0.65, m) * 0.7 + 0.12);
  }
  vec3 slope(float layer, float size) {
    vec3 s = texture(tSlope, vec3(vXZ / size, layer)).xyz;
    return vec3(s.xy * 2.0 - 1.0, s.z);
  }
`;

const NORMAL = /* glsl */ `
  normal = normalize(normal + (viewMatrix * vec4(gSlope.x, 0.0, gSlope.y, 0.0)).xyz * gSlope.w);
`;

/** Teinte, eau, neige et brillance d'une surface (voir SurfaceLook) : uniformes du matériau. */
const LOOK = /* glsl */ `
  uniform vec3 uTint;
  uniform float uWet;
  uniform float uSnow;
  uniform float uGloss;
  uniform float uRipple;
  uniform vec4 uColor;
  // Couleur propre d'une matière (rgb, part a) posée sur le grain du matériau de base.
  vec3 recolor(vec3 col, vec4 c) {
    float l = dot(col, vec3(0.3, 0.59, 0.11));
    // Le grain garde ses écarts, adoucis : un caillou clair ne devient pas un point blanc.
    return c.a > 0.0 ? mix(col, c.rgb * mix(1.0, l / 0.2, 0.6), c.a) : col;
  }
`;

function lookUniforms(look?: SurfaceLook): Record<string, THREE.IUniform> {
  const t = look?.tint ?? [1, 1, 1];
  const c = look?.color;
  return {
    uTint: { value: new THREE.Vector3(t[0], t[1], t[2]) },
    uWet: { value: look?.wet ?? 0 },
    uSnow: { value: look?.snow ?? 0 },
    uGloss: { value: look?.gloss ?? 0 },
    uRipple: { value: look?.ripples ?? 0 },
    uColor: { value: c ? new THREE.Vector4(c[0], c[1], c[2], 0.9) : new THREE.Vector4(0, 0, 0, 0) },
  };
}

function patch(mat: THREE.MeshStandardMaterial, tex: GroundTextures, key: string, vertex: [string, string], head: string, body: string, extra: Record<string, THREE.IUniform> = {}): void {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, extra, FX);
    sh.uniforms.tAlbedo = { value: tex.albedo };
    sh.uniforms.tSlope = { value: tex.normal };
    sh.uniforms.tMacro = { value: tex.macro };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vXZ;\n${vertex[0]}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvXZ = (modelMatrix * vec4(position, 1.0)).xz;\n${vertex[1]}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON}\n${head}`)
      .replace('#include <map_fragment>', body)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', NORMAL)
      // Neige translucide : plus de lumière à travers les crêtes, chaude au soleil bas (render/effects.ts).
      .replace('#include <lights_fragment_begin>', translucency('gSss * mix(0.45, 1.0 + 3.0 * gCrest, uFxGlow)', 'mix(vec3(0.55, 0.78, 1.0), vec3(1.0, 0.86, 0.7), gCrest * uFxGlow)', 0.35, 0.5));
  };
  mat.customProgramCacheKey = () => key;
}

/**
 * Chaussée. Attributs : aRoad = (u, s, usure, demi-largeur), aLine = (position de la trajectoire,
 * quantité de gomme).
 */
export function roadMaterial(tex: GroundTextures, look?: SurfaceLook): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  patch(
    mat,
    tex,
    'sol-route',
    ['attribute vec4 aRoad;\nattribute vec2 aLine;\nvarying vec4 vRoad;\nvarying vec2 vLine;', 'vRoad = aRoad;\nvLine = aLine;'],
    /* glsl */ `
      varying vec4 vRoad;
      varying vec2 vLine;
      ${LOOK}
      float h1(float n) { return fract(sin(n * 91.345) * 47453.5453); }
      float band(float d, float w) { float a = min(fwidth(d), 0.12) + 0.004; return 1.0 - smoothstep(w - a, w + a, abs(d)); }
    `,
    /* glsl */ `
      {
        float u = vRoad.x, s = vRoad.y, wear = vRoad.z, hw = vRoad.w;
        vec4 m1 = texture2D(tMacro, vXZ / 83.0);
        vec4 m2 = texture2D(tMacro, vXZ / 13.0 + 0.3);
        vec4 m3 = texture2D(tMacro, vec2(u, s) / vec2(11.0, 61.0));
        vec4 a = matter(0.0, 1.6, m2.r);
        vec3 col = a.rgb;
        float rough = a.a;
        vec3 n = slope(0.0, 1.6);
        float bump = 0.55 + 0.35 * wear;
        // Teintes : bandes de pose de l'enrobé, taches, zones claires où le liant est parti.
        float lane = step(0.0, u) * 0.07;
        float strip = h1(floor(s / 170.0) + 3.0) * 0.16;
        col *= 0.84 + lane + strip + (m1.r - 0.5) * 0.3 + (m2.g - 0.5) * 0.2 + (m3.a - 0.5) * 0.1;
        // Nuances de l'enrobé : plus chaud là où le liant domine, plus froid là où les granulats affleurent.
        col *= mix(vec3(1.03, 1.0, 0.96), vec3(0.97, 0.99, 1.03), smoothstep(0.3, 0.7, m1.a * 0.6 + m2.b * 0.4));
        col = mix(col, col * vec3(1.16, 1.12, 1.04), wear * smoothstep(0.4, 0.75, m1.g));
        // Réparations : rectangles d'enrobé plus récent, bordés d'un joint de bitume.
        float cell = floor(s / 16.0), r = h1(cell);
        float hole = 0.0, tar = 0.0;
        if (r < 0.1 + 0.55 * wear) {
          vec2 c = vec2((h1(cell + 7.0) - 0.5) * hw * 1.3, (cell + 0.5) * 16.0 + (h1(cell + 13.0) - 0.5) * 6.0);
          vec2 half2 = vec2(0.5 + h1(cell + 19.0) * 1.3, 0.8 + h1(cell + 23.0) * 3.0);
          vec2 q = abs(vec2(u, s) - c) - half2 + (m2.a - 0.5) * 0.05;
          float d = max(q.x, q.y);
          hole = 1.0 - smoothstep(-0.01, 0.01 + min(fwidth(d), 0.12), d);
          tar = band(d, 0.035);
        }
        col = mix(col, a.rgb * (0.6 + 0.12 * h1(cell + 31.0)), hole);
        rough = mix(rough, rough * 0.94, hole);
        // Fissures : fines dans les zones usées, certaines rebouchées au bitume.
        float worn = wear * (1.0 - hole) * smoothstep(0.5, 0.85, m1.g + (m2.r - 0.5) * 0.8);
        float cr = texture2D(tMacro, vXZ / 7.3).b;
        float crw = 0.09 + 6.0 * min(fwidth(cr), 0.1);
        float crack = (1.0 - smoothstep(0.0, crw, cr)) * worn;
        col *= 1.0 - crack * 0.55;
        // Relief des fissures : les lèvres s'inclinent vers le fond (deux lectures de plus, seulement là où c'est usé).
        vec2 crackSlope = vec2(0.0);
        if (worn > 0.02) {
          float e = 0.025;
          float cx = 1.0 - smoothstep(0.0, crw, texture2D(tMacro, (vXZ + vec2(e, 0.0)) / 7.3).b);
          float cz = 1.0 - smoothstep(0.0, crw, texture2D(tMacro, (vXZ + vec2(0.0, e)) / 7.3).b);
          crackSlope = vec2(cx, cz) * worn - crack;
        }
        float seal = band(u - (h1(floor(s / 90.0)) - 0.5) * hw * 1.2 - (m3.g - 0.5) * 1.6, 0.028) * step(0.45, h1(floor(s / 90.0) + 5.0)) * smoothstep(0.2, 0.5, wear);
        tar = max(tar, seal);
        // Joint central de pose.
        col *= 1.0 - band(u + (m2.r - 0.5) * 0.02, 0.012) * 0.45;
        col = mix(col, vec3(0.012), tar * 0.85);
        rough = mix(rough, 0.5, tar);
        // Gomme déposée sur la trajectoire, en deux traces, et poussière claire sur les bords.
        float dl = u - vLine.x + (m3.r - 0.5) * 0.5;
        float tracks = exp(-pow((abs(dl) - 0.8) / 0.42, 2.0)) + 0.55 * exp(-pow(dl / 1.7, 2.0));
        float rub = clamp(tracks * vLine.y * (0.7 + m3.a * 0.6), 0.0, 1.0);
        col *= 1.0 - rub * 0.5;
        rough = mix(rough, 0.68, rub * 0.7);
        bump *= 1.0 - rub * 0.45;
        float dust = smoothstep(hw - 1.5, hw, abs(u) + (m2.g - 0.5) * 1.3);
        col = mix(col, vec3(0.19, 0.155, 0.11), dust * 0.38);
        // Lignes blanches de bord, peintes sur le grain et usées.
        float ln = band(abs(u) - (hw - 0.275), 0.075);
        float worn2 = smoothstep(0.2, 0.42, m2.a * 0.5 + m2.g * 0.35 + n.z * 0.35 - wear * 0.18 - rub * 0.2);
        float paint = ln * mix(0.35, 1.0, worn2);
        col = mix(col, vec3(0.62, 0.61, 0.57) * (0.8 + 0.25 * m2.r), paint * 0.93);
        rough = mix(rough, 0.62, paint);
        // Matière (asphalte mouillé, glace, béton) : teinte, eau en flaques, givre, brillance.
        col = recolor(col * uTint, uColor);
        float puddle = smoothstep(0.42, 0.72, m1.b * 0.55 + m2.a * 0.45 - abs(u) / hw * 0.15);
        float wet = uWet * (0.7 + 0.3 * puddle);
        col *= 1.0 - 0.5 * wet;
        rough = mix(rough, 0.07, wet * (0.55 + 0.45 * puddle));
        bump *= 1.0 - 0.7 * uWet * puddle;
        float frost = uSnow * smoothstep(0.25, 0.85, m2.g * 0.6 + m3.b * 0.3 + abs(u) / hw * 0.45);
        col = mix(col, vec3(0.78, 0.82, 0.88), frost);
        // Glace (zones réelles de la piste) : noire et transparente au milieu, bulles et fêlures blanches.
        float ice = uGloss * uFxIce * (1.0 - frost);
        if (ice > 0.0) {
          col = mix(col, col * vec3(0.55, 0.68, 0.85), ice * 0.8);
          float fel = 1.0 - smoothstep(0.0, 0.05 + 4.0 * min(fwidth(cr), 0.1), abs(texture2D(tMacro, vXZ / 3.1 + 0.4).b - 0.08));
          col = mix(col, vec3(0.75, 0.82, 0.9), fel * 0.55 * ice);
          rough = mix(rough, 0.25, fel * ice);
        }
        rough = mix(rough, 0.05, uGloss * (1.0 - frost));
        rough = mix(rough, 0.025, ice);
        rough = mix(rough, 0.7, frost);
        gSss = frost;
        snowFx(col, n, rough, frost);
        diffuseColor.rgb *= col * mix(0.72, 1.08, n.z);
        gRough = clamp(rough, uWet > 0.0 || uGloss > 0.0 ? 0.02 : 0.3, 1.0);
        gSlope = vec4(n.xy + crackSlope * 0.9 / max(bump, 0.2), 0.0, bump * (1.0 - tar * 0.8));
      }
    `,
    lookUniforms(look),
  );
  return mat;
}

/**
 * Bas-côtés et terrain : herbe, terre et graviers mélangés. Attribut aVerge = (distance au bord de
 * la chaussée, présence de graviers 0..1, début des graviers, ombre des arbres).
 */
export function vergeMaterial(tex: GroundTextures): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  patch(
    mat,
    tex,
    'sol-bas-cote',
    ['attribute vec4 aVerge;\nattribute vec4 aTint;\nvarying vec4 vVerge;\nvarying vec4 vTint;', 'vVerge = aVerge;\nvTint = aTint;'],
    'varying vec4 vVerge;\nvarying vec4 vTint;',
    /* glsl */ `
      {
        vec4 m1 = texture2D(tMacro, vXZ / 97.0);
        vec4 m2 = texture2D(tMacro, vXZ / 11.0);
        vec4 m3 = texture2D(tMacro, vXZ / 3.1);
        float edge = vVerge.x;
        float fringe = (m2.a - 0.5) * 0.7 + (m3.g - 0.5) * 0.7;
        vec4 grass = matter(1.0, 2.2, m2.g);
        vec4 dirt = matter(3.0, 2.6, m2.r);
        // Herbe : du vert frais au jaune sec selon l'endroit ; tondue près de la piste.
        vec3 g = grass.rgb * mix(vec3(0.98, 0.9, 0.86), vec3(1.55, 1.12, 0.95), smoothstep(0.3, 0.8, m1.r * 0.7 + m2.g * 0.3));
        g *= 0.8 + (m1.g - 0.5) * 0.35 + m2.r * 0.35;
        // Terre : au ras de l'asphalte, en plaques, et là où les voitures sortent.
        float bare = 1.0 - smoothstep(0.05, 0.75, edge + fringe);
        float patches = smoothstep(0.66, 0.8, m1.a * 0.45 + m2.g * 0.35 + m3.a * 0.3);
        float wD = clamp(max(bare, patches * 0.85), 0.0, 1.0);
        // La transition suit le relief : l'herbe dépasse de la terre brin par brin.
        vec3 nG = slope(1.0, 2.2), nD = slope(3.0, 2.6);
        wD = smoothstep(0.3, 0.7, wD + (nD.z - nG.z) * 0.5);
        vec3 col = mix(g, dirt.rgb, wD);
        vec3 n = mix(nG, nD, wD);
        float rough = mix(grass.a, dirt.a, wD);
        float bump = 0.8;
        // Bac à graviers, bord irrégulier.
        float inside = edge - vVerge.z + fringe * 0.6;
        float wS = smoothstep(-0.12, 0.12, inside) * smoothstep(0.4, 0.6, vVerge.y + fringe * 0.4);
        if (wS > 0.001) {
          vec4 gr = matter(2.0, 1.3, m2.r);
          vec3 nS = slope(2.0, 1.3);
          vec3 c = gr.rgb * (0.9 + (m1.g - 0.5) * 0.25 + (m2.g - 0.5) * 0.2);
          col = mix(col, c, wS);
          n = mix(n, nS, wS);
          rough = mix(rough, gr.a, wS);
          bump = mix(bump, 1.0, wS);
        }
        // Autre matière posée par la piste (sable, boue, neige) : couleur prémultipliée (rgb) et part (a),
        // un peu irrégulière pour que le grain du sol d'origine perce par endroits.
        float part = vTint.a * clamp(0.8 + (m2.g - 0.5) * 0.6 + n.z * 0.2, 0.0, 1.0);
        vec3 tc = vTint.rgb / max(vTint.a, 1e-3);
        float lum = dot(col, vec3(0.3, 0.59, 0.11));
        // Couleur très claire = neige : on prend la texture de neige, poudreuse (bosselée, mate).
        float snowy = smoothstep(0.7, 0.8, min(tc.r, min(tc.g, tc.b)));
        vec4 sn = matter(4.0, 2.2, m2.b);
        vec3 over = mix(tc * mix(lum / 0.2, 1.0, 0.6), sn.rgb * (0.96 + m1.r * 0.06), snowy);
        col = mix(col, over, part);
        n = mix(n, slope(4.0, 2.2), part * snowy);
        rough = mix(rough, mix(0.8, sn.a, snowy), part);
        gSss = part * snowy;
        snowFx(col, n, rough, part * snowy);
        diffuseColor.rgb *= col * mix(0.6, 1.1, n.z) * mix(vVerge.w, 1.0, part * 0.5);
        gRough = rough;
        gSlope = vec4(n.xy, 0.0, bump);
      }
    `,
  );
  return mat;
}

/**
 * Route de rallye en terre battue. Mêmes attributs que la chaussée : aRoad = (u, s, usure,
 * demi-largeur), aLine = (trajectoire, passages). Deux ornières tassées et sombres suivent la
 * trajectoire ; les graviers roulés s'accumulent au milieu et en bourrelet sur les bords.
 */
export function dirtRoadMaterial(tex: GroundTextures, look?: SurfaceLook): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  patch(
    mat,
    tex,
    'sol-terre',
    ['attribute vec4 aRoad;\nattribute vec2 aLine;\nvarying vec4 vRoad;\nvarying vec2 vLine;', 'vRoad = aRoad;\nvLine = aLine;'],
    /* glsl */ `
      varying vec4 vRoad;
      varying vec2 vLine;
      ${LOOK}
    `,
    /* glsl */ `
      {
        float u = vRoad.x, s = vRoad.y, hw = vRoad.w;
        vec4 m1 = texture2D(tMacro, vXZ / 71.0);
        vec4 m2 = texture2D(tMacro, vXZ / 9.0 + 0.2);
        vec4 m3 = texture2D(tMacro, vec2(u, s) / vec2(5.0, 37.0));
        vec4 dirt = matter(3.0, 2.4, m2.r);
        vec4 grav = matter(2.0, 1.1, m2.g);
        vec3 nD = slope(3.0, 2.4), nG = slope(2.0, 1.1);
        // Ornières : les deux traces de roues de part et d'autre de la trajectoire (pas sur l'accotement).
        float side = smoothstep(hw - 0.2, hw + 0.6, abs(u));
        float dl = u - vLine.x + (m3.r - 0.5) * 0.6;
        float ruts = exp(-pow((abs(dl) - 0.8) / 0.38, 2.0)) * (0.55 + 0.45 * vLine.y) * (1.0 - side);
        // Graviers roulés : au milieu, entre les traces, et éparpillés vers les bords et l'accotement,
        // en nappe irrégulière (pas en bourrelet) : la route se prolonge sur les côtés.
        float edge = smoothstep(hw - 1.6, hw + 0.4, abs(u) + (m2.a - 0.5) * 1.2);
        float g = clamp(0.2 + 0.3 * edge + (m1.g - 0.5) * 0.7 + (m3.a - 0.5) * 0.5 - ruts * 0.75, 0.0, 1.0);
        g = smoothstep(0.25, 0.75, g + (nG.z - nD.z) * 0.4);
        vec3 col = mix(dirt.rgb * vec3(1.1, 1.0, 0.9), grav.rgb, g);
        // Terre tassée des traces : plus sombre et plus lisse ; poussière claire ailleurs.
        col *= 1.0 - ruts * 0.28;
        col *= 0.88 + (m1.r - 0.5) * 0.3 + (m2.b - 0.5) * 0.12;
        col = mix(col, col * vec3(1.18, 1.1, 0.98), smoothstep(0.55, 0.85, m1.a) * (1.0 - ruts));
        // Accotement : terre moins tassée, un peu plus sombre et plus rugueuse.
        col *= 1.0 - side * 0.08;
        vec3 n = mix(nD, nG, g);
        float rough = mix(dirt.a, grav.a, g) * (1.0 - ruts * 0.1);
        // Sable : rides de vent, pente douce au vent et raide sous le vent, effacées dans les traces.
        if (uRipple > 0.0) {
          vec2 wd = vec2(0.83, 0.55);
          float ph = dot(vXZ, wd) * 1.45 + (m2.r - 0.5) * 2.2 + (m1.g - 0.5) * 4.0 + (m3.b - 0.5) * 0.6;
          float r = fract(ph);
          float up = step(r, 0.72);
          float hR = up > 0.5 ? r / 0.72 : (1.0 - r) / 0.28;
          float k = uRipple * (1.0 - ruts * 0.9) * (1.0 - smoothstep(0.35, 0.9, fwidth(ph)));
          n.xy -= wd * (up > 0.5 ? 0.35 : -0.9) * k;
          col *= 1.0 + (hR - 0.55) * 0.14 * k;
        }
        // Matière (gravier, boue, sable, neige) : couleur, eau dans les ornières, neige tassée.
        col = recolor(col * uTint, uColor);
        float wet = uWet * (0.6 + 0.4 * ruts);
        col *= 1.0 - 0.4 * wet;
        rough = mix(rough, 0.25, wet * ruts);
        // Neige : poudreuse et très blanche entre les traces et sur les bords, tassée, gris bleuté
        // et plus lisse dans les ornières, avec les sculptures des pneus ; la terre perce à peine.
        vec4 sn = matter(4.0, 2.0, m2.b);
        vec3 nS = slope(4.0, 2.0);
        float packed = clamp(ruts * 1.2 + (m3.g - 0.5) * 0.3, 0.0, 1.0);
        // Sculptures des pneus : pavés obliques, bien marqués quand les ornières sont allumées.
        float lugs = smoothstep(0.35, 0.5, abs(fract(s * 2.6 + sign(dl) * u * 0.8) - 0.5));
        float tread = lugs * packed * mix(0.06, 0.16, uFxRuts);
        vec3 snowCol = sn.rgb * mix(vec3(1.0), vec3(0.78, 0.82, 0.89) * mix(1.0, 0.8, uFxRuts), packed) * (0.95 + m1.r * 0.08) * (1.0 - tread);
        // Ornières tassées : 6 cm de creux, neige repoussée en bourrelet de part et d'autre.
        float rim = exp(-pow((abs(dl) - 1.3) / 0.22, 2.0)) * (1.0 - side) * (0.55 + 0.45 * vLine.y);
        snowCol *= 1.0 + rim * 0.06 * uFxRuts;
        // Référence : traces creusées et lustrées, striées dans le sens de la marche ; entre elles, une
        // bande de poudreuse plus haute ; quelques mottes arrachées par les pneus sur le tassé.
        float hump = exp(-pow(dl / 0.42, 2.0)) * (1.0 - side) * (0.55 + 0.45 * vLine.y);
        float streak = sNoise(vec2(dl * 22.0, s * 0.06)) * 0.6 + sNoise(vec2(dl * 55.0, s * 0.11)) * 0.4;
        vec2 cc = vec2(u, s) * vec2(2.6, 1.6);
        vec2 cf = fract(cc) - 0.5 + (vec2(sHash(floor(cc) + 1.3), sHash(floor(cc) + 4.1)) - 0.5) * 0.5;
        float clod = step(0.9, sHash(floor(cc))) * smoothstep(0.32, 0.05, length(cf * vec2(1.0, 1.4))) * packed * uFxRuts;
        snowCol *= 1.0 - packed * (streak - 0.45) * 0.4 * uFxRuts;
        snowCol = mix(snowCol, sn.rgb * 1.06, clod * 0.8);
        float rutH = -ruts * 0.14 + rim * 0.06 + hump * 0.06 - lugs * packed * 0.006 - packed * streak * 0.006 + clod * 0.04;
        vec2 rutSlope = uFxRuts > 0.0 ? -worldSlope(rutH) * uFxRuts : vec2(0.0);
        float cover = uSnow * clamp(1.0 - packed * 0.08 + (m2.g - 0.5) * 0.25, 0.0, 1.0);
        col = mix(col, snowCol, cover);
        n = mix(n, nS * vec3(mix(1.0, 0.4, packed), mix(1.0, 0.4, packed), 1.0), cover);
        rough = mix(rough, mix(sn.a, mix(0.42, 0.3, uFxRuts), packed), cover);
        n.xy += rutSlope * cover * 2.5;
        gSss = cover * (1.0 - 0.5 * packed);
        // Neige rejetée en tas sur les bords de la chaussée (la lame et les roues l'y poussent).
        uLumps = mix(0.8, 1.6, edge);
        snowFx(col, n, rough, cover * (1.0 - packed) * mix(1.0, 1.25, hump));
        diffuseColor.rgb *= col * mix(0.68, 1.08, n.z);
        gRough = clamp(rough, uWet > 0.0 || uSnow > 0.0 ? 0.2 : 0.55, 1.0);
        gSlope = vec4(n.xy, 0.0, mix(1.0, 0.55, ruts) * (1.0 - 0.3 * cover));
      }
    `,
    lookUniforms(look),
  );
  return mat;
}

/**
 * Traces de pneus : un ruban posé sur le sol, éclairé comme lui et fait des mêmes textures.
 * aMark = (position en travers, ±1 = flancs du pneu ; distance le long de la trace ; intensité ;
 * part de glisse), aTone = (couleur du fond ; nature : 0 gomme, 0,5 terre, 1 neige), aInfo =
 * (direction « droite » de la trace en x et z ; numéro du morceau ; bourrelet).
 */
export function tyreMarkMaterial(tex: GroundTextures, head: THREE.IUniform<number>, capacity: THREE.IUniform<number>): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  patch(
    mat,
    tex,
    'sol-trace',
    [
      'attribute vec4 aMark;\nattribute vec4 aTone;\nattribute vec4 aInfo;\nuniform float uHead, uCap;\nvarying vec4 vMark;\nvarying vec4 vTone;\nvarying vec3 vInfo;\nvarying float vOld;',
      // Les plus anciennes s'effacent doucement avant que leur place soit reprise.
      'vMark = aMark;\nvTone = aTone;\nvInfo = aInfo.xyw;\nvOld = 1.0 - smoothstep(uCap * 0.7, uCap * 0.97, uHead - aInfo.z);',
    ],
    'varying vec4 vMark;\nvarying vec4 vTone;\nvarying vec3 vInfo;\nvarying float vOld;',
    /* glsl */ `
      {
        float u = vMark.x, s = vMark.y, I = clamp(vMark.z, 0.0, 1.0) * vOld, smear = vMark.w;
        float au = abs(u), px = fwidth(u) + 1e-4;
        vec2 across = normalize(vInfo.xy + 1e-5), along = vec2(across.y, -across.x);
        // Le détail fin disparaît quand il devient plus petit que le pixel.
        float near = 1.0 - smoothstep(0.03, 0.12, fwidth(s));
        vec4 streak = texture2D(tMacro, vec2(u * 0.11 + 0.3, s / 23.0));
        vec4 blot = texture2D(tMacro, vXZ / 2.3);
        // Sculptures : trois rainures en long et des pavés en travers, étirés quand le pneu glisse.
        float groove = (1.0 - smoothstep(0.05, 0.1 + px, abs(abs(u) - 0.34))) * near;
        float phase = fract(s * 9.0 + au * 0.7);
        float lug = smoothstep(0.42, 0.5, abs(phase - 0.5) + 0.12) * near * (1.0 - smear);
        vec3 col;
        float a, rough, bump = 1.0;
        vec2 sl;
        if (vTone.a < 0.25) {
          // Gomme : elle prend d'abord sur les sommets du grain, puis bouche les creux.
          vec3 n = slope(0.0, 1.6);
          float body = 1.0 - smoothstep(0.86 - px, 1.0, au);
          float edge = 0.78 + 0.22 * smoothstep(0.45, 0.8, au);
          float tex2 = mix(0.55 + 0.45 * smoothstep(0.35, 0.8, n.z), 1.0, I * 0.6);
          a = body * edge * I * tex2 * (0.78 + 0.44 * streak.a) * (1.0 - groove * 0.45) * (1.0 - lug * 0.25);
          a = min(a, 0.9);
          col = vTone.rgb;
          // À peine plus lisse que l'enrobé : un léger reflet, pas un miroir face au soleil.
          rough = mix(0.86, 0.74, I);
          sl = n.xy * (1.0 - 0.35 * I);
          bump = 0.8;
        } else {
          bool snow = vTone.a > 0.75;
          float layer = snow ? 4.0 : 3.0;
          float wob = (blot.a - 0.5) * 0.22;
          float in2 = 1.0 - smoothstep(0.84, 1.06 + px, au + wob);
          // Bourrelet : matière repoussée sur les bords, plus haute quand le pneu glisse ou laboure.
          float ridge = smoothstep(0.86, 1.1, au + wob) * (1.0 - smoothstep(1.2, 1.68, au + wob * 1.6));
          float heap = ridge * (0.45 + 0.55 * vInfo.z) * (0.6 + 0.8 * blot.r);
          vec4 m = matter(layer, 1.3, blot.g);
          vec3 n = slope(layer, 1.3);
          vec3 floorCol = vTone.rgb * (snow ? mix(0.75, 1.25, dot(m.rgb, vec3(0.33)) / 0.75) : mix(0.7, 1.15, smoothstep(0.04, 0.3, dot(m.rgb, vec3(0.33)))));
          floorCol *= 1.0 - 0.22 * groove * (1.0 - smear) - (snow ? 0.2 : 0.42) * lug + (snow ? 0.16 : 0.7) * (streak.a - 0.5) * smear;
          vec3 heapCol = snow ? m.rgb * 1.04 : m.rgb * mix(vec3(1.0), vTone.rgb / 0.05, 0.6) * 1.25;
          col = mix(heapCol, floorCol, in2);
          a = max(in2 * (snow ? I * 0.94 : min(1.0, I * 1.3) * 0.92), min(1.0, heap * (snow ? 0.8 : 1.5)) * I);
          rough = snow ? mix(0.8, 0.45, in2) : mix(0.95, 0.74, in2);
          // Pente du creux : descend vers le milieu sur les flancs, remonte hors du bourrelet.
          float wall = smoothstep(0.62, 0.95, au + wob) * (1.0 - smoothstep(0.95, 1.2, au + wob));
          float back = smoothstep(1.15, 1.35, au + wob) * (1.0 - smoothstep(1.45, 1.68, au + wob));
          float dh = (wall * (0.55 + 0.35 * vInfo.z) - back * 0.4 * (0.4 + vInfo.z)) * sign(u) * I * (snow ? 1.0 : 1.7);
          float dl = (phase < 0.5 ? 1.0 : -1.0) * lug * (snow ? 0.3 : 0.6) * in2 * I;
          sl = n.xy * mix(0.9, 0.35, in2 * (1.0 - smear * 0.5)) - across * dh - along * dl;
          col *= mix(1.0, 0.72, wall * I) * mix(0.7, 1.05, n.z);
        }
        if (a < 0.004) discard;
        diffuseColor = vec4(col, a);
        gRough = rough;
        gSlope = vec4(sl, 0.0, bump);
      }
    `,
    { uHead: head, uCap: capacity },
  );
  return mat;
}
