import { randomBytes } from 'node:crypto';
import {
  audit,
  createSession,
  createUser,
  getUser,
  hashPassword,
  sessionCookie,
  validatePassword,
} from '../auth.ts';
import {
  applyDiscount,
  applySubscription,
  cancelSubscription,
  removeDiscount,
} from '../billing/stripe.ts';
import { month, now } from '../db.ts';
import { HttpError, int, readJson, send, str } from '../http.ts';
import { entitlement, isPlan, PLANS, usage } from '../plans.ts';
import { toPublic, listAccounts } from '../accounts.ts';
import { deleteProfile, uploadPostEnabled } from '../providers/uploadpost.ts';
import { requireAdmin, type Ctx, type Route } from './context.ts';

function target(ctx: Ctx, id: string) {
  const u = getUser(ctx.db, id);
  if (!u) throw new HttpError(404, 'Utente non trovato');
  return u;
}

function summary(ctx: Ctx, id: string) {
  const u = target(ctx, id);
  const ent = entitlement(ctx.db, u.id, u.role);
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    disabled: !!u.disabled,
    createdAt: u.created_at,
    plan: ent.plan.id,
    planName: ent.plan.name,
    planSource: ent.source,
    subscription: ent.subscription,
    usage: usage(ctx.db, u.id),
    accounts: ctx.db.get<{ n: number }>(
      'SELECT COUNT(*) AS n FROM social_accounts WHERE user_id = ?',
      u.id
    )!.n,
    lastSeen:
      ctx.db.get<{ at: string | null }>(
        'SELECT MAX(created_at) AS at FROM sessions WHERE user_id = ?',
        u.id
      )?.at ?? null,
  };
}

export const adminRoutes: Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/admin\/overview$/,
    handler(ctx) {
      requireAdmin(ctx);
      const db = ctx.db;
      const users = db.all<{ id: string; role: string }>(
        'SELECT id, role FROM users WHERE disabled = 0'
      );
      const byPlan: Record<string, number> = { free: 0, starter: 0, pro: 0, agency: 0 };
      let mrr = 0;
      let gifts = 0;
      for (const u of users) {
        if (u.role === 'admin') continue;
        const e = entitlement(db, u.id, u.role);
        byPlan[e.plan.id] = (byPlan[e.plan.id] ?? 0) + 1;
        if (e.source === 'stripe') mrr += e.plan.priceEur;
        if (e.source === 'gift') gifts++;
      }
      const m = month();
      const sum = (metric: string) =>
        db.get<{ n: number | null }>(
          'SELECT SUM(amount) AS n FROM usage WHERE month = ? AND metric = ?',
          m,
          metric
        )?.n ?? 0;
      send(ctx.res, 200, {
        users: users.length,
        newThisMonth: db.get<{ n: number }>(
          'SELECT COUNT(*) AS n FROM users WHERE substr(created_at, 1, 7) = ?',
          m
        )!.n,
        byPlan,
        mrrEur: mrr,
        gifts,
        month: m,
        posts: sum('posts'),
        images: sum('images'),
        videos: sum('videos'),
        voiceChars: sum('voice_chars'),
      });
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/admin\/users$/,
    handler(ctx) {
      requireAdmin(ctx);
      const q = `%${(ctx.url.searchParams.get('q') ?? '').trim().toLowerCase()}%`;
      const ids = ctx.db.all<{ id: string }>(
        'SELECT id FROM users WHERE lower(email) LIKE ? OR lower(name) LIKE ? ORDER BY created_at DESC LIMIT 200',
        q,
        q
      );
      send(
        ctx.res,
        200,
        ids.map(r => summary(ctx, r.id))
      );
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/admin\/users$/,
    async handler(ctx) {
      const s = requireAdmin(ctx);
      const body = await readJson(ctx.req);
      const password = str(body.password, 300) || randomBytes(9).toString('base64url');
      const u = await createUser(ctx.db, {
        email: str(body.email),
        name: str(body.name, 100),
        password,
        role: body.role === 'admin' ? 'admin' : 'user',
      });
      audit(ctx.db, s.user.id, 'user_create', u.id, { role: u.role });
      send(ctx.res, 201, {
        ...summary(ctx, u.id),
        tempPassword: body.password ? undefined : password,
      });
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/admin\/users\/([\w-]+)$/,
    handler(ctx, [id]) {
      requireAdmin(ctx);
      const base = summary(ctx, id);
      const posts = ctx.db.all<{
        brief: string;
        results_json: string;
        created_at: string;
        by_admin_id: string | null;
      }>(
        'SELECT brief, results_json, created_at, by_admin_id FROM posts WHERE user_id = ? ORDER BY created_at DESC LIMIT 20',
        id
      );
      const log = ctx.db.all<{
        action: string;
        details_json: string | null;
        created_at: string;
        actor: string | null;
      }>(
        `SELECT a.action, a.details_json, a.created_at, u.email AS actor FROM audit a
         LEFT JOIN users u ON u.id = a.actor_id WHERE a.target_user_id = ? ORDER BY a.id DESC LIMIT 40`,
        id
      );
      send(ctx.res, 200, {
        ...base,
        accountList: listAccounts(ctx.db, id).map(toPublic),
        posts: posts.map(p => ({
          brief: p.brief,
          at: p.created_at,
          byAdmin: !!p.by_admin_id,
          results: JSON.parse(p.results_json),
        })),
        audit: log.map(l => ({
          action: l.action,
          actor: l.actor,
          at: l.created_at,
          details: l.details_json ? JSON.parse(l.details_json) : null,
        })),
      });
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/admin\/users\/([\w-]+)\/(\w[\w-]*)$/,
    async handler(ctx, [id, action]) {
      const s = requireAdmin(ctx);
      const u = target(ctx, id);
      const body = await readJson(ctx.req);
      const db = ctx.db;
      const sub = entitlement(db, u.id, u.role).subscription;
      let extra: Record<string, unknown> = {};

      switch (action) {
        case 'gift': {
          // Regalo: il piano vale fino alla data, senza passare da Stripe e senza addebiti.
          const plan = str(body.plan);
          const months = Math.min(Math.max(int(body.months, 1), 1), 36);
          if (!isPlan(plan) || plan === 'free')
            throw new HttpError(400, 'Scegli un piano a pagamento');
          const start =
            sub?.gift_until && sub.gift_until > now() ? new Date(sub.gift_until) : new Date();
          start.setMonth(start.getMonth() + months);
          db.run(
            'UPDATE subscriptions SET gift_plan = ?, gift_until = ?, gift_note = ?, updated_at = ? WHERE user_id = ?',
            plan,
            start.toISOString(),
            str(body.note, 200) || null,
            now(),
            u.id
          );
          extra = { plan, months, until: start.toISOString() };
          break;
        }
        case 'gift-remove':
          db.run(
            'UPDATE subscriptions SET gift_plan = NULL, gift_until = NULL, gift_note = NULL, updated_at = ? WHERE user_id = ?',
            now(),
            u.id
          );
          break;
        case 'discount': {
          const percent = int(body.percent);
          if (percent < 1 || percent > 100) throw new HttpError(400, 'Sconto tra 1 e 100%');
          if (!sub?.stripe_subscription_id) {
            throw new HttpError(
              400,
              'Nessun abbonamento Stripe da scontare: usa "Regala" per dare mesi gratis'
            );
          }
          const months = body.forever ? null : Math.min(Math.max(int(body.months, 1), 1), 36);
          applySubscription(
            db,
            (await applyDiscount(sub.stripe_subscription_id, percent, months)) as never
          );
          extra = { percent, months: months ?? 'sempre' };
          break;
        }
        case 'discount-remove':
          if (!sub?.stripe_subscription_id) throw new HttpError(400, 'Nessun abbonamento Stripe');
          applySubscription(db, (await removeDiscount(sub.stripe_subscription_id)) as never);
          break;
        case 'cancel': {
          if (!sub?.stripe_subscription_id) throw new HttpError(400, 'Nessun abbonamento Stripe');
          applySubscription(
            db,
            (await cancelSubscription(
              sub.stripe_subscription_id,
              body.immediately === true
            )) as never
          );
          extra = { immediately: body.immediately === true };
          break;
        }
        case 'role': {
          const role = body.role === 'admin' ? 'admin' : 'user';
          if (u.id === s.user.id && role !== 'admin')
            throw new HttpError(400, 'Non puoi togliere il ruolo admin a te stesso');
          db.run('UPDATE users SET role = ? WHERE id = ?', role, u.id);
          extra = { role };
          break;
        }
        case 'disable': {
          const disabled = body.disabled === true;
          if (u.id === s.user.id) throw new HttpError(400, 'Non puoi sospendere te stesso');
          db.run('UPDATE users SET disabled = ? WHERE id = ?', disabled ? 1 : 0, u.id);
          if (disabled)
            db.run('DELETE FROM sessions WHERE user_id = ? AND impersonator_id IS NULL', u.id);
          extra = { disabled };
          break;
        }
        case 'reset-usage':
          db.run('DELETE FROM usage WHERE user_id = ? AND month = ?', u.id, month());
          break;
        case 'password': {
          const pw = str(body.password, 300) || randomBytes(9).toString('base64url');
          validatePassword(pw);
          db.run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(pw), u.id);
          db.run('DELETE FROM sessions WHERE user_id = ? AND impersonator_id IS NULL', u.id);
          audit(db, s.user.id, 'password_reset', u.id);
          return send(ctx.res, 200, {
            ...summary(ctx, u.id),
            tempPassword: body.password ? undefined : pw,
          });
        }
        case 'profile': {
          const name = str(body.name, 100).trim();
          db.run('UPDATE users SET name = ? WHERE id = ?', name, u.id);
          extra = { name };
          break;
        }
        case 'impersonate': {
          if (u.id === s.user.id) throw new HttpError(400, 'Sei già tu');
          audit(db, s.user.id, 'impersonate_start', u.id);
          const token = createSession(db, u.id, s.user.id);
          return send(ctx.res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(token) });
        }
        default:
          throw new HttpError(404, 'Azione sconosciuta');
      }
      audit(db, s.user.id, action, u.id, extra);
      send(ctx.res, 200, summary(ctx, u.id));
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/admin\/users\/([\w-]+)$/,
    async handler(ctx, [id]) {
      const s = requireAdmin(ctx);
      const u = target(ctx, id);
      if (u.id === s.user.id) throw new HttpError(400, 'Non puoi eliminare te stesso');
      const sub = entitlement(ctx.db, u.id, u.role).subscription;
      if (sub?.stripe_subscription_id && ['active', 'trialing', 'past_due'].includes(sub.status)) {
        await cancelSubscription(sub.stripe_subscription_id, true);
      }
      // Il profilo Upload-Post occupa un posto del nostro piano: si libera con l'utente.
      if (uploadPostEnabled()) await deleteProfile(u.id).catch(() => undefined);
      audit(ctx.db, s.user.id, 'user_delete', null, { email: u.email });
      ctx.db.run('DELETE FROM users WHERE id = ?', u.id);
      send(ctx.res, 200, { ok: true });
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/admin\/audit$/,
    handler(ctx) {
      requireAdmin(ctx);
      const rows = ctx.db.all<{
        action: string;
        details_json: string | null;
        created_at: string;
        actor: string | null;
        target: string | null;
      }>(
        `SELECT a.action, a.details_json, a.created_at, ua.email AS actor, ut.email AS target FROM audit a
         LEFT JOIN users ua ON ua.id = a.actor_id LEFT JOIN users ut ON ut.id = a.target_user_id
         ORDER BY a.id DESC LIMIT 200`
      );
      send(
        ctx.res,
        200,
        rows.map(r => ({
          ...r,
          details: r.details_json ? JSON.parse(r.details_json) : null,
          details_json: undefined,
        }))
      );
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/admin\/plans$/,
    handler(ctx) {
      requireAdmin(ctx);
      send(ctx.res, 200, Object.values(PLANS));
    },
  },
];
