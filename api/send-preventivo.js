/**
 * Vercel Serverless Function - Invio Preventivi TRE
 * API endpoint per invio email preventivi tramite Brevo
 *
 * Endpoint: POST /api/send-preventivo
 *
 * ENV VARIABLES (tutte opzionali tranne BREVO_API_KEY):
 *   BREVO_API_KEY          (obbligatoria) chiave API Brevo
 *   PREVENTIVO_RECIPIENTS  destinatari, separati da virgola.
 *                          Formato: "email|Nome, email2|Nome 2" (il |Nome è opzionale)
 *                          Se assente usa i destinatari di default qui sotto.
 *   BREVO_SENDER_EMAIL     indirizzo mittente (default: info@ristorantepizzeriatre.it)
 *   BREVO_SENDER_NAME      nome mittente (default: Sito Web TRE)
 *
 * ANTISPAM (api/_antispam.js): se il campo trappola è compilato la richiesta si scarta;
 * se nome, cognome o messaggio sembrano lettere a caso arriva solo allo staff, con
 * «[Sospetto spam]» nell'oggetto e senza conferma al mittente.
 */
import { campiCasuali, trappolaCompilata } from './_antispam.js';

// --- Default: identici al comportamento attuale, usati se le env var non ci sono ---
const DEFAULT_RECIPIENTS = 'info@ristorantepizzeriatre.it|Ristorante Pizzeria TRE,michelecogliati1@gmail.com|Test Michele';
const DEFAULT_SENDER_EMAIL = 'info@ristorantepizzeriatre.it';
const DEFAULT_SENDER_NAME = 'Sito Web TRE';

/**
 * Converte la stringa dei destinatari nel formato richiesto da Brevo.
 * "a@b.it|Nome, c@d.it" -> [{email:'a@b.it', name:'Nome'}, {email:'c@d.it'}]
 */
function parseRecipients(raw) {
  return String(raw || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [email, name] = entry.split('|').map((part) => (part || '').trim());
      return name ? { email, name } : { email };
    })
    .filter((r) => r.email && r.email.includes('@'));
}

/**
 * Classifica l'errore Brevo in un codice semantico.
 * Serve per loggare e per far capire al frontend che tipo di problema e'.
 */
function classifyBrevoError(status, body) {
  const code = (body && body.code) || '';
  const message = String((body && body.message) || '');

  if (status === 401 && /unrecognised IP|unauthorised IP|authorised_ips/i.test(message)) {
    return 'BREVO_IP_BLOCKED';
  }
  if (status === 401 || code === 'unauthorized') return 'BREVO_AUTH';
  if (/sender/i.test(message) || /not.*valid.*sender/i.test(message)) return 'BREVO_SENDER';
  if (status === 402 || /credit/i.test(message)) return 'BREVO_QUOTA';
  if (status === 429) return 'BREVO_RATE_LIMIT';
  if (/blacklist|blocked/i.test(message)) return 'BREVO_RECIPIENT_BLOCKED';
  if (status >= 500) return 'BREVO_SERVER';
  return 'BREVO_ERROR';
}

/** Ritenta solo su errori transitori: mai su 4xx (tranne 429). */
function isRetryable(status) {
  return status === 429 || status >= 500;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const SITE_URL = 'https://www.ristorantepizzeriatre.it';

/**
 * Email di conferma al cliente: "abbiamo ricevuto la tua richiesta".
 * HTML inline (niente template Brevo), tabelle e stili inline per Gmail/Outlook.
 */
function buildConfermaCliente({ esc, nome, eventoText, dataFormattata, servizioText, partecipantiText, messaggio }) {
  const riga = (label, value) => `
              <tr>
                <td style="padding:10px 0;border-bottom:1px solid #F1E4DA;font-size:14px;color:#8A7F78;width:45%;">${label}</td>
                <td style="padding:10px 0;border-bottom:1px solid #F1E4DA;font-size:15px;color:#333333;font-weight:bold;">${esc(value)}</td>
              </tr>`;

  const html = `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <!-- Solo tema chiaro: i client che rispettano questi segnali non applicano la dark mode -->
  <meta name="color-scheme" content="light only">
  <meta name="supported-color-schemes" content="light only">
  <title>Abbiamo ricevuto la tua richiesta</title>
  <style>
    :root { color-scheme: light only; supported-color-schemes: light only; }
    /* Apple Mail / iOS e client che applicano la media query: stessi colori del tema chiaro */
    @media (prefers-color-scheme: dark) {
      body, .bg-page { background-color: #FFF5ED !important; }
      .bg-white { background-color: #FFFFFF !important; }
      .bg-orange { background-color: #F4773A !important; }
      .bg-dark { background-color: #333333 !important; }
      .bg-note { background-color: #FFF5ED !important; }
      .txt-dark, .txt-dark p, .txt-dark td, .txt-dark h1, .txt-dark strong { color: #333333 !important; }
    }
    /* Outlook.com / Outlook app: blocca la sovrascrittura dei colori */
    [data-ogsc] .txt-dark, [data-ogsc] .txt-dark p, [data-ogsc] .txt-dark h1, [data-ogsc] .txt-dark strong { color: #333333 !important; }
    [data-ogsb] .bg-page { background-color: #FFF5ED !important; }
    [data-ogsb] .bg-white { background-color: #FFFFFF !important; }
    [data-ogsb] .bg-orange { background-color: #F4773A !important; }
    [data-ogsb] .bg-dark { background-color: #333333 !important; }
  </style>
</head>
<body class="bg-page" bgcolor="#FFF5ED" style="margin:0;padding:0;background:#FFF5ED;font-family:Arial,Helvetica,sans-serif;color:#333333;color-scheme:light only;">
  <div style="display:none;max-height:0;overflow:hidden;">Grazie ${esc(nome)}, la tua richiesta di preventivo è arrivata: ti rispondiamo al più presto.</div>
  <table role="presentation" class="bg-page" bgcolor="#FFF5ED" width="100%" cellpadding="0" cellspacing="0" style="background-color:#FFF5ED;background-image:linear-gradient(#FFF5ED,#FFF5ED);">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" class="bg-white txt-dark" bgcolor="#FFFFFF" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#FFFFFF;background-image:linear-gradient(#FFFFFF,#FFFFFF);color:#333333;border-radius:12px;overflow:hidden;">
          <tr>
            <td align="center" class="bg-orange" bgcolor="#F4773A" style="background-color:#F4773A;background-image:linear-gradient(#F4773A,#F4773A);padding:28px 24px;">
              <img src="${SITE_URL}/img/brand/favicon-192x192.png" width="72" height="72" alt="TRE Grill + Pizzeria" style="display:block;border:0;border-radius:12px;">
              <div style="margin-top:12px;font-size:13px;letter-spacing:2px;color:#FFE0CC;text-transform:uppercase;">TRE Grill + Pizzeria · Merate</div>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 28px 8px;">
              <h1 style="margin:0 0 16px;font-size:24px;line-height:1.3;color:#333333;">Grazie ${esc(nome)}, abbiamo ricevuto la tua richiesta!</h1>
              <p style="margin:0 0 12px;font-size:16px;line-height:1.6;">Ci occupiamo noi del resto: il nostro staff sta già guardando i dettagli e ti contatterà <strong>al più presto</strong> con una proposta su misura.</p>
              <p style="margin:0;font-size:16px;line-height:1.6;">Ecco un riepilogo di quello che ci hai inviato:</p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px 8px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${riga('Evento', eventoText)}${riga('Data', dataFormattata)}${riga('Servizio', servizioText)}${riga('Partecipanti', partecipantiText)}
              </table>
              ${messaggio ? `
              <div class="bg-note" style="margin-top:16px;padding:14px 16px;background-color:#FFF5ED;background-image:linear-gradient(#FFF5ED,#FFF5ED);border-left:4px solid #F4773A;border-radius:4px;font-size:14px;line-height:1.6;color:#555555;">
                <div style="font-size:12px;color:#8A7F78;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">Il tuo messaggio</div>
                ${esc(messaggio).replace(/\n/g, '<br>')}
              </div>` : ''}
            </td>
          </tr>
          <tr>
            <td style="padding:24px 28px 8px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;">Hai bisogno di aggiungere qualcosa o hai fretta? Rispondi a questa email oppure contattaci direttamente:</p>
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="padding:0 8px 8px 0;">
                    <a href="tel:+390399909913" class="bg-orange" style="display:inline-block;width:100px;text-align:center;background-color:#F4773A;background-image:linear-gradient(#F4773A,#F4773A);color:#FFFFFF;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 20px;border-radius:8px;">Chiamaci</a>
                  </td>
                  <td style="padding:0 0 8px 0;">
                    <a href="https://wa.me/393517701704" style="display:inline-block;width:100px;text-align:center;background-color:#25D366;background-image:linear-gradient(#25D366,#25D366);color:#FFFFFF;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 20px;border-radius:8px;">WhatsApp</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 28px 32px;font-size:15px;line-height:1.6;">
              A presto,<br><strong>lo staff del TRE</strong>
            </td>
          </tr>
          <tr>
            <td align="center" class="bg-dark" bgcolor="#333333" style="background-color:#333333;background-image:linear-gradient(#333333,#333333);padding:20px 24px;font-size:12px;line-height:1.6;color:#CCCCCC;">
              <strong style="color:#FFFFFF;">TRE Grill + Pizzeria</strong><br>
              Via Statale, 44 · 23807 Merate (LC)<br>
              <a href="${SITE_URL}" style="color:#F7996B;text-decoration:none;">ristorantepizzeriatre.it</a><br>
              <span style="color:#999999;">Ricevi questa email perché hai inviato una richiesta di preventivo dal nostro sito.</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = `Grazie ${nome}, abbiamo ricevuto la tua richiesta di preventivo!

Il nostro staff ti contatterà al più presto con una proposta su misura.

RIEPILOGO
- Evento: ${eventoText}
- Data: ${dataFormattata}
- Servizio: ${servizioText}
- Partecipanti: ${partecipantiText}
${messaggio ? `\nIl tuo messaggio:\n${messaggio}\n` : ''}
Per aggiungere qualcosa rispondi a questa email, chiamaci al 039 990 9913 o scrivici su WhatsApp: https://wa.me/393517701704

A presto,
lo staff del TRE
TRE Grill + Pizzeria - Via Statale, 44 - 23807 Merate (LC)
${SITE_URL}`;

  return { html, text };
}

/**
 * Invia la conferma al cliente. Best effort: un errore qui viene solo loggato,
 * la richiesta allo staff e' gia' partita e il form deve risultare inviato.
 */
async function inviaConfermaCliente({ apiKey, sender, replyTo, to, subject, html, text }) {
  try {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'accept': 'application/json', 'api-key': apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({ sender, to: [to], replyTo, subject, htmlContent: html, textContent: text, tags: ['conferma-preventivo'] })
    });
    if (!r.ok) {
      const body = await r.json().catch(() => null);
      console.error(`[preventivo] Conferma cliente NON inviata | status=${r.status} | code=${classifyBrevoError(r.status, body)} | message=${body && body.message}`);
      return false;
    }
    const result = await r.json().catch(() => ({}));
    console.log(`[preventivo] Conferma cliente inviata | messageId=${result.messageId}`);
    return true;
  } catch (err) {
    console.error('[preventivo] Conferma cliente NON inviata | errore di rete:', err.message);
    return false;
  }
}

export default async function handler(req, res) {
  const startedAt = Date.now();

  // Solo POST
  if (req.method !== 'POST') {
    return res.status(405).json({
      success: false,
      error: 'Metodo non consentito. Usa POST.',
      code: 'METHOD_NOT_ALLOWED'
    });
  }

  // --- Lettura body: gestisce JSON malformato come 400, non come 500 ---
  let data;
  try {
    data = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  } catch (parseError) {
    console.error('[preventivo] Body JSON non valido:', parseError.message);
    return res.status(400).json({
      success: false,
      error: 'Dati della richiesta non validi',
      code: 'INVALID_JSON'
    });
  }

  if (!data || typeof data !== 'object') {
    return res.status(400).json({
      success: false,
      error: 'Dati della richiesta mancanti',
      code: 'INVALID_JSON'
    });
  }

  // Campo trappola: si risponde come a un invio riuscito, senza mandare niente.
  if (trappolaCompilata(data)) {
    console.warn('[preventivo] Scartata: campo trappola compilato');
    return res.status(200).json({ success: true });
  }

  try {
    // --- Validazione campi obbligatori ---
    const mancanti = ['evento', 'servizio', 'nome', 'cognome', 'email']
      .filter((campo) => !data[campo] || !String(data[campo]).trim());

    if (mancanti.length > 0) {
      console.warn('[preventivo] Campi obbligatori mancanti:', mancanti.join(', '));
      return res.status(400).json({
        success: false,
        error: 'Campi obbligatori mancanti',
        code: 'VALIDATION',
        campi: mancanti
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(data.email).trim())) {
      return res.status(400).json({
        success: false,
        error: 'Indirizzo email non valido',
        code: 'VALIDATION',
        campi: ['email']
      });
    }

    // --- Configurazione ---
    const apiKey = process.env.BREVO_API_KEY;
    if (!apiKey) {
      console.error('[preventivo] BREVO_API_KEY non trovata nelle env variables');
      return res.status(500).json({
        success: false,
        error: 'Configurazione server non completa',
        code: 'CONFIG_MISSING'
      });
    }

    const destinatari = parseRecipients(process.env.PREVENTIVO_RECIPIENTS || DEFAULT_RECIPIENTS);
    if (destinatari.length === 0) {
      console.error('[preventivo] Nessun destinatario valido configurato');
      return res.status(500).json({
        success: false,
        error: 'Configurazione server non completa',
        code: 'CONFIG_MISSING'
      });
    }

    // --- Formattazione dati ---
    let dataFormattata = 'Da definire';
    if (data.data && !data.dataDaDefinire) {
      const d = new Date(data.data);
      if (!isNaN(d.getTime())) {
        dataFormattata = d.toLocaleDateString('it-IT', {
          weekday: 'long',
          day: '2-digit',
          month: 'long',
          year: 'numeric'
        });
      }
    }

    const partecipantiText = data.numeroDaDefinire
      ? 'Da definire'
      : (data.partecipanti || 'Non specificato');

    const eventiMap = {
      'compleanno': 'Compleanno',
      'battesimo': 'Battesimo',
      'comunione': 'Comunione',
      'cresima': 'Cresima',
      'laurea': 'Laurea',
      'anniversario': 'Anniversario',
      'meeting': 'Meeting / Cena Aziendale',
      'altro': 'Altro'
    };
    const eventoText = eventiMap[data.evento] || data.evento;
    const servizioText = data.servizio === 'pranzo' ? 'Pranzo' : 'Cena';

    const casuali = campiCasuali(data);
    const sospetta = casuali.length > 0;
    if (sospetta) console.warn('[preventivo] Sospetto spam, testo casuale in:', casuali.join(', '));

    const oggetto = `${sospetta ? '[Sospetto spam] ' : ''}Richiesta Preventivo: ${eventoText} - ${dataFormattata} - ${servizioText} - ${partecipantiText} persone`;

    // Escape HTML per evitare che input utente rompa il markup dell'email
    const esc = (val) => String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

    // --- Corpo email HTML ---
    const htmlContent = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background: #F4773A; color: white; padding: 20px; text-align: center; border-radius: 8px 8px 0 0; }
    .header h1 { margin: 0; font-size: 24px; }
    .content { background: #f9f9f9; padding: 20px; border: 1px solid #ddd; }
    .section { margin-bottom: 20px; }
    .section-title { background: #F4773A; color: white; padding: 8px 12px; font-weight: bold; margin-bottom: 10px; border-radius: 4px; }
    .field { padding: 8px 0; border-bottom: 1px solid #eee; }
    .field:last-child { border-bottom: none; }
    .label { font-weight: bold; color: #666; display: inline-block; width: 140px; }
    .value { color: #333; }
    .message-box { background: white; padding: 15px; border-left: 4px solid #F4773A; margin-top: 10px; }
    .footer { text-align: center; padding: 15px; font-size: 12px; color: #666; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>🍕 Nuova Richiesta Preventivo</h1>
    </div>
    <div class="content">
      <div class="section">
        <div class="section-title">📅 Dettagli Evento</div>
        <div class="field">
          <span class="label">Tipo Evento:</span>
          <span class="value"><strong>${esc(eventoText)}</strong></span>
        </div>
        <div class="field">
          <span class="label">Data:</span>
          <span class="value">${esc(dataFormattata)}</span>
        </div>
        <div class="field">
          <span class="label">Servizio:</span>
          <span class="value">${esc(servizioText)}</span>
        </div>
        <div class="field">
          <span class="label">N° Partecipanti:</span>
          <span class="value">${esc(partecipantiText)}</span>
        </div>
      </div>

      <div class="section">
        <div class="section-title">👤 Dati di Contatto</div>
        <div class="field">
          <span class="label">Nome:</span>
          <span class="value">${esc(data.nome)} ${esc(data.cognome)}</span>
        </div>
        <div class="field">
          <span class="label">Email:</span>
          <span class="value"><a href="mailto:${esc(data.email)}">${esc(data.email)}</a></span>
        </div>
        <div class="field">
          <span class="label">Telefono:</span>
          <span class="value">${esc(data.telefono || 'Non specificato')}</span>
        </div>
      </div>

      ${data.messaggio ? `
      <div class="section">
        <div class="section-title">💬 Messaggio</div>
        <div class="message-box">
          ${esc(data.messaggio).replace(/\n/g, '<br>')}
        </div>
      </div>
      ` : ''}
    </div>
    <div class="footer">
      Richiesta inviata dal sito web ristorantepizzeriatre.it<br>
      Per rispondere, usa il pulsante "Rispondi" della tua email.
    </div>
  </div>
</body>
</html>
`;

    // --- Corpo email testo (fallback) ---
    const textContent = `
═══════════════════════════════════════════════════
   RICHIESTA PREVENTIVO - RISTORANTE PIZZERIA TRE
═══════════════════════════════════════════════════

DETTAGLI EVENTO:
────────────────────────────────────────────────────
• Tipo Evento:         ${eventoText}
• Data:                ${dataFormattata}
• Servizio:            ${servizioText}
• N° Partecipanti:     ${partecipantiText}

DATI DI CONTATTO:
────────────────────────────────────────────────────
• Nome:                ${data.nome} ${data.cognome}
• Email:               ${data.email}
• Telefono:            ${data.telefono || 'Non specificato'}

${data.messaggio ? `MESSAGGIO DEL CLIENTE:
────────────────────────────────────────────────────
${data.messaggio}` : ''}

═══════════════════════════════════════════════════
Richiesta inviata dal sito web ristorantepizzeriatre.it
═══════════════════════════════════════════════════
`;

    // --- Payload Brevo ---
    const brevoPayload = {
      sender: {
        name: process.env.BREVO_SENDER_NAME || DEFAULT_SENDER_NAME,
        email: process.env.BREVO_SENDER_EMAIL || DEFAULT_SENDER_EMAIL
      },
      to: destinatari,
      replyTo: {
        email: String(data.email).trim(),
        name: `${data.nome} ${data.cognome}`
      },
      subject: oggetto,
      htmlContent: htmlContent,
      textContent: textContent
    };

    // --- Invio con retry sui soli errori transitori ---
    const MAX_TENTATIVI = 3;
    const RITARDI_MS = [500, 1500];
    let ultimoErrore = null;

    for (let tentativo = 1; tentativo <= MAX_TENTATIVI; tentativo++) {
      let brevoResponse;

      try {
        brevoResponse = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'accept': 'application/json',
            'api-key': apiKey,
            'content-type': 'application/json'
          },
          body: JSON.stringify(brevoPayload)
        });
      } catch (networkError) {
        // Errore di rete: sempre ritentabile
        ultimoErrore = { code: 'NETWORK', message: networkError.message };
        console.error(`[preventivo] Tentativo ${tentativo}/${MAX_TENTATIVI} - errore di rete:`, networkError.message);

        if (tentativo < MAX_TENTATIVI) {
          await sleep(RITARDI_MS[tentativo - 1]);
          continue;
        }
        break;
      }

      if (brevoResponse.ok) {
        const result = await brevoResponse.json();
        console.log(`[preventivo] OK in ${Date.now() - startedAt}ms | tentativo ${tentativo} | evento=${data.evento} | destinatari=${destinatari.length} | messageId=${result.messageId}`);

        // Richiesta sospetta: l'indirizzo può essere di una persona estranea, non le si scrive.
        if (sospetta) {
          return res.status(200).json({
            success: true,
            messageId: result.messageId,
            evento: data.evento,
            confermaInviata: false
          });
        }

        // Conferma al cliente (non blocca l'esito del form)
        const senderEmail = process.env.BREVO_SENDER_EMAIL || DEFAULT_SENDER_EMAIL;
        const conferma = buildConfermaCliente({
          esc,
          nome: String(data.nome).trim(),
          eventoText,
          dataFormattata,
          servizioText,
          partecipantiText,
          messaggio: data.messaggio ? String(data.messaggio).trim() : ''
        });
        const confermaInviata = await inviaConfermaCliente({
          apiKey,
          sender: { name: 'TRE Grill + Pizzeria', email: senderEmail },
          replyTo: { email: senderEmail, name: 'TRE Grill + Pizzeria' },
          to: { email: String(data.email).trim(), name: `${data.nome} ${data.cognome}` },
          subject: `Abbiamo ricevuto la tua richiesta di preventivo – ${eventoText}`,
          html: conferma.html,
          text: conferma.text
        });

        return res.status(200).json({
          success: true,
          messageId: result.messageId,
          evento: data.evento,
          confermaInviata
        });
      }

      // Risposta di errore da Brevo
      let errorBody = null;
      try {
        errorBody = await brevoResponse.json();
      } catch {
        errorBody = { message: await brevoResponse.text().catch(() => 'Risposta non leggibile') };
      }

      const codice = classifyBrevoError(brevoResponse.status, errorBody);
      ultimoErrore = { code: codice, status: brevoResponse.status, brevo: errorBody };

      console.error(
        `[preventivo] Tentativo ${tentativo}/${MAX_TENTATIVI} - Brevo ha risposto ${brevoResponse.status} | code=${codice} | message=${errorBody && errorBody.message}`
      );

      // Su errori NON transitori si esce subito: ritentare non serve
      if (!isRetryable(brevoResponse.status) || tentativo === MAX_TENTATIVI) {
        break;
      }

      await sleep(RITARDI_MS[tentativo - 1]);
    }

    console.error(`[preventivo] FALLITO dopo ${Date.now() - startedAt}ms |`, JSON.stringify(ultimoErrore));

    return res.status(502).json({
      success: false,
      error: 'Errore nell\'invio dell\'email',
      code: (ultimoErrore && ultimoErrore.code) || 'BREVO_ERROR',
      details: (ultimoErrore && ultimoErrore.brevo) || (ultimoErrore && ultimoErrore.message) || null
    });

  } catch (error) {
    console.error('[preventivo] Errore non gestito:', error && error.stack ? error.stack : error);

    return res.status(500).json({
      success: false,
      error: 'Errore del server',
      code: 'SERVER',
      details: error.message
    });
  }
}

/**
 * Configurazione Vercel
 * maxDuration alzato a 20s per lasciare spazio ai retry.
 */
export const config = {
  maxDuration: 20
};