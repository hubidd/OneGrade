// Ceny PSA z CardSight (https://cardsight.ai): prawdziwe sprzedaże ocenionych kart.
// Klucz użytkownika zostaje w telefonie. Wyniki trzymamy 7 dni, żeby oszczędzać darmowy limit.
const API = 'https://api.cardsight.ai/v1';
const CACHE = 'kolekcja-psa-v2';
const TTL = 7 * 864e5;

const read = () => { try { return JSON.parse(localStorage.getItem(CACHE)) || {}; } catch { return {}; } };
function remember(key, data) {
  const all = read();
  for (const k in all) if (Date.now() - all[k].t > TTL) delete all[k];
  all[key] = { t: Date.now(), data };
  try { localStorage.setItem(CACHE, JSON.stringify(all)); } catch { /* brak miejsca: trudno */ }
}
const recall = key => { const x = read()[key]; return x && Date.now() - x.t < TTL ? x.data : null; };

async function get(path, apiKey) {
  let res;
  try { res = await fetch(API + path, { headers: { 'X-API-Key': apiKey } }); }
  catch { throw new Error('Nie udało się połączyć z CardSight.'); }
  if (res.status === 401 || res.status === 403) throw new Error('CardSight nie przyjął klucza. Sprawdź go w Ustawieniach.');
  if (res.status === 429) throw new Error('Wyczerpany darmowy limit CardSight. Spróbuj później.');
  if (!res.ok) throw new Error(`CardSight zwrócił błąd ${res.status}.`);
  return res.json();
}

// Katalog CardSight nie ma większości kart One Piece, więc szukamy po tytułach zakończonych aukcji.
// Jaką wersję opisuje tytuł: manga, sp, alt (parallel) albo base.
export const kindOf = text => /manga/i.test(text) ? 'manga' : /\bSP\b|special (card|alt|parallel)/i.test(text) ? 'sp'
  : /alternate|\balt\b|alt[ .-]?art|parallel|\bAA\b/i.test(text) ? 'alt' : 'base';

// Ocena PSA z pola sprzedaży albo z tytułu.
function gradeOf(r) {
  if (r.grade?.company_name) return r.grade.company_name.toUpperCase() === 'PSA' ? Number(r.grade.grade_value) : null;
  const m = /\bPSA[\s-]*(?:GEM[\s-]*)?(?:MINT|MT|NM-MT|NM)?[\s-]*(10|9|8|7)(?![.\d])/i.exec(r.title || '');
  return m ? Number(m[1]) : null;
}
const median = list => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Mediana zakończonych aukcji (USD) dla PSA 7–10, tylko z tytułów o tym numerze, języku i wersji.
export function gradePrices(sales, code, lang, kind) {
  const [set, num] = code.split('-');
  const exact = new RegExp(`(?<![A-Z0-9])${set}[\\s-]?${num}(?!\\d)`, 'i');
  const found = {};
  for (const r of sales) {
    const title = r.title || '';
    const g = gradeOf(r);
    if (![7, 8, 9, 10].includes(g) || r.listing_type === 'fixed' || !exact.test(title)) continue;
    if (/japan|\bJPN?\b/i.test(title) !== (lang === 'jp') || kindOf(title) !== kind) continue;
    if (/\blot\b|\bset of\b|\bproxy\b|\bcustom\b/i.test(title)) continue;
    (found[g] ||= []).push(r.price);
  }
  return Object.fromEntries(Object.entries(found).map(([g, list]) => [g, { usd: median(list), n: list.length }]));
}

export async function findSales(code, apiKey) {
  const cached = recall(code);
  if (cached) return cached;
  const full = await get(`/pricing/search?q=${encodeURIComponent(code + ' PSA')}&listing_type=auction&limit=500`, apiKey);
  const sales = (full.results || []).map(r => ({ title: r.title, price: r.price, listing_type: r.listing_type,
    grade: r.grade && { company_name: r.grade.company_name, grade_value: r.grade.grade_value } }));
  if (sales.length) remember(code, sales);
  return sales;
}
