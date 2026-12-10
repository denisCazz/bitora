# Bitora Social

Web app per piccole attività: si collegano i social, si scrive un'idea, l'AI prepara un
post per ogni piattaforma (con foto, video o voce se serve), si controlla e si pubblica.
Abbonamento mensile con Stripe e pannello admin per Bitora.

## Cosa c'è

| Area        | Cosa fa                                                                                                                                                                                                                                                                                                |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Crea**    | Scegli gli account toccando gli avatar, scrivi l'idea, "Scrivi i post". Le anteprime sono modificabili, con il conteggio dei caratteri di ogni social. "Controlla senza pubblicare" segnala i problemi prima, "Pubblica" chiede conferma.                                                              |
| **Account** | Con Upload-Post attivo, "Collega i tuoi social" apre una pagina di collegamento unica (Instagram, Facebook, LinkedIn, TikTok, YouTube, X, Threads, Pinterest, Bluesky, Google Business) e al ritorno gli account compaiono da soli, entro il limite del piano. In alternativa, collegamenti diretti: "Continua con Facebook" importa Pagine e Instagram Business in un colpo solo. "Continua con LinkedIn" collega il profilo. Bluesky usa una App Password. Le credenziali sono cifrate (AES-256-GCM) e non tornano mai al browser.                                                                        |
| **Studio**  | Immagini e video con Higgsfield, voce con ElevenLabs. I lavori lunghi vanno in coda e la pagina si aggiorna da sola. "Usa" allega il file al prossimo post.                                                                                                                                            |
| **Storico** | Ogni pubblicazione con il link ai post, anche quelle fatte da Bitora per conto del cliente.                                                                                                                                                                                                            |
| **Piano**   | Consumi del mese con barre, cambio piano tramite Stripe Checkout, fatture tramite il portale clienti Stripe.                                                                                                                                                                                           |
| **Admin**   | Numeri (utenti, incasso mensile, abbonati, regali). Lista utenti con ricerca. Per ogni utente: entra come lui (impersonazione), regala mesi di un piano, sconto Stripe, chiudi abbonamento, azzera consumi, nuova password, rendi admin, sospendi, elimina. Ogni azione finisce nel registro attività. |

### Piani (`src/plans.ts`)

|                  | Prova | Bottega   | Pro       | Agenzia    |
| ---------------- | ----- | --------- | --------- | ---------- |
| Prezzo           | 0 €   | 19 €/mese | 49 €/mese | 129 €/mese |
| Account social   | 2     | 5         | 15        | 60         |
| Post al mese     | 10    | 60        | 300       | illimitati |
| Testi AI         | 20    | 200       | 1.000     | illimitati |
| Immagini AI      | 3     | 40        | 200       | 800        |
| Video AI         | –     | –         | 20        | 80         |
| Voce (caratteri) | –     | 5.000     | 30.000    | 120.000    |

Prezzi e limiti sono una proposta: si cambiano in `src/plans.ts`. Il prezzo che si paga
davvero è quello del Price su Stripe. I limiti vengono controllati **prima** di chiamare
le API a pagamento, così un cliente non può farci spendere oltre il suo piano.

Il piano che vale per un utente si decide così: prima un regalo attivo deciso dall'admin,
poi un abbonamento Stripe attivo, altrimenti Prova. Gli admin non hanno limiti.

### Impersonazione

L'admin apre un utente e clicca "Entra come…": vede e fa tutto come lui, con una
barra gialla in alto e "Torna admin". Mentre impersona non può usare il pannello admin.
Inizio, fine e ogni pubblicazione restano registrati a nome dell'admin.

## Avvio in locale

Serve Node 22.18 o più recente. Non ci sono dipendenze: TypeScript gira direttamente,
il database è SQLite integrato in Node.

```bash
cd apps/social-publisher
cp .env.example .env     # imposta almeno APP_URL=http://127.0.0.1:4400, SECRET_KEY, ADMIN_EMAILS
set -a; . ./.env; set +a
npm start                # http://127.0.0.1:4400, registrati con l'email admin
npm test                 # 19 test, tutti i servizi esterni simulati
```

Ogni integrazione si accende quando trova le sue variabili. Se mancano, l'interfaccia
lo dice ("non ancora attiva") invece di dare errori.

## Pre-lancio e lista d'attesa

Con `PRELAUNCH=1` chi visita `/` vede la landing (`public/landing.html`) con l'iscrizione alla
lista d'attesa; chi ha già una sessione vede l'app, che resta sempre raggiungibile su `/app`.
La registrazione è chiusa: entrano solo gli admin (`ADMIN_EMAILS`) e chi ha un invito.

- **Doppio opt-in**: con `RESEND_API_KEY` l'iscrizione vale solo dopo il clic sul link
  nell'email. Senza chiave email l'iscrizione è confermata subito (utile in prova).
- **Classifica**: ogni iscritto ha un link `/?ref=codice`; ogni amico confermato lo fa salire.
- **Origine**: i parametri `utm_*` del primo link visitato finiscono nella colonna "Origine".
- **Inviti** (Admin › Lista d'attesa): i primi N confermati, o uno alla volta, ricevono un
  link personale valido una volta sola, con un regalo facoltativo (piano e mesi) che si attiva
  quando creano l'account. Senza email l'app mostra i link da mandare a mano.
- **Privacy**: consenso obbligatorio, link di cancellazione in ogni email, cancellazione
  dall'admin, CSV senza formule (sicuro da aprire in Excel). Campo trappola e limite di 6
  iscrizioni ogni 10 minuti per rete contro i bot.
- La promessa sulla landing è `WAITLIST_OFFER`. Il piano della campagna è in
  `marketing/campagna-prelancio.md`.

## Configurare le integrazioni

**Upload-Post (consigliato: è lo strato di pubblicazione)**: con `UPLOADPOST_API_KEY`
impostata, la pubblicazione passa da api.upload-post.com e non servono app Meta, LinkedIn o
TikTok approvate. Ogni utente Bitora ha un profilo Upload-Post `bitora_<id utente>`
(prefisso cambiabile con `UPLOADPOST_PROFILE_PREFIX`), creato al primo collegamento.
"Collega i tuoi social" chiede a Upload-Post un link valido 48 ore (`generate-jwt`) e manda il
cliente lì; al ritorno su `#account?up=1` l'app legge il profilo e crea un account per ogni
social (una riga per ogni Pagina Facebook e per ogni Pagina LinkedIn). Togliere una pagina la
nasconde; togliere l'ultima di un social lo scollega anche su Upload-Post. Eliminando un
utente dall'admin si elimina anche il suo profilo, così il posto si libera.
Piano Upload-Post: ogni cliente occupa un profilo. Professional (25 profili, white-label
incluso) basta per partire; oltre si sale di piano o si aggiunge un pacchetto di profili.
Per il logo sulla pagina di collegamento: `UPLOADPOST_LOGO_URL` (https).

**Meta (Facebook + Instagram)**: su developers.facebook.com crea un'app di tipo Business
e aggiungi il prodotto "Facebook Login for Business". Come redirect URI metti
`{APP_URL}/oauth/meta/callback`. Permessi: `pages_show_list`, `pages_read_engagement`,
`pages_manage_posts`, `business_management`, `instagram_basic`, `instagram_content_publish`.
Finché l'app è in sviluppo funziona solo con gli account aggiunti come tester. Per i
clienti serve la **App Review** di Meta (video dimostrativo + verifica dell'azienda),
che richiede di solito da qualche giorno a qualche settimana.

**LinkedIn**: su linkedin.com/developers crea un'app collegata alla Pagina Bitora e
aggiungi i prodotti "Sign In with LinkedIn using OpenID Connect" e "Share on LinkedIn".
Come redirect URI metti `{APP_URL}/oauth/linkedin/callback`. I token durano 60 giorni,
poi l'account risulta "Da ricollegare". Per pubblicare sulle **pagine aziendali** serve
la Community Management API, che LinkedIn approva su richiesta: a quel punto si aggiungono
gli scope in `LINKEDIN_SCOPES`.

**Stripe**:

1. Crea tre prodotti con un Price mensile ricorrente e copia i `price_...` in `STRIPE_PRICE_*`.
2. Crea un webhook verso `{APP_URL}/webhooks/stripe` con gli eventi
   `checkout.session.completed`, `customer.subscription.created`,
   `customer.subscription.updated` e `customer.subscription.deleted`. Copia il signing
   secret in `STRIPE_WEBHOOK_SECRET`.
3. Attiva il Customer Portal, permettendo cambio piano, disdetta e fatture.

Gli sconti dell'admin creano un coupon e lo applicano all'abbonamento. I regali invece
non passano da Stripe: il piano vale fino alla data scelta, senza addebiti.

**Higgsfield**: chiave API dalla console nel formato `KEY_ID:KEY_SECRET`. Per le
immagini il modello predefinito è `bytedance/seedream/v4/text-to-image`, quello
dell'esempio ufficiale. Per i video va messo in `HIGGSFIELD_VIDEO_MODEL` l'id del
modello image-to-video scelto dalla console: non sono riuscito a verificarne uno dalla
documentazione, quindi senza questa variabile i video restano spenti.

**ElevenLabs**: `ELEVENLABS_API_KEY` più una voce predefinita (`ELEVENLABS_VOICE_ID`).
L'utente può scegliere tra tutte le voci del tuo account. Gli mp3 vengono salvati in
`MEDIA_DIR` con un nome casuale e serviti da `/media/...`.

## Sicurezza

- Password utenti con scrypt. Sessioni con cookie HttpOnly e SameSite=Lax (Secure in
  https), salvate nel database solo come hash. Massimo 8 tentativi di login sbagliati
  ogni 15 minuti.
- Contro il CSRF: le API accettano scritture solo in JSON e dalla propria origine.
  Ogni collegamento OAuth ha uno `state` monouso legato all'utente.
- Webhook Stripe verificati con la firma HMAC e la tolleranza di tempo; ogni evento è
  elaborato una volta sola.
- Pagine servite con una Content Security Policy senza script inline.
- Token social cifrati con `SECRET_KEY`.

## Struttura

```
src/server.ts            HTTP, file statici, CSP, CSRF
src/config.ts            variabili d'ambiente e integrazioni attive
src/db.ts                SQLite (node:sqlite) e schema
src/auth.ts              utenti, password, sessioni, impersonazione, registro
src/plans.ts             piani, limiti, consumi
src/accounts.ts          account social con segreti cifrati
src/billing/stripe.ts    checkout, portale, webhook, sconti
src/oauth/               Meta, LinkedIn, state CSRF
src/media/               Higgsfield, ElevenLabs, libreria file
src/providers/           pubblicazione: Upload-Post, e diretta Bluesky, Facebook, Instagram, LinkedIn
src/routes/              auth, app, connect (OAuth + billing), admin
public/                  interfaccia (index.html, app.css, app.js, font)
test/                    unit + integrazione dell'intera API
```

## Limiti noti

- Le chiamate vere a Meta, LinkedIn, Stripe, Higgsfield ed ElevenLabs sono provate solo
  contro servizi simulati: da questo ambiente quei siti non sono raggiungibili. Il primo
  giro con le chiavi vere va fatto in staging.
- Il contratto di Higgsfield è ricavato dal loro SDK ufficiale, perché la documentazione
  non era leggibile da qui.
- Niente programmazione a orario: si pubblica subito.
- Collegamento diretto: Bluesky e LinkedIn pubblicano solo testo e immagini (LinkedIn solo
  testo). Tramite Upload-Post tutti i social accettano foto e video (YouTube solo video).
- Upload-Post è provato contro un servizio simulato costruito sulla loro specifica OpenAPI.
- Instagram vuole file con un URL pubblico https: in produzione `APP_URL` deve essere https.
