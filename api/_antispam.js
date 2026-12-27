/**
 * Difese dallo spam del form preventivi (usate da api/send-preventivo.js).
 * Il file comincia con «_»: Vercel non lo pubblica come funzione.
 */

// Quanti passaggi minuscola→maiuscola servono in una parola per dirla casuale.
// «DeLuca» ne ha 1, «HdjiERisFsxXOJYoIeCUY» ne ha 5.
const SOGLIA_ALTERNANZE = 3;

/** Vero se la parola è fatta solo di lettere con maiuscole e minuscole alternate a caso. */
function parolaCasuale(parola) {
  if (!/^\p{L}+$/u.test(parola)) return false;
  return (parola.match(/\p{Ll}(?=\p{Lu})/gu) || []).length >= SOGLIA_ALTERNANZE;
}

/** Il campo nascosto «sito-web» lo compilano solo i programmi automatici. */
export function trappolaCompilata(data) {
  return String(data['sito-web'] || '').trim() !== '';
}

/**
 * Restituisce i campi (nome, cognome, messaggio) che sembrano lettere a caso.
 * Il messaggio conta solo se è un'unica parola: in un testo vero non si guarda.
 */
export function campiCasuali(data) {
  const parole = (valore) => String(valore || '').trim().split(/\s+/);
  const messaggio = parole(data.messaggio);
  const sospetti = ['nome', 'cognome'].filter((campo) => parole(data[campo]).some(parolaCasuale));
  if (messaggio.length === 1 && parolaCasuale(messaggio[0])) sospetti.push('messaggio');
  return sospetti;
}
