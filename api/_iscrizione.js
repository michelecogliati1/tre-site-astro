// ═══════════════════════════════════════════════════════════════════════
// Iscrizione alle anteprime del TRE (cene a tema, piatti fuori lista, feste,
// idee regalo) con doppia conferma. Stesso flusso del sito del Ristorante
// Passone v2 (src/lib/iscrizione.ts), adattato al TRE e al suo account Brevo.
//
// Il file comincia con «_»: Vercel non lo pubblica come funzione, lo usano
// solo api/iscrizione.js e api/conferma-iscrizione.js.
//
//   1. POST /api/iscrizione            dati controllati → email «conferma la
//                                      tua iscrizione» con un link
//   2. clic nel link                   /iscrizione-cene-a-tema/#t=…
//   3. la pagina fa POST /api/conferma-iscrizione con il codice → contatto
//      creato o aggiornato in Brevo, nella lista BREVO_LISTA_CENE
//
// IL CODICE NEL LINK è cifrato (AES-256-GCM) con ISCRIZIONE_SEGRETO: da fuori
// è illeggibile e non si può falsificare. Sta dopo il «#», quindi non arriva
// mai al server nei log, e un antivirus della posta che apre il link non
// conferma niente: la conferma parte solo dal JavaScript della pagina.
// Finché nessuno clicca, in Brevo non entra niente.
//
// VARIABILI (su Vercel, mai nel codice):
//   BREVO_API_KEY        chiave dell'account Brevo del TRE (la stessa dei preventivi)
//   ISCRIZIONE_SEGRETO   almeno 32 caratteri casuali
//   BREVO_LISTA_CENE     numero della lista delle anteprime nell'account del TRE
//   BREVO_SENDER_EMAIL   mittente (default info@ristorantepizzeriatre.it)
//   BREVO_SANDBOX=si     solo per prove: Brevo controlla la richiesta e non invia
// ═══════════════════════════════════════════════════════════════════════
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

export const CONTATTI = {
  via: 'Via Statale, 44',
  citta: '23807 Merate (LC)',
  telefono: '+39 039 990 9913',
  email: 'info@ristorantepizzeriatre.it',
};

/** Gli stessi attributi booleani del modulo Brevo del TRE. Elenco chiuso. */
export const PREFERENZE = [
  { attributo: 'CENE_TEMA', etichetta: 'Cene a tema', nota: 'il menù e la data della prossima serata' },
  { attributo: 'PIATTI_FUORI_LISTA', etichetta: 'Piatti fuori lista', nota: 'le specialità di stagione' },
  { attributo: 'FESTE_NAZIONALI', etichetta: 'Feste', nota: 'Natale, Capodanno, Pasqua' },
  { attributo: 'IDEE_REGALO', etichetta: 'Idee regalo', nota: 'buoni e regali per le occasioni speciali' },
];

/** Da dove arriva l'iscrizione: elenco chiuso, il resto diventa «sito». */
const FONTI = ['piede', 'cene-a-tema', 'sito'];
export function leggiFonte(v) {
  return typeof v === 'string' && FONTI.includes(v) ? v : 'sito';
}

/** Il link resta valido 7 giorni. */
export const VALIDITA_MS = 7 * 24 * 60 * 60 * 1000;

export function variabile(nome) {
  const v = process.env[nome];
  return typeof v === 'string' ? v.trim() : '';
}

/** Numero della lista Brevo, 0 se manca: nel TRE non c'è un valore di default. */
export function listaAnteprime() {
  const n = Number(variabile('BREVO_LISTA_CENE'));
  return Number.isInteger(n) && n > 0 ? n : 0;
}

export function configurato() {
  return Boolean(variabile('BREVO_API_KEY')) && variabile('ISCRIZIONE_SEGRETO').length >= 32 && listaAnteprime() > 0;
}

// ─── Pulizia dei campi ───
export function testo(v, max) {
  return String(v ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
export function emailValida(v) {
  return v.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
}
/** Numero WhatsApp in forma internazionale. «351 770 1704» → «+393517701704». Vuoto se non sembra un cellulare. */
export function normalizzaWhatsapp(v) {
  let s = String(v ?? '').trim().replace(/[\s().\/-]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (/^3\d{8,9}$/.test(s)) s = '+39' + s;
  return /^\+\d{8,15}$/.test(s) ? s : '';
}

/** Corpo JSON della richiesta, sia già letto da Vercel sia come testo. */
export function leggiCorpo(req) {
  const b = req.body;
  if (b && typeof b === 'object') return b;
  if (typeof b === 'string') {
    try { return JSON.parse(b); } catch { return null; }
  }
  return null;
}

/** Indirizzo del sito da cui arriva la richiesta (anteprima Vercel, dominio vero o localhost). */
export function origine(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'www.ristorantepizzeriatre.it').split(',')[0].trim();
  const locale = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  const proto = String(req.headers['x-forwarded-proto'] || (locale ? 'http' : 'https')).split(',')[0].trim();
  return `${proto}://${host}`;
}

// ─── Codice cifrato ───
function chiave() {
  const segreto = variabile('ISCRIZIONE_SEGRETO');
  if (segreto.length < 32) throw new Error('ISCRIZIONE_SEGRETO assente o troppo corto');
  return createHash('sha256').update(segreto).digest();
}
const b64url = (b) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const daB64url = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

export function cifra(i) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chiave(), iv);
  const dati = Buffer.concat([c.update(JSON.stringify(i), 'utf8'), c.final()]);
  return b64url(Buffer.concat([iv, c.getAuthTag(), dati]));
}

/** Il contenuto del codice, oppure null se è stato alterato o non è nostro. */
export function decifra(codice) {
  try {
    const b = daB64url(codice);
    if (b.length < 29 || b.length > 4000) return null;
    const d = createDecipheriv('aes-256-gcm', chiave(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    const i = JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
    return typeof i?.email === 'string' && typeof i?.creata === 'number' ? i : null;
  } catch {
    return null;
  }
}

// ─── Brevo ───
export async function chiamaBrevo(percorso, corpo) {
  const headers = {
    'api-key': variabile('BREVO_API_KEY'),
    'content-type': 'application/json',
    accept: 'application/json',
  };
  // Prova senza invio vero: Brevo controlla la richiesta e la scarta.
  if (variabile('BREVO_SANDBOX') === 'si') headers['X-Sib-Sandbox'] = 'drop';
  return fetch('https://api.brevo.com/v3' + percorso, { method: 'POST', headers, body: JSON.stringify(corpo) });
}

export function rispondi(res, status, body) {
  res.setHeader('cache-control', 'no-store');
  return res.status(status).json(body);
}

// ─── Email «conferma la tua iscrizione» ───
// Colori del TRE scritti in chiaro (nelle email non esistono variabili CSS); Arial al posto di
// Rajdhani. Arancione solo sul pulsante, con il testo bianco. Fondo chiaro anche con il tema scuro.
const esc = (v) =>
  String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export function emailConferma(i, link) {
  const scelte = PREFERENZE.filter((p) => i.preferenze.includes(p.attributo));
  const elenco = scelte
    .map((p) => `<li style="margin:0 0 6px">${esc(p.etichetta)} <span class="tenue" style="color:#666666">· ${esc(p.nota)}</span></li>`)
    .join('');
  const html = `<!doctype html><html lang="it" style="color-scheme:light only"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">
<style>
:root{color-scheme:light only;supported-color-schemes:light only}
body,.sfondo{background-color:#F9FAFA!important}
@media (prefers-color-scheme:dark){body,.sfondo{background-color:#F9FAFA!important}.carta{background-color:#FFFFFF!important}.testo{color:#333333!important}.tenue{color:#666666!important}.bottone{background-color:#F4773A!important;color:#FFFFFF!important}}
[data-ogsb] .sfondo{background-color:#F9FAFA!important}[data-ogsb] .carta{background-color:#FFFFFF!important}[data-ogsb] .bottone{background-color:#F4773A!important}
[data-ogsc] .testo{color:#333333!important}[data-ogsc] .tenue{color:#666666!important}[data-ogsc] .bottone{color:#FFFFFF!important}
</style></head>
<body class="sfondo" bgcolor="#F9FAFA" style="margin:0;padding:0;background-color:#F9FAFA">
<table role="presentation" class="sfondo" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F9FAFA" style="background-color:#F9FAFA"><tr><td style="padding:24px 12px">
<table role="presentation" class="carta" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="max-width:560px;width:100%;margin:0 auto;background-color:#FFFFFF;border:1px solid #EEEEEE;border-radius:8px">
<tr><td class="testo" style="padding:32px 28px 8px;font:600 13px Arial,Helvetica,sans-serif;letter-spacing:.12em;color:#333333">TRE GRILL + PIZZERIA · MERATE</td></tr>
<tr><td class="testo" style="padding:4px 28px 8px;font:600 26px/1.25 Arial,Helvetica,sans-serif;color:#333333">Conferma la tua iscrizione</td></tr>
<tr><td style="padding:8px 28px 0"><div style="border-bottom:2px solid #F4773A;width:56px;line-height:0;font-size:0">&nbsp;</div></td></tr>
<tr><td class="testo" style="padding:20px 28px 8px;font:16px/1.6 Arial,Helvetica,sans-serif;color:#333333">
  Ciao ${esc(i.nome)}, grazie dell’iscrizione. Manca un passo: tocca il pulsante qui sotto per confermare che questo indirizzo è tuo.
</td></tr>
<tr><td style="padding:16px 28px 8px">
  <a href="${esc(link)}" class="bottone" style="display:inline-block;padding:14px 28px;border-radius:4px;background-color:#F4773A;color:#FFFFFF;font:700 16px Arial,Helvetica,sans-serif;letter-spacing:.06em;text-decoration:none">Confermo l’iscrizione</a>
</td></tr>
<tr><td class="testo" style="padding:16px 28px 0;font:15px/1.6 Arial,Helvetica,sans-serif;color:#333333">
  Riceverai per email e su WhatsApp:<ul style="margin:10px 0 0;padding-left:20px">${elenco}</ul>
</td></tr>
<tr><td class="tenue" style="padding:20px 28px;font:14px/1.6 Arial,Helvetica,sans-serif;color:#666666">
  Il link vale 7 giorni. Se non hai chiesto tu l’iscrizione, ignora questa email: senza conferma non ti scriveremo.
</td></tr>
<tr><td class="tenue" style="padding:16px 28px;border-top:1px solid #EEEEEE;font:12px/1.5 Arial,Helvetica,sans-serif;color:#666666">
  TRE Grill + Pizzeria · ${esc(CONTATTI.via)}, ${esc(CONTATTI.citta)} · ${esc(CONTATTI.telefono)}
</td></tr>
</table>
</td></tr></table></body></html>`;
  const testo_ = [
    `Ciao ${i.nome}, grazie dell’iscrizione alle anteprime del TRE Grill + Pizzeria.`,
    '',
    'Per confermare apri questo link (vale 7 giorni):',
    link,
    '',
    'Riceverai: ' + scelte.map((p) => p.etichetta).join(', ') + '.',
    'Se non hai chiesto tu l’iscrizione, ignora questa email.',
    '',
    `TRE Grill + Pizzeria · ${CONTATTI.via}, ${CONTATTI.citta} · ${CONTATTI.telefono}`,
  ].join('\n');
  return { oggetto: 'Conferma la tua iscrizione alle anteprime del TRE', html, testo: testo_ };
}
