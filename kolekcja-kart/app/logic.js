// Czysta logika: rozpoznawanie numeru karty, dopasowanie ofert i wycena.
export const CONDITIONS = ['M', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'];
export const DEFAULT_MULT = { M: 100, NM: 100, EX: 80, GD: 65, LP: 50, PL: 35, PO: 20 };

const norm = s => s.toUpperCase().replace(/[^A-Z0-9]/g, '')
  .replace(/[OQD]/g, '0').replace(/[IL|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2');

export function makeMatcher(codes) {
  const list = codes.map(c => [norm(c), c]).sort((a, b) => b[0].length - a[0].length);
  return text => {
    for (const line of text.split('\n')) {
      const t = norm(line);
      const hit = list.find(([n]) => t.includes(n));
      if (hit) return hit[1];
    }
    return null;
  };
}

// Oferty Cardmarket dla numeru karty w danym języku.
export function offersFor(prices, code, lang) {
  return (prices.codes[code] || []).filter(o => {
    const e = prices.exp[o.e];
    return !e || (lang === 'jp' ? e.jp : !e.jp);
  });
}

// Automatyczny wybór tylko wtedy, gdy nie ma wątpliwości albo to wersja podstawowa.
export function defaultOffer(offers, suffix) {
  if (offers.length === 1) return offers[0].id;
  if (suffix) return null;
  const priced = offers.filter(o => o.p != null).sort((a, b) => a.p - b.p);
  return priced[0]?.id ?? null;
}

export function unitValue(item, prices, mult) {
  if (item.manual != null) return item.manual;
  const o = (prices.codes[item.code] || []).find(x => x.id === item.cm);
  if (!o || o.p == null || !prices.rate) return null;
  return o.p * prices.rate * (item.company ? 1 : (mult[item.cond] ?? 100) / 100);
}

export function totals(items, prices, mult) {
  let value = 0, count = 0, unpriced = 0, paid = 0, paidValue = 0;
  for (const it of items) {
    const u = unitValue(it, prices, mult);
    count += it.qty;
    if (u == null) { unpriced += it.qty; continue; }
    value += u * it.qty;
    if (it.paid != null) { paid += it.paid * it.qty; paidValue += u * it.qty; }
  }
  return { value, count, unpriced, paid, profit: paidValue - paid };
}
