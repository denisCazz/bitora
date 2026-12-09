import { upsertAccount } from '../accounts.ts';
import { audit } from '../auth.ts';
import {
  applySubscription,
  createCheckout,
  createPortal,
  handleWebhook,
  verifyWebhook,
  cancelSubscription,
} from '../billing/stripe.ts';
import { config, features } from '../config.ts';
import { HttpError, rawBody, readJson, redirect, send, str } from '../http.ts';
import { linkedinAuthorizeUrl, linkedinExchange } from '../oauth/linkedin.ts';
import { metaAuthorizeUrl, metaExchange } from '../oauth/meta.ts';
import { consumeState, createState } from '../oauth/state.ts';
import { entitlement, isPlan, PAID_PLANS } from '../plans.ts';
import { actorId, requireUser, type Ctx, type Route } from './context.ts';

function freeSlots(ctx: Ctx, userId: string, role: string): number {
  const { plan } = entitlement(ctx.db, userId, role);
  if (plan.accounts < 0) return Infinity;
  const n = ctx.db.get<{ n: number }>(
    'SELECT COUNT(*) AS n FROM social_accounts WHERE user_id = ?',
    userId
  )!.n;
  return plan.accounts - n;
}

const back = (params: Record<string, string>) =>
  `${config.appUrl}/#account?${new URLSearchParams(params)}`;

/** Esegue il callback OAuth e torna sempre alla pagina account, con l'esito in chiaro. */
async function callback(
  ctx: Ctx,
  provider: 'meta' | 'linkedin',
  run: (userId: string, role: string, code: string) => Promise<{ added: number; skipped: number }>
) {
  const s = ctx.session;
  if (!s) return redirect(ctx.res, `${config.appUrl}/#accedi`);
  const err = ctx.url.searchParams.get('error_description') || ctx.url.searchParams.get('error');
  try {
    if (err)
      throw new HttpError(
        400,
        err === 'access_denied' || err.includes('denied') ? 'Hai annullato il collegamento' : err
      );
    consumeState(ctx.db, str(ctx.url.searchParams.get('state')), provider, s.user.id);
    const code = str(ctx.url.searchParams.get('code'));
    if (!code) throw new HttpError(400, 'Risposta senza codice');
    const out = await run(s.user.id, s.user.role, code);
    audit(ctx.db, actorId(s), `oauth_${provider}`, s.user.id, out);
    redirect(
      ctx.res,
      back({ collegati: String(out.added), oltre_limite: String(out.skipped), da: provider })
    );
  } catch (e) {
    redirect(ctx.res, back({ errore: (e as Error).message.slice(0, 200) }));
  }
}

export const connectRoutes: Route[] = [
  {
    method: 'GET',
    pattern: /^\/oauth\/meta\/start$/,
    handler(ctx) {
      const s = requireUser(ctx);
      if (!features().meta) throw new HttpError(503, 'Collegamento Facebook non configurato');
      redirect(ctx.res, metaAuthorizeUrl(createState(ctx.db, s.user.id, 'meta')));
    },
  },
  {
    method: 'GET',
    pattern: /^\/oauth\/meta\/callback$/,
    handler: ctx =>
      callback(ctx, 'meta', async (userId, role, code) => {
        const targets = await metaExchange(code);
        if (!targets.length)
          throw new HttpError(
            400,
            'Nessuna Pagina trovata: il profilo deve gestire almeno una Pagina Facebook'
          );
        let free = freeSlots(ctx, userId, role);
        let added = 0;
        let skipped = 0;
        for (const t of targets) {
          // I ricollegamenti aggiornano il token; i nuovi entrano solo se il piano ha posto.
          const exists = ctx.db.get(
            'SELECT 1 FROM social_accounts WHERE user_id = ? AND platform = ? AND target_id = ?',
            userId,
            t.platform,
            t.targetId
          );
          if (!exists) {
            if (free <= 0) {
              skipped++;
              continue;
            }
            free--;
          }
          added++;
          upsertAccount(ctx.db, userId, {
            platform: t.platform,
            label: t.label,
            username: t.username,
            secret: t.token,
            targetId: t.targetId,
            avatarUrl: t.avatarUrl,
            via: 'oauth',
            checkMsg: 'Collegato con Facebook',
          });
        }
        return { added, skipped };
      }),
  },
  {
    method: 'GET',
    pattern: /^\/oauth\/linkedin\/start$/,
    handler(ctx) {
      const s = requireUser(ctx);
      if (!features().linkedin) throw new HttpError(503, 'Collegamento LinkedIn non configurato');
      redirect(ctx.res, linkedinAuthorizeUrl(createState(ctx.db, s.user.id, 'linkedin')));
    },
  },
  {
    method: 'GET',
    pattern: /^\/oauth\/linkedin\/callback$/,
    handler: ctx =>
      callback(ctx, 'linkedin', async (userId, role, code) => {
        const li = await linkedinExchange(code);
        const exists = ctx.db.get(
          'SELECT 1 FROM social_accounts WHERE user_id = ? AND platform = ? AND target_id = ?',
          userId,
          'linkedin',
          li.urn
        );
        if (!exists && freeSlots(ctx, userId, role) <= 0) return { added: 0, skipped: 1 };
        upsertAccount(ctx.db, userId, {
          platform: 'linkedin',
          label: li.name,
          username: li.name,
          secret: li.token,
          targetId: li.urn,
          avatarUrl: li.avatarUrl,
          via: 'oauth',
          expiresAt: li.expiresAt,
          checkMsg: 'Collegato con LinkedIn',
        });
        return { added: 1, skipped: 0 };
      }),
  },

  // ---- Abbonamenti
  {
    method: 'POST',
    pattern: /^\/api\/billing\/checkout$/,
    async handler(ctx) {
      const s = requireUser(ctx);
      const body = await readJson(ctx.req);
      const plan = str(body.plan);
      if (!isPlan(plan) || !PAID_PLANS.includes(plan)) throw new HttpError(400, 'Piano non valido');
      const ent = entitlement(ctx.db, s.user.id, s.user.role);
      // Chi ha già un abbonamento lo cambia dal portale Stripe (gestisce proporzioni e fatture).
      if (ent.subscription?.stripe_subscription_id && ent.source === 'stripe') {
        if (!s.user.stripe_customer_id) throw new HttpError(400, 'Cliente Stripe mancante');
        return send(ctx.res, 200, { url: await createPortal(s.user.stripe_customer_id) });
      }
      send(ctx.res, 200, { url: await createCheckout(ctx.db, s.user, plan) });
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/billing\/portal$/,
    async handler(ctx) {
      const s = requireUser(ctx);
      if (!s.user.stripe_customer_id) throw new HttpError(400, 'Non hai ancora un abbonamento');
      send(ctx.res, 200, { url: await createPortal(s.user.stripe_customer_id) });
    },
  },
  {
    method: 'POST',
    pattern: /^\/webhooks\/stripe$/,
    async handler(ctx) {
      const payload = await rawBody(ctx.req, 2_000_000);
      const sig = String(ctx.req.headers['stripe-signature'] ?? '');
      if (
        !config.stripe.webhookSecret ||
        !verifyWebhook(payload, sig, config.stripe.webhookSecret)
      ) {
        throw new HttpError(400, 'Firma non valida');
      }
      await handleWebhook(ctx.db, JSON.parse(payload.toString('utf8')));
      send(ctx.res, 200, { received: true });
    },
  },
];

export { applySubscription, cancelSubscription };
