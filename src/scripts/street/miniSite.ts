/** Bozza del sito dell'attività, disegnata su canvas: nome vero, testi per settore. */
import type { SectorId } from '../../lib/studio/catalog';

interface Look {
  title: string;
  action: string;
  menu: string[];
  bg: string;
  ink: string;
  accent: string;
}
export const SITE_LOOK: Record<SectorId, Look> = {
  ristorazione: {
    title: 'Stasera si mangia bene.',
    action: 'Prenota un tavolo',
    menu: ['Menu', 'Asporto', 'Dove siamo'],
    bg: '#fff4e0',
    ink: '#3a1408',
    accent: '#cc2d18',
  },
  negozio: {
    title: 'I nuovi arrivi, anche da casa.',
    action: 'Entra nel negozio',
    menu: ['Novità', 'Catalogo', 'Orari'],
    bg: '#eef1fb',
    ink: '#1c2350',
    accent: '#3f51c4',
  },
  b2b: {
    title: 'Il catalogo per chi rivende.',
    action: 'Entra e ordina',
    menu: ['Catalogo', 'Listini', 'Agenti'],
    bg: '#e9f0f4',
    ink: '#10303f',
    accent: '#1f6f8b',
  },
  tecnici: {
    title: 'Un guasto? Arriviamo noi.',
    action: 'Chiedi un intervento',
    menu: ['Servizi', 'Zone', 'Contatti'],
    bg: '#eaf4ec',
    ink: '#0f3d28',
    accent: '#17633d',
  },
  professionista: {
    title: 'Le risposte che cercavi, chiare.',
    action: 'Prendi appuntamento',
    menu: ['Studio', 'Servizi', 'Contatti'],
    bg: '#f3f1ee',
    ink: '#2a2724',
    accent: '#7a4b2a',
  },
  ospitalita: {
    title: 'Fermati qualche giorno.',
    action: 'Prenota la camera',
    menu: ['Camere', 'Colazione', 'Dintorni'],
    bg: '#e8f3ea',
    ink: '#17402a',
    accent: '#2f7d4c',
  },
  altro: {
    title: 'Ti trovano. E ti chiamano.',
    action: 'Contattaci',
    menu: ['Chi siamo', 'Servizi', 'Contatti'],
    bg: '#fff8dd',
    ink: '#10291c',
    accent: '#cc2d18',
  },
};

export const FONT = '"Archivo Variable", "Archivo", "Arial Narrow", sans-serif';

/** Riduce il corpo finché il testo ci sta. */
export function fitText(
  g: CanvasRenderingContext2D,
  text: string,
  max: number,
  size: number,
  min: number,
  weight = 800
): number {
  let s = size;
  do g.font = `${weight} condensed ${s}px ${FONT}`;
  while (g.measureText(text).width > max && (s -= 2) > min);
  return s;
}

function wrap(g: CanvasRenderingContext2D, text: string, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && g.measureText(next).width > max) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  return [...lines, line];
}

export function drawSite(canvas: HTMLCanvasElement, name: string, sector: SectorId = 'altro') {
  const w = (canvas.width = 1200);
  const h = (canvas.height = 750);
  const g = canvas.getContext('2d')!;
  const l = SITE_LOOK[sector];
  g.fillStyle = l.bg;
  g.fillRect(0, 0, w, h);
  g.textBaseline = 'middle';
  // Testata
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, 96);
  g.fillStyle = l.ink;
  fitText(g, name, 520, 50, 24);
  g.fillText(name, 56, 50);
  g.font = `600 27px ${FONT}`;
  g.textAlign = 'right';
  let x = w - 56;
  [...l.menu].reverse().forEach(m => {
    g.fillText(m, x, 50);
    x -= g.measureText(m).width + 38;
  });
  g.textAlign = 'left';
  // Titolo e pulsante
  g.font = `800 condensed 104px ${FONT}`;
  const lines = wrap(g, l.title, 610);
  lines.forEach((t, i) => g.fillText(t, 56, 226 + i * 88));
  const by = 226 + lines.length * 88;
  g.font = `700 32px ${FONT}`;
  const bw = g.measureText(l.action).width + 72;
  g.fillStyle = l.accent;
  g.beginPath();
  g.roundRect(56, by, bw, 78, 10);
  g.fill();
  g.fillStyle = '#fff';
  g.fillText(l.action, 92, by + 41);
  // Immagine: una vetrina stilizzata nei colori del settore
  g.save();
  g.beginPath();
  g.roundRect(724, 150, 420, 440, 14);
  g.clip();
  g.fillStyle = l.accent;
  g.fillRect(724, 150, 420, 440);
  g.fillStyle = '#ffc61a';
  g.beginPath();
  g.arc(1040, 264, 62, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = l.ink;
  g.beginPath();
  g.ellipse(850, 640, 300, 220, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = l.bg;
  g.globalAlpha = 0.9;
  g.beginPath();
  g.ellipse(1130, 660, 270, 170, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
  // Tre riquadri che continuano sotto la piega
  g.fillStyle = '#fff';
  for (let i = 0; i < 3; i++) {
    g.beginPath();
    g.roundRect(56 + i * 370, 650, 348, 160, 12);
    g.fill();
  }
}
