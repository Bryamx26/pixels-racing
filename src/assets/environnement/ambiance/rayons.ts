/**
 * Rayons de soleil entre les arbres : de longues lames de lumière, très légères, qui descendent
 * du houppier vers le sol dans la direction du soleil. Un seul lot instancié pour toute la piste
 * (un quadrilatère par rayon), tourné vers la caméra autour de l'axe du rayon, ajouté à l'image
 * (mélange additif, aucune écriture de profondeur).
 *
 * Ils se voient surtout à contre-jour, s'effacent près de la caméra (aucun plan qui traverse
 * l'écran) et au-delà de 150 m, et disparaissent quand le soleil est couché.
 */
import * as THREE from 'three';
import type { ShaftSpot } from '../placement';

const VERTEX = /* glsl */ `
  uniform vec3 uSunDir;
  varying vec2 vQ;
  varying float vFade;
  void main() {
    vec3 base = instanceMatrix[3].xyz;
    float w = length(instanceMatrix[0].xyz), h = length(instanceMatrix[1].xyz), power = length(instanceMatrix[2].xyz);
    float dist = distance(base, cameraPosition);
    if (dist > 170.0 || uSunDir.y < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    // Le rayon part du sol vers le soleil, jusqu'à la hauteur du houppier.
    vec3 axis = normalize(uSunDir);
    float len = min(h / max(axis.y, 0.3), h * 2.2);
    vec3 toCam = normalize(cameraPosition - base);
    vec3 side = cross(axis, toCam);
    side = length(side) < 1e-3 ? vec3(1.0, 0.0, 0.0) : normalize(side);
    float y = position.y;
    vec3 p = base + axis * (y * len) + side * position.x * w * mix(0.8, 1.35, y);
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    vQ = vec2(position.x * 2.0, y);
    // Contre-jour : bien plus visible quand on regarde vers le soleil.
    float against = pow(max(dot(-toCam, axis), 0.0), 3.0);
    vFade = power * (0.18 + 0.82 * against) * smoothstep(5.0, 16.0, -mv.z) * (1.0 - smoothstep(95.0, 160.0, dist));
  }`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uPower;
  varying vec2 vQ;
  varying float vFade;
  void main() {
    // Profil doux en travers, stries fines le long du rayon, fondu au pied et en haut.
    float across = 1.0 - vQ.x * vQ.x;
    float streak = 0.75 + 0.25 * sin(vQ.x * 9.0 + vQ.y * 2.0) * sin(vQ.x * 23.0 - 1.3);
    float along = smoothstep(0.0, 0.08, vQ.y) * pow(1.0 - vQ.y, 1.4);
    float a = max(across, 0.0) * across * streak * along * vFade * uPower;
    gl_FragColor = vec4(uColor * a, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class LightShafts {
  readonly mesh: THREE.InstancedMesh;
  readonly material: THREE.ShaderMaterial;

  constructor(spots: ShaftSpot[]) {
    const g = new THREE.PlaneGeometry(1, 1, 1, 4).translate(0, 0.5, 0);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uColor: { value: new THREE.Color(1, 0.95, 0.85) }, uPower: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.mesh = new THREE.InstancedMesh(g, this.material, Math.max(1, spots.length));
    // Largeur, hauteur et intensité rangées dans l'échelle de la matrice (aucun attribut de plus).
    const m = new THREE.Matrix4();
    spots.forEach((s, i) => this.mesh.setMatrixAt(i, m.makeScale(s.width, s.height, s.power).setPosition(s.x, s.y, s.z)));
    this.mesh.count = spots.length;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.name = 'Rayons';
    this.mesh.visible = spots.length > 0;
  }

  /** Soleil du moment : direction (vers le soleil), couleur et intensité voulue (0 = éteints). */
  set(sunDir: THREE.Vector3, color: THREE.Color, power: number): void {
    const u = this.material.uniforms;
    u.uSunDir.value.copy(sunDir);
    u.uColor.value.copy(color);
    u.uPower.value = power;
    this.mesh.visible = power > 0.001 && this.mesh.count > 0;
  }
}
