import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Points,
  ShaderMaterial,
  Vector3,
} from 'three';
import { ALTEZZA_ALBERO, COLORI, raggioAlbero } from './modelli';

const FRAMMENTO = /* glsl */ `
  varying vec3 vColore;
  varying float vAlfa;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = smoothstep(1.0, 0.0, d);
    gl_FragColor = vec4(vColore, a * a * vAlfa);
    #include <colorspace_fragment>
  }`;

/** Neve che avvolge sempre la camera: il volume si ripete seguendola. */
export function creaNeve(quante: number) {
  const g = new BufferGeometry();
  const pos = new Float32Array(quante * 3);
  for (let i = 0; i < pos.length; i++) pos[i] = Math.random();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  const m = new ShaderMaterial({
    uniforms: { uT: { value: 0 }, uCam: { value: new Vector3() }, uPx: { value: 1 } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uT; uniform vec3 uCam; uniform float uPx;
      varying vec3 vColore; varying float vAlfa;
      void main() {
        vec3 box = vec3(34.0, 22.0, 34.0);
        vec3 p = position * box;
        p.y -= uT * (0.7 + fract(position.x * 17.0) * 0.8);
        p.x += sin(uT * 0.6 + position.z * 40.0) * 0.6;
        p = mod(p - uCam, box) - box * 0.5 + uCam;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = min(26.0, uPx * (0.06 + 0.07 * fract(position.y * 31.0)) / max(0.5, -mv.z));
        vColore = mix(vec3(1.0), vec3(1.0, 0.72, 0.84), step(0.6, fract(position.z * 13.0)));
        vAlfa = 0.85 * smoothstep(1.0, 4.0, -mv.z) * smoothstep(17.0, 11.0, -mv.z);
      }`,
    fragmentShader: FRAMMENTO,
  });
  const punti = new Points(g, m);
  punti.frustumCulled = false;
  return { punti, uniformi: m.uniforms };
}

/** Lucine a spirale: si accendono dal basso verso l'alto con uAcceso (0..1). */
export function creaLucine(quante = 420) {
  const g = new BufferGeometry();
  const pos = new Float32Array(quante * 3);
  const col = new Float32Array(quante * 3);
  const quota = new Float32Array(quante);
  const tinte = ['#ffd27a', '#ff8fbd', '#fff2d6', '#a9f0dc'].map(c => new Color(c));
  for (let i = 0; i < quante; i++) {
    const q = 1 - Math.sqrt(1 - i / quante);
    const y = 1.3 + q * (ALTEZZA_ALBERO - 1.6);
    const a = q * Math.PI * 2 * 9;
    const r = raggioAlbero(y) * 1.06 + 0.08;
    pos.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
    tinte[i % 4].toArray(col, i * 3);
    quota[i] = q;
  }
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('aCol', new BufferAttribute(col, 3));
  g.setAttribute('aQuota', new BufferAttribute(quota, 1));
  const m = new ShaderMaterial({
    uniforms: { uT: { value: 0 }, uAcceso: { value: 0 }, uPx: { value: 1 } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uT; uniform float uAcceso; uniform float uPx;
      attribute vec3 aCol; attribute float aQuota;
      varying vec3 vColore; varying float vAlfa;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float on = step(aQuota, uAcceso - 0.001);
        float vivo = 0.75 + 0.25 * sin(uT * 3.0 + aQuota * 300.0);
        gl_PointSize = uPx * mix(0.12, 0.62 * vivo, on) / -mv.z;
        vColore = aCol;
        vAlfa = mix(0.25, 1.0, on);
      }`,
    fragmentShader: FRAMMENTO,
  });
  return { punti: new Points(g, m), uniformi: m.uniforms };
}

const VIVACI = [COLORI.rosa, COLORI.oro, COLORI.menta, '#ffffff', '#b9a8ff', COLORI.albicocca].map(
  c => new Color(c)
);

/** Serbatoio unico per scintille, coriandoli e fuochi d'artificio. */
export class Scintille {
  readonly punti: Points;
  readonly uniformi: ShaderMaterial['uniforms'];
  private pos: Float32Array;
  private vel: Float32Array;
  private vita: Float32Array;
  private durata: Float32Array;
  private peso: Float32Array;
  private col: Float32Array;
  private alfa: Float32Array;
  private prossima = 0;

  constructor(private n = 1400) {
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3);
    this.vita = new Float32Array(n);
    this.durata = new Float32Array(n).fill(1);
    this.peso = new Float32Array(n);
    this.alfa = new Float32Array(n * 2);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.pos, 3));
    g.setAttribute('aCol', new BufferAttribute(this.col, 3));
    g.setAttribute('aStato', new BufferAttribute(this.alfa, 2));
    const m = new ShaderMaterial({
      uniforms: { uPx: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uPx; attribute vec3 aCol; attribute vec2 aStato;
        varying vec3 vColore; varying float vAlfa;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = uPx * aStato.y / max(0.5, -mv.z);
          vColore = aCol; vAlfa = aStato.x;
        }`,
      fragmentShader: FRAMMENTO,
    });
    this.uniformi = m.uniforms;
    this.punti = new Points(g, m);
    this.punti.frustumCulled = false;
  }

  esplodi(
    centro: Vector3,
    quante: number,
    { forza = 3, durata = 1.4, peso = 2.5, grandezza = 0.28, tinta = -1, su = 0 } = {}
  ): void {
    for (let k = 0; k < quante; k++) {
      const i = this.prossima;
      this.prossima = (i + 1) % this.n;
      const z = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      const v = forza * (0.45 + Math.random() * 0.55);
      centro.toArray(this.pos, i * 3);
      this.vel.set([Math.cos(a) * r * v, z * v + su, Math.sin(a) * r * v], i * 3);
      const c = VIVACI[tinta < 0 ? Math.floor(Math.random() * VIVACI.length) : tinta];
      c.toArray(this.col, i * 3);
      this.durata[i] = this.vita[i] = durata * (0.6 + Math.random() * 0.4);
      this.peso[i] = peso;
      this.alfa[i * 2 + 1] = grandezza * (0.6 + Math.random() * 0.8);
    }
  }

  aggiorna(dt: number): void {
    const freno = Math.exp(-dt * 1.3);
    for (let i = 0; i < this.n; i++) {
      if (this.vita[i] <= 0) continue;
      this.vita[i] -= dt;
      const j = i * 3;
      this.vel[j + 1] -= this.peso[i] * dt;
      for (let k = j; k < j + 3; k++) {
        this.vel[k] *= freno;
        this.pos[k] += this.vel[k] * dt;
      }
      this.alfa[i * 2] = Math.max(0, this.vita[i] / this.durata[i]);
    }
    for (const nome of ['position', 'aCol', 'aStato'])
      this.punti.geometry.attributes[nome].needsUpdate = true;
  }
}
