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

export function createMaterials(o: SedanColors = {}): SedanMaterials {
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const emissive = (color: string, intensity: number) => std({ color: '#1a1a1a', emissive: color, emissiveIntensity: intensity, roughness: 0.3 });
  return {
    paint: new THREE.MeshPhysicalMaterial({
      color: o.color ?? 0x0b55d8,
      metalness: o.metallic === false ? 0.05 : 0.62,
      roughness: 0.27,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.15,
    }),
    blackGloss: new THREE.MeshPhysicalMaterial({ color: 0x050608, metalness: 0, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 0.15 }),
    blackMatte: std({ color: 0x111214, roughness: 0.75, metalness: 0 }),
    grille: std({ color: 0x0b0c0e, roughness: 0.35, metalness: 0.5 }),
    cavity: std({ color: 0x030304, roughness: 0.9, metalness: 0, side: THREE.DoubleSide }),
    chromeDark: std({ color: 0x3a3d44, roughness: 0.18, metalness: 1 }),
    metal: std({ color: 0xb8bcc4, roughness: 0.3, metalness: 1 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0a0d12, metalness: 0.1, roughness: 0.04, transparent: true, opacity: 0.9, clearcoat: 0, envMapIntensity: 0.22 }),
    lensClear: new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.02, transparent: true, opacity: 0.12, clearcoat: 1, envMapIntensity: 1.2, depthWrite: false }),
    tyre: std({ color: 0x141416, roughness: 0.9, metalness: 0 }),
    tyreWall: std({ color: 0x1b1b1e, roughness: 0.78, metalness: 0 }),
    rim: std({ color: 0x24262b, roughness: 0.35, metalness: 0.85 }),
    rimMachined: std({ color: 0xc9ccd2, roughness: 0.22, metalness: 1 }),
    disc: std({ color: 0x8d9097, roughness: 0.45, metalness: 0.9 }),
    caliper: new THREE.MeshPhysicalMaterial({ color: o.caliper ?? 0x1f4fd0, roughness: 0.3, metalness: 0.2, clearcoat: 1 }),
    exhaust: std({ color: 0xa7abb2, roughness: 0.25, metalness: 1, side: THREE.DoubleSide }),
    seal: std({ color: 0x050506, roughness: 0.8, metalness: 0 }),
    interior: std({ color: 0x141416, roughness: 0.85, metalness: 0 }),
    leather: std({ color: 0x1c1c1f, roughness: 0.6, metalness: 0 }),
    trimCarbon: std({ color: 0x202226, roughness: 0.3, metalness: 0.6 }),
    screen: std({ color: 0x050608, emissive: 0x2a6fd8, emissiveIntensity: 0.6, roughness: 0.2 }),
    headLed: emissive('#e8f4ff', 2.2),
    headBeam: emissive('#ffffff', 0.15),
    tail: emissive('#ff1a1a', 0.9),
    brake: emissive('#ff1010', 0.25),
    turnL: emissive('#ff9a10', 0.05),
    turnR: emissive('#ff9a10', 0.05),
    reverse: emissive('#ffffff', 0.02),
    tailLens: std({ color: 0x2a0306, emissive: '#ff1a1a', emissiveIntensity: 0.28, roughness: 0.25, metalness: 0.2 }),
    housing: std({ color: 0x0c0d10, roughness: 0.4, metalness: 0.6 }),
    plate: std({ color: 0xf2f2f2, roughness: 0.5, metalness: 0 }),
  };
}
