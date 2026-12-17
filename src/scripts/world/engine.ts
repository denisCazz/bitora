/**
 * Mondo 3D Bitora: un solo canvas fisso dietro al sito. Ogni sezione con
 * data-station è una tappa; scorrendo la pagina la camera vola da una tappa
 * all'altra. Testi, CTA e form restano HTML sopra al canvas.
 *
 * Inquadratura: per ogni tappa calcoliamo dove deve comparire l'oggetto sullo
 * schermo (il centro di un elemento [data-station-anchor], oppure destra /
 * sinistra / centro) e quanto grande, e da lì ricaviamo la posizione della
 * camera. Così il 3D resta allineato al layout HTML a ogni larghezza.
 */
import {
  AdditiveBlending,
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  DirectionalLight,
  FogExp2,
  Line,
  LineBasicMaterial,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Mesh,
} from 'three';
import {
  bringToFront,
  chartStation,
  constellationStation,
  devicesStation,
  parcelsStation,
  wavesStation,
  coreStation,
  disposeTree,
  galleryStation,
  orbitStation,
  pathStation,
  portalStation,
  shardsStation,
  type CoreNode,
  type CoreStation,
  type GalleryItem,
  type Station,
  glowTexture,
} from './stations';

export interface StationDef {
  el: HTMLElement;
  type: string;
  anchor: HTMLElement | null;
  place: 'right' | 'left' | 'center';
  /** Frazione del lato corto del viewport occupata dall'oggetto. */
  size: number;
  /** Opacità del velo scuro sopra al 3D (leggibilità dei testi). */
  dim: number;
  items?: GalleryItem[];
  steps?: number;
  nodes?: CoreNode[];
  /** Servizio da evidenziare nel nucleo (pagine di servizio). */
  focus?: string | null;
}

export interface PickerBinding {
  stage: HTMLElement;
  labels: Map<string, HTMLElement>;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
  onFirstInteraction: () => void;
}
export interface PickerHandle {
  select: (id: string | null) => void;
  highlight: (id: string | null) => void;
  hold: (id: string | null) => void;
}
export interface WorldHandle {
  bindPicker: (b: PickerBinding) => PickerHandle | null;
  measure: () => void;
  destroy: () => void;
}

const SPACING = 34;
const FOV = 40;

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => {
  // Sosta sulla tappa (primo e ultimo 18%) e volo fluido nel mezzo.
  const x = clamp((t - 0.18) / 0.64, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
};

const INTERACTIVE =
  'a,button,input,textarea,select,label,summary,video,iframe,[role="button"],[data-no-world],.b-card';

export function createWorld(
  host: HTMLElement,
  scrim: HTMLElement,
  defs: StationDef[],
  compact: boolean,
  onReady: () => void
): WorldHandle {
  const renderer = new WebGLRenderer({
    antialias: !compact,
    alpha: true,
    powerPreference: 'high-performance',
  });
  let dpr = Math.min(window.devicePixelRatio || 1, compact ? 1.4 : 1.75);
  renderer.setPixelRatio(dpr);
  // Dispositivi touch: lo scroll nativo è già fluido, ammorbidirlo ancora fa
  // "galleggiare" il 3D rispetto ai contenuti; e l'altezza cambia di continuo
  // (barra degli indirizzi, tastiera) senza che il layout cambi davvero.
  const touch = window.matchMedia('(pointer: coarse)').matches;
  renderer.setClearColor(0x050607, 1);
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  host.appendChild(canvas);

  const scene = new Scene();
  scene.fog = new FogExp2(0x050607, compact ? 0.028 : 0.022);
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 200);
  scene.add(camera);
  scene.add(new AmbientLight(0x9fbfd0, 0.75));
  const key = new DirectionalLight(0xffffff, 1.5);
  key.position.set(3, 5, 4);
  camera.add(key);

  // ——— Tappe ———
  const stations: {
    def: StationDef;
    st: Station;
    pos: Vector3;
    cam: Vector3;
    d: number;
  }[] = defs.map((def, i) => {
    let st: Station;
    switch (def.type) {
      case 'core':
        st = coreStation(def.nodes ?? [], compact, def.focus ?? null);
        break;
      case 'shards':
        st = shardsStation(compact);
        break;
      case 'orbit':
        st = orbitStation(
          (def.nodes ?? [])
            .map(n => n.color)
            .concat(['#22d3ee', '#a78bfa'])
            .slice(0, 6),
          compact
        );
        break;
      case 'gallery':
        st = galleryStation(def.items ?? [], compact);
        break;
      case 'path':
        st = pathStation(def.steps ?? 4);
        break;
      case 'constellation':
        st = constellationStation(compact);
        break;
      case 'parcels':
        st = parcelsStation(compact);
        break;
      case 'devices':
        st = devicesStation();
        break;
      case 'chart':
        st = chartStation();
        break;
      case 'waves':
        st = wavesStation();
        break;
      case 'portal':
        st = portalStation(compact);
        break;
      default:
        // Tipo sconosciuto: una costellazione neutra, mai un portale "per caso".
        st = constellationStation(compact);
    }
    const pos = new Vector3(Math.sin(i * 1.7) * 7, Math.cos(i * 1.3) * 2.5, -i * SPACING);
    st.group.position.copy(pos);
    scene.add(st.group);
    return { def, st, pos, cam: new Vector3(), d: 10 };
  });

  // ——— Campo stellare che attraversa tutto il viaggio ———
  const depth = stations.length * SPACING + 60;
  const starCount = compact ? 900 : 2200;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    starPos[i * 3] = (Math.random() - 0.5) * 100;
    starPos[i * 3 + 1] = (Math.random() - 0.5) * 60;
    starPos[i * 3 + 2] = 25 - Math.random() * depth;
  }
  const starGeo = new BufferGeometry();
  starGeo.setAttribute('position', new BufferAttribute(starPos, 3));
  const starMat = new PointsMaterial({
    color: 0x9be8f5,
    size: compact ? 0.09 : 0.07,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const stars = new Points(starGeo, starMat);
  scene.add(stars);

  // ——— Scie di luce che collegano le tappe: il "filo" del viaggio ———
  const trails: {
    curve: CatmullRomCurve3;
    comets: Float32Array;
    geo: BufferGeometry;
    t: number[];
  }[] = [];
  if (stations.length > 1) {
    for (const side of [-1, 1]) {
      const pts = [new Vector3(side * 3, -2.5, 20)];
      stations.forEach((o, k) =>
        pts.push(
          new Vector3(
            o.pos.x + side * (4.5 + Math.sin(k * 2.1) * 1.5),
            o.pos.y - 2.8 + Math.cos(k * 1.7) * 1.2,
            o.pos.z
          )
        )
      );
      pts.push(pts[pts.length - 1].clone().add(new Vector3(0, 0, -30)));
      const curve = new CatmullRomCurve3(pts);
      const line = new Line(
        new BufferGeometry().setFromPoints(curve.getPoints(stations.length * 40)),
        new LineBasicMaterial({
          color: side > 0 ? 0x22d3ee : 0xa78bfa,
          transparent: true,
          opacity: 0.22,
          blending: AdditiveBlending,
          depthWrite: false,
        })
      );
      scene.add(line);
      const nComets = stations.length * (compact ? 3 : 5);
      const comets = new Float32Array(nComets * 3);
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(comets, 3));
      scene.add(
        new Points(
          geo,
          new PointsMaterial({
            color: side > 0 ? 0xa5f3fc : 0xddd6fe,
            size: compact ? 0.45 : 0.35,
            map: glowTexture(),
            transparent: true,
            depthWrite: false,
            blending: AdditiveBlending,
          })
        )
      );
      trails.push({
        curve,
        comets,
        geo,
        t: Array.from({ length: nComets }, () => Math.random()),
      });
    }
  }
  const cometPos = new Vector3();

  // ——— Misure del layout ———
  let vw = 1;
  let vh = 1;
  let refs: number[] = [];
  const tanH = Math.tan((FOV * Math.PI) / 360);

  let sizeKey = '';
  let stagePage = { left: 0, top: 0 };

  function measure() {
    const r = host.getBoundingClientRect();
    // Ridimensionare il canvas lo svuota per un frame (lampeggio): lo
    // facciamo solo se la dimensione è cambiata davvero.
    const key = `${Math.round(r.width)}x${Math.round(r.height)}@${dpr}`;
    const [kw, rest] = sizeKey.split('x');
    const kh = Number(rest?.split('@')[0]);
    const sameWidth = kw === String(Math.round(r.width)) && sizeKey.endsWith(`@${dpr}`);
    // Su touch, a parità di larghezza, i cambi d'altezza (barra indirizzi,
    // tastiera) non ridimensionano il canvas: niente lampeggi.
    const smallHeightChange = touch && sameWidth && Math.abs(kh - r.height) < r.height * 0.25;
    if (key !== sizeKey && !smallHeightChange) {
      sizeKey = key;
      renderer.setSize(r.width, r.height, false);
    }
    camera.aspect = r.width / r.height;
    camera.updateProjectionMatrix();
    const widthChanged = window.innerWidth !== vw;
    vw = window.innerWidth;
    if (!touch || widthChanged || vh <= 1) vh = window.innerHeight;
    if (picker) {
      // Posizione dell'area hero ricavata dallo scroll: nessuna lettura del
      // layout a ogni frame (su mobile causava scatti).
      const sr = { left: stagePage.left, top: stagePage.top - window.scrollY };
      stagePage = { left: sr.left, top: sr.top + window.scrollY };
    }
    const aspect = camera.aspect;
    const sy = window.scrollY;
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - vh);
    const narrow = vw < 1024;
    let prev = -Infinity;
    refs = stations.map(s => {
      const rect = s.def.el.getBoundingClientRect();
      const top = rect.top + sy;
      let ref = clamp(top + Math.min(rect.height, vh * 1.4) / 2 - vh / 2, 0, maxScroll);
      if (ref <= prev) ref = prev + 1;
      prev = ref;

      let ndcX: number;
      let ndcY: number;
      let d: number;
      const anchor = s.def.anchor;
      const ar = anchor?.getBoundingClientRect();
      if (anchor && ar && ar.width > 0) {
        const ax = ar.left + ar.width / 2;
        const ay = ar.top + sy + ar.height / 2 - ref;
        ndcX = (ax / vw) * 2 - 1;
        ndcY = -((ay / vh) * 2 - 1);
        const ex = s.st.extentX ?? s.st.extent;
        d = Math.max(
          (s.st.extent * vh) / (ar.height * tanH),
          (ex * vw) / (ar.width * tanH * aspect)
        );
      } else {
        const place = s.def.place;
        if (narrow) {
          // Su mobile il testo occupa tutta la larghezza: gli oggetti laterali
          // sbucano dal bordo invece di finire dietro ai titoli.
          ndcX = place === 'right' ? 0.62 : place === 'left' ? -0.62 : 0;
          ndcY = place === 'center' ? 0.12 : 0.2;
        } else {
          ndcX = place === 'right' ? 0.5 : place === 'left' ? -0.5 : 0;
          ndcY = 0;
        }
        const frac = s.def.size * (place === 'center' ? 1 : 0.8);
        d = s.st.extent / (frac * tanH * Math.min(1, aspect));
      }
      d = clamp(d, 5, 40);
      s.d = d;
      s.cam.set(s.pos.x - ndcX * d * tanH * aspect, s.pos.y - ndcY * d * tanH, s.pos.z + d);
      return ref;
    });
  }

  // ——— Puntatore ———
  const pointer = new Vector2(0, 0); // -1..1
  const ndc = new Vector2();
  let pointerClient: { x: number; y: number } | null = null;
  let pointerOverContent = true;
  let hoverId: string | null = null;
  let hoverStation: Station | null = null;
  const raycaster = new Raycaster();

  function onMove(e: PointerEvent) {
    pointer.set((e.clientX / vw) * 2 - 1, -((e.clientY / vh) * 2 - 1));
    if (e.pointerType !== 'mouse') return;
    pointerClient = { x: e.clientX, y: e.clientY };
    const t = e.target as Element | null;
    pointerOverContent = !!t?.closest?.(INTERACTIVE);
  }
  window.addEventListener('pointermove', onMove, { passive: true });

  function pickAt(x: number, y: number) {
    ndc.set((x / vw) * 2 - 1, -((y / vh) * 2 - 1));
    raycaster.setFromCamera(ndc, camera);
    const targets: Mesh[] = [];
    stations.forEach(s => {
      if (s.st.group.visible && s.st.hits) targets.push(...s.st.hits);
    });
    const hit = raycaster.intersectObjects(targets, false)[0];
    if (!hit) return null;
    const owner = stations.find(s => s.st.hits?.includes(hit.object as Mesh));
    return owner
      ? { id: hit.object.userData.id as string, station: owner.st, obj: hit.object }
      : null;
  }

  // ——— Picker dei servizi (hero) ———
  const core = stations.find(s => s.st.type === 'core')?.st as CoreStation | undefined;
  let picker: PickerBinding | null = null;
  let suppressClick = false;
  const nodeWorld = new Vector3();

  function onClick(e: MouseEvent) {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    const t = e.target as Element | null;
    if (t?.closest?.(INTERACTIVE)) return;
    const hit = pickAt(e.clientX, e.clientY);
    if (!hit) return;
    if (hit.station === core && picker) {
      picker.onSelect(hit.id);
    } else if (hit.station.type === 'gallery') {
      const href = hit.obj.userData.href as string;
      try {
        (window as unknown as { bitoraTrack?: (n: string, p: object) => void }).bitoraTrack?.(
          'world_project_click',
          { href }
        );
      } catch {
        /* analytics non bloccanti */
      }
      window.location.href = href;
    }
  }
  window.addEventListener('click', onClick);

  // Drag per ruotare l'orbita (solo nell'area della hero).
  let dragX = 0;
  let dragMoved = 0;
  function onStageDown(e: PointerEvent) {
    if (!core || (e.target as Element).closest('[data-h3d-label]')) return;
    core.state.dragging = true;
    dragX = e.clientX;
    dragMoved = 0;
    picker?.onFirstInteraction();
  }
  function onStageMove(e: PointerEvent) {
    if (!core?.state.dragging) return;
    const dx = e.clientX - dragX;
    dragX = e.clientX;
    dragMoved += Math.abs(dx);
    core.state.yaw += dx * 0.008;
    core.state.yawVel = dx * 0.0016;
    core.state.yawTarget = null;
  }
  function onStageUp() {
    if (!core?.state.dragging) return;
    core.state.dragging = false;
    if (dragMoved > 8) suppressClick = true;
    setTimeout(() => (suppressClick = false), 0);
  }

  // ——— Loop ———
  let raf = 0;
  let running = false;
  let last = performance.now();
  let time = 0;
  let ys = window.scrollY;
  let lastYs = ys;
  let vel = 0;
  let scrimDim = -1;
  let slowAvg = 1 / 60;
  let lastDowngrade = 0;
  let ready = false;
  const look = new Vector2(0, 0);
  const camTarget = new Vector3();

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;

    // Scroll ammorbidito: il volo resta fluido anche con la rotella.
    ys = touch ? window.scrollY : ys + (window.scrollY - ys) * Math.min(1, dt * 9);

    // Qualità adattiva: se il telefono fatica, scendiamo di risoluzione.
    slowAvg = lerp(slowAvg, dt, 0.05);
    if (slowAvg > 1 / 32 && dpr > 1 && time - lastDowngrade > 2) {
      lastDowngrade = time;
      dpr = Math.max(1, dpr - 0.25);
      renderer.setPixelRatio(dpr);
      sizeKey = '';
      measure();
    }
    vel = lerp(vel, Math.abs(ys - lastYs) / Math.max(dt, 0.001), 0.1);
    lastYs = ys;

    let i = 0;
    while (i < refs.length - 1 && ys >= refs[i + 1]) i++;
    let s = 0;
    if (i < refs.length - 1 && ys > refs[i]) s = ease((ys - refs[i]) / (refs[i + 1] - refs[i]));
    const a = stations[i];
    const b = stations[Math.min(i + 1, stations.length - 1)];
    const f = i + s;

    camTarget.lerpVectors(a.cam, b.cam, s);
    camTarget.y += Math.sin(s * Math.PI) * 2.2; // piccola parabola di volo
    // Gli oggetti scorrono insieme alla loro sezione: convertiamo lo scarto
    // di scroll dalla tappa in spostamento verticale della camera.
    if (i < refs.length) {
      const toWorld = (px: number, dist: number) => ((px * 2) / vh) * dist * tanH;
      const offA = toWorld(ys - refs[i], a.d) * (1 - s);
      const offB = b === a ? 0 : toWorld(ys - refs[i + 1], b.d) * s;
      camTarget.y -= offA + offB;
    }
    camera.position.copy(camTarget);

    look.lerp(pointer, Math.min(1, dt * 2.5));
    camera.rotation.set(
      look.y * 0.035,
      -look.x * 0.05,
      Math.sin(s * Math.PI) * Math.sign(b.cam.x - a.cam.x) * -0.06
    );

    const dimOf = (o: (typeof stations)[number]) =>
      vw < 1024 && !o.def.anchor ? Math.max(o.def.dim, 0.3) : o.def.dim;
    const dim = lerp(dimOf(a), dimOf(b), s);
    if (Math.abs(dim - scrimDim) > 0.005) {
      scrimDim = dim;
      scrim.style.opacity = dim.toFixed(3);
    }
    starMat.size = (compact ? 0.09 : 0.07) * (1 + Math.min(vel / 2500, 1.6));

    // Hover sugli oggetti 3D (solo mouse, solo fuori dai contenuti).
    if (pointerClient && !pointerOverContent) {
      const hit = pickAt(pointerClient.x, pointerClient.y);
      hoverId = hit?.id ?? null;
      hoverStation = hit?.station ?? null;
    } else {
      hoverId = null;
      hoverStation = null;
    }
    document.documentElement.classList.toggle('world-hover', !!hoverId);
    if (picker) picker.onHover(hoverStation === core ? hoverId : null);

    // Le comete corrono lungo le scie, più veloci quando si scorre.
    const cometSpeed = (0.012 + Math.min(vel / 2500, 2) * 0.03) / Math.max(1, stations.length);
    for (const tr of trails) {
      for (let k = 0; k < tr.t.length; k++) {
        tr.t[k] = (tr.t[k] + dt * cometSpeed * (0.6 + (k % 5) * 0.2)) % 1;
        tr.curve.getPointAt(tr.t[k], cometPos);
        tr.comets[k * 3] = cometPos.x;
        tr.comets[k * 3 + 1] = cometPos.y;
        tr.comets[k * 3 + 2] = cometPos.z;
      }
      tr.geo.getAttribute('position').needsUpdate = true;
    }

    stations.forEach((o, k) => {
      const dist = Math.abs(f - k);
      const visible = dist < 1.7;
      o.st.group.visible = visible;
      if (dist < 2.2) o.st.warm?.();
      if (!visible) return;
      o.st.update({
        time,
        dt,
        weight: clamp(1 - dist, 0, 1),
        local: clamp(f - k, -1, 1),
        compact,
        hover: hoverStation === o.st ? hoverId : null,
      });
    });

    renderer.render(scene, camera);

    // Etichette HTML dei servizi agganciate ai nodi 3D.
    if (picker && core && core.group.visible) {
      const sr = picker.stage.getBoundingClientRect();
      const focus = core.state.focus;
      for (const n of core.nodes) {
        const label = picker.labels.get(n.id);
        if (!label) continue;
        n.group.getWorldPosition(nodeWorld);
        const zLocal = nodeWorld.z - core.group.position.z;
        nodeWorld.project(camera);
        const x = (nodeWorld.x * 0.5 + 0.5) * vw - sr.left;
        const y = (-nodeWorld.y * 0.5 + 0.5) * vh - sr.top;
        const front = clamp((zLocal + 3.2) / 6.4, 0, 1);
        const active = n.id === focus;
        label.style.transform = `translate3d(${x.toFixed(1)}px, ${(y + 22 + front * 12).toFixed(1)}px, 0) translate(-50%, 0) scale(${(0.82 + front * 0.22).toFixed(3)})`;
        label.style.opacity = active ? '1' : (0.38 + front * 0.62).toFixed(2);
        label.style.zIndex = String(Math.round(front * 100) + (active ? 200 : 0));
      }
    }

    if (!ready) {
      ready = true;
      onReady();
    }
  }

  function start() {
    if (running) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }
  function onVisibility() {
    if (document.hidden) stop();
    else start();
  }
  document.addEventListener('visibilitychange', onVisibility);

  // Il layout cambia (immagini, font, accordion): rimisuriamo.
  let measureQueued = false;
  const queueMeasure = () => {
    if (measureQueued) return;
    measureQueued = true;
    requestAnimationFrame(() => {
      measureQueued = false;
      measure();
    });
  };
  let lastW = window.innerWidth;
  const onResize = () => {
    // Su mobile la barra degli indirizzi cambia l'altezza: ignoriamo i
    // piccoli salti verticali per non far sobbalzare la camera.
    if (window.innerWidth === lastW && (touch || Math.abs(window.innerHeight - vh) < 120)) return;
    lastW = window.innerWidth;
    queueMeasure();
  };
  window.addEventListener('resize', onResize);
  const ro = new ResizeObserver(queueMeasure);
  ro.observe(document.body);

  // Su mobile il sistema può togliere il contesto WebGL (memoria, app in
  // background): mostriamo il sito classico e riprendiamo quando torna.
  function onContextLost(e: Event) {
    e.preventDefault();
    stop();
    document.documentElement.classList.remove('world-on');
  }
  function onContextRestored() {
    sizeKey = '';
    measure();
    start();
    document.documentElement.classList.add('world-on');
  }
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  measure();
  start();

  return {
    measure,
    bindPicker(b) {
      if (!core) return null;
      picker = b;
      const sr = b.stage.getBoundingClientRect();
      stagePage = { left: sr.left, top: sr.top + window.scrollY };
      b.stage.addEventListener('pointerdown', onStageDown);
      window.addEventListener('pointermove', onStageMove, { passive: true });
      window.addEventListener('pointerup', onStageUp);
      window.addEventListener('pointercancel', onStageUp);
      return {
        select(id) {
          core.state.selected = id;
          if (id) bringToFront(core, id);
        },
        highlight(id) {
          core.state.highlighted = id;
        },
        hold(id) {
          core.state.held = id;
        },
      };
    },
    destroy() {
      stop();
      ro.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('click', onClick);
      window.removeEventListener('pointermove', onStageMove);
      window.removeEventListener('pointerup', onStageUp);
      window.removeEventListener('pointercancel', onStageUp);
      document.removeEventListener('visibilitychange', onVisibility);
      disposeTree(scene);
      renderer.dispose();
      canvas.remove();
    },
  };
}
