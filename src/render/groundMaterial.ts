/**
 * Matériaux des sols : MeshStandardMaterial (lumière, ombres, reflets et brume de Three.js)
 * dont la couleur, la rugosité et le relief sont calculés dans le shader à partir des textures
 * tuilables. Les textures sont plaquées en coordonnées du monde, à deux échelles tournées l'une
 * par rapport à l'autre, puis teintées par un bruit à grande échelle : pas de motif visible.
 */
import * as THREE from 'three';
import type { SurfaceLook } from '../physics/ground';
import type { GroundTextures } from './textures';

const COMMON = /* glsl */ `
  precision highp sampler2DArray;
  uniform sampler2DArray tAlbedo;
  uniform sampler2DArray tSlope;
  uniform sampler2D tMacro;
  varying vec2 vXZ;
  vec4 gSlope;
  float gRough;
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
  uniform vec4 uColor;
  // Couleur propre d'une matière (rgb, part a) posée sur le grain du matériau de base.
  vec3 recolor(vec3 col, vec4 c) {
    float l = dot(col, vec3(0.3, 0.59, 0.11));
    return c.a > 0.0 ? mix(col, c.rgb * (l / 0.2), c.a) : col;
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
    uColor: { value: c ? new THREE.Vector4(c[0], c[1], c[2], 0.9) : new THREE.Vector4(0, 0, 0, 0) },
  };
}

function patch(mat: THREE.MeshStandardMaterial, tex: GroundTextures, key: string, vertex: [string, string], head: string, body: string, extra: Record<string, THREE.IUniform> = {}): void {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, extra);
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
      .replace('#include <normal_fragment_maps>', NORMAL);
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
        float crack = (1.0 - smoothstep(0.0, 0.09 + 6.0 * min(fwidth(cr), 0.1), cr)) * worn;
        col *= 1.0 - crack * 0.55;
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
        rough = mix(rough, 0.05, uGloss * (1.0 - frost));
        rough = mix(rough, 0.7, frost);
        diffuseColor.rgb *= col * mix(0.72, 1.08, n.z);
        gRough = clamp(rough, uWet > 0.0 || uGloss > 0.0 ? 0.04 : 0.3, 1.0);
        gSlope = vec4(n.xy, 0.0, bump * (1.0 - tar * 0.8));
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
        float tread = smoothstep(0.35, 0.5, abs(fract(s * 2.6 + sign(dl) * u * 0.8) - 0.5)) * packed * 0.06;
        vec3 snowCol = sn.rgb * mix(vec3(1.0), vec3(0.8, 0.83, 0.88), packed) * (0.95 + m1.r * 0.08) * (1.0 - tread);
        float cover = uSnow * clamp(1.0 - packed * 0.08 + (m2.g - 0.5) * 0.25, 0.0, 1.0);
        col = mix(col, snowCol, cover);
        n = mix(n, nS * vec3(mix(1.0, 0.4, packed), mix(1.0, 0.4, packed), 1.0), cover);
        rough = mix(rough, mix(sn.a, 0.42, packed), cover);
        diffuseColor.rgb *= col * mix(0.68, 1.08, n.z);
        gRough = clamp(rough, uWet > 0.0 || uSnow > 0.0 ? 0.2 : 0.55, 1.0);
        gSlope = vec4(n.xy, 0.0, mix(1.0, 0.55, ruts) * (1.0 - 0.3 * cover));
      }
    `,
    lookUniforms(look),
  );
  return mat;
}
