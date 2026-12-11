import { pillarByCategory, pillarByTopic } from './topics';
import type { CtaVariant } from './types';

export type CtaSpec = {
  variant: CtaVariant;
  href: string;
  label: string;
  secondaryHref: string;
  secondaryLabel: string;
  magnet: string;
};

const SPECS: Record<CtaVariant, Omit<CtaSpec, 'variant' | 'magnet'>> = {
  'site-audit': {
    href: '/contattaci/?topic=sito',
    label: 'Richiedi audit sito',
    secondaryHref: '/siti-web-professionali/',
    secondaryLabel: 'Vedi siti professionali',
  },
  demo: {
    href: '/richiedi-demo/',
    label: 'Richiedi demo',
    secondaryHref: '/gestione-interventi/',
    secondaryLabel: 'Ecosistema interventi',
  },
  nfc: {
    href: 'https://shopnfc.bitora.it/?utm_source=bitora&utm_medium=blog&utm_campaign=editorial',
    label: 'Acquista su Shop NFC',
    secondaryHref: '/contattaci/?topic=nfc',
    secondaryLabel: 'Fornitura personalizzata',
  },
  roi: {
    href: '/tools/calcolatore-roi-gestionale/',
    label: 'Calcola il ROI',
    secondaryHref: '/richiedi-demo/',
    secondaryLabel: 'Prenota una demo',
  },
  contact: {
    href: '/contattaci/',
    label: 'Parliamone',
    secondaryHref: '/lavori/',
    secondaryLabel: 'Vedi i lavori',
  },
  ecommerce: {
    href: '/contattaci/?topic=ecommerce',
    label: 'Preventivo e-commerce',
    secondaryHref: '/e-commerce/',
    secondaryLabel: 'Come lavoriamo',
  },
};

export function ctaSpec(variant: string, topic?: string, category?: string): CtaSpec {
  const pillar = topic ? pillarByTopic(topic) : category ? pillarByCategory(category) : undefined;
  const key = (variant in SPECS ? variant : (pillar?.cta ?? 'contact')) as CtaVariant;
  const base = SPECS[key];
  return {
    variant: key,
    magnet: pillar?.magnet ?? 'Brief operativo Bitora',
    ...base,
  };
}

// Link interni senza utm_*: in Umami una pageview con UTM interni sostituisce
// la sorgente reale (es. Instagram → "blog") e il lead finisce nel canale sbagliato.
export function ctaHrefWithArticle(href: string, slug: string): string {
  const joiner = href.includes('?') ? '&' : '?';
  if (href.startsWith('http')) return href;
  return `${href}${joiner}from=blog&article=${encodeURIComponent(slug)}`;
}
