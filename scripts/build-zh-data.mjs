// Builds the Traditional Chinese (`zh`) block of src/data/mod-data.json.
// Sources (all MIT or official): Sidekick, Exiled Exchange 2 and the manual overrides in
// scripts/zh-stat-overrides.json. The runtime app only queries the international server;
// no Taiwanese server endpoint is used here or at runtime.
//
// Usage: node scripts/build-zh-data.mjs [--check]
//   --check  validate the existing zh block without rewriting mod-data.json
// Local reference checkouts are used when present (SIDEKICK_DIR / EE2_DIR override them),
// otherwise the files are downloaded from GitHub.

import { readFile, rename, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createChineseData, neededNames, statKey, zhStatKey } from "./lib/chinese-data.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MOD_DATA = path.join(ROOT, "src/data/mod-data.json");
const OVERRIDES = path.join(ROOT, "scripts/zh-stat-overrides.json");

const SIDEKICK_DIR = process.env.SIDEKICK_DIR ?? "/claude/Sidekick-reference/data/poe2";
const EE2_DIR = process.env.EE2_DIR ?? "/claude/ee2-reference/renderer/public/data/cmn-Hant";
const SIDEKICK_RAW = "https://raw.githubusercontent.com/Sidekick-Poe/Sidekick/main/data/poe2";
const EE2_RAW = "https://raw.githubusercontent.com/Kvan7/Exiled-Exchange-2/master/renderer/public/data/cmn-Hant";
const TRADE_UA = { "User-Agent": "Mozilla/5.0 (LazyPoe2 zh data build)" };

/** Official Traditional Chinese names not yet present in Sidekick or Exiled Exchange 2. */
const NAME_OVERRIDES = {
  "Bloodstone of Sevira": "瑟薇拉的血石",
};

const localOrFetch = async (localPath, url) => {
  if (existsSync(localPath)) return readFile(localPath, "utf8");
  const res = await fetch(url, { headers: TRADE_UA });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
};

const json = (text) => JSON.parse(text);
const ndjson = (text) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));

const sidekick = async (language, file) =>
  json(await localOrFetch(path.join(SIDEKICK_DIR, language, file), `${SIDEKICK_RAW}/${language}/${file}`));
const ee2 = async (file) => ndjson(await localOrFetch(path.join(EE2_DIR, file), `${EE2_RAW}/${file}`));
export const loadSources = async () => {
  const [
    baseEn,
    baseZh,
    itemsEn,
    itemsZh,
    tradeStatsEn,
    tradeStatsZh,
    itemClassesEn,
    itemClassesZh,
    textsEn,
    textsZh,
    ee2Items,
    ee2Stats,
  ] = await Promise.all([
    sidekick("en", "base-items.json"),
    sidekick("zh", "base-items.json"),
    sidekick("en", "items.json"),
    sidekick("zh", "items.json"),
    sidekick("en", "trade-stats.json"),
    sidekick("zh", "trade-stats.json"),
    sidekick("en", "item-classes.json"),
    sidekick("zh", "item-classes.json"),
    sidekick("en", "texts.json"),
    sidekick("zh", "texts.json"),
    ee2("items.ndjson"),
    ee2("stats.ndjson"),
  ]);
  const overrides = json(await readFile(OVERRIDES, "utf8"));
  return {
    baseEn,
    baseZh,
    itemsEn,
    itemsZh,
    tradeStatsEn,
    tradeStatsZh,
    itemClassesEn,
    itemClassesZh,
    textsEn,
    textsZh,
    ee2Items,
    ee2Stats,
    nameOverrides: NAME_OVERRIDES,
    overrides,
  };
};

/** Well-known upstream placeholders that have no Chinese name in any source. */
const EXPECTED_MISSING_BASES = [
  "Temporal Blade",
  "Primordial Blade",
  "DNT-UNUSED",
  "DNT",
];
const isDnt = (name) => /^\[?DNT\b/i.test(name) || /\bDNT-UNUSED\b/i.test(name);

/** Chinese stat texts that stand for several English keys (e.g. local and remote versions). */
const synonymGroups = (zh) => {
  const groups = new Map();
  for (const [key, template] of Object.entries(zh.toChinese ?? {})) {
    const normalized = zhStatKey(template);
    if (!normalized) continue;
    if (!groups.has(normalized)) groups.set(normalized, new Set());
    groups.get(normalized).add(key);
  }
  return [...groups].filter(([, keys]) => keys.size > 1);
};

const conflictingStatIds = (modData, groups) => {
  const signature = (key) => JSON.stringify(modData.trade?.[key] ?? null);
  return groups.filter(([, keys]) => new Set([...keys].map(signature)).size > 1).length;
};

const storedSynonymGroups = (zh) => Object.entries(zh.toEnglishAll ?? {}).map(([normalized, keys]) => [normalized, new Set(keys)]);

/** Stat keys of every mod line the data carries: the ones that must resolve back to a real mod. */
const usedStatKeys = (modData) => {
  const used = new Set();
  const add = (text) => {
    for (const line of String(text ?? "").split("\n")) {
      const key = statKey(line);
      if (key) used.add(key);
    }
  };
  for (const list of [modData.mods, modData.desecrated, modData.corruptions, modData.bloodforged]) {
    for (const mod of list ?? []) add(mod.text);
  }
  for (const essence of modData.essences ?? []) for (const target of essence.targets ?? []) add(target.text);
  return used;
};

export const validate = (data) => {
  const problems = [];
  if (!data.zh) return ["mod-data.json has no zh block"];
  const zh = data.zh;
  const used = usedStatKeys(data);

  const missingUsed = [...used].filter((key) => !zh.toChinese[key]);
  if (missingUsed.length) {
    problems.push(`${missingUsed.length} used stat keys are not translated: ${missingUsed.slice(0, 8).join(", ")}`);
  }

  let broken = 0;
  let synonymCollisions = 0;
  let usedToUnused = 0;
  const samples = [];
  for (const [key, template] of Object.entries(zh.toChinese)) {
    const target = zh.toEnglish[zhStatKey(template)];
    if (!target || !(target in zh.toChinese)) {
      broken++;
      if (samples.length < 8) samples.push(`  ${key} -> ${JSON.stringify(template)} -> ${target}`);
    } else if (target !== key) {
      synonymCollisions++;
      if (used.has(key) && !used.has(target)) {
        usedToUnused++;
        if (samples.length < 8) samples.push(`  used key ${key} resolves to unused ${target} (${JSON.stringify(template)})`);
      }
    }
  }
  if (broken) problems.push(`${broken} Chinese templates have no valid English mapping:\n${samples.join("\n")}`);
  if (usedToUnused) problems.push(`${usedToUnused} mod lines resolve to an unused synonym:\n${samples.join("\n")}`);
  if (synonymCollisions && !usedToUnused && !broken) {
    console.log(`note: ${synonymCollisions} English stat keys share a Chinese text (synonyms); every candidate is kept for trade searches`);
  }

  // A Chinese text shared by several English stats must keep every candidate for the trade search.
  const missingAliases = [];
  for (const [normalized, keys] of synonymGroups(zh)) {
    const stored = new Set(zh.toEnglishAll?.[normalized] ?? []);
    if (!zh.toEnglish?.[normalized]) missingAliases.push(`${normalized} (no primary)`);
    for (const key of keys) if (!stored.has(key)) missingAliases.push(`${normalized} -> ${key}`);
  }
  if (missingAliases.length) {
    problems.push(`${missingAliases.length} synonym stat keys are missing from zh.toEnglishAll: ${missingAliases.slice(0, 8).join(", ")}`);
  }
  for (const [normalized, keys] of Object.entries(zh.toEnglishAll ?? {})) {
    if (!Array.isArray(keys) || keys.length < 2) problems.push(`zh.toEnglishAll[${normalized}] must list at least two keys`);
  }

  // `zh.bases` is the Chinese -> English reverse map and can hold only one English name for the
  // few Chinese base names the game shares; `zh.names` keeps every English -> Chinese name.
  const hasBase = (name) => Boolean(zh.names?.[name] ?? zh.bases?.[name]);
  const missingBases = Object.keys(data.bases).filter((name) => !hasBase(name));
  const unexpectedBases = missingBases.filter((name) => !isDnt(name) && !EXPECTED_MISSING_BASES.includes(name));
  if (unexpectedBases.length) problems.push(`untranslated bases: ${unexpectedBases.join(", ")}`);

  const missingTradeBases = (data.tradeBases ?? []).filter((name) => !hasBase(name));
  if (missingTradeBases.length) {
    problems.push(`untranslated trade bases (${missingTradeBases.length}): ${missingTradeBases.slice(0, 8).join(", ")}`);
  }

  const needed = neededNames(data);
  const missingNames = [...needed].filter((name) => !zh.names?.[name]);
  const unexpectedNames = missingNames.filter((name) => !isDnt(name) && !EXPECTED_MISSING_BASES.includes(name));
  if (unexpectedNames.length) problems.push(`untranslated names: ${unexpectedNames.join(", ")}`);

  for (const key of ["toChinese", "toEnglish", "bases", "names", "classNames", "properties"]) {
    if (!Object.keys(zh[key] ?? {}).length) problems.push(`zh.${key} is empty`);
  }
  return problems;
};

const showReport = (report) => {
  const { stats } = report;
  console.log(`mod stat keys:   ${stats.translated}/${stats.used} translated (${stats.missing.length} missing)`);
  console.log(`  overrides:     ${stats.overrides}`);
  console.log(`  positional #:  ${stats.positional}`);
  console.log(`  toChinese:     ${stats.toChinese}, toEnglish: ${stats.toEnglish}`);
  console.log(`  synonyms:      ${stats.synonymGroups} groups (${stats.conflictingStatIds} with different trade ids)`);
  console.log(`bases:           ${report.bases.translated}/${report.bases.total} (${report.bases.missing.length} missing)`);
  console.log(`trade bases:     ${report.tradeBases.translated}/${report.tradeBases.total}`);
  console.log(`names:           ${report.names.translated}/${report.names.total} (${report.names.missing.length} missing)`);
  console.log(`english uniques: ${report.englishNames}`);
  console.log(`classes:         ${report.itemClasses}, properties: ${report.properties}`);
  if (report.stats.missing.length) console.log("missing stat keys:", report.stats.missing);
  if (report.names.missing.length) console.log("missing names:", report.names.missing);
  if (report.bases.missing.length) console.log("missing bases:", report.bases.missing);
};

const main = async () => {
  const checkOnly = process.argv.includes("--check");
  const modData = json(await readFile(MOD_DATA, "utf8"));

  if (checkOnly) {
    if (!modData.zh) {
      console.error("mod-data.json has no zh block; run npm run data:zh first");
      process.exit(1);
    }
    const zh = modData.zh;
    const hasBase = (name) => Boolean(zh.names?.[name] ?? zh.bases?.[name]);
    const used = usedStatKeys(modData);
    const needed = neededNames(modData);
    const missingNames = [...needed].filter((name) => !zh.names?.[name]);
    const overrides = json(await readFile(OVERRIDES, "utf8"));
    const groups = storedSynonymGroups(zh);
    const report = {
      stats: {
        used: used.size,
        translated: [...used].filter((key) => zh.toChinese[key]).length,
        missing: [...used].filter((key) => !zh.toChinese[key]),
        overrides: Object.keys(overrides).length,
        positional: Object.values(zh.toChinese).filter((t) => t.includes("#{")).length,
        toChinese: Object.keys(zh.toChinese).length,
        toEnglish: Object.keys(zh.toEnglish).length,
        synonymGroups: groups.length,
        conflictingStatIds: conflictingStatIds(modData, groups),
      },
      bases: {
        total: Object.keys(modData.bases).length,
        translated: Object.keys(modData.bases).filter(hasBase).length,
        missing: Object.keys(modData.bases).filter((b) => !hasBase(b)),
      },
      tradeBases: {
        total: modData.tradeBases.length,
        translated: modData.tradeBases.filter(hasBase).length,
        missing: modData.tradeBases.filter((b) => !hasBase(b)),
      },
      names: {
        total: needed.size,
        translated: needed.size - missingNames.length,
        missing: missingNames,
      },
      englishNames: Object.keys(zh.englishNames ?? {}).length,
      itemClasses: Object.keys(zh.itemClasses ?? {}).length,
      properties: Object.keys(zh.properties ?? {}).length,
    };
    showReport(report);
    const problems = validate(modData);
    if (problems.length) {
      console.error("validation failed:\n - " + problems.join("\n - "));
      process.exit(1);
    }
    console.log("zh block is valid");
    process.exit(0);
  }

  console.log("Loading Chinese data sources…");
  const sources = await loadSources();
  console.log("Building zh block…");
  const { zh, report } = createChineseData(modData, sources);
  modData.zh = zh;
  showReport(report);

  const problems = validate(modData);
  if (problems.length) {
    console.error("validation failed:\n - " + problems.join("\n - "));
    process.exit(1);
  }

  await writeFile(`${MOD_DATA}.tmp`, JSON.stringify(modData));
  await rename(`${MOD_DATA}.tmp`, MOD_DATA);
  console.log(`Wrote ${path.relative(ROOT, MOD_DATA)} (zh: ${JSON.stringify(zh).length} bytes)`);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
