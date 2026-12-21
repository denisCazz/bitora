import type { APIRoute } from 'astro';
import { Resend } from 'resend';
import crypto from 'node:crypto';
import { renderAdminEmail } from '../../emails/adminNotification';
import { renderCustomerReplyEmail } from '../../emails/customerReply';
import { checkSubmission, logBlocked } from '../../lib/spamGuard';
import { runLeadPipeline } from '../../lib/leadPipeline';
import { isEmail, isPlausiblePhone, splitRecapito } from '../../lib/recapito';

export const prerender = false;

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function pick(data: FormData, key: string): string {
  return ((data.get(key) as string) || '').trim();
}

export const POST: APIRoute = async ({ request, clientAddress }) => {
  const apiKey = import.meta.env.RESEND_API_KEY ?? process.env.RESEND_API_KEY;
  const mailFrom = import.meta.env.MAIL_FROM ?? process.env.MAIL_FROM;
  const mailTo = import.meta.env.MAIL_TO ?? process.env.MAIL_TO;
  const mailCc = import.meta.env.MAIL_CC ?? process.env.MAIL_CC;

  if (!apiKey || !mailFrom || !mailTo) {
    return new Response(JSON.stringify({ ok: false, error: 'Configurazione email incompleta' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const data = await request.formData();

    const honeypot = pick(data, '_gotcha');
    if (honeypot) {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const nome = pick(data, 'nome');
    // I moduli brevi hanno un campo solo, "telefono o email".
    const recapito = splitRecapito(pick(data, 'recapito'));
    const email = pick(data, 'email') || recapito.email;
    const telefono = pick(data, 'telefono') || recapito.telefono;
    const argomento = pick(data, 'argomento');
    const messaggio = pick(data, 'messaggio');
    const formType = pick(data, 'form_type') || 'contact';
    const azienda = pick(data, 'azienda');
    const ruolo = pick(data, 'ruolo');
    const tecnici = pick(data, 'tecnici');
    const interventiMensili = pick(data, 'interventi_mensili');
    const strumentiAttuali = pick(data, 'strumenti_attuali');
    const esigenza = pick(data, 'esigenza');
    const budget = pick(data, 'budget');
    const tempi = pick(data, 'tempi');
    const landingPage = pick(data, 'landing_page');
    const referrer = pick(data, 'referrer');
    const utmSource = pick(data, 'utm_source');
    const utmMedium = pick(data, 'utm_medium');
    const utmCampaign = pick(data, 'utm_campaign');
    const utmContent = pick(data, 'utm_content');
    const utmTerm = pick(data, 'utm_term');
    const gclid = pick(data, 'gclid');
    const fbclid = pick(data, 'fbclid');

    if (!nome || !(email || telefono) || !messaggio) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Servono nome, messaggio e un telefono o un’email' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (formType === 'demo') {
      if (
        !azienda ||
        !telefono ||
        !ruolo ||
        !tecnici ||
        !interventiMensili ||
        !strumentiAttuali ||
        !esigenza
      ) {
        return new Response(
          JSON.stringify({ ok: false, error: 'Compila tutti i campi obbligatori della demo' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    if (formType === 'demo' && !email) {
      return new Response(JSON.stringify({ ok: false, error: 'Inserisci la tua email' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (email && !isEmail(email)) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Inserisci un indirizzo email valido' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Un numero scritto male va detto a chi scrive: il filtro antispam
    // risponderebbe "ricevuto" e la richiesta andrebbe persa.
    if (telefono && !isPlausiblePhone(telefono)) {
      return new Response(JSON.stringify({ ok: false, error: 'Controlla il numero di telefono' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const guard = checkSubmission({
      request,
      clientAddress,
      timestamp: pick(data, '_ts'),
      name: nome,
      email,
      phone: telefono,
      texts: [messaggio, azienda, ruolo, esigenza, strumentiAttuali],
    });
    if (!guard.ok) {
      logBlocked('contact', guard, email || telefono);
      return guard.rateLimited
        ? new Response(
            JSON.stringify({ ok: false, error: 'Troppi tentativi. Riprova più tardi.' }),
            { status: 429, headers: { 'Content-Type': 'application/json' } }
          )
        : new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
    }
    const ip = guard.ip;

    const resend = new Resend(apiKey);
    const argomentoClean = argomento || (formType === 'demo' ? 'demo-gestione-interventi' : '');
    const subjectPrefix = formType === 'demo' ? '[Bitora Demo]' : '[Bitora]';
    const subject = `${subjectPrefix} Contatto da ${escapeHtml(nome)}${argomentoClean ? ` - ${escapeHtml(argomentoClean)}` : ''}`;

    const minuteBucket = Math.floor(Date.now() / 60_000);
    const idempotencyKey = crypto
      .createHash('sha256')
      .update(
        `${email || telefono}|${minuteBucket}|${nome}|${argomentoClean}|${formType}`.toLowerCase()
      )
      .digest('hex');

    const siteUrl = 'https://bitora.it';

    // Budget e tempi del form contatti: prima venivano scartati
    const messaggioAdmin = [
      messaggio,
      budget || tempi ? `\n—\nBudget: ${budget || 'n/d'}\nTempi: ${tempi || 'n/d'}` : '',
    ].join('');

    const adminHtml = renderAdminEmail({
      nome,
      email,
      telefono,
      argomento: argomentoClean,
      messaggio: messaggioAdmin,
      siteUrl,
      ip: typeof ip === 'string' ? ip : String(ip),
      formType,
      azienda,
      ruolo,
      tecnici,
      interventiMensili,
      strumentiAttuali,
      esigenza,
      landingPage,
      referrer,
      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      utmTerm,
      gclid,
      fbclid,
    });

    const customerHtml = renderCustomerReplyEmail({
      nome,
      email,
      argomento: argomentoClean,
      messaggio,
      siteUrl,
    });

    // DB + Telegram + AI Caller in parallelo alle email: il lead non si perde
    // anche se Resend fallisce.
    const pipeline = runLeadPipeline({
      name: nome,
      email,
      phone: telefono,
      company: azienda,
      message: messaggio,
      cta: formType === 'demo' ? 'demo_form' : 'contact_form',
      topic: argomentoClean,
      answers: {
        budget,
        tempi,
        ruolo,
        tecnici,
        interventi_mensili: interventiMensili,
        strumenti_attuali: strumentiAttuali,
        esigenza,
      },
      landingPage,
      referrer,
      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      utmTerm,
      gclid,
      fbclid,
    });

    const [adminResult, customerResult] = await Promise.all([
      resend.emails.send({
        from: mailFrom,
        to: mailTo,
        cc: mailCc || undefined,
        replyTo: email || undefined,
        subject,
        html: adminHtml,
        headers: { 'Idempotency-Key': idempotencyKey },
      }),
      email
        ? resend.emails.send({
            from: mailFrom,
            to: email,
            replyTo: mailTo,
            subject:
              formType === 'demo'
                ? 'Bitora · Richiesta demo ricevuta'
                : 'Bitora · Abbiamo ricevuto la tua richiesta',
            html: customerHtml,
            headers: { 'Idempotency-Key': `${idempotencyKey}-reply` },
          })
        : null,
    ]);

    await pipeline;
    if (adminResult.error) throw adminResult.error;
    if (customerResult?.error) console.error('Errore conferma cliente:', customerResult.error);

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('Errore invio email:', err);
    return new Response(
      JSON.stringify({ ok: false, error: "Errore durante l'invio del messaggio" }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
