# TRE — regole di progetto

Sito del Ristorante Pizzeria TRE a Merate (LC): grill, pizzeria con forno a legna, cucina tradizionale.
Dominio: `https://www.ristorantepizzeriatre.it`. Solo italiano.

## Ambiente

- Astro 5 con `output: 'server'` e adapter `@astrojs/vercel`. Node 24. Deploy su Vercel.
- Repository: `github.com/michelecogliati1/tre-site-astro`, branch di lavoro `main`.
  I branch `staging` e `preview` sono fermi ai primi commit: non usarli.
- **Usa sempre `npm.cmd`, mai `npm`.** PowerShell blocca gli script `.ps1` non firmati.
- Dev server: `npm.cmd run dev` → `http://localhost:4321`
- Build: `npm.cmd run build` · anteprima della build: `npm.cmd run preview`
- **Niente commit né push di tua iniziativa.** Verifica in locale, poi decide l'utente.

## Brand

Il Brand Manual del gruppo **non copre TRE**: vedi la sezione TRE in
`C:\dev\PASSONE\10. Brand guidelines\brand-manual.md` (§9 e «Da decidere»).
Finché non c'è un brand TRE deciso, non introdurre colori, font o claim nuovi:
segui quello che il sito usa già (`public/css/style.css`: Rajdhani, arancio `#F4773A`).
Non applicare a TRE i colori o i font del Ristorante Passone.

## Struttura

```
src/
  layouts/Layout.astro            → head, SEO, canonical, Open Graph, Header + Footer
  components/Header.astro         → navigazione con tendine
  components/Footer.astro         → newsletter, contatti
  components/AnnouncementBanner   → striscia sopra la testata, chiudibile
  components/EventPopup           → popup eventi, una volta per sessione, dati da Google Sheet
  components/CapacityBanner       → date al completo, via Google Apps Script
  utils/googleSheets.ts           → menù, popup/banner e cene passate da Google Sheets
  templates/cena-passata-template → pagine delle cene passate (slug = slug nel foglio)
  pages/                          → una cartella per pagina, con index.astro
  pages/sitemap.xml.ts            → sitemap XML dinamica (c'è anche /sitemap/ in HTML)
api/
  send-preventivo.js              → form preventivi, invio via Brevo
  gloriafood-webhook.js           → prenotazioni tavoli e asporto da GloriaFood → Google Sheets, alert soglie
public/
  css/style.css, css/seo-pages.css, js/main.js, img/<pagina>/, llm.txt, robots.txt
```

**Pagine:** home, menù (`menu-alla-carta`, `menu-pizze`, `menu-del-giorno`, `menu-asporto`),
`ordine-asporto`, `prenotazione-tavolo`, `cene-a-tema` (+ una cartella per serata),
`iscrizione-cene-a-tema`, `eventi/` (compleanni, lauree, anniversari, battesimi-comunioni-cresime,
meeting-cene-aziendali), sette pagine `preventivo-*`, `tradizione/` (chef, impasti, ingredienti,
ricette, territorio), landing SEO (`cucina-tradizionale`, `forno-a-legna`, `ristorante-lecco`),
`chi-siamo`, `contatti`, privacy e cookie policy, 404.
Le pagine `TEST-*` sono prove: non linkarle.

## Regole

- **Redirect:** quelli storici stanno in `vercel.json`. Per una pagina indicizzata con slash finale
  non usare `vercel.json` né i `redirects` di Astro: si usa una pagina-tombstone con
  `Astro.redirect()` (vedi la nota in `astro.config.mjs` e `src/pages/compleanni/index.astro`).
- Gli endpoint stanno in `api/` alla root: ci sono stati spostati apposta (commit `115f721`).
  Non spostarli senza chiedere.
- URL in minuscolo, con trattini e slash finale, come quelli esistenti.
- CSS: c'è un foglio globale (`public/css/style.css`) ma molte pagine hanno un blocco `<style>`.
  Segui lo schema del file che stai toccando e riusa le variabili di `style.css`.
- Immagini WebP in `public/img/<pagina>/`, nomi lunghi descrittivi
  (`...-ristorante-pizzeria-tre-merate-....webp`), con `width` e `height`.
- Molti contenuti (menù, popup, cene passate, soglie) arrivano da Google Sheets:
  prima di cambiare un testo nel codice controlla che non venga dal foglio.

## Sicurezza

Le chiavi (Brevo, Resend, Google, GloriaFood) vivono nelle Environment Variables di Vercel.
Non scriverle mai nel codice. `.env` è in `.gitignore` e ci resta.
Mai inviare email reali di prova dal form preventivi senza chiedere.
