// Estensioni dei tipi globali per il nostro progetto
export interface BitoraAttribution {
  source: string;
  medium: string;
  campaign: string;
  content: string;
  term: string;
  fbclid: string;
  gclid: string;
  referrer: string;
  referrer_host: string;
  landing: string;
  channel: string;
}

declare global {
  interface Window {
    bitoraWorld?: import('../scripts/world/engine').WorldHandle;
    bitoraTrack?: (
      eventName: string,
      parameters?: {
        category?: string;
        label?: string;
        value?: number;
        location?: string;
        custom?: string;
        [key: string]: any;
      }
    ) => Promise<void> | void;
    bitoraAttribution?: () => BitoraAttribution | null;
    gtag?: (...args: any[]) => void;
    dataLayer?: any[];
    webVitals?: any;
    umami?: {
      track: (eventName: string, props?: Record<string, unknown>) => Promise<unknown> | void;
    };
    __bitoraTags?: { ga: boolean; ads: boolean; meta: boolean; umami: boolean };
  }
}

export {};
