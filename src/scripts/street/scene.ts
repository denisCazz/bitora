/**
 * Il corso di Bitora: una via con i siti veri dei clienti in vetrina e un
 * negozio libero che prende il nome del visitatore.
 *
 * Disegna solo quando qualcosa si muove: ferma, la scena non consuma nulla e
 * lo scorrimento della pagina resta libero.
 */
import {
  AmbientLight,
  BoxGeometry,
  CanvasTexture,
  DirectionalLight,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  RepeatWrapping,
  SRGBColorSpace,
  Scene,
  Shape,
  ShapeGeometry,
  Texture,
  Vector2,
  WebGLRenderer,
  type Material,
  type Object3D,
} from 'three';
import type { SectorId } from '../../lib/studio/catalog';
import { FONT, SITE_LOOK, drawSite, fitText } from './miniSite';

export interface StreetShop {
  sign: string;
  place: string;
  wall: string;
  ink: string;
  awning: string;
  /** Altezza in più rispetto al negozio più basso. */
  rise: number;
  /** Schermata del sito; assente per il negozio libero. */
  img?: HTMLImageElement;
}
export interface StreetOptions {
  canvas: HTMLCanvasElement;
  shops: StreetShop[];
  /** Posizione del negozio libero. */
  own: number;
  reduced: boolean;
  onOpen: (index: number) => void;
  onMove: (canPrev: boolean, canNext: boolean) => void;
}
export interface Street {
  setName: (name: string) => void;
  setSector: (sector: SectorId) => void;
  /** Alza la serranda del negozio libero. */
  open: () => void;
  step: (dir: 1 | -1) => void;
  /** Porta in vista il negozio libero; `shift` lo sposta (-1..1) nel riquadro. */
  focusOwn: (shift?: number) => void;
}

const W = 4.4; // larghezza di un negozio
const GROUND_H = 3.75;
const FLOOR_H = 1.85;
const DEPTH = 3;

const lambert = (color: string | number) => new MeshLambertMaterial({ color });
const mat = {
  roof: lambert('#b5492c'),
  cornice: lambert('#f7f3e8'),
  frame: lambert('#10291c'),
  shutter: lambert('#2e6b48'),
  glass: lambert('#8fb3a5'),
  pavement: lambert('#e9e3d3'),
  curb: lambert('#cfc7b2'),
  road: lambert('#0f3d28'),
  wood: lambert('#b98a4e'),
  leaf: lambert('#2f7d4c'),
  pepper: [lambert('#cc2d18'), lambert('#ffc61a'), lambert('#3c8f3f')],
};

function box(w: number, h: number, d: number, m: Material, x = 0, y = 0, z = 0): Mesh {
  const b = new Mesh(new BoxGeometry(w, h, d), m);
  b.position.set(x, y + h / 2, z);
  b.castShadow = true;
  b.receiveShadow = true;
  return b;
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function drawSign(g: CanvasRenderingContext2D, name: string, place: string, ink: string) {
  const { width: w, height: h } = g.canvas;
  g.clearRect(0, 0, w, h);
  g.fillStyle = ink;
  g.textBaseline = 'alphabetic';
  fitText(g, name, w - 20, 172, 56, 850);
  g.fillText(name, 8, 150);
  if (place) {
    g.font = `500 62px ${FONT}`;
    g.fillText(place, 10, 236);
  }
}

/** Tenda a righe con il bordo smerlato. */
function awning(color: string) {
  const stripes = 9;
  const tex = (scallop: boolean) =>
    canvasTexture(1024, scallop ? 128 : 64, g => {
      const s = 1024 / stripes;
      for (let i = 0; i < stripes; i++) {
        g.fillStyle = i % 2 ? '#ffffff' : color;
        if (!scallop) g.fillRect(i * s, 0, s + 1, 64);
        else {
          g.fillRect(i * s, 0, s + 1, 62);
          g.beginPath();
          g.arc((i + 0.5) * s, 62, s / 2, 0, Math.PI);
          g.fill();
        }
      }
    });
  const g = new Group();
  const w = W - 0.5;
  const top = new Mesh(
    new PlaneGeometry(w, 0.85),
    new MeshLambertMaterial({ map: tex(false), side: DoubleSide })
  );
  top.position.set(0, -0.425, 0);
  top.castShadow = true;
  const fringe = new Mesh(
    new PlaneGeometry(w, 0.32),
    new MeshLambertMaterial({ map: tex(true), side: DoubleSide, alphaTest: 0.5 })
  );
  const hinge = new Group();
  hinge.position.set(0, -0.85, 0);
  fringe.position.y = -0.16;
  hinge.add(fringe);
  g.add(top, hinge);
  return { g, hinge };
}

interface Built {
  group: Group;
  x: number;
  awning: ReturnType<typeof awning>;
  /** 0 aperta, 1 alzata: si alza al passaggio per mostrare il sito. */
  lift: number;
  liftTo: number;
  shutter?: Mesh;
  screen: MeshBasicMaterial;
}

function poseAwning(b: Built) {
  // Da riposo (sporgente) quasi in orizzontale quando si alza.
  const a = -0.95 - b.lift * 0.6;
  b.awning.g.rotation.x = a;
  b.awning.hinge.rotation.x = -a;
}

function shopfront(s: StreetShop, x: number) {
  const group = new Group();
  group.position.x = x;
  const h = GROUND_H + FLOOR_H + 0.25 + s.rise;
  const wall = lambert(s.wall);
  group.add(box(W, h, DEPTH, wall, 0, 0, -DEPTH / 2));
  // Tetto e cornicione
  group.add(box(W + 0.16, 0.16, DEPTH + 0.5, mat.cornice, 0, h, -DEPTH / 2 + 0.1));
  group.add(box(W + 0.3, 0.2, DEPTH + 0.8, mat.roof, 0, h + 0.16, -DEPTH / 2 + 0.12));
  // Finestre con persiane
  for (const wx of [-1.3, 0, 1.3]) {
    const y = GROUND_H + 1.0 + s.rise * 0.3;
    const wh = 0.8 + s.rise * 0.45;
    group.add(box(0.5, wh, 0.04, mat.glass, wx, y, 0.02));
    for (const side of [-1, 1])
      group.add(box(0.24, wh + 0.05, 0.07, mat.shutter, wx + side * 0.38, y - 0.02, 0.05));
    group.add(box(1.05, 0.07, 0.16, mat.cornice, wx, y - 0.1, 0.06));
  }
  // Vetrina: cornice scura e sito dentro
  const vw = W - 0.7;
  const vh = vw * 0.64;
  group.add(box(vw + 0.2, vh + 0.22, 0.1, mat.frame, 0, 0.12, 0.02));
  const screen = new MeshBasicMaterial({ color: 0xffffff });
  const face = new Mesh(new PlaneGeometry(vw, vh), screen);
  face.position.set(0, 0.23 + vh / 2, 0.09);
  group.add(face);
  if (s.img) {
    const t = new Texture(s.img);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 8;
    t.needsUpdate = true;
    screen.map = t;
  }
  const aw = awning(s.awning);
  aw.g.position.set(0, GROUND_H - 0.35, 0.06);
  group.add(aw.g);
  const built: Built = { group, x, awning: aw, lift: 0, liftTo: 0, screen };
  poseAwning(built);
  return { built, vw, vh };
}

/** Vaso basso tra un negozio e l'altro: verde senza coprire le vetrine. */
function planter(x: number, z: number) {
  const g = new Group();
  g.add(box(0.6, 0.45, 0.6, mat.cornice));
  const bush = new Mesh(new IcosahedronGeometry(0.42, 2), mat.leaf);
  bush.position.y = 0.75;
  bush.castShadow = true;
  g.add(bush);
  g.position.set(x, 0, z);
  return g;
}

/** Cassetta di peperoni di Carmagnola. */
function crate(x: number, z: number, turn: number) {
  const g = new Group();
  g.add(box(0.95, 0.07, 0.6, mat.wood));
  for (const side of [-1, 1]) {
    g.add(box(0.95, 0.28, 0.05, mat.wood, 0, 0, side * 0.3));
    g.add(box(0.05, 0.28, 0.6, mat.wood, side * 0.47, 0, 0));
  }
  for (let i = 0; i < 12; i++) {
    const p = new Mesh(new IcosahedronGeometry(0.125, 1), mat.pepper[(i * 7) % 3]);
    p.position.set(-0.33 + (i % 4) * 0.22, 0.27 + (i % 3) * 0.03, -0.18 + Math.floor(i / 4) * 0.18);
    p.scale.set(0.95, 1.2, 0.95);
    p.castShadow = true;
    g.add(p);
  }
  g.position.set(x, 0, z);
  g.rotation.y = turn;
  return g;
}

/** Le Alpi dietro i tetti, con il Monviso: siamo pur sempre in Piemonte. */
function mountains(from: number, to: number) {
  const s = new Shape();
  s.moveTo(from, 0);
  const peaks = [3.1, 4.6, 3.7, 5.4, 4.1, 8.6, 5.2, 4.4, 5.9, 3.8, 4.9, 3.4];
  const step = (to - from) / (peaks.length * 2);
  peaks.forEach((p, i) => {
    s.lineTo(from + step * (i * 2 + 1), p);
    s.lineTo(from + step * (i * 2 + 2), p * 0.62);
  });
  s.lineTo(to, 0);
  const m = new Mesh(new ShapeGeometry(s), new MeshBasicMaterial({ color: '#f0b000' }));
  m.position.set(0, 0, -16);
  return m;
}

export async function mountStreet(opts: StreetOptions): Promise<Street> {
  const { canvas, shops, own, reduced } = opts;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  await document.fonts?.load(`800 condensed 40px ${FONT}`).catch(() => null);

  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.6 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new Scene();
  const camera = new PerspectiveCamera(26, 1, 0.5, 80);
  const total = shops.length * W;
  const mid = total / 2 - W / 2;

  scene.add(new AmbientLight('#fff6e4', 1.75));
  const sun = new DirectionalLight('#ffffff', 1.75);
  sun.position.set(mid - 9, 13, 14);
  sun.target.position.set(mid, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(coarse ? 1024 : 2048, 1024);
  const sc = sun.shadow.camera;
  sc.left = -total / 2 - 4;
  sc.right = total / 2 + 4;
  sc.top = 9;
  sc.bottom = -7;
  sc.far = 50;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  // Strada, marciapiede, sfondo
  const wide = total + 60;
  scene.add(box(wide, 0.2, 3.1, mat.pavement, mid, -0.2, 1.5));
  scene.add(box(wide, 0.24, 0.2, mat.curb, mid, -0.24, 3.1));
  scene.add(box(wide, 0.1, 14, mat.road, mid, -0.42, 9.8));
  scene.add(mountains(mid - 46, mid + 46));

  const built = shops.map((s, i) => {
    const r = shopfront(s, i * W);
    scene.add(r.built.group);
    if (i !== own) {
      const label = new Mesh(
        new PlaneGeometry(W - 0.6, (W - 0.6) * 0.25),
        new MeshBasicMaterial({
          transparent: true,
          map: canvasTexture(1024, 256, g => drawSign(g, s.sign, s.place, s.ink)),
        })
      );
      label.position.set(0, GROUND_H + 0.24, 0.04);
      r.built.group.add(label);
    }
    return r;
  });
  [0, 2, 3, 5, 6].forEach(i => scene.add(planter(i * W + W / 2, 0.75)));
  scene.add(crate(W * 2 + 1.1, 1.75, -0.2), crate(W * 2 + 0.1, 2.0, 0.15));
  scene.add(crate(W * 4 - 1.2, 1.8, 0.2));

  // —— Il negozio libero ——
  const mine = built[own];
  let name = '';
  let sector: SectorId = 'altro';
  let opened = false;
  let openK = 0;
  const signTex = canvasTexture(1024, 256, () => {});
  const board = box(W - 0.35, 1.02, 0.12, lambert('#10291c'), 0, GROUND_H - 0.2, 0.06);
  mine.built.group.add(board);
  const boardFace = new Mesh(
    new PlaneGeometry(W - 0.5, 0.9),
    new MeshBasicMaterial({ map: signTex })
  );
  boardFace.position.set(0, GROUND_H + 0.31, 0.13);
  mine.built.group.add(boardFace);

  function paintSign() {
    const g = (signTex.image as HTMLCanvasElement).getContext('2d')!;
    g.fillStyle = '#ffc61a';
    g.fillRect(0, 0, 1024, 256);
    g.fillStyle = '#10291c';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const text = name || 'Il tuo nome qui';
    fitText(g, text, 950, 190, 48, 850);
    g.fillText(text, 512, 136);
    signTex.needsUpdate = true;
  }
  const siteTex = canvasTexture(8, 8, () => {});
  const siteCanvas = siteTex.image as HTMLCanvasElement;
  function paintSite() {
    drawSite(siteCanvas, name || 'La tua attività', sector);
    siteTex.dispose(); // il canvas ha cambiato misura
    siteTex.needsUpdate = true;
  }
  paintSign();
  paintSite();
  mine.built.screen.map = siteTex;

  // Serranda
  const slats = canvasTexture(16, 64, g => {
    g.fillStyle = '#b9c4bc';
    g.fillRect(0, 0, 16, 64);
    g.fillStyle = '#94a399';
    g.fillRect(0, 48, 16, 16);
  });
  slats.wrapT = RepeatWrapping;
  slats.repeat.y = 16;
  const shutter = new Mesh(
    new PlaneGeometry(mine.vw, mine.vh),
    new MeshLambertMaterial({ map: slats })
  );
  shutter.geometry.translate(0, -mine.vh / 2, 0);
  shutter.position.set(0, 0.23 + mine.vh, 0.11);
  mine.built.group.add(shutter);
  mine.built.awning.g.visible = false;

  const ease = (t: number) => 1 - Math.pow(1 - t, 3);
  function poseOwn() {
    const k = ease(openK);
    shutter.scale.y = Math.max(0.05, 1 - k * 0.95);
    slats.repeat.y = 16 * shutter.scale.y;
    mine.built.awning.g.visible = k > 0.15;
    mine.built.awning.g.scale.y = Math.max(0.01, (k - 0.15) / 0.85);
  }
  poseOwn();

  // —— Camera ——
  let width = 1;
  let height = 1;
  let view = 6; // metà larghezza visibile, in metri della scena
  let pos = 0;
  let goal = 0;
  let sway = 0;
  let swayTo = 0;
  let shift = 0;
  const lo = () => Math.min(mid, view - W / 2 - 0.4);
  const hi = () => Math.max(mid, total - W / 2 - view + 0.4);
  const clamp = (x: number) => Math.min(hi(), Math.max(lo(), x));

  function resize() {
    const r = canvas.parentElement!.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const first = width === 1;
    width = r.width;
    height = r.height;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    view = camDist() * Math.tan(((camera.fov / 2) * Math.PI) / 180) * camera.aspect;
    goal = shift ? goal : first && view > W * 1.4 ? lo() : first ? own * W : clamp(goal);
    if (first) pos = goal;
    wake();
  }
  // Più lontana sugli schermi stretti: deve entrarci almeno un negozio intero.
  const camDist = () => Math.max(17.5, 12.2 / (width / height));

  function placeCamera() {
    const d = camDist();
    camera.position.set(pos + sway * 2.2, 3.5 + d * 0.035, d);
    camera.lookAt(pos, height / width > 0.9 ? 3.05 : 3.0, 0);
  }

  // —— Interazione ——
  const ray = new Raycaster();
  const ndc = new Vector2();
  const targets = built.map(b => b.built.group);
  function pick(e: PointerEvent): number {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    ray.setFromCamera(ndc, camera);
    let o: Object3D | null = ray.intersectObjects(targets, true)[0]?.object ?? null;
    while (o) {
      const i = targets.indexOf(o as Group);
      if (i >= 0) return i;
      o = o.parent;
    }
    return -1;
  }
  let drag: { x: number; goal: number; moved: number } | null = null;
  canvas.addEventListener('pointerdown', e => {
    if (e.button) return;
    drag = { x: e.clientX, goal, moved: 0 };
  });
  window.addEventListener(
    'pointermove',
    e => {
      if (drag) {
        const dx = e.clientX - drag.x;
        drag.moved = Math.max(drag.moved, Math.abs(dx));
        if (drag.moved > 6) {
          goal = clamp(drag.goal - (dx / width) * view * 2);
          canvas.style.cursor = 'grabbing';
          moved();
        }
      } else if (e.pointerType === 'mouse' && e.target === canvas) {
        const r = canvas.getBoundingClientRect();
        if (!reduced) swayTo = ((e.clientX - r.left) / r.width) * 2 - 1;
        hover(pick(e));
      }
    },
    { passive: true }
  );
  window.addEventListener('pointerup', e => {
    if (!drag) return;
    const click = drag.moved <= 6;
    drag = null;
    canvas.style.cursor = 'grab';
    if (!click) return;
    const i = pick(e);
    if (i >= 0) opts.onOpen(i);
  });
  window.addEventListener('pointercancel', () => (drag = null));
  canvas.addEventListener('pointerleave', () => hover(-1));
  function hover(i: number) {
    built.forEach((b, k) => (b.built.liftTo = k === i ? 1 : 0));
    canvas.style.cursor = i >= 0 ? 'pointer' : 'grab';
    wake();
  }
  function moved() {
    opts.onMove(goal > lo() + 0.05, goal < hi() - 0.05);
    wake();
  }

  // —— Ciclo di disegno: si ferma quando tutto è fermo ——
  let raf = 0;
  let last = 0;
  let onScreen = true;
  function frame(now: number) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    const k = reduced ? 1 : 1 - Math.exp(-dt * 7);
    let busy = false;
    const to = (from: number, dest: number) => {
      if (Math.abs(dest - from) < 0.002) return dest;
      busy = true;
      return from + (dest - from) * k;
    };
    pos = to(pos, goal);
    sway = to(sway, swayTo);
    let shadows = false;
    for (const { built: b } of built) {
      if (b.lift === b.liftTo) continue;
      b.lift = to(b.lift, b.liftTo);
      poseAwning(b);
      shadows = true;
    }
    if (opened && openK < 1) {
      openK = reduced ? 1 : Math.min(1, openK + dt / 1.5);
      poseOwn();
      busy = true;
      shadows = true;
    }
    if (shadows) renderer.shadowMap.needsUpdate = true;
    placeCamera();
    renderer.render(scene, camera);
    if (busy) wake();
  }
  function wake() {
    if (raf || !onScreen || document.hidden) return;
    if (performance.now() - last > 100) last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  new IntersectionObserver(([e]) => {
    onScreen = e.isIntersecting;
    if (onScreen) wake();
  }).observe(canvas);
  document.addEventListener('visibilitychange', wake);
  new ResizeObserver(resize).observe(canvas.parentElement!);

  renderer.shadowMap.needsUpdate = true;
  resize();
  moved();

  return {
    setName(n) {
      name = n.trim().slice(0, 32);
      paintSign();
      paintSite();
      wake();
    },
    setSector(s) {
      sector = s;
      paintSite();
      const next = awning(SITE_LOOK[s].accent);
      next.g.position.copy(mine.built.awning.g.position);
      mine.built.group.remove(mine.built.awning.g);
      mine.built.awning = next;
      mine.built.group.add(next.g);
      poseAwning(mine.built);
      poseOwn();
      renderer.shadowMap.needsUpdate = true;
      wake();
    },
    open() {
      opened = true;
      wake();
    },
    step(dir) {
      goal = clamp(goal + dir * Math.max(W, view * 1.2));
      shift = 0;
      moved();
    },
    focusOwn(s = 0) {
      shift = s;
      goal = own * W - s * view;
      moved();
    },
  };
}
