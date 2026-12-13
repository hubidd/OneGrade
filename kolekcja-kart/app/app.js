import { CONDITIONS, DEFAULT_MULT, makeMatcher, offersFor, defaultOffer, unitValue, totals, grading, cardKey, GRADES, isFallback, priceRange, searchCards, listSets, setPulls, repairItems, normalise, similarity, bestVersion, tcgPrice, hasStar, isReprint } from './logic.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const zl = v => v == null ? '—' : v.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' });
const LANG = { en: 'EN', jp: 'JP' };
const KEY = 'kolekcja-kart-v1';
const today = () => new Date().toLocaleDateString('sv');

let state = { items: [], history: [], mult: { ...DEFAULT_MULT }, lang: 'en', psa: {}, fee: 229, commission: 10, minPrice: 10 };
try { Object.assign(state, JSON.parse(localStorage.getItem(KEY)) || {}); } catch { /* pusta kolekcja */ }
let DB, PRICES, match, tab = 'collection', query = '', sort = 'value', stream = null, worker = null, scanning = false;

function save() {
  snapshot();
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { alert('Nie udało się zapisać kolekcji. Zrób kopię w Ustawieniach.'); }
}
function snapshot() {
  if (!PRICES?.rate) return;
  const t = totals(state.items, PRICES, state.mult, state.psa);
  const last = state.history.at(-1);
  if (!state.items.length && !last) return;
  const point = { d: today(), v: Math.round(t.value * 100) / 100, n: t.count };
  if (last?.d === point.d) state.history[state.history.length - 1] = point; else state.history.push(point);
}

const imgUrl = (code, lang, suffix) =>
    `https://wsrv.nl/?w=300&url=${lang === 'jp' ? 'www' : 'en'}.onepiece-cardgame.com/images/cardlist/card/${code}${suffix ? '_' + suffix : ''}.png`;
const img = (code, lang, suffix) =>
  `<img loading="lazy" referrerpolicy="no-referrer" alt="" data-code-img="${esc(code)}" src="${imgUrl(code, lang, suffix)}" onerror="this.classList.add('noimg');this.removeAttribute('src')">`;
const nameOf = (code, lang) => DB.cards[code]?.[lang] || DB.cards[code]?.en || DB.cards[code]?.jp || code;

/* ---------- arkusz dodawania / edycji ---------- */
function openCard(code, lang, existing, preset, shot) {
  const card = DB.cards[code];
  if (!card) return;
  const it = existing ? { ...existing } :
    { code, lang: card.v[lang] ? lang : Object.keys(card.v)[0], suffix: null, cond: 'NM', company: '', grade: '', qty: 1, cm: null, manual: null, paid: null };
  if (it.suffix == null) { it.suffix = card.v[it.lang][0][0]; it.cm = defaultOffer(offersFor(PRICES, code, it.lang), it.suffix); }
  if (preset) Object.assign(it, preset);
  const dlg = $('#sheet');
  let cur = 'pln', found = false, touched = false, star = null, scores = null;
  const open = new Set();
  const draw = () => {
    const offers = offersFor(PRICES, code, it.lang);
    const unit = unitValue(it, PRICES, state.mult, state.psa);
    const offer = offers.find(o => o.id === it.cm);
    const raw = offer?.p != null && PRICES.rate ? offer.p * PRICES.rate : null;
    const offerList = offers.length ? `<div class="offers">${offers.map(o => `<label><input type="radio" name="cm" value="${o.id}" ${o.id === it.cm ? 'checked' : ''}>${o.s === undefined ? '' : img(code, it.lang, o.s)}
        <span>${esc(PRICES.exp[o.e]?.n || 'Dodatek ' + o.e)}${o.v ? ' · V.' + o.v : ''}</span><b>${zl(o.p == null ? null : o.p * PRICES.rate)}</b>
        <a href="https://www.cardmarket.com/en/OnePiece/Products?idProduct=${o.id}" target="_blank" rel="noreferrer">zobacz</a></label>`).join('')}</div>`
      : `<p class="hint">Cardmarket nie ma pozycji z numerem ${esc(code)}. <a href="https://www.cardmarket.com/en/OnePiece/Products/Search?searchString=${encodeURIComponent(code)}" target="_blank" rel="noreferrer">Sprawdź tam</a> i wpisz własną wycenę w „Szczegóły”.</p>`;
    const range = priceRange(offers, PRICES.rate);
    const shown = unit != null ? zl(unit * it.qty) : range && it.cm == null ? `${Math.round(range[0])}–${Math.round(range[1])} zł` : '—';
    const note = isFallback(PRICES, code, it.lang) ? '<p class="warn">Nie znalazłem ceny dla tego języka. Poniższe pozycje są z innej wersji językowej.</p>' : '';
    const needPick = it.cm == null && offers.length > 0;
    const priceOf = (list, x) => { const o = list.find(y => y.id === defaultOffer(list, x)); const v = o?.p != null && PRICES.rate ? o.p * PRICES.rate : tcgPrice(PRICES, code, it.lang, x); return v == null ? '—' : Math.round(v) + ' zł'; };
    const askStar = card.v[it.lang].some(v => hasStar(v[0])) && card.v[it.lang].some(v => !hasStar(v[0]));
    const versions = card.v[it.lang].filter(v => star == null || hasStar(v[0]) === star);
    const usa = tcgPrice(PRICES, code, it.lang, it.suffix);
    const kind = x => !x ? 'Podstawowa' : x[0] === 'r' ? 'Reprint' : 'Alternatywna';
    dlg.innerHTML = `<form method="dialog">
      <i class="handle"></i><button value="x" class="close" aria-label="Zamknij">✕</button>
      <div class="art">${img(code, it.lang, it.suffix)}</div>
      <div class="title"><h2>${esc(nameOf(code, it.lang))}</h2><small>${esc(code)}</small></div>
      <div class="seg small">${Object.keys(card.v).map(l => `<button type="button" data-lang="${l}" class="${l === it.lang ? 'on' : ''}">${LANG[l]}</button>`).join('')}</div>
      <div class="top"><strong>${shown}</strong><small>Szacowana wartość${offer?.p == null && usa != null ? ' (cena z TCGplayer, USA)' : ''}</small>
        <small class="sources">${usa != null ? `TCGplayer: ${zl(usa)} · ` : ''}<a href="https://onepiece.limitlesstcg.com/cards/${esc(code)}" target="_blank" rel="noreferrer">porównaj na Limitless</a></small></div>
      <div class="step"><button type="button" data-qty="-1">−</button><b>${it.qty} szt.</b><button type="button" data-qty="1">+</button></div>
      ${askStar ? `<h4>Jest ★ przy rzadkości (R, SR, L…)?</h4><div class="seg">${[[false, 'Nie ma'], [true, 'Jest ★']].map(([v, n]) => `<button type="button" data-star="${v}" class="${star === v ? 'on' : ''}">${n}</button>`).join('')}</div>` : ''}
      ${card.v[it.lang].length > 1 ? `<h4>Wersje karty</h4><div class="variants">${versions.map(([x, r, p]) => `<button type="button" data-suffix="${x}" class="${x === it.suffix ? 'on' : ''}">
        ${img(code, it.lang, x)}<small>${kind(x)}<br>${esc(DB.packs[p] || '')}<br><b>${priceOf(offers, x)}</b></small></button>`).join('')}</div>` : ''}
      ${found ? '<p class="hint good">Wersja rozpoznana ze zdjęcia. Sprawdź, czy się zgadza.</p>' : ''}${offer?.g ? '<p class="warn">Dopasowanie ceny do tej wersji jest przypuszczalne. Sprawdź w „Szczegóły”.</p>' : ''}
      ${note}${needPick ? `<p class="warn">Wybierz, którą kartę wycenić:</p>${offerList}` : ''}
      <details data-d="grade" ${open.has('grade') ? 'open' : ''}><summary>Czy warto ocenić w PSA?</summary>${gradingHtml(raw)}</details>
      <details data-d="more" ${open.has('more') ? 'open' : ''}><summary>Szczegóły (stan, grading, cena zakupu)</summary>
        ${needPick ? '' : `<h4>Cena z Cardmarket</h4>${offerList}`}
        <div class="grid">
          <label>Stan<select name="cond">${CONDITIONS.map(c => `<option ${c === it.cond ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
          <label>Grading<select name="company">${['', 'PSA', 'BGS', 'CGC', 'Inna'].map(c => `<option value="${c}" ${c === it.company ? 'selected' : ''}>${c || 'brak'}</option>`).join('')}</select></label>
          <label>Ocena<input name="grade" inputmode="decimal" value="${esc(it.grade)}" placeholder="np. 10"></label>
          <label>Kupiona za (zł/szt.)<input name="paid" type="number" step="0.01" min="0" inputmode="decimal" value="${it.paid ?? ''}"></label>
          <label>Własna wycena (zł/szt.)<input name="manual" type="number" step="0.01" min="0" inputmode="decimal" value="${it.manual ?? ''}"></label>
        </div></details>
      <button type="button" data-save class="primary">${existing ? 'Zapisz' : 'Dodaj do kolekcji'}</button>
      ${existing ? '<button type="button" data-del class="danger">Usuń z kolekcji</button>' : ''}
    </form>`;
    dlg.querySelectorAll('summary').forEach(x => x.onclick = () => { const d = x.parentElement; d.open ? open.delete(d.dataset.d) : open.add(d.dataset.d); });
  };
  const refreshValue = () => {
    const unit = unitValue(it, PRICES, state.mult, state.psa);
    dlg.querySelector('.top strong').textContent = zl(unit == null ? null : unit * it.qty);
  };
  const gradingHtml = raw => {
    const saved = state.psa[cardKey(it)] || {};
    const res = grading(raw, saved, state.fee, state.commission);
    if (!res) return '<p class="hint">Najpierw musi być znana cena karty bez oceny.</p>';
    const fx = cur === 'usd' ? PRICES.usd : 1;
    const words = { yes: ['good', 'Opłaca się, nawet przy PSA 9'], risky: ['mid', 'Ryzykowne: zarobisz tylko przy PSA 10'], no: ['bad', 'Nie opłaca się'] };
    const q = encodeURIComponent(`${code} ${card.en || ''}${it.lang === 'jp' ? ' japanese' : ''}`);
    return `<p>Bez oceny: <b>${zl(raw)}</b> · koszt oceny: <b>${zl(state.fee)}</b></p>
      <p>Zarobisz, jeśli po ocenie sprzedasz za więcej niż <b>${zl(res.breakEven)}</b>.</p>
      <div class="result">${res.verdict ? `<p class="verdict ${words[res.verdict][0]}">${words[res.verdict][1]}</p>` : '<p class="hint">Wpisz cenę PSA 10 (i najlepiej 9), a dostaniesz werdykt.</p>'}</div>
      <p><a href="https://www.pricecharting.com/search-products?type=prices&q=${q}" target="_blank" rel="noreferrer">Ceny PSA (PriceCharting)</a> ·
        <a href="https://www.ebay.com/sch/i.html?_nkw=${q}+PSA&LH_Sold=1&LH_Complete=1" target="_blank" rel="noreferrer">Sprzedane na eBay</a></p>
      ${PRICES.usd ? `<div class="seg"><button type="button" data-cur="pln" class="${cur === 'pln' ? 'on' : ''}">wpisuję w zł</button><button type="button" data-cur="usd" class="${cur === 'usd' ? 'on' : ''}">w dolarach</button></div>` : ''}
      <table>${res.rows.map(r => `<tr><td>PSA ${r.g}</td><td><input data-psa="${r.g}" type="number" min="0" step="0.01" inputmode="decimal" placeholder="cena" value="${r.price == null ? '' : +(r.price / fx).toFixed(2)}"></td>
        <td class="${r.gain > 0 ? 'good' : 'bad'}">${r.gain == null ? '' : (r.gain > 0 ? '+' : '') + zl(r.gain)}</td></tr>`).join('')}</table>
      <p class="hint">Zysk w porównaniu ze sprzedażą bez oceny, po prowizji ${state.commission}%. Nie ma gwarancji, jaką ocenę dostanie karta.</p>`;
  };
  dlg.onclick = e => {
    const b = e.target.closest('button');
    if (!b || b.value === 'x') return;
    const d = b.dataset;
    if (d.qty) { it.qty = Math.max(1, it.qty + Number(d.qty)); draw(); }
    else if (d.cur) { cur = d.cur; draw(); }
    else if (d.star) {
      star = d.star === 'true'; touched = true; found = false;
      const list = card.v[it.lang].map(v => v[0]).filter(x => hasStar(x) === star);
      // wśród pasujących wersji bierzemy tę najbardziej podobną do zdjęcia
      const best = scores?.filter(s => list.includes(s.suffix)).sort((a, b) => b.score - a.score)[0];
      it.suffix = !star && list.includes('') ? '' : best?.suffix ?? list[0]; it.cm = defaultOffer(offersFor(PRICES, code, it.lang), it.suffix); draw();
    }
    else if (d.lang) { star = null; scores = null; touched = true; found = false; it.lang = d.lang; it.suffix = card.v[d.lang][0][0]; it.cm = defaultOffer(offersFor(PRICES, code, d.lang), it.suffix); draw(); }
    else if (d.suffix != null) { touched = true; found = false; it.suffix = d.suffix; it.cm = defaultOffer(offersFor(PRICES, code, it.lang), d.suffix); draw(); }
    else if ('save' in d) {
      it.qty = Math.max(1, Math.round(it.qty) || 1);
      if (existing) Object.assign(existing, it);
      else {
        const same = state.items.find(x => ['code', 'lang', 'suffix', 'cond', 'company', 'grade', 'cm', 'manual', 'paid'].every(k => x[k] === it[k]));
        if (same) same.qty += it.qty; else state.items.push({ ...it, key: Date.now().toString(36) + Math.random().toString(36).slice(2, 6) });
      }
      save(); dlg.close(); refresh();
    } else if ('del' in d && confirm('Usunąć tę kartę z kolekcji?')) {
      state.items = state.items.filter(x => x !== existing); save(); dlg.close(); refresh();
    }
  };
  dlg.onchange = e => {
    const { name, value } = e.target;
    const g = e.target.dataset.psa;
    if (g) {
      const k = cardKey(it), v = { ...state.psa[k] };
      if (value === '') delete v[g]; else v[g] = Number(value) * (cur === 'usd' ? PRICES.usd : 1);
      state.psa[k] = v; save(); refresh();
      // podmieniamy tylko wyniki, żeby nie zamykać klawiatury
      const tmp = document.createElement('div');
      const offer = offersFor(PRICES, code, it.lang).find(o => o.id === it.cm);
      tmp.innerHTML = gradingHtml(offer?.p != null && PRICES.rate ? offer.p * PRICES.rate : null);
      const fresh = tmp.querySelectorAll('tr td:last-child');
      dlg.querySelectorAll('[data-d=grade] tr td:last-child').forEach((td, i) => { td.className = fresh[i].className; td.textContent = fresh[i].textContent; });
      dlg.querySelector('[data-d=grade] .result').innerHTML = tmp.querySelector('.result').innerHTML;
      return refreshValue();
    }
    else if (name === 'cm') {
      touched = true; found = false; it.cm = Number(value);
      const picked = offersFor(PRICES, code, it.lang).find(o => o.id === it.cm);
      if (picked?.s !== undefined && card.v[it.lang].some(v => v[0] === picked.s)) it.suffix = picked.s;
    }
    else if (name === 'paid' || name === 'manual') it[name] = value === '' ? null : Number(value);
    else it[name] = value;
    if (['paid', 'manual', 'grade'].includes(name)) return refreshValue();
    draw();
  };
  draw();
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
  // ze zdjęcia próbujemy rozpoznać, która to wersja (alt art itp.)
  if (shot && !existing && card.v[it.lang].length > 1) recognise(shot, code, it.lang, card.v[it.lang]).then(result => {
    scores = result;
    const suffix = result && bestVersion(result);
    if (suffix == null || touched || !dlg.open) return;
    it.suffix = suffix; it.cm = defaultOffer(offersFor(PRICES, code, it.lang), suffix); found = true; draw();
  });
}

/* ---------- rozpoznawanie wersji po obrazku ---------- */
const SW = 24, SH = 34;
function signature(source, x, y, w, h) {
  const c = document.createElement('canvas');
  c.width = SW; c.height = SH;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, x + w * 0.06, y + h * 0.06, w * 0.88, h * 0.7, 0, 0, SW, SH); // sama grafika, bez ramki i opisu
  return normalise(g.getImageData(0, 0, SW, SH).data);
}
const loadImage = src => new Promise((resolve, reject) => {
  const i = new Image();
  i.crossOrigin = 'anonymous'; i.referrerPolicy = 'no-referrer';
  i.onload = () => resolve(i); i.onerror = reject; i.src = src;
});
async function recognise(shot, code, lang, variants) {
  // kilka przesunięć i skal, bo karta rzadko leży idealnie w ramce
  const views = [];
  for (const s of [0.86, 0.93, 1, 1.08]) for (const dx of [-0.05, 0, 0.05]) for (const dy of [-0.05, 0, 0.05]) {
    const w = shot.width * s, h = shot.height * s;
    views.push(signature(shot, (shot.width - w) / 2 + dx * shot.width, (shot.height - h) / 2 + dy * shot.height, w, h));
  }
  const scores = await Promise.all(variants.map(async ([suffix]) => {
    try {
      const i = await loadImage(imgUrl(code, lang, suffix) + '&cmp=1');
      const ref = signature(i, 0, 0, i.width, i.height);
      return { suffix, score: Math.max(...views.map(v => similarity(v, ref))) };
    } catch { return { suffix, score: -1 }; }
  }));
  return scores.every(s => s.score >= -0.5) ? scores : null;
}
function snap(source, x, y, w, h) {
  const c = document.createElement('canvas');
  c.width = 300; c.height = 419;
  c.getContext('2d').drawImage(source, x, y, w, h, 0, 0, 300, 419);
  return c;
}

// nie przerysowujemy ekranu skanera, bo zgubiłby obraz z aparatu
const refresh = () => { if (tab !== 'scan') render(); };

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
// Obszary, w których szukamy numeru (ułamki ramki): od dokładnego rogu po cały dół karty,
// więc karta nie musi idealnie leżeć w ramce.
const AREAS = [[0.45, 0.86, 0.55, 0.14], [0.35, 0.78, 0.7, 0.2], [0, 0.72, 1.05, 0.34]];
function crop(source, x, y, w, h, [ax, ay, aw, ah], mode) {
  const c = document.createElement('canvas');
  c.width = aw > 0.9 ? 1400 : 1000;
  c.height = Math.round(c.width * (h * ah) / (w * aw));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, x + w * ax, y + h * ay, w * aw, h * ah, 0, 0, c.width, c.height);
  const data = g.getImageData(0, 0, c.width, c.height), p = data.data;
  let lo = 255, hi = 0, sum = 0;
  for (let i = 0; i < p.length; i += 4) {
    const v = p[i] = 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2];
    sum += v; if (v < lo) lo = v; if (v > hi) hi = v;
  }
  const mean = sum / (p.length / 4), span = Math.max(1, hi - lo);
  for (let i = 0; i < p.length; i += 4) {
    let v = (p[i] - lo) * 255 / span;
    if (mode === 1) v = p[i] > mean ? 255 : 0;
    if (mode === 2) v = p[i] > 170 ? 0 : 255; // biały druk na ciemnym tle
    p[i] = p[i + 1] = p[i + 2] = v;
  }
  g.putImageData(data, 0, 0);
  return c;
}
const PASSES = AREAS.flatMap(a => [0, 1, 2].map(m => [a, m]));
async function readCode(source, x, y, w, h, passes = PASSES) {
  const ocr = await getWorker();
  for (const [area, mode] of passes) {
    const { data } = await ocr.recognize(crop(source, x, y, w, h, area, mode));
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
    status('Brak dostępu do aparatu. Zrób zdjęcie albo użyj „Szukaj”.');
    return;
  }
  const video = $('#video');
  if (!video || tab !== 'scan') return stopCamera();
  // ciągła ostrość i lekkie zbliżenie, żeby nie trzeba było podchodzić zbyt blisko (jeśli telefon to obsługuje)
  const track = stream.getVideoTracks()[0], caps = track.getCapabilities?.() || {};
  const wanted = {};
  if (caps.focusMode?.includes('continuous')) wanted.focusMode = 'continuous';
  if (caps.zoom?.max >= 1.5) wanted.zoom = 1.5;
  if (Object.keys(wanted).length) await track.applyConstraints({ advanced: [wanted] }).catch(() => {});
  video.srcObject = stream;
  await video.play().catch(() => {});
  $('#cam').classList.add('live');
  if (caps.torch) $('#torch').hidden = false;
  scanLoop();
}
async function scanLoop() {
  if (scanning) return;
  scanning = true;
  try {
    status('Ładuję czytnik…');
    await getWorker();
    let last = null, lastAt = 0, turn = 0;
    while (stream && tab === 'scan') {
      const video = $('#video');
      if ($('#sheet').open || !video?.videoWidth || document.hidden) { await new Promise(r => setTimeout(r, 400)); continue; }
      status(turn > 6 ? 'Szukam… odsuń lekko telefon i unikaj odblasków' : 'Umieść kartę w ramce');
      // przeliczenie ramki z ekranu na piksele obrazu (object-fit: cover)
      const box = video.getBoundingClientRect(), frame = $('#frame').getBoundingClientRect();
      const k = Math.max(box.width / video.videoWidth, box.height / video.videoHeight);
      const ox = (box.width - video.videoWidth * k) / 2, oy = (box.height - video.videoHeight * k) / 2;
      const passes = [0, 1, 2].map(i => PASSES[(turn * 3 + i) % PASSES.length]);
      turn++;
      const area = [(frame.left - box.left - ox) / k, (frame.top - box.top - oy) / k, frame.width / k, frame.height / k];
      const shot = snap(video, ...area);
      const code = await readCode(video, ...area, passes);
      if (code && stream && !$('#sheet').open && (code !== last || Date.now() - lastAt > 4000)) {
        navigator.vibrate?.(60);
        openCard(code, state.lang, undefined, undefined, shot);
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
      if (code) { status(''); return openCard(code, state.lang, undefined, undefined, snap(bmp, (bmp.width - w) / 2, (bmp.height - h) / 2, w, h)); }
    }
    status('Nie odczytałem numeru. Spróbuj bliżej i bez odblasków albo użyj „Szukaj”.');
  } catch (err) { status('Nie udało się odczytać zdjęcia: ' + err.message); }
}

/* ---------- widoki ---------- */
let limit = 40, setName = '', reprints = false;
function setView() {
  const { rows: all, otherLang } = setPulls(DB, PRICES, state.lang, setName);
  // groszówki pomijamy; numery pozycji (data-pull) zostają zgodne, bo lista jest posortowana od najdroższej
  const rows = all.map((r, i) => ({ ...r, i })).filter(r => r.p != null && r.p * PRICES.rate >= state.minPrice && (reprints || !isReprint(setName, r.code)))
    .sort((a, b) => b.p - a.p);
  if (all.length && !rows.length) return `<p class="hint">Nic w ${esc(setName)} nie kosztuje co najmniej ${zl(state.minPrice)}.</p>`;
  if (!rows.length) return '<p class="hint">Cardmarket nie ma jeszcze cen dla tego dodatku.</p>';
  const owned = new Set(state.items.filter(i => i.lang === state.lang).map(i => i.cm));
  return `${otherLang ? '<p class="warn">Brak osobnych cen dla tego języka, pokazuję ceny drugiej wersji.</p>' : ''}
    <p class="hint">Ranking wg wartości · ${rows.length} kart od ${state.minPrice} zł</p>
    <button class="btn" data-reprints>${reprints ? 'Ukryj karty z innych dodatków' : 'Pokaż też przedruki z innych dodatków'}</button>` +
    rows.slice(0, limit).map((r, n) => `<button class="row rank r${n + 1}" data-pull="${r.i}"><i>${n + 1}</i>${img(r.code, state.lang, r.suffix)}
      <span><b>${esc(nameOf(r.code, state.lang))}</b><small>${r.code}${isReprint(setName, r.code) ? ' · przedruk z ' + r.code.split('-')[0] : ''}${r.source ? ' · cena TCGplayer' : ''}${r.v ? ' · V.' + r.v : ''}${r.sure ? '' : ' · wersja niepewna'}${owned.has(r.id) ? ' · ✓ masz' : ''}</small></span>
      <em>${zl(r.p * PRICES.rate)}</em></button>`).join('') +
    (rows.length > limit ? '<button class="btn" data-more>Pokaż więcej</button>' : '') +
    '<p class="hint">To ceny, a nie szanse na wylosowanie.</p>';
}
const results = () => !query.trim() && setName ? setView() : searchResults();
function searchResults() {
  const hits = searchCards(DB, query);
  if (!hits.length) return `<p class="hint">${query.trim().length < 2 ? 'Wpisz numer, nazwę postaci albo dodatek, np. „luffy op05”.' : 'Nic nie znaleziono. Wpisz nazwę po angielsku albo sam numer.'}</p>`;
  return `<p class="hint">Znaleziono: ${hits.length}</p>` + hits.slice(0, limit).map(code => {
    const c = DB.cards[code], l = c.v[state.lang] ? state.lang : Object.keys(c.v)[0];
    const r = priceRange(offersFor(PRICES, code, l), PRICES.rate);
    return `<button class="row" data-code="${code}">${img(code, l, c.v[l][0][0])}<span><b>${esc(c[l])}</b><small>${code} · wersji: ${c.v[l].length}</small></span>
      <em>${!r ? 'brak ceny' : r[0] === r[1] ? zl(r[0]) : 'od ' + zl(r[0])}</em></button>`;
  }).join('') + (hits.length > limit ? '<button class="btn" data-more>Pokaż więcej</button>' : '');
}
const RANGES = [[7, '7 dni'], [30, '1 mies.'], [90, '3 mies.'], [365, '1 rok'], [0, 'Wszystko']];
let range = 30;
const since = days => days ? new Date(Date.now() - days * 864e5).toLocaleDateString('sv') : '';
function chart(value) {
  let h = state.history.filter(p => p.d >= since(range));
  if (!h.length) h = [{ d: today(), v: value }];
  if (h.length === 1) h = [h[0], h[0]];
  const t = h.map(p => Date.parse(p.d)), max = Math.max(...h.map(p => p.v), 1), W = 340, H = 120, span = t.at(-1) - t[0];
  const x = i => span ? 2 + (W - 10) * (t[i] - t[0]) / span : 2 + (W - 10) * i;
  const y = v => H - 6 - (H - 22) * v / max;
  let line = `M${x(0)} ${y(h[0].v)}`;
  for (let i = 1; i < h.length; i++) { const m = (x(i - 1) + x(i)) / 2; line += ` C${m} ${y(h[i - 1].v)} ${m} ${y(h[i].v)} ${x(i)} ${y(h[i].v)}`; }
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Wartość kolekcji w czasie">
    <defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d8b44a" stop-opacity=".45"/><stop offset="1" stop-color="#d8b44a" stop-opacity="0"/></linearGradient></defs>
    <path class="area" d="${line} L${x(h.length - 1)} ${H} L${x(0)} ${H}Z"/><path class="line" d="${line}"/><circle cx="${x(h.length - 1)}" cy="${y(h.at(-1).v)}" r="4.5"/></svg>
    <div class="ranges">${RANGES.map(([d, n]) => `<button data-range="${d}" class="${d === range ? 'on' : ''}">${n}</button>`).join('')}</div>`;
}
const views = {
  collection: () => {
    const val = i => unitValue(i, PRICES, state.mult, state.psa);
    const t = totals(state.items, PRICES, state.mult, state.psa);
    const items = [...state.items].sort(sort === 'code' ? (a, b) => a.code.localeCompare(b.code) : (a, b) => (val(b) ?? -1) * b.qty - (val(a) ?? -1) * a.qty);
    const base = state.history.find(p => p.d >= since(30));
    const diff = base ? t.value - base.v : 0;
    return `<div class="hero"><small>✦ Moja kolekcja</small><strong>${zl(t.value)}</strong>
        <span class="badge ${diff < 0 ? 'down' : ''}">${diff < 0 ? '▼' : '▲'} ${diff > 0 ? '+' : ''}${zl(diff)}</span> <small>(ostatnie 30 dni)</small>
        ${t.unpriced || t.paid ? `<small class="extra">${t.unpriced ? `bez ceny: ${t.unpriced}` : ''}${t.unpriced && t.paid ? ' · ' : ''}${t.paid ? `zysk od zakupu: ${zl(t.profit)}` : ''}</small>` : ''}</div>
      ${chart(t.value)}
      <div class="head"><h3>Karty w kolekcji (${t.count})</h3><select id="sort"><option value="value">Najdroższe</option><option value="code" ${sort === 'code' ? 'selected' : ''}>Po numerze</option></select></div>
      ${items.length ? `<div class="tiles boxed">${items.map(i => `<button class="tile" data-key="${i.key}">${img(i.code, i.lang, i.suffix)}
          <span>${esc(nameOf(i.code, i.lang))}</span><b>${val(i) == null ? '—' : zl(val(i) * i.qty)}</b>
          <small>${i.code} ${LANG[i.lang]}${i.company ? ' · ' + esc(i.company + ' ' + i.grade) : ''}${i.qty > 1 ? ' · ×' + i.qty : ''}</small></button>`).join('')}</div>`
        : '<p class="hint">Pusto. Naciśnij „Skanuj” na dole.</p>'}`;
  },
  scan: () => `<div id="cam"><video id="video" playsinline muted></video><div id="frame"><i></i><i></i><i></i><i></i></div><button class="primary" data-start>Włącz aparat</button>
      <div class="seg pill">${['en', 'jp'].map(l => `<button data-scanlang="${l}" class="${state.lang === l ? 'on' : ''}">${l === 'en' ? 'Angielskie' : 'Japońskie'}</button>`).join('')}</div>
      <button id="torch" data-torch hidden aria-label="Latarka">⚡</button>
      <div class="under"><p id="status">Umieść kartę w ramce</p>
      <label class="link">Nie działa? Zrób zdjęcie<input id="photo" type="file" accept="image/*" capture="environment" hidden></label></div></div>`,
  search: () => `<h1>✦ ${setName && !query.trim() ? 'Najcenniejsze karty' : 'Szukaj kart'}</h1>
    <div class="seg small">${['en', 'jp'].map(l => `<button data-setlang="${l}" class="${state.lang === l ? 'on' : ''}">${l === 'en' ? 'Angielskie' : 'Japońskie'}</button>`).join('')}</div>
    <select id="set"><option value="">Zestaw: wybierz…</option>${listSets(DB, state.lang).map(l => `<option value="${esc(l)}" ${l === setName ? 'selected' : ''}>Zestaw: ${esc(l)}</option>`).join('')}</select>
    <input id="q" type="search" placeholder="Numer lub nazwa, np. luffy op05" value="${esc(query)}">
    <div id="results">${results()}</div>`,
  settings: () => `<h3>Grading</h3><div class="grid">
      <label>Koszt oceny 1 karty (zł)<input data-opt="fee" type="number" min="0" inputmode="decimal" value="${state.fee}"></label>
      <label>Prowizja przy sprzedaży (%)<input data-opt="commission" type="number" min="0" max="90" inputmode="decimal" value="${state.commission}"></label></div>
    <h3>Lista z dodatku</h3><div class="grid"><label>Pokazuj karty od (zł)<input data-opt="minPrice" type="number" min="0" inputmode="decimal" value="${state.minPrice}"></label></div>
    <p class="hint">229 zł to cena za kartę u jednego z polskich pośredników (wyslijdopsa.pl). Sprawdź aktualną i dolicz swoją przesyłkę.</p>
    <h3>Przelicznik za stan karty (%)</h3>
    <div class="grid">${CONDITIONS.map(c => `<label>${c}<input data-mult="${c}" type="number" min="0" max="200" inputmode="numeric" value="${state.mult[c]}"></label>`).join('')}</div>
    <h3>Kopia zapasowa</h3><p class="hint">Kolekcja jest zapisana tylko na tym telefonie.</p>
    <button class="btn" data-export>Zapisz kopię do pliku</button>
    <label class="btn">Wczytaj kopię<input id="import" type="file" accept="application/json,.json" hidden></label>
    <p class="hint">Ceny: trend Cardmarket${PRICES.date ? ' z ' + esc(PRICES.date.slice(0, 10)) : ''}, kurs NBP ${PRICES.rate ?? '—'} zł/EUR.</p>`,
};
function render() {
  if (tab !== 'scan') stopCamera();
  $('#main').innerHTML = (PRICES.rate ? '' : '<p class="warn">Ceny nie są jeszcze pobrane.</p>') + views[tab]();
  document.body.dataset.tab = tab;
  document.querySelectorAll('nav button, #gear').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
}

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || b.closest('#sheet')) return;
  const d = b.dataset;
  if (d.tab) { tab = d.tab; render(); if (tab === 'scan' && !stream) startCamera(); }
  else if (d.setlang) { state.lang = d.setlang; save(); render(); }
  else if (d.scanlang) { state.lang = d.scanlang; save(); stopCamera(); render(); startCamera(); }
  else if ('start' in d) startCamera();
  else if ('torch' in d) { const on = b.classList.toggle('on'); stream?.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }).catch(() => {}); }
  else if (d.range) { range = Number(d.range); render(); }
  else if ('more' in d) { limit += 40; $('#results').innerHTML = results(); }
  else if (d.pull) { const r = setPulls(DB, PRICES, state.lang, setName).rows[d.pull]; openCard(r.code, state.lang, undefined, { suffix: r.suffix, cm: r.id }); }
  else if ('reprints' in d) { reprints = !reprints; limit = 40; render(); }
  else if (d.code) openCard(d.code, state.lang);
  else if (d.key) { const i = state.items.find(x => x.key === d.key); openCard(i.code, i.lang, i); }
  else if ('export' in d) {
    const file = new File([JSON.stringify(state)], `kolekcja-${today()}.json`, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) navigator.share({ files: [file] }).catch(() => {});
    else { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name }); a.click(); }
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { query = e.target.value; limit = 40; $('#results').innerHTML = results(); }
});
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.closest('#sheet')) return;
  if (el.id === 'photo' && el.files[0]) { await fromPhoto(el.files[0]); el.value = ''; }
  else if (el.dataset.opt) { state[el.dataset.opt] = Math.max(0, Number(el.value) || 0); save(); }
  else if (el.id === 'sort') { sort = el.value; render(); }
  else if (el.id === 'set') { setName = el.value; query = ''; limit = 40; render(); }
  else if (el.dataset.mult) { state.mult[el.dataset.mult] = Math.max(0, Number(el.value) || 0); save(); }
  else if (el.id === 'import' && el.files[0]) {
    try {
      const data = JSON.parse(await el.files[0].text());
      if (!Array.isArray(data.items) || !data.items.every(i => DB.cards[i.code] && /^[a-z0-9]*$/i.test(i.key))) throw new Error();
      if (confirm('Zastąpić obecną kolekcję kopią z pliku?')) { Object.assign(state, data); save(); render(); }
    } catch { alert('To nie jest poprawna kopia kolekcji.'); }
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { stopCamera(); if (tab === 'scan') render(); } });

try {
  [DB, PRICES] = await Promise.all(['data/cards.json', 'data/prices.json'].map(u => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.json(); })));
  match = makeMatcher(Object.keys(DB.cards));
  const mapped = Object.values(PRICES.codes).some(list => list.some(o => o.s !== undefined));
  if (mapped && state.fixed !== 1) { repairItems(state.items, PRICES); state.fixed = 1; }
  save();
  render();
  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
} catch (err) {
  $('#main').innerHTML = `<p class="warn">Nie udało się wczytać danych (${esc(err.message)}). Sprawdź internet i otwórz ponownie.</p>`;
}
