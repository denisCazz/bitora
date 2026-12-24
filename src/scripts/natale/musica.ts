// Musica ed effetti sonori sintetizzati con Web Audio: nessun file da scaricare.
// Le melodie sono canti tradizionali di pubblico dominio, solo strumentali.

type Nota = [nota: string, battiti: number];
interface Brano {
  bpm: number;
  metro: 3 | 4;
  melodia: Nota[];
  accordi: Nota[];
  sonagli: boolean;
}

export type NomeBrano = 'slitta' | 'valzer' | 'notte' | 'festa';

const leggi = (testo: string): Nota[] =>
  testo
    .trim()
    .split(/\s+/)
    .map(pezzo => {
      const [nota, battiti] = pezzo.split(':');
      return [nota, Number(battiti ?? 1)];
    });

const BRANI: Record<NomeBrano, Brano> = {
  // Jingle Bells (J. Pierpont, 1857)
  slitta: {
    bpm: 150,
    metro: 4,
    sonagli: true,
    melodia: leggi(`
      E5 E5 E5:2 E5 E5 E5:2 E5 G5 C5:1.5 D5:.5 E5:4
      F5 F5 F5:1.5 F5:.5 F5 E5 E5 E5:.5 E5:.5 E5 D5 D5 E5 D5:2 G5:2
      E5 E5 E5:2 E5 E5 E5:2 E5 G5 C5:1.5 D5:.5 E5:4
      F5 F5 F5:1.5 F5:.5 F5 E5 E5 E5:.5 E5:.5 G5 G5 F5 D5 C5:4`),
    accordi: leggi('C:4 C:4 C:4 C:4 F:4 C:4 D:4 G:4 C:4 C:4 C:4 C:4 F:4 C:4 G:4 C:4'),
  },
  // We Wish You a Merry Christmas (tradizionale inglese)
  valzer: {
    bpm: 138,
    metro: 3,
    sonagli: false,
    melodia: leggi(`
      -:2 G4 C5 C5:.5 D5:.5 C5:.5 B4:.5 A4 A4 A4 D5 D5:.5 E5:.5 D5:.5 C5:.5 B4 G4 G4
      E5 E5:.5 F5:.5 E5:.5 D5:.5 C5 A4 G4:.5 G4:.5 A4 D5 B4 C5:2 G4
      C5 C5 C5 B4:2 B4 C5 B4 A4 G4:2 D5 E5 D5 C5 G5 G4 G4:.5 G4:.5 A4 D5 B4 C5:3`),
    accordi: leggi('C:3 C:3 F:3 D:3 G:3 E:3 Am:3 G:3 C:3 C:3 G:3 Am:3 G:3 C:3 G:3 G:3 C:3'),
  },
  // Stille Nacht (F. X. Gruber, 1818)
  notte: {
    bpm: 84,
    metro: 3,
    sonagli: false,
    melodia: leggi(`
      G4:1.5 A4:.5 G4 E4:3 G4:1.5 A4:.5 G4 E4:3 D5:2 D5 B4:3 C5:2 C5 G4:3
      A4:2 A4 C5:1.5 B4:.5 A4 G4:1.5 A4:.5 G4 E4:3
      A4:2 A4 C5:1.5 B4:.5 A4 G4:1.5 A4:.5 G4 E4:3
      D5:2 D5 F5:1.5 D5:.5 B4 C5:3 E5:3 C5 G4 E4 G4:1.5 F4:.5 D4 C4:6`),
    accordi: leggi(
      'C:3 C:3 C:3 C:3 G:3 G:3 C:3 C:3 F:3 F:3 C:3 C:3 F:3 F:3 C:3 C:3 G:3 G:3 C:3 C:3 C:3 G:3 C:6'
    ),
  },
  // Deck the Halls (Nos Galan, tradizionale gallese)
  festa: {
    bpm: 152,
    metro: 4,
    sonagli: true,
    melodia: leggi(`
      G5:1.5 F5:.5 E5 D5 C5 D5 E5 C5 D5:.5 E5:.5 F5:.5 D5:.5 E5:1.5 D5:.5 C5 B4 C5:2
      G5:1.5 F5:.5 E5 D5 C5 D5 E5 C5 D5:.5 E5:.5 F5:.5 D5:.5 E5:1.5 D5:.5 C5 B4 C5:2
      D5:1.5 E5:.5 F5 D5 E5:1.5 F5:.5 G5 D5 E5:.5 F#5:.5 G5 A5:.5 B5:.5 C6 B5 A5 G5:2
      G5:1.5 F5:.5 E5 D5 C5 D5 E5 C5 A5:.5 A5:.5 A5:.5 A5:.5 G5:1.5 F5:.5 E5 D5 C5:2`),
    accordi: leggi(`
      C:4 C:4 G:2 C:2 G:2 C:2 C:4 C:4 G:2 C:2 G:2 C:2
      G:4 C:4 C:2 Am:2 D:2 G:2 C:4 C:4 F:2 C:2 G:2 C:2`),
  },
};

const ACCORDI: Record<string, number[]> = {
  C: [48, 60, 64, 67],
  D: [50, 60, 62, 66],
  E: [52, 59, 62, 68],
  F: [41, 57, 60, 65],
  G: [43, 59, 62, 65],
  Am: [45, 60, 64, 69],
};

const SEMITONI: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function midi(nota: string): number {
  const diesis = nota[1] === '#' ? 1 : 0;
  return SEMITONI[nota[0]] + diesis + 12 * (Number(nota.at(-1)) + 1);
}

const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);

export class Musica {
  private ctx: AudioContext | null = null;
  private uscita!: GainNode;
  private canale!: GainNode;
  private riverbero!: ConvolverNode;
  private rumore!: AudioBuffer;
  private timer = 0;
  private brano: NomeBrano | null = null;
  private eventi: { quando: number; suona: (t: number) => void }[] = [];
  private durata = 0;
  private inizio = 0;
  private indice = 0;
  attiva = true;

  /** Va chiamato dentro un tocco dell'utente, altrimenti il browser blocca l'audio. */
  avvia(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    const ctx = new AudioContext();
    this.ctx = ctx;
    void ctx.resume();

    const compressore = ctx.createDynamicsCompressor();
    compressore.connect(ctx.destination);
    this.uscita = ctx.createGain();
    this.uscita.gain.value = this.attiva ? 0.8 : 0;
    this.uscita.connect(compressore);

    const lunghezza = ctx.sampleRate * 2.4;
    const impulso = ctx.createBuffer(2, lunghezza, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const dati = impulso.getChannelData(c);
      for (let i = 0; i < lunghezza; i++)
        dati[i] = (Math.random() * 2 - 1) * (1 - i / lunghezza) ** 3;
    }
    this.riverbero = ctx.createConvolver();
    this.riverbero.buffer = impulso;
    const ritorno = ctx.createGain();
    ritorno.gain.value = 0.45;
    this.riverbero.connect(ritorno).connect(this.uscita);

    this.rumore = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const r = this.rumore.getChannelData(0);
    for (let i = 0; i < r.length; i++) r[i] = Math.random() * 2 - 1;

    this.canale = this.nuovoCanale();
  }

  private nuovoCanale(): GainNode {
    const g = this.ctx!.createGain();
    g.connect(this.uscita);
    g.connect(this.riverbero);
    return g;
  }

  imposta(attiva: boolean): void {
    this.attiva = attiva;
    if (this.ctx) this.uscita.gain.setTargetAtTime(attiva ? 0.8 : 0, this.ctx.currentTime, 0.15);
  }

  sospendi(): void {
    void this.ctx?.suspend();
  }

  riprendi(): void {
    void this.ctx?.resume();
  }

  suona(nome: NomeBrano): void {
    if (!this.ctx || this.brano === nome) return;
    this.ferma(0.5);
    this.brano = nome;
    this.canale = this.nuovoCanale();
    this.prepara(BRANI[nome]);
    this.inizio = this.ctx.currentTime + 0.5;
    this.indice = 0;
    this.timer = window.setInterval(() => this.pianifica(), 80);
  }

  ferma(secondi = 1.5): void {
    clearInterval(this.timer);
    this.brano = null;
    if (!this.ctx) return;
    const vecchio = this.canale;
    vecchio.gain.setTargetAtTime(0, this.ctx.currentTime, secondi / 3);
    window.setTimeout(() => vecchio.disconnect(), secondi * 1000 + 600);
  }

  private pianifica(): void {
    const adesso = this.ctx!.currentTime;
    for (;;) {
      const e = this.eventi[this.indice];
      const t = this.inizio + e.quando;
      if (t > adesso + 0.3) return;
      if (t > adesso - 0.05) e.suona(Math.max(t, adesso));
      if (++this.indice === this.eventi.length) {
        this.indice = 0;
        this.inizio += this.durata;
      }
    }
  }

  private prepara(b: Brano): void {
    const passo = 60 / b.bpm;
    this.eventi = [];
    const metti = (battito: number, suona: (t: number) => void) =>
      this.eventi.push({ quando: battito * passo, suona });

    let battito = 0;
    for (const [nota, lung] of b.melodia) {
      if (nota !== '-') {
        const n = midi(nota);
        metti(battito, t => {
          this.carillon(n + 12, t, 0.15);
          this.carillon(n, t, 0.09);
        });
      }
      battito += lung;
    }
    this.durata = battito * passo;

    battito = 0;
    for (const [nome, lung] of b.accordi) {
      const [basso, ...voci] = ACCORDI[nome];
      metti(battito, t => {
        this.tappeto(voci, t, lung * passo);
        this.carillon(basso, t, 0.13);
      });
      for (let i = 1; i < lung; i++) {
        const voce = voci[i % voci.length];
        metti(battito + i, t => this.carillon(voce, t, 0.05));
      }
      battito += lung;
    }
    if (b.sonagli)
      for (let i = 0; i < battito; i++) metti(i, t => this.sonaglio(t, i % 2 ? 0.025 : 0.05));
    this.eventi.sort((x, y) => x.quando - y.quando);
  }

  private voce(freq: number, t: number, vol: number, coda: number, dove: AudioNode): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + coda);
    o.connect(g).connect(dove);
    o.start(t);
    o.stop(t + coda + 0.02);
  }

  private carillon(n: number, t: number, vol: number, dove: AudioNode = this.canale): void {
    const f = hz(n);
    this.voce(f, t, vol, 1.5, dove);
    this.voce(f * 3.01, t, vol * 0.22, 0.5, dove);
    this.voce(f * 5.4, t, vol * 0.08, 0.15, dove);
  }

  private tappeto(note: number[], t: number, lung: number): void {
    const ctx = this.ctx!;
    const filtro = ctx.createBiquadFilter();
    filtro.type = 'lowpass';
    filtro.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.022, t + 0.25);
    g.gain.setValueAtTime(0.022, t + Math.max(0.26, lung - 0.1));
    g.gain.linearRampToValueAtTime(0, t + lung + 0.35);
    filtro.connect(g).connect(this.canale);
    for (const n of note)
      for (const stonatura of [-6, 6]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = hz(n);
        o.detune.value = stonatura;
        o.connect(filtro);
        o.start(t);
        o.stop(t + lung + 0.4);
      }
  }

  private fruscio(
    t: number,
    vol: number,
    durata: number,
    tipo: BiquadFilterType,
    da: number,
    a: number,
    dove: AudioNode
  ): void {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.rumore;
    s.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = tipo;
    f.frequency.setValueAtTime(da, t);
    f.frequency.exponentialRampToValueAtTime(a, t + durata);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + durata * 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, t + durata);
    s.connect(f).connect(g).connect(dove);
    s.start(t);
    s.stop(t + durata + 0.02);
  }

  private sonaglio(t: number, vol: number): void {
    this.fruscio(t, vol, 0.11, 'highpass', 7500, 8500, this.canale);
  }

  // ---- effetti ----
  private effetto(fn: (t: number, dove: AudioNode) => void): void {
    if (!this.ctx) return;
    const g = this.ctx.createGain();
    g.connect(this.uscita);
    g.connect(this.riverbero);
    fn(this.ctx.currentTime + 0.01, g);
    window.setTimeout(() => g.disconnect(), 6000);
  }

  manopola(): void {
    this.effetto((t, d) => {
      for (let i = 0; i < 8; i++) this.fruscio(t + i * 0.09, 0.16, 0.04, 'bandpass', 2200, 1500, d);
    });
  }

  rimbalzo(vol = 0.2): void {
    this.effetto((t, d) => this.voce(520, t, vol, 0.12, d));
  }

  pop(): void {
    this.effetto((t, d) => {
      this.fruscio(t, 0.3, 0.09, 'bandpass', 900, 3000, d);
      [84, 88, 91, 96].forEach((n, i) => this.carillon(n, t + 0.05 + i * 0.07, 0.1, d));
    });
  }

  scintille(): void {
    this.effetto((t, d) => {
      [72, 76, 79, 84, 88, 91, 96, 100].forEach((n, i) => this.carillon(n, t + i * 0.06, 0.08, d));
    });
  }

  volo(): void {
    this.effetto((t, d) => this.fruscio(t, 0.12, 3, 'bandpass', 300, 1600, d));
  }

  luce(quota: number): void {
    const scala = [60, 62, 64, 67, 69];
    const i = Math.floor(quota * 14);
    this.effetto((t, d) => this.carillon(scala[i % 5] + 12 * Math.floor(i / 5) + 12, t, 0.12, d));
  }

  fuoco(): void {
    this.effetto((t, d) => {
      this.fruscio(t, 0.22, 0.9, 'lowpass', 700, 80, d);
      this.fruscio(t + 0.15, 0.03, 0.8, 'highpass', 5000, 8000, d);
    });
  }
}
