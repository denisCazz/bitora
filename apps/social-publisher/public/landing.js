// Landing del pre-lancio: iscrizione alla lista d'attesa, stato in classifica, condivisione.
// Niente framework e niente script inline (la CSP non li permette).

const $ = s => document.querySelector(s);
const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const n = v => Number(v).toLocaleString('it-IT');

const form = $('#join-form');
const statusBox = $('#join-status');
const msg = $('#form-msg');
const params = new URLSearchParams(location.search);

// Chi arriva da un link di un amico o da una campagna: lo ricordiamo (primo contatto vince).
if (params.get('ref') && !localStorage.getItem('wl.ref'))
  localStorage.setItem('wl.ref', params.get('ref').slice(0, 20));
const utm = ['utm_source', 'utm_medium', 'utm_campaign']
  .map(k => params.get(k))
  .filter(Boolean)
  .join(' / ');
if (utm && !localStorage.getItem('wl.source')) localStorage.setItem('wl.source', utm.slice(0, 120));

async function post(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Qualcosa non ha funzionato, riprova');
  return data;
}

function showStatus(html) {
  form.hidden = true;
  statusBox.hidden = false;
  statusBox.innerHTML = html;
}

function checkEmailView() {
  showStatus(`
    <h2>Controlla la tua email</h2>
    <p>Ti abbiamo scritto: apri il messaggio e tocca <strong>"Confermo la mia iscrizione"</strong>. Dopo la conferma vedi la tua posizione e il tuo link da condividere.</p>
    <p class="hint">Non la trovi? Guarda anche in Promozioni o Spam.</p>`);
}

function statusView(st, justConfirmed) {
  const text = encodeURIComponent(
    'Sto aspettando Bitora Social: scrivi l’idea e l’AI prepara i post per tutti i social. Iscriviti anche tu:'
  );
  const url = encodeURIComponent(st.shareUrl);
  const ahead = st.position ? st.position - 1 : 0;
  showStatus(`
    <h2>${justConfirmed ? 'Iscrizione confermata!' : 'Sei in lista'}</h2>
    <div><span class="big-num">n. ${n(st.position)}</span><p>su ${n(st.total)} in lista d'attesa${st.referrals ? `, con ${n(st.referrals)} ${st.referrals === 1 ? 'amico' : 'amici'} invitati` : ''}.</p></div>
    ${st.invited ? '<p><strong>Il tuo invito è arrivato:</strong> controlla la tua email.</p>' : ''}
    <div class="meter" aria-hidden="true"><span data-w="${Math.max(4, Math.round((1 - ahead / Math.max(st.total, 1)) * 100))}"></span></div>
    <p><strong>Vuoi entrare prima?</strong> Ogni amico che si iscrive dal tuo link e conferma la sua email ti fa salire in classifica.</p>
    <div class="share-link">
      <label class="sr-only" for="share-url">Il tuo link</label>
      <input class="input" id="share-url" value="${esc(st.shareUrl)}" readonly />
      <button class="btn" type="button" id="copy">Copia link</button>
    </div>
    <div class="share-btns">
      <a href="https://wa.me/?text=${text}%20${url}" target="_blank" rel="noopener">WhatsApp</a>
      <a href="https://www.facebook.com/sharer/sharer.php?u=${url}" target="_blank" rel="noopener">Facebook</a>
      <a href="https://www.linkedin.com/sharing/share-offsite/?url=${url}" target="_blank" rel="noopener">LinkedIn</a>
      <a href="https://t.me/share/url?url=${url}&text=${text}" target="_blank" rel="noopener">Telegram</a>
      <a href="mailto:?subject=${encodeURIComponent('Ti consiglio Bitora Social')}&body=${text}%20${url}">Email</a>
    </div>`);
  // Larghezze con il CSSOM: la CSP non ammette attributi style.
  statusBox.querySelectorAll('[data-w]').forEach(el => (el.style.width = `${el.dataset.w}%`));
  $('#copy').addEventListener('click', async e => {
    const input = $('#share-url');
    try {
      await navigator.clipboard.writeText(input.value);
    } catch {
      input.select();
      document.execCommand('copy');
    }
    e.target.textContent = 'Copiato!';
    setTimeout(() => (e.target.textContent = 'Copia link'), 2000);
  });
}

async function loadStatus(token, justConfirmed = false) {
  try {
    const st = await post('/api/waitlist/status', { token });
    localStorage.setItem('wl.token', token);
    if (st.confirmed) statusView(st, justConfirmed);
    else checkEmailView();
  } catch {
    localStorage.removeItem('wl.token');
  }
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  msg.textContent = '';
  const fd = new FormData(form);
  const email = String(fd.get('email') || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    msg.textContent = 'Controlla l’indirizzo email';
    form.email.focus();
    return;
  }
  if (!fd.get('consent')) {
    msg.textContent = 'Spunta la casella del consenso: serve per mandarti l’invito';
    return;
  }
  const btn = form.querySelector('button[type="submit"]');
  btn.disabled = true;
  btn.classList.add('is-busy');
  try {
    const out = await post('/api/waitlist', {
      email,
      name: fd.get('name'),
      business: fd.get('business'),
      website: fd.get('website'),
      consent: true,
      ref: localStorage.getItem('wl.ref') || '',
      source: localStorage.getItem('wl.source') || document.referrer.slice(0, 120),
    });
    if (out.token) {
      localStorage.setItem('wl.token', out.token);
      statusView(out.status, true);
    } else checkEmailView();
    statusBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (err) {
    msg.textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.classList.remove('is-busy');
  }
});

// Prezzi e promessa dal server, così restano allineati all'app.
fetch('/api/public')
  .then(r => r.json())
  .then(pub => {
    $('#offer').textContent = pub.offer || '';
    if (pub.total) {
      $('#proof').hidden = false;
      $('#proof').textContent = `Già ${n(pub.total)} attività in lista d'attesa.`;
    }
    const lim = (v, one) => (v < 0 ? `${one} illimitati` : `${n(v)} ${one}`);
    $('#plans').innerHTML = pub.plans
      .map(
        p => `<article class="plan card ${p.id === 'pro' ? 'featured' : ''}">
        <h3>${esc(p.name)}</h3>
        <div class="price">${p.priceEur ? `${n(p.priceEur)} €` : 'Gratis'}${p.priceEur ? ' <small>al mese</small>' : ''}</div>
        <p class="pitch">${esc(p.pitch)}</p>
        <ul>
          <li>${p.accounts < 0 ? 'Account social illimitati' : `${n(p.accounts)} account social`}</li>
          <li>${lim(p.limits.posts, 'post al mese')}</li>
          <li>${lim(p.limits.ai_texts, 'testi AI')}</li>
          <li>${n(p.limits.images)} immagini AI</li>
          ${p.limits.videos ? `<li>${n(p.limits.videos)} video AI</li>` : '<li class="no">Video AI</li>'}
          ${p.limits.voice_chars ? `<li>Voce AI</li>` : '<li class="no">Voce AI</li>'}
        </ul></article>`
      )
      .join('');
  })
  .catch(() => {});

// Esiti che arrivano dai link nelle email.
const stato = params.get('stato');
const esci = params.get('esci');
if (params.get('errore') === 'link')
  msg.textContent = 'Il link non è più valido: iscriviti di nuovo, ti mandiamo una nuova email.';
if (stato) loadStatus(stato, params.get('confermato') === '1');
else if (localStorage.getItem('wl.token')) loadStatus(localStorage.getItem('wl.token'));
if (esci) {
  const dlg = $('#leave');
  dlg.showModal();
  dlg.addEventListener('close', async () => {
    if (dlg.returnValue !== 'si') return;
    try {
      await post('/api/waitlist/leave', { token: esci });
      localStorage.removeItem('wl.token');
      form.hidden = true;
      statusBox.hidden = false;
      statusBox.innerHTML =
        '<h2>Fatto</h2><p>Ti abbiamo tolto dalla lista e non ti scriveremo più.</p>';
    } catch (err) {
      msg.textContent = err.message;
    }
  });
}
// I token non restano nella barra degli indirizzi (né nella cronologia).
if (stato || esci || params.get('errore'))
  history.replaceState(
    null,
    '',
    location.pathname + (params.get('ref') ? `?ref=${params.get('ref')}` : '')
  );
