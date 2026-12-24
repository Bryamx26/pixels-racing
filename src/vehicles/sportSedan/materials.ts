import * as THREE from 'three';

/**
 * Matériaux PBR de la berline. Ils réagissent à `scene.environment` (reflets) quand la scène
 * en a une ; le rendu 3D du jeu en fournit une (ciel et sol flous).
 */
export interface SedanMaterials {
  paint: THREE.MeshPhysicalMaterial;
  blackGloss: THREE.MeshPhysicalMaterial;
  blackMatte: THREE.MeshStandardMaterial;
  grille: THREE.MeshStandardMaterial;
  cavity: THREE.MeshStandardMaterial;
  chromeDark: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  lensClear: THREE.MeshPhysicalMaterial;
  tyre: THREE.MeshStandardMaterial;
  tyreWall: THREE.MeshStandardMaterial;
  rim: THREE.MeshStandardMaterial;
  rimMachined: THREE.MeshStandardMaterial;
  disc: THREE.MeshStandardMaterial;
  caliper: THREE.MeshPhysicalMaterial;
  exhaust: THREE.MeshStandardMaterial;
  seal: THREE.MeshStandardMaterial;
  interior: THREE.MeshStandardMaterial;
  leather: THREE.MeshStandardMaterial;
  trimCarbon: THREE.MeshStandardMaterial;
  /** Pavillon noir (aspect carbone verni). */
  roof: THREE.MeshPhysicalMaterial;
  /** Vitres opaques des niveaux de détail sans habitacle. */
  glassDark: THREE.MeshPhysicalMaterial;
  /** Envers de la coque, vu à travers les vitres. */
  lining: THREE.MeshStandardMaterial;
  screen: THREE.MeshStandardMaterial;
  /** Feux (émissifs, pilotés par SedanLights). */
  headLed: THREE.MeshStandardMaterial;
  headBeam: THREE.MeshStandardMaterial;
  tail: THREE.MeshStandardMaterial;
  brake: THREE.MeshStandardMaterial;
  turnL: THREE.MeshStandardMaterial;
  turnR: THREE.MeshStandardMaterial;
  reverse: THREE.MeshStandardMaterial;
  housing: THREE.MeshStandardMaterial;
  /** Fond rouge fumé des feux arrière. */
  tailLens: THREE.MeshStandardMaterial;
  plate: THREE.MeshStandardMaterial;
}

export interface SedanColors {
  /** Couleur de la carrosserie (bleu électrique métallisé par défaut). */
  color?: THREE.ColorRepresentation;
  metallic?: boolean;
  caliper?: THREE.ColorRepresentation;
}

/** Coordonnées de la pièce (m) transmises au fragment shader, pour les motifs procéduraux. */
function objectSpace(sh: THREE.WebGLProgramParametersWithUniforms, head: string): void {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vObj;\n${head}`);
}

/**
 * Peinture métallisée : paillettes d'aluminium orientées au hasard sous le vernis. Elles
 * s'effacent quand elles deviennent plus petites qu'un pixel (pas de scintillement au loin).
 */
function flakes(m: THREE.MeshPhysicalMaterial): THREE.MeshPhysicalMaterial {
  m.onBeforeCompile = (sh) => {
    objectSpace(sh, 'vec3 h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }');
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      /* glsl */ `
      {
        vec3 cell = vObj * 650.0;
        float px = max(length(dFdx(cell)), length(dFdy(cell)));
        float seen = 1.0 - smoothstep(0.5, 1.8, px);
        if (seen > 0.0) normal = normalize(normal + (h3(floor(cell) + 200.0) - 0.5) * 0.34 * seen);
      }`,
    );
    // Couleur plus profonde sur les bords, plus claire de face (effet des paillettes).
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', 'diffuseColor.rgb *= mix(0.62, 1.12, pow(saturate(dot(normal, normalize(vViewPosition))), 1.4));\n#include <lights_physical_fragment>');
  };
  m.customProgramCacheKey = () => 'peinture';
  return m;
}

/** Tissu de carbone (sergé 2×2) sous vernis. */
function carbon<T extends THREE.MeshStandardMaterial>(m: T): T {
  m.onBeforeCompile = (sh) => {
    objectSpace(sh, '');
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <map_fragment>',
      /* glsl */ `
      {
        vec2 w = vObj.xz * 420.0;
        float px = max(length(dFdx(w)), length(dFdy(w)));
        float over = step(2.0, mod(floor(w.x) + floor(w.y), 4.0));
        float thread = over > 0.5 ? abs(fract(w.y) - 0.5) : abs(fract(w.x) - 0.5);
        diffuseColor.rgb *= mix(mix(0.8, 1.7, over) * (1.15 - thread), 1.12, smoothstep(0.3, 1.0, px));
      }`,
    );
  };
  m.customProgramCacheKey = () => 'carbone';
  return m;
}

/** Relief du pneu (u autour, v le long du profil) : pavés, lamelles et flancs gravés. */
let tyreBump: THREE.CanvasTexture | null = null;
function tyreRelief(): THREE.CanvasTexture {
  if (tyreBump) return tyreBump;
  const W = 256, H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#b0b0b0';
  g.fillRect(0, 0, W, H);
  // Bande de roulement au milieu du profil (v 0,28 à 0,72) : rainures obliques et lamelles.
  g.strokeStyle = '#1c1c1c';
  for (let k = -1; k <= 4; k++) {
    g.lineWidth = 7;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(k * 64 + 20, H / 2 + s * 34);
      g.quadraticCurveTo(k * 64 + 44, H / 2 + s * 70, k * 64 + 50, H / 2 + s * 124);
      g.stroke();
    }
    g.lineWidth = 2;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(k * 64 + 52, H / 2 + s * 38);
      g.lineTo(k * 64 + 74, H / 2 + s * 104);
      g.stroke();
    }
  }
  // Flancs : cordons circulaires et stries radiales.
  for (const s of [-1, 1]) {
    for (const [d, w, l] of [[150, 3, '#e8e8e8'], [196, 2, '#dcdcdc'], [232, 5, '#e8e8e8']] as const) {
      g.fillStyle = l;
      g.fillRect(0, H / 2 + s * d - w / 2, W, w);
    }
    g.fillStyle = '#c4c4c4';
    for (let x = 0; x < W; x += 8) g.fillRect(x, H / 2 + s * 172 - 9, 3, 18);
  }
  tyreBump = new THREE.CanvasTexture(c);
  tyreBump.wrapS = THREE.RepeatWrapping;
  tyreBump.repeat.set(16, 1);
  tyreBump.anisotropy = 8;
  return tyreBump;
}

export function createMaterials(o: SedanColors = {}): SedanMaterials {
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const emissive = (color: string, intensity: number) => std({ color: '#1a1a1a', emissive: color, emissiveIntensity: intensity, roughness: 0.3 });
  return {
    paint: flakes(new THREE.MeshPhysicalMaterial({
      color: o.color ?? 0x1262f0,
      metalness: o.metallic === false ? 0.05 : 0.72,
      roughness: 0.31,
      clearcoat: 1,
      clearcoatRoughness: 0.035,
    })),
    blackGloss: new THREE.MeshPhysicalMaterial({ color: 0x050608, metalness: 0, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 0.7 }),
    blackMatte: std({ color: 0x141517, roughness: 0.82, metalness: 0 }),
    grille: std({ color: 0x08090a, roughness: 0.5, metalness: 0 }),
    cavity: std({ color: 0x030304, roughness: 0.9, metalness: 0, side: THREE.DoubleSide }),
    chromeDark: std({ color: 0x3a3d44, roughness: 0.18, metalness: 1 }),
    metal: std({ color: 0xb8bcc4, roughness: 0.3, metalness: 1 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x07090b, metalness: 0, roughness: 0.02, transparent: true, opacity: 0.6, specularIntensity: 1, ior: 1.52 }),
    lensClear: new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.02, transparent: true, opacity: 0.12, clearcoat: 1, envMapIntensity: 1.2, depthWrite: false }),
    tyre: std({ color: 0x17171a, roughness: 0.88, metalness: 0, bumpMap: tyreRelief(), bumpScale: 2.2 }),
    tyreWall: std({ color: 0x1b1b1e, roughness: 0.78, metalness: 0 }),
    rim: std({ color: 0x191b1f, roughness: 0.32, metalness: 0.85 }),
    rimMachined: std({ color: 0xc9ccd2, roughness: 0.22, metalness: 1 }),
    disc: std({ color: 0x9a9ca1, roughness: 0.34, metalness: 1 }),
    caliper: new THREE.MeshPhysicalMaterial({ color: o.caliper ?? 0xc9a227, roughness: 0.3, metalness: 0.2, clearcoat: 1 }),
    exhaust: std({ color: 0x6d7178, roughness: 0.25, metalness: 1, side: THREE.DoubleSide }),
    seal: std({ color: 0x050506, roughness: 0.8, metalness: 0 }),
    interior: std({ color: 0x2b2b2f, roughness: 0.85, metalness: 0 }),
    leather: std({ color: 0x8a4a22, roughness: 0.6, metalness: 0 }),
    roof: carbon(new THREE.MeshPhysicalMaterial({ color: 0x101216, roughness: 0.42, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 })),
    glassDark: new THREE.MeshPhysicalMaterial({ color: 0x07090c, roughness: 0.06, clearcoat: 1 }),
    lining: std({ color: 0x202023, roughness: 0.95, metalness: 0, side: THREE.BackSide }),
    trimCarbon: carbon(std({ color: 0x202226, roughness: 0.32, metalness: 0.4 })),
    screen: std({ color: 0x050608, emissive: 0x2a6fd8, emissiveIntensity: 0.12, roughness: 0.2 }),
    headLed: emissive('#e8f4ff', 2.2),
    headBeam: emissive('#ffffff', 0.15),
    tail: emissive('#ff1a1a', 0.9),
    brake: emissive('#ff1010', 0.25),
    turnL: emissive('#ff9a10', 0.05),
    turnR: emissive('#ff9a10', 0.05),
    reverse: emissive('#ffffff', 0.02),
    tailLens: std({ color: 0x2a0306, emissive: '#ff1a1a', emissiveIntensity: 0.07, roughness: 0.25, metalness: 0.2 }),
    housing: std({ color: 0x3a3e46, roughness: 0.35, metalness: 0.6 }),
    plate: std({ color: 0xf2f2f2, roughness: 0.5, metalness: 0 }),
  };
}
