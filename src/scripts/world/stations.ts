/**
 * Le "tappe" del mondo 3D Bitora. Ogni tappa è un gruppo Three.js con:
 * - extent: raggio approssimativo (serve alla camera per inquadrarla);
 * - update(): animazione, riceve quanto la tappa è "attiva" (0..1) e il
 *   progresso locale (-1 prima, 0 al centro, +1 dopo);
 * - hits: mesh cliccabili (opzionale).
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  EdgesGeometry,
  Group,
  IcosahedronGeometry,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Points,
  PointsMaterial,
  SRGBColorSpace,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TetrahedronGeometry,
  TextureLoader,
  TorusGeometry,
  BoxGeometry,
  type Object3D,
  type Texture,
} from 'three';

export const TAU = Math.PI * 2;

export interface FrameCtx {
  time: number;
  dt: number;
  /** 0..1: quanto la tappa è vicina al centro della camera. */
  weight: number;
  /** -1..1: prima / al centro / dopo la tappa. */
  local: number;
  compact: boolean;
  /** Id dell'oggetto sotto il puntatore (se di questa tappa). */
  hover: string | null;
}

export interface Station {
  type: string;
  group: Group;
  extent: number;
  /** Semi-larghezza, se diversa da extent (oggetti larghi e bassi). */
  extentX?: number;
  update: (ctx: FrameCtx) => void;
  hits?: Mesh[];
  /** Carica risorse pesanti (texture) quando la tappa si avvicina. */
  warm?: () => void;
}

let glow: CanvasTexture | null = null;
export function glowTexture(): CanvasTexture {
  if (glow) return glow;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  glow = new CanvasTexture(c);
  return glow;
}

export function glowSprite(color: number | string | Color, scale: number, opacity = 0.5): Sprite {
  const s = new Sprite(
    new SpriteMaterial({
      map: glowTexture(),
      color: new Color(color as never),
      transparent: true,
      opacity,
      blending: AdditiveBlending,
      depthWrite: false,
    })
  );
  s.scale.setScalar(scale);
  return s;
}

const hitMat = new MeshBasicMaterial({ visible: false });
const smooth = (x: number) => x * x * (3 - 2 * x);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/* ————————————————————————————————————————————————————————————————
 * CORE — il nucleo (l'azienda del cliente) con i servizi in orbita.
 * ———————————————————————————————————————————————————————————————— */
export interface CoreNode {
  id: string;
  color: string;
}
export interface CoreStation extends Station {
  nodes: {
    id: string;
    angle: number;
    group: Group;
  }[];
  orbit: Group;
  state: {
    yaw: number;
    yawVel: number;
    yawTarget: number | null;
    dragging: boolean;
    focus: string | null;
    held: string | null;
    selected: string | null;
    highlighted: string | null;
  };
}

export function coreStation(
  nodesDef: CoreNode[],
  compact: boolean,
  focus: string | null = null
): CoreStation {
  const group = new Group();
  const core = new Group();
  group.add(core);

  const coreMesh = new Mesh(
    new IcosahedronGeometry(1, 1),
    new MeshStandardMaterial({
      color: 0x0b1f27,
      emissive: 0x0e7490,
      emissiveIntensity: 0.9,
      metalness: 0.35,
      roughness: 0.25,
      flatShading: true,
    })
  );
  core.add(coreMesh);
  const coreWire = new LineSegments(
    new EdgesGeometry(new IcosahedronGeometry(1.45, 1)),
    new LineBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.45 })
  );
  core.add(coreWire);
  const coreGlow = glowSprite(0x22d3ee, 5.2, 0.55);
  core.add(coreGlow);

  const ringMat = new MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.16 });
  const ringA = new Mesh(new TorusGeometry(3.2, 0.008, 6, 160), ringMat);
  ringA.rotation.x = Math.PI / 2;
  group.add(ringA);
  const ringB = new Mesh(
    new TorusGeometry(2.2, 0.006, 6, 120),
    new MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.1 })
  );
  ringB.rotation.set(Math.PI / 2.6, 0.5, 0);
  group.add(ringB);

  const orbit = new Group();
  group.add(orbit);
  const R = 3.2;

  const rt = nodesDef.map((n, i) => {
    const angle = (i / nodesDef.length) * TAU;
    const color = new Color(n.color);
    const g = new Group();
    g.position.set(Math.cos(angle) * R, Math.sin(angle * 2) * 0.35, Math.sin(angle) * R);
    orbit.add(g);
    const mesh = new Mesh(
      i % 2 ? new IcosahedronGeometry(0.34, 0) : new OctahedronGeometry(0.34, 0),
      new MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.55,
        metalness: 0.2,
        roughness: 0.35,
        flatShading: true,
      })
    );
    g.add(mesh);
    const gl = glowSprite(color, 1.6, 0.45);
    g.add(gl);
    const hit = new Mesh(new SphereGeometry(compact ? 0.85 : 0.65, 8, 8), hitMat);
    hit.userData.id = n.id;
    g.add(hit);
    const lineGeo = new BufferGeometry();
    lineGeo.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([0, 0, 0, g.position.x, 0, g.position.z]), 3)
    );
    const line = new LineSegments(
      lineGeo,
      new LineBasicMaterial({ color, transparent: true, opacity: 0.18 })
    );
    orbit.add(line);
    const pulse = new Mesh(
      new SphereGeometry(0.05, 8, 8),
      new MeshBasicMaterial({ color, transparent: true, opacity: 0.9 })
    );
    orbit.add(pulse);
    return { id: n.id, angle, group: g, mesh, gl, hit, line, pulse, t: Math.random(), scale: 1 };
  });

  const state: CoreStation['state'] = {
    yaw: -0.35,
    yawVel: 0.0016,
    yawTarget: null,
    dragging: false,
    focus: null,
    held: null,
    selected: null,
    // Nelle pagine di servizio il nodo del servizio resta in evidenza.
    highlighted: focus,
  };

  function shortest(from: number, to: number) {
    let d = (to - from) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return d;
  }

  return {
    type: 'core',
    group,
    extent: 3.9,
    hits: rt.map(r => r.hit),
    nodes: rt.map(r => ({ id: r.id, angle: r.angle, group: r.group })),
    orbit,
    state,
    update({ dt, time, hover, local }) {
      const focus = state.held ?? hover ?? state.selected ?? state.highlighted;
      state.focus = focus;
      if (!state.dragging) {
        if (state.yawTarget !== null) {
          const d = shortest(state.yaw, state.yawTarget);
          state.yaw += d * Math.min(1, dt * 4);
          if (Math.abs(d) < 0.001) state.yawTarget = null;
        } else {
          const base = state.held || hover || state.selected ? 0 : 0.0016;
          state.yawVel += (base - state.yawVel) * Math.min(1, dt * 2.2);
          state.yaw += state.yawVel * (dt * 60);
        }
      }
      // Scorrendo oltre la hero, l'orbita si apre e "lancia" i servizi.
      const open = 1 + clamp01(local) * 0.6;
      orbit.scale.setScalar(open);
      orbit.rotation.y = state.yaw;
      group.rotation.x = 0.18 + Math.sin(time * 0.4) * 0.03;

      coreMesh.rotation.y += dt * 0.25;
      coreMesh.rotation.x += dt * 0.12;
      coreWire.rotation.y -= dt * 0.15;
      coreMesh.scale.setScalar(1 + Math.sin(time * 1.6) * 0.04);
      (coreGlow.material as SpriteMaterial).opacity = 0.45 + Math.sin(time * 1.6) * 0.08;
      ringB.rotation.z += dt * 0.05;

      for (const n of rt) {
        const active = n.id === focus;
        const target = active ? 1.55 : focus ? 0.85 : 1;
        n.scale += (target - n.scale) * Math.min(1, dt * 8);
        n.mesh.scale.setScalar(n.scale);
        n.mesh.rotation.y += dt * (active ? 1.4 : 0.5);
        n.mesh.rotation.x += dt * 0.3;
        n.group.position.y =
          Math.sin(n.angle * 2) * 0.35 + Math.sin(time * 1.2 + n.angle * 3) * 0.08;
        (n.gl.material as SpriteMaterial).opacity = active ? 0.85 : focus ? 0.25 : 0.42;
        n.gl.scale.setScalar(active ? 2.4 : 1.6);
        (n.line.material as LineBasicMaterial).opacity = active ? 0.75 : focus ? 0.08 : 0.2;
        (n.mesh.material as MeshStandardMaterial).emissiveIntensity = active ? 1.1 : 0.55;
        n.t += dt * (active ? 0.9 : 0.35);
        if (n.t > 1) n.t -= 1;
        const k = 1 - n.t;
        const p = n.group.position;
        n.pulse.position.set(p.x * k, p.y * k, p.z * k);
        (n.pulse.material as MeshBasicMaterial).opacity =
          Math.sin(n.t * Math.PI) * (focus && !active ? 0.3 : 0.95);
        const pos = n.line.geometry.getAttribute('position') as BufferAttribute;
        pos.setY(1, p.y);
        pos.needsUpdate = true;
      }
    },
  };
}

export function bringToFront(st: CoreStation, id: string) {
  const n = st.nodes.find(x => x.id === id);
  // Con rotation.y = yaw, il nodo è davanti (z massimo) quando angle - yaw = PI/2.
  if (n) st.state.yawTarget = n.angle - Math.PI / 2;
}

/* ————————————————————————————————————————————————————————————————
 * SHARDS — dal caos all'ordine: frammenti sparsi che, scorrendo,
 * si ricompongono in un reticolo ordinato e cambiano colore.
 * ———————————————————————————————————————————————————————————————— */
export function shardsStation(compact: boolean): Station {
  const group = new Group();
  const n = compact ? 27 : 64;
  const side = Math.round(Math.cbrt(n));
  const geo = new TetrahedronGeometry(0.32, 0);
  const warm = new Color(0xf97316);
  const cool = new Color(0x22d3ee);
  const mat = new MeshStandardMaterial({
    color: warm.clone(),
    emissive: warm.clone(),
    emissiveIntensity: 0.45,
    flatShading: true,
    metalness: 0.3,
    roughness: 0.4,
  });
  const items: { m: Mesh; chaos: number[]; order: number[]; spin: number[] }[] = [];
  for (let i = 0; i < side ** 3; i++) {
    const m = new Mesh(geo, mat);
    const r = 2 + Math.random() * 3.2;
    const th = Math.random() * TAU;
    const ph = Math.acos(2 * Math.random() - 1);
    const gx = i % side;
    const gy = Math.floor(i / side) % side;
    const gz = Math.floor(i / side / side);
    const step = 1.05;
    const off = ((side - 1) * step) / 2;
    items.push({
      m,
      chaos: [r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph), r * Math.sin(ph) * Math.sin(th)],
      order: [gx * step - off, gy * step - off, gz * step - off],
      spin: [Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * TAU],
    });
    group.add(m);
  }
  const lattice = new LineSegments(
    new EdgesGeometry(new BoxGeometry(side * 1.05, side * 1.05, side * 1.05)),
    new LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0 })
  );
  group.add(lattice);
  const halo = glowSprite(0xf97316, 9, 0.18);
  group.add(halo);
  const col = new Color();

  return {
    type: 'shards',
    group,
    extent: 4.6,
    update({ time, dt, local }) {
      const order = smooth(clamp01(local * 0.95 + 0.25));
      for (const it of items) {
        const t = order;
        it.m.position.set(
          it.chaos[0] + (it.order[0] - it.chaos[0]) * t,
          it.chaos[1] +
            (it.order[1] - it.chaos[1]) * t +
            Math.sin(time + it.spin[2]) * 0.15 * (1 - t),
          it.chaos[2] + (it.order[2] - it.chaos[2]) * t
        );
        it.m.rotation.set(
          (1 - t) * (time * it.spin[0] + it.spin[2]),
          (1 - t) * (time * it.spin[1]),
          0
        );
        it.m.scale.setScalar(0.8 + t * 0.5);
      }
      col.copy(warm).lerp(cool, order);
      mat.color.copy(col);
      mat.emissive.copy(col);
      (halo.material as SpriteMaterial).color.copy(col);
      (lattice.material as LineBasicMaterial).opacity = order * 0.35;
      group.rotation.y += dt * (0.25 - order * 0.15);
      group.rotation.x = 0.35 * order;
    },
  };
}

/* ————————————————————————————————————————————————————————————————
 * ORBIT — l'anello dei servizi: grandi solidi colorati su un anello
 * di particelle; la camera ci passa attraverso.
 * ———————————————————————————————————————————————————————————————— */
export function orbitStation(colors: string[], compact: boolean): Station {
  const group = new Group();
  const R = 4.2;
  const count = compact ? 500 : 1400;
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * TAU;
    const r = R + (Math.random() - 0.5) * 0.9;
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 1] = (Math.random() - 0.5) * 0.35;
    pos[i * 3 + 2] = Math.sin(a) * r;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  const ring = new Points(
    g,
    new PointsMaterial({
      color: 0x67e8f9,
      size: compact ? 0.06 : 0.045,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      blending: AdditiveBlending,
    })
  );
  group.add(ring);
  const solids: Mesh[] = colors.map((c, i) => {
    const color = new Color(c);
    const m = new Mesh(
      [
        new IcosahedronGeometry(0.55, 0),
        new OctahedronGeometry(0.6, 0),
        new BoxGeometry(0.8, 0.8, 0.8),
      ][i % 3],
      new MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.5,
        flatShading: true,
        metalness: 0.3,
        roughness: 0.3,
      })
    );
    const a = (i / colors.length) * TAU;
    m.position.set(Math.cos(a) * R, 0, Math.sin(a) * R);
    m.add(glowSprite(color, 2.4, 0.35));
    group.add(m);
    return m;
  });
  const center = glowSprite(0x22d3ee, 6, 0.25);
  group.add(center);
  group.rotation.x = 0.42;

  return {
    type: 'orbit',
    group,
    extent: 5.2,
    update({ time, dt, weight }) {
      group.rotation.y += dt * 0.12;
      solids.forEach((m, i) => {
        m.rotation.x += dt * 0.6;
        m.rotation.y += dt * 0.4;
        m.position.y = Math.sin(time * 1.1 + i) * 0.25;
      });
      (ring.material as PointsMaterial).opacity = 0.35 + weight * 0.45;
    },
  };
}

/* ————————————————————————————————————————————————————————————————
 * GALLERY — schermi fluttuanti con gli screenshot dei progetti.
 * Cliccabili: portano alla scheda del progetto.
 * ———————————————————————————————————————————————————————————————— */
export interface GalleryItem {
  src: string;
  href: string;
  title: string;
}
export function galleryStation(items: GalleryItem[], compact: boolean): Station {
  const group = new Group();
  const list = items.slice(0, compact ? 5 : 7);
  const W = 2.6;
  const H = W * 0.625;
  const radius = 10;
  const span = Math.min(1.5, list.length * 0.26);
  // Profondità media dell'arco: la sottraiamo per tenere il gruppo centrato
  // (altrimenti la prospettiva spinge in alto gli schermi più vicini).
  const zMean = radius - (radius * Math.sin(span / 2)) / (span / 2 || 1);
  const geo = new PlaneGeometry(W, H);
  const frameGeo = new EdgesGeometry(new PlaneGeometry(W * 1.03, H * 1.05));
  const panels = list.map((it, i) => {
    const holder = new Group();
    const t = list.length === 1 ? 0.5 : i / (list.length - 1);
    const a = -span / 2 + t * span;
    holder.position.set(
      Math.sin(a) * radius,
      (i % 2 ? -0.75 : 0.75) * (compact ? 1.2 : 1),
      radius - Math.cos(a) * radius - zMean
    );
    holder.rotation.y = -a;
    const mat = new MeshBasicMaterial({
      color: 0x16232b,
      side: DoubleSide,
      transparent: true,
      opacity: 0.95,
    });
    const mesh = new Mesh(geo, mat);
    mesh.userData = { id: it.href, href: it.href, title: it.title };
    holder.add(mesh);
    const frame = new LineSegments(
      frameGeo,
      new LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.35 })
    );
    frame.position.z = -0.01;
    holder.add(frame);
    const back = glowSprite(0x22d3ee, 4.2, 0.12);
    back.position.z = -0.3;
    holder.add(back);
    group.add(holder);
    return { holder, mesh, mat, frame, it, phase: Math.random() * TAU, s: 1, loaded: false };
  });

  let warmed = false;
  const loader = new TextureLoader();
  return {
    type: 'gallery',
    group,
    extent: 2.7,
    extentX: compact ? 3.8 : 6.2,
    hits: panels.map(p => p.mesh),
    warm() {
      if (warmed) return;
      warmed = true;
      panels.forEach(p => {
        loader.load(p.it.src, (tex: Texture) => {
          tex.colorSpace = SRGBColorSpace;
          p.mat.map = tex;
          p.mat.color.set(0xffffff);
          p.mat.needsUpdate = true;
          p.loaded = true;
        });
      });
    },
    update({ time, dt, hover, local }) {
      group.rotation.y = -local * 0.35;
      panels.forEach(p => {
        const active = hover === p.it.href;
        const target = active ? 1.12 : 1;
        p.s += (target - p.s) * Math.min(1, dt * 8);
        p.holder.scale.setScalar(p.s);
        p.holder.position.y += Math.sin(time * 0.8 + p.phase) * 0.0025;
        (p.frame.material as LineBasicMaterial).opacity = active ? 1 : 0.35;
      });
    },
  };
}

/* ————————————————————————————————————————————————————————————————
 * PATH — il metodo: monoliti che si accendono uno dopo l'altro,
 * collegati da un raggio di luce che avanza con lo scroll.
 * ———————————————————————————————————————————————————————————————— */
export function pathStation(steps: number): Station {
  const group = new Group();
  const monos: { m: Mesh; mat: MeshStandardMaterial; gl: Sprite }[] = [];
  const gap = 2.1;
  const off = ((steps - 1) * gap) / 2;
  for (let i = 0; i < steps; i++) {
    const h = 1.2 + i * 0.55;
    const mat = new MeshStandardMaterial({
      color: 0x0f2a33,
      emissive: 0x22d3ee,
      emissiveIntensity: 0.05,
      metalness: 0.6,
      roughness: 0.25,
    });
    const m = new Mesh(new BoxGeometry(0.75, h, 0.75), mat);
    m.position.set(i * gap - off, h / 2 - 1.6, -i * 0.9 + off * 0.4);
    const edges = new LineSegments(
      new EdgesGeometry(m.geometry),
      new LineBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.5 })
    );
    m.add(edges);
    const gl = glowSprite(0x22d3ee, 2.6, 0);
    gl.position.y = h / 2 + 0.3;
    m.add(gl);
    group.add(m);
    monos.push({ m, mat, gl });
  }
  const beamGeo = new BufferGeometry();
  const pts = monos.flatMap(({ m }) => [m.position.x, -1.6, m.position.z]);
  beamGeo.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3));
  const segIdx: number[] = [];
  for (let i = 0; i < steps - 1; i++) segIdx.push(i, i + 1);
  beamGeo.setIndex(segIdx);
  const beam = new LineSegments(
    beamGeo,
    new LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.6 })
  );
  group.add(beam);
  group.rotation.y = -0.35;

  return {
    type: 'path',
    group,
    extent: 4.4,
    update({ time, local }) {
      const p = clamp01(local * 0.75 + 0.55) * steps;
      monos.forEach((o, i) => {
        const on = clamp01(p - i);
        o.mat.emissiveIntensity = 0.05 + on * 0.75;
        (o.gl.material as SpriteMaterial).opacity = on * (0.55 + Math.sin(time * 2 + i) * 0.1);
      });
      beamGeo.setDrawRange(0, Math.max(0, Math.floor(p - 0.5)) * 2);
      group.rotation.y = -0.35 + Math.sin(time * 0.3) * 0.08;
    },
  };
}

/* ————————————————————————————————————————————————————————————————
 * CONSTELLATION — clienti e recensioni: stelle collegate in rete.
 * ———————————————————————————————————————————————————————————————— */
export function constellationStation(compact: boolean): Station {
  const group = new Group();
  const n = compact ? 26 : 46;
  const stars: number[][] = [];
  for (let i = 0; i < n; i++) {
    const r = 1.2 + Math.random() * 3.6;
    const a = Math.random() * TAU;
    stars.push([Math.cos(a) * r * 1.3, (Math.random() - 0.5) * 4.2, Math.sin(a) * r * 0.6]);
  }
  const pg = new BufferGeometry();
  pg.setAttribute('position', new BufferAttribute(new Float32Array(stars.flat()), 3));
  const points = new Points(
    pg,
    new PointsMaterial({
      color: 0xfef3c7,
      size: 0.16,
      map: glowTexture(),
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    })
  );
  group.add(points);
  const seg: number[] = [];
  stars.forEach((s, i) => {
    const d = stars
      .map((o, j) => ({ j, d: (o[0] - s[0]) ** 2 + (o[1] - s[1]) ** 2 + (o[2] - s[2]) ** 2 }))
      .filter(x => x.j !== i)
      .sort((a, b) => a.d - b.d)
      .slice(0, 2);
    d.forEach(x => seg.push(...s, ...stars[x.j]));
  });
  const lg = new BufferGeometry();
  lg.setAttribute('position', new BufferAttribute(new Float32Array(seg), 3));
  const lines = new LineSegments(
    lg,
    new LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.18 })
  );
  group.add(lines);
  group.add(glowSprite(0xfbbf24, 8, 0.1));

  return {
    type: 'constellation',
    group,
    extent: 4.8,
    update({ time, dt, weight }) {
      group.rotation.y += dt * 0.05;
      (points.material as PointsMaterial).size = 0.14 + Math.sin(time * 2.2) * 0.025;
      (lines.material as LineBasicMaterial).opacity = 0.08 + weight * 0.22;
    },
  };
}

/* ————————————————————————————————————————————————————————————————
 * PORTAL — la chiamata finale: un portale luminoso con un vortice.
 * ———————————————————————————————————————————————————————————————— */
export function portalStation(compact: boolean): Station {
  const group = new Group();
  const ring = new Mesh(
    new TorusGeometry(2.6, 0.08, 16, 160),
    new MeshStandardMaterial({
      color: 0x0e7490,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.3,
      metalness: 0.5,
      roughness: 0.2,
    })
  );
  group.add(ring);
  const ring2 = new Mesh(
    new TorusGeometry(3.1, 0.015, 8, 160),
    new MeshBasicMaterial({ color: 0xa5f3fc, transparent: true, opacity: 0.35 })
  );
  group.add(ring2);
  const count = compact ? 500 : 1300;
  const base = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    base[i * 3] = Math.random() * TAU; // angolo
    base[i * 3 + 1] = Math.random() * 2.5; // raggio
    base[i * 3 + 2] = Math.random(); // fase
  }
  const pos = new Float32Array(count * 3);
  const vg = new BufferGeometry();
  vg.setAttribute('position', new BufferAttribute(pos, 3));
  const vortex = new Points(
    vg,
    new PointsMaterial({
      color: 0x67e8f9,
      size: compact ? 0.06 : 0.045,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: AdditiveBlending,
    })
  );
  group.add(vortex);
  const glowIn = glowSprite(0x22d3ee, 7, 0.4);
  group.add(glowIn);

  return {
    type: 'portal',
    group,
    extent: 3.4,
    update({ time, dt, weight }) {
      ring.rotation.z += dt * 0.2;
      ring2.rotation.z -= dt * 0.12;
      ring2.rotation.x = Math.sin(time * 0.5) * 0.15;
      for (let i = 0; i < count; i++) {
        const a = base[i * 3] + time * (0.6 + (2.5 - base[i * 3 + 1]) * 0.35);
        const r = base[i * 3 + 1];
        const z = ((base[i * 3 + 2] + time * 0.15) % 1) * -3;
        pos[i * 3] = Math.cos(a) * r;
        pos[i * 3 + 1] = Math.sin(a) * r;
        pos[i * 3 + 2] = z;
      }
      vg.getAttribute('position').needsUpdate = true;
      (glowIn.material as SpriteMaterial).opacity = 0.25 + weight * 0.3 + Math.sin(time * 2) * 0.05;
    },
  };
}

export function disposeTree(root: Object3D) {
  root.traverse(obj => {
    const m = obj as Mesh;
    m.geometry?.dispose();
    const mat = m.material as unknown as
      | { dispose?: () => void; map?: Texture | null }
      | { dispose?: () => void; map?: Texture | null }[]
      | undefined;
    const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
    mats.forEach(x => {
      if (x.map && x.map !== glow) x.map.dispose();
      x.dispose?.();
    });
  });
}

/* ————————————————————————————————————————————————————————————————
 * PARCELS — e-commerce: pacchi su un nastro circolare; dagli ordini
 * salgono monete verso il negozio al centro.
 * ———————————————————————————————————————————————————————————————— */
export function parcelsStation(compact: boolean): Station {
  const group = new Group();
  const R = 3.1;
  const belt = new Mesh(
    new TorusGeometry(R, 0.22, 8, 96),
    new MeshStandardMaterial({ color: 0x10171d, metalness: 0.7, roughness: 0.35 })
  );
  belt.rotation.x = Math.PI / 2;
  belt.scale.z = 0.25;
  group.add(belt);
  const beltGlow = new Mesh(
    new TorusGeometry(R, 0.012, 6, 160),
    new MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.6 })
  );
  beltGlow.rotation.x = Math.PI / 2;
  beltGlow.position.y = 0.07;
  group.add(beltGlow);

  const boxGeo = new BoxGeometry(0.62, 0.46, 0.5);
  const boxEdges = new EdgesGeometry(boxGeo);
  const boxMat = new MeshStandardMaterial({
    color: 0xc48a4a,
    roughness: 0.85,
    metalness: 0.05,
  });
  const tapeGeo = new BoxGeometry(0.64, 0.47, 0.1);
  const tapeMat = new MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.6,
  });
  const n = compact ? 8 : 12;
  const boxes = Array.from({ length: n }, (_, i) => {
    const g = new Group();
    const m = new Mesh(boxGeo, boxMat);
    g.add(m);
    g.add(new Mesh(tapeGeo, tapeMat));
    g.add(
      new LineSegments(
        boxEdges,
        new LineBasicMaterial({ color: 0xffe2b8, transparent: true, opacity: 0.35 })
      )
    );
    group.add(g);
    return { g, a: (i / n) * TAU, s: 0.8 + Math.random() * 0.4 };
  });

  const store = new Mesh(
    new OctahedronGeometry(0.75, 0),
    new MeshStandardMaterial({
      color: 0x0e7490,
      emissive: 0x22d3ee,
      emissiveIntensity: 0.8,
      flatShading: true,
      metalness: 0.4,
      roughness: 0.2,
    })
  );
  store.position.y = 1.2;
  group.add(store);
  const storeGlow = glowSprite(0x22d3ee, 4, 0.35);
  storeGlow.position.copy(store.position);
  group.add(storeGlow);

  const coinGeo = new TorusGeometry(0.12, 0.045, 6, 16);
  const coinMat = new MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.6,
    metalness: 0.8,
    roughness: 0.25,
  });
  const coins = Array.from({ length: compact ? 6 : 10 }, () => {
    const c = new Mesh(coinGeo, coinMat);
    group.add(c);
    return { c, t: Math.random(), a: Math.random() * TAU };
  });

  return {
    type: 'parcels',
    group,
    extent: 4,
    update({ time, dt, weight }) {
      const speed = 0.25 + weight * 0.2;
      boxes.forEach(b => {
        b.a += dt * speed;
        b.g.position.set(
          Math.cos(b.a) * R,
          0.3 + Math.sin(time * 3 + b.a * 4) * 0.03,
          Math.sin(b.a) * R
        );
        b.g.rotation.y = -b.a;
        b.g.scale.setScalar(b.s);
      });
      coins.forEach(k => {
        k.t += dt * 0.35;
        if (k.t > 1) {
          k.t -= 1;
          k.a = Math.random() * TAU;
        }
        const r = R * (1 - k.t);
        k.c.position.set(Math.cos(k.a + k.t * 2) * r, 0.4 + k.t * 0.9, Math.sin(k.a + k.t * 2) * r);
        k.c.rotation.y += dt * 4;
        k.c.scale.setScalar(Math.sin(k.t * Math.PI));
      });
      store.rotation.y += dt * 0.6;
      group.rotation.x = 0.32;
    },
  };
}

/* ————————————————————————————————————————————————————————————————
 * DEVICES — siti e app: un portatile e uno smartphone con schermi
 * accesi (interfacce disegnate al volo, nessuna immagine da scaricare).
 * ———————————————————————————————————————————————————————————————— */
function uiTexture(w: number, h: number, phone: boolean): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0b1419');
  bg.addColorStop(1, '#050607');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  const u = w / 32;
  g.fillStyle = '#22d3ee';
  g.fillRect(u * 2, u * 2, u * 6, u * 1.2);
  if (!phone)
    for (let i = 0; i < 4; i++) {
      g.fillStyle = 'rgba(255,255,255,0.25)';
      g.fillRect(w - u * (16 - i * 3.5), u * 2.2, u * 2.4, u * 0.8);
    }
  g.fillStyle = '#f3f6f8';
  g.fillRect(u * 2, h * 0.2, w * (phone ? 0.75 : 0.5), u * 2.2);
  g.fillRect(u * 2, h * 0.2 + u * 3, w * (phone ? 0.55 : 0.36), u * 2.2);
  g.fillStyle = 'rgba(180,190,200,0.5)';
  g.fillRect(u * 2, h * 0.2 + u * 6.5, w * (phone ? 0.8 : 0.42), u * 0.8);
  g.fillRect(u * 2, h * 0.2 + u * 8, w * (phone ? 0.7 : 0.38), u * 0.8);
  g.fillStyle = '#22d3ee';
  const by = h * 0.2 + u * 10;
  g.beginPath();
  g.roundRect(u * 2, by, u * (phone ? 14 : 8), u * 2.6, u * 1.3);
  g.fill();
  const cards = phone ? 2 : 3;
  const cw = (w - u * 4 - (cards - 1) * u) / cards;
  for (let i = 0; i < cards; i++) {
    g.fillStyle = ['#0e7490', '#164e63', '#1e293b'][i];
    g.beginPath();
    g.roundRect(u * 2 + i * (cw + u), h * (phone ? 0.68 : 0.66), cw, h * 0.22, u);
    g.fill();
  }
  if (!phone) {
    const grd = g.createRadialGradient(w * 0.78, h * 0.38, 0, w * 0.78, h * 0.38, w * 0.18);
    grd.addColorStop(0, 'rgba(34,211,238,0.9)');
    grd.addColorStop(1, 'rgba(34,211,238,0)');
    g.fillStyle = grd;
    g.fillRect(w * 0.58, h * 0.12, w * 0.4, h * 0.5);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export function devicesStation(): Station {
  const group = new Group();
  const shell = new MeshStandardMaterial({ color: 0x1c232b, metalness: 0.85, roughness: 0.3 });
  const edge = new LineBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.35 });

  // Portatile
  const laptop = new Group();
  const baseGeo = new BoxGeometry(3.4, 0.12, 2.2);
  const base = new Mesh(baseGeo, shell);
  base.add(new LineSegments(new EdgesGeometry(baseGeo), edge));
  laptop.add(base);
  const lid = new Group();
  lid.position.set(0, 0.06, -1.1);
  const lidGeo = new BoxGeometry(3.4, 2.15, 0.08);
  const lidMesh = new Mesh(lidGeo, shell);
  lidMesh.position.y = 1.075;
  lidMesh.add(new LineSegments(new EdgesGeometry(lidGeo), edge));
  lid.add(lidMesh);
  const screen = new Mesh(
    new PlaneGeometry(3.2, 1.95),
    new MeshBasicMaterial({ map: uiTexture(640, 390, false) })
  );
  screen.position.set(0, 1.075, 0.045);
  lid.add(screen);
  lid.rotation.x = -0.28;
  laptop.add(lid);
  const sGlow = glowSprite(0x22d3ee, 5, 0.18);
  sGlow.position.set(0, 1.1, -0.6);
  laptop.add(sGlow);
  laptop.position.set(-0.6, -0.9, 0);
  group.add(laptop);

  // Smartphone
  const phone = new Group();
  const pGeo = new BoxGeometry(0.95, 1.9, 0.09);
  const pMesh = new Mesh(pGeo, shell);
  pMesh.add(new LineSegments(new EdgesGeometry(pGeo), edge));
  phone.add(pMesh);
  const pScreen = new Mesh(
    new PlaneGeometry(0.85, 1.78),
    new MeshBasicMaterial({ map: uiTexture(240, 500, true) })
  );
  pScreen.position.z = 0.05;
  phone.add(pScreen);
  phone.position.set(2.1, 0.1, 0.9);
  phone.rotation.set(0, -0.45, 0.06);
  group.add(phone);

  return {
    type: 'devices',
    group,
    extent: 3.2,
    update({ time, local }) {
      group.rotation.y = 0.35 - local * 0.4 + Math.sin(time * 0.35) * 0.06;
      group.rotation.x = 0.12;
      lid.rotation.x = -0.28 - Math.max(0, -local) * 0.9; // si apre arrivando
      phone.position.y = 0.1 + Math.sin(time * 1.2) * 0.12;
      phone.rotation.z = 0.06 + Math.sin(time * 0.8) * 0.04;
    },
  };
}

/* ————————————————————————————————————————————————————————————————
 * CHART — gestionali e CRM: un grafico 3D che cresce con lo scroll.
 * ———————————————————————————————————————————————————————————————— */
export function chartStation(): Station {
  const group = new Group();
  const cols = 6;
  const rows = 3;
  const gap = 0.75;
  const grid = new LineSegments(
    new EdgesGeometry(new BoxGeometry(cols * gap + 0.4, 0.01, rows * gap + 0.4)),
    new LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.45 })
  );
  grid.position.y = -1.5;
  group.add(grid);
  const a = new Color(0x0e7490);
  const b = new Color(0x34d399);
  const bars = [] as { m: Mesh; h: number }[];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const h = 0.6 + (c / cols) * 2.2 + Math.random() * 0.6 - r * 0.25;
      const col = a.clone().lerp(b, c / (cols - 1));
      const geo = new BoxGeometry(0.45, 1, 0.45);
      geo.translate(0, 0.5, 0);
      const m = new Mesh(
        geo,
        new MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.35,
          metalness: 0.3,
          roughness: 0.4,
          transparent: true,
          opacity: 1 - r * 0.22,
        })
      );
      m.position.set((c - (cols - 1) / 2) * gap, -1.5, (r - (rows - 1) / 2) * gap);
      group.add(m);
      bars.push({ m, h });
    }
  // Linea di tendenza sopra le barre.
  const pts: number[] = [];
  for (let c = 0; c < cols; c++) pts.push((c - (cols - 1) / 2) * gap, 0, -1.4);
  const lg = new BufferGeometry();
  lg.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3));
  const idx: number[] = [];
  for (let c = 0; c < cols - 1; c++) idx.push(c, c + 1);
  lg.setIndex(idx);
  const trend = new LineSegments(lg, new LineBasicMaterial({ color: 0xfbbf24 }));
  group.add(trend);
  const dots = new Points(
    lg,
    new PointsMaterial({
      color: 0xfbbf24,
      size: 0.28,
      map: glowTexture(),
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    })
  );
  group.add(dots);

  return {
    type: 'chart',
    group,
    extent: 3.6,
    update({ time, local }) {
      const grow = smooth(clamp01(local * 0.9 + 0.75));
      bars.forEach(({ m, h }, i) => {
        m.scale.y = Math.max(0.02, h * grow * (1 + Math.sin(time * 1.5 + i) * 0.03));
      });
      const pos = lg.getAttribute('position') as BufferAttribute;
      for (let c = 0; c < cols; c++) pos.setY(c, -1.5 + bars[c].h * grow + 0.35);
      pos.needsUpdate = true;
      group.rotation.y = -0.5 + Math.sin(time * 0.25) * 0.12 - local * 0.3;
      group.rotation.x = 0.28;
    },
  };
}

/* ————————————————————————————————————————————————————————————————
 * WAVES — NFC: una tessera con onde concentriche che si propagano.
 * ———————————————————————————————————————————————————————————————— */
export function wavesStation(): Station {
  const group = new Group();
  const cardGeo = new BoxGeometry(2.6, 1.64, 0.06);
  const card = new Mesh(
    cardGeo,
    new MeshStandardMaterial({ color: 0x0f172a, metalness: 0.6, roughness: 0.3 })
  );
  card.add(
    new LineSegments(
      new EdgesGeometry(cardGeo),
      new LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.7 })
    )
  );
  const chip = new Mesh(
    new BoxGeometry(0.42, 0.32, 0.02),
    new MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.9, roughness: 0.25 })
  );
  chip.position.set(-0.75, 0.15, 0.04);
  card.add(chip);
  group.add(card);
  const rings = Array.from({ length: 5 }, (_, i) => {
    const m = new Mesh(
      new TorusGeometry(1, 0.015, 6, 120),
      new MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.6 })
    );
    group.add(m);
    return { m, t: i / 5 };
  });
  group.add(glowSprite(0x22d3ee, 5, 0.25));

  return {
    type: 'waves',
    group,
    extent: 3.4,
    update({ time, dt }) {
      rings.forEach(r => {
        r.t = (r.t + dt * 0.35) % 1;
        r.m.scale.setScalar(0.9 + r.t * 2.6);
        (r.m.material as MeshBasicMaterial).opacity = (1 - r.t) * 0.6;
      });
      card.rotation.y = Math.sin(time * 0.6) * 0.35;
      card.rotation.x = -0.2 + Math.sin(time * 0.4) * 0.08;
      group.rotation.x = 0.1;
    },
  };
}
