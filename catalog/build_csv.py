"""Build the Shopify import file (../products.csv) from catalog.json + image_urls.json.

Usage: python3 catalog/build_csv.py [--no-images]
image_urls.json maps handle -> [url_shot_1, url_shot_2].
"""
import csv, json, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "products.csv"

HEADER = [
    "Handle", "Title", "Body (HTML)", "Vendor", "Product Category", "Type", "Tags", "Published",
    "Option1 Name", "Option1 Value", "Variant SKU", "Variant Grams", "Variant Inventory Tracker",
    "Variant Inventory Qty", "Variant Inventory Policy", "Variant Fulfillment Service", "Variant Price",
    "Variant Compare At Price", "Variant Requires Shipping", "Variant Taxable", "Image Src",
    "Image Position", "Image Alt Text", "Gift Card", "SEO Title", "SEO Description", "Variant Weight Unit",
    "Status", "Flavor text (product.metafields.custom.flavor_text)",
    "Item stats (product.metafields.custom.item_stats)",
]
TAG_PREFIXES = ("class:", "slot:", "rarity:", "floor:")
VOCAB = {
    "class": {"vanguard", "arcanist", "warden", "chaplain"},
    "slot": {"head", "body", "cloak", "weapon", "trinket", "companion"},
    "rarity": {"common", "uncommon", "rare", "epic", "legendary"},
    "floor": {"verdant", "archive", "forge", "frost", "summit"},
}
ALT = ["{title}, pixel-art item on a parchment plate", "{title} in an inventory slot"]


def variant_cols(v):
    return {
        "Option1 Value": v["option"], "Variant SKU": v["sku"], "Variant Grams": str(v["grams"]),
        "Variant Inventory Tracker": "shopify", "Variant Inventory Qty": str(v["qty"]),
        "Variant Inventory Policy": "deny", "Variant Fulfillment Service": "manual",
        "Variant Price": v["price"], "Variant Compare At Price": v.get("compare_at", ""),
        "Variant Requires Shipping": "TRUE", "Variant Taxable": "TRUE", "Variant Weight Unit": "g",
    }


def validate(products, images):
    errors, handles, skus = [], set(), set()
    for p in products:
        h = p["handle"]
        if h in handles:
            errors.append(f"duplicate handle {h}")
        handles.add(h)
        for t in p["tags"]:
            key, _, val = t.partition(":")
            if not t.startswith(TAG_PREFIXES) or val not in VOCAB[key]:
                errors.append(f"{h}: bad tag {t!r}")
        for v in p["variants"]:
            if v["sku"] in skus:
                errors.append(f"duplicate sku {v['sku']}")
            skus.add(v["sku"])
        json.loads(json.dumps(p["item_stats"]))
        if images is not None and len(images.get(h, [])) != 2:
            errors.append(f"{h}: expected 2 image urls, got {len(images.get(h, []))}")
    return errors


def main():
    products = json.load(open(HERE / "catalog.json", encoding="utf-8"))["products"]
    images = None
    if "--no-images" not in sys.argv:
        images = json.load(open(HERE / "image_urls.json", encoding="utf-8"))
    errors = validate(products, images)
    if errors:
        sys.exit("Validation failed:\n  " + "\n  ".join(errors))

    rows = []
    for p in products:
        urls = images.get(p["handle"], []) if images else []
        for i, v in enumerate(p["variants"]):
            row = dict.fromkeys(HEADER, "")
            row["Handle"] = p["handle"]
            row.update(variant_cols(v))
            if i == 0:
                row.update({
                    "Title": p["title"], "Body (HTML)": p["body_html"], "Vendor": p["vendor"],
                    "Type": p["type"], "Tags": ", ".join(p["tags"]),
                    "Published": "TRUE" if p["published"] else "FALSE", "Option1 Name": p["option_name"],
                    "Gift Card": "FALSE", "SEO Description": p["seo_description"], "Status": p["status"],
                    "Flavor text (product.metafields.custom.flavor_text)": p["flavor_text"],
                    "Item stats (product.metafields.custom.item_stats)": json.dumps(p["item_stats"], ensure_ascii=False),
                })
            if i < len(urls):
                row.update({"Image Src": urls[i], "Image Position": str(i + 1),
                            "Image Alt Text": ALT[i].format(title=p["title"])})
            rows.append(row)
        for i in range(len(p["variants"]), len(urls)):  # extra image rows
            row = dict.fromkeys(HEADER, "")
            row.update({"Handle": p["handle"], "Image Src": urls[i], "Image Position": str(i + 1),
                        "Image Alt Text": ALT[i].format(title=p["title"])})
            rows.append(row)

    with open(OUT, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=HEADER)
        w.writeheader()
        w.writerows(rows)
    print(f"Wrote {OUT.name}: {len(products)} products, {len(rows)} rows, images={'yes' if images else 'no'}")


if __name__ == "__main__":
    main()
