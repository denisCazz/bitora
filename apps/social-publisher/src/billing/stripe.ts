import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.ts';
import { now, type Db } from '../db.ts';
import { HttpError } from '../http.ts';
import { isPlan, type PlanId } from '../plans.ts';

// Stripe via REST, senza SDK: form-encoded in uscita, firma HMAC sui webhook.

type Params = Record<string, string | number | boolean | undefined | null>;

function encode(params: Params): string {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) body.append(k, String(v));
  }
  return body.toString();
}

export async function stripe<T = Record<string, unknown>>(
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  params: Params = {},
  idempotencyKey?: string
): Promise<T> {
  if (!config.stripe.secretKey) throw new HttpError(503, 'Pagamenti non configurati');
  const qs = method === 'GET' ? `?${encode(params)}` : '';
  const headers: Record<string, string> = {
    Authorization: `Bearer ${config.stripe.secretKey}`,
    'Stripe-Version': '2025-08-27.basil',
  };
  if (method !== 'GET') headers['Content-Type'] = 'application/x-www-form-urlencoded';
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  const res = await fetch(`https://api.stripe.com/v1/${path}${qs}`, {
    method,
    headers,
    body: method === 'GET' ? undefined : encode(params),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new HttpError(502, `Stripe: ${data.error?.message ?? res.status}`);
  return data;
}

export function planForPrice(priceId: string): PlanId | null {
  for (const [plan, id] of Object.entries(config.stripe.prices)) {
    if (id && id === priceId && isPlan(plan)) return plan;
  }
  return null;
}

async function ensureCustomer(
  db: Db,
  user: { id: string; email: string; name: string; stripe_customer_id: string | null }
) {
  if (user.stripe_customer_id) return user.stripe_customer_id;
  const c = await stripe<{ id: string }>(
    'POST',
    'customers',
    { email: user.email, name: user.name || undefined, 'metadata[user_id]': user.id },
    `customer-${user.id}`
  );
  db.run('UPDATE users SET stripe_customer_id = ? WHERE id = ?', c.id, user.id);
  return c.id;
}

export async function createCheckout(
  db: Db,
  user: { id: string; email: string; name: string; stripe_customer_id: string | null },
  plan: PlanId
): Promise<string> {
  const price = config.stripe.prices[plan];
  if (!price) throw new HttpError(400, 'Piano non acquistabile');
  const customer = await ensureCustomer(db, user);
  const session = await stripe<{ url: string }>('POST', 'checkout/sessions', {
    mode: 'subscription',
    customer,
    client_reference_id: user.id,
    'line_items[0][price]': price,
    'line_items[0][quantity]': 1,
    'subscription_data[metadata][user_id]': user.id,
    allow_promotion_codes: true,
    billing_address_collection: 'auto',
    'tax_id_collection[enabled]': true,
    'customer_update[name]': 'auto',
    'customer_update[address]': 'auto',
    locale: 'it',
    success_url: `${config.appUrl}/#piano?checkout=ok`,
    cancel_url: `${config.appUrl}/#piano?checkout=annullato`,
  });
  return session.url;
}

export async function createPortal(customerId: string): Promise<string> {
  const s = await stripe<{ url: string }>('POST', 'billing_portal/sessions', {
    customer: customerId,
    return_url: `${config.appUrl}/#piano`,
  });
  return s.url;
}

/** Verifica l'header Stripe-Signature (t=...,v1=...) con tolleranza di 5 minuti. */
export function verifyWebhook(
  payload: Buffer,
  header: string,
  secret: string,
  toleranceSec = 300
): boolean {
  const parts = Object.fromEntries(
    header.split(',').map(p => {
      const i = p.indexOf('=');
      return [p.slice(0, i), p.slice(i + 1)];
    })
  );
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  const expected = createHmac('sha256', secret)
    .update(`${t}.${payload.toString('utf8')}`)
    .digest();
  return header
    .split(',')
    .filter(p => p.startsWith('v1='))
    .some(p => {
      const sig = Buffer.from(p.slice(3), 'hex');
      return sig.length === expected.length && timingSafeEqual(sig, expected);
    });
}

interface StripeSubscription {
  id: string;
  status: string;
  customer: string;
  cancel_at_period_end: boolean;
  metadata?: Record<string, string>;
  items: { data: Array<{ price: { id: string }; current_period_end?: number }> };
  current_period_end?: number;
  discounts?: Array<string | { coupon?: { name?: string; percent_off?: number } }>;
}

export function applySubscription(db: Db, sub: StripeSubscription) {
  const userId =
    sub.metadata?.user_id ||
    db.get<{ id: string }>('SELECT id FROM users WHERE stripe_customer_id = ?', sub.customer)?.id;
  if (!userId) return;
  const item = sub.items.data[0];
  const plan = item ? planForPrice(item.price.id) : null;
  const periodEnd = item?.current_period_end ?? sub.current_period_end;
  const discount = sub.discounts?.find(d => typeof d === 'object') as
    { coupon?: { name?: string; percent_off?: number } } | undefined;
  db.run(
    `UPDATE subscriptions SET plan = ?, status = ?, stripe_subscription_id = ?, current_period_end = ?,
       cancel_at_period_end = ?, discount_label = ?, updated_at = ? WHERE user_id = ?`,
    plan ?? 'free',
    sub.status,
    sub.id,
    periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    sub.cancel_at_period_end ? 1 : 0,
    discount?.coupon ? (discount.coupon.name ?? `-${discount.coupon.percent_off}%`) : null,
    now(),
    userId
  );
}

export async function handleWebhook(
  db: Db,
  event: { id: string; type: string; data: { object: Record<string, unknown> } }
) {
  // Stripe può ripetere lo stesso evento: lo elaboriamo una volta sola.
  if (db.get('SELECT 1 FROM stripe_events WHERE id = ?', event.id)) return;
  const obj = event.data.object;
  switch (event.type) {
    case 'checkout.session.completed': {
      if (typeof obj.subscription === 'string') {
        const sub = await stripe<StripeSubscription>('GET', `subscriptions/${obj.subscription}`, {
          'expand[]': 'discounts',
        });
        applySubscription(db, sub);
      }
      break;
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      applySubscription(db, obj as unknown as StripeSubscription);
      break;
    default:
      break;
  }
  db.run('INSERT INTO stripe_events (id, created_at) VALUES (?, ?)', event.id, now());
}

/** Sconto deciso dall'admin: crea un coupon e lo applica all'abbonamento Stripe esistente. */
export async function applyDiscount(
  subscriptionId: string,
  percent: number,
  months: number | null
) {
  const coupon = await stripe<{ id: string }>('POST', 'coupons', {
    percent_off: percent,
    duration: months ? 'repeating' : 'forever',
    duration_in_months: months ?? undefined,
    name: `Sconto Bitora ${percent}%${months ? ` per ${months} mesi` : ''}`.slice(0, 40),
  });
  return stripe<StripeSubscription>('POST', `subscriptions/${subscriptionId}`, {
    'discounts[0][coupon]': coupon.id,
    'expand[]': 'discounts',
  });
}

export async function removeDiscount(subscriptionId: string) {
  return stripe<StripeSubscription>('POST', `subscriptions/${subscriptionId}`, {
    discounts: '',
    'expand[]': 'discounts',
  });
}

export async function cancelSubscription(subscriptionId: string, immediately: boolean) {
  if (immediately) return stripe<StripeSubscription>('DELETE', `subscriptions/${subscriptionId}`);
  return stripe<StripeSubscription>('POST', `subscriptions/${subscriptionId}`, {
    cancel_at_period_end: true,
  });
}
