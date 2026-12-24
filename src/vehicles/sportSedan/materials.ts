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

export function createMaterials(o: SedanColors = {}): SedanMaterials {
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const emissive = (color: string, intensity: number) => std({ color: '#1a1a1a', emissive: color, emissiveIntensity: intensity, roughness: 0.3 });
  return {
    paint: new THREE.MeshPhysicalMaterial({
      color: o.color ?? 0x1262f0,
      metalness: o.metallic === false ? 0.05 : 0.35,
      roughness: 0.27,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1,
    }),
    blackGloss: new THREE.MeshPhysicalMaterial({ color: 0x050608, metalness: 0, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 0.15 }),
    blackMatte: std({ color: 0x111214, roughness: 0.75, metalness: 0 }),
    grille: std({ color: 0x08090a, roughness: 0.5, metalness: 0 }),
    cavity: std({ color: 0x030304, roughness: 0.9, metalness: 0, side: THREE.DoubleSide }),
    chromeDark: std({ color: 0x3a3d44, roughness: 0.18, metalness: 1 }),
    metal: std({ color: 0xb8bcc4, roughness: 0.3, metalness: 1 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0a0d12, metalness: 0.1, roughness: 0.04, transparent: true, opacity: 0.84, clearcoat: 0, specularIntensity: 0.4, envMapIntensity: 0.3 }),
    lensClear: new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.02, transparent: true, opacity: 0.12, clearcoat: 1, envMapIntensity: 1.2, depthWrite: false }),
    tyre: std({ color: 0x141416, roughness: 0.9, metalness: 0 }),
    tyreWall: std({ color: 0x1b1b1e, roughness: 0.78, metalness: 0 }),
    rim: std({ color: 0x101114, roughness: 0.4, metalness: 0.5 }),
    rimMachined: std({ color: 0xc9ccd2, roughness: 0.22, metalness: 1 }),
    disc: std({ color: 0x8d9097, roughness: 0.45, metalness: 0.9 }),
    caliper: new THREE.MeshPhysicalMaterial({ color: o.caliper ?? 0xc9a227, roughness: 0.3, metalness: 0.2, clearcoat: 1 }),
    exhaust: std({ color: 0x6d7178, roughness: 0.25, metalness: 1, side: THREE.DoubleSide }),
    seal: std({ color: 0x050506, roughness: 0.8, metalness: 0 }),
    interior: std({ color: 0x141416, roughness: 0.85, metalness: 0 }),
    leather: std({ color: 0x8a4a22, roughness: 0.6, metalness: 0 }),
    roof: new THREE.MeshPhysicalMaterial({ color: 0x0a0b0d, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 0.5 }),
    glassDark: new THREE.MeshPhysicalMaterial({ color: 0x0b0d10, roughness: 0.12, clearcoat: 1, envMapIntensity: 0.5 }),
    lining: std({ color: 0x0c0c0e, roughness: 0.95, metalness: 0, side: THREE.BackSide }),
    trimCarbon: std({ color: 0x202226, roughness: 0.3, metalness: 0.6 }),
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
