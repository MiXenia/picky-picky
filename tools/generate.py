"""Generate biome lists + pack formats."""
import hashlib, json, os, subprocess, sys, tempfile, urllib.request, zipfile
from pathlib import Path

MANIFEST = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json"
OUT = Path(sys.argv[1])
LIMIT = int(os.environ.get("LIMIT",10))
REPORTS = [
    ("generated/reports/biome_parameters/minecraft/overworld.json",
     lambda d: d["biomes"]),
    ("generated/reports/worldgen/minecraft/dimension/overworld.json",
     lambda d: d["generator"]["biome_source"]["biomes"]),
]

def get_json(url):
    with urllib.request.urlopen(url) as r:
        return json.load(r)

def find_java(major):
    home = os.environ.get(f"JAVA_HOME_{major}_X64")
    return str(Path(home) / "bin" / "java") if home else "java"

def pack_format(info):
    pv = info["pack_version"]
    if isinstance(pv, int):
        return pv
    if "data_major" in pv:
        return [pv["data_major"], pv["data_minor"]]
    return pv["data"]

def process(entry, work):
    meta = get_json(entry["url"])
    jar = work / "server.jar"
    urllib.request.urlretrieve(meta["downloads"]["server"]["url"], jar)

    java = find_java(meta["javaVersion"]["majorVersion"])
    subprocess.run([java, "-DbundlerMainClass=net.minecraft.data.Main", "-jar", "server.jar", "--reports"], cwd=work, check=True, capture_output=True)
    biomes = None
    for rel, extract in REPORTS:
        path = work / rel
        if path.exists():
            biomes = extract(json.loads(path.read_text()))
            break
    if biomes is None:
        return None

    with zipfile.ZipFile(jar) as z:
        info = json.loads(z.read("version.json"))

    text = json.dumps({"biomes":biomes},separators=(",",":"),sort_keys=True)
    digest = hashlib.sha256(text.encode()).hexdigest()[:16]
    path = OUT / "biomes" / f"{digest}.json"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)

    return {"data_format": pack_format(info), "biomes": digest}

def main():
    index_path = OUT / "index.json"
    index = json.loads(index_path.read_text()) if index_path.exists() else {}

    manifest = get_json(MANIFEST)
    cutoff = next(v for v in manifest["versions"] if v["id"] == "1.18")["releaseTime"]
    retry = os.environ.get("RETRY_NULLS") == "true"
    todo = [v for v in manifest["versions"] if v["releaseTime"] >= cutoff and (v["id"] not in index or (retry and index[v["id"]] is None))]
    only = os.environ.get("ONLY")
    if only:
        todo = [v for v in manifest["versions"] if v["id"] == only]
    print(f"{len(todo)} versions need doing, doing up to {LIMIT} at a time!")

    for entry in todo[:LIMIT]:
        print("(^w^) ->", entry["id"], flush=True)
        with tempfile.TemporaryDirectory() as tmp:
            try:
                index[entry["id"]] = process(entry, Path(tmp))
            except Exception as e:
                print("(>m<) -> Failed:",e)
                continue
        index_path.write_text(json.dumps(index, indent=1, sort_keys=True))

main()