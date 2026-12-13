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

// Automatyczny wybór tylko wtedy, gdy nie ma wątpliwości albo to wersja podstawowa.
export function defaultOffer(offers, suffix) {
  if (offers.length === 1) return offers[0].id;
  if (suffix) return null;
  const priced = offers.filter(o => o.p != null).sort((a, b) => a.p - b.p);
  return priced[0]?.id ?? null;
}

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
  if (!o || o.p == null || !prices.rate) return null;
  return o.p * prices.rate * (item.company ? 1 : (mult[item.cond] ?? 100) / 100);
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
  const matching = Object.entries(byExp).filter(([, items]) => {
    const codes = [...new Set(items.map(i => i.code))], common = codes.filter(c => inSet.has(c)).length;
    return common / codes.length >= 0.6 && common / inSet.size >= 0.3;
  });
  const own = matching.filter(([e]) => !prices.exp[e] || prices.exp[e].jp === (lang === 'jp'));
  const items = (own.length ? own : matching).flatMap(([, list]) => list);
  const rows = items.map(o => {
    // Obrazek wersji da się dopasować tylko, gdy po obu stronach jest tyle samo wersji (V.1, V.2…).
    const variants = (db.cards[o.code]?.v[lang] || []).filter(v => db.packs[v[2]] === label);
    const same = items.filter(x => x.code === o.code && x.e === o.e).sort((a, b) => a.v - b.v || a.id - b.id);
    const sure = variants.length === same.length;
    const suffix = sure ? variants[same.findIndex(x => x.id === o.id)][0] : (variants[0] || db.cards[o.code]?.v[lang]?.[0] || [''])[0];
    return { code: o.code, id: o.id, v: o.v, p: o.p, suffix, sure: sure || same.length === 1 && !o.v };
  }).filter(r => db.cards[r.code]);
  return { rows: rows.sort((a, b) => (b.p ?? -1) - (a.p ?? -1)), otherLang: !own.length && matching.length > 0 };
}
