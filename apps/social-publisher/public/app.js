// Bitora Social: interfaccia senza framework. Lo stato vive qui, ogni vista è una funzione che
// restituisce HTML (sempre passando i dati per esc()) e gli eventi sono delegati con data-action.

const root = document.getElementById('root');
const dialog = document.getElementById('dialog');
const drawer = document.getElementById('drawer');

const state = {
  me: null,
  platforms: [],
  accounts: [],
  media: [],
  history: null,
  voices: null,
  selected: new Set(JSON.parse(localStorage.getItem('sp.selected') || '[]')),
  draft: {
    brief: '',
    business: localStorage.getItem('sp.business') || '',
    tone: localStorage.getItem('sp.tone') || '',
    items: null,
    imagePrompt: '',
    attachment: null,
    results: null,
  },
  studioTab: 'image',
  studio: { prompt: '', motion: '', text: '', voiceId: '' },
  aspect: '4:5',
  authMode: 'login',
  pub: null,
  invite: null,
  admin: { tab: 'users', q: '', users: null, overview: null, audit: null, waitlist: null },
};

// ---------- utilità ----------
const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const icon = id => `<svg aria-hidden="true"><use href="#i-${id}"></use></svg>`;
const fmtDate = iso =>
  iso
    ? new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
const fmtDateTime = iso =>
  iso
    ? new Date(iso).toLocaleString('it-IT', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';
const n = v => Number(v).toLocaleString('it-IT');
const plural = (k, one, many) => `${k} ${k === 1 ? one : many}`;

const PLATFORM = {
  bluesky: { name: 'Bluesky', mark: 'b' },
  facebook: { name: 'Facebook', mark: 'f' },
  instagram: { name: 'Instagram', mark: 'ig' },
  linkedin: { name: 'LinkedIn', mark: 'in' },
  tiktok: { name: 'TikTok', mark: 'tt' },
  x: { name: 'X', mark: 'x' },
  threads: { name: 'Threads', mark: '@' },
  youtube: { name: 'YouTube', mark: 'yt' },
  pinterest: { name: 'Pinterest', mark: 'p' },
  google_business: { name: 'Google Business', mark: 'G' },
};
const platformName = p => PLATFORM[p]?.name ?? p;

/** Regole di una piattaforma per un account: tramite Upload-Post anche Bluesky accetta video. */
function rules(a) {
  const p = state.platforms.find(x => x.platform === a?.platform) || { maxChars: 9999 };
  return { ...p, supportsVideo: p.supportsVideo || a?.connected_via === 'uploadpost' };
}

function initials(label) {
  const words = String(label || '?')
    .replace(/^@/, '')
    .split(/[\s._-]+/)
    .filter(Boolean);
  return esc(((words[0]?.[0] ?? '?') + (words[1]?.[0] ?? '')).toUpperCase());
}

function avatar(a, size = '') {
  const inner = a.avatar_url
    ? `<img src="${esc(a.avatar_url)}" alt="" loading="lazy" />`
    : initials(a.label);
  return `<span class="avatar ${size}">${inner}<span class="badge p-${esc(a.platform)}">${esc(PLATFORM[a.platform]?.mark ?? '')}</span></span>`;
}

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/auth/login') {
    state.me = null;
    render();
  }
  if (!res.ok) {
    const err = new Error(data.error || `Errore ${res.status}`);
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

function toast(msg, kind = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  const box = document.getElementById('toasts');
  // Al massimo tre messaggi insieme, e mai due uguali.
  [...box.children].filter(t => t.textContent === msg).forEach(t => t.remove());
  box.append(el);
  while (box.children.length > 3) box.firstElementChild.remove();
  setTimeout(() => el.remove(), kind === 'bad' ? 6000 : 3200);
}

/** Mette il bottone in attesa mentre gira fn; gli errori diventano un toast leggibile. */
async function busy(btn, fn) {
  if (btn) {
    btn.classList.add('is-busy');
    btn.disabled = true;
  }
  try {
    return await fn();
  } catch (err) {
    if (err.code === 'quota') toastQuota(err.message);
    else toast(err.message, 'bad');
  } finally {
    if (btn) {
      btn.classList.remove('is-busy');
      btn.disabled = false;
    }
  }
}

function toastQuota(msg) {
  openDialog(`
    <div class="dialog-head"><h2>Hai raggiunto il limite</h2>${closeBtn()}</div>
    <p>${esc(msg)}</p>
    <div class="dialog-actions"><button class="btn ghost" data-action="close">Più tardi</button><a class="btn" href="#piano" data-action="close">Vedi i piani</a></div>`);
}

const closeBtn = () =>
  `<button class="icon-btn" data-action="close" aria-label="Chiudi">${icon('x')}</button>`;

function openDialog(html, el = dialog) {
  el.innerHTML = `<div class="dialog-body">${html}</div>`;
  if (!el.open) el.showModal();
  el.querySelector('[autofocus]')?.focus();
  applyWidths(el);
}
const closeDialogs = () => {
  if (dialog.open) dialog.close();
  if (drawer.open) drawer.close();
};
for (const d of [dialog, drawer]) {
  d.addEventListener('click', e => {
    if (e.target === d) d.close(); // clic sullo sfondo
  });
}

/** La CSP vieta gli attributi style: le larghezze delle barre si impostano via CSSOM. */
function applyWidths(scope = document) {
  scope.querySelectorAll('[data-w]').forEach(el => {
    el.style.width = `${Math.min(100, Number(el.dataset.w))}%`;
  });
}

const route = () => {
  const [view, query] = location.hash.replace(/^#/, '').split('?');
  return { view: view || 'crea', params: new URLSearchParams(query || '') };
};

// ---------- dati ----------
async function loadMe() {
  try {
    state.me = await api('GET', '/api/me');
  } catch {
    state.me = null;
  }
}

async function loadAccounts() {
  state.accounts = await api('GET', '/api/accounts');
  const ids = new Set(state.accounts.map(a => a.id));
  state.selected = new Set([...state.selected].filter(id => ids.has(id)));
  if (!state.selected.size) state.accounts.forEach(a => state.selected.add(a.id));
  saveSelected();
}
const saveSelected = () => localStorage.setItem('sp.selected', JSON.stringify([...state.selected]));

async function loadMedia() {
  state.media = await api('GET', '/api/media');
  schedulePoll();
}

let pollTimer = null;
function schedulePoll() {
  clearTimeout(pollTimer);
  const pending = state.media.some(m => m.status === 'queued' || m.status === 'in_progress');
  if (!pending) return;
  pollTimer = setTimeout(async () => {
    const before = new Map(state.media.map(m => [m.id, m.status]));
    await loadMedia().catch(() => {});
    const done = state.media.filter(
      m => m.status === 'completed' && before.get(m.id) !== 'completed'
    );
    if (done.length)
      toast(done.length === 1 ? 'Il tuo file è pronto' : `${done.length} file pronti`);
    if (['studio', 'crea'].includes(route().view)) render();
  }, 4000);
}

// ---------- shell ----------
const NAV = [
  ['crea', 'Crea', 'create'],
  ['account', 'Account', 'accounts'],
  ['studio', 'Studio', 'studio'],
  ['storico', 'Storico', 'history'],
  ['piano', 'Piano', 'plan'],
];

function shell(view, content) {
  const me = state.me;
  const nav = [
    ...NAV,
    ...(me.user.role === 'admin' && !me.impersonator ? [['admin', 'Admin', 'admin']] : []),
  ];
  return `
  <div class="shell">
    ${
      me.impersonator
        ? `<div class="banner">Stai usando l'app come ${esc(me.user.email)}. Quello che fai resta registrato a tuo nome.
           <button class="btn soft" data-action="stop-impersonating">Torna admin</button></div>`
        : ''
    }
    <aside class="rail">
      <a class="brand" href="#crea"><span class="brand-mark">b</span><span class="brand-name">Bitora Social<small>Post con l'AI</small></span></a>
      <nav class="nav" aria-label="Sezioni">
        ${nav.map(([id, label, ic]) => `<a href="#${id}" ${id === view ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`).join('')}
      </nav>
      <div class="rail-foot">
        <div class="who"><span class="avatar">${initials(me.user.name || me.user.email)}</span>
          <div><strong>${esc(me.user.name || me.user.email.split('@')[0])}</strong><small>Piano ${esc(me.plan.name)}</small></div></div>
        <button class="link-quiet" data-action="logout">Esci</button>
      </div>
    </aside>
    <main id="main" tabindex="-1">${content}</main>
  </div>`;
}

// ---------- accesso ----------
function authView() {
  const inv = state.invite;
  const signup = state.authMode === 'signup' || !!inv;
  const closed = state.pub?.prelaunch && !inv;
  const switchLine = signup
    ? `Hai già un account? <button type="button" class="textlink" data-action="auth-mode">Accedi</button>`
    : closed
      ? `Non hai ancora un invito? <a href="/">Iscriviti alla lista d’attesa</a>`
      : `Non hai un account? <button type="button" class="textlink" data-action="auth-mode">Registrati gratis</button>`;
  return `
  <div class="auth"><form class="card" data-form="${signup ? 'signup' : 'login'}" novalidate>
    <span class="brand"><span class="brand-mark">b</span><span class="brand-name">Bitora Social</span></span>
    <div class="stack">
      <h1>${inv ? 'Il tuo invito è arrivato' : signup ? 'Crea il tuo account' : 'Bentornato'}</h1>
      <p class="muted">${signup ? 'Scrivi cosa vuoi comunicare: i post per ogni social li prepara l’AI.' : 'Accedi per preparare e pubblicare i tuoi post.'}</p>
      ${inv?.gift ? `<p class="pill ok">In regalo: ${inv.gift.months === 1 ? 'un mese' : `${inv.gift.months} mesi`} del piano ${esc(inv.gift.plan)}</p>` : ''}
    </div>
    ${inv ? `<input type="hidden" name="invite" value="${esc(inv.token)}" />` : ''}
    ${signup ? `<label class="field">Nome<input class="input" name="name" autocomplete="name" value="${esc(inv?.name ?? '')}" required /></label>` : ''}
    <label class="field">Email<input class="input" name="email" type="email" autocomplete="email" value="${esc(inv?.email ?? '')}" ${inv ? 'readonly' : 'autofocus'} required /></label>
    <label class="field">Password<input class="input" name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="10" required />
      ${signup ? '<span class="hint">Almeno 10 caratteri.</span>' : ''}</label>
    <button class="btn big" type="submit">${signup ? 'Crea account' : 'Accedi'}</button>
    <p class="muted small">${switchLine}</p>
  </form></div>`;
}

// ---------- Crea ----------
function createView() {
  const d = state.draft;
  if (!state.accounts.length) {
    return `
    <div class="page-head"><div><h1>Crea un post</h1></div></div>
    <div class="card empty">${icon('accounts')}
      <h2>Collega il primo account</h2>
      <p>Facebook, Instagram, LinkedIn o Bluesky. Dopo scrivi un'idea e l'AI prepara un post per ognuno.</p>
      <a class="btn" href="#account">Collega un account</a></div>`;
  }
  const chips = state.accounts
    .map(a => {
      const on = state.selected.has(a.id);
      return `<button class="chip" type="button" data-action="toggle-account" data-id="${a.id}" aria-pressed="${on}" title="${esc(platformName(a.platform))}: ${esc(a.label)}">
        ${avatar(a)}<span class="name">${esc(a.label)}</span></button>`;
    })
    .join('');
  const att = d.attachment;
  return `
  <div class="page-head"><div><h1>Cosa vuoi dire oggi?</h1>
    <p>Scrivi l'idea come la diresti a un amico. L'AI la adatta a ogni social, tu controlli prima di pubblicare.</p></div></div>
  <section class="card composer" aria-label="Nuovo post">
    <div class="spread"><h2>Dove pubblicare</h2><span class="muted small">${plural(state.selected.size, 'account scelto', 'account scelti')}</span></div>
    <div class="who-picker">${chips}<a class="chip add" href="#account" title="Collega un altro account"><span class="avatar">${icon('plus')}</span><span class="name">Aggiungi</span></a></div>
    <label class="sr-only" for="brief">La tua idea</label>
    <textarea id="brief" class="textarea brief" data-bind="brief" placeholder="Es. venerdì sera pizza e birra artigianale a 15 €, prenotazioni al 011 123 4567">${esc(d.brief)}</textarea>
    <div class="attach">
      <div class="thumb">${att ? mediaEl(att, true) : icon('image')}</div>
      <div class="grow"><strong>${att ? (att.kind === 'video' ? 'Video allegato' : 'Foto allegata') : 'Foto o video'}</strong>
        <p class="muted small">${att ? 'Va su tutti i social che la accettano.' : 'Facoltativa, obbligatoria solo per Instagram.'}</p></div>
      ${att ? `<button class="icon-btn" data-action="detach" aria-label="Togli allegato">${icon('x')}</button>` : ''}
      <button class="btn ghost" data-action="pick-media">${att ? 'Cambia' : 'Aggiungi'}</button>
    </div>
    <details class="more"><summary>Dai più contesto all'AI</summary>
      <div class="brief-extra">
        <label class="field">La tua attività<input class="input" data-bind="business" value="${esc(d.business)}" placeholder="Pizzeria a Carmagnola, forno a legna" /></label>
        <label class="field">Tono<input class="input" data-bind="tone" value="${esc(d.tone)}" placeholder="Amichevole, alla mano" /></label>
      </div>
    </details>
    <div class="row"><button class="btn big" data-action="generate">${icon('spark')}${d.items ? 'Riscrivi i post' : 'Scrivi i post'}</button></div>
  </section>
  ${d.items ? previewsView() : ''}`;
}

function mediaEl(m, muted = false) {
  if (m.kind === 'video')
    return `<video src="${esc(m.url)}" ${muted ? 'muted' : 'controls'} playsinline preload="metadata"></video>`;
  if (m.kind === 'audio') return `<audio src="${esc(m.url)}" controls preload="none"></audio>`;
  return `<img src="${esc(m.url)}" alt="" loading="lazy" />`;
}

function previewsView() {
  const d = state.draft;
  const att = d.attachment;
  const cards = d.items
    .map((it, i) => {
      const a = state.accounts.find(x => x.id === it.accountId);
      if (!a) return '';
      const p = rules(a);
      const len = [...it.text].length;
      const r = d.results?.find(x => x.accountId === it.accountId);
      const needsMedia = p.requiresVideo ? att?.kind !== 'video' : p.requiresImage && !att;
      const badVideo = att?.kind === 'video' && !p.supportsVideo;
      return `<article class="preview">
        <div class="preview-head">${avatar(a)}<div><strong>${esc(a.label)}</strong><span class="muted small">${esc(platformName(a.platform))}</span></div></div>
        <label class="sr-only" for="t${i}">Testo per ${esc(a.label)}</label>
        <textarea id="t${i}" data-item="${i}" maxlength="${p.maxChars + 500}">${esc(it.text)}</textarea>
        ${att && !badVideo ? `<div class="media">${mediaEl(att, true)}</div>` : ''}
        ${needsMedia ? `<p class="pill warn">${esc(platformName(a.platform))} vuole ${p.requiresVideo ? 'un video' : 'una foto o un video'}</p>` : ''}
        ${badVideo ? `<p class="pill warn">${esc(platformName(a.platform))} non accetta video: il post esce senza</p>` : ''}
        <div class="preview-foot"><span class="count ${len > p.maxChars ? 'over' : ''}" data-count="${i}">${n(len)} / ${n(p.maxChars)}</span></div>
        ${r ? `<p class="result ${r.ok ? 'ok' : 'bad'}">${r.ok ? (d.results.dry ? 'Pronto, nessun problema trovato' : r.url ? `Pubblicato. <a href="${esc(r.url)}" target="_blank" rel="noopener">Apri il post</a>` : 'Pubblicato') : esc(r.error)}</p>` : ''}
      </article>`;
    })
    .join('');
  const k = d.items.length;
  return `
  <section aria-label="Anteprime"><div class="previews">${cards}</div>
  <div class="publish-bar"><button class="textlink" data-action="dry-run">Controlla senza pubblicare</button>
    <button class="btn big" data-action="publish">${icon('send')}Pubblica su ${plural(k, 'account', 'account')}</button></div></section>`;
}

// ---------- Account ----------
function accountView() {
  const me = state.me;
  const limit = me.plan.accounts < 0 ? '∞' : me.plan.accounts;
  const cards = state.accounts
    .map(
      a => `<article class="card acc-card">
      <div class="acc-top">${avatar(a)}<div class="grow"><strong>${esc(a.label)}</strong><span class="muted small">${esc(platformName(a.platform))}${a.username && a.username !== a.label ? ` · ${esc(a.username)}` : ''}</span></div></div>
      <div class="spread">
        ${a.needsReconnect ? `<span class="pill bad">Da ricollegare</span>` : `<span class="pill ok">Collegato</span>`}
        <div class="row">
          <button class="icon-btn" data-action="verify-account" data-id="${a.id}" aria-label="Controlla collegamento">${icon('refresh')}</button>
          <button class="icon-btn" data-action="remove-account" data-id="${a.id}" aria-label="Scollega">${icon('trash')}</button>
        </div>
      </div>
      ${a.last_check_ok === 0 ? `<p class="small muted">${esc(a.last_check_msg)}</p>` : ''}
      ${a.expires_at ? `<p class="small muted">Accesso valido fino al ${fmtDate(a.expires_at)}</p>` : ''}
    </article>`
    )
    .join('');
  const meta = state.platforms.find(p => p.platform === 'facebook')?.oauth;
  const li = state.platforms.find(p => p.platform === 'linkedin')?.oauth;
  const up = me.features.uploadpost;
  const upMarks = state.platforms
    .filter(p => p.uploadpost)
    .map(
      p =>
        `<span class="avatar sm p-${esc(p.platform)}" title="${esc(platformName(p.platform))}">${esc(PLATFORM[p.platform]?.mark ?? '')}</span>`
    )
    .join('');
  const upCard = up
    ? `<section class="card up-card" aria-label="Collega i tuoi social">
    <div class="stack"><h2>Collega i tuoi social</h2>
    <p class="muted">Un solo passaggio per Instagram, Facebook, LinkedIn, TikTok, YouTube e gli altri. Accedi direttamente al sito di ciascun social: la password non passa da noi e puoi revocare l'accesso quando vuoi.</p>
    <div class="platform-row" aria-hidden="true">${upMarks}</div>
    <div class="row"><button class="btn big" type="button" data-action="uploadpost-connect">${icon('plus')}Collega i tuoi social</button>
    <button class="btn ghost" type="button" data-action="uploadpost-sync">${icon('refresh')}Aggiorna elenco</button></div></div>
  </section>`
    : '';
  return `
  <div class="page-head"><div><h1>I tuoi account</h1><p>${state.accounts.length} di ${limit} account del piano ${esc(me.plan.name)}.</p></div></div>
  ${state.accounts.length ? `<div class="grid">${cards}</div>` : ''}
  ${upCard}
  <section class="card" aria-label="${up ? 'Altri modi di collegamento' : 'Collega un account'}">
    <div class="stack"><h2>${up ? 'Altri modi di collegamento' : 'Collega un account'}</h2>
    <p class="muted">${up ? 'Collegamenti diretti, utili se preferisci non usare il passaggio unico.' : "Facebook, Instagram e LinkedIn si collegano dal loro sito: non ci dai la password, puoi revocare l'accesso quando vuoi."}</p>
    <div class="connect-grid">
      ${connectTile('facebook', 'Facebook e Instagram', 'Pagine e profili business', meta ? 'href="/oauth/meta/start"' : 'data-action="manual-token" data-platform="facebook"')}
      ${connectTile('linkedin', 'LinkedIn', 'Il tuo profilo', li ? 'href="/oauth/linkedin/start"' : 'data-action="manual-token" data-platform="linkedin"')}
      ${connectTile('bluesky', 'Bluesky', 'Con una App Password', 'data-action="add-bluesky"')}
    </div></div>
  </section>`;
}

function connectTile(platform, title, sub, attrs) {
  const tag = attrs.startsWith('href') ? 'a' : 'button';
  return `<${tag} class="connect" ${attrs} ${tag === 'button' ? 'type="button"' : ''}>
    <span class="avatar p-${platform}">${PLATFORM[platform].mark}</span><span><strong>${title}</strong><small>${sub}</small></span></${tag}>`;
}

// ---------- Studio ----------
function studioView() {
  const f = state.me.features;
  const tab = state.studioTab;
  const tabs = [
    ['image', 'Immagine'],
    ['video', 'Video'],
    ['voice', 'Voce'],
  ];
  let form = '';
  if (tab === 'image') {
    form = f.images
      ? `<label class="field">Cosa deve mostrare
          <textarea class="textarea" name="prompt" data-bind="studio.prompt" required placeholder="Una pizza margherita appena sfornata su un tavolo di legno, luce calda">${esc(state.studio.prompt || state.draft.imagePrompt)}</textarea></label>
         <div class="row"><span class="muted small">Formato</span>
          <div class="segmented" role="group" aria-label="Formato">${['1:1', '4:5', '9:16', '16:9']
            .map(
              a =>
                `<button type="button" data-action="aspect" data-v="${a}" aria-pressed="${state.aspect === a}">${a}</button>`
            )
            .join('')}</div></div>
         <div><button class="btn" type="submit">${icon('spark')}Crea immagine</button></div>`
      : notConfigured('La generazione di immagini non è ancora attiva.');
  } else if (tab === 'video') {
    const images = state.media.filter(m => m.kind === 'image' && m.status === 'completed');
    form = !f.video
      ? notConfigured('La generazione di video non è ancora attiva.')
      : !images.length
        ? `<p class="muted">Il video nasce da una tua immagine: creane prima una nella scheda Immagine.</p>`
        : `<p class="muted">Scegli l'immagine da animare.</p>
           <div class="pick-grid">${images.map(m => `<button type="button" data-action="video-source" data-url="${esc(m.url)}" aria-pressed="${state.videoSource === m.url}">${mediaEl(m, true)}</button>`).join('')}</div>
           <label class="field">Movimento (facoltativo)<input class="input" name="prompt" data-bind="studio.motion" value="${esc(state.studio.motion)}" placeholder="La camera si avvicina lentamente" /></label>
           <div><button class="btn" type="submit" ${state.videoSource ? '' : 'disabled'}>${icon('spark')}Crea video</button></div>`;
  } else {
    form = f.voice
      ? `<label class="field">Testo da leggere<textarea class="textarea" name="text" data-bind="studio.text" required placeholder="Questo venerdì vi aspettiamo per la serata pizza e birra…">${esc(state.studio.text)}</textarea></label>
         <label class="field">Voce<select class="select" name="voiceId" data-bind="studio.voiceId">${(state.voices || []).map(v => `<option value="${esc(v.id)}" ${state.studio.voiceId === v.id ? 'selected' : ''}>${esc(v.name)}</option>`).join('') || '<option value="">Voce predefinita</option>'}</select></label>
         <div><button class="btn" type="submit">${icon('spark')}Crea voce</button></div>`
      : notConfigured('La voce AI non è ancora attiva.');
  }
  const gallery = state.media.length
    ? `<div class="gallery">${state.media.map(tileView).join('')}</div>`
    : `<div class="card empty">${icon('studio')}<h2>Qui troverai i tuoi file</h2><p>Immagini, video e voci che crei restano qui, pronti da usare nei post.</p></div>`;
  return `
  <div class="page-head"><div><h1>Studio</h1><p>Crea foto, video e voci per i tuoi post. Ci vuole meno di un minuto.</p></div></div>
  <form class="card stack" data-form="studio">
    <div class="segmented" role="group" aria-label="Tipo di file">${tabs.map(([id, l]) => `<button type="button" data-action="studio-tab" data-v="${id}" aria-pressed="${tab === id}">${l}</button>`).join('')}</div>
    ${form}
  </form>
  <h2 class="section-title">I tuoi file</h2>
  ${gallery}`;
}

const notConfigured = msg => `<p class="muted">${msg} Chiedi a Bitora di attivarla.</p>`;

function tileView(m) {
  const pending = m.status === 'queued' || m.status === 'in_progress';
  const frame =
    m.status === 'completed'
      ? mediaEl(m)
      : pending
        ? `<div class="shimmer"></div><span>${m.kind === 'video' ? 'Il video arriva in qualche minuto' : 'Sto creando…'}</span>`
        : `<span class="pill bad">${esc(m.error || 'Non riuscito')}</span>`;
  const use = m.status === 'completed' && m.kind !== 'audio';
  return `<figure class="tile">
    <div class="frame">${frame}</div>
    <figcaption class="meta"><p title="${esc(m.prompt)}">${esc(m.prompt)}</p>
      ${use ? `<button class="btn soft" data-action="use-media" data-id="${m.id}">Usa</button>` : ''}
      ${m.kind === 'audio' && m.url ? `<a class="icon-btn" href="${esc(m.url)}" download aria-label="Scarica">↓</a>` : ''}
      <button class="icon-btn" data-action="delete-media" data-id="${m.id}" aria-label="Elimina">${icon('trash')}</button></figcaption>
  </figure>`;
}

// ---------- Storico ----------
function historyView() {
  const h = state.history;
  if (!h) return `<div class="skeleton"></div>`;
  return `
  <div class="page-head"><div><h1>Storico</h1><p>Tutto quello che hai pubblicato, con il link a ogni post.</p></div></div>
  ${
    h.length
      ? `<div class="timeline">${h
          .map(
            e => `<article class="card event">
        <div class="spread"><strong>${fmtDateTime(e.at)}</strong>${e.byAdmin ? '<span class="pill blue">Pubblicato da Bitora</span>' : ''}</div>
        <p>${esc(e.brief)}</p>
        <div class="row">${e.results
          .map(r =>
            r.ok
              ? `<a class="pill ok" href="${esc(r.url || '#')}" target="_blank" rel="noopener">${esc(platformName(r.platform))}: ${esc(r.label)}</a>`
              : `<span class="pill bad" title="${esc(r.error)}">${esc(platformName(r.platform))}: non pubblicato</span>`
          )
          .join('')}</div></article>`
          )
          .join('')}</div>`
      : `<div class="card empty">${icon('history')}<h2>Ancora niente qui</h2><p>Quando pubblichi il primo post lo trovi qui, con il link per aprirlo.</p><a class="btn" href="#crea">Crea un post</a></div>`
  }`;
}

// ---------- Piano ----------
const METRICS = [
  ['posts', 'Post pubblicati'],
  ['ai_texts', 'Testi AI'],
  ['images', 'Immagini'],
  ['videos', 'Video'],
  ['voice_chars', 'Caratteri di voce'],
];

function meterView(label, used, limit) {
  const unlimited = limit < 0;
  const pct = unlimited ? 0 : limit === 0 ? 100 : (used / limit) * 100;
  return `<div class="meter"><span class="muted small">${label}</span>
    <span class="num">${n(used)} <small>${unlimited ? 'illimitati' : limit === 0 ? 'non inclusi' : `di ${n(limit)}`}</small></span>
    <div class="bar"><i data-w="${pct}" class="${pct >= 100 && limit !== 0 ? 'full' : ''}"></i></div></div>`;
}

function planView() {
  const me = state.me;
  const s = me.subscription;
  let status = '';
  if (me.planSource === 'gift')
    status = `<span class="pill blue">Regalo di Bitora fino al ${fmtDate(s.giftUntil)}</span>`;
  else if (me.planSource === 'stripe')
    status = s.cancelAtPeriodEnd
      ? `<span class="pill warn">Si chiude il ${fmtDate(s.currentPeriodEnd)}</span>`
      : `<span class="pill ok">Si rinnova il ${fmtDate(s.currentPeriodEnd)}</span>`;
  else if (me.planSource === 'admin') status = `<span class="pill blue">Amministratore</span>`;
  if (s?.discount) status += ` <span class="pill blue">${esc(s.discount)}</span>`;
  if (s?.status === 'past_due') status += ` <span class="pill bad">Pagamento non riuscito</span>`;

  const plans = me.plans
    .map(p => {
      const current = p.id === me.plan.id && me.planSource !== 'admin';
      const lim = (v, label) =>
        v === 0
          ? `<li class="no">${label}</li>`
          : `<li>${v < 0 ? 'Illimitati' : n(v)} ${label}</li>`;
      const action =
        p.id === 'free'
          ? ''
          : current
            ? `<button class="btn ghost" disabled>Il tuo piano</button>`
            : me.features.stripe
              ? `<button class="btn" data-action="checkout" data-plan="${p.id}">Scegli ${esc(p.name)}</button>`
              : '';
      return `<article class="card plan ${current ? 'current' : ''}">
      <div><h3>${esc(p.name)}</h3><p class="muted small">${esc(p.pitch)}</p></div>
      <div class="price">${p.priceEur ? `${p.priceEur} €` : 'Gratis'}<small>${p.priceEur ? ' al mese' : ''}</small></div>
      <ul>${lim(p.accounts, 'account social')}${lim(p.limits.posts, 'post al mese')}${lim(p.limits.images, 'immagini AI')}${lim(p.limits.videos, 'video AI')}${p.limits.voice_chars ? `<li>${n(p.limits.voice_chars)} caratteri di voce</li>` : '<li class="no">Voce AI</li>'}</ul>
      ${action}</article>`;
    })
    .join('');

  return `
  <div class="page-head"><div><h1>Il tuo piano</h1><p>Consumi di questo mese. Si azzerano il primo del mese.</p></div></div>
  <section class="card stack">
    <div class="spread"><h2>${esc(me.plan.name)}</h2><div class="row">${status}</div></div>
    <div class="meters">
      ${meterView('Account collegati', me.accountsUsed, me.plan.accounts)}
      ${METRICS.map(([k, l]) => meterView(l, me.usage[k], me.plan.limits[k])).join('')}
    </div>
    ${s?.hasStripe ? `<div><button class="btn ghost" data-action="portal">Fatture e pagamento</button></div>` : ''}
  </section>
  ${me.planSource !== 'admin' ? `<h2 class="section-title">Cambia piano</h2><div class="plans">${plans}</div>` : ''}
  <section class="card stack"><h2>Profilo</h2>
    <p class="muted">${esc(me.user.name)} · ${esc(me.user.email)}</p>
    <div class="row"><button class="btn ghost" data-action="change-password">Cambia password</button><button class="btn ghost" data-action="logout">Esci</button></div>
  </section>`;
}

// ---------- Admin ----------
function adminView() {
  const a = state.admin;
  const o = a.overview;
  const stats = o
    ? `<div class="stats">
      <div class="stat"><b>${n(o.users)}</b><span>Utenti attivi</span></div>
      <div class="stat"><b>${n(o.mrrEur)} €</b><span>Incasso mensile</span></div>
      <div class="stat"><b>${n(o.byPlan.starter + o.byPlan.pro + o.byPlan.agency)}</b><span>Abbonati, ${n(o.gifts)} in regalo</span></div>
      <div class="stat"><b>${n(o.newThisMonth)}</b><span>Nuovi questo mese</span></div>
      <div class="stat"><b>${n(o.posts)}</b><span>Post questo mese</span></div>
      <div class="stat"><b>${n(o.images + o.videos)}</b><span>Immagini e video</span></div></div>`
    : `<div class="skeleton"></div>`;
  let body;
  if (a.tab === 'users') {
    const users = a.users;
    body = `<div class="spread"><input class="input" type="search" data-bind="admin-q" value="${esc(a.q)}" placeholder="Cerca per nome o email" aria-label="Cerca utenti" />
        <button class="btn" data-action="admin-new-user">${icon('plus')}Nuovo utente</button></div>
      ${
        !users
          ? '<div class="skeleton"></div>'
          : users.length
            ? `<div class="table-wrap"><table><thead><tr><th>Utente</th><th>Piano</th><th>Post del mese</th><th>Account</th><th>Iscritto</th></tr></thead><tbody>
            ${users
              .map(
                u => `<tr data-action="admin-open" data-id="${u.id}" tabindex="0">
              <td><div class="user-cell"><span class="avatar">${initials(u.name || u.email)}</span><div><strong>${esc(u.name || '—')}</strong><small>${esc(u.email)}</small></div></div></td>
              <td>${planPill(u)}</td><td>${n(u.usage.posts)}</td><td>${n(u.accounts)}</td><td>${fmtDate(u.createdAt)}</td></tr>`
              )
              .join('')}</tbody></table></div>`
            : `<p class="muted">Nessun utente trovato.</p>`
      }`;
  } else if (a.tab === 'waitlist') {
    body = waitlistAdmin(a.waitlist);
  } else {
    body = !a.audit
      ? '<div class="skeleton"></div>'
      : `<div class="log">${a.audit
          .map(
            l =>
              `<div><span><strong>${esc(l.actor || 'sistema')}</strong> ${esc(actionLabel(l.action))} ${l.target ? esc(l.target) : ''}</span><span class="muted">${fmtDateTime(l.created_at)}</span></div>`
          )
          .join('')}</div>`;
  }
  return `
  <div class="page-head"><div><h1>Amministrazione</h1><p>Clienti, abbonamenti e tutto quello che succede.</p></div></div>
  ${stats}
  <section class="card stack">
    <div class="segmented" role="group" aria-label="Vista">${[
      ['users', 'Utenti'],
      ['waitlist', 'Lista d’attesa'],
      ['audit', 'Registro attività'],
    ]
      .map(
        ([id, l]) =>
          `<button type="button" data-action="admin-tab" data-v="${id}" aria-pressed="${a.tab === id}">${l}</button>`
      )
      .join('')}</div>
    ${body}
  </section>`;
}

function waitlistAdmin(w) {
  if (!w) return '<div class="skeleton"></div>';
  const st = w.stats;
  const plans = (state.me.plans || []).filter(p => p.priceEur > 0);
  return `
    <div class="stats">
      <div class="stat"><b>${n(st.confirmed)}</b><span>Confermati, ${n(st.total)} in tutto</span></div>
      <div class="stat"><b>${n(st.last24h)}</b><span>Ultime 24 ore</span></div>
      <div class="stat"><b>${n(st.fromReferral)}</b><span>Arrivati da un amico</span></div>
      <div class="stat"><b>${n(st.invited)}</b><span>Invitati, ${n(st.joined)} entrati</span></div>
    </div>
    <form class="card stack" data-form="waitlist-invite">
      <h3>Invita i primi della classifica</h3>
      <p class="muted small">Solo confermati non ancora invitati, in ordine di classifica. Ricevono un link personale per creare l’account${state.me.features.mail ? ' via email' : ''}.</p>
      <div class="row">
        <label class="field">Quanti<input class="input" name="count" type="number" min="1" max="500" value="20" /></label>
        <label class="field">Regalo<select class="select" name="giftPlan"><option value="">Nessuno</option>${plans.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
        <label class="field">Mesi<input class="input" name="giftMonths" type="number" min="1" max="12" value="1" /></label>
      </div>
      <div class="row"><button class="btn" type="button" data-action="waitlist-invite">${icon('send')}Manda gli inviti</button>
      <a class="btn ghost" href="/api/admin/waitlist.csv" download>Scarica CSV</a></div>
    </form>
    ${
      w.rows.length
        ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>Iscritto</th><th>Attività</th><th>Amici</th><th>Stato</th><th>Data</th><th></th></tr></thead><tbody>
      ${w.rows
        .map(
          (r, i) => `<tr><td>${r.confirmed ? i + 1 : '—'}</td>
          <td><div><strong>${esc(r.name || '—')}</strong><br /><small class="muted">${esc(r.email)}</small></div></td>
          <td>${esc(r.business || '—')}${r.source ? `<br /><small class="muted">${esc(r.source)}</small>` : ''}</td>
          <td>${n(r.refs)}</td>
          <td>${r.joined ? '<span class="pill ok">Entrato</span>' : r.invitedAt ? '<span class="pill blue">Invitato</span>' : r.confirmed ? '<span class="pill">In attesa</span>' : '<span class="pill warn">Da confermare</span>'}</td>
          <td>${fmtDate(r.createdAt)}</td>
          <td><div class="row">${r.confirmed && !r.invitedAt ? `<button class="btn soft" type="button" data-action="waitlist-invite" data-id="${r.id}">Invita</button>` : ''}
          <button class="icon-btn" type="button" data-action="waitlist-delete" data-id="${r.id}" aria-label="Cancella ${esc(r.email)}">${icon('trash')}</button></div></td></tr>`
        )
        .join('')}</tbody></table></div>`
        : '<p class="muted">Ancora nessun iscritto. Condividi la landing!</p>'
    }`;
}

function planPill(u) {
  const cls =
    u.planSource === 'gift'
      ? 'blue'
      : u.planSource === 'stripe'
        ? 'ok'
        : u.planSource === 'admin'
          ? 'warn'
          : '';
  const extra =
    u.planSource === 'gift'
      ? ' (regalo)'
      : u.subscription?.discount_label
        ? ` (${u.subscription.discount_label})`
        : '';
  return `<span class="pill ${cls}">${esc(u.planName)}${esc(extra)}</span>${u.disabled ? ' <span class="pill bad">Sospeso</span>' : ''}`;
}

const ACTIONS = {
  signup: 'si è registrato',
  gift: 'ha regalato un piano a',
  'gift-remove': 'ha tolto il regalo a',
  discount: 'ha scontato l’abbonamento di',
  'discount-remove': 'ha tolto lo sconto a',
  cancel: 'ha cancellato l’abbonamento di',
  role: 'ha cambiato il ruolo di',
  disable: 'ha sospeso/riattivato',
  'reset-usage': 'ha azzerato i consumi di',
  password_reset: 'ha reimpostato la password di',
  password_change: 'ha cambiato la password di',
  impersonate_start: 'è entrato come',
  waitlist_invite: 'ha mandato inviti dalla lista d’attesa',
  waitlist_delete: 'ha cancellato un iscritto dalla lista d’attesa',
  uploadpost_link: 'ha aperto il collegamento social di',
  impersonate_stop: 'è uscito da',
  user_create: 'ha creato',
  user_delete: 'ha eliminato un utente',
  oauth_meta: 'ha collegato Facebook per',
  oauth_linkedin: 'ha collegato LinkedIn per',
  media_delete: 'ha eliminato un file di',
  profile: 'ha modificato il profilo di',
};
const actionLabel = a => ACTIONS[a] || a;

async function openAdminUser(id) {
  const u = await api('GET', `/api/admin/users/${id}`);
  state.admin.current = u;
  const isAdmin = u.role === 'admin';
  openDialog(
    `<div class="dialog-head"><div class="user-cell"><span class="avatar">${initials(u.name || u.email)}</span>
        <div><h2>${esc(u.name || u.email)}</h2><small class="muted">${esc(u.email)}</small></div></div>${closeBtn()}</div>
    <div class="row">${planPill(u)}${u.subscription?.gift_until ? `<span class="pill">Regalo fino al ${fmtDate(u.subscription.gift_until)}</span>` : ''}${u.subscription?.current_period_end && u.planSource === 'stripe' ? `<span class="pill">Rinnovo ${fmtDate(u.subscription.current_period_end)}</span>` : ''}</div>
    <button class="btn big" data-action="admin-impersonate" data-id="${u.id}">Entra come ${esc(u.name || 'questo utente')}</button>
    <div class="actions-grid">
      <button class="btn soft" data-action="admin-gift">Regala mesi</button>
      <button class="btn soft" data-action="admin-discount">Sconto</button>
      ${u.subscription?.stripe_subscription_id ? `<button class="btn soft" data-action="admin-cancel">Chiudi abbonamento</button>` : ''}
      ${u.subscription?.gift_until ? `<button class="btn soft" data-action="admin-simple" data-op="gift-remove" data-confirm="Togliere il regalo?">Togli regalo</button>` : ''}
      ${u.subscription?.discount_label ? `<button class="btn soft" data-action="admin-simple" data-op="discount-remove" data-confirm="Togliere lo sconto?">Togli sconto</button>` : ''}
      <button class="btn ghost" data-action="admin-simple" data-op="reset-usage" data-confirm="Azzerare i consumi di questo mese?">Azzera consumi</button>
      <button class="btn ghost" data-action="admin-password">Nuova password</button>
      <button class="btn ghost" data-action="admin-simple" data-op="role" data-body='${JSON.stringify({ role: isAdmin ? 'user' : 'admin' })}' data-confirm="${isAdmin ? 'Togliere i permessi di amministratore?' : 'Rendere amministratore? Potrà vedere e modificare tutto.'}">${isAdmin ? 'Togli admin' : 'Rendi admin'}</button>
      <button class="btn ghost" data-action="admin-simple" data-op="disable" data-body='${JSON.stringify({ disabled: !u.disabled })}' data-confirm="${u.disabled ? 'Riattivare l’account?' : 'Sospendere l’account? Non potrà più entrare.'}">${u.disabled ? 'Riattiva' : 'Sospendi'}</button>
      <button class="btn danger" data-action="admin-delete">Elimina</button>
    </div>
    <h3>Consumi del mese</h3>
    <div class="meters">${METRICS.map(([k, l]) => `<div class="meter"><span class="muted small">${l}</span><span class="num">${n(u.usage[k])}</span></div>`).join('')}</div>
    <h3>Account collegati</h3>
    ${u.accountList.length ? `<div class="stack">${u.accountList.map(a => `<div class="acc-top">${avatar(a)}<div class="grow"><strong>${esc(a.label)}</strong><span class="muted small">${esc(platformName(a.platform))}</span></div>${a.needsReconnect ? '<span class="pill bad">Da ricollegare</span>' : '<span class="pill ok">Ok</span>'}</div>`).join('')}</div>` : '<p class="muted">Nessuno.</p>'}
    <h3>Ultimi post</h3>
    ${u.posts.length ? `<div class="log">${u.posts.map(p => `<div><span>${esc(p.brief.slice(0, 80))}</span><span class="muted">${fmtDate(p.at)}</span></div>`).join('')}</div>` : '<p class="muted">Nessuno.</p>'}
    <h3>Registro</h3>
    <div class="log">${u.audit.map(l => `<div><span><strong>${esc(l.actor || 'sistema')}</strong> ${esc(actionLabel(l.action))}</span><span class="muted">${fmtDateTime(l.at)}</span></div>`).join('') || '<p class="muted">Niente.</p>'}</div>`,
    drawer
  );
}

async function adminAction(op, body, btn) {
  const u = state.admin.current;
  const out = await busy(btn, () => api('POST', `/api/admin/users/${u.id}/${op}`, body));
  if (!out) return;
  if (out.tempPassword) {
    openDialog(`<div class="dialog-head"><h2>Nuova password</h2>${closeBtn()}</div>
      <p>Comunicala a ${esc(u.email)}: non la mostreremo più.</p><p class="input"><strong>${esc(out.tempPassword)}</strong></p>
      <div class="dialog-actions"><button class="btn" data-action="close">Fatto</button></div>`);
  } else {
    toast('Fatto');
    if (dialog.open) dialog.close();
  }
  await Promise.all([refreshAdmin(), openAdminUser(u.id)]);
}

async function refreshAdmin() {
  const a = state.admin;
  const [overview, users] = await Promise.all([
    api('GET', '/api/admin/overview'),
    api('GET', `/api/admin/users?q=${encodeURIComponent(a.q)}`),
  ]);
  a.overview = overview;
  a.users = users;
  if (route().view === 'admin') render();
}

// ---------- render ----------
const VIEWS = {
  crea: createView,
  account: accountView,
  studio: studioView,
  storico: historyView,
  piano: planView,
  admin: adminView,
};

function render() {
  if (!state.me) {
    root.innerHTML = authView();
    return;
  }
  const { view } = route();
  const fn = VIEWS[view] || createView;
  const focused = document.activeElement?.dataset?.bind;
  root.innerHTML = shell(view in VIEWS ? view : 'crea', fn());
  applyWidths(root);
  if (focused) {
    const el = root.querySelector(`[data-bind="${focused}"]`);
    if (el) {
      el.focus();
      el.setSelectionRange?.(el.value.length, el.value.length);
    }
  }
}

/** Porta qui i social collegati su Upload-Post e dice in chiaro cosa è cambiato. */
async function syncUploadPost(reset) {
  const r = await api('POST', '/api/connect/uploadpost/sync', { reset });
  const parts = [];
  if (r.added) parts.push(plural(r.added, 'account nuovo', 'account nuovi'));
  if (r.removed) parts.push(plural(r.removed, 'account rimosso', 'account rimossi'));
  toast(parts.length ? parts.join(', ') : 'Elenco già aggiornato', 'ok');
  if (r.skipped)
    toastQuota(
      `${plural(r.skipped, 'account non è stato aggiunto', 'account non sono stati aggiunti')} perché il tuo piano è pieno.`
    );
}

async function onRoute() {
  const { view, params } = route();
  if (!state.me) {
    const t = view === 'iscriviti' ? params.get('invito') : null;
    if (t && state.invite?.token !== t) {
      try {
        state.invite = { token: t, ...(await api('POST', '/api/auth/invite', { invite: t })) };
      } catch (err) {
        state.invite = null;
        toast(err.message, 'bad');
      }
    }
    return render();
  }
  if (view === 'iscriviti') {
    state.invite = null;
    history.replaceState(null, '', '#crea');
    return onRoute();
  }
  closeDialogs();
  // Esiti che arrivano da OAuth o Stripe nell'URL: diventano un messaggio e spariscono.
  if (params.get('errore')) toast(params.get('errore'), 'bad');
  if (params.get('collegati')) {
    const c = Number(params.get('collegati'));
    const skip = Number(params.get('oltre_limite') || 0);
    toast(
      c ? `${plural(c, 'account collegato', 'account collegati')}` : 'Nessun account nuovo',
      c ? 'ok' : 'bad'
    );
    if (skip)
      toastQuota(
        `${plural(skip, 'account non è stato collegato', 'account non sono stati collegati')} perché il tuo piano è pieno.`
      );
  }
  if (params.get('checkout') === 'ok') toast('Abbonamento attivato. Grazie!');
  const backFromUp = params.get('up') === '1';
  if ([...params.keys()].length) history.replaceState(null, '', `#${view}`);

  render();
  document.getElementById('main')?.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  try {
    if (backFromUp && state.me.features.uploadpost) await syncUploadPost(true);
    if (view === 'crea' || view === 'account') await loadAccounts();
    if (view === 'crea' || view === 'studio') await loadMedia();
    if (view === 'studio' && state.me.features.voice && !state.voices)
      state.voices = await api('GET', '/api/voices').catch(() => []);
    if (view === 'storico') state.history = await api('GET', '/api/history');
    if (view === 'piano' || params.get('checkout')) await loadMe();
    if (view === 'admin') {
      if (state.admin.tab === 'audit') state.admin.audit = await api('GET', '/api/admin/audit');
      await refreshAdmin();
    }
    render();
  } catch (err) {
    toast(err.message, 'bad');
  }
}

// ---------- eventi ----------
let searchTimer;
document.addEventListener('input', e => {
  const t = e.target;
  const bind = t.dataset.bind;
  if (bind === 'brief' || bind === 'business' || bind === 'tone') {
    state.draft[bind] = t.value;
    if (bind !== 'brief') localStorage.setItem(`sp.${bind}`, t.value);
  }
  if (bind?.startsWith('studio.')) state.studio[bind.slice(7)] = t.value;
  if (bind === 'admin-q') {
    state.admin.q = t.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(refreshAdmin, 250);
  }
  if (t.dataset.item !== undefined) {
    const i = Number(t.dataset.item);
    state.draft.items[i].text = t.value;
    const a = state.accounts.find(x => x.id === state.draft.items[i].accountId);
    const max = state.platforms.find(p => p.platform === a?.platform)?.maxChars ?? 9999;
    const len = [...t.value].length;
    const c = root.querySelector(`[data-count="${i}"]`);
    c.textContent = `${n(len)} / ${n(max)}`;
    c.classList.toggle('over', len > max);
  }
});

document.addEventListener('change', e => {
  const bind = e.target.dataset?.bind;
  if (bind?.startsWith('studio.')) state.studio[bind.slice(7)] = e.target.value;
});

document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.matches('tr[data-action]')) e.target.click();
});

document.addEventListener('submit', async e => {
  const form = e.target;
  const kind = form.dataset.form;
  if (!kind) return;
  e.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  const btn = form.querySelector('[type=submit]');
  if (kind === 'login' || kind === 'signup') {
    await busy(btn, async () => {
      state.me = await api('POST', `/api/auth/${kind}`, data);
      await bootData();
      onRoute();
    });
  } else if (kind === 'studio') {
    await busy(btn, async () => {
      if (state.studioTab === 'image')
        await api('POST', '/api/media/image', { prompt: data.prompt, aspect: state.aspect });
      else if (state.studioTab === 'video')
        await api('POST', '/api/media/video', { imageUrl: state.videoSource, prompt: data.prompt });
      else await api('POST', '/api/media/voice', { text: data.text, voiceId: data.voiceId });
      toast(state.studioTab === 'voice' ? 'Voce pronta' : 'Ci sto lavorando: lo trovi qui sotto');
      state.studio = { ...state.studio, prompt: '', motion: '', text: '' };
      await Promise.all([loadMedia(), loadMe()]);
      render();
    });
  } else if (kind === 'bluesky') {
    await busy(btn, async () => {
      await api('POST', '/api/accounts', { platform: 'bluesky', ...data });
      dialog.close();
      toast('Bluesky collegato');
      await loadAccounts();
      render();
    });
  } else if (kind === 'token') {
    await busy(btn, async () => {
      await api('POST', '/api/accounts', data);
      dialog.close();
      toast('Account collegato');
      await loadAccounts();
      render();
    });
  } else if (kind === 'password') {
    await busy(btn, async () => {
      await api('POST', '/api/me/password', data);
      dialog.close();
      toast('Password cambiata');
    });
  } else if (kind === 'admin-gift') {
    await adminAction(
      'gift',
      { plan: data.plan, months: Number(data.months), note: data.note },
      btn
    );
  } else if (kind === 'admin-discount') {
    await adminAction(
      'discount',
      { percent: Number(data.percent), months: Number(data.months), forever: data.months === '0' },
      btn
    );
  } else if (kind === 'admin-cancel') {
    await adminAction('cancel', { immediately: data.when === 'now' }, btn);
  } else if (kind === 'admin-password') {
    await adminAction('password', { password: data.password || undefined }, btn);
  } else if (kind === 'admin-new-user') {
    await busy(btn, async () => {
      const u = await api('POST', '/api/admin/users', {
        ...data,
        password: data.password || undefined,
      });
      await refreshAdmin();
      if (u.tempPassword) {
        openDialog(`<div class="dialog-head"><h2>Utente creato</h2>${closeBtn()}</div>
          <p>Password provvisoria per ${esc(u.email)}:</p><p class="input"><strong>${esc(u.tempPassword)}</strong></p>
          <div class="dialog-actions"><button class="btn" data-action="close">Fatto</button></div>`);
      } else {
        dialog.close();
        toast('Utente creato');
      }
    });
  } else if (kind === 'confirm') {
    const fn = pendingConfirm;
    pendingConfirm = null;
    dialog.close();
    await fn?.();
  }
});

let pendingConfirm = null;
function confirmDialog(title, text, okLabel, fn, danger = false) {
  pendingConfirm = fn;
  openDialog(`<form data-form="confirm" class="stack"><div class="dialog-head"><h2>${esc(title)}</h2>${closeBtn()}</div>
    ${text ? `<p class="muted">${esc(text)}</p>` : ''}
    <div class="dialog-actions"><button type="button" class="btn ghost" data-action="close">Annulla</button>
    <button class="btn ${danger ? 'danger' : ''}" type="submit" autofocus>${esc(okLabel)}</button></div></form>`);
}

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  const d = state.draft;

  switch (action) {
    case 'close':
      closeDialogs();
      return;
    case 'auth-mode':
      state.authMode = state.authMode === 'login' ? 'signup' : 'login';
      render();
      root.querySelector('[autofocus]')?.focus();
      return;
    case 'logout':
      await api('POST', '/api/auth/logout', {});
      state.me = null;
      location.hash = '';
      render();
      return;
    case 'stop-impersonating':
      await busy(el, async () => {
        await api('POST', '/api/session/stop-impersonating', {});
        await loadMe();
        location.hash = '#admin';
        onRoute();
      });
      return;

    case 'toggle-account': {
      const id = el.dataset.id;
      if (state.selected.has(id)) state.selected.delete(id);
      else state.selected.add(id);
      saveSelected();
      el.setAttribute('aria-pressed', String(state.selected.has(id)));
      root.querySelector('.composer .spread .muted').textContent = plural(
        state.selected.size,
        'account scelto',
        'account scelti'
      );
      return;
    }
    case 'generate':
      if (!d.brief.trim()) {
        toast('Scrivi prima la tua idea', 'bad');
        root.querySelector('#brief')?.focus();
        return;
      }
      if (!state.selected.size) {
        toast('Scegli almeno un account', 'bad');
        return;
      }
      await busy(el, async () => {
        const out = await api('POST', '/api/generate', {
          brief: d.brief,
          accountIds: [...state.selected],
          business: d.business,
          tone: d.tone,
        });
        d.items = out.items;
        d.imagePrompt = out.imagePrompt;
        d.results = null;
        if (!out.usedAi) toast('L’AI non è attiva: ho usato il tuo testo così com’è', 'bad');
        render();
        root.querySelector('.previews')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        loadMe().then(() => {});
      });
      return;
    case 'dry-run':
    case 'publish': {
      const dry = action === 'dry-run';
      const go = () =>
        busy(el, async () => {
          const att = d.attachment;
          const out = await api('POST', '/api/publish', {
            brief: d.brief,
            dryRun: dry,
            items: d.items.map(it => {
              const acc = state.accounts.find(a => a.id === it.accountId);
              const p = rules(acc);
              const video = att?.kind === 'video' && p?.supportsVideo ? att.url : undefined;
              const image = att?.kind === 'image' ? att.url : undefined;
              return { accountId: it.accountId, text: it.text, imageUrl: image, videoUrl: video };
            }),
          });
          d.results = out.results;
          d.results.dry = dry;
          const ok = out.results.filter(r => r.ok).length;
          const tot = out.results.length;
          if (dry)
            toast(
              ok === tot ? 'Tutto a posto, puoi pubblicare' : `${tot - ok} da sistemare`,
              ok === tot ? 'ok' : 'bad'
            );
          else
            toast(
              ok === tot
                ? `Pubblicato su ${plural(tot, 'account', 'account')}`
                : `Pubblicato su ${ok} di ${tot}`,
              ok === tot ? 'ok' : 'bad'
            );
          if (!dry && ok === tot) {
            d.brief = '';
            state.history = null;
          }
          await loadMe();
          render();
        });
      if (dry) return go();
      confirmDialog(
        `Pubblicare su ${plural(d.items.length, 'account', 'account')}?`,
        'I post escono subito e saranno visibili a tutti.',
        'Pubblica ora',
        go
      );
      return;
    }
    case 'pick-media':
      return openMediaPicker();
    case 'detach':
      d.attachment = null;
      render();
      return;
    case 'choose-media': {
      const m = state.media.find(x => x.id === el.dataset.id);
      d.attachment = { kind: m.kind, url: m.url };
      dialog.close();
      render();
      return;
    }
    case 'picker-generate': {
      const prompt = dialog.querySelector('[name=pickprompt]').value.trim();
      if (!prompt) return;
      await busy(el, async () => {
        await api('POST', '/api/media/image', { prompt, aspect: '4:5' });
        await Promise.all([loadMedia(), loadMe()]);
        openMediaPicker();
        toast('Ci sto lavorando: in un attimo la trovi qui');
      });
      return;
    }
    case 'use-media': {
      const m = state.media.find(x => x.id === el.dataset.id);
      d.attachment = { kind: m.kind, url: m.url };
      location.hash = '#crea';
      toast('Allegato al prossimo post');
      return;
    }
    case 'delete-media':
      confirmDialog(
        'Eliminare il file?',
        'I post già pubblicati non cambiano.',
        'Elimina',
        async () => {
          await busy(null, async () => {
            await api('DELETE', `/api/media/${el.dataset.id}`);
            await loadMedia();
            render();
          });
        },
        true
      );
      return;
    case 'studio-tab':
      state.studioTab = el.dataset.v;
      render();
      return;
    case 'aspect':
      state.aspect = el.dataset.v;
      el.parentElement
        .querySelectorAll('button')
        .forEach(b => b.setAttribute('aria-pressed', String(b === el)));
      return;
    case 'video-source':
      state.videoSource = el.dataset.url;
      render();
      return;

    case 'uploadpost-connect':
      await busy(el, async () => {
        const { url } = await api('POST', '/api/connect/uploadpost', {});
        location.href = url;
      });
      return;
    case 'uploadpost-sync':
      await busy(el, async () => {
        await syncUploadPost(false);
        await Promise.all([loadAccounts(), loadMe()]);
        render();
      });
      return;

    case 'verify-account':
      await busy(el, async () => {
        const a = await api('POST', `/api/accounts/${el.dataset.id}/verify`, {});
        toast(
          a.last_check_ok ? 'Collegamento a posto' : a.last_check_msg,
          a.last_check_ok ? 'ok' : 'bad'
        );
        await loadAccounts();
        render();
      });
      return;
    case 'remove-account': {
      const a = state.accounts.find(x => x.id === el.dataset.id);
      confirmDialog(
        `Scollegare ${a.label}?`,
        'Non potrai più pubblicare lì finché non lo ricolleghi.',
        'Scollega',
        async () => {
          await busy(null, async () => {
            await api('DELETE', `/api/accounts/${a.id}`);
            state.selected.delete(a.id);
            await Promise.all([loadAccounts(), loadMe()]);
            render();
            toast('Account scollegato');
          });
        },
        true
      );
      return;
    }
    case 'add-bluesky':
      openDialog(`<form data-form="bluesky" class="stack">
        <div class="dialog-head"><h2>Collega Bluesky</h2>${closeBtn()}</div>
        <p class="muted">Usa una App Password: la crei in Bluesky da Impostazioni › Privacy e sicurezza › App password. Funziona come la password ma puoi revocarla quando vuoi.</p>
        <label class="field">Nome utente<input class="input" name="username" placeholder="nome.bsky.social" autocomplete="off" required autofocus /></label>
        <label class="field">App Password<input class="input" name="secret" type="password" autocomplete="off" required /></label>
        <div class="dialog-actions"><button class="btn" type="submit">Collega</button></div></form>`);
      return;
    case 'manual-token': {
      const p = el.dataset.platform;
      openDialog(`<form data-form="token" class="stack">
        <div class="dialog-head"><h2>Collega ${PLATFORM[p].name}</h2>${closeBtn()}</div>
        <p class="muted">Il collegamento con un clic non è ancora attivo. Nel frattempo puoi incollare un token di accesso.</p>
        <input type="hidden" name="platform" value="${p}" />
        ${p === 'facebook' ? `<label class="field">Dove pubblicare<select class="select" name="platform"><option value="facebook">Pagina Facebook</option><option value="instagram">Instagram Business</option></select></label>` : ''}
        <label class="field">Access token<input class="input" name="secret" type="password" autocomplete="off" required autofocus /></label>
        <label class="field">${p === 'linkedin' ? 'URN autore (facoltativo)' : 'ID della Pagina o dell’account Instagram'}<input class="input" name="targetId" ${p === 'linkedin' ? '' : 'required'} /></label>
        <label class="field">Nome da mostrare<input class="input" name="label" /></label>
        <div class="dialog-actions"><button class="btn" type="submit">Collega</button></div></form>`);
      return;
    }

    case 'checkout':
      await busy(el, async () => {
        const { url } = await api('POST', '/api/billing/checkout', { plan: el.dataset.plan });
        location.href = url;
      });
      return;
    case 'portal':
      await busy(el, async () => {
        const { url } = await api('POST', '/api/billing/portal', {});
        location.href = url;
      });
      return;
    case 'change-password':
      openDialog(`<form data-form="password" class="stack">
        <div class="dialog-head"><h2>Cambia password</h2>${closeBtn()}</div>
        ${state.me.impersonator ? '' : `<label class="field">Password attuale<input class="input" name="current" type="password" autocomplete="current-password" required autofocus /></label>`}
        <label class="field">Nuova password<input class="input" name="next" type="password" autocomplete="new-password" minlength="10" required /><span class="hint">Almeno 10 caratteri.</span></label>
        <div class="dialog-actions"><button class="btn" type="submit">Salva</button></div></form>`);
      return;

    // ---- admin
    case 'admin-tab':
      state.admin.tab = el.dataset.v;
      if (el.dataset.v === 'audit') state.admin.audit = await api('GET', '/api/admin/audit');
      if (el.dataset.v === 'waitlist')
        state.admin.waitlist = await api('GET', '/api/admin/waitlist');
      render();
      return;
    case 'waitlist-invite':
      await busy(el, async () => {
        const f = el.closest('form') || root.querySelector('[data-form="waitlist-invite"]');
        const fd = Object.fromEntries(new FormData(f));
        const ids = el.dataset.id ? [el.dataset.id] : undefined;
        const out = await api('POST', '/api/admin/waitlist/invite', {
          ids,
          count: Number(fd.count || 0),
          giftPlan: fd.giftPlan,
          giftMonths: Number(fd.giftMonths || 1),
        });
        state.admin.waitlist = await api('GET', '/api/admin/waitlist');
        render();
        const unsent = out.filter(o => !o.emailed);
        if (!unsent.length)
          return toast(`${plural(out.length, 'invito inviato', 'inviti inviati')} per email`);
        openDialog(`<div class="dialog-head"><h2>${plural(out.length, 'invito creato', 'inviti creati')}</h2>${closeBtn()}</div>
          <p class="muted">${unsent.length === out.length ? 'L’email non è configurata: manda tu questi link personali.' : 'Questi non sono partiti per email: mandali tu.'}</p>
          <textarea class="textarea" readonly rows="8">${esc(unsent.map(o => `${o.email}\t${o.link}${o.error ? `\t(${o.error})` : ''}`).join('\n'))}</textarea>`);
      });
      return;
    case 'waitlist-delete': {
      const r = state.admin.waitlist?.rows.find(x => x.id === el.dataset.id);
      confirmDialog(
        `Togliere ${r?.email} dalla lista?`,
        'I suoi dati vengono cancellati (diritto all’oblio).',
        'Cancella',
        async () => {
          await busy(null, async () => {
            await api('DELETE', `/api/admin/waitlist/${el.dataset.id}`);
            state.admin.waitlist = await api('GET', '/api/admin/waitlist');
            closeDialogs();
            render();
          });
        },
        true
      );
      return;
    }
    case 'admin-open':
      await busy(null, () => openAdminUser(el.dataset.id));
      return;
    case 'admin-impersonate':
      await busy(el, async () => {
        await api('POST', `/api/admin/users/${el.dataset.id}/impersonate`, {});
        closeDialogs();
        await loadMe();
        location.hash = '#crea';
        onRoute();
        toast(`Ora vedi l'app come ${state.me.user.email}`);
      });
      return;
    case 'admin-simple': {
      const body = el.dataset.body ? JSON.parse(el.dataset.body) : {};
      confirmDialog(el.dataset.confirm, '', 'Conferma', () =>
        adminAction(el.dataset.op, body, null)
      );
      return;
    }
    case 'admin-gift':
      openDialog(`<form data-form="admin-gift" class="stack">
        <div class="dialog-head"><h2>Regala mesi</h2>${closeBtn()}</div>
        <p class="muted">Il piano vale subito, senza addebiti. Se c'è già un regalo, i mesi si aggiungono.</p>
        <label class="field">Piano<select class="select" name="plan">${state.me.plans
          .filter(p => p.id !== 'free')
          .map(p => `<option value="${p.id}">${esc(p.name)} (${p.priceEur} €/mese)</option>`)
          .join('')}</select></label>
        <label class="field">Mesi<input class="input" name="months" type="number" min="1" max="36" value="1" required /></label>
        <label class="field">Nota interna<input class="input" name="note" placeholder="Es. cliente sito web 2026" /></label>
        <div class="dialog-actions"><button class="btn" type="submit">Regala</button></div></form>`);
      return;
    case 'admin-discount':
      openDialog(`<form data-form="admin-discount" class="stack">
        <div class="dialog-head"><h2>Sconto sull'abbonamento</h2>${closeBtn()}</div>
        <p class="muted">Si applica dalla prossima fattura Stripe. Serve un abbonamento attivo; altrimenti usa "Regala mesi".</p>
        <label class="field">Sconto %<input class="input" name="percent" type="number" min="1" max="100" value="20" required /></label>
        <label class="field">Durata<select class="select" name="months"><option value="1">1 mese</option><option value="3">3 mesi</option><option value="6">6 mesi</option><option value="12">12 mesi</option><option value="0">Per sempre</option></select></label>
        <div class="dialog-actions"><button class="btn" type="submit">Applica sconto</button></div></form>`);
      return;
    case 'admin-cancel':
      openDialog(`<form data-form="admin-cancel" class="stack">
        <div class="dialog-head"><h2>Chiudi abbonamento</h2>${closeBtn()}</div>
        <label class="field">Quando<select class="select" name="when"><option value="end">A fine periodo già pagato</option><option value="now">Subito</option></select></label>
        <div class="dialog-actions"><button class="btn danger" type="submit">Chiudi abbonamento</button></div></form>`);
      return;
    case 'admin-password':
      openDialog(`<form data-form="admin-password" class="stack">
        <div class="dialog-head"><h2>Nuova password</h2>${closeBtn()}</div>
        <p class="muted">Lascia vuoto per generarne una. L'utente verrà disconnesso.</p>
        <label class="field">Password<input class="input" name="password" type="text" minlength="10" autocomplete="off" /></label>
        <div class="dialog-actions"><button class="btn" type="submit">Imposta</button></div></form>`);
      return;
    case 'admin-delete': {
      const u = state.admin.current;
      confirmDialog(
        `Eliminare ${u.email}?`,
        'Account, post, file e collegamenti vengono cancellati. L’abbonamento Stripe viene chiuso. Non si torna indietro.',
        'Elimina per sempre',
        async () => {
          await busy(null, async () => {
            await api('DELETE', `/api/admin/users/${u.id}`);
            closeDialogs();
            toast('Utente eliminato');
            await refreshAdmin();
          });
        },
        true
      );
      return;
    }
    case 'admin-new-user':
      openDialog(`<form data-form="admin-new-user" class="stack">
        <div class="dialog-head"><h2>Nuovo utente</h2>${closeBtn()}</div>
        <label class="field">Nome<input class="input" name="name" autofocus /></label>
        <label class="field">Email<input class="input" name="email" type="email" required /></label>
        <label class="field">Password<input class="input" name="password" minlength="10" placeholder="Vuota = generata" autocomplete="off" /></label>
        <label class="field">Ruolo<select class="select" name="role"><option value="user">Cliente</option><option value="admin">Amministratore</option></select></label>
        <div class="dialog-actions"><button class="btn" type="submit">Crea utente</button></div></form>`);
      return;
  }
});

function openMediaPicker() {
  const ready = state.media.filter(m => m.status === 'completed' && m.kind !== 'audio');
  const pending = state.media.some(m => m.status === 'queued' || m.status === 'in_progress');
  const f = state.me.features;
  openDialog(`
    <div class="dialog-head"><h2>Foto o video</h2>${closeBtn()}</div>
    ${
      f.images
        ? `<label class="field">Crea una foto con l'AI<textarea class="textarea" name="pickprompt">${esc(state.draft.imagePrompt || state.draft.brief)}</textarea></label>
           <div><button class="btn" data-action="picker-generate">${icon('spark')}Crea foto</button></div>`
        : ''
    }
    ${pending ? '<p class="pill blue">Un file è in preparazione: tra poco compare qui sotto.</p>' : ''}
    ${ready.length ? `<h3>Dai tuoi file</h3><div class="pick-grid">${ready.map(m => `<button type="button" data-action="choose-media" data-id="${m.id}" aria-label="Usa questo file">${mediaEl(m, true)}</button>`).join('')}</div>` : `<p class="muted">Non hai ancora file. ${f.images ? 'Creane uno qui sopra o dallo Studio.' : ''}</p>`}`);
}

async function bootData() {
  state.platforms = await api('GET', '/api/platforms');
}

window.addEventListener('hashchange', onRoute);

(async function start() {
  state.pub = await fetch('/api/public')
    .then(r => r.json())
    .catch(() => null);
  await loadMe();
  if (state.me) await bootData().catch(() => {});
  onRoute();
})();
