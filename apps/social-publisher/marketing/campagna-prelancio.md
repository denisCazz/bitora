# Campagna pre-lancio di Bitora Social

**Obiettivo:** riempire la lista d'attesa su https://social.bitora.it prima di aprire, con
iscritti veri (email confermata) e già interessati: piccole attività della zona di Torino.

**Cosa misuriamo** (tab Admin › Lista d'attesa): iscritti confermati, iscritti nelle ultime
24 ore, quanti arrivano da un amico, e l'origine (colonna "Origine": la riempiono i link con
`utm_source`).

---

## 1. Prima di partire (da decidere / fare)

| Cosa | Perché | Chi |
| --- | --- | --- |
| **Scegliere la promessa** e scriverla in `WAITLIST_OFFER` su Coolify | È il motivo per iscriversi adesso e non dopo. Va mantenuta. | Denis |
| Chiave Resend (`RESEND_API_KEY`, `MAIL_FROM`) su Coolify | Senza email non c'è conferma dell'iscrizione né inviti automatici | Denis / Claude |
| Aggiornare l'informativa privacy di bitora.it con la lista d'attesa | Dati raccolti: email, nome, tipo di attività; finalità: invito e novità sul lancio | Denis |
| `UPLOADPOST_API_KEY` su Coolify | Serve dal primo invito in poi | Denis |
| Provare il giro completo: iscrizione → email → conferma → link amico → invito | Prima che arrivino persone vere | Claude |

**Proposta di promessa** (da confermare, ha un costo per noi):

> I primi 100 iscritti confermati hanno **2 mesi del piano Bottega in regalo** all'apertura.

Costo stimato per noi: circa 2 $ al mese di Upload-Post per cliente, più i consumi AI (testi e
immagini). Si applica dal pannello Admin › Lista d'attesa › "Invita i primi della classifica",
scegliendo Regalo = Bottega e Mesi = 2: il piano si attiva da solo quando creano l'account.

Alternative più leggere: "1 mese di Bottega in regalo" oppure "prezzo di lancio bloccato a
15 €/mese per sempre" (per questa serve un prezzo Stripe dedicato).

---

## 2. Calendario (4 settimane)

| Settimana | Tema | Canali |
| --- | --- | --- |
| 1 | **Teaser**: il problema ("i social ti rubano ore") e l'annuncio | Instagram, Facebook, LinkedIn Bitora; WhatsApp ai clienti |
| 2 | **Demo**: video schermo di 30 secondi, idea → 3 post pronti | Reel, LinkedIn, Google Business |
| 3 | **Passaparola**: "porta un amico e sali in classifica" | Storie, email agli iscritti, partner locali |
| 4 | **Conto alla rovescia** e primi inviti | Tutti; inviti a scaglioni di 20-50 |

Ritmo consigliato: 3 post a settimana per social + 2-3 storie. Ogni link con il suo
`utm_source` (vedi sezione 5), così nella lista vediamo quale canale funziona.

Il trucco migliore: **i post della campagna li scrive Bitora Social stesso**. Lo diciamo nel
post ("questo post l'ha scritto Bitora Social in 20 secondi"): è la demo più convincente.

---

## 3. Testi pronti

### Settimana 1: teaser

**Instagram / Facebook** (immagine: la grafica `og.png` o uno screenshot della landing)

> Quanto tempo perdi per un post? 🤯
> Pensare cosa scrivere, adattarlo per Instagram, poi per Facebook, poi gli hashtag…
>
> Stiamo per lanciare **Bitora Social**: scrivi l'idea in due righe, l'AI prepara il post giusto
> per ogni social, tu controlli e pubblichi. Fatto.
>
> La lista d'attesa è aperta: chi si iscrive ora entra per primo.
> 👉 Link in bio
>
> #socialmedia #piccoleimprese #torino #carmagnola #marketinglocale

**LinkedIn**

> Chi ha un'attività lo sa: i social servono, ma il tempo per curarli non c'è mai.
>
> Per questo in Bitora abbiamo costruito **Bitora Social**. Scrivi l'idea come la diresti a un
> collega ("sabato apriamo anche il pomeriggio"), e l'AI prepara un post diverso per LinkedIn,
> Instagram, Facebook e TikTok, ognuno con il suo tono. Tu controlli e pubblichi, tutto da un
> posto.
>
> Lo apriamo a piccoli gruppi. Se vuoi essere tra i primi:
> https://social.bitora.it/?utm_source=linkedin&utm_medium=social&utm_campaign=prelancio

**WhatsApp ai clienti Bitora** (messaggio personale, uno a uno)

> Ciao [nome], sono Denis di Bitora. Stiamo per lanciare uno strumento che penso possa farti
> risparmiare parecchio tempo sui social: scrivi l'idea e ti prepara i post per Instagram,
> Facebook e gli altri. Ti va di entrare tra i primi? Ti basta lasciare l'email qui:
> https://social.bitora.it/?utm_source=whatsapp&utm_medium=diretto&utm_campaign=prelancio

### Settimana 2: demo

**Reel / TikTok / Short** (registrazione schermo 25-30 s, voce o testo a schermo)

1. "Ho un bar. Devo annunciare il quiz di giovedì." (si scrive l'idea)
2. "Scrivi i post" → compaiono le anteprime Instagram, Facebook, LinkedIn
3. "Una foto?" → Studio, foto creata con l'AI
4. "Pubblica" → fatto. Testo a schermo: "20 secondi. Lista d'attesa: link in bio"

Didascalia:

> 20 secondi, 3 social, zero mal di testa ⏱️
> Questo è Bitora Social. Lista d'attesa aperta, link in bio.

**Google Business (profilo Bitora)**

> Novità da Bitora: Bitora Social, lo strumento che scrive e pubblica i post per i social della
> tua attività. Lista d'attesa aperta su social.bitora.it

### Settimana 3: passaparola

**Storia Instagram** (sticker link)

> Iscritto alla lista? Hai un link tutto tuo 🔗
> Ogni amico che si iscrive con il tuo link ti fa salire in classifica.
> Chi sale, entra prima.

**Email agli iscritti** (da mandare a mano o con Resend, solo agli iscritti confermati)

Oggetto: *Vuoi entrare prima? Ecco come*

> Ciao [nome],
> grazie di essere nella lista di Bitora Social. Apriamo a piccoli gruppi, in ordine di
> classifica. Per salire basta condividere il tuo link personale (lo trovi tornando su
> social.bitora.it dallo stesso telefono o computer): ogni amico che si iscrive e conferma ti
> fa salire.
> A presto, Denis

**Partner locali** (associazioni di commercianti, coworking, commercialisti della zona):
proporre un post o una mail ai loro iscritti con un link dedicato
(`utm_source=nome-partner`). In cambio: i loro associati salgono in cima alla lista.

### Settimana 4: conto alla rovescia

> Mancano 7 giorni ⏳ Venerdì mandiamo i primi inviti di Bitora Social.
> Non sei ancora in lista? Sei in tempo: link in bio.

> Ci siamo 🚀 I primi inviti sono partiti. Controlla la tua email (anche in Promozioni).
> Non sei ancora dentro? La lista resta aperta: entriamo tutti, un gruppo alla volta.

---

## 4. Offline

- **Volantino A5 / biglietto** con QR code verso
  `https://social.bitora.it/?utm_source=volantino&utm_medium=offline&utm_campaign=prelancio`
  da lasciare ai clienti Bitora e nei locali partner.
- Ogni incontro con un cliente: 30 secondi di demo dal telefono.

## 5. Link con tracciamento

Sempre `https://social.bitora.it/?utm_source=CANALE&utm_medium=TIPO&utm_campaign=prelancio`

| Canale | utm_source | utm_medium |
| --- | --- | --- |
| Instagram (bio, storie) | instagram | social |
| Facebook | facebook | social |
| LinkedIn | linkedin | social |
| WhatsApp | whatsapp | diretto |
| Email ai clienti | email-clienti | email |
| Google Business | google-business | local |
| Volantino / QR | volantino | offline |
| Partner | nome del partner | partner |
| Inserzioni Meta | meta-ads | paid |

## 6. Pubblicità a pagamento (facoltativa)

Inserzioni Meta (Instagram + Facebook) con obiettivo "Traffico", pubblico: titolari di piccole
attività, provincia di Torino, 25-60 anni. Budget di prova: 7-10 € al giorno per 10 giorni,
creatività = il Reel della settimana 2. Si tiene se il costo per iscritto confermato resta
sotto i 3-4 €.

## 7. Apertura a scaglioni

1. Giorno 1: primi 20 della classifica (con il regalo scelto). Raccogliere le loro impressioni.
2. Ogni 3-4 giorni: altri 30-50, finché va tutto liscio.
3. Quando non ci sono problemi: `PRELAUNCH` spento su Coolify, iscrizioni aperte a tutti. Chi
   è ancora in lista riceve comunque l'invito con il regalo.
