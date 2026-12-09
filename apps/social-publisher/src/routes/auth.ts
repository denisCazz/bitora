import {
  audit,
  checkLoginRate,
  clearCookie,
  clearLoginFailures,
  createSession,
  createUser,
  deleteSession,
  getUser,
  normalizeEmail,
  noteLoginFailure,
  sessionCookie,
  verifyPassword,
  hashPassword,
  validatePassword,
} from '../auth.ts';
import { features } from '../config.ts';
import { clientIp, HttpError, readJson, send, str } from '../http.ts';
import { entitlement, PLANS, usage } from '../plans.ts';
import { requireUser, type Ctx, type Route } from './context.ts';

function me(ctx: Ctx) {
  const s = requireUser(ctx);
  const ent = entitlement(ctx.db, s.user.id, s.user.role);
  return {
    user: { id: s.user.id, email: s.user.email, name: s.user.name, role: s.user.role },
    impersonator: s.impersonator
      ? { id: s.impersonator.id, email: s.impersonator.email, name: s.impersonator.name }
      : null,
    plan: ent.plan,
    planSource: ent.source,
    subscription: ent.subscription
      ? {
          status: ent.subscription.status,
          currentPeriodEnd: ent.subscription.current_period_end,
          cancelAtPeriodEnd: !!ent.subscription.cancel_at_period_end,
          discount: ent.subscription.discount_label,
          giftUntil: ent.subscription.gift_until,
          hasStripe: !!ent.subscription.stripe_subscription_id,
        }
      : null,
    usage: usage(ctx.db, s.user.id),
    accountsUsed: ctx.db.get<{ n: number }>(
      'SELECT COUNT(*) AS n FROM social_accounts WHERE user_id = ?',
      s.user.id
    )!.n,
    features: features(),
    plans: Object.values(PLANS),
  };
}

export const authRoutes: Route[] = [
  {
    method: 'POST',
    pattern: /^\/api\/auth\/signup$/,
    async handler(ctx) {
      const body = await readJson(ctx.req);
      const user = await createUser(ctx.db, {
        email: str(body.email),
        password: str(body.password, 300),
        name: str(body.name, 100),
      });
      audit(ctx.db, user.id, 'signup', user.id);
      const token = createSession(ctx.db, user.id);
      ctx.session = { user, impersonator: null, tokenHash: '' };
      send(ctx.res, 201, me(ctx), { 'Set-Cookie': sessionCookie(token) });
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/auth\/login$/,
    async handler(ctx) {
      const body = await readJson(ctx.req);
      const email = normalizeEmail(str(body.email));
      const key = `${clientIp(ctx.req)}|${email}`;
      checkLoginRate(key);
      const row = ctx.db.get<{ id: string; password_hash: string; disabled: number }>(
        'SELECT id, password_hash, disabled FROM users WHERE email = ?',
        email
      );
      // Stesso messaggio per email inesistente e password errata: non riveliamo chi è registrato.
      if (!row || !(await verifyPassword(str(body.password, 300), row.password_hash))) {
        noteLoginFailure(key);
        throw new HttpError(401, 'Email o password non corrette');
      }
      if (row.disabled) throw new HttpError(403, 'Account sospeso. Scrivi a info@bitora.it');
      clearLoginFailures(key);
      const token = createSession(ctx.db, row.id);
      ctx.session = { user: getUser(ctx.db, row.id)!, impersonator: null, tokenHash: '' };
      send(ctx.res, 200, me(ctx), { 'Set-Cookie': sessionCookie(token) });
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/auth\/logout$/,
    handler(ctx) {
      if (ctx.session) deleteSession(ctx.db, ctx.session.tokenHash);
      send(ctx.res, 200, { ok: true }, { 'Set-Cookie': clearCookie() });
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/me$/,
    handler(ctx) {
      send(ctx.res, 200, me(ctx));
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/me\/password$/,
    async handler(ctx) {
      const s = requireUser(ctx);
      const body = await readJson(ctx.req);
      const row = ctx.db.get<{ password_hash: string }>(
        'SELECT password_hash FROM users WHERE id = ?',
        s.user.id
      )!;
      // Un admin che impersona può cambiarla senza conoscere quella attuale.
      if (!s.impersonator && !(await verifyPassword(str(body.current, 300), row.password_hash))) {
        throw new HttpError(400, 'La password attuale non è corretta');
      }
      const next = str(body.next, 300);
      validatePassword(next);
      ctx.db.run(
        'UPDATE users SET password_hash = ? WHERE id = ?',
        await hashPassword(next),
        s.user.id
      );
      ctx.db.run(
        'DELETE FROM sessions WHERE user_id = ? AND token_hash != ?',
        s.user.id,
        s.tokenHash
      );
      audit(ctx.db, s.impersonator?.id ?? s.user.id, 'password_change', s.user.id);
      send(ctx.res, 200, { ok: true });
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/session\/stop-impersonating$/,
    handler(ctx) {
      const s = requireUser(ctx);
      if (!s.impersonator) throw new HttpError(400, 'Non stai impersonando nessuno');
      deleteSession(ctx.db, s.tokenHash);
      audit(ctx.db, s.impersonator.id, 'impersonate_stop', s.user.id);
      const token = createSession(ctx.db, s.impersonator.id);
      send(ctx.res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(token) });
    },
  },
];

export { me };
