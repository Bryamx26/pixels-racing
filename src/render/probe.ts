/**
 * Reflets qui suivent la voiture. Les reflets et la lumière indirecte viennent d'une photo à 360°
 * du décor (scene.environment). Prise une seule fois sur la grille, elle montrerait sur une
 * spéciale de 10 km les arbres du départ dans la carrosserie au milieu des champs. Ici, dès que
 * la voiture s'est éloignée du dernier point de prise de vue, une nouvelle photo est prise
 * au-dessus d'elle, une face du cube par image (le coût est étalé sur six images), puis filtrée
 * pour les surfaces rugueuses et échangée d'un coup.
 *
 * Les voitures, leurs ombres et les effets de roues sont cachés pendant la prise (ils se
 * refléteraient en eux-mêmes). Les ombres ne sont pas recalculées pour les faces du cube :
 * celles de l'image en cours servent.
 */
import * as THREE from 'three';

const FACES: [THREE.Vector3Tuple, THREE.Vector3Tuple][] = [
  [[1, 0, 0], [0, -1, 0]],
  [[-1, 0, 0], [0, -1, 0]],
  [[0, 1, 0], [0, 0, 1]],
  [[0, -1, 0], [0, 0, -1]],
  [[0, 0, 1], [0, -1, 0]],
  [[0, 0, -1], [0, -1, 0]],
];

export class MovingProbe {
  /** Distance (m) au dernier point de prise au-delà de laquelle on reprend les reflets (0 = jamais). */
  spacing = 0;
  private cube: THREE.WebGLCubeRenderTarget | null = null;
  private cams: THREE.PerspectiveCamera[] = [];
  private pmrem: THREE.PMREMGenerator;
  private face = -1;
  private at = new THREE.Vector3();
  private aim = new THREE.Vector3();
  private last = new THREE.Vector3(Infinity, 0, 0);
  private env: THREE.WebGLRenderTarget | null = null;

  constructor(private renderer: THREE.WebGLRenderer, private size = 128) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    for (const [look, up] of FACES) {
      const c = new THREE.PerspectiveCamera(90, 1, 0.1, 5000);
      c.up.fromArray(up);
      c.userData.look = new THREE.Vector3().fromArray(look);
      this.cams.push(c);
    }
  }

  /** La photo de départ (prise par la scène) devient le point de référence. */
  reset(p: THREE.Vector3): void {
    this.last.copy(p);
    this.face = -1;
  }

  /**
   * Une image. `p` = point au-dessus de la voiture ; `hide` = objets à cacher pendant la prise.
   * Renvoie la nouvelle carte de reflets quand elle est prête (l'appelant libère l'ancienne).
   */
  step(scene: THREE.Scene, p: THREE.Vector3, hide: Iterable<THREE.Object3D>): THREE.WebGLRenderTarget | null {
    if (!this.spacing) return null;
    if (this.face < 0) {
      if (p.distanceToSquared(this.last) < this.spacing * this.spacing) return null;
      this.at.copy(p);
      this.face = 0;
    }
    const r = this.renderer;
    this.cube ??= new THREE.WebGLCubeRenderTarget(this.size, { type: THREE.HalfFloatType, generateMipmaps: false });
    const shown: THREE.Object3D[] = [];
    for (const o of hide)
      if (o.visible) {
        o.visible = false;
        shown.push(o);
      }
    const auto = r.shadowMap.autoUpdate, target = r.getRenderTarget();
    r.shadowMap.autoUpdate = false;
    const cam = this.cams[this.face];
    cam.position.copy(this.at);
    cam.lookAt(this.aim.copy(this.at).add(cam.userData.look as THREE.Vector3));
    cam.updateMatrixWorld();
    r.setRenderTarget(this.cube, this.face);
    r.render(scene, cam);
    r.setRenderTarget(target);
    r.shadowMap.autoUpdate = auto;
    for (const o of shown) o.visible = true;
    if (++this.face < 6) return null;
    this.face = -1;
    this.last.copy(this.at);
    const old = this.env;
    this.env = this.pmrem.fromCubemap(this.cube.texture);
    old?.dispose();
    return this.env;
  }

  /**
   * Une carte de reflets vide, de la taille de celles que la reprise en route fabrique. Les shaders
   * dépendent de cette taille : dessiner la scène une fois avec elle les compile d'avance.
   */
  blank(): THREE.WebGLRenderTarget {
    const cube = new THREE.WebGLCubeRenderTarget(this.size, { type: THREE.HalfFloatType, generateMipmaps: false });
    const env = this.pmrem.fromCubemap(cube.texture);
    cube.dispose();
    return env;
  }

  dispose(): void {
    this.cube?.dispose();
    this.env?.dispose();
    this.pmrem.dispose();
  }
}
