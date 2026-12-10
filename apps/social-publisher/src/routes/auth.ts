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
import { config, features } from '../config.ts';
import { clientIp, HttpError, readJson, send, str } from '../http.ts';
import { entitlement, giveGift, isPlan, PLANS, usage } from '../plans.ts';
import { byInvite } from '../waitlist.ts';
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
    pattern: /^\/api\/auth\/invite$/,
    async handler(ctx) {
      const body = await readJson(ctx.req);
      const inv = byInvite(ctx.db, str(body.invite, 100));
      if (!inv) throw new HttpError(404, 'Invito non valido o già usato');
      send(ctx.res, 200, {
        email: inv.email,
        name: inv.name,
        gift:
          inv.gift_plan && isPlan(inv.gift_plan)
            ? { plan: PLANS[inv.gift_plan].name, months: inv.gift_months ?? 1 }
            : null,
      });
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/auth\/signup$/,
    async handler(ctx) {
      const body = await readJson(ctx.req);
      const email = normalizeEmail(str(body.email));
      const inv = byInvite(ctx.db, str(body.invite, 100));
      // Pre-lancio: si entra solo con l'invito ricevuto dalla lista d'attesa (gli admin sempre).
      if (config.prelaunch && !config.adminEmails.includes(email)) {
        if (!inv)
          throw new HttpError(
            403,
            'Per ora si entra solo su invito: iscriviti alla lista d’attesa',
            'invite_required'
          );
      }
      if (inv && inv.email !== email)
        throw new HttpError(403, 'Usa la stessa email con cui ti sei iscritto alla lista d’attesa');
      const user = await createUser(ctx.db, {
        email,
        password: str(body.password, 300),
        name: str(body.name, 100) || inv?.name || '',
      });
      if (inv) {
        ctx.db.run('UPDATE waitlist SET joined_user_id = ? WHERE id = ?', user.id, inv.id);
        if (inv.gift_plan && isPlan(inv.gift_plan))
          giveGift(ctx.db, user.id, inv.gift_plan, inv.gift_months ?? 1, 'Lista d’attesa');
      }
      audit(ctx.db, user.id, 'signup', user.id, inv ? { waitlist: true } : null);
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
