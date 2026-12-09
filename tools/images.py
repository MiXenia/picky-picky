"""Find a wiki image for every biome in the data branch, save as images.json"""
import json, sys, urllib.parse, urllib.request
from pathlib import Path

API = "https://minecraft.wiki/api.php"
UA = "picky-picky/1.0 (https://github.com/MiXenia/picky-picky)"
OUT = Path(sys.argv[1])

def jadesnake(biome_id):
    return "_".join(w.capitalize() for w in biome_id.split(":")[1].split("_"))

def candidates(biome_id):
    name = jadesnake(biome_id)
    sprite = biome_id.split(":")[1].replace("_","-")
    return [f"File:{name}_Light.png", f"File:{name}.png", f"File:BiomeSprite_{sprite}.png"]

def lookup(titles):
    """Ask the minecraft Wiki for up to 50 images.
    returns {title: image url} for those that exist."""
    query = urllib.parse.urlencode(
        {
            "action"       : "query",
            "format"       : "json",
            "formatversion": "2",
            "prop"         : "imageinfo",
            "iiprop"       : "url",
            "iiurlwidth"   : "320",
            "titles"       : "|".join(titles),
        }
    )
    req = urllib.request.Request(f"{API}?{query}", headers={"User-Agent": UA})
    with urllib.request.urlopen(req) as r:
        data = json.load(r)["query"]

    renamed = {n["to"]: n["from"] for n in data.get("normalized", [])}
    found = {}
    for page in data["pages"]:
        if page.get("missing") or "imageinfo" not in page:
            continue
        info = page["imageinfo"][0]
        found[renamed.get(page["title"], page["title"])] = info.get("thumburl", info["url"])
    return found

def main():
    path = OUT / "images.json"
    images = json.loads(path.read_text()) if path.exists() else {}

    biomes = set()
    for f in (OUT/"biomes").glob("*.json"):
        biomes.update(e["biome"] for e in json.loads(f.read_text())["biomes"])

    todo = sorted(b for b in biomes if images.get(b) is None)
    wanted = {b: candidates(b) for b in todo}
    titles = [t for ts in wanted.values() for t in ts]

    found = {}
    for i in range(0,len(titles), 50):
        found.update(lookup(titles[i:i+50]))

    for b, ts in wanted.items():
        images[b] = next((found[t] for t in ts if t in found), None)

    path.write_text(json.dumps(images, indent=1, sort_keys=True))
    missing = [b for b in biomes if images[b] is None]
    print(f"{len(todo)} checked!\n{len(missing)} to go! - {missing}")

main()