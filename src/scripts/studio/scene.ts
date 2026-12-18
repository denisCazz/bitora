/**
 * Scena 3D di Bitora Studio.
 *
 * Una piattaforma con l'attività del visitatore al centro (edificio diverso
 * per settore) e sei piazzole intorno: i moduli scelti dall'AI si
 * materializzano sulla loro piazzola ("dal progetto alla realtà") e si
 * collegano all'edificio con impulsi di dati. Le piazzole vuote si toccano
 * per aggiungere un modulo.
 *
 * Prestazioni: il canvas sta dentro la pagina e scorre con essa (nessun
 * legame con lo scroll, quindi nessun lag), si ferma fuori schermo o a scheda
 * nascosta e su mobile disegna a 30 fps.
 */
import {
  AdditiveBlending,
  AmbientLight,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  EdgesGeometry,
  Group,
  IcosahedronGeometry,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Raycaster,
  RingGeometry,
  SRGBColorSpace,
  Scene,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Material,
  type Object3D,
} from 'three';
import { MODULES, type ModuleId, type SectorId } from '../../lib/studio/catalog';

export interface StudioSceneOptions {
  container: HTMLElement;
  labels: Map<ModuleId, HTMLElement>;
  compact: boolean;
  onToggle: (id: ModuleId) => void;
}

export interface StudioScene {
  setSector: (sector: SectorId | null, name?: string) => void;
  setModules: (ids: ModuleId[]) => void;
  setThinking: (on: boolean) => void;
  celebrate: () => void;
  destroy: () => void;
}

const TAU = Math.PI * 2;
const PAD_R = 3.05;
const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
const back = (t: number) => {
  const c = 1.7;
  const x = Math.min(1, Math.max(0, t)) - 1;
  return 1 + (c + 1) * x * x * x + c * x * x;
};

let glowTex: CanvasTexture | null = null;
function glow(color: string | number, scale: number, opacity: number): Sprite {
  if (!glowTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.3, 'rgba(255,255,255,0.4)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    glowTex = new CanvasTexture(c);
  }
  const s = new Sprite(
    new SpriteMaterial({
      map: glowTex,
      color: new Color(color),
      transparent: true,
      opacity,
      blending: AdditiveBlending,
      depthWrite: false,
    })
  );
  s.scale.setScalar(scale);
  return s;
}

/* —————————————————— Materiali condivisi —————————————————— */
const M = {
  wall: new MeshStandardMaterial({ color: 0xe8eef2, roughness: 0.75, flatShading: true }),
  wall2: new MeshStandardMaterial({ color: 0x9fb3c1, roughness: 0.8, flatShading: true }),
  roof: new MeshStandardMaterial({ color: 0x1e2a33, roughness: 0.6, flatShading: true }),
  glass: new MeshStandardMaterial({
    color: 0x0b3a46,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.55,
    roughness: 0.2,
    metalness: 0.3,
  }),
  warm: new MeshStandardMaterial({ color: 0xfde68a, emissive: 0xfbbf24, emissiveIntensity: 0.7 }),
  red: new MeshStandardMaterial({ color: 0xef4444, roughness: 0.6, flatShading: true }),
  white: new MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6, flatShading: true }),
  dark: new MeshStandardMaterial({ color: 0x111827, roughness: 0.5, metalness: 0.4 }),
  green: new MeshStandardMaterial({ color: 0x22c55e, roughness: 0.8, flatShading: true }),
  water: new MeshStandardMaterial({
    color: 0x0ea5e9,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.35,
    roughness: 0.1,
  }),
};

function box(w: number, h: number, d: number, mat: Material, x = 0, y = 0, z = 0): Mesh {
  const m = new Mesh(new BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  return m;
}

function windows(g: Group, w: number, floors: number, floorH: number, z: number, y0 = 0) {
  const cols = Math.max(2, Math.round(w / 0.45));
  for (let f = 0; f < floors; f++)
    for (let c = 0; c < cols; c++) {
      const x = -w / 2 + (c + 0.5) * (w / cols);
      const win = box(
        0.22,
        0.24,
        0.02,
        Math.random() > 0.35 ? M.warm : M.glass,
        x,
        y0 + 0.2 + f * floorH,
        z
      );
      g.add(win);
    }
}

/** Edificio stilizzato per settore. Alto circa 1.6–2.6, largo circa 2. */
function building(sector: SectorId | null): Group {
  const g = new Group();
  switch (sector) {
    case 'ristorazione': {
      g.add(box(2.1, 1.1, 1.5, M.wall));
      g.add(box(2.2, 0.12, 1.6, M.roof, 0, 1.1));
      for (let i = 0; i < 7; i++)
        g.add(box(0.3, 0.06, 0.5, i % 2 ? M.white : M.red, -0.9 + i * 0.3, 0.82, 0.95));
      g.add(box(0.7, 0.75, 0.02, M.glass, -0.45, 0, 0.76));
      g.add(box(0.45, 0.7, 0.02, M.dark, 0.55, 0, 0.76));
      g.add(box(0.22, 0.6, 0.22, M.wall2, 0.7, 1.2, -0.3));
      break;
    }
    case 'negozio': {
      g.add(box(2, 1.3, 1.4, M.wall));
      g.add(box(2.1, 0.1, 1.5, M.roof, 0, 1.3));
      g.add(box(1.5, 0.8, 0.02, M.glass, 0, 0.05, 0.71));
      for (let i = 0; i < 6; i++)
        g.add(box(0.34, 0.06, 0.45, i % 2 ? M.white : M.glass, -0.85 + i * 0.34, 0.98, 0.9));
      g.add(box(1.1, 0.22, 0.04, M.warm, 0, 1.06, 0.73));
      break;
    }
    case 'b2b': {
      g.add(box(2.6, 1.0, 1.7, M.wall2));
      for (let i = 0; i < 4; i++) {
        const t = new Mesh(new ConeGeometry(0.42, 0.42, 3), M.roof);
        t.rotation.set(0, 0, Math.PI / 2);
        t.rotation.y = Math.PI / 2;
        t.scale.set(1, 1, 4);
        t.position.set(-0.98 + i * 0.65, 1.14, 0);
        g.add(t);
      }
      g.add(box(0.7, 0.6, 0.02, M.dark, -0.6, 0, 0.86));
      g.add(box(0.7, 0.6, 0.02, M.dark, 0.3, 0, 0.86));
      g.add(box(0.16, 1.7, 0.16, M.wall, 1.05, 0, -0.55));
      g.add(box(0.5, 0.35, 0.5, M.white, 1.0, 0, 1.2));
      break;
    }
    case 'tecnici': {
      g.add(box(1.7, 1.2, 1.4, M.wall));
      g.add(box(1.8, 0.1, 1.5, M.roof, 0, 1.2));
      g.add(box(0.9, 0.85, 0.02, M.dark, -0.2, 0, 0.71));
      // Furgone
      const van = new Group();
      van.add(box(0.9, 0.45, 0.45, M.white, 0, 0.1));
      van.add(box(0.32, 0.32, 0.44, M.white, 0.58, 0.1));
      van.add(box(0.02, 0.16, 0.36, M.glass, 0.75, 0.3));
      van.add(box(0.7, 0.06, 0.46, M.glass, -0.05, 0.38));
      for (const [x, z] of [
        [-0.28, 0.23],
        [0.45, 0.23],
        [-0.28, -0.23],
        [0.45, -0.23],
      ]) {
        const w = new Mesh(new CylinderGeometry(0.1, 0.1, 0.06, 12), M.dark);
        w.rotation.x = Math.PI / 2;
        w.position.set(x, 0.1, z);
        van.add(w);
      }
      van.position.set(0.5, 0, 1.25);
      van.rotation.y = -0.3;
      g.add(van);
      break;
    }
    case 'professionista': {
      g.add(box(1.4, 2.4, 1.2, M.wall));
      g.add(box(1.5, 0.1, 1.3, M.roof, 0, 2.4));
      windows(g, 1.2, 4, 0.55, 0.61);
      g.add(box(0.4, 0.5, 0.02, M.glass, 0, 0, 0.62));
      break;
    }
    case 'ospitalita': {
      g.add(box(2.1, 1.5, 1.3, M.wall));
      const roof = new Mesh(new ConeGeometry(1.65, 0.8, 4), M.red);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1, 1, 0.65);
      roof.position.y = 1.9;
      g.add(roof);
      windows(g, 1.8, 2, 0.6, 0.66);
      const pool = box(1.1, 0.05, 0.6, M.water, -0.4, 0, 1.15);
      g.add(pool);
      for (const x of [0.6, 0.95]) {
        const tree = new Mesh(new ConeGeometry(0.22, 0.6, 6), M.green);
        tree.position.set(x, 0.45, 1.1);
        g.add(tree);
      }
      break;
    }
    default: {
      g.add(box(1.8, 1.6, 1.4, M.wall));
      g.add(box(1.9, 0.1, 1.5, M.roof, 0, 1.6));
      windows(g, 1.6, 2, 0.6, 0.71);
      g.add(box(0.4, 0.55, 0.02, M.glass, 0, 0, 0.72));
    }
  }
  return g;
}

/** Insegna con il nome dell'attività: il progetto diventa "suo". */
function sign(name: string): Group {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const g2 = c.getContext('2d')!;
  const grd = g2.createLinearGradient(0, 0, 512, 160);
  grd.addColorStop(0, '#0e7490');
  grd.addColorStop(1, '#0b1419');
  g2.fillStyle = grd;
  g2.fillRect(0, 0, 512, 160);
  g2.strokeStyle = '#67e8f9';
  g2.lineWidth = 8;
  g2.strokeRect(4, 4, 504, 152);
  g2.fillStyle = '#ffffff';
  let size = 64;
  g2.font = `700 ${size}px system-ui, sans-serif`;
  while (g2.measureText(name).width > 460 && size > 26) {
    size -= 4;
    g2.font = `700 ${size}px system-ui, sans-serif`;
  }
  g2.textAlign = 'center';
  g2.textBaseline = 'middle';
  g2.fillText(name, 256, 84);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  const face = new MeshBasicMaterial({ map: tex });
  const side = new MeshBasicMaterial({ color: 0x0b1419 });
  const board = new Mesh(new BoxGeometry(1.5, 0.47, 0.05), [side, side, side, side, face, face]);
  board.position.y = 1.05;
  const g = new Group();
  g.add(board);
  g.add(box(0.05, 0.82, 0.05, M.dark, -0.6, 0));
  g.add(box(0.05, 0.82, 0.05, M.dark, 0.6, 0));
  return g;
}

/* —————————————————— Modelli dei moduli —————————————————— */
function moduleModel(
  id: ModuleId,
  color: Color
): { g: Group; spin?: Object3D; anim?: (t: number) => void } {
  const g = new Group();
  const accent = new MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.65,
    roughness: 0.35,
    flatShading: true,
  });
  switch (id) {
    case 'sito': {
      g.add(box(0.1, 0.35, 0.1, M.dark, 0, 0, 0));
      g.add(box(0.45, 0.04, 0.3, M.dark));
      const scr = box(1.0, 0.64, 0.06, M.dark, 0, 0.35);
      g.add(scr);
      g.add(box(0.9, 0.54, 0.01, accent, 0, 0.4, 0.035));
      return { g };
    }
    case 'ecommerce': {
      const tape = accent;
      const card = new MeshStandardMaterial({ color: 0xc48a4a, roughness: 0.85 });
      g.add(box(0.55, 0.38, 0.45, card, -0.2, 0, 0));
      g.add(box(0.56, 0.39, 0.08, tape, -0.2, 0, 0));
      g.add(box(0.45, 0.32, 0.4, card, 0.28, 0, 0.05));
      g.add(box(0.46, 0.33, 0.07, tape, 0.28, 0, 0.05));
      const top = box(0.42, 0.3, 0.36, card, 0.02, 0.38, 0);
      top.rotation.y = 0.4;
      g.add(top);
      return { g, spin: top };
    }
    case 'gestionale': {
      g.add(box(0.6, 1.05, 0.5, M.dark));
      const leds: Mesh[] = [];
      for (let i = 0; i < 5; i++) {
        g.add(box(0.5, 0.012, 0.01, M.wall2, 0, 0.15 + i * 0.18, 0.256));
        const led = box(0.05, 0.05, 0.02, accent, 0.18, 0.11 + i * 0.18, 0.26);
        leds.push(led);
        g.add(led);
      }
      return {
        g,
        anim: t => leds.forEach((l, i) => (l.visible = Math.sin(t * 6 + i * 1.7) > -0.3)),
      };
    }
    case 'app': {
      const p = new Group();
      p.add(box(0.42, 0.84, 0.05, M.dark));
      p.add(box(0.36, 0.72, 0.01, accent, 0, 0.06, 0.03));
      p.rotation.x = -0.15;
      p.position.y = 0.1;
      g.add(p);
      return { g, spin: p };
    }
    case 'ai': {
      const core = new Mesh(new IcosahedronGeometry(0.34, 1), accent);
      core.position.y = 0.6;
      g.add(core);
      const n = 40;
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        pos.set([Math.cos(a) * 0.6, 0.6 + Math.sin(a * 3) * 0.08, Math.sin(a) * 0.6], i * 3);
      }
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(pos, 3));
      const ring = new Points(
        geo,
        new PointsMaterial({
          color,
          size: 0.06,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
        })
      );
      g.add(ring);
      g.add(Object.assign(glow(color.getHex(), 1.6, 0.4), {}));
      g.children[g.children.length - 1].position.y = 0.6;
      return { g, spin: ring, anim: t => core.rotation.set(t * 0.6, t * 0.9, 0) };
    }
    case 'nfc': {
      const card = new Group();
      card.add(box(0.8, 0.5, 0.03, M.dark));
      card.add(box(0.14, 0.11, 0.01, M.warm, -0.22, 0.28, 0.02));
      card.position.y = 0.25;
      card.rotation.x = -0.2;
      g.add(card);
      const rings: Mesh[] = [];
      for (let i = 0; i < 3; i++) {
        const r = new Mesh(
          new TorusGeometry(0.35, 0.012, 6, 48),
          new MeshBasicMaterial({ color, transparent: true, opacity: 0.6 })
        );
        r.position.set(0, 0.5, 0.05);
        rings.push(r);
        g.add(r);
      }
      return {
        g,
        anim: t =>
          rings.forEach((r, i) => {
            const k = (t * 0.5 + i / 3) % 1;
            r.scale.setScalar(0.6 + k * 1.4);
            (r.material as MeshBasicMaterial).opacity = (1 - k) * 0.6;
          }),
      };
    }
  }
}

export function mountStudioScene(opts: StudioSceneOptions): StudioScene {
  const { container, labels, compact } = opts;
  const renderer = new WebGLRenderer({
    antialias: !compact,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, compact ? 1.25 : 2));
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.className = 'st3d__canvas';
  canvas.setAttribute('aria-hidden', 'true');
  container.prepend(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(34, 1, 0.1, 100);
  scene.add(new AmbientLight(0xbfd8e6, 0.9));
  const sun = new DirectionalLight(0xffffff, 1.6);
  sun.position.set(5, 9, 6);
  scene.add(sun);
  const rim = new DirectionalLight(0x22d3ee, 0.8);
  rim.position.set(-6, 3, -5);
  scene.add(rim);

  const world = new Group();
  scene.add(world);

  // Piattaforma "blueprint"
  const base = new Mesh(
    new CylinderGeometry(4.3, 4.45, 0.28, 64),
    new MeshStandardMaterial({ color: 0x0b1419, roughness: 0.8, metalness: 0.2 })
  );
  base.position.y = -0.14;
  world.add(base);
  const edge = new Mesh(
    new TorusGeometry(4.32, 0.02, 6, 128),
    new MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.8 })
  );
  edge.rotation.x = Math.PI / 2;
  world.add(edge);
  const gridMat = new LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.12 });
  const gridPts: number[] = [];
  for (let i = -4; i <= 4; i++) {
    const h = Math.sqrt(Math.max(0, 4.2 * 4.2 - i * i));
    gridPts.push(i, 0.005, -h, i, 0.005, h, -h, 0.005, i, h, 0.005, i);
  }
  const gridGeo = new BufferGeometry();
  gridGeo.setAttribute('position', new BufferAttribute(new Float32Array(gridPts), 3));
  world.add(new LineSegments(gridGeo, gridMat));
  const shadow = new Mesh(
    new CircleGeometry(1.7, 40),
    new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.01;
  world.add(shadow);

  // Anello di scansione ("l'AI sta pensando")
  const scan = new Mesh(
    new RingGeometry(0.2, 4.2, 64, 1, 0, 0.6),
    new MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0,
      side: 2,
      depthWrite: false,
    })
  );
  scan.rotation.x = -Math.PI / 2;
  scan.position.y = 0.02;
  world.add(scan);

  // Edificio
  const site = new Group();
  world.add(site);
  let current: { g: Group; wire: LineSegments[]; t: number } | null = null;
  let leaving: { g: Group; t: number } | null = null;

  function makeBuilding(sector: SectorId | null, name?: string) {
    const g = building(sector);
    const wire: LineSegments[] = [];
    const wireMat = new LineBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.9 });
    g.traverse(o => {
      const m = o as Mesh;
      if (m.isMesh && m.geometry) {
        const l = new LineSegments(new EdgesGeometry(m.geometry, 30), wireMat);
        l.position.copy(m.position);
        l.rotation.copy(m.rotation);
        l.scale.copy(m.scale);
        wire.push(l);
      }
    });
    wire.forEach(l => g.add(l));
    if (name) {
      const sg = sign(name);
      sg.position.set(-1.25, 0, 1.55);
      sg.rotation.y = 0.35;
      g.add(sg);
    }
    return { g, wire, t: 0 };
  }

  let blueprint = true; // prima del piano: edificio solo in filo di ferro
  function setBuildingVisual(b: NonNullable<typeof current>, solidK: number) {
    b.g.children.forEach(c => {
      const m = c as Mesh;
      if (m.isMesh) m.visible = solidK > 0.02;
    });
    b.g.scale.set(1, Math.max(0.02, blueprint ? 1 : back(b.t * 1.4)), 1);
    const wm = b.wire[0]?.material as LineBasicMaterial | undefined;
    if (wm) wm.opacity = blueprint ? 0.85 : Math.max(0.08, 0.9 - b.t * 1.2);
  }

  current = makeBuilding(null);
  site.add(current.g);

  // Piazzole e moduli
  interface Pad {
    id: ModuleId;
    angle: number;
    color: Color;
    pad: Mesh;
    ring: Mesh;
    hit: Mesh;
    holder: Group;
    model: ReturnType<typeof moduleModel>;
    beam: LineSegments;
    pulses: Mesh[];
    on: boolean;
    k: number; // 0..1 materializzazione
  }
  const pads: Pad[] = MODULES.map((m, i) => {
    const angle = (i / MODULES.length) * TAU + Math.PI / 6;
    const color = new Color(m.color);
    const x = Math.cos(angle) * PAD_R;
    const z = Math.sin(angle) * PAD_R;
    const pad = new Mesh(
      new CylinderGeometry(0.62, 0.66, 0.06, 32),
      new MeshStandardMaterial({ color: 0x0f1a20, emissive: color, emissiveIntensity: 0.08 })
    );
    pad.position.set(x, 0.03, z);
    world.add(pad);
    const ring = new Mesh(
      new TorusGeometry(0.64, 0.015, 6, 48),
      new MeshBasicMaterial({ color, transparent: true, opacity: 0.35 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, 0.07, z);
    world.add(ring);
    const hit = new Mesh(
      new CylinderGeometry(0.8, 0.8, 1.6, 12),
      new MeshBasicMaterial({ visible: false })
    );
    hit.position.set(x, 0.8, z);
    hit.userData.id = m.id;
    world.add(hit);
    const holder = new Group();
    holder.position.set(x, 0.06, z);
    holder.rotation.y = -angle + Math.PI / 2;
    const model = moduleModel(m.id, color);
    holder.add(model.g);
    holder.add(Object.assign(glow(m.color, 1.8, 0.25), {}));
    holder.scale.setScalar(0.001);
    world.add(holder);
    const bg = new BufferGeometry();
    bg.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([x * 0.78, 0.1, z * 0.78, x * 0.32, 0.6, z * 0.32]), 3)
    );
    const beam = new LineSegments(
      bg,
      new LineBasicMaterial({ color, transparent: true, opacity: 0 })
    );
    world.add(beam);
    const pulses = [0, 1, 2].map(() => {
      const p = new Mesh(
        new SphereGeometry(0.045, 8, 8),
        new MeshBasicMaterial({ color, transparent: true, opacity: 0 })
      );
      world.add(p);
      return p;
    });
    return { id: m.id, angle, color, pad, ring, hit, holder, model, beam, pulses, on: false, k: 0 };
  });

  // Coriandoli di luce (celebrazione dopo l'invio)
  const confN = compact ? 120 : 260;
  const confPos = new Float32Array(confN * 3);
  const confVel = new Float32Array(confN * 3);
  const confGeo = new BufferGeometry();
  confGeo.setAttribute('position', new BufferAttribute(confPos, 3));
  const confetti = new Points(
    confGeo,
    new PointsMaterial({
      color: 0xa5f3fc,
      size: 0.09,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: AdditiveBlending,
    })
  );
  world.add(confetti);
  let confT = -1;

  // —— Stato e interazione ——
  let thinking = false;
  let yaw = -0.5;
  let yawVel = 0;
  let dragging = false;
  let lastX = 0;
  let moved = 0;
  // Su mobile niente rotazione automatica: il 3D si muove solo se serve.
  let autoRotate = !compact;
  let lastInteraction = 0;
  const raycaster = new Raycaster();
  const ndc = new Vector2();
  let width = 1;
  let height = 1;
  const tmp = new Vector3();

  function pick(clientX: number, clientY: number): ModuleId | null {
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(
      pads.map(p => p.hit),
      false
    )[0];
    return hit ? (hit.object.userData.id as ModuleId) : null;
  }
  function onDown(e: PointerEvent) {
    dragging = true;
    moved = 0;
    lastX = e.clientX;
    autoRotate = false;
    lastInteraction = performance.now();
    wake();
  }
  function onMove(e: PointerEvent) {
    if (dragging) {
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      moved += Math.abs(dx);
      yaw += dx * 0.009;
      yawVel = dx * 0.0009;
      lastInteraction = performance.now();
      wake();
    } else if (e.pointerType === 'mouse') {
      canvas.style.cursor = pick(e.clientX, e.clientY) ? 'pointer' : 'grab';
    }
  }
  function onUp(e: PointerEvent) {
    if (!dragging) return;
    dragging = false;
    if (moved < 8) {
      const id = pick(e.clientX, e.clientY);
      if (id) opts.onToggle(id);
    }
  }
  canvas.style.cursor = 'grab';
  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', () => (dragging = false));

  function resize() {
    const r = container.getBoundingClientRect();
    width = Math.max(1, r.width);
    height = Math.max(1, r.height);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // Inquadra sempre tutta la piattaforma, anche su schermi stretti.
    const dist = 13.5 * Math.max(1, 1.05 / camera.aspect);
    camera.position.set(0, dist * 0.62, dist * 0.78);
    camera.lookAt(0, 0.5, 0);
    camera.updateProjectionMatrix();
    wake();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);

  // —— Loop ——
  let raf = 0;
  let running = false;
  let visible = true;
  let last = performance.now();
  let acc = 0;
  let time = 0;
  const minFrame = compact ? 1 / 30 : 0;

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const rawDt = Math.min(0.1, (now - last) / 1000);
    last = now;
    acc += rawDt;
    if (acc < minFrame) return;
    const dt = Math.min(0.05, acc);
    acc = 0;
    time += dt;

    if (!compact && !autoRotate && now - lastInteraction > 4000) autoRotate = true;
    if (!dragging) {
      yawVel *= 0.92;
      yaw += yawVel + (autoRotate || thinking ? dt * (thinking ? 0.6 : 0.12) : 0);
    }
    world.rotation.y = yaw;

    // Edificio: entra dal basso, quello vecchio scende.
    if (current) {
      current.t += dt;
      setBuildingVisual(current, 1);
    }
    if (leaving) {
      leaving.t += dt * 2.5;
      leaving.g.scale.y = Math.max(0.001, 1 - ease(leaving.t));
      if (leaving.t >= 1) {
        site.remove(leaving.g);
        disposeTree(leaving.g);
        leaving = null;
      }
    }

    const scanMat = scan.material as MeshBasicMaterial;
    scanMat.opacity += ((thinking ? 0.28 : 0) - scanMat.opacity) * Math.min(1, dt * 5);
    scan.rotation.z -= dt * 3;

    const halfW = width / 2;
    const halfH = height / 2;
    pads.forEach(p => {
      const target = p.on ? 1 : 0;
      p.k += (target - p.k) * Math.min(1, dt * (p.on ? 3.2 : 6));
      const s = p.on ? back(p.k) : p.k;
      p.holder.scale.setScalar(Math.max(0.001, s));
      p.holder.visible = p.k > 0.01;
      p.model.anim?.(time);
      if (p.model.spin) p.model.spin.rotation.y += dt * 0.8;
      p.holder.position.y = 0.06 + (p.on ? Math.sin(time * 1.6 + p.angle) * 0.04 : 0);
      (p.pad.material as MeshStandardMaterial).emissiveIntensity = 0.08 + p.k * 0.6;
      const ringMat = p.ring.material as MeshBasicMaterial;
      ringMat.opacity = p.on ? 0.9 : 0.25 + Math.sin(time * 2 + p.angle) * 0.1;
      p.ring.scale.setScalar(1 + (p.on ? 0 : Math.sin(time * 2 + p.angle) * 0.04));
      (p.beam.material as LineBasicMaterial).opacity = p.k * 0.6;
      p.pulses.forEach((pl, j) => {
        const k = (time * 0.6 + j / 3 + p.angle) % 1;
        const a = p.beam.geometry.getAttribute('position') as BufferAttribute;
        pl.position.set(
          a.getX(0) + (a.getX(1) - a.getX(0)) * k,
          a.getY(0) + (a.getY(1) - a.getY(0)) * k,
          a.getZ(0) + (a.getZ(1) - a.getZ(0)) * k
        );
        (pl.material as MeshBasicMaterial).opacity = p.k * Math.sin(k * Math.PI);
      });

      const label = labels.get(p.id);
      if (label) {
        tmp.set(Math.cos(p.angle) * PAD_R, 1.45, Math.sin(p.angle) * PAD_R);
        world.localToWorld(tmp);
        const depth = tmp.z;
        tmp.project(camera);
        const x = tmp.x * halfW + halfW;
        const y = -tmp.y * halfH + halfH;
        const front = Math.max(0, Math.min(1, (depth + PAD_R) / (2 * PAD_R)));
        label.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%) scale(${(0.86 + front * 0.18).toFixed(3)})`;
        label.style.zIndex = String(Math.round(front * 100));
        label.style.opacity = (p.on ? 0.75 + front * 0.25 : 0.45 + front * 0.4).toFixed(2);
      }
    });

    if (confT >= 0) {
      confT += dt;
      for (let i = 0; i < confN; i++) {
        confVel[i * 3 + 1] -= dt * 3.2;
        confPos[i * 3] += confVel[i * 3] * dt;
        confPos[i * 3 + 1] += confVel[i * 3 + 1] * dt;
        confPos[i * 3 + 2] += confVel[i * 3 + 2] * dt;
      }
      confGeo.getAttribute('position').needsUpdate = true;
      (confetti.material as PointsMaterial).opacity = Math.max(0, 1 - confT / 2.4);
      if (confT > 2.4) confT = -1;
    }

    renderer.render(scene, camera);

    // Riposo su mobile: quando nulla si muove (niente tocco, niente AI al
    // lavoro, animazioni finite) smettiamo di disegnare. Lo scroll della
    // pagina resta così completamente libero; ogni tocco o cambio risveglia.
    if (
      compact &&
      !dragging &&
      !thinking &&
      confT < 0 &&
      Math.abs(yawVel) < 0.0005 &&
      now - lastWake > 3000
    ) {
      stop();
    }
  }

  let lastWake = performance.now();
  function start() {
    if (running || !visible || document.hidden) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }
  function wake() {
    lastWake = performance.now();
    start();
  }
  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (!visible) return stop();
    // Su mobile, rientrando nello schermo durante lo scroll, basta un fotogramma.
    if (compact) {
      lastWake = performance.now() - 2950;
      start();
    } else wake();
  });
  io.observe(container);
  const onVis = () => (document.hidden ? stop() : wake());
  document.addEventListener('visibilitychange', onVis);
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    stop();
    container.dataset.lost = '1';
  });
  canvas.addEventListener('webglcontextrestored', () => {
    delete container.dataset.lost;
    resize();
    start();
  });

  resize();
  start();

  return {
    setSector(sector, name) {
      if (current) {
        leaving = { g: current.g, t: 0 };
      }
      blueprint = false;
      current = makeBuilding(sector, name?.trim().slice(0, 32) || undefined);
      current.g.scale.y = 0.02;
      site.add(current.g);
      wake();
    },
    setModules(ids) {
      pads.forEach(p => (p.on = ids.includes(p.id)));
      wake();
    },
    setThinking(on) {
      thinking = on;
      if (on && !compact) autoRotate = true;
      wake();
    },
    celebrate() {
      for (let i = 0; i < confN; i++) {
        confPos.set([0, 2.2, 0], i * 3);
        const a = Math.random() * TAU;
        const sp = 1.5 + Math.random() * 3;
        confVel.set([Math.cos(a) * sp, 2.5 + Math.random() * 3, Math.sin(a) * sp], i * 3);
      }
      confT = 0;
      wake();
    },
    destroy() {
      stop();
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      disposeTree(scene);
      renderer.dispose();
      canvas.remove();
    },
  };
}

function disposeTree(root: Object3D) {
  root.traverse(o => {
    const m = o as Mesh;
    m.geometry?.dispose();
  });
}
