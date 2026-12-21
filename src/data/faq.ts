import { prices, euro } from './pricing';

export const homeFaq = [
  {
    question: 'Quanto costa un progetto con Bitora?',
    answer: `Un sito vetrina parte da ${euro(prices.sito.from)}, un e-commerce da ${euro(prices.shop.from)}, il primo modulo di un gestionale da ${euro(prices.gestionale.from)}, IVA esclusa. Dopo una call gratuita di 30 minuti ricevi il prezzo esatto, fisso e diviso in fasi, e per siti ed e-commerce anche una bozza gratuita della tua home: decidi tu se e quando proseguire.`,
  },
  {
    question: 'In quanto tempo è pronto?',
    answer:
      'Una landing page in 1–2 settimane, un sito vetrina in 2–4 settimane, un e-commerce in 3–8. Per gestionali e app rilasciamo il primo modulo utilizzabile in poche settimane e poi cresciamo per fasi.',
  },
  {
    question: 'Lavorate solo in Piemonte?',
    answer:
      'Abbiamo sede a Carmagnola (TO) e lavoriamo ogni settimana con attività di Carignano, Racconigi, Villastellone e della provincia di Torino e Cuneo, dove possiamo incontrarci di persona. Lavoriamo comunque con aziende di tutta Italia da remoto.',
  },
  {
    question: 'Dopo il lancio chi mi segue?',
    answer:
      'Sempre noi. Offriamo manutenzione, hosting, backup, aggiornamenti e nuove funzioni quando servono. Hai un referente diretto su WhatsApp, telefono ed email.',
  },
  {
    question: 'Il sito, il codice e i dati sono miei?',
    answer:
      'Sì. Dominio, contenuti, codice e database sono di tua proprietà. Se un giorno vorrai cambiare fornitore, ti consegniamo tutto.',
  },
];
