import type { Acconciatura } from './modelli';
import { Musica } from './musica';
import { Mondo, PRINCIPESSE, type Bersaglio } from './scena';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const AUGURI = [
  'Etciù! Che ogni tua giornata finisca in una risata così forte da perdere il cappello.',
  'Che dopo ogni capitombolo ci sia sempre qualcuno pronto a rialzarti.',
  'Che i tuoi sogni siano come questa bolla: enormi, leggeri e un po’ matti.',
];

const NOMI: Record<Acconciatura, string> = {
  meringa: 'Meringa',
  mirtilla: 'Mirtilla',
  cannella: 'Cannella',
};
const REGALI: Record<Acconciatura, string> = {
  meringa: 'Meringa ti regala il fiocco della dolcezza, quella che lasci dove passi.',
  mirtilla: 'Mirtilla ti regala il fiocco del coraggio, per le notti senza stelle.',
  cannella: 'Cannella ti regala il fiocco della luce, perché tu non smetta di brillare.',
};

export function inizia(): void {
  const corpo = document.body;
  const video = $<HTMLVideoElement>('video');
  const titolo = $('titolo');
  const testo = $('testo');
  const azioni = $('azioni');
  const audio = $<HTMLButtonElement>('audio');
  const salta = $<HTMLButtonElement>('salta');
  const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const musica = new Musica();

  let mondo: Mondo | null = null;
  let suTocco: ((b: Bersaglio) => void) | null = null;
  let finito = false;

  function racconta(t: string, p: string): void {
    titolo.textContent = t;
    testo.textContent = p;
    $('racconto').animate(
      [
        { opacity: 0, transform: 'translateY(10px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: calmo ? 0 : 600, easing: 'ease-out' }
    );
  }

  function pulsante(nome: string, azione?: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'bottone';
    b.textContent = nome;
    if (azione) b.addEventListener('click', azione);
    azioni.append(b);
    return b;
  }

  function riproduci(): void {
    // L'errore puo' essere avvenuto prima che lo script fosse in ascolto.
    if (video.error) video.load();
    video.play().catch((e: DOMException) => {
      if (e.name === 'NotAllowedError') $('parti').hidden = false;
    });
  }

  async function spiegaErrore(): Promise<void> {
    const r = await fetch(video.src, { method: 'HEAD' }).catch(() => null);
    $('video-errore').textContent = !r
      ? 'Il video non si è caricato: controlla la connessione e ricarica la pagina.'
      : r.status === 404
        ? 'Il video non è ancora stato caricato sul server.'
        : r.status === 403
          ? 'L’accesso è scaduto: ricarica la pagina e riscrivi la parola magica.'
          : 'Questo telefono non riesce a leggere il formato del video.';
    $('video-errore').hidden = false;
  }

  function mostraVideo(): void {
    if (finito) return;
    finito = true;
    suTocco = null;
    musica.ferma(1);
    corpo.dataset.fase = 'video';
    $('teatro').hidden = false;
    riproduci();
    video.focus();
    window.setTimeout(() => finito && mondo?.pausa(), 1500);
  }

  video.addEventListener('error', () => void spiegaErrore());
  video.addEventListener('playing', () => {
    $('parti').hidden = true;
    $('video-errore').hidden = true;
  });
  $('parti').addEventListener('click', riproduci);
  video.addEventListener('ended', () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    $('saluto').hidden = false;
    musica.suona('festa');
    mondo?.avvia();
  });
  $('rivedi').addEventListener('click', () => {
    $('saluto').hidden = true;
    musica.ferma(0.6);
    video.currentTime = 0;
    riproduci();
  });
  $('ricomincia').addEventListener('click', () => location.reload());
  salta.addEventListener('click', mostraVideo);

  try {
    mondo = new Mondo($<HTMLCanvasElement>('scena'), musica, calmo);
  } catch {
    // Niente WebGL: il regalo si apre comunque.
    $('entra').addEventListener('click', mostraVideo);
    return;
  }
  const m = mondo;
  m.avvia();

  audio.addEventListener('click', () => {
    musica.imposta(!musica.attiva);
    audio.setAttribute('aria-pressed', String(musica.attiva));
    audio.textContent = musica.attiva ? 'Musica: sì' : 'Musica: no';
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) musica.sospendi();
    else musica.riprendi();
  });
  $('scena').addEventListener('click', e => {
    const b = m.colpito(e.clientX, e.clientY);
    if (b) suTocco?.(b);
  });
  $('scena').addEventListener('pointermove', e => {
    $('scena').style.cursor = suTocco && m.colpito(e.clientX, e.clientY) ? 'pointer' : '';
  });

  // Durante i voli i pulsanti spariscono, cosi' nessun tocco si accavalla.
  async function viaggia(verso: 'castello' | 'albero' | 'dono', frase: string): Promise<void> {
    suTocco = null;
    azioni.replaceChildren();
    racconta('', frase);
    if (verso === 'albero') m.ripartiBolla();
    await m.vola(verso);
  }

  function villaggio(): void {
    musica.suona('slitta');
    racconta(
      'Lui è Bonbon',
      'È il cerbiatto più pasticcione del villaggio e doveva portarti un regalo. Toccalo e guarda che combina.'
    );
    let gag = 0;
    let occupato = false;
    const b = pulsante('Tocca Bonbon', () => void prossima());
    suTocco = chi => {
      if (chi === 'bonbon') void prossima();
    };
    async function prossima(): Promise<void> {
      if (occupato || gag > 2) return;
      occupato = b.disabled = true;
      const quale = gag++;
      if (quale === 0) await m.starnuto();
      else if (quale === 1) await m.capitombolo();
      else await m.gonfiaBolla();
      if (finito) return;
      racconta(['Etciù!', 'Ops!', 'Bolla gigante!'][quale], AUGURI[quale]);
      occupato = b.disabled = false;
      if (gag < 3) {
        b.textContent = 'Ancora!';
        return;
      }
      suTocco = null;
      azioni.replaceChildren();
      pulsante('Vola con Bonbon', () => void castello());
    }
  }

  async function castello(): Promise<void> {
    await viaggia('castello', 'Tieniti forte, si vola sopra il villaggio…');
    if (finito) return;
    musica.suona('valzer');
    racconta(
      'Il ballo delle principesse',
      'Meringa, Mirtilla e Cannella hanno un fiocco rosa per te. Toccale una alla volta.'
    );
    const presi = new Set<Acconciatura>();
    let arrivati = 0;
    const bottoni = new Map(PRINCIPESSE.map(n => [n, pulsante(NOMI[n], () => void prendi(n))]));
    suTocco = chi => {
      if (PRINCIPESSE.includes(chi as Acconciatura)) void prendi(chi as Acconciatura);
    };
    async function prendi(n: Acconciatura): Promise<void> {
      if (presi.has(n)) return;
      presi.add(n);
      bottoni.get(n)!.disabled = true;
      racconta(`Fiocco ${presi.size} di 3`, REGALI[n]);
      await m.prendiFiocco(n);
      if (++arrivati < 3 || finito) return;
      suTocco = null;
      azioni.replaceChildren();
      pulsante('Porta i fiocchi all’albero', () => void albero());
    }
  }

  async function albero(): Promise<void> {
    await viaggia('albero', 'Oltre le torri, dove la neve non ha ancora impronte…');
    if (finito) return;
    musica.suona('notte');
    racconta(
      'L’albero aspettava te',
      'I tuoi fiocchi sono al loro posto. Manca solo la luce: tieni premuto e accendilo.'
    );
    const b = pulsante('Tieni premuto');
    b.classList.add('carica');
    let quota = 0;
    let premuto = false;
    let ultimo = performance.now();
    let gradino = 0;
    const giu = () => (premuto = true);
    const su = () => (premuto = false);
    const tasto = (e: KeyboardEvent) => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      e.preventDefault();
      premuto = e.type === 'keydown';
    };
    b.addEventListener('pointerdown', giu);
    b.addEventListener('contextmenu', e => e.preventDefault());
    b.addEventListener('keydown', tasto);
    b.addEventListener('keyup', tasto);
    b.addEventListener('blur', su);
    // tecnologie assistive: un clic sintetico (senza pressione) accende tutto
    b.addEventListener('click', e => {
      if (e.detail === 0) quota = 1;
    });
    addEventListener('pointerup', su);
    addEventListener('pointercancel', su);
    $('scena').addEventListener('pointerdown', giu);

    const giro = (ora: number) => {
      if (finito) return;
      const dt = Math.min(0.25, (ora - ultimo) / 1000);
      ultimo = ora;
      if (premuto) quota = Math.min(1, quota + dt / 3.6);
      m.accendi(quota);
      b.style.setProperty('--carica', String(quota));
      if (Math.floor(quota * 14) > gradino) {
        gradino = Math.floor(quota * 14);
        musica.luce(quota);
      }
      if (quota < 1) {
        requestAnimationFrame(giro);
        return;
      }
      removeEventListener('pointerup', su);
      removeEventListener('pointercancel', su);
      $('scena').removeEventListener('pointerdown', giu);
      azioni.replaceChildren();
      racconta('Guarda che luce', 'Da qui si vede da ogni finestra del villaggio.');
      void m.stellaAccesa().then(() => {
        if (!finito) pulsante('C’è ancora qualcosa', () => void dono());
      });
    };
    requestAnimationFrame(giro);
  }

  async function dono(): Promise<void> {
    await viaggia('dono', 'Lì sotto, tra la neve…');
    if (finito) return;
    musica.suona('festa');
    racconta(
      'Per Desy',
      'Ecco il regalo che Bonbon doveva portarti. Il fiocco rosa puoi scioglierlo solo tu.'
    );
    let aperto = false;
    const apri = async () => {
      if (aperto) return;
      aperto = true;
      suTocco = null;
      azioni.replaceChildren();
      racconta('', '');
      // Safari concede l'avvio solo dentro un tocco: lo sblocchiamo qui, il video
      // parte davvero dopo l'animazione.
      if (video.error) video.load();
      void video.play().catch(() => undefined);
      video.pause();
      await m.apriDono();
      mostraVideo();
    };
    pulsante('Apri il regalo', () => void apri());
    suTocco = chi => {
      if (chi === 'dono') void apri();
    };
  }

  $('entra').addEventListener('click', () => {
    musica.avvia();
    corpo.dataset.fase = 'viaggio';
    $('soglia').inert = true;
    villaggio();
  });
}
