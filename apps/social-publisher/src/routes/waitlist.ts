import { audit } from '../auth.ts';
import { config } from '../config.ts';
import { clientIp, HttpError, int, readJson, redirect, send, str } from '../http.ts';
import { isPlan, PLANS } from '../plans.ts';
import {
  byToken,
  confirm,
  confirmedCount,
  invite,
  join,
  leave,
  ranking,
  status,
  type WaitRow,
} from '../waitlist.ts';
import { requireAdmin, type Route } from './context.ts';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Max 6 iscrizioni ogni 10 minuti per IP: abbastanza per un ufficio, poco per un bot. */
const hits = new Map<string, number[]>();
function rateLimit(ip: string) {
  const t = Date.now();
  const list = (hits.get(ip) ?? []).filter(x => t - x < 10 * 60_000);
  if (list.length >= 6)
    throw new HttpError(429, 'Troppe iscrizioni da questa rete. Riprova più tardi.');
  list.push(t);
  hits.set(ip, list);
  if (hits.size > 10_000) hits.clear();
}

const csvCell = (v: unknown) => {
  let s = String(v ?? '');
  // Niente formule quando il file si apre in Excel.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export const waitlistRoutes: Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/public$/,
    handler(ctx) {
      const total = confirmedCount(ctx.db);
      send(ctx.res, 200, {
        prelaunch: config.prelaunch,
        offer: config.waitlistOffer,
        // Il numero si mostra solo quando fa buona impressione.
        total: total >= 50 ? total : null,
        plans: Object.values(PLANS).map(p => ({
          id: p.id,
          name: p.name,
          priceEur: p.priceEur,
          pitch: p.pitch,
          accounts: p.accounts,
          limits: p.limits,
        })),
      });
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/waitlist$/,
    async handler(ctx) {
      const body = await readJson(ctx.req);
      // Campo trappola: invisibile alle persone, i bot lo compilano. Fingiamo che sia andata bene.
      if (str(body.website)) return send(ctx.res, 200, { needsConfirm: true });
      rateLimit(clientIp(ctx.req));
      const email = str(body.email, 200).trim().toLowerCase();
      if (!EMAIL.test(email)) throw new HttpError(400, 'Controlla l’indirizzo email');
      if (body.consent !== true)
        throw new HttpError(400, 'Serve il tuo consenso per scriverti quando apriamo');
      const out = await join(ctx.db, {
        email,
        name: str(body.name, 80).trim(),
        business: str(body.business, 120).trim(),
        city: str(body.city, 80).trim(),
        ref: str(body.ref, 20).trim(),
        source: str(body.source, 120).trim(),
      });
      const row = out.token ? byToken(ctx.db, out.token) : undefined;
      send(ctx.res, 201, {
        needsConfirm: out.needsConfirm,
        token: out.token,
        status: row ? status(ctx.db, row) : null,
      });
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/waitlist\/status$/,
    async handler(ctx) {
      const body = await readJson(ctx.req);
      const row = byToken(ctx.db, str(body.token, 100));
      if (!row) throw new HttpError(404, 'Iscrizione non trovata');
      send(ctx.res, 200, status(ctx.db, row));
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/waitlist\/leave$/,
    async handler(ctx) {
      const body = await readJson(ctx.req);
      if (!leave(ctx.db, str(body.token, 100))) throw new HttpError(404, 'Iscrizione non trovata');
      send(ctx.res, 200, { ok: true });
    },
  },
  {
    method: 'GET',
    pattern: /^\/lista\/conferma$/,
    handler(ctx) {
      const t = ctx.url.searchParams.get('t') ?? '';
      const row = confirm(ctx.db, t);
      redirect(ctx.res, row ? `/?stato=${encodeURIComponent(t)}&confermato=1` : '/?errore=link');
    },
  },

  // ---- admin
  {
    method: 'GET',
    pattern: /^\/api\/admin\/waitlist$/,
    handler(ctx) {
      requireAdmin(ctx);
      const rows = ranking(ctx.db);
      const pub = (r: WaitRow & { refs: number }) => ({
        id: r.id,
        email: r.email,
        name: r.name,
        business: r.business,
        city: r.city,
        source: r.source,
        refs: r.refs,
        confirmed: !!r.confirmed_at,
        invitedAt: r.invited_at,
        joined: !!r.joined_user_id,
        createdAt: r.created_at,
      });
      const day = new Date(Date.now() - 86_400_000).toISOString();
      send(ctx.res, 200, {
        stats: {
          total: rows.length,
          confirmed: rows.filter(r => r.confirmed_at).length,
          last24h: rows.filter(r => r.created_at > day).length,
          fromReferral: rows.filter(r => r.referred_by).length,
          invited: rows.filter(r => r.invited_at).length,
          joined: rows.filter(r => r.joined_user_id).length,
        },
        rows: rows.slice(0, 500).map(pub),
      });
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/admin\/waitlist\.csv$/,
    handler(ctx) {
      requireAdmin(ctx);
      const head = [
        'posizione',
        'email',
        'nome',
        'attività',
        'città',
        'amici',
        'confermato',
        'invitato',
        'entrato',
        'origine',
        'iscritto il',
      ];
      const lines = ranking(ctx.db).map((r, i) =>
        [
          i + 1,
          r.email,
          r.name,
          r.business,
          r.city,
          r.refs,
          r.confirmed_at ? 'sì' : 'no',
          r.invited_at ?? '',
          r.joined_user_id ? 'sì' : 'no',
          r.source,
          r.created_at,
        ]
          .map(csvCell)
          .join(',')
      );
      ctx.res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="lista-attesa.csv"',
        'Cache-Control': 'no-store',
      });
      ctx.res.end('﻿' + [head.map(csvCell).join(','), ...lines].join('\r\n'));
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/admin\/waitlist\/invite$/,
    async handler(ctx) {
      const s = requireAdmin(ctx);
      const body = await readJson(ctx.req);
      const ids = Array.isArray(body.ids) ? body.ids.map(x => str(x)) : [];
      const count = Math.min(Math.max(int(body.count, 0), 0), 500);
      const plan = str(body.giftPlan);
      const months = Math.min(Math.max(int(body.giftMonths, 1), 1), 12);
      const gift = plan && plan !== 'free' && isPlan(plan) ? { plan, months } : null;
      // Si invitano solo i confermati non ancora invitati, in ordine di classifica.
      const pending = ranking(ctx.db).filter(r => r.confirmed_at && !r.invited_at);
      const chosen = ids.length ? pending.filter(r => ids.includes(r.id)) : pending.slice(0, count);
      if (!chosen.length) throw new HttpError(400, 'Nessuno da invitare');
      const out = await invite(ctx.db, chosen, gift);
      audit(ctx.db, s.user.id, 'waitlist_invite', null, { n: out.length, gift });
      send(ctx.res, 200, out);
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/admin\/waitlist\/([\w-]+)$/,
    handler(ctx, [id]) {
      const s = requireAdmin(ctx);
      const r = ctx.db.run('DELETE FROM waitlist WHERE id = ?', id);
      if (!r.changes) throw new HttpError(404, 'Iscritto non trovato');
      audit(ctx.db, s.user.id, 'waitlist_delete', null, { id });
      send(ctx.res, 200, { ok: true });
    },
  },
];
