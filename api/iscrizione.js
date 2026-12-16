/**
 * Vercel Serverless Function - Iscrizione alle anteprime TRE, primo passo
 *
 * Endpoint: POST /api/iscrizione
 * Controlla i dati e manda l'email con il link di conferma. In Brevo non scrive
 * ancora niente: il contatto entra solo dopo il clic (api/conferma-iscrizione.js).
 * Flusso e variabili: api/_iscrizione.js.
 *
 * Risposte: { ok: true } oppure { ok: false, errore, campi? }. Il modulo mostra un
 * messaggio per ogni errore; i dettagli tecnici restano nei log.
 */
import {
  PREFERENZE, VALIDITA_MS, chiamaBrevo, cifra, configurato, emailConferma, emailValida,
  leggiCorpo, leggiFonte, normalizzaWhatsapp, origine, rispondi, testo, variabile,
} from './_iscrizione.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return rispondi(res, 405, { ok: false, errore: 'metodo' });
  }

  const d = leggiCorpo(req);
  if (!d) return rispondi(res, 400, { ok: false, errore: 'corpo' });

  // Honeypot: un campo nascosto che solo i programmi compilano. Si risponde «ok» senza fare niente.
  if (testo(d['sito-web'], 200)) return rispondi(res, 200, { ok: true });

  const nome = testo(d.nome, 60);
  const cognome = testo(d.cognome, 60);
  const email = testo(d.email, 120).toLowerCase();
  const whatsapp = normalizzaWhatsapp(d.whatsapp);
  const scelte = d.preferenze && typeof d.preferenze === 'object' ? d.preferenze : {};
  // Solo gli attributi dell'elenco chiuso: un nome arrivato da fuori non diventa mai un attributo.
  const preferenze = PREFERENZE.filter((p) => scelte[p.attributo] === true).map((p) => p.attributo);

  const campi = [];
  if (!nome) campi.push('nome');
  if (!cognome) campi.push('cognome');
  if (!emailValida(email)) campi.push('email');
  if (!whatsapp) campi.push('whatsapp');
  if (!preferenze.length) campi.push('preferenze');
  if (d.privacy !== true) campi.push('privacy');
  if (campi.length) return rispondi(res, 422, { ok: false, errore: 'campi', campi });

  // Senza lista non si manda neanche l'email: il link porterebbe a una conferma che non può riuscire.
  if (!configurato()) {
    console.error('[iscrizione] BREVO_API_KEY, ISCRIZIONE_SEGRETO o BREVO_LISTA_CENE non configurati su Vercel');
    return rispondi(res, 503, { ok: false, errore: 'non-configurato' });
  }

  const iscrizione = { nome, cognome, email, whatsapp, preferenze, fonte: leggiFonte(d.fonte), creata: Date.now() };
  const sito = origine(req);
  const link = `${sito}/iscrizione-cene-a-tema/#t=${cifra(iscrizione)}`;
  const m = emailConferma(iscrizione, link, sito);
  const mittente = variabile('BREVO_SENDER_EMAIL') || 'info@ristorantepizzeriatre.it';

  try {
    const r = await chiamaBrevo('/smtp/email', {
      sender: { name: 'TRE Grill + Pizzeria', email: mittente },
      to: [{ email, name: `${nome} ${cognome}` }],
      replyTo: { email: mittente, name: 'TRE Grill + Pizzeria' },
      subject: m.oggetto,
      htmlContent: m.html,
      textContent: m.testo,
      tags: ['iscrizione-anteprime-conferma', `fonte-${iscrizione.fonte}`],
    });
    if (!r.ok) {
      console.error('[iscrizione] Brevo', r.status, (await r.text()).slice(0, 300));
      return rispondi(res, 502, { ok: false, errore: 'invio' });
    }
  } catch (err) {
    console.error('[iscrizione] rete', err);
    return rispondi(res, 502, { ok: false, errore: 'invio' });
  }

  return rispondi(res, 200, { ok: true, scade: new Date(iscrizione.creata + VALIDITA_MS).toISOString() });
}

export const config = {
  maxDuration: 15,
};
