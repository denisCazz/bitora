import {
  listAccounts,
  getAccount,
  setCheck,
  toPublic,
  upsertAccount,
  credentials,
} from '../accounts.ts';
import { generatePosts } from '../ai.ts';
import { audit } from '../auth.ts';
import { config, features } from '../config.ts';
import { HttpError, readJson, send, str } from '../http.ts';
import { listVoices, textToSpeech } from '../media/elevenlabs.ts';
import { submitImage, submitVideo } from '../media/higgsfield.ts';
import {
  deleteLocalFile,
  insertMedia,
  listMedia,
  refreshPending,
  saveLocalFile,
  type MediaRow,
} from '../media/library.ts';
import { addUsage, assertAccountSlot, assertQuota } from '../plans.ts';
import { getProvider, providers, type Platform } from '../providers/index.ts';
import { publishAll, type PublishItem } from '../publish.ts';
import {
  connectedAccounts,
  disconnectPlatform,
  getProfile,
  UP_PLATFORMS,
} from '../providers/uploadpost.ts';
import { actorId, requireUser, type Route } from './context.ts';

const httpsUrl = (v: unknown): string | undefined => {
  const s = str(v, 2000).trim();
  if (!s) return undefined;
  // I file nostri (/media) sono ammessi anche in sviluppo, quando APP_URL è http.
  if (!/^https:\/\/[^\s]+$/.test(s) && !s.startsWith(`${config.appUrl}/media/`)) {
    throw new HttpError(400, 'I file devono avere un indirizzo https');
  }
  return s;
};

const publicMedia = (m: MediaRow) => ({
  id: m.id,
  kind: m.kind,
  status: m.status,
  prompt: m.prompt,
  url: m.url,
  error: m.error,
  createdAt: m.created_at,
});

export const appRoutes: Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/platforms$/,
    handler(ctx) {
      requireUser(ctx);
      const f = features();
      send(
        ctx.res,
        200,
        Object.values(providers).map(p => ({
          platform: p.platform,
          label: p.label,
          auth: p.auth,
          maxChars: p.maxChars,
          requiresImage: p.requiresImage,
          supportsVideo: p.supportsVideo,
          requiresVideo: !!p.requiresVideo,
          notes: p.notes,
          uploadpost: f.uploadpost && UP_PLATFORMS.includes(p.platform),
          oauth:
            p.platform === 'facebook' || p.platform === 'instagram'
              ? f.meta
              : p.platform === 'linkedin'
                ? f.linkedin
                : false,
        }))
      );
    },
  },

  // ---- Account social
  {
    method: 'GET',
    pattern: /^\/api\/accounts$/,
    handler(ctx) {
      const s = requireUser(ctx);
      send(ctx.res, 200, listAccounts(ctx.db, s.user.id).map(toPublic));
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/accounts$/,
    async handler(ctx) {
      const s = requireUser(ctx);
      const body = await readJson(ctx.req);
      const provider = getProvider(str(body.platform));
      const input = {
        username: str(body.username, 200).trim(),
        secret: str(body.secret, 4000),
        targetId: str(body.targetId, 200).trim() || undefined,
        serviceUrl: str(body.serviceUrl, 300).trim() || undefined,
      };
      if (
        input.serviceUrl &&
        !/^https:\/\//.test(input.serviceUrl) &&
        process.env.NODE_ENV === 'production'
      ) {
        throw new HttpError(400, 'Il server deve essere https');
      }
      if (!input.secret)
        throw new HttpError(
          400,
          provider.auth === 'password' ? 'Inserisci la password' : 'Inserisci il token'
        );
      assertAccountSlot(ctx.db, s.user.id, s.user.role);
      let displayName: string;
      try {
        displayName = (await provider.verify(input)).displayName;
      } catch (err) {
        throw new HttpError(422, `Accesso non riuscito: ${(err as Error).message}`);
      }
      const { id } = upsertAccount(ctx.db, s.user.id, {
        platform: provider.platform,
        label: str(body.label, 100).trim() || displayName,
        username: input.username,
        secret: input.secret,
        targetId: input.targetId,
        serviceUrl: input.serviceUrl,
        via: provider.auth === 'password' ? 'password' : 'token',
        checkMsg: `Collegato come ${displayName}`,
      });
      send(ctx.res, 201, toPublic(getAccount(ctx.db, s.user.id, id)!));
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/accounts\/([\w-]+)\/verify$/,
    async handler(ctx, [id]) {
      const s = requireUser(ctx);
      const a = getAccount(ctx.db, s.user.id, id);
      if (!a) throw new HttpError(404, 'Account non trovato');
      try {
        if (a.connected_via === 'uploadpost') {
          const acc = connectedAccounts(await getProfile(s.user.id)).find(
            ([p]) => p === a.platform
          )?.[1];
          if (!acc) throw new Error('Il social non risulta più collegato: ricollegalo');
          if (acc.reauth_required) throw new Error('Il social chiede di accedere di nuovo');
          setCheck(ctx.db, a.id, true, 'Collegato tramite Upload-Post');
          return send(ctx.res, 200, toPublic(getAccount(ctx.db, s.user.id, id)!));
        }
        const out = await getProvider(a.platform).verify(credentials(a));
        setCheck(ctx.db, a.id, true, `Collegato come ${out.displayName}`);
      } catch (err) {
        setCheck(ctx.db, a.id, false, (err as Error).message);
      }
      send(ctx.res, 200, toPublic(getAccount(ctx.db, s.user.id, id)!));
    },
  },
  {
    method: 'PATCH',
    pattern: /^\/api\/accounts\/([\w-]+)$/,
    async handler(ctx, [id]) {
      const s = requireUser(ctx);
      const body = await readJson(ctx.req);
      const label = str(body.label, 100).trim();
      if (!label) throw new HttpError(400, 'Il nome non può essere vuoto');
      const r = ctx.db.run(
        'UPDATE social_accounts SET label = ? WHERE id = ? AND user_id = ?',
        label,
        id,
        s.user.id
      );
      if (!r.changes) throw new HttpError(404, 'Account non trovato');
      send(ctx.res, 200, toPublic(getAccount(ctx.db, s.user.id, id)!));
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/accounts\/([\w-]+)$/,
    async handler(ctx, [id]) {
      const s = requireUser(ctx);
      const a = getAccount(ctx.db, s.user.id, id);
      if (!a) throw new HttpError(404, 'Account non trovato');
      if (a.connected_via === 'uploadpost') {
        const siblings = ctx.db.get<{ n: number }>(
          "SELECT COUNT(*) AS n FROM social_accounts WHERE user_id = ? AND platform = ? AND connected_via = 'uploadpost' AND id <> ?",
          s.user.id,
          a.platform,
          a.id
        )!.n;
        // Ultima pagina di quel social: lo scolleghiamo davvero. Altrimenti la nascondiamo e basta.
        if (siblings === 0) await disconnectPlatform(s.user.id, a.platform);
        else
          ctx.db.run(
            'INSERT OR IGNORE INTO uploadpost_hidden (user_id, platform, target_id) VALUES (?, ?, ?)',
            s.user.id,
            a.platform,
            a.target_id ?? ''
          );
      }
      ctx.db.run('DELETE FROM social_accounts WHERE id = ? AND user_id = ?', id, s.user.id);
      send(ctx.res, 200, { ok: true });
    },
  },

  // ---- Testi AI e pubblicazione
  {
    method: 'POST',
    pattern: /^\/api\/generate$/,
    async handler(ctx) {
      const s = requireUser(ctx);
      const body = await readJson(ctx.req);
      const brief = str(body.brief, 3000).trim();
      if (!brief) throw new HttpError(400, 'Scrivi cosa vuoi comunicare');
      const ids = Array.isArray(body.accountIds) ? body.accountIds.map(x => str(x)) : [];
      const accounts = ids.map(id => getAccount(ctx.db, s.user.id, id)).filter(a => !!a);
      if (!accounts.length) throw new HttpError(400, 'Scegli almeno un account');
      if (features().ai) assertQuota(ctx.db, s.user.id, s.user.role, 'ai_texts');
      const out = await generatePosts({
        brief,
        platforms: accounts.map(a => a.platform as Platform),
        business: str(body.business, 300),
        tone: str(body.tone, 100),
      });
      if (out.usedAi) addUsage(ctx.db, s.user.id, 'ai_texts');
      send(ctx.res, 200, {
        usedAi: out.usedAi,
        imagePrompt: out.imagePrompt,
        items: accounts.map(a => ({
          accountId: a.id,
          platform: a.platform,
          text: out.posts[a.platform] ?? brief,
        })),
      });
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/publish$/,
    async handler(ctx) {
      const s = requireUser(ctx);
      const body = await readJson<{ brief?: unknown; items?: unknown; dryRun?: unknown }>(ctx.req);
      const raw = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
      const items: PublishItem[] = raw.slice(0, 50).map(i => ({
        accountId: str(i.accountId),
        text: str(i.text, 70_000),
        imageUrl: httpsUrl(i.imageUrl),
        videoUrl: httpsUrl(i.videoUrl),
        imageAlt: str(i.imageAlt, 1000) || undefined,
      }));
      if (!items.length) throw new HttpError(400, 'Niente da pubblicare');
      const dryRun = body.dryRun === true;
      if (!dryRun) assertQuota(ctx.db, s.user.id, s.user.role, 'posts', items.length);
      const results = await publishAll(ctx.db, s.user.id, str(body.brief, 3000), items, {
        dryRun,
        byAdminId: s.impersonator?.id ?? null,
      });
      send(ctx.res, 200, { results });
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/history$/,
    handler(ctx) {
      const s = requireUser(ctx);
      const rows = ctx.db.all<{
        id: string;
        brief: string;
        results_json: string;
        created_at: string;
        by_admin_id: string | null;
      }>(
        'SELECT id, brief, results_json, created_at, by_admin_id FROM posts WHERE user_id = ? ORDER BY created_at DESC LIMIT 100',
        s.user.id
      );
      send(
        ctx.res,
        200,
        rows.map(r => ({
          id: r.id,
          brief: r.brief,
          at: r.created_at,
          byAdmin: !!r.by_admin_id,
          results: JSON.parse(r.results_json),
        }))
      );
    },
  },

  // ---- Studio: immagini, video, voce
  {
    method: 'GET',
    pattern: /^\/api\/media$/,
    async handler(ctx) {
      const s = requireUser(ctx);
      if (features().images) await refreshPending(ctx.db, s.user.id);
      send(ctx.res, 200, listMedia(ctx.db, s.user.id).map(publicMedia));
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/media\/image$/,
    async handler(ctx) {
      const s = requireUser(ctx);
      const body = await readJson(ctx.req);
      const prompt = str(body.prompt, 2000).trim();
      if (prompt.length < 3) throw new HttpError(400, "Descrivi l'immagine");
      assertQuota(ctx.db, s.user.id, s.user.role, 'images');
      const job = await submitImage(prompt, str(body.aspect, 10));
      addUsage(ctx.db, s.user.id, 'images');
      const m = insertMedia(ctx.db, {
        user_id: s.user.id,
        kind: 'image',
        provider: 'higgsfield',
        status: 'queued',
        prompt,
        request_id: job.requestId,
        status_url: job.statusUrl,
        url: null,
        error: null,
      });
      send(ctx.res, 202, publicMedia(m));
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/media\/video$/,
    async handler(ctx) {
      const s = requireUser(ctx);
      const body = await readJson(ctx.req);
      const imageUrl = httpsUrl(body.imageUrl);
      if (!imageUrl) throw new HttpError(400, "Scegli l'immagine da animare");
      const prompt = str(body.prompt, 1000).trim() || 'subtle natural camera movement';
      assertQuota(ctx.db, s.user.id, s.user.role, 'videos');
      const job = await submitVideo(imageUrl, prompt);
      addUsage(ctx.db, s.user.id, 'videos');
      const m = insertMedia(ctx.db, {
        user_id: s.user.id,
        kind: 'video',
        provider: 'higgsfield',
        status: 'queued',
        prompt,
        request_id: job.requestId,
        status_url: job.statusUrl,
        url: null,
        error: null,
      });
      send(ctx.res, 202, publicMedia(m));
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/voices$/,
    async handler(ctx) {
      requireUser(ctx);
      send(ctx.res, 200, await listVoices());
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/media\/voice$/,
    async handler(ctx) {
      const s = requireUser(ctx);
      const body = await readJson(ctx.req);
      const text = str(body.text, 5000).trim();
      if (!text) throw new HttpError(400, 'Scrivi il testo da leggere');
      const chars = [...text].length;
      assertQuota(ctx.db, s.user.id, s.user.role, 'voice_chars', chars);
      const audio = await textToSpeech(text, str(body.voiceId, 64));
      addUsage(ctx.db, s.user.id, 'voice_chars', chars);
      const file = await saveLocalFile(audio, 'mp3');
      const m = insertMedia(ctx.db, {
        user_id: s.user.id,
        kind: 'audio',
        provider: 'elevenlabs',
        status: 'completed',
        prompt: text,
        request_id: null,
        status_url: null,
        url: file.url,
        error: null,
      });
      send(ctx.res, 201, publicMedia(m));
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/media\/([\w-]+)$/,
    async handler(ctx, [id]) {
      const s = requireUser(ctx);
      const m = ctx.db.get<MediaRow>(
        'SELECT * FROM media WHERE id = ? AND user_id = ?',
        id,
        s.user.id
      );
      if (!m) throw new HttpError(404, 'File non trovato');
      ctx.db.run('DELETE FROM media WHERE id = ?', id);
      await deleteLocalFile(m.url);
      if (s.impersonator) audit(ctx.db, actorId(s), 'media_delete', s.user.id, { id });
      send(ctx.res, 200, { ok: true });
    },
  },
];
