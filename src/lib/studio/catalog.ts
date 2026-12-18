/**
 * Bitora Studio: catalogo condiviso tra server (API AI) e browser (scena 3D).
 *
 * Contiene i moduli che Bitora realizza, i settori riconosciuti e un
 * pianificatore a regole usato quando l'AI non è disponibile (chiave mancante,
 * timeout, risposta non valida). Nessun prezzo e nessun tempo: quelli arrivano
 * dal preventivo umano entro 24 ore.
 */

export type ModuleId = 'sito' | 'ecommerce' | 'gestionale' | 'app' | 'ai' | 'nfc';
export type SectorId =
  'ristorazione' | 'negozio' | 'b2b' | 'tecnici' | 'professionista' | 'ospitalita' | 'altro';

export interface StudioModule {
  id: ModuleId;
  label: string;
  short: string;
  href: string;
  topic: string;
  color: string;
}

export const MODULES: StudioModule[] = [
  {
    id: 'sito',
    label: 'Sito web',
    short: 'Ti trovano su Google e ti contattano',
    href: '/siti-web-professionali/',
    topic: 'siti-web',
    color: '#22d3ee',
  },
  {
    id: 'ecommerce',
    label: 'E-commerce',
    short: 'Vendi e ricevi ordini online',
    href: '/e-commerce/',
    topic: 'e-commerce',
    color: '#38bdf8',
  },
  {
    id: 'gestionale',
    label: 'Gestionale',
    short: 'Clienti, ordini e interventi in un posto solo',
    href: '/sistemi-aziendali/',
    topic: 'gestionali-crm',
    color: '#34d399',
  },
  {
    id: 'app',
    label: 'App mobile',
    short: 'Sul telefono di clienti e collaboratori',
    href: '/app-mobile/',
    topic: 'app-mobile',
    color: '#a78bfa',
  },
  {
    id: 'ai',
    label: 'AI e automazioni',
    short: 'Il lavoro ripetitivo si fa da solo',
    href: '/intelligenza-artificiale/',
    topic: 'intelligenza-artificiale',
    color: '#f0abfc',
  },
  {
    id: 'nfc',
    label: 'NFC',
    short: 'Recensioni e contatti con un tap',
    href: '/nfc-ecosystem/',
    topic: 'nfc',
    color: '#fbbf24',
  },
];

export const MODULE_IDS = MODULES.map(m => m.id);

export interface StudioSector {
  id: SectorId;
  label: string;
  /** Frase d'esempio usata dai chip: un tocco e parte. */
  example: string;
}

export const SECTORS: StudioSector[] = [
  {
    id: 'ristorazione',
    label: 'Ristorante o bar',
    example: 'Ho una pizzeria e vorrei più prenotazioni e ordini da asporto online',
  },
  {
    id: 'negozio',
    label: 'Negozio',
    example: 'Ho un negozio di abbigliamento e voglio vendere anche online',
  },
  {
    id: 'b2b',
    label: 'Azienda B2B',
    example: 'Siamo distributori di ricambi e i rivenditori ci ordinano via email e telefono',
  },
  {
    id: 'tecnici',
    label: 'Installatori e tecnici',
    example: 'Abbiamo 8 tecnici sul territorio e gestiamo interventi e rapportini su carta',
  },
  {
    id: 'professionista',
    label: 'Studio o professionista',
    example: 'Sono un commercialista e perdo tempo con richieste e documenti dei clienti',
  },
  {
    id: 'ospitalita',
    label: 'Hotel o agriturismo',
    example: 'Abbiamo un agriturismo e vorremmo prenotazioni dirette senza commissioni',
  },
];

export const SECTOR_IDS: SectorId[] = [...SECTORS.map(s => s.id), 'altro'];

export interface StudioPlan {
  sector: SectorId;
  /** Come l'AI ha capito l'attività, es. "Pizzeria a Carmagnola". */
  business: string;
  headline: string;
  summary: string;
  modules: { id: ModuleId; why: string }[];
  phases: { title: string; modules: ModuleId[] }[];
  /** Domanda utile da fare in call (facoltativa). */
  question: string;
  source: 'ai' | 'rules';
}

const KEYWORDS: Record<SectorId, RegExp> = {
  ristorazione:
    /pizz|ristor|trattor|osteri|bar\b|caff|pub\b|gelat|pasticc|panific|sushi|asporto|menu|food|cucina/i,
  negozio:
    /negozi|boutique|abbigliam|scarpe|ottic|ferrament|fiorai|gioiell|profum|shop\b|vendo|retail/i,
  b2b: /b2b|distribu|grossist|rivendit|ricamb|produtt|fabbric|industri|ingrosso|listin|catalog/i,
  tecnici:
    /tecnic|installat|impiant|manutenz|interven|rapportin|idraulic|elettric|caldai|stufe|assistenza|cantier/i,
  professionista:
    /commerciali|avvocat|studio\b|notai|architett|ingegner|consulen|medic|dentist|fisioter|psicolog|geometr/i,
  ospitalita: /hotel|albergh|agritur|b&b|bnb|campeggi|camping|resort|affittacamer|prenotazion/i,
  altro: /$^/,
};

const SECTOR_DEFAULT: Record<SectorId, ModuleId[]> = {
  ristorazione: ['sito', 'nfc', 'ecommerce'],
  negozio: ['sito', 'ecommerce', 'nfc'],
  b2b: ['ecommerce', 'gestionale', 'ai'],
  tecnici: ['gestionale', 'app', 'ai'],
  professionista: ['sito', 'ai', 'gestionale'],
  ospitalita: ['sito', 'nfc', 'ai'],
  altro: ['sito', 'gestionale', 'ai'],
};

const WHY: Record<ModuleId, string> = {
  sito: 'Un sito veloce e curato che ti fa trovare su Google e trasforma le visite in contatti.',
  ecommerce: 'Catalogo, ordini e pagamenti online: vendi anche quando sei chiuso.',
  gestionale: 'Clienti, ordini e scadenze in un unico strumento, senza Excel e chat sparse.',
  app: 'Un’app per chi lavora fuori sede o per i tuoi clienti, collegata ai tuoi dati.',
  ai: 'Risposte, preventivi e documenti ripetitivi preparati dall’AI, con il controllo del team.',
  nfc: 'Tessere NFC per recensioni Google e contatti: un tap e il cliente è sulla pagina giusta.',
};

const MODULE_HINTS: [ModuleId, RegExp][] = [
  ['ecommerce', /vend|ordin|e-?commerce|shop|carrell|pagament|catalog|listin/i],
  ['gestionale', /gestional|crm|magazzin|excel|fattur|interven|rapportin|ticket|scadenz|clienti/i],
  ['app', /\bapp\b|telefono|smartphone|tecnici|fuori sede|campo/i],
  ['ai', /\bai\b|intelligenz|automat|preventiv|email|document|tempo|ripetit|chatbot/i],
  ['nfc', /nfc|recension|google review|tessere|biglietto da visita|tap/i],
  ['sito', /sito|google|trovare|visibil|seo|online|web/i],
];

export function detectSector(text: string): SectorId {
  for (const s of SECTORS) if (KEYWORDS[s.id].test(text)) return s.id;
  return 'altro';
}

/** Pianificatore a regole: sempre disponibile, nessuna chiamata esterna. */
export function rulePlan(text: string, sectorHint?: SectorId): StudioPlan {
  const sector = sectorHint && SECTOR_IDS.includes(sectorHint) ? sectorHint : detectSector(text);
  const picked = new Set<ModuleId>(SECTOR_DEFAULT[sector]);
  for (const [id, re] of MODULE_HINTS) if (re.test(text)) picked.add(id);
  const ordered = MODULE_IDS.filter(id => picked.has(id)).slice(0, 4);
  const label = SECTORS.find(s => s.id === sector)?.label ?? 'la tua attività';
  const first: ModuleId[] = ordered.filter(id => ['sito', 'ecommerce', 'nfc'].includes(id));
  const second = ordered.filter(id => !first.includes(id));
  return {
    sector,
    business: sector === 'altro' ? 'La tua attività' : label,
    headline: 'Ecco da dove partirei per la tua attività',
    summary:
      'Partiamo da ciò che porta clienti subito, poi colleghiamo gli strumenti che ti fanno risparmiare tempo. Ogni pezzo si integra con il successivo, senza ricominciare da capo.',
    modules: ordered.map(id => ({ id, why: WHY[id] })),
    phases: [
      {
        title: 'Fase 1 · Farsi trovare e vendere',
        modules: first.length ? first : ordered.slice(0, 1),
      },
      ...(second.length
        ? [{ title: 'Fase 2 · Organizzare e automatizzare', modules: second }]
        : []),
    ],
    question: 'Quali strumenti usi oggi per clienti, ordini o prenotazioni?',
    source: 'rules',
  };
}

/** Normalizza una risposta AI: tiene solo moduli e settori del catalogo. */
export function sanitizePlan(raw: unknown, text: string): StudioPlan | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown, max: number) =>
    typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
  const sector = SECTOR_IDS.includes(r.sector as SectorId)
    ? (r.sector as SectorId)
    : detectSector(text);
  const modules = (Array.isArray(r.modules) ? r.modules : [])
    .map(m => m as Record<string, unknown>)
    .filter(m => MODULE_IDS.includes(m.id as ModuleId))
    .map(m => ({ id: m.id as ModuleId, why: str(m.why, 220) || WHY[m.id as ModuleId] }))
    .filter((m, i, a) => a.findIndex(x => x.id === m.id) === i)
    .slice(0, 5);
  if (!modules.length) return null;
  const ids = modules.map(m => m.id);
  const phases = (Array.isArray(r.phases) ? r.phases : [])
    .map(p => p as Record<string, unknown>)
    .map(p => ({
      title: str(p.title, 70),
      modules: (Array.isArray(p.modules) ? p.modules : []).filter((id): id is ModuleId =>
        ids.includes(id as ModuleId)
      ),
    }))
    .filter(p => p.title && p.modules.length)
    .slice(0, 3);
  // Contenuti con cifre (prezzi, percentuali, tempi) non sono ammessi.
  const noNumbers = (s: string) =>
    /\d/.test(s) && /[€%]|euro|giorn|settiman|mes/i.test(s) ? '' : s;
  return {
    sector,
    business: str(r.business, 60) || 'La tua attività',
    headline: noNumbers(str(r.headline, 90)) || 'Ecco da dove partirei per la tua attività',
    summary: noNumbers(str(r.summary, 420)) || rulePlan(text, sector).summary,
    modules: modules.map(m => ({ ...m, why: noNumbers(m.why) || WHY[m.id] })),
    phases: phases.length ? phases : [{ title: 'Il tuo progetto', modules: ids }],
    question: noNumbers(str(r.question, 160)),
    source: 'ai',
  };
}

export function planToText(plan: StudioPlan, active: ModuleId[], request: string): string {
  const names = (ids: ModuleId[]) =>
    ids.map(id => MODULES.find(m => m.id === id)?.label ?? id).join(', ');
  return [
    `Progetto creato con Bitora Studio (${plan.source === 'ai' ? 'AI' : 'guidato'})`,
    `Richiesta: ${request}`,
    `Attività: ${plan.business}`,
    `Moduli scelti: ${names(active)}`,
    ...plan.phases.map(p => `${p.title}: ${names(p.modules.filter(id => active.includes(id)))}`),
  ].join('\n');
}
