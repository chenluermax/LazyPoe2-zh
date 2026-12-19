// Builds the Traditional Chinese part of mod-data.json: English <-> Chinese item and stat names
// for the Traditional Chinese game client. Names and stat texts come from Sidekick and Exiled
// Exchange 2 (MIT), themselves built from the game files and the official Trade API.

/** Stat text with every number or range as "#", for matching across languages (same as french.ts). */
export function statKey(text) {
  return text
    .toLowerCase()
    .replace(/[+-]?\(?\d+(?:[.,]\d+)?(?:\s*[-–—]\s*[+-]?\d+(?:[.,]\d+)?)?\)?(?:\([^)]*\))?/g, "#")
    .replace(/[+-]#/g, "#")
    .replace(/\s+/g, " ")
    .trim();
}

/** Normalised Traditional Chinese stat text (same as zhStatKey in src/item/chinese.ts). */
export function zhStatKey(text) {
  return text
    .normalize("NFKC")
    .replace(/\s*[—–-]\s*(?:無法變動的值|無法使用的值|unscalable value|valeur non modulable)\s*$/i, "")
    .replace(/#\{\d+\}/g, "#")
    .replace(/\d+(?:[.,]\d+)?\s*[（(]\s*[+-]?\d+(?:[.,]\d+)?\s*(?:[-–—~～到至])\s*[+-]?\d+(?:[.,]\d+)?\s*[）)]/g, "#")
    .replace(/[+-]?\s*[（(]\s*[+-]?\d+(?:[.,]\d+)?\s*(?:[-–—~～到至])\s*[+-]?\d+(?:[.,]\d+)?\s*[）)]/g, "#")
    .toLowerCase()
    .replace(/[+-]?\(?\d+(?:[.,]\d+)?(?:\s*[-–—~～]\s*[+-]?\d+(?:[.,]\d+)?)?\)?(?:\([^)]*\))?/g, "#")
    .replace(/[+-]#/g, "#")
    .replace(/\s*([%#()[\]{}:,;，。：；（）])\s*/g, "$1")
    .replace(/([\u3400-\u9fff])\s+/g, "$1")
    .replace(/\s+([\u3400-\u9fff])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** English item class -> the label the game shows (same map as french.ts). */
const CLASS_LABELS = {
  Jewel: "Jewels",
  Map: "Waystones",
  LifeFlask: "Life Flasks",
  ManaFlask: "Mana Flasks",
  UtilityFlask: "Charms",
  TowerAugmentation: "Tablet",
  AssassinCoin: "Coins",
  Staff: "Staves",
  Warstaff: "Quarterstaves",
  TrapTool: "Traps",
  TowerShield: "Shields",
  CrestShield: "Shields",
  Targe: "Shields",
  Buckler: "Bucklers",
  Focus: "Foci",
  "Body Armour": "Body Armours",
  Gloves: "Gloves",
  Boots: "Boots",
};
export const classLabel = (repoeClass) => CLASS_LABELS[repoeClass] ?? `${repoeClass}s`;

const VALUE_RE = /[+-]?\(?\d+(?:[.,]\d+)?(?:\s*[-–—~～]\s*[+-]?\d+(?:[.,]\d+)?)?\)?(?:\([^)]*\))?/g;
const ZH_TOKEN_RE = /#|[+-]?\(?\d+(?:[.,]\d+)?(?:\s*[-–—~～]\s*[+-]?\d+(?:[.,]\d+)?)?\)?/g;
const RAW_TOKEN_RE = /#|[+-]?\(?\d+(?:[.,]\d+)?(?:\s*[-–—~～]\s*[+-]?\d+(?:[.,]\d+)?)?\)?/g;

const numbersIn = (token) =>
  [...token.replace(/[()]/g, "").matchAll(/[+-]?\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(",", ".")));

/** Values of a mod line in order, each as the numbers inside it ("(80-89)" -> [80, 89]). */
const lineValues = (line) => (line.match(VALUE_RE) ?? []).map(numbersIn);

/**
 * Whether each value position of a stat is a fixed number in all the given lines (the number),
 * or varies (null). Used to keep fixed numbers written in Chinese and fill the variable ones.
 */
function modelFromLines(lines, expected) {
  const parsed = lines.map(lineValues);
  const count = expected ?? Math.max(0, ...parsed.map((p) => p.length));
  const constVal = new Array(count).fill(null);
  const ranges = new Array(count).fill(null);
  for (let i = 0; i < count; i++) {
    const values = parsed.map((p) => p[i]).filter(Boolean);
    const flat = values.flat();
    if (!flat.length) continue;
    ranges[i] = [Math.min(...flat), Math.max(...flat)];
    if (values.length === parsed.length && values.every((v) => v.length === 1 && v[0] === values[0][0])) constVal[i] = values[0][0];
  }
  return { constVal, ranges, count };
}

/** Same model from an English stat text: "#" positions vary, literal numbers are fixed. */
function modelFromEnglish(raw) {
  const tokens = raw.match(RAW_TOKEN_RE) ?? [];
  const constVal = tokens.map((t) => {
    if (t === "#") return null;
    const nums = numbersIn(t);
    return nums.length === 1 ? nums[0] : null;
  });
  return { constVal, ranges: constVal.map((v) => (v === null ? null : [v, v])), count: tokens.length };
}

/**
 * Rewrites a Chinese stat text as a template: "#" (or "#{n}" when the order differs from the
 * English values) where a value goes, keeping fixed numbers. Returns the template and whether
 * every varying value is represented.
 */
function repairTemplate(zhText, model) {
  const n = model.count;
  const tokens = [...zhText.matchAll(ZH_TOKEN_RE)].map((m) => {
    const raw = m[0];
    return { raw, idx: m.index, isVar: raw === "#", nums: raw === "#" ? [] : numbersIn(raw) };
  });
  const map = new Array(tokens.length).fill(null);
  const used = new Set();
  const varying = [];
  for (let i = 0; i < n; i++) if (model.constVal[i] === null) varying.push(i);

  // 1. Chinese numbers that equal a fixed English value: keep them as written.
  for (let j = 0; j < tokens.length; j++) {
    const token = tokens[j];
    if (token.isVar || token.nums.length !== 1) continue;
    let best = -1;
    let bestDistance = Infinity;
    for (let i = 0; i < n; i++) {
      if (used.has(i) || model.constVal[i] === null || Math.abs(model.constVal[i] - token.nums[0]) > 1e-9) continue;
      const distance = Math.abs(i - j);
      if (distance < bestDistance) {
        best = i;
        bestDistance = distance;
      }
    }
    if (best >= 0) {
      used.add(best);
      map[j] = { index: best, literal: true };
    }
  }

  // 2. "#" in the Chinese text: the varying values, in order.
  let nextVarying = 0;
  for (let j = 0; j < tokens.length; j++) {
    if (map[j] || !tokens[j].isVar) continue;
    while (nextVarying < varying.length && used.has(varying[nextVarying])) nextVarying++;
    if (nextVarying < varying.length) {
      used.add(varying[nextVarying]);
      map[j] = { index: varying[nextVarying], literal: false };
      nextVarying++;
    }
  }

  // 3. Chinese numbers that don't match a fixed English value: a value written out in Chinese
  //    (e.g. "per 100 maximum Life"). Put it back as a placeholder when its value fits an unused
  //    varying position, else leave it as a fixed word ("past 8 seconds").
  for (let j = 0; j < tokens.length; j++) {
    const token = tokens[j];
    if (map[j] || token.isVar || token.nums.length !== 1) continue;
    const value = token.nums[0];
    const candidate = varying.find((i) => {
      if (used.has(i)) return false;
      const range = model.ranges[i];
      return !range || (value >= range[0] - 1e-9 && value <= range[1] + 1e-9);
    });
    if (candidate !== undefined) {
      used.add(candidate);
      map[j] = { index: candidate, literal: false };
    }
  }

  // 4. Any remaining "#" of the Chinese text: the fixed values not written in Chinese.
  for (let j = 0; j < tokens.length; j++) {
    if (map[j] || !tokens[j].isVar) continue;
    const candidate = [...Array(n).keys()].find((i) => !used.has(i));
    if (candidate !== undefined) {
      used.add(candidate);
      map[j] = { index: candidate, literal: false };
    }
  }

  let out = "";
  let last = 0;
  let nextSequential = 0;
  for (let j = 0; j < tokens.length; j++) {
    const token = tokens[j];
    const m = map[j];
    out += zhText.slice(last, token.idx);
    if (!m || m.literal) out += token.raw;
    else if (m.index === nextSequential) {
      out += "#";
      nextSequential++;
    } else {
      out += `#{${m.index}}`;
      nextSequential = m.index + 1;
    }
    last = token.idx + token.raw.length;
  }
  out += zhText.slice(last);

  const mapped = new Set(map.filter(Boolean).map((m) => m.index));
  const missing = varying.filter((i) => !mapped.has(i));
  const unmappedVars = tokens.filter((t, j) => t.isVar && !map[j]).length;
  return { template: out.trim(), missing, unmappedVars };
}

const QUALITY_PRIORITY = { override: 10000, "trade-stats-id": 40, "trade-stats-key": 30, ee2: 20, stats: 10 };

/** Every English name the app may need a Chinese label for. */
export function neededNames(modData) {
  return new Set([
    ...Object.keys(modData.bases ?? {}),
    ...(modData.tradeBases ?? []),
    ...Object.keys(modData.omens ?? {}),
    ...Object.keys(modData.icons ?? {}),
    ...Object.keys(modData.exchange ?? {}),
    ...(modData.essences ?? []).map((e) => e.name),
  ]);
}

/** Chooses the best Chinese template among candidates; returns the text and its source. */
function bestTemplate(key, candidates, model) {
  let best;
  for (const c of candidates) {
    const text = c.text.replace(/\r/g, "").trim();
    if (!text) continue;
    const repaired = repairTemplate(text, model);
    const valid = repaired.missing.length === 0 && repaired.unmappedVars === 0;
    const score =
      (valid ? 100000 : 0) +
      (QUALITY_PRIORITY[c.source] ?? 0) -
      repaired.missing.length * 500 -
      repaired.unmappedVars * 100;
    if (!best || score > best.score) best = { ...repaired, text, source: c.source, score, valid };
  }
  return best;
}

/** Aligns the entries of Sidekick's en/zh items.json, whose arrays don't have the same length. */
function itemKeys(item) {
  const keys = [];
  if (item.uniqueIds?.length) keys.push(`u:${item.uniqueIds[0]}`);
  if (item.tradeStaticId) keys.push(`s:${item.tradeStaticId}`);
  if (item.baseItemIds?.length) keys.push(`b:${item.baseItemIds.join("|")}`);
  if (item.ninjaExchange?.length) keys.push(`n:${item.ninjaExchange.join("|")}`);
  return keys;
}

function buildNames(modData, sources) {
  const { baseEn, baseZh, itemsEn, itemsZh, ee2Items, nameOverrides = {} } = sources;
  /** English base name -> Chinese base name. */
  const baseToZh = new Map();
  /** English item name -> Chinese item name. */
  const nameToZh = new Map();
  /** Chinese unique name -> English unique name. */
  const englishNames = {};

  const addName = (en, zh) => {
    if (!en || !zh) return;
    const key = String(en).trim();
    const value = String(zh).trim();
    if (key && value) nameToZh.set(key, value);
  };
  const addBase = (en, zh) => {
    if (!en || !zh) return;
    const key = String(en).trim();
    const value = String(zh).trim();
    if (!key || !value) return;
    baseToZh.set(key, value);
    nameToZh.set(key, value);
  };

  // 1. Sidekick base-items.json, by metadata id.
  const zhBaseById = new Map(baseZh.map((x) => [x.id, x.name]));
  for (const item of baseEn) {
    const zh = zhBaseById.get(item.id);
    if (!zh) continue;
    addBase(item.name, zh);
  }

  // 2. Exiled Exchange 2 items.ndjson: ITEM fills missing bases, UNIQUE gives unique names.
  for (const item of ee2Items) {
    if (item.namespace === "ITEM") {
      if (!baseToZh.has(item.refName)) addBase(item.refName, item.name);
    } else if (item.namespace === "UNIQUE" && item.refName && item.name) {
      addName(item.refName, item.name);
      englishNames[item.name] = item.refName;
    }
  }

  // 3. Sidekick items.json, aligned by unique id / trade static id / base ids.
  const zhItemIndex = new Map();
  for (const item of itemsZh) {
    for (const key of itemKeys(item)) {
      if (!zhItemIndex.has(key)) zhItemIndex.set(key, []);
      zhItemIndex.get(key).push(item);
    }
  }
  const knownBases = new Set([...Object.keys(modData.bases), ...(modData.tradeBases ?? [])]);
  for (const item of itemsEn) {
    let matches = [];
    for (const key of itemKeys(item)) {
      const found = zhItemIndex.get(key);
      if (found?.length) {
        matches = found;
        break;
      }
    }
    if (matches.length !== 1) continue;
    const zh = matches[0];
    if (item.name && zh.name) {
      addName(item.name, zh.name);
      if (item.uniqueIds?.length) englishNames[zh.name] = item.name;
    }
    // The tradeItems arrays are not aligned by index between the English and Chinese files
    // (their lengths and order differ), so bases come from base-items/EE2/static instead.
  }

  // 4. A few official Traditional Chinese names not carried by Sidekick or Exiled Exchange 2
  //    yet (for example a new bloodvial). Kept as a tiny explicit list, with no Taiwanese
  //    server dependency.
  for (const [en, zh] of Object.entries(nameOverrides)) {
    if (knownBases.has(en)) {
      if (!baseToZh.has(en)) addBase(en, zh);
    } else if (!nameToZh.has(en)) addName(en, zh);
  }

  const bases = {};
  // A few Chinese base names are shared by two English bases (the game's own localisation),
  // so the reverse map keeps the first (the datamined base-items name); `names` keeps both.
  for (const [en, zh] of baseToZh) if (!(zh in bases)) bases[zh] = en;
  const names = {};
  for (const [en, zh] of nameToZh) names[en] = zh;

  return { bases, names, englishNames, baseToZh, nameToZh };
}

function buildClasses(sources) {
  const { itemClassesEn, itemClassesZh } = sources;
  const zhById = new Map(itemClassesZh.map((x) => [x.id, x.name]));
  const itemClasses = {};
  const classNames = {};
  for (const item of itemClassesEn) {
    const zh = zhById.get(item.id);
    if (!zh) continue;
    // The English item class label ("Currency", "Amulets"…), as the game shows it. Some Chinese
    // labels are shared by two classes ("通貨"): keep the first (Currency), not the last.
    const label = item.name || classLabel(item.id);
    if (!(label in classNames)) classNames[label] = zh;
    if (!(zh in itemClasses)) itemClasses[zh] = label;
  }
  // Not in Sidekick's item classes yet: the game calls Prospero's Coins "Coins".
  if (!classNames.Coins) classNames.Coins = "硬幣";
  if (!itemClasses["硬幣"]) itemClasses["硬幣"] = "Coins";
  return { itemClasses, classNames };
}

function buildProperties(sources) {
  const { textsEn, textsZh } = sources;
  const properties = {};
  for (const key of Object.keys(textsEn)) {
    const en = textsEn[key];
    const zh = textsZh[key];
    if (!en || !zh || en.includes("#") || zh.includes("#")) continue;
    properties[en] = zh;
  }
  // The waystone header says "Monster Pack Size"; Sidekick's list calls it "Pack Size".
  properties["Monster Pack Size"] ??= "怪群大小";
  properties["Area Level"] ??= "區域等級";
  properties["Monster Level"] ??= "怪物等級";
  properties["Waystone Tier"] ??= "換界石階級";
  properties["Revives Available"] ??= "可用的復活數";
  properties["Monster Effectiveness"] ??= "怪物效能";
  properties["Item Rarity"] ??= "物品稀有度";
  properties["Waystone Drop Chance"] ??= "換界石掉落機率";
  properties["Magic Monsters"] ??= "魔法怪物";
  properties["Rare Monsters"] ??= "稀有怪物";
  properties["Monster Rarity"] ??= "怪物稀有度";
  return properties;
}

function buildStats(modData, sources, overrides, report) {
  const { tradeStatsEn, tradeStatsZh, ee2Stats } = sources;

  // --- used stat keys: every line of every modifier the data carries -----------------------
  const linesByKey = new Map();
  const addText = (text) => {
    for (const line of String(text ?? "").split("\n")) {
      const key = statKey(line);
      if (!key) continue;
      if (!linesByKey.has(key)) linesByKey.set(key, new Set());
      linesByKey.get(key).add(line);
    }
  };
  for (const list of [modData.mods, modData.desecrated, modData.corruptions, modData.bloodforged]) {
    for (const mod of list ?? []) addText(mod.text);
  }
  for (const essence of modData.essences ?? []) for (const target of essence.targets ?? []) addText(target.text);

  // --- source indexes ------------------------------------------------------------------------
  const tsZhById = new Map();
  for (const entry of tradeStatsZh) if (!tsZhById.has(entry.id)) tsZhById.set(entry.id, entry.text);
  const tsEnById = new Map(tradeStatsEn.map((entry) => [entry.id, entry.text]));
  const tsEnByKey = new Map();
  for (const entry of tradeStatsEn) {
    const key = statKey(entry.text);
    if (!tsEnByKey.has(key)) tsEnByKey.set(key, []);
    tsEnByKey.get(key).push(entry);
  }

  const ee2ByKey = new Map();
  for (const stat of ee2Stats.flatMap((x) => x.stats ?? [x])) {
    if (!stat.ref) continue;
    const key = statKey(stat.ref);
    for (const matcher of stat.matchers ?? []) {
      if (!matcher.string || matcher.negate) continue;
      if (!ee2ByKey.has(key)) ee2ByKey.set(key, []);
      const list = ee2ByKey.get(key);
      if (!list.includes(matcher.string)) list.push(matcher.string);
    }
  }

  const toChinese = {};
  const rawZh = new Map();
  const addTemplate = (key, template) => {
    if (!key || !template || key in toChinese) return;
    toChinese[key] = template;
  };

  // --- the 821 keys the mods use: repaired against their real values ------------------------
  let usedMissing = 0;
  const missingKeys = [];
  for (const [key, lineSet] of linesByKey) {
    const lines = [...lineSet].slice(0, 24);
    const expected = (key.match(/#/g) ?? []).length;
    const model = modelFromLines(lines, expected);
    const candidates = [];
    if (key in overrides) candidates.push({ text: overrides[key], source: "override" });

    const ids = modData.trade?.[key];
    if (ids) {
      const all = [];
      if (ids.e) all.push(`explicit.stat_${ids.e}`);
      if (ids.el) all.push(`explicit.stat_${ids.el}`);
      for (const id of ids.ex ?? []) all.push(`explicit.stat_${id}`);
      if (ids.i) all.push(`implicit.stat_${ids.i}`);
      if (ids.il) all.push(`implicit.stat_${ids.il}`);
      if (ids.s) all.push(ids.s);
      for (const id of all) {
        const zh = tsZhById.get(id);
        const en = tsEnById.get(id);
        if (zh && en && statKey(en) === key) candidates.push({ text: zh, source: "trade-stats-id" });
      }
    }
    for (const entry of tsEnByKey.get(key) ?? []) {
      const zh = tsZhById.get(entry.id);
      if (zh) candidates.push({ text: zh, source: "trade-stats-key" });
    }
    for (const zh of ee2ByKey.get(key) ?? []) candidates.push({ text: zh, source: "ee2" });

    const best = bestTemplate(key, candidates, model);
    if (!best) {
      usedMissing++;
      missingKeys.push(key);
      continue;
    }
    addTemplate(key, best.template);
    for (const candidate of candidates) {
      const zk = zhStatKey(candidate.text);
      if (zk && !rawZh.has(zk)) rawZh.set(zk, key);
    }
  }

  // --- the rest of the official trade stats and EE2 stats (unique lines, listings…) ---------
  const extra = (key, zh, source) => {
    if (!key || key in toChinese) return;
    const model = modelFromEnglish(source);
    const repaired = repairTemplate(zh, model);
    if (!repaired.template) return;
    if (repaired.unmappedVars > 0) return;
    // A template with no placeholder for a varying English value would show one fixed number.
    if (repaired.missing.length > 0) return;
    addTemplate(key, repaired.template);
    const zk = zhStatKey(zh);
    if (zk && !rawZh.has(zk)) rawZh.set(zk, key);
  };

  let skipped = 0;
  for (const entry of tradeStatsEn) {
    const key = statKey(entry.text);
    if (!key || key in toChinese) continue;
    const zh = tsZhById.get(entry.id);
    if (!zh) continue;
    extra(key, zh, entry.text);
  }
  for (const entry of ee2Stats.flatMap((x) => x.stats ?? [x])) {
    if (!entry.ref) continue;
    const key = statKey(entry.ref);
    if (!key || key in toChinese) continue;
    for (const matcher of entry.matchers ?? []) {
      if (!matcher.string || matcher.negate) continue;
      extra(key, matcher.string, entry.ref);
      if (key in toChinese) break;
    }
  }

  // --- reverse lookup: normalised Chinese text -> English stat key ---------------------------
  const toEnglish = {};
  for (const [key, template] of Object.entries(toChinese)) {
    const zk = zhStatKey(template);
    if (zk && !(zk in toEnglish)) toEnglish[zk] = key;
  }
  for (const [zk, key] of rawZh) if (!(zk in toEnglish)) toEnglish[zk] = key;
  for (const [key, zh] of Object.entries(overrides)) {
    const zk = zhStatKey(zh);
    if (zk && !(zk in toEnglish)) toEnglish[zk] = key;
  }
  // Several English stats can share one Chinese text ("增加#%暈眩累積": causes #% increased
  // stun buildup / #% increased stun buildup). Keep every candidate so the trade search can
  // search all of their stat ids instead of silently picking the wrong one.
  const candidatesByZh = new Map();
  const addCandidate = (zk, key) => {
    if (!zk || !key) return;
    if (!candidatesByZh.has(zk)) candidatesByZh.set(zk, []);
    const list = candidatesByZh.get(zk);
    if (!list.includes(key)) list.push(key);
  };
  for (const [key, template] of Object.entries(toChinese)) addCandidate(zhStatKey(template), key);
  for (const [zk, key] of rawZh) addCandidate(zk, key);
  for (const [key, zh] of Object.entries(overrides)) addCandidate(zhStatKey(zh), key);
  const toEnglishAll = {};
  for (const [zk, keys] of candidatesByZh) if (keys.length > 1) toEnglishAll[zk] = keys;
  const conflictingStatIds = [...candidatesByZh.values()].filter(
    (keys) => keys.length > 1 && new Set(keys.map((key) => JSON.stringify(modData.trade?.[key] ?? null))).size > 1,
  ).length;

  report.stats = {
    used: linesByKey.size,
    translated: linesByKey.size - usedMissing,
    missing: missingKeys,
    overrides: Object.keys(overrides).length,
    positional: Object.values(toChinese).filter((t) => t.includes("#{")).length,
    toChinese: Object.keys(toChinese).length,
    toEnglish: Object.keys(toEnglish).length,
    synonymGroups: Object.keys(toEnglishAll).length,
    conflictingStatIds,
  };
  void skipped;
  return { toChinese, toEnglish, toEnglishAll };
}

/**
 * Builds the `zh` block of mod-data.json from the downloaded reference data.
 * `sources` carries the parsed Sidekick, EE2 and official Trade API files.
 */
export function createChineseData(modData, sources) {
  const overrides = sources.overrides ?? {};
  const report = {};

  const { bases, names, englishNames, baseToZh } = buildNames(modData, sources);
  const { itemClasses, classNames } = buildClasses(sources);
  const properties = buildProperties(sources);
  const { toChinese, toEnglish, toEnglishAll } = buildStats(modData, sources, overrides, report);

  const baseNames = Object.keys(modData.bases);
  const missingBases = baseNames.filter((name) => !baseToZh.has(name));
  const tradeBases = modData.tradeBases ?? [];
  const missingTradeBases = tradeBases.filter((name) => !baseToZh.has(name));
  const needed = neededNames(modData);
  const missingNames = [...needed].filter((name) => !names[name]);

  report.bases = { total: baseNames.length, translated: baseNames.length - missingBases.length, missing: missingBases };
  report.tradeBases = { total: tradeBases.length, translated: tradeBases.length - missingTradeBases.length, missing: missingTradeBases };
  report.names = { total: needed.size, translated: needed.size - missingNames.length, missing: missingNames };
  report.englishNames = Object.keys(englishNames).length;
  report.itemClasses = Object.keys(itemClasses).length;
  report.properties = Object.keys(properties).length;

  return {
    zh: {
      bases,
      names,
      englishNames,
      toEnglish,
      toEnglishAll,
      toChinese,
      itemClasses,
      classNames,
      properties,
    },
    report,
  };
}
