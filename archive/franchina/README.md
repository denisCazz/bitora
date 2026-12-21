# Caso archiviato: Società Agricola Franchina (App Sbarre & Varchi)

Tolto dal sito per ora. Questa cartella è fuori da `src/`, quindi niente qui viene
compilato o pubblicato. La pagina `/progetti/accessi-aziendali-franchina/` oggi fa un
redirect 301 a `/aziende-agricole/` (vedi `redirects` in `astro.config.mjs`).

## Cosa c'è qui

- `caseStudy.ts`: la voce del caso studio, com'era in `src/data/caseStudies.ts`.
- `FranchinaPromo.astro`: la sezione "passo dopo passo" della pagina del caso
  (era in `src/components/ui/`).
- `AccessMock.franchina.astro`: il mockup accessi con foto del varco, logo e nome del
  cliente. Quello in `src/components/ui/AccessMock.astro` è ora generico.

Le immagini restano in `public/` e non sono usate da nessuna pagina:
`public/work/franchina-varco.webp`, `public/work/franchina-logo.webp`,
`public/og/accessi-aziendali-franchina.jpg`.

## Come ripristinarlo

1. Rimetti `franchinaCaseStudy` in testa all'array `caseStudies` in
   `src/data/caseStudies.ts`.
2. In `src/data/work.ts` rimetti in `meta`:
   `'accessi-aziendali-franchina': { mock: 'access', og: '/og/accessi-aziendali-franchina.jpg', kinds: ['app', 'software'] }`
   e in `showcaseShots` `{ src: '/work/franchina-varco.webp', name: 'Sbarre Franchina' }`.
3. In `src/data/clients.ts` rimetti il cliente (logo `/work/franchina-logo.webp`,
   tier `premium`, location `Carmagnola`).
4. Sposta `FranchinaPromo.astro` in `src/components/ui/` (correggi l'import a
   `../../data/services`) e in `src/pages/progetti/[slug].astro` reimporta il
   componente, ripristina `isFranchina`, `topic = 'sbarre'` per quel caso, i bottoni
   in hero (`#passo-dopo-passo`, `/contattaci/?topic=sbarre`) e `<FranchinaPromo />`
   dopo i risultati. Lo stato precedente è nel commit che ha creato questa cartella
   (`git log -- archive/franchina`).
5. Togli il redirect e la voce in `SITEMAP_EXCLUDE` in `astro.config.mjs`.
6. Se vuoi, ripunta i link "App Sbarre & Varchi" (header, footer, servizi, lavori,
   llms.txt) alla pagina del caso.
