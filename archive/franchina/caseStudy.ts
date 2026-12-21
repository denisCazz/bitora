// ARCHIVIATO: caso studio "Società Agricola Franchina" (App Sbarre & Varchi).
// Tolto dal sito per ora. Per ripristinarlo vedi archive/franchina/README.md.
import type { CaseStudy } from '../../src/data/caseStudies';

export const franchinaCaseStudy: CaseStudy = {
  id: 'accessi-aziendali-franchina',
  slug: 'accessi-aziendali-franchina',
  seoTitle: 'App per sbarre e accessi aziendali: Franchina | Bitora',
  title: 'Automazione e centralizzazione accessi aziendali',
  subtitle: 'Società Agricola Franchina · App sbarre senza token né abbonamenti',
  client: 'Società Agricola Franchina',
  category: 'Automazione Varchi • App Aziendale',
  location: 'Carmagnola (TO)',
  imageUrl: '/work/franchina-logo.webp',
  siteUrl: '#',
  featured: true,
  isWip: false,

  clientDescription: `Società Agricola Franchina, a Carmagnola (TO), gestisce più ingressi e varchi carrabili regolati da sbarre motorizzate FAAC, attraversati ogni giorno da dipendenti, collaboratori, mezzi agricoli, trasportatori e fornitori con orari e necessità diverse.`,

  problema: `Gestire gli ingressi con i telecomandi fisici significava acquistarli continuamente, consegnarli, recuperarli a fine turno e non sapere mai chi fosse entrato e a che ora. Dare accesso temporaneo a un corriere o a un fornitore richiedeva la consegna fisica di un telecomando o l’intervento manuale di qualcuno in azienda. Allo stesso tempo, molte soluzioni commerciali sul mercato obbligano le aziende a comprare pacchetti di gettoni ("token") per ogni invito o a pagare abbonamenti mensili per singolo utente o varco.`,

  soluzione: [
    {
      titolo: 'Passo 1 · Partiamo dalle sbarre che hai già',
      descrizione:
        'Nessuna sostituzione di motori, sbarre o fotocellule: abbiamo mantenuto intatto l’impianto FAAC esistente e tutte le sue sicurezze originali, affiancando il comando digitale ai sistemi già presenti.',
    },
    {
      titolo: 'Passo 2 · Colleghiamo i varchi a un’unica centrale aziendale',
      descrizione:
        'All’interno della centralina di ogni sbarra abbiamo installato un piccolo modulo sicuro connesso alla rete aziendale. Da quel momento tutte le sbarre rispondono a un solo pannello di controllo, espandibile a nuovi varchi o nuove sedi.',
    },
    {
      titolo: 'Passo 3 · La tua App aziendale su iOS e Android',
      descrizione:
        'Abbiamo realizzato l’applicazione mobile su misura dell’azienda: dipendenti e responsabili vedono sul proprio telefono solo le sbarre a cui sono abilitati e le aprono con un semplice tocco, sia davanti al varco sia a distanza.',
    },
    {
      titolo: 'Passo 4 · Automazione di orari, permessi e inviti temporanei',
      descrizione:
        'Dal pannello si decide in pochi clic chi può entrare, da quale sbarra e in quali giorni e fasce orarie, oppure si programmano aperture automatiche. Per fornitori, trasportatori e ospiti si invia un link temporaneo a scadenza (es. valido per 7 giorni o per una singola consegna), senza installare nulla.',
    },
    {
      titolo: 'Passo 5 · Storico completo, zero token e zero abbonamenti',
      descrizione:
        'Ogni apertura resta registrata con data, ora, varco e persona. Soprattutto, l’applicazione e la centrale sono di proprietà dell’azienda: nessun token da ricaricare per far entrare i fornitori e nessun canone o abbonamento per numero di utenti.',
    },
  ],

  risultati: [
    'Tutte le sbarre aziendali comandate e automatizzate dalla propria App su misura',
    'Zero token da comprare e zero abbonamenti mensili per utente o per apertura',
    'Fine dei telecomandi fisici da acquistare, duplicare o recuperare',
    'Inviti temporanei per trasportatori, fornitori e ospiti creati in pochi secondi',
    'Impianto, motori e fotocellule originali FAAC mantenuti senza modifiche invasive',
    'Registro in tempo reale di ogni ingresso con backup automatico giornaliero',
  ],

  tecnologie: [
    'App iOS e Android su misura',
    'Comando sbarre e cancelli',
    'Zero token e abbonamenti',
    'Automazione orari e turni',
    'Inviti temporanei fornitori',
    'Compatibile FAAC e impianti esistenti',
  ],

  metricsPreview: ['Zero token o abbonamenti', 'App sbarre su misura'],

  fonti: [],
};
