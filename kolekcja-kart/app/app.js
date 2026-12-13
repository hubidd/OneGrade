import { CONDITIONS, DEFAULT_MULT, makeMatcher, offersFor, defaultOffer, unitValue, totals } from './logic.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const zl = v => v == null ? '—' : v.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' });
const LANG = { en: 'EN', jp: 'JP' };
const KEY = 'kolekcja-kart-v1';
const today = () => new Date().toLocaleDateString('sv');

let state = { items: [], history: [], mult: { ...DEFAULT_MULT }, lang: 'en' };
try { Object.assign(state, JSON.parse(localStorage.getItem(KEY)) || {}); } catch { /* pusta kolekcja */ }
let DB, PRICES, match, tab = 'scan', query = '', sort = 'value', stream = null, worker = null, scanning = false;

function save() {
  snapshot();
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { alert('Nie udało się zapisać kolekcji. Zrób kopię w Ustawieniach.'); }
}
function snapshot() {
  if (!PRICES?.rate) return;
  const t = totals(state.items, PRICES, state.mult);
  const last = state.history.at(-1);
  if (!state.items.length && !last) return;
  const point = { d: today(), v: Math.round(t.value * 100) / 100, n: t.count };
  if (last?.d === point.d) state.history[state.history.length - 1] = point; else state.history.push(point);
}

const imgUrl = (code, lang, suffix) =>
    `https://wsrv.nl/?w=300&url=${lang === 'jp' ? 'www' : 'en'}.onepiece-cardgame.com/images/cardlist/card/${code}${suffix ? '_' + suffix : ''}.png`;
const img = (code, lang, suffix) =>
  `<img loading="lazy" referrerpolicy="no-referrer" alt="${esc(code)}" src="${imgUrl(code, lang, suffix)}" onerror="this.classList.add('noimg');this.removeAttribute('src')">`;
const nameOf = (code, lang) => DB.cards[code]?.[lang] || DB.cards[code]?.en || DB.cards[code]?.jp || code;

/* ---------- arkusz dodawania / edycji ---------- */
function openCard(code, lang, existing) {
  const card = DB.cards[code];
  if (!card) return;
  const it = existing ? { ...existing } :
    { code, lang: card.v[lang] ? lang : Object.keys(card.v)[0], suffix: null, cond: 'NM', company: '', grade: '', qty: 1, cm: null, manual: null, paid: null };
  if (it.suffix == null) { it.suffix = card.v[it.lang][0][0]; it.cm = defaultOffer(offersFor(PRICES, code, it.lang), it.suffix); }
  const dlg = $('#sheet');
  const draw = () => {
    const offers = offersFor(PRICES, code, it.lang);
    const unit = unitValue(it, PRICES, state.mult);
    dlg.innerHTML = `<form method="dialog">
      <header><div><b>${esc(nameOf(code, it.lang))}</b><small>${esc(code)}</small></div><button value="x" class="ghost">Zamknij</button></header>
      <div class="seg">${Object.keys(card.v).map(l => `<button type="button" data-lang="${l}" class="${l === it.lang ? 'on' : ''}">${LANG[l]}</button>`).join('')}</div>
      <h4>Która wersja?</h4>
      <div class="variants">${card.v[it.lang].map(([s, r, p]) => `<button type="button" data-suffix="${s}" class="${s === it.suffix ? 'on' : ''}">
        ${img(code, it.lang, s)}<small>${esc(DB.packs[p] || '')}<br>${esc(r)}${s ? ' · ' + esc(s) : ''}</small></button>`).join('')}</div>
      <h4>Pozycja na Cardmarket (cena)</h4>
      ${offers.length ? `<div class="offers">${offers.map(o => `<label><input type="radio" name="cm" value="${o.id}" ${o.id === it.cm ? 'checked' : ''}>
          <span>${esc(PRICES.exp[o.e]?.n || 'Dodatek ' + o.e)}${o.v ? ' · V.' + o.v : ''}</span><b>${zl(o.p == null ? null : o.p * PRICES.rate)}</b>
          <a href="https://www.cardmarket.com/en/OnePiece/Products?idProduct=${o.id}" target="_blank" rel="noreferrer">sprawdź</a></label>`).join('')}</div>`
        : `<p class="hint">Brak ceny na Cardmarket dla tej karty. Możesz wpisać własną wartość niżej.</p>`}
      <div class="grid">
        <label>Stan<select name="cond">${CONDITIONS.map(c => `<option ${c === it.cond ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        <label>Ilość<input name="qty" type="number" min="1" inputmode="numeric" value="${it.qty}"></label>
        <label>Grading<select name="company">${['', 'PSA', 'BGS', 'CGC', 'Inna'].map(c => `<option value="${c}" ${c === it.company ? 'selected' : ''}>${c || 'brak'}</option>`).join('')}</select></label>
        <label>Ocena<input name="grade" value="${esc(it.grade)}" placeholder="np. 10"></label>
        <label>Kupiona za (zł/szt.)<input name="paid" type="number" step="0.01" min="0" inputmode="decimal" value="${it.paid ?? ''}"></label>
        <label>Własna wycena (zł/szt.)<input name="manual" type="number" step="0.01" min="0" inputmode="decimal" value="${it.manual ?? ''}"></label>
      </div>
      ${it.company && it.manual == null ? '<p class="warn">Cardmarket nie podaje cen kart w gradingu. Wpisz własną wycenę, inaczej liczona jest cena zwykłej karty.</p>' : ''}
      <p class="total">Wartość: <b>${zl(unit == null ? null : unit * it.qty)}</b></p>
      <button type="button" data-save class="primary">${existing ? 'Zapisz' : 'Dodaj do kolekcji'}</button>
      ${existing ? '<button type="button" data-del class="danger">Usuń z kolekcji</button>' : ''}
    </form>`;
  };
  dlg.onclick = e => {
    const b = e.target.closest('button');
    if (!b || b.value === 'x') return;
    const d = b.dataset;
    if (d.lang) { it.lang = d.lang; it.suffix = card.v[d.lang][0][0]; it.cm = defaultOffer(offersFor(PRICES, code, d.lang), it.suffix); draw(); }
    else if (d.suffix != null) { it.suffix = d.suffix; it.cm = defaultOffer(offersFor(PRICES, code, it.lang), d.suffix); draw(); }
    else if ('save' in d) {
      it.qty = Math.max(1, Math.round(it.qty) || 1);
      if (existing) Object.assign(existing, it);
      else {
        const same = state.items.find(x => ['code', 'lang', 'suffix', 'cond', 'company', 'grade', 'cm', 'manual', 'paid'].every(k => x[k] === it[k]));
        if (same) same.qty += it.qty; else state.items.push({ ...it, key: Date.now().toString(36) + Math.random().toString(36).slice(2, 6) });
      }
      save(); dlg.close(); render();
    } else if ('del' in d && confirm('Usunąć tę kartę z kolekcji?')) {
      state.items = state.items.filter(x => x !== existing); save(); dlg.close(); render();
    }
  };
  dlg.onchange = e => {
    const { name, value } = e.target;
    if (name === 'cm') it.cm = Number(value);
    else if (name === 'qty') it.qty = Number(value) || 1;
    else if (name === 'paid' || name === 'manual') it[name] = value === '' ? null : Number(value);
    else it[name] = value;
    draw();
  };
  draw();
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}

/* ---------- skaner ---------- */
function stopCamera() {
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
}
async function getWorker() {
  if (worker) return worker;
  const base = new URL('vendor/', location.href).href;
  const w = await Tesseract.createWorker('eng', 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base.slice(0, -1) });
  await w.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789- ', tessedit_pageseg_mode: '11' });
  return (worker = w);
}
// Wycina prawy dolny róg karty (tam jest numer), powiększa i poprawia kontrast.
function corner(source, x, y, w, h, mode) {
  const c = document.createElement('canvas');
  c.width = 1000; c.height = Math.round(1000 * (h * 0.14) / (w * 0.55));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(source, x + w * 0.45, y + h * 0.86, w * 0.55, h * 0.14, 0, 0, c.width, c.height);
  const data = g.getImageData(0, 0, c.width, c.height), p = data.data;
  let sum = 0;
  for (let i = 0; i < p.length; i += 4) sum += p[i] = 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2];
  const mean = sum / (p.length / 4);
  for (let i = 0; i < p.length; i += 4) {
    let v = p[i];
    if (mode === 1) v = v > mean ? 255 : 0;
    if (mode === 2) v = v > 170 ? 0 : 255; // biały druk na ciemnym tle
    p[i] = p[i + 1] = p[i + 2] = v;
  }
  g.putImageData(data, 0, 0);
  return c;
}
async function readCode(source, x, y, w, h) {
  const ocr = await getWorker();
  for (const mode of [0, 1, 2]) {
    const { data } = await ocr.recognize(corner(source, x, y, w, h, mode));
    const code = match(data.text);
    if (code) return code;
  }
  return null;
}
const status = t => { const el = $('#status'); if (el) el.textContent = t; };

async function startCamera() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
  } catch {
    status('Brak dostępu do aparatu. Użyj „Zrób zdjęcie” albo wpisz numer.');
    return;
  }
  const video = $('#video');
  if (!video || tab !== 'scan') return stopCamera();
  video.srcObject = stream;
  await video.play().catch(() => {});
  $('#cam').classList.add('live');
  scanLoop();
}
async function scanLoop() {
  if (scanning) return;
  scanning = true;
  try {
    status('Ładuję czytnik…');
    await getWorker();
    let last = null, lastAt = 0;
    while (stream && tab === 'scan') {
      const video = $('#video');
      if ($('#sheet').open || !video?.videoWidth || document.hidden) { await new Promise(r => setTimeout(r, 400)); continue; }
      status('Umieść kartę w ramce');
      // przeliczenie ramki z ekranu na piksele obrazu (object-fit: cover)
      const box = video.getBoundingClientRect(), frame = $('#frame').getBoundingClientRect();
      const k = Math.max(box.width / video.videoWidth, box.height / video.videoHeight);
      const ox = (box.width - video.videoWidth * k) / 2, oy = (box.height - video.videoHeight * k) / 2;
      const code = await readCode(video, (frame.left - box.left - ox) / k, (frame.top - box.top - oy) / k, frame.width / k, frame.height / k);
      if (code && stream && !$('#sheet').open && (code !== last || Date.now() - lastAt > 4000)) {
        navigator.vibrate?.(60);
        openCard(code, state.lang);
        await new Promise(r => $('#sheet').addEventListener('close', r, { once: true }));
        last = code; lastAt = Date.now();
      }
      await new Promise(r => setTimeout(r, 250));
    }
  } catch (err) {
    console.error(err);
    status('Czytnik nie działa: ' + err.message);
  } finally { scanning = false; }
}
async function fromPhoto(file) {
  status('Czytam zdjęcie…');
  try {
    const bmp = await createImageBitmap(file);
    // zakładamy, że karta wypełnia większość zdjęcia; sprawdzamy kilka przybliżeń
    for (const s of [1, 0.9, 0.8, 0.65]) {
      let h = bmp.height * s, w = h * 63 / 88;
      if (w > bmp.width * s) { w = bmp.width * s; h = w * 88 / 63; }
      const code = await readCode(bmp, (bmp.width - w) / 2, (bmp.height - h) / 2, w, h);
      if (code) { status(''); return openCard(code, state.lang); }
    }
    status('Nie odczytałem numeru. Spróbuj bliżej i bez odblasków albo wpisz numer.');
  } catch (err) { status('Nie udało się odczytać zdjęcia: ' + err.message); }
}

/* ---------- widoki ---------- */
function searchResults() {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return '<p class="hint">Wpisz numer (np. OP01-120) albo nazwę postaci.</p>';
  const hits = Object.entries(DB.cards).filter(([code, c]) =>
    code.toLowerCase().includes(q) || c.en?.toLowerCase().includes(q) || c.jp?.toLowerCase().includes(q)).slice(0, 60);
  return hits.map(([code, c]) => {
    const l = c.v[state.lang] ? state.lang : Object.keys(c.v)[0];
    return `<button class="row" data-code="${code}">${img(code, l, c.v[l][0][0])}<span><b>${esc(c[l])}</b><small>${code} · wersji: ${c.v[l].length}</small></span></button>`;
  }).join('') || '<p class="hint">Nic nie znaleziono.</p>';
}
function chart() {
  const h = state.history;
  if (h.length < 2) return '<p class="hint">Wykres pojawi się po co najmniej dwóch dniach. Punkt zapisuje się, gdy otwierasz aplikację.</p>';
  const t = h.map(p => Date.parse(p.d)), max = Math.max(...h.map(p => p.v), 1), W = 340, H = 170;
  const x = i => 4 + (W - 8) * (t[i] - t[0]) / (t.at(-1) - t[0]), y = v => H - 4 - (H - 20) * v / max;
  const line = h.map((p, i) => `${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Wartość kolekcji w czasie">
    <text x="4" y="10">${zl(max)}</text><polygon points="4,${H - 4} ${line} ${W - 4},${H - 4}"/><polyline points="${line}"/></svg>
    <div class="axis"><span>${h[0].d}</span><span>${h.at(-1).d}</span></div>`;
}
const views = {
  scan: () => `<div class="seg">${['en', 'jp'].map(l => `<button data-scanlang="${l}" class="${state.lang === l ? 'on' : ''}">${l === 'en' ? 'Angielskie' : 'Japońskie'}</button>`).join('')}</div>
    <div id="cam"><video id="video" playsinline muted></video><div id="frame"><i>numer karty</i></div><button class="primary" data-start>Włącz aparat</button></div>
    <p id="status" class="hint"></p>
    <label class="btn">Zrób zdjęcie<input id="photo" type="file" accept="image/*" capture="environment" hidden></label>
    <form id="manual"><input name="code" placeholder="Numer, np. OP01-120" autocapitalize="characters" autocorrect="off"><button>Otwórz</button></form>`,
  search: () => `<input id="q" type="search" placeholder="Szukaj karty" value="${esc(query)}"><div id="results">${searchResults()}</div>`,
  collection: () => {
    const val = i => unitValue(i, PRICES, state.mult);
    const items = [...state.items].sort(sort === 'code' ? (a, b) => a.code.localeCompare(b.code) : (a, b) => (val(b) ?? -1) * b.qty - (val(a) ?? -1) * a.qty);
    return items.length ? `<select id="sort"><option value="value">Najdroższe najpierw</option><option value="code" ${sort === 'code' ? 'selected' : ''}>Po numerze</option></select>` +
      items.map(i => `<button class="row" data-key="${i.key}">${img(i.code, i.lang, i.suffix)}<span><b>${esc(nameOf(i.code, i.lang))}</b>
        <small>${i.code} · ${LANG[i.lang]} · ${i.company ? esc(i.company + ' ' + i.grade) : i.cond} · ×${i.qty}</small></span>
        <em>${val(i) == null ? 'brak ceny' : zl(val(i) * i.qty)}</em></button>`).join('')
      : '<p class="hint">Kolekcja jest pusta. Zeskanuj pierwszą kartę.</p>';
  },
  value: () => {
    const t = totals(state.items, PRICES, state.mult);
    return `<div class="hero"><small>Wartość kolekcji</small><strong>${zl(t.value)}</strong>
      <small>Kart: ${t.count}${t.unpriced ? ` · bez ceny: ${t.unpriced}` : ''}${t.paid ? ` · zysk/strata: ${zl(t.profit)}` : ''}</small></div>${chart()}
      <p class="hint">Ceny: trend Cardmarket${PRICES.date ? ' z ' + esc(PRICES.date.slice(0, 10)) : ''}, kurs NBP ${PRICES.rate ?? '—'} zł/EUR.</p>`;
  },
  settings: () => `<h3>Przelicznik za stan karty</h3><p class="hint">Procent ceny trend. To szacunek, zmień według uznania.</p>
    <div class="grid">${CONDITIONS.map(c => `<label>${c} (%)<input data-mult="${c}" type="number" min="0" max="200" inputmode="numeric" value="${state.mult[c]}"></label>`).join('')}</div>
    <h3>Kopia zapasowa</h3><p class="hint">Kolekcja jest zapisana tylko na tym telefonie. Rób kopię co jakiś czas.</p>
    <button class="btn" data-export>Zapisz kopię do pliku</button>
    <label class="btn">Wczytaj kopię<input id="import" type="file" accept="application/json,.json" hidden></label>`,
};
function render() {
  if (tab !== 'scan') stopCamera();
  $('#main').innerHTML = (PRICES.rate ? '' : '<p class="warn">Ceny nie są jeszcze pobrane. Uruchom akcję „Ceny i publikacja” na GitHubie.</p>') + views[tab]();
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
}

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || b.closest('#sheet')) return;
  const d = b.dataset;
  if (d.tab) { tab = d.tab; render(); }
  else if (d.scanlang) { state.lang = d.scanlang; save(); stopCamera(); render(); }
  else if ('start' in d) startCamera();
  else if (d.code) openCard(d.code, state.lang);
  else if (d.key) { const i = state.items.find(x => x.key === d.key); openCard(i.code, i.lang, i); }
  else if ('export' in d) {
    const file = new File([JSON.stringify(state)], `kolekcja-${today()}.json`, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) navigator.share({ files: [file] }).catch(() => {});
    else { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name }); a.click(); }
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { query = e.target.value; $('#results').innerHTML = searchResults(); }
});
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.closest('#sheet')) return;
  if (el.id === 'photo' && el.files[0]) { await fromPhoto(el.files[0]); el.value = ''; }
  else if (el.id === 'sort') { sort = el.value; render(); }
  else if (el.dataset.mult) { state.mult[el.dataset.mult] = Math.max(0, Number(el.value) || 0); save(); }
  else if (el.id === 'import' && el.files[0]) {
    try {
      const data = JSON.parse(await el.files[0].text());
      if (!Array.isArray(data.items) || !data.items.every(i => DB.cards[i.code] && /^[a-z0-9]*$/i.test(i.key))) throw new Error();
      if (confirm('Zastąpić obecną kolekcję kopią z pliku?')) { Object.assign(state, data); save(); render(); }
    } catch { alert('To nie jest poprawna kopia kolekcji.'); }
  }
});
document.addEventListener('submit', e => {
  if (e.target.id !== 'manual') return;
  e.preventDefault();
  const code = match(new FormData(e.target).get('code'));
  if (code) openCard(code, state.lang); else status('Nie znam takiego numeru.');
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { stopCamera(); if (tab === 'scan') render(); } });

try {
  [DB, PRICES] = await Promise.all(['data/cards.json', 'data/prices.json'].map(u => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.json(); })));
  match = makeMatcher(Object.keys(DB.cards));
  save();
  render();
  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
} catch (err) {
  $('#main').innerHTML = `<p class="warn">Nie udało się wczytać danych (${esc(err.message)}). Sprawdź internet i otwórz ponownie.</p>`;
}
