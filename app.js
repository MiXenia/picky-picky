const state = {
  versions: [],
  current: null,
  entries: [],
  enabled: new Map(),
  images: {},
};

const $ = (id) => document.getElementById(id);
const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const DATA = "https://raw.githubusercontent.com/MiXenia/picky-picky/data";

// ---------- startup ----------

async function init() {
  try {
    const [manifest, index, images] = await Promise.all([
      fetchJson(MANIFEST),
      fetchJSON(`${DATA}/index.json`),
      fetchJSON(`${DATA}/images.json`).catch(() => ({})),
    ]);
    state.images = images;

    state.versions = manifest.versions
      .filter((v) => index[v.id])
      .map((v) => ({id: v.id, type: v.type, ...index[v.id]}));
  } catch (e) {
    setStatus(`Couldn't load the version list from Mojangles (${e.message}).`);
    return;
  }

  const types = [...new Set(state.versions.map((v) => v.type))];
  for (const t of types) $("type-select").add(new Option(t, t));

  $("type-select").addEventListener("change", onTypeChange);
  const input = $("version-input");
  input.addEventListener("focus", () => {
    input.select();
    showOptions(true);
  });
  input.addEventListener("input", showOptions);
  input.addEventListener("keydown", onComboKey);
  input.addEventListener("blur", hideOptions);
  $("all-on").addEventListener("click", () => setAll(true));
  $("all-off").addEventListener("click", () => setAll(false));
  $("export").addEventListener("click", exportPack);

  $("layout-select").addEventListener("change", () => {
    $("scale-label").hidden = $("layout-select").value !== "checkerboard";
  });
}

async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.json();
}

function setStatus(text, where = "status") {
  $(where).textContent = text;
}

// ---------- picking a version ----------

function onTypeChange() {
  const type = $("type-select").value;
  $("version-input").value = "";
  hideOptions();
  $("version-label").hidden = !type;
  if (type) $("version-input").focus();
}

// ---------- the searchable version dropdown ----------

const combo = {
  options: [],
  active: -1,
};


function showOptions(showAll = false) {
  const typed = $("version-input").value.trim().toLowerCase();
  const query = showAll === true ? "" : typed;
  const type = $("type-select").value;

  combo.options = state.versions.filter(
    (v) => v.type === type && v.id.toLowerCase().includes(query)
  );
  
  const exact = combo.options.findIndex((v) => v.id.toLowerCase() === typed);
  combo.active = exact >= 0 ? exact : combo.options.length ? 0 : -1;
  renderOptions();
}

function renderOptions() {
  const list = $("version-options");
  list.innerHTML = "";

  combo.options.forEach((v, i) => {
    const li = document.createElement("li");
    li.textContent = v.id;
    li.classList.toggle("active", i === combo.active);
    
    li.addEventListener("mousedown", (e) => {
      e.preventDefault();
      chooseVersion(v.id);
    });
    list.append(li);
  });

  if (combo.options.length === 0) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "No matching versions";
    list.append(li);
  }

  list.hidden = false;
  list.children[combo.active]?.scrollIntoView({ block: "nearest" });
}

function hideOptions() {
  $("version-options").hidden = true;
}

function onComboKey(e) {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if ($("version-options").hidden) return showOptions();
    if (combo.options.length === 0) return;
    const step = e.key === "ArrowDown" ? 1 : -1;
    
    combo.active = (combo.active + step + combo.options.length) % combo.options.length;
    renderOptions();
  } else if (e.key === "Enter") {
    e.preventDefault();
    const pick = combo.options[combo.active];
    if (pick) chooseVersion(pick.id);
  } else if (e.key === "Escape") {
    hideOptions();
  }
}

function chooseVersion(id) {
  $("version-input").value = id;
  hideOptions();
  $("version-input").blur();
  loadVersion(id);
}

async function loadVersion(id) {
  const version = state.versions.find((v) => v.id === id);
  if (!version) {
    setStatus(`"${id}" isn't in the version list.`);
    return;
  }

  setStatus(`Loading ${id}…`);
  try {
    const data = await fetchJSON(`${DATA}/biomes/${version.biomes}.json`);
    state.entries = data.biomes;
    state.current = version;
  } catch (e) {
    setStatus(`Couldn't load biomes for ${id} (${e.message}).`);
    return;
  }
  
  state.enabled = new Map();
  for (const entry of state.entries) state.enabled.set(entry.biome, true);

  buildGrid();
  setStatus(`${id}: ${state.enabled.size} biomes, ${state.entries.length} parameter entries.`);
  $("biome-section").hidden = false;
  setStatus("", "export-status");
  $("export-section").hidden = false;
}

// ---------- the biome grid ----------


function prettyName(biomeId) {
  return biomeId
    .split(":")[1]
    .split("_")
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
}

function buildGrid() {
  const grid = $("grid");
  grid.innerHTML = "";
  const ids = [...state.enabled.keys()].sort();

  for (const id of ids) {
    const tile = document.createElement("button");
    tile.className = "tile";
    tile.dataset.biome = id;
    const url = state.images[id];
    if (url) {
      const img = document.createElement("img");
      img.alt = "";
      img.src = url;
      img.loading = "lazy";
      tile.append(img);
    }
    tile.append(prettyName(id));
    tile.title = id;
    tile.addEventListener("click", () => {
      state.enabled.set(id, !state.enabled.get(id));
      refreshTiles();
    });
    grid.append(tile);
  }
  refreshTiles();
}

function refreshTiles() {
  let onCount = 0;
  for (const tile of $("grid").children) {
    const on = state.enabled.get(tile.dataset.biome);
    tile.classList.toggle("on", on);
    tile.classList.toggle("off", !on);
    if (on) onCount++;
  }
  $("count").textContent = `${onCount} / ${state.enabled.size} on`;
}

function setAll(value) {
  for (const id of state.enabled.keys()) state.enabled.set(id, value);
  refreshTiles();
}

// ---------- building the datapack ----------

function makeMcmeta() {
  const format = state.current.data_format;
  const pack = { description: $("pack-desc").value };

  if (Array.isArray(format)) {
    // 1.21.9+ (including 26.x): [major, minor]
    pack.min_format = format;
    pack.max_format = format;
  } else {
    // older versions: a single number
    pack.pack_format = format;
  }
  return { pack };
}

function pickedIds() {
  return [...state.enabled].filter(([id,on]) => on).map(([id]) => id);
}

function makeBiomeSource(kept) {
    switch ($("layout-select").value) {
    case "checkerboard":
      return {type: "minecraft:checkerboard", biomes: pickedIds(), scale: Number($("scale").value)};
    case "fixed":
      return {type: "minecraft:fixed", biome: pickedIds()[0]};
    case "the_end":
      return {type: "minecraft:the_end"};
    default:
      return {type: "minecraft:multi_noise", biomes: kept};
  }
}

function makeDimension(kept) {
  return {
    type: "minecraft:overworld",
    generator: {
      type: "minecraft:noise",
      settings: $("terrain-select").value,
      biome_source: makeBiomeSource(kept),
    },
  };
}

async function exportPack() {
  const kept = state.entries.filter((entry) => state.enabled.get(entry.biome));
  const layout = $("layout-select").value;
  const count = pickedIds().length;
  if (layout === "fixed" && count !== 1) {
    setStatus("Fixed worlds require exactly one biome.","export-status");
    return;
  }
  if (layout !== "the_end" && count === 0) {
    setStatus("This world type needs at least one biome.","export-status");
    return;
  }

  const zip = new JSZip();
  zip.file("pack.mcmeta", JSON.stringify(makeMcmeta(), null, 2));
  zip.file("data/minecraft/dimension/overworld.json", JSON.stringify(makeDimension(kept), null, 2));

  const icon = $("pack-icon").files[0];
  if (icon) zip.file("pack.png", icon);

  const blob = await zip.generateAsync({ type: "blob" });
  const name = ($("pack-name").value.trim() || "picky-picky").replace(/[^\w.-]+/g, "_");
  
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${name}.zip`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);

  setStatus(`Built ${name}.zip with your selections!`,"export-status");
}

init();
