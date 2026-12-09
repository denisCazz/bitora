import { setCheck, upsertAccount } from '../accounts.ts';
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
import type { Platform } from '../providers/types.ts';
import {
  connectUrl,
  connectedAccounts,
  facebookPages,
  getProfile,
  linkedinPages,
  uploadPostEnabled,
} from '../providers/uploadpost.ts';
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

interface UpTarget {
  platform: Platform;
  targetId: string;
  label: string;
  username: string;
  avatarUrl?: string;
  broken: boolean;
}

/**
 * Allinea i nostri account a quello che il cliente ha collegato su Upload-Post.
 * Una riga per Pagina Facebook / LinkedIn, una per ogni altro social.
 * `reset` (ritorno dalla pagina di collegamento) riabilita anche quelli tolti in passato.
 */
export async function syncUploadPost(
  ctx: Ctx,
  userId: string,
  role: string,
  reset = false
): Promise<{ added: number; skipped: number; removed: number }> {
  const profile = await getProfile(userId);
  const targets: UpTarget[] = [];
  for (const [platform, acc] of connectedAccounts(profile)) {
    const name = acc.display_name || acc.handle || acc.username || platform;
    const base = { platform, avatarUrl: acc.social_images, broken: !!acc.reauth_required };
    if (platform === 'facebook') {
      for (const p of await facebookPages(userId))
        targets.push({
          ...base,
          targetId: p.id,
          label: p.name,
          username: name,
          avatarUrl: p.picture ?? undefined,
        });
    } else if (platform === 'linkedin') {
      targets.push({ ...base, targetId: 'personal', label: name, username: acc.handle || name });
      for (const p of await linkedinPages(userId))
        targets.push({
          ...base,
          targetId: p.id,
          label: p.name,
          username: name,
          avatarUrl: p.picture ?? undefined,
        });
    } else {
      targets.push({
        ...base,
        targetId: acc.username || acc.handle || platform,
        label: name,
        username: acc.handle || name,
      });
    }
  }

  if (reset) ctx.db.run('DELETE FROM uploadpost_hidden WHERE user_id = ?', userId);
  const hidden = new Set(
    ctx.db
      .all<{ platform: string; target_id: string }>(
        'SELECT platform, target_id FROM uploadpost_hidden WHERE user_id = ?',
        userId
      )
      .map(h => `${h.platform}|${h.target_id}`)
  );
  const wanted = targets.filter(t => !hidden.has(`${t.platform}|${t.targetId}`));

  // Quelli scollegati su Upload-Post spariscono anche qui.
  const keep = new Set(wanted.map(t => `${t.platform}|${t.targetId}`));
  let removed = 0;
  for (const row of ctx.db.all<{ id: string; platform: string; target_id: string }>(
    "SELECT id, platform, target_id FROM social_accounts WHERE user_id = ? AND connected_via = 'uploadpost'",
    userId
  )) {
    if (!keep.has(`${row.platform}|${row.target_id}`)) {
      ctx.db.run('DELETE FROM social_accounts WHERE id = ?', row.id);
      removed++;
    }
  }

  let free = freeSlots(ctx, userId, role);
  let added = 0;
  let skipped = 0;
  for (const t of wanted) {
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
      added++;
    }
    const { id } = upsertAccount(ctx.db, userId, {
      platform: t.platform,
      label: t.label,
      username: t.username,
      secret: 'uploadpost',
      targetId: t.targetId,
      avatarUrl: t.avatarUrl,
      via: 'uploadpost',
      checkMsg: 'Collegato tramite Upload-Post',
    });
    if (t.broken) setCheck(ctx.db, id, false, 'Il social chiede di accedere di nuovo');
  }
  return { added, skipped, removed };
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
    method: 'POST',
    pattern: /^\/api\/connect\/uploadpost$/,
    async handler(ctx) {
      const s = requireUser(ctx);
      if (!uploadPostEnabled()) throw new HttpError(503, 'Collegamento social non ancora attivo');
      const url = await connectUrl(s.user.id, s.user.name);
      audit(ctx.db, actorId(s), 'uploadpost_link', s.user.id, {});
      send(ctx.res, 200, { url });
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/connect\/uploadpost\/sync$/,
    async handler(ctx) {
      const s = requireUser(ctx);
      if (!uploadPostEnabled()) throw new HttpError(503, 'Collegamento social non ancora attivo');
      const body = await readJson(ctx.req);
      const out = await syncUploadPost(ctx, s.user.id, s.user.role, body.reset === true);
      send(ctx.res, 200, out);
    },
  },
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
