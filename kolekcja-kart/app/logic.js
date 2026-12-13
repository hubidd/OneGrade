// Czysta logika: rozpoznawanie numeru karty, dopasowanie ofert i wycena.
export const CONDITIONS = ['M', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'];
export const DEFAULT_MULT = { M: 100, NM: 100, EX: 80, GD: 65, LP: 50, PL: 35, PO: 20 };

const norm = s => s.toUpperCase().replace(/[^A-Z0-9]/g, '')
  .replace(/[OQD]/g, '0').replace(/[IL|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2');

export function makeMatcher(codes) {
  const known = new Set(codes);
  const list = codes.filter(c => !c.startsWith('P-')).map(c => [norm(c), c]).sort((a, b) => b[0].length - a[0].length);
  return text => {
    for (const line of text.split('\n')) {
      const t = norm(line);
      const hit = list.find(([n]) => t.includes(n));
      if (hit) return hit[1];
      // Promki (P-001) są krótkie i łatwo je "znaleźć" w środku OP01-..., więc muszą stać osobno i mieć myślnik.
      const promo = line.toUpperCase().match(/(?<![A-Z0-9])P\s?-\s?([0-9O]{3})(?![0-9])/);
      const code = promo && 'P-' + promo[1].replace(/O/g, '0');
      if (code && known.has(code)) return code;
    }
    return null;
  };
}

// Dodatki dostępne w danym języku oraz karty z wybranego dodatku.
export function listSets(db, lang) {
  const labels = new Set();
  for (const c of Object.values(db.cards)) for (const v of c.v[lang] || []) {
    const l = db.packs[v[2]];
    if (/^(OP|ST|EB|PRB)/.test(l || '')) labels.add(l);
  }
  const order = l => ['OP', 'EB', 'PRB', 'ST'].findIndex(p => l.startsWith(p));
  return [...labels].sort((a, b) => order(a) - order(b) || a.replace('-', '').localeCompare(b.replace('-', ''), 'en', { numeric: true }));
}
export function cardsInSet(db, lang, label) {
  return Object.entries(db.cards).flatMap(([code, c]) => {
    const variants = (c.v[lang] || []).filter(v => db.packs[v[2]] === label);
    return variants.length ? [{ code, suffix: variants[0][0], versions: variants.length }] : [];
  }).sort((a, b) => a.code.localeCompare(b.code));
}

// Oferty Cardmarket dla numeru karty w danym języku.
export function offersFor(prices, code, lang) {
  const all = prices.codes[code] || [];
  const own = all.filter(o => {
    const e = prices.exp[o.e];
    return !e || (lang === 'jp' ? e.jp : !e.jp);
  });
  // lepiej pokazać wszystkie pozycje do wyboru niż żadnej, gdy język dodatku jest źle rozpoznany
  return own.length ? own : all;
}
export const isFallback = (prices, code, lang) => {
  const list = offersFor(prices, code, lang);
  return list.length > 0 && list.every(o => prices.exp[o.e] && prices.exp[o.e].jp !== (lang === 'jp'));
};

export function priceRange(offers, rate) {
  const p = offers.map(o => o.p).filter(x => x != null);
  return p.length && rate ? [Math.min(...p) * rate, Math.max(...p) * rate] : null;
}

const plain = s => (s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
// Każde słowo z zapytania musi pasować do numeru, nazwy albo dodatku; kropki i myślniki nie mają znaczenia.
export function searchCards(db, query) {
  const words = query.trim().split(/\s+/).map(plain).filter(Boolean);
  if (words.join('').length < 2) return [];
  return Object.entries(db.cards).filter(([code, c]) => {
    const packs = Object.values(c.v).flat().map(v => db.packs[v[2]]);
    const hay = [code, c.en, c.jp, ...packs].map(plain).join(' ');
    return words.every(w => hay.includes(w));
  }).map(([code]) => code).sort((a, b) => (plain(b) === words.join('')) - (plain(a) === words.join('')) || a.localeCompare(b));
}

// Wybór oferty dla konkretnej wersji karty (o.s = wersja, o.g = dopasowanie przypuszczalne).
export function defaultOffer(offers, suffix) {
  const exact = offers.filter(o => o.s === suffix).sort((a, b) => (a.g || 0) - (b.g || 0) || a.id - b.id);
  if (exact.length) return exact[0].id;
  const free = offers.filter(o => o.s === undefined);
  if (offers.length === 1 && free.length === 1) return free[0].id;
  if (suffix) return null;
  return free.filter(o => o.p != null).sort((a, b) => a.p - b.p)[0]?.id ?? null;
}

// Poprawia karty zapisane wcześniej: pewne dopasowanie wersji zastępuje starą, zgadniętą ofertę.
export function repairItems(items, prices) {
  for (const it of items) {
    if (it.tp) continue;
    const offers = offersFor(prices, it.code, it.lang);
    const sure = offers.find(o => o.s === it.suffix && !o.g);
    if (sure) it.cm = sure.id;
    else if (it.cm == null || !(prices.codes[it.code] || []).some(o => o.id === it.cm)) it.cm = defaultOffer(offers, it.suffix);
  }
}

// Podobieństwo dwóch obrazków (1 = identyczne), na wektorach po normalizacji.
export function normalise(rgba) {
  const out = [];
  for (let ch = 0; ch < 3; ch++) {
    const v = [];
    for (let i = ch; i < rgba.length; i += 4) v.push(rgba[i]);
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    const len = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0)) || 1;
    out.push(...v.map(x => (x - mean) / len / Math.sqrt(3)));
  }
  return out;
}
export const similarity = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
// Wskazuje wersję tylko wtedy, gdy wyraźnie wygrywa z pozostałymi.
export function bestVersion(scores) {
  const [first, second] = [...scores].sort((a, b) => b.score - a.score);
  return first && first.score > 0.45 && (!second || first.score - second.score > 0.06) ? first.suffix : null;
}

// Cena z TCGplayer (USD) w złotówkach; tylko dla kart angielskich.
export function tcgPrice(prices, code, lang, suffix) {
  const usd = lang === 'en' ? prices.tcg?.[suffix ? `${code}_${suffix}` : code] : null;
  return usd != null && prices.usd ? usd * prices.usd : null;
}
export function shopPrice(prices, tp) {
  for (const g of prices.shop || []) { const c = g.cards.find(c => c[0] === tp); if (c) return prices.usd ? c[4] * prices.usd : null; }
  return null;
}
// Cena karty bez oceny (zł). Przypuszczalne dopasowanie z Cardmarket przegrywa z pewnym z TCGplayer.
export function rawPrice(prices, offer, item) {
  const usa = item.tp ? shopPrice(prices, item.tp) : tcgPrice(prices, item.code, item.lang, item.suffix);
  const cm = offer?.p != null && prices.rate ? offer.p * prices.rate : null;
  return cm != null && !(offer.g && !item.picked && usa != null) ? cm : usa;
}
export const hasStar = suffix => /^p/.test(suffix || '');

export const GRADES = [10, 9, 8, 7];
export const cardKey = i => `${i.code}|${i.lang}|${i.suffix || ''}`;

// Czy grading się opłaca: porównanie sprzedaży karty ocenionej i nieocenionej (kwoty w zł).
export function grading(raw, graded, fee, commission) {
  const k = 1 - commission / 100;
  if (raw == null || k <= 0) return null;
  const rows = GRADES.map(g => ({ g, price: graded[g] ?? null, gain: graded[g] == null ? null : (graded[g] - raw) * k - fee }));
  const gain = g => rows.find(r => r.g === g).gain;
  let verdict = null;
  if (gain(10) != null) verdict = gain(10) <= 0 ? 'no' : gain(9) > 0 ? 'yes' : 'risky';
  return { breakEven: raw + fee / k, rows, verdict };
}

export function unitValue(item, prices, mult, psa = {}) {
  if (item.manual != null) return item.manual;
  if (item.company === 'PSA') {
    const v = psa[cardKey(item)]?.[Number(item.grade)];
    if (v != null) return v;
  }
  const o = (prices.codes[item.code] || []).find(x => x.id === item.cm);
  const base = rawPrice(prices, o, item);
  return base == null ? null : base * (item.company ? 1 : (mult[item.cond] ?? 100) / 100);
}

export function totals(items, prices, mult, psa = {}) {
  let value = 0, count = 0, unpriced = 0, paid = 0, paidValue = 0;
  for (const it of items) {
    const u = unitValue(it, prices, mult, psa);
    count += it.qty;
    if (u == null) { unpriced += it.qty; continue; }
    value += u * it.qty;
    if (it.paid != null) { paid += it.paid * it.qty; paidValue += u * it.qty; }
  }
  return { value, count, unpriced, paid, profit: paidValue - paid };
}

// Wszystko, co Cardmarket sprzedaje w dodatku (każda wersja osobno), od najdroższych.
export function setPulls(db, prices, lang, label) {
  const inSet = new Set(cardsInSet(db, lang, label).map(c => c.code));
  const byExp = {};
  for (const [code, offers] of Object.entries(prices.codes))
    for (const o of offers) (byExp[o.e] ||= []).push({ ...o, code });
  // Dodatek Cardmarket należy do zestawu, gdy większość jego kart jest z tego zestawu i pokrywa sporą jego część.
  const want = label.replace(/-/g, '');
  const matching = Object.entries(byExp).filter(([e, items]) => {
    const set = prices.exp[e]?.set;
    if (set) return want.includes(set.replace(/-/g, ''));
    // Dodatek spoza spisu: należy do zestawu, gdy większość jego kart jest z tego zestawu.
    const codes = [...new Set(items.map(i => i.code))], common = codes.filter(c => inSet.has(c)).length;
    return common / codes.length >= 0.6 && common / inSet.size >= 0.3;
  });
  const own = matching.filter(([e]) => !prices.exp[e] || prices.exp[e].jp === (lang === 'jp'));
  const items = (own.length ? own : matching).flatMap(([, list]) => list);
  const rows = items.map(o => ({
    code: o.code, id: o.id, v: o.v, p: o.p,
    suffix: o.s ?? (db.cards[o.code]?.v[lang]?.[0] || [''])[0],
    sure: o.s !== undefined && !o.g,
  })).filter(r => db.cards[r.code]);
  // Wersje, których Cardmarket nie ma albo nie wycenia, uzupełniamy cenami z TCGplayer.
  for (const { code } of cardsInSet(db, lang, label)) {
    for (const [suffix, , pack] of db.cards[code].v[lang]) {
      const zl = tcgPrice(prices, code, lang, suffix);
      if (db.packs[pack] !== label || zl == null || !prices.rate) continue;
      const have = rows.find(r => r.code === code && r.suffix === suffix);
      const extra = { p: zl / prices.rate, source: 'TCGplayer' };
      if (!have) rows.push({ code, id: null, v: 0, suffix, sure: true, ...extra });
      else if (have.p == null) Object.assign(have, extra);
    }
  }
  return { rows: rows.sort((a, b) => (b.p ?? -1) - (a.p ?? -1)), otherLang: !own.length && matching.length > 0 };
}

export const isReprint = (label, code) => !label.replace(/-/g, '').includes(code.split('-')[0]);

// Angielski ranking: każda pozycja to jeden produkt TCGplayer, więc zdjęcie i cena zawsze do siebie pasują.
// Cenę z Cardmarket bierzemy tylko wtedy, gdy dopasowanie do tej wersji jest pewne.
export function shopPulls(db, prices, label) {
  if (!prices.usd || !prices.rate) return [];
  const flat = s => s.replace(/-/g, '').toUpperCase();
  const want = flat(label);
  const own = new Set(cardsInSet(db, 'en', label).map(c => c.code));
  let groups = (prices.shop || []).filter(g => g.abbr.length >= 3 && want.includes(flat(g.abbr)));
  if (!groups.length) groups = (prices.shop || []).filter(g => {
    const hit = new Set(g.cards.map(c => c[1]).filter(c => own.has(c))).size;
    return hit >= 0.6 * new Set(g.cards.map(c => c[1])).size && hit >= 0.3 * own.size;
  });
  return groups.flatMap(g => g.cards).filter(c => db.cards[c[1]]).map(([tp, code, suffix, note, usd]) => {
    const sure = suffix == null ? [] : (prices.codes[code] || []).filter(o => o.s === suffix && !o.g && o.p != null && !prices.exp[o.e]?.jp);
    const cm = sure.length === 1 ? sure[0] : null;
    return { tp, code, suffix, note, cm: cm?.id ?? null, zl: cm ? cm.p * prices.rate : usd * prices.usd, source: cm ? 'Cardmarket' : 'TCGplayer' };
  }).sort((a, b) => b.zl - a.zl);
}
