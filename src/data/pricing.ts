/**
 * Listino pubblico. È l'unico posto dove cambiare un prezzo: pagina /prezzi/,
 * pagine servizio, FAQ, dati per Google, llms.txt e guida del blog leggono qui.
 *
 * Sono prezzi di partenza, IVA esclusa: d'ingresso al livello dei freelance
 * (guide italiane 2026: vetrina da 1.500 €, e-commerce da 4.000 €, agenzie da
 * 5.000 €). Il margine viene dai tempi brevi, dall'assistenza e dalle fasi dopo.
 */
export type PriceId =
  | 'landing'
  | 'sito'
  | 'sitoEvoluto'
  | 'shop'
  | 'ecommerce'
  | 'b2b'
  | 'ai'
  | 'gestionale'
  | 'appTeam'
  | 'appClienti';

export interface Price {
  name: string;
  from: number;
  time: string;
  includes: string;
  href: string;
}

export const prices: Record<PriceId, Price> = {
  landing: {
    name: 'Landing page',
    from: 590,
    time: '1–2 settimane',
    includes: 'Una pagina per un servizio o una campagna, con testi, modulo e WhatsApp',
    href: '/siti-web-professionali/',
  },
  sito: {
    name: 'Sito vetrina',
    from: 1490,
    time: '2–4 settimane',
    includes: 'Fino a 8 pagine su misura, testi, SEO locale e scheda Google',
    href: '/siti-web-professionali/',
  },
  sitoEvoluto: {
    name: 'Sito evoluto',
    from: 2490,
    time: '4–8 settimane',
    includes: 'Più lingue, area riservata, prenotazioni o collegamento al gestionale',
    href: '/siti-web-professionali/',
  },
  shop: {
    name: 'Shop essenziale',
    from: 2900,
    time: '3–4 settimane',
    includes: 'Fino a 100 prodotti, pagamenti, spedizioni ed email automatiche',
    href: '/e-commerce/',
  },
  ecommerce: {
    name: 'E-commerce su misura',
    from: 4900,
    time: '4–8 settimane',
    includes: 'Catalogo illimitato, ricerca per codice, Google Shopping, gestionale collegato',
    href: '/e-commerce/',
  },
  b2b: {
    name: 'E-commerce B2B',
    from: 7900,
    time: '6–12 settimane',
    includes: 'Listini per cliente, area rivenditori, riordino e API',
    href: '/e-commerce-b2b/',
  },
  ai: {
    name: 'Automazione con AI',
    from: 1490,
    time: '2–4 settimane',
    includes: 'Il primo lavoro ripetitivo tolto di mezzo, collegato ai tuoi dati',
    href: '/intelligenza-artificiale/',
  },
  gestionale: {
    name: 'Gestionale, primo modulo',
    from: 3900,
    time: '3–6 settimane',
    includes: 'Preventivi, magazzino o interventi: si parte da quello che pesa di più',
    href: '/sistemi-aziendali/',
  },
  appTeam: {
    name: 'App per il team',
    from: 5900,
    time: '4–8 settimane',
    includes: 'Per tecnici, agenti e dipendenti, anche senza segnale',
    href: '/app-mobile/',
  },
  appClienti: {
    name: 'App per i clienti',
    from: 8900,
    time: '6–12 settimane',
    includes: 'iOS e Android, pubblicata sugli store, con notifiche',
    href: '/app-mobile/',
  },
};

/** Dopo la consegna: hosting, backup, aggiornamenti e assistenza. */
export const care = [
  { name: 'Siti web', from: 39 },
  { name: 'E-commerce', from: 79 },
  { name: 'Gestionali e app', from: 149 },
];

export const euro = (n: number) => `${String(n).replace(/\B(?=(\d{3})+$)/g, '.')} €`;
export const from = (id: PriceId) => `da ${euro(prices[id].from)}`;

const SITE = 'https://bitora.it';
export const offerNode = (id: PriceId) => {
  const p = prices[id];
  return {
    '@type': 'Offer',
    name: p.name,
    description: p.includes,
    url: `${SITE}/prezzi/`,
    priceSpecification: {
      '@type': 'PriceSpecification',
      minPrice: p.from,
      priceCurrency: 'EUR',
      valueAddedTaxIncluded: false,
    },
    itemOffered: { '@type': 'Service', name: p.name, url: `${SITE}${p.href}` },
  };
};
