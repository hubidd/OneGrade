#!/usr/bin/env python3
"""Buduje app/data/cards.json (spis kart) i app/data/prices.json (ceny Cardmarket + kurs NBP).
Uzycie: build_data.py --records <katalog punk-records> [--cm-dir <katalog z plikami Cardmarket>] [--skip-prices]"""
import argparse, json, re, subprocess, sys, tempfile, time, urllib.request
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
    req = urllib.request.Request(url, headers={"User-Agent": "KolekcjaKart/1.0"})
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

# Zbiory, które mówią, który produkt Cardmarket to która wersja karty (jak w nazwie obrazka: _p1, _r1).
OPJSON = "https://github.com/ArthurG-data/opjson.git"            # dane na licencji CC BY 4.0, angielskie i japońskie
HARBOR = "https://raw.githubusercontent.com/mattin89/tcg-harbor/main/src/data/generated/onepiece-market-v10.json"  # dopasowane po obrazkach, angielskie

def load_maps(opjson_dir=None, harbor_file=None):
    exact, exps, tcg = {}, {}, {}
    try:
        if not opjson_dir:
            opjson_dir = Path(tempfile.mkdtemp()) / "opjson"
            subprocess.run(["git", "clone", "-q", "--depth", "1", OPJSON, str(opjson_dir)], check=True)
        for e, info in load(opjson_dir / "mappings" / "cardmarket_expansions.json")["expansions"].items():
            exps[str(e)] = {"set": info.get("set"), "jp": info.get("language") == "ja", "n": info.get("name")}
        for f in (opjson_dir / "data" / "cards").glob("*.json"):
            for card in load(f)["cards"]:
                for p in card["printings"]:
                    pid = (p.get("identifiers") or {}).get("cardmarketProductId")
                    key, _, lang = p["id"].partition("~")
                    code, _, suffix = key.partition("_")
                    shop = (p.get("identifiers") or {}).get("tcgplayerProductIds")
                    if shop and lang == "" and code == card["number"]:
                        tcg[key] = shop[0]
                    if pid and code == card["number"] and lang in ("", "ja"):
                        exact[pid] = (code, suffix)
    except Exception as err:
        print("UWAGA: nie udało się wczytać opjson:", err)
    try:
        data = load(harbor_file) if harbor_file else fetch(HARBOR)
        for a in data["assets"]:
            pid, number, printing = a.get("cardmarketProductId"), a.get("number"), str(a.get("sourcePrintingId") or "")
            if a.get("kind") == "card" and pid and number and re.fullmatch(re.escape(number) + r"(_[pr]\d+)?", printing):
                exact[pid] = (number, printing.partition("_")[2])   # pewniejsze, bo sprawdzone po obrazku
                if a.get("tcgplayerProductId"):
                    tcg[printing] = a["tcgplayerProductId"]
    except Exception as err:
        print("UWAGA: nie udało się wczytać tcg-harbor:", err)
    return exact, exps, tcg

# Drugie źródło cen: TCGplayer (rynek USA, tylko karty angielskie) przez darmową kopię tcgcsv.com.
TCGCSV = "https://tcgcsv.com/tcgplayer/68/"

def tcgplayer_prices(products):
    """Zwraca (ceny wersji, lista dodatków). Lista ma zdjęcie i cenę z tego samego produktu, więc nic nie zgadujemy."""
    by_id = {pid: key for key, pid in products.items()}
    prices, shop = {}, []
    try:
        for group in fetch(TCGCSV + "groups")["results"]:
            gid = group["groupId"]
            time.sleep(0.15)
            found = {}
            for row in fetch(f"{TCGCSV}{gid}/prices")["results"]:
                if row.get("marketPrice"):
                    found.setdefault(row["productId"], row["marketPrice"])
            prices.update({by_id[pid]: usd for pid, usd in found.items() if pid in by_id})
            try:
                time.sleep(0.15)
                cards = []
                for item in fetch(f"{TCGCSV}{gid}/products")["results"]:
                    extra = {d["name"]: d["value"] for d in item.get("extendedData", [])}
                    code = CODE.search(str(extra.get("Number", "")))
                    pid = item["productId"]
                    if not code or pid not in found:
                        continue
                    key = by_id.get(pid, "")
                    suffix = key.partition("_")[2] if key.split("_")[0] == code["code"] else None
                    notes = [n for n in re.findall(r"\(([^()]*)\)", item["name"]) if not CODE.search(n) and not n.isdigit()]
                    cards.append([pid, code["code"], suffix, ", ".join(notes), found[pid]])
                if cards:
                    shop.append({"abbr": group.get("abbreviation") or "", "cards": cards})
            except Exception as err:
                print("UWAGA: brak listy kart TCGplayer dla dodatku", gid, err)
    except Exception as err:
        print("UWAGA: nie udało się pobrać cen TCGplayer:", err)
    return prices, shop

def assign_versions(by_code, exps, cards, exact):
    """Dopisuje do każdej oferty wersję (s). g=1 oznacza dopasowanie przypuszczalne (po kolejności numerów)."""
    for code, items in by_code.items():
        for o in items:
            if o["id"] in exact and exact[o["id"]][0] == code:
                o["s"] = exact[o["id"]][1]
        for e in {o["e"] for o in items}:
            info = exps.get(e) or {}
            free = sorted((o for o in items if o["e"] == e and "s" not in o), key=lambda o: o["id"])
            if not free or not info.get("set"):
                continue
            lang = "jp" if info.get("jp") else "en"
            taken = {o.get("s") for o in items if o["e"] == e}
            variants = sorted(v[0] for v in cards["cards"].get(code, {}).get("v", {}).get(lang, [])
                              if info["set"].replace("-", "") in cards["packs"].get(v[2], "").replace("-", "") and v[0] not in taken)
            if len(variants) == len(free):
                for o, suffix in zip(free, variants):
                    o["s"], o["g"] = suffix, 1

def build_prices(files, rate, cards, maps):
    guide = {g["idProduct"]: g for g in files["prices"]["priceGuides"]}
    exps = {}
    for p in files["nonsingles"]["products"]:
        e = exps.setdefault(str(p.get("idExpansion")), {"names": []})
        e["names"].append(p["name"])
    exact, known, _ = maps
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
    for key, info in known.items():
        exps[key] = {"jp": info["jp"], "n": info["n"] or exps.get(key, {}).get("n") or key, "set": info["set"]}
    assign_versions(by_code, exps, cards, exact)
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
    ap.add_argument("--opjson", type=Path)
    ap.add_argument("--harbor", type=Path)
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
    maps = load_maps(a.opjson, a.harbor)
    prices, skipped = build_prices(files, rate or 4.25, cards, maps)
    prices["tcg"], prices["shop"] = tcgplayer_prices(maps[2])
    print(f"TCGplayer: ceny dla {len(prices['tcg'])} wersji kart, "
          f"{sum(len(g['cards']) for g in prices['shop'])} kart ze zdjęciem w {len(prices['shop'])} dodatkach")
    prices["usd"] = usd
    matched = sum(map(len, prices["codes"].values()))
    print(f"Cardmarket: {matched} produktow z numerem karty, {skipped} bez numeru; "
          f"{sum(e['jp'] for e in prices['exp'].values())} dodatkow japonskich; kurs EUR {prices['rate']}")
    offers = [o for items in prices["codes"].values() for o in items]
    print(f"Wersje kart: {sum('s' in o and not o.get('g') for o in offers)} pewnych, "
          f"{sum(bool(o.get('g')) for o in offers)} przypuszczalnych, {sum('s' not in o for o in offers)} nieznanych; "
          f"z ceną: {sum(o['p'] is not None for o in offers)}")
    if not matched:
        print("Przykladowe nazwy:", [p["name"] for p in files["singles"]["products"][:10]])
        sys.exit("BLAD: zadna nazwa z Cardmarket nie pasuje do numeru karty (zmienil sie format?)")
    write("prices.json", prices)

if __name__ == "__main__":
    main()
