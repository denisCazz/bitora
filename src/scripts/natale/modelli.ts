// Modelli 3D originali, costruiti con sole primitive: nessun asset da scaricare.
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  type Material,
  type Object3D,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const COLORI = {
  rosa: '#ff7fb0',
  rosaChiaro: '#ffc4da',
  lampone: '#e2477f',
  panna: '#fff3e6',
  oro: '#f5c04e',
  pino: '#1d6a59',
  menta: '#9fe0cb',
  indaco: '#5b57c9',
  albicocca: '#ff9d5c',
  scuro: '#2b1436',
};

const opachi = new Map<string, MeshStandardMaterial>();
export function opaco(colore: string, ruvido = 0.75): MeshStandardMaterial {
  const chiave = `${colore}${ruvido}`;
  let m = opachi.get(chiave);
  if (!m) {
    m = new MeshStandardMaterial({ color: colore, roughness: ruvido });
    opachi.set(chiave, m);
  }
  return m;
}

export const raso = new MeshPhysicalMaterial({
  color: COLORI.rosa,
  roughness: 0.34,
  sheen: 1,
  sheenColor: new Color('#ffe0ee'),
  sheenRoughness: 0.4,
});
export const oro = new MeshStandardMaterial({
  color: COLORI.oro,
  roughness: 0.28,
  metalness: 0.75,
  emissive: '#6b3d00',
  emissiveIntensity: 0.35,
});
const finestra = new MeshStandardMaterial({
  color: '#ffd98a',
  emissive: '#ffb84a',
  emissiveIntensity: 1.7,
});

function pezzo(
  g: BufferGeometry,
  m: Material,
  x = 0,
  y = 0,
  z = 0,
  scala: number | [number, number, number] = 1
): Mesh {
  const mesh = new Mesh(g, m);
  mesh.position.set(x, y, z);
  if (typeof scala === 'number') mesh.scale.setScalar(scala);
  else mesh.scale.set(...scala);
  return mesh;
}

/** Fonde le mesh con lo stesso materiale: molte meno draw call sui telefoni. */
export function fondi(origine: Object3D): Group {
  origine.updateMatrixWorld(true);
  const gruppi = new Map<Material, BufferGeometry[]>();
  origine.traverse(o => {
    if (!(o instanceof Mesh)) return;
    const base = o.geometry as BufferGeometry;
    const g = base.index ? base.toNonIndexed() : base.clone();
    for (const nome of Object.keys(g.attributes))
      if (!['position', 'normal', 'uv'].includes(nome)) g.deleteAttribute(nome);
    g.applyMatrix4(o.matrixWorld);
    const m = o.material as Material;
    gruppi.set(m, [...(gruppi.get(m) ?? []), g]);
  });
  const risultato = new Group();
  for (const [m, lista] of gruppi) {
    const mesh = new Mesh(mergeGeometries(lista), m);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    risultato.add(mesh);
  }
  return risultato;
}

const sfera = new SphereGeometry(1, 24, 18);

let loboFiocco: BufferGeometry | null = null;
function lobo(): BufferGeometry {
  if (loboFiocco) return loboFiocco;
  const g = new SphereGeometry(1, 28, 20);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = (p.getX(i) + 1) / 2;
    const stretta = 0.22 + 0.78 * Math.sin((Math.min(1, u * 1.15) * Math.PI) / 2);
    const piega = 1 + 0.07 * Math.sin(Math.atan2(p.getZ(i), p.getY(i)) * 6) * (1 - u);
    p.setXYZ(i, u * 1.05, p.getY(i) * 0.62 * stretta * piega, p.getZ(i) * 0.34 * stretta * piega);
  }
  g.computeVertexNormals();
  loboFiocco = g;
  return g;
}

export function fiocco(scala = 1, materiale: Material = raso): Group {
  const g = new Group();
  for (const verso of [1, -1]) {
    const l = pezzo(lobo(), materiale);
    l.rotation.set(0, verso > 0 ? 0 : Math.PI, 0.2);
    g.add(l);
    const s = new Shape();
    s.moveTo(-0.1, 0);
    s.lineTo(0.1, 0);
    s.quadraticCurveTo(0.17, -0.6, 0.26, -1.15);
    s.lineTo(0.02, -0.98);
    s.lineTo(-0.24, -1.15);
    s.quadraticCurveTo(-0.12, -0.6, -0.1, 0);
    const coda = pezzo(
      new ExtrudeGeometry(s, {
        depth: 0.03,
        bevelEnabled: true,
        bevelSize: 0.02,
        bevelThickness: 0.02,
        bevelSegments: 2,
      }),
      materiale
    );
    coda.rotation.z = verso * 0.42;
    g.add(coda);
  }
  g.add(pezzo(sfera, materiale, 0, 0, 0.06, [0.21, 0.24, 0.26]));
  const f = fondi(g);
  f.scale.setScalar(scala);
  return f;
}

function occhi(testa: Group, z: number, y: number, dx: number, r: number): Group {
  const g = new Group();
  for (const x of [-dx, dx]) {
    g.add(pezzo(sfera, opaco(COLORI.scuro, 0.2), x, 0, 0, [r * 0.78, r, r * 0.45]));
    g.add(pezzo(sfera, opaco('#ffffff', 0.3), x + r * 0.26, r * 0.36, r * 0.38, r * 0.25));
  }
  const f = fondi(g);
  f.position.set(0, y, z);
  testa.add(f);
  return f;
}

export interface Bonbon {
  radice: Group;
  corpo: Group;
  testa: Group;
  occhi: Group;
  bocca: Mesh;
  orecchie: Group[];
  zampe: Group[];
  cappello: Group;
}

/** Bonbon: cerbiatto rosa lampone, orecchie cascanti, sciarpa verde. */
export function creaBonbon(): Bonbon {
  const pelo = opaco('#f0628f', 0.8);
  const crema = opaco(COLORI.panna, 0.85);
  const radice = new Group();
  const corpo = new Group();
  radice.add(corpo);

  const busto = new Group();
  busto.add(pezzo(sfera, pelo, 0, 0.72, 0, [0.42, 0.52, 0.38]));
  busto.add(pezzo(sfera, crema, 0, 0.68, 0.13, [0.29, 0.38, 0.29]));
  busto.add(pezzo(sfera, crema, 0, 0.62, -0.42, 0.14));
  const sciarpa = pezzo(new TorusGeometry(0.3, 0.1, 12, 28), opaco(COLORI.pino), 0, 1.12, 0);
  sciarpa.rotation.x = Math.PI / 2;
  const lembo = pezzo(new BoxGeometry(0.17, 0.46, 0.06), opaco(COLORI.pino), 0.2, 0.9, 0.34);
  lembo.rotation.set(-0.12, 0.2, 0.2);
  busto.add(sciarpa, lembo);
  corpo.add(fondi(busto));

  const zampe: Group[] = [];
  for (const [x, y, z] of [
    [-0.42, 0.98, 0.05],
    [0.42, 0.98, 0.05],
    [-0.19, 0.36, 0],
    [0.19, 0.36, 0],
  ]) {
    const z0 = new Group();
    z0.add(pezzo(new CapsuleGeometry(0.095, 0.26, 6, 12), pelo, 0, -0.17, 0));
    z0.add(pezzo(sfera, opaco('#7a2f4f'), 0, -0.33, 0.02, [0.12, 0.09, 0.14]));
    const zampa = fondi(z0);
    zampa.position.set(x, y, z);
    if (y > 0.5) zampa.rotation.z = Math.sign(x) * 0.6;
    zampe.push(zampa);
    corpo.add(zampa);
  }

  const testa = new Group();
  testa.position.y = 1.62;
  corpo.add(testa);
  const cranio = new Group();
  cranio.add(pezzo(sfera, pelo, 0, 0, 0, [0.62, 0.52, 0.52]));
  cranio.add(pezzo(sfera, crema, 0, -0.17, 0.34, [0.36, 0.25, 0.3]));
  cranio.add(pezzo(sfera, opaco('#7a2f4f', 0.25), 0, -0.05, 0.64, [0.11, 0.08, 0.07]));
  for (const x of [-1, 1]) {
    cranio.add(pezzo(sfera, opaco('#ff9dbb'), x * 0.44, -0.12, 0.33, [0.11, 0.07, 0.05]));
    cranio.add(pezzo(sfera, crema, x * 0.14, 0.41, 0.28, 0.05));
    const corno = pezzo(new CapsuleGeometry(0.045, 0.26, 4, 10), oro, x * 0.22, 0.58, 0);
    corno.rotation.z = -x * 0.35;
    const ramo = pezzo(new CapsuleGeometry(0.035, 0.12, 4, 10), oro, x * 0.34, 0.62, 0);
    ramo.rotation.z = -x * 1.1;
    cranio.add(corno, ramo);
  }
  const sorriso = pezzo(
    new TorusGeometry(0.13, 0.022, 8, 18, Math.PI),
    opaco('#7d1f45', 0.4),
    0,
    -0.17,
    0.61
  );
  sorriso.rotation.set(0.25, 0, Math.PI);
  cranio.add(sorriso);
  testa.add(fondi(cranio));
  const bocca = pezzo(sfera, opaco('#7d1f45', 0.4), 0, -0.24, 0.6, [0.12, 0.035, 0.05]);
  bocca.visible = false; // si apre solo per starnutire
  testa.add(bocca);

  const orecchie: Group[] = [];
  for (const x of [-1, 1]) {
    const o = new Group();
    o.add(pezzo(sfera, pelo, x * 0.28, 0, 0, [0.32, 0.15, 0.09]));
    o.add(pezzo(sfera, opaco(COLORI.rosaChiaro), x * 0.29, 0, 0.05, [0.23, 0.09, 0.06]));
    const orecchio = fondi(o);
    orecchio.position.set(x * 0.52, 0.16, 0);
    orecchio.rotation.z = -x * 0.35;
    orecchie.push(orecchio);
    testa.add(orecchio);
  }

  const c = new Group();
  const cono = pezzo(new ConeGeometry(0.24, 0.5, 24), opaco(COLORI.lampone), 0, 0.26, 0);
  const bordo = pezzo(new TorusGeometry(0.22, 0.075, 10, 24), crema, 0, 0.02, 0);
  bordo.rotation.x = Math.PI / 2;
  c.add(cono, bordo, pezzo(sfera, crema, 0, 0.53, 0, 0.09));
  const cappello = fondi(c);
  cappello.position.set(0, 0.47, 0);
  testa.add(cappello);

  return {
    radice,
    corpo,
    testa,
    occhi: occhi(testa, 0.44, 0.08, 0.24, 0.13),
    bocca,
    orecchie,
    zampe,
    cappello,
  };
}

export interface Principessa {
  radice: Group;
  corpo: Group;
  braccia: Group[];
  dono: Group;
}

export type Acconciatura = 'meringa' | 'mirtilla' | 'cannella';

const STILI = {
  meringa: { pelle: '#ffd9c2', capelli: '#fff0dc', abito: '#8fd6c1', orlo: '#fff8ef' },
  mirtilla: { pelle: '#e8b48f', capelli: '#2c2a63', abito: '#7a6fe0', orlo: '#d8d2ff' },
  cannella: { pelle: '#8d5637', capelli: '#3b1d1a', abito: '#ff9355', orlo: '#ffe0b8' },
};

export function creaPrincipessa(stile: Acconciatura): Principessa {
  const s = STILI[stile];
  const pelle = opaco(s.pelle, 0.7);
  const capelli = opaco(s.capelli, 0.6);
  const abito = opaco(s.abito, 0.5);
  const orlo = opaco(s.orlo, 0.6);
  const radice = new Group();
  const corpo = new Group();
  radice.add(corpo);
  const g = new Group();

  const gonna = new LatheGeometry(
    [
      [0.02, 0],
      [0.95, 0],
      [1, 0.1],
      [0.93, 0.35],
      [0.74, 0.7],
      [0.48, 1.05],
      [0.26, 1.32],
      [0.3, 1.52],
      [0.33, 1.72],
      [0.2, 1.88],
      [0.02, 1.9],
    ].map(([x, y]) => new Vector2(x, y)),
    48
  );
  const p = gonna.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const k = 1 + 0.05 * Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 12) * Math.max(0, 1 - y);
    p.setX(i, p.getX(i) * k);
    p.setZ(i, p.getZ(i) * k);
  }
  gonna.computeVertexNormals();
  g.add(pezzo(gonna, abito));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.add(pezzo(sfera, orlo, Math.cos(a) * 0.93, 0.12, Math.sin(a) * 0.93, [0.27, 0.13, 0.27]));
  }
  const cintura = pezzo(new TorusGeometry(0.27, 0.05, 10, 28), raso, 0, 1.33, 0);
  cintura.rotation.x = Math.PI / 2;
  g.add(cintura, pezzo(new CylinderGeometry(0.09, 0.1, 0.2, 14), pelle, 0, 1.94, 0));
  const nodo = fiocco(0.26);
  nodo.position.set(0, 1.34, 0.32);
  g.add(nodo);

  // testa
  const y = 2.42;
  g.add(pezzo(sfera, pelle, 0, y, 0, [0.5, 0.48, 0.47]));
  for (const x of [-1, 1]) {
    g.add(pezzo(sfera, opaco('#ff8fa6'), x * 0.29, y - 0.13, 0.35, [0.085, 0.05, 0.04]));
    const ciglia = pezzo(
      new TorusGeometry(0.075, 0.014, 6, 12, Math.PI),
      opaco(COLORI.scuro),
      x * 0.18,
      y + 0.05,
      0.445
    );
    g.add(ciglia);
  }
  const sorriso = pezzo(
    new TorusGeometry(0.075, 0.016, 6, 14, Math.PI),
    opaco('#a02c4e'),
    0,
    y - 0.13,
    0.45
  );
  sorriso.rotation.z = Math.PI;
  g.add(sorriso);
  // calotta: lascia libero il viso
  g.add(pezzo(sfera, capelli, 0, y + 0.09, -0.1, [0.55, 0.52, 0.49]));

  if (stile === 'meringa') {
    [0.42, 0.33, 0.23, 0.12].forEach((r, i) => {
      const giro = pezzo(new TorusGeometry(r * 0.62, r * 0.42, 12, 28), capelli);
      giro.position.set(0, y + 0.52 + i * 0.17, -0.12);
      giro.rotation.x = Math.PI / 2;
      g.add(giro);
    });
  } else if (stile === 'mirtilla') {
    for (const x of [-1, 1]) {
      g.add(pezzo(sfera, capelli, x * 0.46, y + 0.42, -0.08, 0.26));
      for (let i = 0; i < 4; i++)
        g.add(
          pezzo(sfera, capelli, x * (0.5 + i * 0.03), y - 0.15 - i * 0.2, -0.1, 0.13 - i * 0.015)
        );
    }
  } else {
    for (let i = 0; i < 22; i++) {
      const a = Math.PI * (0.02 + (i % 11) / 10.4);
      const b = i < 11 ? -0.12 : -0.38;
      g.add(pezzo(sfera, capelli, Math.cos(a) * 0.62, y + 0.12 + Math.sin(a) * 0.5, b, 0.27));
    }
  }

  // corona
  const altezza = stile === 'meringa' ? y + 0.42 : y + 0.6;
  const raggio = stile === 'meringa' ? 0.36 : 0.25;
  const z = stile === 'meringa' ? 0.0 : 0.12;
  const cerchio = pezzo(new TorusGeometry(raggio, 0.035, 8, 28), oro, 0, altezza, z);
  cerchio.rotation.x = Math.PI / 2;
  g.add(cerchio);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + Math.PI / 2;
    const px = Math.cos(a) * raggio;
    const pz = Math.sin(a) * raggio + z;
    g.add(pezzo(new ConeGeometry(0.06, 0.2, 8), oro, px, altezza + 0.1, pz));
    g.add(pezzo(sfera, raso, px, altezza + 0.22, pz, 0.035));
  }
  corpo.add(fondi(g));
  const o = new Group();
  corpo.add(o);
  occhi(o, 0.42, y + 0.01, 0.18, 0.085);

  const braccia: Group[] = [];
  for (const x of [-1, 1]) {
    const b = new Group();
    b.add(pezzo(sfera, orlo, 0, 0, 0, 0.17));
    b.add(pezzo(new CapsuleGeometry(0.065, 0.42, 6, 12), pelle, 0, -0.32, 0));
    b.add(pezzo(sfera, pelle, 0, -0.58, 0, 0.09));
    const braccio = fondi(b);
    braccio.position.set(x * 0.36, 1.7, 0);
    braccio.rotation.set(-0.9, 0, x * 0.35);
    braccia.push(braccio);
    corpo.add(braccio);
  }
  const dono = fiocco(0.42);
  dono.position.set(0, 1.5, 0.85);
  radice.add(dono);
  return { radice, corpo, braccia, dono };
}

function neveSu(r: number, x: number, y: number, z: number): Mesh {
  return pezzo(sfera, opaco('#fff7fb', 0.9), x, y, z, [r, r * 0.22, r]);
}

export function creaCastello(): Group {
  const g = new Group();
  const muro = opaco('#ffdbe6', 0.85);
  const tetto = opaco('#c94f8c', 0.55);
  const torre = (x: number, z: number, r: number, h: number, piani: number) => {
    g.add(pezzo(new CylinderGeometry(r, r * 1.1, h, 28), muro, x, h / 2, z));
    g.add(pezzo(new CylinderGeometry(r * 1.22, r, 0.5, 28), opaco(COLORI.panna), x, h, z));
    const profilo = [
      [r * 1.4, 0],
      [r * 0.95, r * 0.75],
      [r * 0.45, r * 1.9],
      [0.02, r * 3.3],
    ].map(([a, b]) => new Vector2(a, b));
    g.add(pezzo(new LatheGeometry(profilo, 28), tetto, x, h + 0.2, z));
    g.add(neveSu(r * 1.38, x, h + 0.22, z));
    g.add(pezzo(sfera, oro, x, h + 0.25 + r * 3.35, z, r * 0.15));
    for (let i = 0; i < piani; i++) {
      const y = h - 1.1 - i * 2;
      g.add(pezzo(sfera, finestra, x, y, z + r * 0.98, [r * 0.24, r * 0.42, 0.14]));
    }
  };
  torre(0, -3, 2.1, 9.4, 2);
  torre(-3.6, -1.4, 1.3, 7, 2);
  torre(3.6, -1.4, 1.3, 7.6, 2);
  torre(-6.8, 0, 1.5, 5.2, 2);
  torre(6.8, 0, 1.5, 5.2, 2);
  g.add(pezzo(new BoxGeometry(13, 3.8, 2), muro, 0, 1.9, 0));
  for (let i = 0; i < 12; i++) {
    const x = -5 + (i * 10) / 11;
    g.add(pezzo(new BoxGeometry(0.55, 0.6, 2.1), opaco(COLORI.panna), x, 4.1, 0));
    g.add(neveSu(0.36, x, 4.42, 0.4));
  }
  const arco = new Shape();
  arco.moveTo(-1.2, 0);
  arco.lineTo(-1.2, 1.6);
  arco.absarc(0, 1.6, 1.2, Math.PI, 0, true);
  arco.lineTo(1.2, 0);
  const porta = new ExtrudeGeometry(arco, { depth: 0.12, bevelEnabled: false });
  g.add(pezzo(porta, oro, 0, 0, 0.98, [1.15, 1.08, 1]));
  g.add(pezzo(porta, finestra, 0, 0, 1.05));
  const f = fiocco(1.25);
  f.position.set(0, 3.5, 1.35);
  g.add(f);
  return fondi(g);
}

export function creaCasetta(muro: string, tetto: string): Group {
  const g = new Group();
  g.add(pezzo(new BoxGeometry(2.4, 2, 2.2), opaco(muro, 0.8), 0, 1, 0));
  const s = new Shape();
  s.moveTo(-1.55, 0);
  s.lineTo(0, 1.75);
  s.lineTo(1.55, 0);
  const falda = new ExtrudeGeometry(s, {
    depth: 2.3,
    bevelEnabled: true,
    bevelSize: 0.12,
    bevelThickness: 0.12,
    bevelSegments: 4,
  });
  g.add(pezzo(falda, opaco(tetto, 0.7), 0, 1.95, -1.15));
  g.add(pezzo(falda, opaco('#fff7fb', 0.9), 0, 2.22, -1.0, [0.9, 0.92, 0.87]));
  g.add(pezzo(new BoxGeometry(0.4, 1.1, 0.4), opaco(muro), 0.75, 3.2, -0.3));
  g.add(neveSu(0.32, 0.75, 3.78, -0.3));
  g.add(pezzo(new BoxGeometry(0.62, 1.15, 0.1), opaco(tetto), -0.55, 0.58, 1.1));
  g.add(pezzo(sfera, oro, -0.35, 0.6, 1.18, 0.05));
  g.add(pezzo(new BoxGeometry(0.72, 0.72, 0.1), opaco(COLORI.panna), 0.55, 1.1, 1.08));
  g.add(pezzo(new BoxGeometry(0.56, 0.56, 0.12), finestra, 0.55, 1.1, 1.1));
  const f = fiocco(0.36);
  f.position.set(0, 2.65, 1.38);
  g.add(f);
  return fondi(g);
}

let righe: MeshStandardMaterial | null = null;
export function creaBastoncino(): Group {
  if (!righe) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d')!;
    x.fillStyle = '#fff6f2';
    x.fillRect(0, 0, 64, 64);
    x.fillStyle = COLORI.lampone;
    for (const d of [-64, 0, 64]) {
      x.beginPath();
      x.moveTo(d, 0);
      x.lineTo(d + 32, 0);
      x.lineTo(d + 96, 64);
      x.lineTo(d + 64, 64);
      x.fill();
    }
    const t = new CanvasTexture(c);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.colorSpace = SRGBColorSpace;
    t.repeat.set(1, 4);
    righe = new MeshStandardMaterial({ map: t, roughness: 0.35 });
  }
  const g = new Group();
  g.add(pezzo(new CylinderGeometry(0.12, 0.12, 2, 14), righe, 0, 1, 0));
  const manico = new TorusGeometry(0.36, 0.12, 12, 24, Math.PI);
  const uv = manico.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i) * 0.6);
  g.add(pezzo(manico, righe, 0.36, 2, 0));
  g.add(pezzo(sfera, righe, 0.72, 2, 0, 0.12));
  return fondi(g);
}

export const ALTEZZA_ALBERO = 10.6;
/** Raggio dell'albero alla quota y, usato per appoggiare luci, palline e fiocchi. */
export const raggioAlbero = (y: number) => Math.max(0.1, 4.1 * (1 - (y - 1.2) / 9.4));

export function creaAlbero(): Group {
  const g = new Group();
  g.add(pezzo(new CylinderGeometry(0.55, 0.75, 1.8, 16), opaco('#6b3a2e'), 0, 0.9, 0));
  const verde = opaco('#23806a', 0.8);
  const brina = opaco('#bdeadb', 0.9);
  const piani = 7;
  for (let i = 0; i < piani; i++) {
    const y = 1.3 + i * 1.2;
    const r = raggioAlbero(y) * 1.02;
    const h = 2.5 - i * 0.08;
    for (const [mat, dy, k] of [
      [verde, 0, 1],
      [brina, -0.05, 0.985],
    ] as const) {
      const c = new ConeGeometry(r * k, h, 72, 5, true);
      const p = c.attributes.position;
      for (let v = 0; v < p.count; v++) {
        const giu = 0.5 - p.getY(v) / h;
        const a = Math.atan2(p.getZ(v), p.getX(v));
        const onda = Math.abs(Math.sin(a * 6 + i));
        p.setY(v, p.getY(v) - onda * giu * giu * 0.42);
        const largo = 1 + 0.07 * giu * onda;
        p.setX(v, p.getX(v) * largo);
        p.setZ(v, p.getZ(v) * largo);
      }
      c.computeVertexNormals();
      g.add(pezzo(c, mat, 0, y + h / 2 + dy, 0));
    }
  }
  verde.side = DoubleSide;
  const palline = [COLORI.rosa, COLORI.oro, COLORI.panna, COLORI.indaco, COLORI.albicocca];
  for (let i = 0; i < 64; i++) {
    const q = (i + 0.5) / 64;
    const y = 1.5 + 8 * (1 - Math.sqrt(1 - q));
    const a = i * 2.39996;
    const r = raggioAlbero(y) * 0.98;
    const colore = palline[i % palline.length];
    g.add(pezzo(sfera, opaco(colore, 0.18), Math.cos(a) * r, y, Math.sin(a) * r, 0.2 - q * 0.06));
  }
  return fondi(g);
}

export function creaStella(raggio: number, materiale: Material): Mesh {
  const s = new Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? raggio * 0.48 : raggio;
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  const g = new ExtrudeGeometry(s, {
    depth: raggio * 0.1,
    bevelSize: raggio * 0.12,
    bevelThickness: raggio * 0.2,
    bevelSegments: 3,
  });
  g.translate(0, 0, -raggio * 0.05);
  return new Mesh(g, materiale);
}

export interface Dono {
  radice: Group;
  coperchio: Group;
}

export function creaDono(lato = 2, carta = COLORI.rosaChiaro): Dono {
  const radice = new Group();
  const m = opaco(carta, 0.45);
  const nastro = lato * 0.17;
  const s = new Group();
  s.add(pezzo(new BoxGeometry(lato, lato * 0.8, lato), m, 0, lato * 0.4, 0));
  s.add(pezzo(new BoxGeometry(nastro, lato * 0.8, lato * 1.02), raso, 0, lato * 0.402, 0));
  s.add(pezzo(new BoxGeometry(lato * 1.02, lato * 0.8, nastro), raso, 0, lato * 0.402, 0));
  radice.add(fondi(s));
  const c = new Group();
  const h = lato * 0.2;
  c.add(pezzo(new BoxGeometry(lato * 1.1, h, lato * 1.1), m, 0, h / 2, 0));
  c.add(pezzo(new BoxGeometry(nastro, h * 1.06, lato * 1.12), raso, 0, h / 2, 0));
  c.add(pezzo(new BoxGeometry(lato * 1.12, h * 1.06, nastro), raso, 0, h / 2, 0));
  const f = fiocco(lato * 0.44);
  f.position.set(0, h + lato * 0.2, 0.05);
  c.add(f);
  const coperchio = fondi(c);
  coperchio.position.y = lato * 0.8;
  radice.add(coperchio);
  return { radice, coperchio };
}
