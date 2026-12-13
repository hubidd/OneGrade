#!/usr/bin/env python3
"""Buduje app/data/cards.json (spis kart) i app/data/prices.json (ceny Cardmarket + kurs NBP).
Uzycie: build_data.py --records <katalog punk-records> [--cm-dir <katalog z plikami Cardmarket>] [--skip-prices]"""
import argparse, json, re, sys, urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "app" / "data"
CM = "https://downloads.s3.cardmarket.com/productCatalog/"
CM_FILES = {
    "singles": "productList/products_singles_18.json",
    "nonsingles": "productList/products_nonsingles_18.json",
    "prices": "priceGuide/price_guide_18.json",
}
NBP = "https://api.nbp.pl/api/exchangerates/rates/a/{}/?format=json"
CODE = re.compile(r"(?<![A-Z0-9])(?P<code>(?:OP|ST|EB|PRB)\d{2}-\d{3}|P-\d{3})(?!\d)")

def load(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))

def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "kolekcja-kart (prywatny uzytek)"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)

def build_cards(records):
    cards, packs = {}, {}
    for lang, folder in (("en", "english"), ("jp", "japanese")):
        for pid, p in load(records / folder / "packs.json").items():
            raw = p.get("raw_title", "")
            m = re.search(r"[\[【]([^\]】]+)[\]】]", raw)
            packs[pid] = (p.get("title_parts") or {}).get("label") or (m.group(1) if m else raw)
        for key, c in load(records / folder / "index" / "cards_by_id.json").items():
            code, _, suffix = key.partition("_")
            card = cards.setdefault(code, {"v": {}})
            if not suffix or lang not in card:
                card[lang] = c.get("name") or code
            card["v"].setdefault(lang, []).append([suffix, c.get("rarity") or "", c.get("pack_id") or ""])
    for card in cards.values():
        for variants in card["v"].values():
            variants.sort()
    return {"packs": packs, "cards": cards}

def build_prices(files, rate):
    guide = {g["idProduct"]: g for g in files["prices"]["priceGuides"]}
    exps = {}
    for p in files["nonsingles"]["products"]:
        e = exps.setdefault(str(p.get("idExpansion")), {"names": []})
        e["names"].append(p["name"])
    for e in exps.values():
        names = e.pop("names")
        e["jp"] = any(re.search(r"japanese|non-english", n, re.I) for n in names)
        short = min(names, key=len)
        e["n"] = re.sub(r"\s*(Booster Box|Booster Display|Booster|Display|Starter Deck)\s*$", "", short).strip()
    by_code, skipped = {}, 0
    for p in files["singles"]["products"]:
        m = CODE.search(p["name"])
        if not m:
            skipped += 1
            continue
        g = guide.get(p["idProduct"], {})
        price = next((g[k] for k in ("trend", "trend-foil", "avg30", "avg30-foil", "low", "low-foil") if g.get(k)), None)
        v = re.search(r"\(V\.(\d+)\)", p["name"])
        by_code.setdefault(m["code"], []).append(
            {"id": p["idProduct"], "e": str(p.get("idExpansion")), "v": int(v[1]) if v else 0, "p": price})
    for items in by_code.values():
        items.sort(key=lambda x: (x["e"], x["v"], x["id"]))
    return {"date": files["prices"].get("createdAt", ""), "rate": rate, "exp": exps, "codes": by_code}, skipped

def write(name, data):
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / name).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--records", type=Path, required=True)
    ap.add_argument("--cm-dir", type=Path)
    ap.add_argument("--skip-prices", action="store_true")
    a = ap.parse_args()
    cards = build_cards(a.records)
    write("cards.json", cards)
    print(f"Karty: {len(cards['cards'])} numerow")
    if a.skip_prices:
        write("prices.json", {"date": "", "rate": None, "exp": {}, "codes": {}})
        return
    files = {k: load(a.cm_dir / Path(v).name) if a.cm_dir else fetch(CM + v) for k, v in CM_FILES.items()}
    rate = None if a.cm_dir else fetch(NBP.format("eur"))["rates"][0]["mid"]
    usd = 3.7 if a.cm_dir else fetch(NBP.format("usd"))["rates"][0]["mid"]
    prices, skipped = build_prices(files, rate or 4.25)
    prices["usd"] = usd
    matched = sum(map(len, prices["codes"].values()))
    print(f"Cardmarket: {matched} produktow z numerem karty, {skipped} bez numeru; "
          f"{sum(e['jp'] for e in prices['exp'].values())} dodatkow japonskich; kurs EUR {prices['rate']}")
    if not matched:
        print("Przykladowe nazwy:", [p["name"] for p in files["singles"]["products"][:10]])
        sys.exit("BLAD: zadna nazwa z Cardmarket nie pasuje do numeru karty (zmienil sie format?)")
    write("prices.json", prices)

if __name__ == "__main__":
    main()
