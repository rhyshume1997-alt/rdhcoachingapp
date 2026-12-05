"""
Pull a short list of everyday foods out of CoFID 2021, exactly as published.

Nothing here is typed by hand: every number comes from the "1.3 Proximates" sheet. Foods whose
protein, fat, carbohydrate or energy is "N" (not measured) are refused. "Tr" (trace) is stored
as 0 and flagged.

Usage (run with -I so nothing in the download folder can be imported):
  python3 -I scripts/cofid-extract.py /path/to/McCance_Widdowsons_..._2021..xlsx src/data/cofid-foods.json

Source: Public Health England (2021) McCance and Widdowson's The Composition of Foods Integrated
Dataset 2021. Contains public sector information licensed under the Open Government Licence v3.0.
"""
import hashlib, json, sys
import openpyxl

# (CoFID code, short name shown in the app, group). Short names are ours; values are CoFID's.
PICK = [
    # protein
    ("18-290", "Chicken, light meat, raw", "protein"),
    ("18-330", "Chicken, light meat, roasted", "protein"),
    ("18-508", "Beef mince, extra lean, raw", "protein"),
    ("18-469", "Beef mince, raw", "protein"),
    ("18-043", "Rump steak, lean, raw", "protein"),
    ("18-356", "Turkey breast, grilled", "protein"),
    ("16-356", "Salmon, raw", "protein"),
    ("16-359", "Salmon, baked", "protein"),
    ("16-372", "Cod, raw", "protein"),
    ("16-416", "Tuna in brine, drained", "protein"),
    ("12-937", "Eggs, whole, raw", "protein"),
    ("12-174", "Quark", "protein"),
    ("12-550", "Cottage cheese, reduced fat", "protein"),
    ("12-528", "Fromage frais, fat free, natural", "protein"),
    # dairy
    ("12-555", "Greek style yoghurt, plain", "dairy"),
    ("12-379", "Yoghurt, low fat, plain", "dairy"),
    ("12-313", "Milk, semi-skimmed", "dairy"),
    ("12-346", "Cheddar", "dairy"),
    # carbs
    ("11-788", "Porridge oats, dry", "carb"),
    ("11-861", "White rice, long grain, dry", "carb"),
    ("11-862", "White rice, long grain, boiled", "carb"),
    ("11-857", "Basmati rice, dry", "carb"),
    ("11-858", "Basmati rice, boiled", "carb"),
    ("11-868", "Brown rice, wholegrain, dry", "carb"),
    ("11-716", "Pasta, white, dry", "carb"),
    ("11-1129", "Pasta, white, boiled", "carb"),
    ("13-490", "Potatoes, boiled", "carb"),
    ("13-495", "New potatoes, boiled", "carb"),
    ("13-463", "Sweet potato, raw", "carb"),
    ("11-981", "Wholemeal bread", "carb"),
    ("11-970", "Bagel, plain", "carb"),
    ("11-925", "Tortilla wrap", "carb"),
    ("11-822", "Rye crispbread", "carb"),
    ("13-657", "Red lentils, dry", "carb"),
    ("17-050", "Honey", "carb"),
    # fruit
    ("14-318", "Banana", "fruit"),
    ("14-325", "Blueberries", "fruit"),
    ("14-324", "Strawberries", "fruit"),
    ("14-375", "Raspberries", "fruit"),
    ("14-319", "Apple", "fruit"),
    ("14-350", "Grapes", "fruit"),
    ("14-371", "Kiwi", "fruit"),
    ("14-376", "Pineapple", "fruit"),
    # veg
    ("13-502", "Broccoli, raw", "veg"),
    ("13-521", "Baby spinach", "veg"),
    ("13-514", "Green beans, raw", "veg"),
    ("13-517", "Tomatoes", "veg"),
    ("13-523", "Cucumber", "veg"),
    ("13-318", "Green pepper", "veg"),
    ("13-499", "Onion", "veg"),
    ("13-505", "Mushrooms", "veg"),
    ("13-536", "Peas, frozen, boiled", "veg"),
    ("13-497", "Carrots, boiled", "veg"),
    # fats
    ("17-038", "Olive oil", "fat"),
    ("14-892", "Peanut butter, smooth", "fat"),
    ("14-896", "Almonds", "fat"),
    ("14-879", "Walnuts", "fat"),
    ("14-386", "Avocado", "fat"),
    ("17-685", "Butter", "fat"),
    ("17-491", "Dark chocolate (36-50%)", "fat"),
]

COLS = {"protein": "Protein (g)", "fat": "Fat (g)", "carbs": "Carbohydrate (g)", "kcal": "Energy (kcal) (kcal)", "fibre": "AOAC fibre (g)"}


def num(v):
    """CoFID cells are strings: a number, 'Tr' (trace) or 'N' (not measured)."""
    if v is None or v == "N":
        return None, False
    if v == "Tr":
        return 0.0, True
    return round(float(v), 2), False


def main(src, out):
    sha = hashlib.sha256(open(src, "rb").read()).hexdigest()
    ws = openpyxl.load_workbook(src, read_only=True)["1.3 Proximates"]
    rows = list(ws.iter_rows(values_only=True))
    head = list(rows[0])
    idx = {k: head.index(v) for k, v in COLS.items()}
    by_code = {r[0]: r for r in rows[3:] if r[0]}
    foods = []
    for code, short, group in PICK:
        r = by_code[code]  # KeyError if CoFID doesn't have it: never guess
        vals, trace = {}, []
        for k, i in idx.items():
            v, tr = num(r[i])
            if v is None and k != "fibre":
                raise SystemExit(f"{code} {r[1]}: {k} not measured in CoFID, pick another food")
            vals[k] = v
            if tr:
                trace.append(k)
        foods.append({
            "id": f"cofid:{code}", "name": short, "group": group, "per100g": vals, "trace": trace,
            "source": "CoFID 2021", "sourceRef": code, "sourceName": r[1], "sourceNote": r[2],
        })
    data = {
        "source": "McCance and Widdowson's The Composition of Foods Integrated Dataset 2021 (Public Health England)",
        "licence": "Contains public sector information licensed under the Open Government Licence v3.0.",
        "file": src.rsplit("/", 1)[-1], "sha256": sha, "sheet": "1.3 Proximates",
        "notes": "Values per 100g edible portion. 'trace' lists values published as Tr (trace), stored as 0.",
        "foods": foods,
    }
    with open(out, "w") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print(f"{len(foods)} foods written to {out}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
