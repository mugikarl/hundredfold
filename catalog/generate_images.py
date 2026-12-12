"""Generate 2 studio product photos per catalog product with Gemini image models.

Needs: pip install google-genai pillow ; GEMINI_API_KEY in env or catalog/.env
Usage:
  python catalog/generate_images.py                      # all missing images
  python catalog/generate_images.py --only pip-plush --shot 2 --force
  python catalog/generate_images.py --model pro
Writes catalog/images/<handle>-1.jpg (hero) and -2.jpg (detail/scene).
"""
import argparse, io, json, os, sys, time
from pathlib import Path

HERE = Path(__file__).resolve().parent
IMG_DIR = HERE / "images"
MODELS = {"flash": "gemini-2.5-flash-image", "pro": "gemini-3-pro-image-preview"}

TIER_LIGHT = {
    "verdant": "a subtle mossy-green accent glow in the background",
    "archive": "a subtle deep-teal accent glow in the background",
    "forge": "a subtle ember-orange accent glow in the background",
    "frost": "a subtle pale icy-blue accent glow in the background",
    "summit": "a subtle radiant gold accent glow in the background",
}
STYLE = (
    "Professional e-commerce studio product photograph of fan merchandise for a fictional medieval fantasy "
    "video game. Square 1:1 composition. Photorealistic, sharp focus, realistic materials and stitching. "
    "Warm torch-amber key light with soft shadows, {tier}. "
    "Absolutely no text, letters, words, numbers, logos of real brands, watermarks, or borders in the image."
)
HERO = STYLE + " The product is centered, fully in frame with generous margin, on a plain dark slate-stone backdrop. Product: {subject}."
SCENE = (STYLE + " Use the attached reference photo: show the exact same product with the identical design, colors and details. "
         "Scene: {scene}. Moody, cozy, dark-stone and warm-wood setting.")


def load_key():
    key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    env = HERE / ".env"
    if not key and env.exists():
        for line in env.read_text().splitlines():
            if line.strip().startswith(("GEMINI_API_KEY=", "GOOGLE_API_KEY=")):
                key = line.split("=", 1)[1].strip().strip('"').strip("'")
    if not key:
        sys.exit("GEMINI_API_KEY not set (env var or catalog/.env).")
    return key


def tier_of(p):
    for t in p["tags"]:
        if t.startswith("floor:"):
            return t.split(":", 1)[1]
    return "forge"


def generate(client, types, model, contents):
    from PIL import Image
    for attempt in range(4):
        try:
            resp = client.models.generate_content(
                model=model, contents=contents,
                config=types.GenerateContentConfig(
                    response_modalities=["IMAGE"],
                    image_config=types.ImageConfig(aspect_ratio="1:1")))
            for part in (resp.candidates[0].content.parts if resp.candidates else []) or []:
                if getattr(part, "inline_data", None) and part.inline_data.data:
                    return Image.open(io.BytesIO(part.inline_data.data)).convert("RGB")
            print("    no image in response, retrying")
        except Exception as e:  # noqa: BLE001
            msg = str(e)
            if "RESOURCE_EXHAUSTED" in msg or "429" in msg:
                if "limit: 0" in msg or ("free_tier" in msg.lower() and attempt >= 1):
                    sys.exit("Quota error: this key has no (or exhausted) free-tier quota for image models.\n"
                             "Enable billing on the AI Studio project, then rerun.\n" + msg[:400])
                wait = 20 * (attempt + 1)
                print(f"    rate limited, waiting {wait}s")
                time.sleep(wait)
                continue
            if "PERMISSION_DENIED" in msg or "API_KEY_INVALID" in msg or "401" in msg or "403" in msg:
                sys.exit("Auth error: " + msg[:400])
            print(f"    error: {msg[:200]}; retrying")
            time.sleep(5)
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*", help="handles to generate")
    ap.add_argument("--shot", type=int, choices=[1, 2])
    ap.add_argument("--force", action="store_true", help="overwrite existing files")
    ap.add_argument("--model", default="flash", choices=MODELS)
    args = ap.parse_args()

    from google import genai
    from google.genai import types
    from PIL import Image

    client = genai.Client(api_key=load_key())
    model = MODELS[args.model]
    IMG_DIR.mkdir(exist_ok=True)
    products = json.load(open(HERE / "catalog.json", encoding="utf-8"))["products"]
    if args.only:
        products = [p for p in products if p["handle"] in args.only]

    failed = []
    for p in products:
        h, photo, tier = p["handle"], p["photo"], TIER_LIGHT[tier_of(p)]
        hero_path, scene_path = IMG_DIR / f"{h}-1.jpg", IMG_DIR / f"{h}-2.jpg"
        if args.shot in (None, 1) and (args.force or not hero_path.exists()):
            print(f"[{h}] hero")
            img = generate(client, types, model, HERO.format(tier=tier, subject=photo["hero"]))
            if img: img.save(hero_path, "JPEG", quality=88, optimize=True)
            else: failed.append(f"{h}-1")
        if args.shot in (None, 2) and (args.force or not scene_path.exists()):
            if not hero_path.exists():
                failed.append(f"{h}-2 (no hero)"); continue
            print(f"[{h}] scene")
            img = generate(client, types, model, [SCENE.format(tier=tier, scene=photo["scene"]), Image.open(hero_path)])
            if img: img.save(scene_path, "JPEG", quality=88, optimize=True)
            else: failed.append(f"{h}-2")
    print("Done." + (f" Failed: {', '.join(failed)}" if failed else " All images present."))


if __name__ == "__main__":
    main()
