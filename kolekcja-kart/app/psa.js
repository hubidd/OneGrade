// Ceny PSA z CardSight (https://cardsight.ai): prawdziwe sprzedaże ocenionych kart.
// Klucz użytkownika zostaje w telefonie. Wyniki trzymamy 7 dni, żeby oszczędzać darmowy limit.
const API = 'https://api.cardsight.ai/v1';
const CACHE = 'kolekcja-psa-v1';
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

// Możliwe wpisy w bazie CardSight dla numeru karty: każda karta i każda jej wersja równoległa.
export function versionsOf(cards, lang) {
  const jp = c => /japan/i.test(`${c.releaseName || ''} ${c.setName || ''}`);
  const same = cards.filter(c => jp(c) === (lang === 'jp'));
  return (same.length ? same : cards).flatMap(c => {
    const where = [c.releaseName, c.setName].filter(Boolean).join(' · ');
    const extra = `${c.name || ''} ${c.description || ''} ${c.setName || ''}`;
    return [{ id: `${c.id}|`, label: `zwykła · ${where}`, text: extra, parallel: false },
      ...(c.parallels || []).map(p => ({ id: `${c.id}|${p.id}`, label: `${p.name} · ${where}`, text: `${p.name} ${extra}`, parallel: true }))];
  });
}
const KINDS = [/manga/i, /\bSP\b/, /alternate|alt[ .-]?art|parallel/i];
// Wybiera wpis tylko wtedy, gdy pasuje dokładnie jeden. Inaczej użytkownik wskazuje sam.
export function pickVersion(options, alt, note) {
  if (options.length === 1) return options[0].id;
  if (!alt) {
    const base = options.filter(o => !o.parallel && !KINDS.some(k => k.test(o.text)));
    return base.length === 1 ? base[0].id : null;
  }
  const kind = KINDS.find(k => k.test(note || '')) || KINDS[2];
  const hit = options.filter(o => kind.test(o.text) && (kind !== KINDS[2] || !/manga|\bSP\b/i.test(o.text)));
  return hit.length === 1 ? hit[0].id : null;
}
const median = list => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// Mediana zakończonych aukcji (USD) dla PSA 7–10. Ofert „kup teraz” nie liczymy, bo to tylko ceny wywoławcze.
export function gradePrices(pricing, parallel) {
  const out = {};
  const psa = (pricing.graded || []).find(c => c.company_name?.toUpperCase() === 'PSA');
  for (const group of psa?.grades || []) {
    const g = Number(group.grade_value);
    const sales = (group.records || []).filter(r => r.listing_type !== 'fixed' && (r.parallel_id || '') === parallel);
    if ([7, 8, 9, 10].includes(g) && sales.length) out[g] = { usd: median(sales.map(r => r.price)), n: sales.length };
  }
  return out;
}

export async function findCards(code, name, apiKey) {
  const cached = recall('q:' + code);
  if (cached) return cached;
  let { cards } = await get(`/catalog/cards?take=100&number=${encodeURIComponent(code)}`, apiKey);
  if (!cards?.length) {
    // niektóre bazy zapisują sam numer (np. „118”), wtedy zawężamy nazwą postaci
    const short = code.split('-')[1];
    ({ cards } = await get(`/catalog/cards?take=100&number=${short}&name=${encodeURIComponent(name)}`, apiKey));
    cards = (cards || []).filter(c => /one piece/i.test(`${c.releaseName} ${c.setName}`));
  }
  if (cards.length) remember('q:' + code, cards);
  return cards;
}
export async function loadPricing(cardId, apiKey) {
  const cached = recall('p:' + cardId);
  if (cached) return cached;
  const full = await get(`/pricing/${encodeURIComponent(cardId)}?period=1y`, apiKey);
  const slim = { graded: (full.graded || []).filter(c => c.company_name?.toUpperCase() === 'PSA').map(c => ({ company_name: c.company_name,
    grades: c.grades.map(g => ({ grade_value: g.grade_value, records: g.records.map(r => ({ price: r.price, listing_type: r.listing_type, parallel_id: r.parallel_id })) })) })) };
  remember('p:' + cardId, slim);
  return slim;
}
