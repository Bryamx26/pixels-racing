import * as THREE from 'three';

/** Textures dessinées au chargement (aucun fichier image) : asphalte, herbe, graviers, vibreurs. */

function canvas(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, height = size): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = height;
  const g = c.getContext('2d')!;
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Bruit : grains de couleur autour d'une teinte. */
function speckle(g: CanvasRenderingContext2D, s: number, base: [number, number, number], amp: number, count: number, size = 1): void {
  g.fillStyle = `rgb(${base.join(',')})`;
  g.fillRect(0, 0, s, s);
  const img = g.getImageData(0, 0, s, s);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * amp;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  for (let i = 0; i < count; i++) {
    const v = Math.random();
    const k = v < 0.5 ? -1 : 1;
    g.fillStyle = `rgba(${k > 0 ? 255 : 0},${k > 0 ? 255 : 0},${k > 0 ? 255 : 0},${0.05 + Math.random() * 0.12})`;
    g.fillRect(Math.random() * s, Math.random() * s, size, size);
  }
}

export function asphaltTexture(): THREE.CanvasTexture {
  return canvas(512, (g, s) => {
    speckle(g, s, [62, 63, 66], 26, 9000, 2);
    // Traces de gomme et réparations.
    for (let i = 0; i < 14; i++) {
      g.fillStyle = `rgba(20,20,22,${0.05 + Math.random() * 0.06})`;
      g.fillRect(Math.random() * s, 0, 20 + Math.random() * 60, s);
    }
  });
}

/** Rugosité de l'asphalte (plus brillant dans les traces). */
export function asphaltRoughness(): THREE.CanvasTexture {
  const t = canvas(256, (g, s) => speckle(g, s, [215, 215, 215], 50, 0));
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export function grassTexture(): THREE.CanvasTexture {
  return canvas(512, (g, s) => {
    g.fillStyle = '#4b7a30';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 26000; i++) {
      const l = 30 + Math.random() * 35;
      g.fillStyle = `hsl(${85 + Math.random() * 25},${40 + Math.random() * 25}%,${l}%)`;
      g.fillRect(Math.random() * s, Math.random() * s, 1.5, 3 + Math.random() * 3);
    }
  });
}

export function gravelTexture(): THREE.CanvasTexture {
  return canvas(256, (g, s) => {
    g.fillStyle = '#b9a98a';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 9000; i++) {
      const l = 45 + Math.random() * 40;
      g.fillStyle = `hsl(${30 + Math.random() * 15},${15 + Math.random() * 15}%,${l}%)`;
      const r = 0.6 + Math.random() * 1.6;
      g.beginPath();
      g.arc(Math.random() * s, Math.random() * s, r, 0, Math.PI * 2);
      g.fill();
    }
  });
}

/** Vibreur : bandes rouges et blanches (v le long de la piste). */
export function kerbTexture(): THREE.CanvasTexture {
  return canvas(128, (g, s) => {
    g.fillStyle = '#d8262a';
    g.fillRect(0, 0, s, s / 2);
    g.fillStyle = '#f1f1ef';
    g.fillRect(0, s / 2, s, s / 2);
    const img = g.getImageData(0, 0, s, s);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (Math.random() - 0.5) * 18;
      img.data[i] += n;
      img.data[i + 1] += n;
      img.data[i + 2] += n;
    }
    g.putImageData(img, 0, 0);
  });
}

/** Panneau de distance (100 / 200 / 300 m avant un freinage). */
export function boardTexture(text: string): THREE.CanvasTexture {
  const t = canvas(128, (g, s) => {
    g.fillStyle = '#fafafa';
    g.fillRect(0, 0, s, s);
    g.strokeStyle = '#111';
    g.lineWidth = 8;
    g.strokeRect(4, 4, s - 8, s - 8);
    g.fillStyle = '#111';
    g.font = 'bold 64px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, s / 2, s / 2 + 4);
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Bandeau publicitaire générique pour la passerelle et les tribunes. */
export function bannerTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const t = canvas(
    1024,
    (g, s) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, s, 128);
      g.fillStyle = fg;
      g.font = 'italic bold 84px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, s / 2, 68);
    },
    128,
  );
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
