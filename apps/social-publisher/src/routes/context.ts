import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Session } from '../auth.ts';
import type { Db } from '../db.ts';
import { HttpError } from '../http.ts';

export interface Ctx {
  db: Db;
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  method: string;
  session: Session | null;
}

export type Handler = (ctx: Ctx, params: string[]) => Promise<void> | void;

export interface Route {
  method: string;
  pattern: RegExp;
  handler: Handler;
}

export function requireUser(ctx: Ctx): Session {
  if (!ctx.session) throw new HttpError(401, 'Accedi per continuare', 'auth');
  return ctx.session;
}

export function requireAdmin(ctx: Ctx): Session {
  const s = requireUser(ctx);
  // Mentre impersona, l'admin agisce come l'utente: per tornare admin deve uscire dall'impersonazione.
  if (s.user.role !== 'admin' || s.impersonator)
    throw new HttpError(403, 'Riservato agli amministratori');
  return s;
}

/** Chi sta davvero agendo: l'admin se sta impersonando, altrimenti l'utente. */
export const actorId = (s: Session) => s.impersonator?.id ?? s.user.id;
