import { fileURLToPath } from 'node:url';

// Tutta la configurazione da variabili d'ambiente, letta una volta.
// Le integrazioni non configurate si spengono da sole (e la UI lo dice).

const env = process.env;
const root = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));

export const config = {
  port: Number(env.PORT || 4400),
  host: env.HOST || '127.0.0.1',
  /** URL pubblico dell'app, senza slash finale: serve per redirect OAuth e Stripe. */
  appUrl: (env.APP_URL || `http://127.0.0.1:${env.PORT || 4400}`).replace(/\/+$/, ''),
  secretKey: env.SECRET_KEY || '',
  dbPath: env.DB_PATH || root('data/app.db'),
  mediaDir: env.MEDIA_DIR || root('data/media'),
  publicDir: root('public'),
  adminEmails: (env.ADMIN_EMAILS || '')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean),
  openai: { key: env.OPENAI_API_KEY || '', model: env.OPENAI_MODEL || 'gpt-4.1-mini' },
  meta: {
    appId: env.META_APP_ID || '',
    appSecret: env.META_APP_SECRET || '',
    version: env.META_GRAPH_VERSION || 'v23.0',
  },
  linkedin: {
    clientId: env.LINKEDIN_CLIENT_ID || '',
    clientSecret: env.LINKEDIN_CLIENT_SECRET || '',
    scopes: env.LINKEDIN_SCOPES || 'openid profile w_member_social',
  },
  stripe: {
    secretKey: env.STRIPE_SECRET_KEY || '',
    webhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
    prices: {
      starter: env.STRIPE_PRICE_STARTER || '',
      pro: env.STRIPE_PRICE_PRO || '',
      agency: env.STRIPE_PRICE_AGENCY || '',
    } as Record<string, string>,
  },
  higgsfield: {
    /** Formato "KEY_ID:KEY_SECRET", come l'SDK ufficiale. */
    key:
      env.HIGGSFIELD_KEY ||
      (env.HF_API_KEY && env.HF_API_SECRET ? `${env.HF_API_KEY}:${env.HF_API_SECRET}` : ''),
    baseUrl: (env.HIGGSFIELD_BASE_URL || 'https://api.higgsfield.ai').replace(/\/+$/, ''),
    imageModel: env.HIGGSFIELD_IMAGE_MODEL || 'bytedance/seedream/v4/text-to-image',
    /** Nessun default: l'id del modello image-to-video va preso dalla console Higgsfield. */
    videoModel: env.HIGGSFIELD_VIDEO_MODEL || '',
  },
  elevenlabs: {
    key: env.ELEVENLABS_API_KEY || '',
    voiceId: env.ELEVENLABS_VOICE_ID || '',
    model: env.ELEVENLABS_MODEL || 'eleven_multilingual_v2',
  },
  uploadpost: {
    key: env.UPLOADPOST_API_KEY || '',
    baseUrl: (env.UPLOADPOST_BASE_URL || 'https://api.upload-post.com/api').replace(/\/+$/, ''),
    /** Prefisso dei profili: utile se lo stesso account Upload-Post serve più app. */
    prefix: env.UPLOADPOST_PROFILE_PREFIX || 'bitora_',
    logoUrl: env.UPLOADPOST_LOGO_URL || '',
    pollTries: Number(env.UPLOADPOST_POLL_TRIES || 20),
    pollMs: Number(env.UPLOADPOST_POLL_MS || 3000),
  },
  /** Pre-lancio: "/" mostra la landing con la lista d'attesa e ci si iscrive solo con invito. */
  prelaunch: ['1', 'true', 'si', 'sì', 'yes'].includes((env.PRELAUNCH || '').toLowerCase()),
  /** Promessa mostrata sulla landing: decidila tu, è un impegno verso chi si iscrive. */
  waitlistOffer:
    env.WAITLIST_OFFER || 'Chi si iscrive ora entra per primo e ha il prezzo di lancio riservato.',
  mail: {
    resendKey: env.RESEND_API_KEY || '',
    from: env.MAIL_FROM || 'Bitora Social <social@bitora.it>',
    replyTo: env.MAIL_REPLY_TO || '',
  },
  get secureCookies() {
    return this.appUrl.startsWith('https://');
  },
};

export function features() {
  return {
    ai: !!config.openai.key,
    stripe: !!config.stripe.secretKey,
    meta: !!(config.meta.appId && config.meta.appSecret),
    linkedin: !!(config.linkedin.clientId && config.linkedin.clientSecret),
    images: !!config.higgsfield.key,
    video: !!(config.higgsfield.key && config.higgsfield.videoModel),
    voice: !!config.elevenlabs.key,
    uploadpost: !!config.uploadpost.key,
    mail: !!config.mail.resendKey,
    prelaunch: config.prelaunch,
  };
}
