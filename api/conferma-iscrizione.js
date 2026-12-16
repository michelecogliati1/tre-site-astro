/**
 * Vercel Serverless Function - Iscrizione alle anteprime TRE, secondo passo
 *
 * Endpoint: POST /api/conferma-iscrizione
 * Arriva dalla pagina /iscrizione-cene-a-tema/ con il codice del link. Se il codice è
 * nostro e non è scaduto, il contatto entra in Brevo nella lista BREVO_LISTA_CENE (o si
 * aggiorna, se c'era già). Confermare due volte non fa danni. Flusso: api/_iscrizione.js.
 */
import {
  PREFERENZE, VALIDITA_MS, chiamaBrevo, configurato, decifra, leggiCorpo, listaAnteprime, rispondi, testo,
} from './_iscrizione.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return rispondi(res, 405, { ok: false, errore: 'metodo' });
  }
  const d = leggiCorpo(req);
  if (!d) return rispondi(res, 400, { ok: false, errore: 'corpo' });
  if (!configurato()) {
    console.error('[conferma-iscrizione] variabili non configurate su Vercel');
    return rispondi(res, 503, { ok: false, errore: 'non-configurato' });
  }

  const i = decifra(testo(d.codice, 4000));
  if (!i) return rispondi(res, 400, { ok: false, errore: 'non-valido' });
  if (Date.now() - i.creata > VALIDITA_MS) return rispondi(res, 410, { ok: false, errore: 'scaduto' });

  // Tutte e quattro le preferenze, vere o false: chi si riscrive cambia le sue scelte.
  const attributi = { NOME: i.nome, COGNOME: i.cognome, WHATSAPP: i.whatsapp, OPT_IN: true };
  for (const p of PREFERENZE) attributi[p.attributo] = i.preferenze.includes(p.attributo);

  // In Brevo WHATSAPP è un identificativo unico: se quel numero è già su un altro contatto Brevo
  // rifiuta tutto. In quel caso si toglie il campo e si salva lo stesso: l'iscrizione via email
  // non va persa. Stessa cosa se l'account non ha OPT_IN.
  const tolti = new Set();
  const contatto = () => {
    const a = { ...attributi };
    for (const t of tolti) delete a[t];
    return { email: i.email, attributes: a, listIds: [listaAnteprime()], updateEnabled: true,
      // Ha appena confermato con il doppio opt-in: se in passato si era disiscritto, torna iscritto.
      emailBlacklisted: false };
  };
  try {
    let r = await chiamaBrevo('/contacts', contatto());
    for (let tentativo = 0; r.status === 400 && tentativo < 2; tentativo++) {
      const errore = await r.text();
      const daTogliere = /WHATSAPP/.test(errore) ? 'WHATSAPP' : /OPT_IN/.test(errore) ? 'OPT_IN' : '';
      if (!daTogliere || tolti.has(daTogliere)) {
        console.error('[conferma-iscrizione] Brevo 400', errore.slice(0, 300));
        return rispondi(res, 502, { ok: false, errore: 'brevo' });
      }
      console.warn(`[conferma-iscrizione] Brevo rifiuta ${daTogliere}, salvo senza:`, errore.slice(0, 200));
      tolti.add(daTogliere);
      r = await chiamaBrevo('/contacts', contatto());
    }
    // 201 creato, 204 aggiornato
    if (!r.ok) {
      console.error('[conferma-iscrizione] Brevo', r.status, (await r.text()).slice(0, 300));
      return rispondi(res, 502, { ok: false, errore: 'brevo' });
    }
    return rispondi(res, 200, { ok: true, fonte: i.fonte });
  } catch (err) {
    console.error('[conferma-iscrizione] rete', err);
    return rispondi(res, 502, { ok: false, errore: 'brevo' });
  }
}

export const config = {
  maxDuration: 15,
};
