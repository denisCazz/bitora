import {
  AdditiveBlending,
  BackSide,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  Object3D,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  Raycaster,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ALTEZZA_ALBERO,
  COLORI,
  creaAlbero,
  creaBastoncino,
  creaBonbon,
  creaCasetta,
  creaCastello,
  creaDono,
  creaPrincipessa,
  creaStella,
  raggioAlbero,
  type Acconciatura,
} from './modelli';
import { creaLucine, creaNeve, Scintille } from './particelle';
import type { Musica } from './musica';

export type Tappa = 'villaggio' | 'castello' | 'albero' | 'dono';
export type Bersaglio = 'bonbon' | Acconciatura | 'albero' | 'dono';

export const PRINCIPESSE: Acconciatura[] = ['meringa', 'mirtilla', 'cannella'];

type Curva = (k: number) => number;
const morbida: Curva = k => k * k * (3 - 2 * k);
const elastica: Curva = k =>
  k === 0 || k === 1 ? k : 2 ** (-9 * k) * Math.sin((k * 9 - 0.75) * ((2 * Math.PI) / 3)) + 1;

const INQUADRATURE: Record<Tappa, { c: Vector3; w: number; h: number; alto: number }> = {
  villaggio: { c: new Vector3(0, 1.35, 0), w: 3.6, h: 3.3, alto: 0.1 },
  castello: { c: new Vector3(0, 1.9, -34), w: 7, h: 5, alto: 0.09 },
  albero: { c: new Vector3(0, 5.6, -100), w: 9.4, h: 14, alto: 0.02 },
  dono: { c: new Vector3(0, 1.6, -89), w: 4.6, h: 4.6, alto: 0.14 },
};

export class Mondo {
  private renderer: WebGLRenderer;
  private scena = new Scene();
  private camera = new PerspectiveCamera(40, 1, 0.1, 260);
  private sole = new DirectionalLight('#ffd3e6', 1.75);
  private sguardo = new Vector3();
  private tempo = 0;
  private ultimo = 0;
  private raf = 0;
  private animazioni = new Set<(dt: number) => void>();
  private puntatore = new Vector2();
  private deriva = new Vector2();
  private tappa: Tappa = 'villaggio';
  private inVolo = false;

  private bonbon = creaBonbon();
  private bolla: Mesh;
  private stordito = new Group();
  private recita = false;
  private principesse = new Map(PRINCIPESSE.map(n => [n, creaPrincipessa(n)]));
  private raccolti: Group[] = [];
  private bersagli: Mesh[] = [];
  private lucine = creaLucine();
  private neve: ReturnType<typeof creaNeve>;
  private scintille = new Scintille();
  private stella: Mesh;
  private matStella = new MeshStandardMaterial({
    color: '#ffe29a',
    emissive: '#ffb52e',
    emissiveIntensity: 0.1,
    roughness: 0.3,
  });
  private luceAlbero = new PointLight('#ff9fc4', 0, 40, 1.4);
  private dono = creaDono(2.1);
  private raggio: Mesh;
  private aurora: ShaderMaterial;
  private luceDono = new PointLight('#ffd27a', 0, 20, 1.5);
  private festa = false;

  constructor(
    canvas: HTMLCanvasElement,
    private musica: Musica,
    private calmo: boolean
  ) {
    const piccolo = Math.min(innerWidth, innerHeight) < 600;
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;

    const pmrem = new PMREMGenerator(this.renderer);
    this.scena.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scena.environmentIntensity = 0.38;
    pmrem.dispose();
    this.scena.fog = new Fog('#8a4585', 24, 100);

    this.scena.add(new HemisphereLight('#a994f5', '#e8749f', 0.8));
    this.sole.castShadow = true;
    this.sole.shadow.mapSize.setScalar(piccolo ? 1024 : 2048);
    this.sole.shadow.bias = -0.0006;
    this.sole.shadow.normalBias = 0.04;
    const o = this.sole.shadow.camera;
    o.left = o.bottom = -13;
    o.right = o.top = 13;
    o.far = 60;
    this.scena.add(this.sole, this.sole.target);

    this.aurora = this.creaCielo();
    this.creaTerreno();
    this.creaBosco();
    this.creaVillaggio();

    // Bonbon e la sua bolla di chewing-gum
    this.scena.add(this.bonbon.radice);
    this.ombre(this.bonbon.bocca);
    this.bolla = new Mesh(
      new SphereGeometry(1, 40, 28),
      new MeshPhysicalMaterial({
        color: '#ff9fc6',
        transparent: true,
        opacity: 0.3,
        roughness: 0.05,
        clearcoat: 1,
        iridescence: 1,
        envMapIntensity: 2.5,
        depthWrite: false,
      })
    );
    this.bolla.visible = false;
    this.scena.add(this.bolla);
    for (let i = 0; i < 5; i++) {
      const s = creaStella(0.13, this.matStella);
      const a = (i / 5) * Math.PI * 2;
      s.position.set(Math.cos(a) * 0.75, 0, Math.sin(a) * 0.75);
      this.stordito.add(s);
    }
    this.stordito.position.y = 0.75;
    this.stordito.visible = false;
    this.bonbon.testa.add(this.stordito);
    this.bersaglio('bonbon', this.bonbon.radice, 0.85, 2.6);

    // Castello e principesse
    const castello = creaCastello();
    castello.position.set(0, 0, -48);
    this.scena.add(castello);
    for (const [nome, p] of this.principesse) {
      p.radice.visible = false; // sorpresa: compaiono durante il volo
      this.scena.add(p.radice);
      this.bersaglio(nome, p.radice, 1.05, 3.5);
    }

    // Albero
    const albero = new Group();
    albero.position.set(0, 0, -100);
    albero.add(creaAlbero(), this.lucine.punti);
    this.stella = creaStella(0.85, this.matStella);
    this.stella.position.y = ALTEZZA_ALBERO + 0.75;
    this.luceAlbero.position.set(0, 5, 7);
    albero.add(this.stella, this.luceAlbero);
    this.scena.add(albero);
    this.bersaglio('albero', albero, 4, 11);
    const carte = [COLORI.menta, COLORI.albicocca, '#b9a8ff', COLORI.panna, COLORI.rosaChiaro];
    [-4.6, -3.1, 3.2, 4.7, 2.2].forEach((x, i) => {
      const d = creaDono(0.8 + (i % 3) * 0.25, carte[i]);
      d.radice.position.set(x, 0, -95.4 + (i % 2));
      d.radice.rotation.y = i * 1.3;
      this.scena.add(d.radice);
    });

    // Il dono finale
    this.dono.radice.position.set(0, 0, -89);
    this.dono.radice.rotation.y = 0.5;
    this.raggio = new Mesh(
      new CylinderGeometry(2.6, 0.7, 9, 40, 1, true),
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        uniforms: { uForza: { value: 0 } },
        vertexShader:
          'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader:
          'varying vec2 vUv; uniform float uForza; void main(){ gl_FragColor=vec4(1.,.82,.6, pow(1.-vUv.y,1.6)*uForza*.3); }',
      })
    );
    this.raggio.position.y = 5.5;
    this.raggio.visible = false;
    this.luceDono.position.y = 2.6;
    this.dono.radice.add(this.raggio, this.luceDono);
    this.scena.add(this.dono.radice);
    this.bersaglio('dono', this.dono.radice, 1.6, 3.2);

    this.neve = creaNeve(piccolo ? 900 : 1700);
    this.scena.add(this.neve.punti, this.scintille.punti);

    this.ridimensiona();
    this.applicaPosa('villaggio');
    addEventListener('resize', () => this.ridimensiona());
    addEventListener('pointermove', e => {
      this.puntatore.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
    });
  }

  // ---- costruzione ----
  private ombre(o: Object3D): void {
    o.castShadow = true;
  }

  private bersaglio(nome: Bersaglio, padre: Object3D, r: number, h: number): void {
    const m = new Mesh(new CylinderGeometry(r, r, h, 10), new MeshBasicMaterial());
    m.position.y = h / 2;
    m.material.visible = false;
    m.name = nome;
    padre.add(m);
    this.bersagli.push(m);
  }

  private creaCielo(): ShaderMaterial {
    const m = new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { uT: { value: 0 }, uFesta: { value: 0 } },
      vertexShader:
        'varying vec3 vDir; void main(){ vDir=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: /* glsl */ `
        varying vec3 vDir; uniform float uT; uniform float uFesta;
        float caso(vec3 p){ return fract(sin(dot(p, vec3(12.98, 78.23, 37.71))) * 43758.54); }
        void main() {
          vec3 d = normalize(vDir);
          float y = max(0.0, d.y);
          vec3 c = mix(vec3(0.392, 0.102, 0.291), vec3(0.055, 0.02, 0.12), smoothstep(0.0, 0.6, y));
          c = mix(vec3(0.88, 0.3, 0.34), c, smoothstep(-0.02, 0.2, y));
          float a = atan(d.x, d.z);
          for (int i = 0; i < 2; i++) {
            float f = float(i);
            float onda = 0.34 + f * 0.13 + 0.06 * sin(a * 3.0 + uT * 0.16 + f * 2.0) + 0.03 * sin(a * 7.0 - uT * 0.22);
            float velo = smoothstep(onda - 0.015, onda + 0.01, y) * exp(-max(0.0, y - onda) * 9.0);
            float pieghe = 0.6 + 0.4 * sin(a * 42.0 + sin(a * 9.0 + uT * 0.3) * 3.0);
            c += mix(vec3(0.16, 0.85, 0.62), vec3(1.0, 0.3, 0.62), f) * velo * pieghe * (0.2 + 0.25 * uFesta);
          }
          vec3 g = d * 130.0; vec3 cella = floor(g);
          float s = caso(cella);
          float punto = smoothstep(0.42, 0.0, length(fract(g) - 0.5));
          c += step(0.988, s) * punto * (0.6 + 0.4 * sin(uT * 2.0 + s * 900.0)) * smoothstep(0.04, 0.3, y);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const cielo = new Mesh(new SphereGeometry(200, 40, 24), m);
    cielo.onBeforeRender = () => cielo.position.copy(this.camera.position);
    cielo.frustumCulled = false;
    this.scena.add(cielo);

    // luna
    const luna = new Mesh(
      new SphereGeometry(7, 32, 24),
      new MeshBasicMaterial({ color: '#ffe9d2', fog: false })
    );
    luna.position.set(-46, 62, -170);
    this.scena.add(luna);
    return m;
  }

  private creaTerreno(): void {
    const g = new PlaneGeometry(240, 260, 120, 130);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const lato = Math.min(1, Math.max(0, (Math.abs(x) - 11) / 24));
      p.setY(i, lato * (3.2 + 2.4 * Math.sin(x * 0.13 + z * 0.05) + 2 * Math.sin(z * 0.11)));
    }
    g.computeVertexNormals();
    const terra = new Mesh(g, new MeshStandardMaterial({ color: '#ffe3ef', roughness: 0.92 }));
    terra.position.set(0, 0, -50);
    terra.receiveShadow = true;
    this.scena.add(terra);
  }

  private creaBosco(): void {
    const posti: { x: number; z: number; s: number }[] = [];
    let seme = 7;
    const caso = () => (seme = (seme * 16807) % 2147483647) / 2147483647;
    while (posti.length < 130) {
      const x = (caso() * 2 - 1) * 46;
      const z = 6 - caso() * 135;
      if (Math.abs(x) < 10.5 && z > -112) continue;
      posti.push({ x, z, s: 0.8 + caso() * 1.1 });
    }
    const chiome = [
      { r: 1.7, h: 2.4, y: 1.9 },
      { r: 1.3, h: 2.1, y: 3.1 },
      { r: 0.85, h: 1.8, y: 4.2 },
    ];
    const tinte = ['#f7a8c9', '#8fd3c3', '#fdeef4', '#c9a6ea'].map(c => new Color(c));
    const o = new Object3D();
    const materiale = new MeshStandardMaterial({ roughness: 0.85 });
    for (const c of chiome) {
      const m = new InstancedMesh(new ConeGeometry(c.r, c.h, 12), materiale, posti.length);
      posti.forEach((p, i) => {
        const lato = Math.min(1, Math.max(0, (Math.abs(p.x) - 11) / 24));
        const terra =
          lato *
          (3.2 + 2.4 * Math.sin(p.x * 0.13 + (p.z + 50) * 0.05) + 2 * Math.sin((p.z + 50) * 0.11));
        o.position.set(p.x, terra - 0.3 + c.y * p.s, p.z);
        o.scale.setScalar(p.s);
        o.rotation.y = i;
        o.updateMatrix();
        m.setMatrixAt(i, o.matrix);
        m.setColorAt(i, tinte[i % 4]);
      });
      m.castShadow = true;
      this.scena.add(m);
    }
  }

  private creaVillaggio(): void {
    const case_: [string, string, number, number, number][] = [
      [COLORI.menta, COLORI.lampone, -4.6, -4.5, 0.45],
      ['#ffd98f', COLORI.indaco, 4.7, -5, -0.45],
      ['#cdb8ff', COLORI.pino, -7.6, -10.5, 0.4],
      [COLORI.rosaChiaro, COLORI.albicocca, 7.8, -11, -0.4],
      ['#ffb59a', COLORI.lampone, -3.4, -13, 0.15],
    ];
    for (const [muro, tetto, x, z, r] of case_) {
      const c = creaCasetta(muro, tetto);
      c.position.set(x, 0, z);
      c.rotation.y = r;
      this.scena.add(c);
    }
    for (let i = 0; i < 9; i++)
      for (const lato of [-1, 1]) {
        const b = creaBastoncino();
        b.position.set(lato * (i < 2 ? 2.9 + i * 0.4 : 5.6), 0, -1.6 - i * 4.4);
        b.rotation.y = lato > 0 ? Math.PI : 0;
        b.scale.setScalar(0.85);
        this.scena.add(b);
      }
  }

  // ---- inquadrature ----
  private posa(t: Tappa): { pos: Vector3; look: Vector3 } {
    const q = INQUADRATURE[t];
    const tan = Math.tan((this.camera.fov * Math.PI) / 360);
    const w = t === 'castello' ? this.spazio() * 2 + 2.2 : q.w;
    const d = Math.max(q.h / 0.66 / 2 / tan, w / 2 / (tan * this.camera.aspect));
    return {
      pos: q.c.clone().add(new Vector3(0, d * q.alto + 0.2, d)),
      look: q.c.clone(),
    };
  }

  private spazio(): number {
    return this.camera.aspect < 0.8 ? 1.75 : 2.7;
  }

  private applicaPosa(t: Tappa): void {
    const p = this.posa(t);
    this.camera.position.copy(p.pos);
    this.sguardo.copy(p.look);
  }

  private ridimensiona(): void {
    const w = innerWidth;
    const h = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // il soggetto sta un po' sopra il centro, il testo sotto
    this.camera.setViewOffset(w, h, 0, h * 0.11, w, h);
    this.camera.updateProjectionMatrix();
    const px =
      (h * this.renderer.getPixelRatio()) / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    this.neve.uniformi.uPx.value = px;
    this.lucine.uniformi.uPx.value = px;
    this.scintille.uniformi.uPx.value = px;
    const s = this.spazio();
    PRINCIPESSE.forEach((n, i) => {
      const r = this.principesse.get(n)!.radice;
      r.position.set((i - 1) * s, 0, i === 1 ? -35 : -34);
      r.rotation.y = -(i - 1) * 0.18;
    });
    if (!this.inVolo) this.applicaPosa(this.tappa);
  }

  // ---- ciclo ----
  avvia(): void {
    if (this.raf) return;
    this.ultimo = performance.now();
    const giro = (ora: number) => {
      this.raf = requestAnimationFrame(giro);
      this.fotogramma(Math.min(0.25, (ora - this.ultimo) / 1000));
      this.ultimo = ora;
    };
    this.raf = requestAnimationFrame(giro);
  }

  pausa(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private fotogramma(dt: number): void {
    this.tempo += dt;
    const t = this.tempo;
    for (const a of [...this.animazioni]) a(dt);

    const b = this.bonbon;
    if (!this.recita) {
      b.corpo.position.y = Math.abs(Math.sin(t * 2.6)) * 0.06;
      b.testa.rotation.z = Math.sin(t * 1.3) * 0.08;
      b.zampe[0].rotation.x = Math.sin(t * 2.6) * 0.3;
      b.zampe[1].rotation.x = -Math.sin(t * 2.6) * 0.3;
    }
    b.orecchie[0].rotation.z = 0.35 + Math.sin(t * 2.6) * 0.12;
    b.orecchie[1].rotation.z = -0.35 - Math.sin(t * 2.6) * 0.12;
    b.occhi.scale.y = t % 3.7 < 0.13 ? 0.1 : 1;
    this.stordito.rotation.y = t * 4;

    PRINCIPESSE.forEach((n, i) => {
      const p = this.principesse.get(n)!;
      p.corpo.rotation.z = Math.sin(t * 1.9 + i * 2) * 0.05;
      p.corpo.position.y = Math.abs(Math.sin(t * 1.9 + i * 2)) * 0.06;
      if (p.dono.parent === p.radice) {
        p.dono.position.y = 1.55 + Math.sin(t * 2 + i) * 0.07;
        p.dono.rotation.y = Math.sin(t * 1.5 + i) * 0.35;
      }
    });
    this.stella.rotation.y = Math.sin(t * 0.8) * 0.5;
    if (this.festa && Math.random() < dt * 1.3) this.fuocoArtificio();

    this.neve.uniformi.uT.value = t;
    this.neve.uniformi.uCam.value.copy(this.camera.position);
    this.lucine.uniformi.uT.value = t;
    this.aurora.uniforms.uT.value = t;
    this.scintille.aggiorna(dt);

    this.deriva.lerp(this.puntatore, 1 - Math.exp(-dt * 3));
    const ampiezza = this.calmo ? 0 : this.camera.position.distanceTo(this.sguardo) * 0.05;
    const base = this.camera.position.clone();
    this.camera.position.x += this.deriva.x * ampiezza;
    this.camera.position.y -= this.deriva.y * ampiezza * 0.4;
    this.camera.lookAt(this.sguardo);
    this.sole.target.position.copy(this.sguardo).setY(0);
    this.sole.position.copy(this.sole.target.position).add(new Vector3(9, 19, 13));
    this.renderer.render(this.scena, this.camera);
    this.camera.position.copy(base);
  }

  private anima(durata: number, passo: (k: number) => void, curva: Curva = morbida): Promise<void> {
    return new Promise(fine => {
      let t = 0;
      const f = (dt: number) => {
        t += dt;
        passo(curva(Math.min(1, t / durata)));
        if (t < durata) return;
        this.animazioni.delete(f);
        fine();
      };
      this.animazioni.add(f);
    });
  }

  private punto(o: Object3D, su = 0): Vector3 {
    const v = o.getWorldPosition(new Vector3());
    v.y += su;
    return v;
  }

  // ---- interazione ----
  colpito(x: number, y: number): Bersaglio | null {
    const r = new Raycaster();
    r.setFromCamera(new Vector2((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1), this.camera);
    return (r.intersectObjects(this.bersagli, false)[0]?.object.name as Bersaglio) ?? null;
  }

  /** Gag 1: starnuto di coriandoli, il cappello vola via e ricade in testa. */
  async starnuto(): Promise<void> {
    this.recita = true;
    const b = this.bonbon;
    b.bocca.visible = true;
    await this.anima(0.9, k => {
      b.corpo.scale.set(1 + k * 0.12, 1 + k * 0.1, 1 + k * 0.12);
      b.testa.rotation.x = -0.45 * k + Math.sin(k * 40) * 0.03;
      b.bocca.scale.y = 0.035 + k * 0.07;
    });
    this.musica.pop();
    this.scintille.esplodi(this.punto(b.testa).add(new Vector3(0, 0, 0.8)), 160, {
      forza: 5,
      su: 1.5,
      durata: 2,
    });
    const casa = b.cappello.position.clone();
    await Promise.all([
      this.anima(1, k => b.testa.rotation.set(0.5 * (1 - k), 0, 0), elastica),
      this.anima(1, k => b.corpo.scale.set(1.22 - 0.22 * k, 0.72 + 0.28 * k, 1), elastica),
      this.anima(
        1.5,
        k => {
          b.cappello.position.y = casa.y + Math.sin(k * Math.PI) * 1.5;
          b.cappello.rotation.x = k * Math.PI * 4;
        },
        k => k
      ),
    ]);
    b.cappello.rotation.x = 0;
    b.bocca.visible = false;
    this.musica.rimbalzo();
    this.recita = false;
  }

  /** Gag 2: inciampa, rotola fuori scena, rientra stordito. */
  async capitombolo(): Promise<void> {
    this.recita = true;
    const b = this.bonbon;
    this.musica.volo();
    await this.anima(1.7, k => {
      const a = k * Math.PI * 2;
      b.radice.position.set(
        Math.sin(a) * 1.5,
        Math.abs(Math.sin(k * Math.PI * 5)) * 0.45,
        -2 * Math.sin(k * Math.PI)
      );
      b.corpo.rotation.z = this.calmo ? 0 : -k * Math.PI * 6;
      b.corpo.position.y = Math.sin(k * Math.PI) * 0.4;
    });
    b.corpo.rotation.z = 0;
    b.radice.position.set(0, 0, 0);
    this.musica.rimbalzo(0.3);
    this.scintille.esplodi(this.punto(b.radice, 0.2), 70, { forza: 2.5, su: 1, tinta: 3 });
    this.stordito.visible = true;
    await this.anima(
      2.2,
      k => {
        b.corpo.scale.y = 1 - 0.35 * Math.exp(-k * 9) * Math.cos(k * 34);
        b.testa.rotation.z = Math.sin(k * 18) * 0.3 * (1 - k);
        b.testa.rotation.x = Math.cos(k * 18) * 0.15 * (1 - k);
      },
      k => k
    );
    b.corpo.scale.y = 1;
    this.stordito.visible = false;
    this.recita = false;
  }

  /** Gag 3: gonfia una bolla di gomma cosi' grande che lo solleva. */
  async gonfiaBolla(): Promise<void> {
    this.recita = true;
    const b = this.bonbon;
    this.bolla.visible = true;
    const bocca = this.punto(b.testa).add(new Vector3(0, -0.24, 0.7));
    for (let i = 1; i <= 3; i++) {
      const [da, a] = [(i - 1) * 0.28, i * 0.28];
      this.musica.rimbalzo(0.12 + i * 0.04);
      await this.anima(
        0.55,
        k => {
          const r = 0.02 + da + (a - da) * k;
          this.bolla.scale.setScalar(r);
          this.bolla.position.copy(bocca).add(new Vector3(0, 0, r));
          b.corpo.scale.setScalar(1 + 0.05 * Math.sin(k * Math.PI));
        },
        elastica
      );
    }
    const da = this.bolla.position.clone();
    this.musica.scintille();
    await this.anima(1.1, k => {
      this.bolla.position.lerpVectors(da, new Vector3(0, 1.2 + k * 0.5, 0), k);
      this.bolla.scale.setScalar(0.86 + k * 0.7);
      b.radice.position.y = k * 0.5;
    });
    this.recita = false;
  }

  async prendiFiocco(nome: Acconciatura): Promise<void> {
    const p = this.principesse.get(nome)!;
    this.musica.scintille();
    this.scintille.esplodi(this.punto(p.dono), 90, { forza: 2.6, peso: 0.6, durata: 1.8 });
    const giro = p.corpo.rotation.y;
    this.scena.attach(p.dono);
    const da = p.dono.position.clone();
    const i = this.raccolti.push(p.dono) - 1;
    const a = new Vector3((i - 1) * 1.15, 4.6, -33);
    await Promise.all([
      this.anima(1.8, k => {
        if (!this.calmo) p.corpo.rotation.y = giro + k * Math.PI * 4;
        const su = Math.sin(k * Math.PI);
        p.braccia[0].rotation.z = -0.35 - su * 1.9;
        p.braccia[1].rotation.z = 0.35 + su * 1.9;
      }),
      this.anima(1.6, k => {
        p.dono.position.lerpVectors(da, a, k);
        p.dono.rotation.y = k * Math.PI * 2;
      }),
    ]);
    p.corpo.rotation.y = 0;
  }

  /** Accensione progressiva dell'albero, 0..1. */
  accendi(quota: number): void {
    this.lucine.uniformi.uAcceso.value = quota;
    this.luceAlbero.intensity = quota * 130;
  }

  async stellaAccesa(): Promise<void> {
    this.festa = true;
    this.musica.scintille();
    const cima = this.punto(this.stella);
    this.scintille.esplodi(cima, 260, { forza: 7, peso: 1.2, durata: 2.4, grandezza: 0.5 });
    await this.anima(1.6, k => {
      this.matStella.emissiveIntensity = 0.1 + k * 2.2;
      this.stella.scale.setScalar(1 + 0.4 * Math.sin(k * Math.PI));
      this.aurora.uniforms.uFesta.value = k;
    });
  }

  private fuocoArtificio(): void {
    const c = this.sguardo.clone();
    c.x += (Math.random() * 2 - 1) * 13;
    c.y = 9 + Math.random() * 9;
    c.z -= 9 + Math.random() * 6;
    this.scintille.esplodi(c, 110, {
      forza: 8,
      peso: 1.8,
      durata: 2,
      grandezza: 0.55,
      tinta: Math.floor(Math.random() * 6),
    });
    this.musica.fuoco();
  }

  async apriDono(): Promise<void> {
    const { radice, coperchio } = this.dono;
    await this.anima(
      1.1,
      k => {
        radice.rotation.z = Math.sin(k * 40) * 0.05 * k;
        radice.scale.setScalar(1 + k * 0.05);
      },
      k => k
    );
    radice.rotation.z = 0;
    this.musica.pop();
    this.musica.scintille();
    const bocca = this.punto(radice, 1.9);
    this.scintille.esplodi(bocca, 420, { forza: 7, su: 6, durata: 3, peso: 3.5, grandezza: 0.4 });
    this.raggio.visible = true;
    const forza = (this.raggio.material as ShaderMaterial).uniforms.uForza;
    const y = coperchio.position.y;
    const da = this.camera.position.clone();
    const verso = this.sguardo.clone();
    await this.anima(2, k => {
      coperchio.position.set(k * 1.9, y + Math.sin(k * Math.PI * 0.75) * 3.4, -k * 1.4);
      coperchio.rotation.set(-k * 2.4, k, -k * 1.6);
      forza.value = Math.min(1, k * 2);
      this.luceDono.intensity = 35 * k;
      if (!this.calmo) this.camera.position.lerpVectors(da, bocca, k * 0.45);
      this.sguardo.lerpVectors(verso, bocca, k);
    });
  }

  // ---- viaggi ----
  async vola(verso: Tappa): Promise<void> {
    const arrivo = this.posa(verso);
    const da = this.camera.position.clone();
    const guardava = this.sguardo.clone();
    this.inVolo = true;
    this.tappa = verso;
    if (verso === 'dono') {
      await this.anima(this.calmo ? 0.1 : 2.6, k => {
        this.camera.position.lerpVectors(da, arrivo.pos, k);
        this.sguardo.lerpVectors(guardava, arrivo.look, k);
      });
      this.inVolo = false;
      this.ridimensiona();
      return;
    }

    this.musica.volo();
    const meta = verso === 'castello';
    for (const p of this.principesse.values()) p.radice.visible = true;
    const tratto = new CatmullRomCurve3(
      meta
        ? [da, new Vector3(3, 7.5, -3), new Vector3(-3, 9.5, -13), arrivo.pos]
        : [
            da,
            new Vector3(8, 9, -21),
            new Vector3(12, 15, -46),
            new Vector3(6, 14, -62),
            arrivo.pos,
          ]
    );
    const partenza = this.bolla.position.clone();
    const s = this.spazio();
    const approdo = meta
      ? new Vector3(this.camera.aspect < 0.8 ? -0.85 : -s * 0.5, 0, -31.5)
      : new Vector3(this.camera.aspect < 0.8 ? -2.2 : -4, 0, -90);
    const fiocchi = meta ? [] : this.raccolti.map(f => ({ f, da: f.position.clone() }));
    const avanti = new Vector3();
    const davanti = new Vector3();
    this.bolla.visible = true;

    await this.anima(this.calmo ? 0.1 : meta ? 6.5 : 8, k => {
      tratto.getPoint(k, this.camera.position);
      this.sguardo.lerpVectors(guardava, arrivo.look, morbida(Math.min(1, k * 1.25)));
      avanti.subVectors(this.sguardo, this.camera.position).normalize();
      davanti.copy(this.camera.position).addScaledVector(avanti, 8.5);
      davanti.y += Math.sin(this.tempo * 2) * 0.25;
      const p = this.bolla.position;
      p.lerpVectors(partenza, davanti, morbida(Math.min(1, k * 4)));
      p.lerp(approdo.clone().setY(1.4), morbida(Math.max(0, (k - 0.72) / 0.28)));
      this.bolla.scale.setScalar(1.56);
      this.bonbon.radice.position.copy(p).y -= 1.2;
      this.bonbon.radice.rotation.y = Math.sin(this.tempo * 1.4) * 0.5;
      fiocchi.forEach(({ f, da: d }, i) => {
        const a = this.tempo * 1.6 + (i * Math.PI * 2) / 3;
        const orbita = new Vector3(Math.cos(a) * 2.4, Math.sin(a) * 1.1, Math.sin(a) * 2.4).add(p);
        f.position.lerpVectors(d, orbita, morbida(Math.min(1, k * 4)));
      });
      if (Math.random() < 0.5)
        this.scintille.esplodi(p, 2, { forza: 0.8, peso: 0.4, grandezza: 0.22 });
    });

    // la bolla scoppia e Bonbon atterra
    this.musica.pop();
    this.scintille.esplodi(this.bolla.position, 110, { forza: 4, tinta: 0 });
    this.bolla.visible = false;
    const quota = this.bonbon.radice.position.y;
    await this.anima(
      0.35,
      k => (this.bonbon.radice.position.y = quota * (1 - k)),
      k => k * k
    );
    this.bonbon.radice.rotation.y = 0.35;
    this.musica.rimbalzo();
    void this.anima(0.7, k => (this.bonbon.corpo.scale.y = 0.65 + 0.35 * k), elastica);

    // i fiocchi raccolti vanno a posarsi sull'albero
    await Promise.all(
      fiocchi.map(({ f }, i) => {
        const y = 3.4 + i * 2;
        const x = [-1.3, 1.2, -0.2][i];
        const r = raggioAlbero(y) * 1.12;
        const a = new Vector3(x, y, -100 + Math.sqrt(Math.max(0.1, r * r - x * x)) + 0.25);
        const inizio = f.position.clone();
        const scala = f.scale.x;
        const giro = f.rotation.y;
        return this.anima(1.2 + i * 0.35, k => {
          f.position.lerpVectors(inizio, a, k);
          f.scale.setScalar(scala + (0.85 - scala) * k);
          f.rotation.y = giro * (1 - k);
        }).then(() => this.musica.rimbalzo(0.12));
      })
    );
    this.inVolo = false;
    this.ridimensiona();
  }

  ripartiBolla(): void {
    this.bolla.position.copy(this.bonbon.radice.position).y += 1.2;
    this.bolla.scale.setScalar(1.56);
    this.bolla.visible = true;
  }
}
