# Social Publisher (prototipo)

Il cliente (o Bitora per lui) collega i suoi account social, scrive un brief,
l'AI prepara un post adatto a ogni piattaforma, si controlla e si pubblica.

Prima versione: **prendiamo account e password e facciamo noi il login sulle API
che pubblicano**. Qui sotto il punto su quanto regge questa idea.

## Funziona con utente e password?

| Piattaforma           | Utente + password via API | Cosa serve davvero                                           | Stato nel prototipo                             |
| --------------------- | ------------------------- | ------------------------------------------------------------ | ----------------------------------------------- |
| **Bluesky**           | ✅ Sì, ufficialmente      | Handle + password (meglio una App Password)                  | Login, testo, link/hashtag cliccabili, immagine |
| **Facebook (Pagina)** | ❌ No                     | Page Access Token OAuth + ID pagina                          | Testo e foto, col token incollato a mano        |
| **Instagram**         | ❌ No                     | Account Business/Creator collegato a una Pagina + token Meta | Foto + didascalia, col token incollato a mano   |
| **LinkedIn**          | ❌ No                     | Token OAuth (`w_member_social` / `w_organization_social`)    | Solo testo, col token incollato a mano          |

In breve: **con la password funziona solo Bluesky.** Meta (Facebook, Instagram) e
LinkedIn non hanno nessuna API che accetti la password: le loro API pubbliche vogliono
un token che il cliente ci concede con il pulsante "Continua con Facebook / LinkedIn"
(OAuth). L'unico modo di usare la password lì è fingersi l'app ufficiale o un browser
(librerie non ufficiali o automazione con Playwright), e non l'ho fatto apposta:

- è vietato dai termini di servizio, e chi rischia il ban è **l'account del cliente**;
- Instagram e Facebook bloccano spesso i login da IP di server (verifica via SMS/email,
  "abbiamo rilevato un accesso sospetto"), quindi si rompe proprio quando serve;
- con la 2FA attiva il login non si completa senza il cliente;
- tenere le password vere dei clienti ci rende responsabili di dati molto sensibili (GDPR).

Il prototipo quindi ha già la forma giusta per tutte e due le strade: ogni piattaforma
dichiara se vuole `password` o `token`, e l'interfaccia chiede il dato corretto.
Per passare a OAuth vero manca solo la pagina "Collega account" che ottiene il token
al posto del campo da incollare (serve registrare un'app su Meta for Developers, con
App Review per `pages_manage_posts` e `instagram_content_publish`, e su LinkedIn).

## Come provarlo

Serve Node 22.18 o più recente (esegue TypeScript senza build) e nessuna dipendenza.

```bash
cd apps/social-publisher
cp .env.example .env    # imposta APP_TOKEN, SECRET_KEY, eventualmente OPENAI_API_KEY
set -a; . ./.env; set +a
npm start               # http://127.0.0.1:4400
```

Prova veloce da terminale, senza interfaccia (il segreto passa da variabile, non resta
nella history):

```bash
SOCIAL_SECRET='xxxx-xxxx-xxxx-xxxx' npm run cli -- verify bluesky nome.bsky.social
SOCIAL_SECRET='xxxx-xxxx-xxxx-xxxx' npm run cli -- post bluesky nome.bsky.social "Primo post dal prototipo"
OPENAI_API_KEY=sk-... npm run cli -- generate bluesky,instagram "serata pizza venerdì"
```

Senza `OPENAI_API_KEY` l'app funziona lo stesso: il brief diventa il testo del post.

## Cosa fa

- **Account**: al salvataggio prova subito il login; se non entra, non lo salva.
  Password e token sono cifrati su disco (AES-256-GCM, chiave `SECRET_KEY`) e non
  tornano mai al browser. Pulsante "Verifica" per ricontrollare un account.
- **AI**: un brief → un post per piattaforma, con stile e limite di caratteri di ognuna
  (Bluesky 300, Instagram 2.200, …). Non inventa prezzi o date. Se sfora, il testo viene
  tagliato su una parola intera.
- **Pubblica**: testi modificabili prima di pubblicare, "Prova senza pubblicare" per
  controllare limiti e immagini obbligatorie, ogni account va per conto suo (un errore
  su uno non blocca gli altri), storico con link ai post.

## Struttura

```
src/server.ts          API + interfaccia (node:http, protetta da APP_TOKEN)
src/ai.ts              prompt e chiamata OpenAI
src/publish.ts         pubblicazione in parallelo con controlli
src/store.ts           account e storico su file JSON, segreti cifrati
src/crypto.ts          AES-256-GCM
src/providers/         bluesky.ts, meta.ts (facebook + instagram), linkedin.ts
src/cli.ts             prove da terminale
public/index.html      interfaccia
test/core.test.ts      npm test
```

## Limiti noti del prototipo

- Dati su file JSON: per più utenti/clienti va spostato su PostgreSQL (stesso DB del sito).
- Niente programmazione a orario: si pubblica subito.
- Un solo token di accesso all'interfaccia, pensato per uso interno Bitora.
- Le chiamate reali a Bluesky, Meta e LinkedIn sono state provate solo con server
  simulati: vanno verificate con un account vero.
