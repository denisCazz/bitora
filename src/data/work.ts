import { getPublicCaseStudies, type CaseStudy } from './caseStudies';

export type WorkKind = 'siti' | 'ecommerce' | 'software' | 'app' | 'nfc';

export const workKindLabels: Record<WorkKind, string> = {
  siti: 'Siti web',
  ecommerce: 'E-commerce',
  software: 'Gestionali',
  app: 'App',
  nfc: 'NFC',
};

interface WorkMeta {
  shot?: string;
  mock?: 'dashboard' | 'phone' | 'access';
  og?: string;
  kinds: WorkKind[];
  /** Cosa abbiamo fatto e per chi, in una riga: è il titolo del caso. */
  headline?: string;
  /** Voci di menu del gestionale, per l'illustrazione. */
  modules?: string[];
}

const meta: Record<string, WorkMeta> = {
  shopnfc: {
    shot: '/work/shopnfc.webp',
    og: '/og/shopnfc.jpg',
    kinds: ['ecommerce', 'nfc'],
    headline: 'Un negozio online di tessere e tag NFC, per privati e rivenditori',
  },
  ricambixstufe: {
    shot: '/work/ricambixstufe.webp',
    kinds: ['ecommerce'],
    headline: 'Un e-commerce per trovare il ricambio giusto della stufa',
  },
  'accessi-aziendali-franchina': {
    mock: 'access',
    og: '/og/accessi-aziendali-franchina.jpg',
    kinds: ['app', 'software'],
    headline: 'Le sbarre di un’azienda agricola si aprono dal telefono',
  },
  'garavella-7-gestionale': {
    mock: 'dashboard',
    modules: ['Magazzino', 'Menu', 'Promozioni', 'Cassa', 'Presenze'],
    kinds: ['software'],
    headline: 'Magazzino, menu, cassa e presenze di un bar in un solo gestionale',
  },
  'garavella-7': {
    shot: '/work/garavella-7.webp',
    kinds: ['siti'],
    headline: 'Il sito di un bar con il menu che si aggiorna da solo',
  },
  'mistral-gestionale': {
    mock: 'dashboard',
    kinds: ['software'],
    headline: 'Il gestionale di un’azienda di impianti, con i preventivi preparati dall’AI',
  },
  dalina: {
    shot: '/work/dalina.webp',
    kinds: ['siti'],
    headline: 'Il sito di un ristorante pizzeria nel Roero, con il menu online',
  },
  'simone-contegiacomo': {
    shot: '/work/simone-contegiacomo.webp',
    kinds: ['siti'],
    headline: 'Il sito personale di un professionista della finanza a Bra',
  },
  'sergio-contegiacomo': {
    shot: '/work/sergio-contegiacomo.webp',
    kinds: ['siti', 'nfc'],
    headline: 'Il sito di un consulente patrimoniale di Bra, con biglietti da visita NFC',
  },
  'mistral-impianti': {
    shot: '/work/mistral-impianti.webp',
    kinds: ['siti', 'nfc'],
    headline: 'Il sito di un’azienda di impianti elettrici e antincendio',
  },
  'agriturismo-la-natura': {
    shot: '/work/agriturismo-la-natura.webp',
    kinds: ['siti'],
    headline: 'Il sito in più lingue di un agriturismo a Savigliano',
  },
  'sartoria-kristina': {
    shot: '/work/sartoria-kristina.webp',
    kinds: ['siti', 'nfc'],
    headline: 'Il sito di una sartoria di Carmagnola, con le creazioni in vetrina',
  },
  'speedy-pizza': {
    shot: '/work/speedy-pizza.webp',
    kinds: ['siti', 'nfc'],
    headline: 'Il sito di una pizzeria con menu online e recensioni a un tocco',
  },
  'bar-chantilly': {
    shot: '/work/bar-chantilly.webp',
    kinds: ['siti', 'nfc'],
    headline: 'Il sito di un bar tabacchi storico, con menu e recensioni NFC',
  },
  'barbara-toffano': {
    kinds: ['siti', 'ecommerce'],
    headline: 'Marchio e sito web per una professionista',
  },
};

export type WorkItem = CaseStudy & WorkMeta;

export function getWork(): WorkItem[] {
  return getPublicCaseStudies().map(cs => {
    const m = meta[cs.slug] ?? { kinds: ['siti'] };
    return {
      ...cs,
      ...m,
      og: m.og ?? m.shot?.replace('/work/', '/og/').replace(/\.webp$/, '.jpg'),
    };
  });
}

export function getWorkBySlugs(slugs: string[]): WorkItem[] {
  const all = getWork();
  return slugs.map(s => all.find(w => w.slug === s)).filter((w): w is WorkItem => Boolean(w));
}

export const showcaseShots = [
  { src: '/work/shopnfc.webp', name: 'Shop NFC Bitora' },
  { src: '/work/ricambixstufe.webp', name: 'RicambiXStufe' },
  { src: '/work/garavella-7.webp', name: 'Garavella 7' },
  { src: '/work/dalina.webp', name: "D'Alina" },
  { src: '/work/mistral-impianti.webp', name: 'Mistral Impianti' },
  { src: '/work/sartoria-kristina.webp', name: 'Sartoria Kristina' },
  { src: '/work/agriturismo-la-natura.webp', name: 'La Natura' },
  { src: '/work/speedy-pizza.webp', name: 'Speedy Pizza' },
  { src: '/work/sergio-contegiacomo.webp', name: 'Sergio Contegiacomo' },
  { src: '/work/bar-chantilly.webp', name: 'Bar Chantilly' },
  { src: '/work/simone-contegiacomo.webp', name: 'Simone Contegiacomo' },
];
