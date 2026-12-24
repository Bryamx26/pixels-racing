/**
 * Maillages du circuit : chaussée, vibreurs, herbe, graviers, lignes peintes, terrain,
 * rails de sécurité, arbres, tribunes, passerelle de départ et panneaux de freinage.
 */
import * as THREE from 'three';
import { Surface } from '../physics/ground';
import { Circuit, KERB_W, type Sample } from '../track/circuit';
import { asphaltRoughness, asphaltTexture, bannerTexture, boardTexture, grassTexture, gravelTexture, kerbTexture } from './textures';

class Strip {
  pos: number[] = [];
  uv: number[] = [];
  idx: number[] = [];
  quad(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, d: THREE.Vector3Like, ua: [number, number], ub: [number, number], uc: [number, number], ud: [number, number]): void {
    // a-b le long du bord gauche, c-d le long du bord droit.
    const o = this.pos.length / 3;
    for (const p of [a, b, c, d]) this.pos.push(p.x, p.y, p.z);
    this.uv.push(...ua, ...ub, ...uc, ...ud);
    this.idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

export function buildTrack(c: Circuit): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Circuit';
  const S = c.samples;
  const N = S.length;
  const hw = c.def.halfWidth;

  // --- Bandes du profil en travers -----------------------------------------------------------
  const strips = new Map<Surface, Strip>();
  const strip = (s: Surface) => {
    let st = strips.get(s);
    if (!st) strips.set(s, (st = new Strip()));
    return st;
  };
  const uvScale: Record<number, [number, number]> = {
    [Surface.Asphalt]: [1 / 7, 1 / 7],
    [Surface.Kerb]: [1 / KERB_W, 1 / 2.2],
    [Surface.Grass]: [1 / 5, 1 / 5],
    [Surface.Gravel]: [1 / 3, 1 / 3],
  };
  for (let i = 0; i < N; i++) {
    const a = S[i], b = S[(i + 1) % N];
    const sb = i + 1 === N ? c.length : b.s;
    const pa = c.profile(a), pb = c.profile(b);
    for (let k = 0; k < pa.length - 1; k++) {
      const surf = pa[k].surf;
      const [su, sv] = uvScale[surf];
      const p0 = c.lateral(a, pa[k].u, pa[k].h), p1 = c.lateral(b, pb[k].u, pb[k].h);
      const p2 = c.lateral(a, pa[k + 1].u, pa[k + 1].h), p3 = c.lateral(b, pb[k + 1].u, pb[k + 1].h);
      // Vibreur : texture calée sur sa largeur.
      const u0 = surf === Surface.Kerb ? 0 : pa[k].u * su;
      const u1 = surf === Surface.Kerb ? (pa[k + 1].u - pa[k].u) * su : pa[k + 1].u * su;
      strip(surf).quad(p0, p1, p2, p3, [u0, a.s * sv], [u0, sb * sv], [u1, a.s * sv], [u1, sb * sv]);
    }
  }
  const asphalt = new THREE.MeshStandardMaterial({ map: asphaltTexture(), roughnessMap: asphaltRoughness(), roughness: 0.92, metalness: 0 });
  const mats: Record<number, THREE.Material> = {
    [Surface.Asphalt]: asphalt,
    [Surface.Kerb]: new THREE.MeshStandardMaterial({ map: kerbTexture(), roughness: 0.6 }),
    [Surface.Grass]: new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: 1 }),
    [Surface.Gravel]: new THREE.MeshStandardMaterial({ map: gravelTexture(), roughness: 1 }),
  };
  for (const [surf, st] of strips) {
    const m = new THREE.Mesh(st.build(), mats[surf]);
    m.receiveShadow = true;
    m.name = `Surface${surf}`;
    root.add(m);
  }

  // --- Lignes peintes (bords blancs, ligne de départ, grille) ---------------------------------
  const paint = new Strip();
  const line = (u0: number, u1: number, from: number, to: number, lift = 0.012) => {
    for (let i = from; i < to; i++) {
      const a = S[(i + N) % N], b = S[(i + 1 + N) % N];
      paint.quad(c.lateral(a, u0, lift), c.lateral(b, u0, lift), c.lateral(a, u1, lift), c.lateral(b, u1, lift), [0, 0], [0, 1], [1, 0], [1, 1]);
    }
  };
  line(-hw + 0.15, -hw + 0.4, 0, N);
  line(hw - 0.4, hw - 0.15, 0, N);
  // Cases de la grille de départ, en quinconce, derrière la ligne.
  for (let g = 0; g < 6; g++) {
    const i = N - 6 - g * 4;
    const side = g % 2 ? 1 : -1;
    const u = side * 2.6;
    line(u - 1.3, u + 1.3, i, i + 1);
  }
  const paintMesh = new THREE.Mesh(paint.build(), new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }));
  paintMesh.receiveShadow = true;
  root.add(paintMesh);
  // Ligne d'arrivée en damier.
  {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 32;
    const g = cv.getContext('2d')!;
    for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) {
      g.fillStyle = (x + y) % 2 ? '#111' : '#f5f5f5';
      g.fillRect(x * 16, y * 16, 16, 16);
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    const st = new Strip();
    const a = S[0], b = S[1];
    st.quad(c.lateral(a, -hw, 0.015), c.lateral(b, -hw, 0.015), c.lateral(a, hw, 0.015), c.lateral(b, hw, 0.015), [0, 0], [0, 1], [1, 0], [1, 1]);
    const m = new THREE.Mesh(st.build(), new THREE.MeshStandardMaterial({ map: t, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3 }));
    m.receiveShadow = true;
    root.add(m);
  }

  // --- Terrain ------------------------------------------------------------------------------
  {
    const { nx, nz, C, H } = c.terrain;
    const { x0, z0 } = c.bounds;
    const g = new THREE.PlaneGeometry(nx * C, nz * C, nx, nz);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const col: number[] = [];
    for (let k = 0; k < p.count; k++) {
      // PlaneGeometry : lignes de −z à +z après rotation, colonnes de −x à +x.
      const i = k % (nx + 1), j = Math.floor(k / (nx + 1));
      const x = x0 + i * C, z = z0 + j * C;
      p.setXYZ(k, x, H[j * (nx + 1) + i] - 0.05, z);
      uv.setXY(k, x / 6, z / 6);
      const v = 0.85 + Math.sin(x * 0.013) * Math.cos(z * 0.017) * 0.12 + Math.random() * 0.05;
      col.push(v, v * (0.98 + Math.random() * 0.04), v * 0.9);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: (mats[Surface.Grass] as THREE.MeshStandardMaterial).map, vertexColors: true, roughness: 1 }));
    m.receiveShadow = true;
    m.name = 'Terrain';
    root.add(m);
  }

  // --- Rails de sécurité ------------------------------------------------------------------------
  root.add(buildBarrier(c.wallL), buildBarrier(c.wallR));

  // --- Décor --------------------------------------------------------------------------------------
  root.add(buildTrees(c));
  root.add(buildGantry(c));
  root.add(buildGrandstand(c, -1, -260, 140));
  root.add(buildPits(c));
  root.add(buildBoards(c));
  return root;
}

function buildBarrier(edge: { x: number; y: number; z: number }[]): THREE.Group {
  const g = new THREE.Group();
  const st = new Strip();
  const N = edge.length;
  // Deux lisses de rail (vues comme des bandes verticales), un peu à l'intérieur du bord.
  for (const [y0, y1] of [[0.42, 0.74]]) {
    for (let i = 0; i < N; i++) {
      const a = edge[i], b = edge[(i + 1) % N];
      st.quad({ x: a.x, y: a.y + y1, z: a.z }, { x: b.x, y: b.y + y1, z: b.z }, { x: a.x, y: a.y + y0, z: a.z }, { x: b.x, y: b.y + y0, z: b.z }, [0, 1], [1, 1], [0, 0], [1, 0]);
    }
  }
  const rail = new THREE.Mesh(st.build(), new THREE.MeshStandardMaterial({ color: 0xb8bec4, metalness: 0.75, roughness: 0.38, side: THREE.DoubleSide }));
  rail.castShadow = true;
  rail.receiveShadow = true;
  g.add(rail);
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.8, 0.1), new THREE.MeshStandardMaterial({ color: 0x8a9096, metalness: 0.6, roughness: 0.5 }), Math.ceil(N / 2));
  const m = new THREE.Matrix4();
  let k = 0;
  for (let i = 0; i < N; i += 2) {
    const p = edge[i];
    m.makeTranslation(p.x, p.y + 0.4, p.z);
    posts.setMatrixAt(k++, m);
  }
  posts.count = k;
  posts.castShadow = true;
  g.add(posts);
  return g;
}

/** Pins et feuillus sur le terrain, hors des dégagements. */
function buildTrees(c: Circuit): THREE.Group {
  const g = new THREE.Group();
  const count = 1400;
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.28, 3, 6), new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 1 }), count);
  const pineGeo = new THREE.ConeGeometry(2.4, 7.5, 8);
  pineGeo.translate(0, 6, 0);
  const pine = new THREE.InstancedMesh(pineGeo, new THREE.MeshStandardMaterial({ color: 0x2f5a2a, roughness: 0.95 }), count);
  const leafGeo = new THREE.IcosahedronGeometry(3, 1);
  leafGeo.translate(0, 5.2, 0);
  const leaf = new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ color: 0x4f7a32, roughness: 0.95, flatShading: true }), count);
  const { x0, z0, x1, z1 } = c.bounds;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  const color = new THREE.Color();
  let n = 0, np = 0, nl = 0, tries = 0;
  let hint = -1;
  while (n < count && tries++ < count * 20) {
    const x = x0 + Math.random() * (x1 - x0), z = z0 + Math.random() * (z1 - z0);
    hint = c.nearest(x, z, -1);
    const s = c.samples[hint];
    const side = (x - s.x) * s.rx + (z - s.z) * s.rz;
    const lim = c.def.halfWidth + KERB_W + (side < 0 ? s.runL : s.runR) + 7;
    if (Math.abs(side) < lim || Math.hypot(x - s.x, z - s.z) < lim) continue;
    // Bosquets : plus dense par endroits.
    if (Math.sin(x * 0.02) * Math.cos(z * 0.025) < -0.2 && Math.random() < 0.7) continue;
    const y = c.ground.sample(x, z).y;
    const k = 0.75 + Math.random() * 0.6;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28);
    sc.set(k, k, k);
    pos.set(x, y + 1.5 * k, z);
    m.compose(pos, q, sc);
    trunk.setMatrixAt(n, m);
    pos.set(x, y, z);
    m.compose(pos, q, sc);
    color.setHSL(0.27 + Math.random() * 0.06, 0.45, 0.22 + Math.random() * 0.1);
    if (Math.random() < 0.6) {
      pine.setMatrixAt(np, m);
      pine.setColorAt(np++, color);
    } else {
      leaf.setMatrixAt(nl, m);
      leaf.setColorAt(nl++, color.offsetHSL(0.02, 0, 0.06));
    }
    n++;
  }
  trunk.count = n;
  pine.count = np;
  leaf.count = nl;
  for (const im of [trunk, pine, leaf]) {
    im.castShadow = true;
    im.receiveShadow = true;
    g.add(im);
  }
  return g;
}

/** Repère local d'un échantillon : origine au centre de la piste, x le long, z à droite. */
function frameAt(s: Sample): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  m.makeBasis(new THREE.Vector3(s.tx, 0, s.tz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(s.rx, 0, s.rz));
  m.setPosition(s.x, s.y, s.z);
  return m;
}

function buildGantry(c: Circuit): THREE.Group {
  const g = new THREE.Group();
  const s = c.samples[0];
  const w = c.def.halfWidth + 2.5;
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.5, roughness: 0.5 });
  for (const side of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 7.5, 0.6), steel);
    p.position.set(0, 3.75, side * w);
    p.castShadow = true;
    g.add(p);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.6, w * 2 + 0.6), steel);
  beam.position.set(0, 7.2, 0);
  beam.castShadow = true;
  g.add(beam);
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(w * 2, 1.2), new THREE.MeshStandardMaterial({ map: bannerTexture("VAL D'ORAGE", '#0c3c8c', '#ffffff'), roughness: 0.6 }));
  banner.rotation.y = -Math.PI / 2;
  banner.position.set(-0.62, 7.2, 0);
  const back = banner.clone();
  back.rotation.y = Math.PI / 2;
  back.position.x = 0.62;
  g.add(banner, back);
  // Feux de départ.
  for (let i = 0; i < 5; i++) {
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0x000000 }));
    l.position.set(-0.65, 6.2, (i - 2) * 0.5);
    l.name = `StartLight${i}`;
    g.add(l);
  }
  g.applyMatrix4(frameAt(s));
  return g;
}

/** Tribune couverte le long de la ligne droite. */
function buildGrandstand(c: Circuit, side: number, s0: number, s1: number): THREE.Group {
  const g = new THREE.Group();
  const N = c.samples.length;
  const at = (s: number) => c.samples[Math.round(((s / c.length) * N + N) % N) % N];
  const concrete = new THREE.MeshStandardMaterial({ color: 0x9c9d9f, roughness: 0.9 });
  const seats = [0x1f4fa8, 0xd7d7d7, 0xc0392b];
  // Public : petits points de couleur (texture).
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 64;
  const cg = cv.getContext('2d')!;
  cg.fillStyle = '#3a3f4a';
  cg.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 1400; i++) {
    cg.fillStyle = `hsl(${Math.random() * 360},${40 + Math.random() * 40}%,${35 + Math.random() * 40}%)`;
    cg.fillRect(Math.random() * 256, Math.random() * 64, 2, 3);
  }
  const crowd = new THREE.CanvasTexture(cv);
  crowd.colorSpace = THREE.SRGBColorSpace;
  crowd.wrapS = THREE.RepeatWrapping;
  for (let s = s0; s < s1; s += 40) {
    const smp = at(s + 20);
    const part = new THREE.Group();
    const off = side * (c.def.halfWidth + KERB_W + smp.runL + 7);
    for (let r = 0; r < 8; r++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(38, 0.5, 1.1), r % 3 === 0 ? concrete : new THREE.MeshStandardMaterial({ color: seats[r % 3], roughness: 0.8 }));
      step.position.set(0, 0.6 + r * 0.55, off + side * r * 1.1);
      step.castShadow = step.receiveShadow = true;
      part.add(step);
      const people = new THREE.Mesh(new THREE.PlaneGeometry(38, 0.5), new THREE.MeshStandardMaterial({ map: crowd, roughness: 1 }));
      people.position.set(0, 1.1 + r * 0.55, off + side * (r * 1.1 - 0.2));
      people.rotation.y = side > 0 ? Math.PI : 0;
      part.add(people);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(40, 0.3, 11), new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.5, metalness: 0.3 }));
    roof.position.set(0, 9, off + side * 4.5);
    roof.castShadow = true;
    part.add(roof);
    for (const x of [-18, 18]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.4, 9, 0.4), concrete);
      p.position.set(x, 4.5, off + side * 9.5);
      part.add(p);
    }
    const back = new THREE.Mesh(new THREE.BoxGeometry(40, 9, 0.3), concrete);
    back.position.set(0, 4.5, off + side * 9.8);
    back.castShadow = true;
    part.add(back);
    part.applyMatrix4(frameAt(smp));
    g.add(part);
  }
  return g;
}

/** Stands : bâtiment bas en face de la tribune. */
function buildPits(c: Circuit): THREE.Group {
  const g = new THREE.Group();
  const N = c.samples.length;
  const smp = c.samples[N - 60];
  const off = c.def.halfWidth + KERB_W + smp.runR + 6;
  const wall = new THREE.MeshStandardMaterial({ color: 0xdedfe2, roughness: 0.7 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(150, 7, 16), wall);
  body.position.set(0, 3.5, off + 8);
  body.castShadow = body.receiveShadow = true;
  g.add(body);
  for (let i = 0; i < 12; i++) {
    const door = new THREE.Mesh(new THREE.PlaneGeometry(9, 4.5), new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.6, metalness: 0.4 }));
    door.position.set(-66 + i * 12, 2.25, off - 0.01);
    door.rotation.y = Math.PI;
    g.add(door);
  }
  const band = new THREE.Mesh(new THREE.PlaneGeometry(150, 1.4), new THREE.MeshStandardMaterial({ map: bannerTexture('PIXELS RACING', '#c0392b', '#ffffff'), roughness: 0.6 }));
  band.position.set(0, 5.8, off - 0.02);
  band.rotation.y = Math.PI;
  g.add(band);
  g.applyMatrix4(frameAt(smp));
  return g;
}

/** Panneaux 300 / 200 / 100 avant les gros freinages. */
function buildBoards(c: Circuit): THREE.Group {
  const g = new THREE.Group();
  const S = c.samples;
  const N = S.length;
  const tex = ['100', '200', '300'].map((t) => boardTexture(t));
  for (let i = 0; i < N; i++) {
    const cv = Math.abs(S[i].curv);
    if (cv < 1 / 70) continue;
    // Début d'un virage serré précédé d'au moins 250 m presque droits.
    let straight = true;
    for (let k = 4; k < 125; k++) if (Math.abs(S[(i - k + N) % N].curv) > 1 / 300) straight = false;
    if (!straight || Math.abs(S[(i - 1 + N) % N].curv) >= 1 / 70) continue;
    const outside = S[i].curv > 0 ? -1 : 1;
    [50, 100, 150].forEach((k, j) => {
      const s = S[(i - k + N) % N];
      const board = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), new THREE.MeshStandardMaterial({ map: tex[j], roughness: 0.7 }));
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.2, 0.08), new THREE.MeshStandardMaterial({ color: 0x777777 }));
      const u = outside * (c.def.halfWidth + KERB_W + 3);
      const p = c.lateral(s, u, 0);
      board.position.set(p.x, p.y + 1.9, p.z);
      post.position.set(p.x, p.y + 0.6, p.z);
      // Face au pilote qui arrive.
      board.lookAt(p.x - s.tx * 10, p.y + 1.9, p.z - s.tz * 10);
      board.castShadow = true;
      g.add(board, post);
    });
  }
  return g;
}
