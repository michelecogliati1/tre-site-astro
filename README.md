# TRE — sito del Ristorante Pizzeria TRE

Sito di `https://www.ristorantepizzeriatre.it`, Ristorante Pizzeria TRE a Merate (LC).
Astro 5 in modalità server, deploy su Vercel. Menù, popup e cene passate arrivano da Google Sheets;
il form preventivi invia via Brevo; prenotazioni e asporto arrivano da GloriaFood.

## Comandi (da PowerShell usa `npm.cmd`)

| Comando | Cosa fa |
|---|---|
| `npm.cmd install` | Installa le dipendenze |
| `npm.cmd run dev` | Avvia il sito in locale su `http://localhost:4321` |
| `npm.cmd run build` | Crea la build di produzione |
| `npm.cmd run preview` | Mostra la build in locale |

Le chiavi e gli indirizzi dei servizi stanno nelle Environment Variables di Vercel, non nel repository.
Regole di lavoro per Claude: `CLAUDE.md`.
