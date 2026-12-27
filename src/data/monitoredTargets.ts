export const MONITOR_GROUPS = ['infrastruttura', 'gestionali', 'clienti'] as const;

export type MonitorGroup = (typeof MONITOR_GROUPS)[number];

export const MONITOR_GROUP_LABELS: Record<MonitorGroup, string> = {
  infrastruttura: 'Infrastruttura',
  gestionali: 'Gestionali',
  clienti: 'Siti clienti',
};

export function isMonitorGroup(value: string): value is MonitorGroup {
  return (MONITOR_GROUPS as readonly string[]).includes(value);
}

export const UMAMI_ORIGIN = 'https://umami.bitora.it';

export interface MonitoredSite {
  id: string;
  name: string;
  url: string;
  group: MonitorGroup;
  /** Optional text that must be present in the response body. */
  expectedText?: string;
  /** HTTP status codes considered healthy. */
  okStatuses?: number[];
  /** Safe application endpoint checked after the public page. */
  healthUrl?: string;
  healthStatuses?: number[];
  /** Umami website UUID used by the live site, if tracking is installed. */
  umamiWebsiteId?: string;
}

export function umamiDashboardUrl(websiteId: string): string {
  return `${UMAMI_ORIGIN}/websites/${websiteId}`;
}

export const DEFAULT_OK_STATUSES = [200, 201, 204, 301, 302, 303, 307, 308];

export const monitoredSites: MonitoredSite[] = [
  {
    id: 'bitora',
    name: 'Bitora',
    url: 'https://bitora.it/',
    group: 'infrastruttura',
    expectedText: 'Bitora',
    umamiWebsiteId: 'a078fba7-a632-4f51-826e-986e1d8fa5c4',
  },
  {
    id: 'umami',
    name: 'Umami Analytics',
    url: `${UMAMI_ORIGIN}/`,
    group: 'infrastruttura',
  },
  {
    id: 'shopnfc',
    name: 'Shop NFC Bitora',
    url: 'https://shopnfc.bitora.it/',
    group: 'infrastruttura',
    umamiWebsiteId: '92a43f68-efe0-42d0-acd4-88c198507cf1',
  },
  {
    id: 'garavella-gestionale',
    name: 'Gestionale Garavella 7',
    url: 'https://gestionalegaravella7.bitora.it/',
    group: 'gestionali',
    healthUrl: 'https://gestionalegaravella7.bitora.it/api/auth/session',
    healthStatuses: [200, 401],
    umamiWebsiteId: 'dee3e962-5742-4b5d-ba76-1d2b010a7ccc',
  },
  {
    id: 'planner',
    name: 'Planner Bitora',
    url: 'https://planner.bitora.it/',
    group: 'gestionali',
    healthUrl: 'https://planner.bitora.it/api/auth/session',
    healthStatuses: [200, 401],
    umamiWebsiteId: '18fd0b5d-8f7e-4deb-bae1-c8cb3ced3b51',
  },
  {
    id: 'dalina',
    name: "D'Alina",
    url: 'https://ristorantedalina.it/',
    group: 'clienti',
    umamiWebsiteId: 'daa633eb-5516-4bac-a50f-595fb2ffd9b4',
  },
  {
    id: 'garavella-7',
    name: 'Garavella 7',
    url: 'https://garavella7.it/',
    group: 'clienti',
    umamiWebsiteId: '82d357bd-bcd8-4112-b7bd-530affc332c4',
  },
  {
    id: 'mistral',
    name: 'Mistral Impianti',
    url: 'https://mistralimpianti.it/',
    group: 'clienti',
    umamiWebsiteId: 'c125b3b3-6ffa-4cd1-bd2d-930b7692492a',
  },
  {
    id: 'ricambixstufe',
    name: 'RicambiXStufe',
    url: 'https://ricambixstufe.it/',
    group: 'clienti',
    umamiWebsiteId: '68ffa1b9-4b3c-4f7b-9962-0e592c4e7ad9',
  },
  {
    id: 'sartoria-kristina',
    name: 'Sartoria Kristina',
    url: 'https://sartoriakristina.it/',
    group: 'clienti',
    umamiWebsiteId: '5da18896-eebf-432b-b43e-1835fdd85a03',
  },
  {
    id: 'sergio-contegiacomo',
    name: 'Sergio Contegiacomo',
    url: 'https://sergiocontegiacomo.it/',
    group: 'clienti',
    umamiWebsiteId: '3c0958d9-8d27-46ba-b14e-cc28bb7dd035',
  },
  {
    id: 'simone-contegiacomo',
    name: 'Simone Contegiacomo',
    url: 'https://simonecontegiacomo.it/',
    group: 'clienti',
    umamiWebsiteId: 'eae4a75a-7cc9-40db-8aea-3b5607006ac4',
  },
  {
    id: 'chantilly',
    name: 'Bar Tabacchi Chantilly',
    url: 'https://www.bartabacchichantilly.it/',
    group: 'clienti',
    umamiWebsiteId: 'e18fa9b2-d92d-4aa6-8a87-90f049277142',
  },
  {
    id: 'speedy-pizza',
    name: 'Speedy Pizza',
    url: 'https://www.speedy-pizza.it/',
    group: 'clienti',
    umamiWebsiteId: 'd6b17136-85eb-49ba-ae37-3b2b27fe461d',
  },
  {
    id: 'barbara-toffano',
    name: 'Barbara Toffano',
    url: 'https://barbaratoffano.it/',
    group: 'clienti',
    umamiWebsiteId: '2aa8f361-6252-4f20-90d1-1a261ecbb260',
  },
  {
    id: 'la-natura',
    name: 'Agriturismo La Natura',
    url: 'https://lanaturasavigliano.it/',
    group: 'clienti',
    umamiWebsiteId: 'c71f00ea-ec5c-4f57-96aa-13be98c0ec70',
  },
  {
    id: 'social-bitora',
    name: 'Bitora Social',
    url: 'https://social.bitora.it/',
    group: 'infrastruttura',
    healthUrl: 'https://social.bitora.it/health',
    umamiWebsiteId: 'e0b0a037-df35-4c4f-b987-ba09f1cab8ea',
  },
  {
    id: 'fidelity-bitora',
    name: 'Fidelity Bitora',
    url: 'https://fidelity.bitora.it/',
    group: 'infrastruttura',
    umamiWebsiteId: '65c56c49-f322-44a1-935b-d3b0814e6845',
  },
  {
    id: 'sobar-franchina',
    name: 'Sobar Franchina',
    url: 'https://sobarfranchina.bitora.it/',
    group: 'gestionali',
    healthUrl: 'https://sobarfranchina.bitora.it/api/health',
    umamiWebsiteId: 'ea6a2514-17b1-43a6-bb7b-a241b99e5fb4',
  },
  {
    id: 'mezzi-franchina',
    name: 'Mezzi Franchina',
    url: 'https://mezzifranchina.bitora.it/',
    group: 'gestionali',
    healthUrl: 'https://mezzifranchina.bitora.it/api/health',
    umamiWebsiteId: 'fd257ee7-d73c-4f1b-b741-d7955eee5372',
  },
  {
    id: 'impianti-franchina',
    name: 'Impianti Franchina',
    url: 'https://impiantifranchina.bitora.it/',
    group: 'gestionali',
    healthUrl: 'https://impiantifranchina.bitora.it/api/health',
    umamiWebsiteId: '5442e002-5cb7-4310-8384-3e7c60119132',
  },
  {
    id: 'campi-franchina',
    name: 'Campi Franchina',
    url: 'https://campifranchina.bitora.it/',
    group: 'gestionali',
    umamiWebsiteId: 'e5b52398-2680-47bc-baf9-22c5a1131e1d',
  },
  {
    id: 'sbarre-franchina',
    name: 'Sbarre Franchina',
    url: 'https://sbarrefranchina.bitora.it/health',
    group: 'gestionali',
    umamiWebsiteId: 'f8941898-16bc-4bbe-9f3b-43979b3a22c3',
  },
  {
    id: 'accessi-franchina',
    name: 'Accessi Franchina',
    url: 'https://accessifranchina.bitora.it/',
    group: 'gestionali',
    healthUrl: 'https://accessifranchina.bitora.it/salute',
  },
  {
    id: 'borsa-franchina',
    name: 'Borsa Franchina',
    url: 'https://borsafranchina.bitora.it/',
    group: 'gestionali',
    // Protetto da password: senza credenziali 401 è la risposta sana, 200 vorrebbe dire che è aperto a tutti.
    okStatuses: [401],
  },
  {
    id: 'sito-franchina',
    name: 'Società Agricola Franchina',
    url: 'https://franchina.bitora.it/',
    group: 'clienti',
    umamiWebsiteId: '2a91d01c-a724-4450-9e56-d9f39c3fbfcf',
  },
  {
    id: 'shop-franchina',
    name: 'Shop Franchina',
    url: 'https://shopfranchina.bitora.it/',
    group: 'clienti',
    umamiWebsiteId: '301896cc-e946-4f65-882f-315348168d6d',
  },
  {
    id: 'desy-nails',
    name: 'Desy Nails',
    url: 'https://desynails.it/',
    group: 'clienti',
    umamiWebsiteId: 'e2f12410-582c-4e7d-89a4-8a61538f728b',
  },
];
