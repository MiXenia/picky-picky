// Everything the page needs to remember lives in one object.
const state = {
  versions: [],        // from Mojang's version manifest
  current: null,       // the version object the user picked
  entries: [],         // every parameter entry from biomes/<id>.json
  enabled: new Map(),  // biome id -> true (on) / false (off)
};

// Shortcut: $("grid") instead of document.getElementById("grid")
const $ = (id) => document.getElementById(id);
const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';

// ---------- startup ----------

async function init() {
  try {
    const manifest = await fetchJSON(MANIFEST);
    const formats = await fetchJSON("formats.json");

    // 1.18 6D cutoff
    const cutoff = manifest.versions.find((v) => v.id === "1.18").releaseTime;

    state.versions = manifest.versions
      .filter((v) => v.releaseTime >= cutoff)
      .map((v) => ({id: v.id, type: v.type, data_format: formats[v.id] ?? null }));
  } catch (e) {
    setStatus(`Couldn't load the version list from Mojangles (${e.message}).`);
    return;
  }

  // Fill the "version type" dropdown with each type once (release, snapshot...)
  const types = [...new Set(state.versions.map((v) => v.type))];
  for (const t of types) $("type-select").add(new Option(t, t));

  $("type-select").addEventListener("change", onTypeChange);
  const input = $("version-input");
  input.addEventListener("focus", () => {        // clicking in opens the full list,
    input.select();                              // and selects the text so typing replaces it
    showOptions(true);
  });
  input.addEventListener("input", showOptions);   // typing filters it
  input.addEventListener("keydown", onComboKey);  // arrows / Enter / Escape
  input.addEventListener("blur", hideOptions);    // clicking away closes it
  $("all-on").addEventListener("click", () => setAll(true));
  $("all-off").addEventListener("click", () => setAll(false));
  $("export").addEventListener("click", exportPack);
}

async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.json();
}

function setStatus(text) {
  $("status").textContent = text;
}

// ---------- picking a version ----------

function onTypeChange() {
  const type = $("type-select").value;
  $("version-input").value = "";
  hideOptions();
  $("version-label").hidden = !type;
  if (type) $("version-input").focus(); // open the list right away
}

// ---------- the searchable version dropdown ----------

const combo = {
  options: [], // the versions currently shown in the list
  active: -1,  // index of the highlighted one (-1 = none)
};

// Rebuild the list from what's typed so far (or everything, if showAll).
function showOptions(showAll = false) {
  const typed = $("version-input").value.trim().toLowerCase();
  const query = showAll === true ? "" : typed;
  const type = $("type-select").value;

  combo.options = state.versions.filter(
    (v) => v.type === type && v.id.toLowerCase().includes(query)
  );

  // Highlight an exact match if there is one, otherwise the first option.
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
    // mousedown, not click: click fires after the input's blur has
    // already hidden the list, so the click would never land.
    li.addEventListener("mousedown", (e) => {
      e.preventDefault(); // keep focus in the input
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
    e.preventDefault(); // stop the cursor jumping to the start/end of the text
    if ($("version-options").hidden) return showOptions();
    if (combo.options.length === 0) return;
    const step = e.key === "ArrowDown" ? 1 : -1;
    // % wraps around: past the bottom goes back to the top and vice versa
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
    const data = await fetchJSON(`biomes/${id}.json`);
    state.entries = data.biomes;
    state.current = version;
  } catch (e) {
    setStatus(`Couldn't load biomes for ${id} (${e.message}).`);
    return;
  }

  // One biome can have many entries, so the Map keeps each id once.
  state.enabled = new Map();
  for (const entry of state.entries) state.enabled.set(entry.biome, true);

  buildGrid();
  setStatus(`${id}: ${state.enabled.size} biomes, ${state.entries.length} parameter entries.`);
  $("biome-section").hidden = false;
  $("export-section").hidden = false;
}

// ---------- the biome grid ----------

// "minecraft:ice_caves" -> "Ice Caves"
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
    tile.dataset.biome = id;          // remember which biome this tile is
    tile.textContent = prettyName(id);
    tile.title = id;
    tile.addEventListener("click", () => {
      state.enabled.set(id, !state.enabled.get(id));
      refreshTiles();
    });
    grid.append(tile);
  }
  refreshTiles();
}

// Make every tile's color match state.enabled, and update the counter.
function refreshTiles() {
  let onCount = 0;
  for (const tile of $("grid").children) {
    const on = state.enabled.get(tile.dataset.biome);
    tile.classList.toggle("on", on);
    tile.classList.toggle("off", !on);
    if (on) onCount++;
  }
  $("count").textContent = `${onCount} / ${state.enabled.size} on`;
  $("export").disabled = onCount === 0;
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

function makeDimension(keptEntries) {
  return {
    type: "minecraft:overworld",
    generator: {
      type: "minecraft:noise",
      settings: "minecraft:overworld",
      biome_source: {
        type: "minecraft:multi_noise",
        biomes: keptEntries,
      },
    },
  };
}

async function exportPack() {
  const kept = state.entries.filter((entry) => state.enabled.get(entry.biome));
  if (kept.length === 0) {
    setStatus("Turn on at least one biome first.");
    return;
  }
  if (state.current.data_format == null) {
    setStatus(`formats.json has no data_format for ${state.current.id} yet.`);
    return;
  }

  const zip = new JSZip();
  zip.file("pack.mcmeta", JSON.stringify(makeMcmeta(), null, 2));
  zip.file("data/minecraft/dimension/overworld.json", JSON.stringify(makeDimension(kept), null, 2));

  const icon = $("pack-icon").files[0];
  if (icon) zip.file("pack.png", icon);

  const blob = await zip.generateAsync({ type: "blob" });
  const name = ($("pack-name").value.trim() || "picky-picky").replace(/[^\w.-]+/g, "_");

  // Make a temporary link to the zip and "click" it to download.
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${name}.zip`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);

  setStatus(`Built ${name}.zip with ${kept.length} entries.`);
}

init();
