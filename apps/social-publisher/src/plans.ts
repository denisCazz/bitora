import { month, now, type Db } from './db.ts';
import { HttpError } from './http.ts';

export type PlanId = 'free' | 'starter' | 'pro' | 'agency';
export type Metric = 'posts' | 'ai_texts' | 'images' | 'videos' | 'voice_chars';

export interface Plan {
  id: PlanId;
  name: string;
  /** Prezzo mensile in euro, solo da mostrare: quello che si paga lo decide il Price su Stripe. */
  priceEur: number;
  pitch: string;
  accounts: number;
  limits: Record<Metric, number>;
}

/** -1 = illimitato. */
export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: 'free',
    name: 'Prova',
    priceEur: 0,
    pitch: 'Per capire se fa per te',
    accounts: 2,
    limits: { posts: 10, ai_texts: 20, images: 3, videos: 0, voice_chars: 0 },
  },
  starter: {
    id: 'starter',
    name: 'Bottega',
    priceEur: 19,
    pitch: 'Un negozio, i suoi social, ogni settimana',
    accounts: 5,
    limits: { posts: 60, ai_texts: 200, images: 40, videos: 0, voice_chars: 5_000 },
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    priceEur: 49,
    pitch: 'Contenuti tutti i giorni, anche video',
    accounts: 15,
    limits: { posts: 300, ai_texts: 1_000, images: 200, videos: 20, voice_chars: 30_000 },
  },
  agency: {
    id: 'agency',
    name: 'Agenzia',
    priceEur: 129,
    pitch: 'Più clienti da un unico posto',
    accounts: 60,
    limits: { posts: -1, ai_texts: -1, images: 800, videos: 80, voice_chars: 120_000 },
  },
};

export const PAID_PLANS: PlanId[] = ['starter', 'pro', 'agency'];

export const isPlan = (p: string): p is PlanId => p in PLANS;

export interface SubscriptionRow {
  user_id: string;
  plan: PlanId;
  status: string;
  stripe_subscription_id: string | null;
  current_period_end: string | null;
  cancel_at_period_end: number;
  discount_label: string | null;
  gift_plan: PlanId | null;
  gift_until: string | null;
  gift_note: string | null;
}

export interface Entitlement {
  plan: Plan;
  source: 'gift' | 'stripe' | 'free' | 'admin';
  subscription: SubscriptionRow | null;
}

const ACTIVE = new Set(['active', 'trialing', 'past_due']);

export function subscription(db: Db, userId: string): SubscriptionRow | null {
  return db.get<SubscriptionRow>('SELECT * FROM subscriptions WHERE user_id = ?', userId) ?? null;
}

/** Il piano che vale adesso: regalo attivo > abbonamento Stripe attivo > gratis. Gli admin non hanno limiti. */
export function entitlement(db: Db, userId: string, role: string): Entitlement {
  const sub = subscription(db, userId);
  if (role === 'admin') {
    return {
      plan: {
        ...PLANS.agency,
        name: 'Admin',
        limits: { posts: -1, ai_texts: -1, images: -1, videos: -1, voice_chars: -1 },
        accounts: -1,
      },
      source: 'admin',
      subscription: sub,
    };
  }
  if (sub?.gift_plan && sub.gift_until && sub.gift_until > now() && isPlan(sub.gift_plan)) {
    return { plan: PLANS[sub.gift_plan], source: 'gift', subscription: sub };
  }
  if (sub && ACTIVE.has(sub.status) && isPlan(sub.plan)) {
    return { plan: PLANS[sub.plan], source: 'stripe', subscription: sub };
  }
  return { plan: PLANS.free, source: 'free', subscription: sub };
}

export function usage(db: Db, userId: string, m = month()): Record<Metric, number> {
  const out: Record<Metric, number> = {
    posts: 0,
    ai_texts: 0,
    images: 0,
    videos: 0,
    voice_chars: 0,
  };
  for (const r of db.all<{ metric: Metric; amount: number }>(
    'SELECT metric, amount FROM usage WHERE user_id = ? AND month = ?',
    userId,
    m
  )) {
    out[r.metric] = r.amount;
  }
  return out;
}

const METRIC_LABEL: Record<Metric, string> = {
  posts: 'post pubblicati',
  ai_texts: 'testi generati',
  images: 'immagini',
  videos: 'video',
  voice_chars: 'caratteri di voce',
};

/** Blocca se l'azione sfora il piano. Va chiamata prima di spendere soldi con le API. */
export function assertQuota(db: Db, userId: string, role: string, metric: Metric, amount = 1) {
  const { plan } = entitlement(db, userId, role);
  const limit = plan.limits[metric];
  if (limit < 0) return;
  const used = usage(db, userId)[metric];
  if (used + amount > limit) {
    const msg =
      limit === 0
        ? `Il piano ${plan.name} non include ${METRIC_LABEL[metric]}. Passa a un piano superiore.`
        : `Hai usato ${used} di ${limit} ${METRIC_LABEL[metric]} questo mese. Passa a un piano superiore per continuare.`;
    throw new HttpError(402, msg, 'quota');
  }
}

export function addUsage(db: Db, userId: string, metric: Metric, amount = 1) {
  db.run(
    `INSERT INTO usage (user_id, month, metric, amount) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, month, metric) DO UPDATE SET amount = amount + excluded.amount`,
    userId,
    month(),
    metric,
    amount
  );
}

export function assertAccountSlot(db: Db, userId: string, role: string, adding = 1) {
  const { plan } = entitlement(db, userId, role);
  if (plan.accounts < 0) return;
  const n = db.get<{ n: number }>(
    'SELECT COUNT(*) AS n FROM social_accounts WHERE user_id = ?',
    userId
  )!.n;
  if (n + adding > plan.accounts) {
    throw new HttpError(
      402,
      `Il piano ${plan.name} permette ${plan.accounts} account collegati. Rimuovine uno o passa a un piano superiore.`,
      'quota'
    );
  }
}

/** Regalo: il piano vale fino alla data, senza Stripe e senza addebiti. Si somma a un regalo in corso. */
export function giveGift(
  db: Db,
  userId: string,
  plan: PlanId,
  months: number,
  note: string | null
) {
  const sub = db.get<{ gift_until: string | null }>(
    'SELECT gift_until FROM subscriptions WHERE user_id = ?',
    userId
  );
  const until = sub?.gift_until && sub.gift_until > now() ? new Date(sub.gift_until) : new Date();
  until.setMonth(until.getMonth() + months);
  db.run(
    'UPDATE subscriptions SET gift_plan = ?, gift_until = ?, gift_note = ?, updated_at = ? WHERE user_id = ?',
    plan,
    until.toISOString(),
    note,
    now(),
    userId
  );
  return until.toISOString();
}
