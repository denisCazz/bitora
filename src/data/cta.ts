/**
 * Percorso verso il contatto, uguale in testata, piè di pagina e barra mobile:
 * ogni pagina porta al preventivo con l'argomento già scelto, le pagine
 * prodotto portano alla demo.
 */
const DEMO_PAGES = ['/gestione-interventi', '/rapportini', '/ticketing', '/bitora-crm'];

/** Valori di `?topic=` accettati da /contattaci/, per pagina. */
const TOPIC_BY_PATH: Record<string, string> = {
  '/siti-web-professionali': 'sito',
  '/e-commerce': 'ecommerce',
  '/e-commerce-b2b': 'ecommerce-b2b',
  '/nfc-ecosystem': 'nfc',
  '/sistemi-aziendali': 'sistemi',
  '/app-mobile': 'app',
  '/intelligenza-artificiale': 'ai',
  '/aziende-agricole': 'agricole',
  '/gestione-interventi': 'interventi',
  '/rapportini': 'interventi',
  '/ticketing': 'interventi',
  '/bitora-crm': 'crm',
  '/siti-web-ristoranti': 'sito',
  '/software-installatori': 'sistemi',
};

/** Da `?topic=` al valore del campo "argomento" salvato con la richiesta. */
export const TOPIC_VALUE: Record<string, string> = {
  sito: 'siti-web',
  ecommerce: 'e-commerce',
  'ecommerce-b2b': 'e-commerce-b2b',
  sistemi: 'gestionali-crm',
  crm: 'gestionali-crm',
  cmms: 'gestione-interventi',
  interventi: 'gestione-interventi',
  demo: 'demo-gestione-interventi',
  app: 'app-mobile',
  sbarre: 'sbarre-accessi',
  agricole: 'aziende-agricole',
  ai: 'intelligenza-artificiale',
  nfc: 'nfc',
};

export const topicOptions = [
  { v: 'siti-web', l: 'Un sito web' },
  { v: 'e-commerce', l: 'Un e-commerce' },
  { v: 'e-commerce-b2b', l: 'Un e-commerce B2B per rivenditori' },
  { v: 'gestionali-crm', l: 'Un gestionale o un CRM' },
  { v: 'gestione-interventi', l: 'Interventi, ticket e rapportini' },
  { v: 'demo-gestione-interventi', l: 'Una demo del software interventi' },
  { v: 'aziende-agricole', l: 'Il gestionale agricolo' },
  { v: 'app-mobile', l: 'Un’app iOS e Android' },
  { v: 'sbarre-accessi', l: 'Aprire sbarre e varchi da app' },
  { v: 'intelligenza-artificiale', l: 'AI e automazioni' },
  { v: 'nfc', l: 'Tessere e tag NFC' },
  { v: 'altro', l: 'Non lo so ancora' },
];

export function normalizePath(pathname: string) {
  return pathname.replace(/\/$/, '') || '/';
}

export function topicFor(pathname: string): string | undefined {
  return TOPIC_BY_PATH[normalizePath(pathname)];
}

export function primaryCta(pathname: string): { href: string; label: string } {
  const path = normalizePath(pathname);
  if (DEMO_PAGES.includes(path)) return { href: '/richiedi-demo/', label: 'Richiedi una demo' };
  const topic = TOPIC_BY_PATH[path] ?? (path === '/' ? 'sito' : undefined);
  return {
    href: topic ? `/contattaci/?topic=${topic}` : '/contattaci/',
    label: 'Preventivo gratuito',
  };
}
