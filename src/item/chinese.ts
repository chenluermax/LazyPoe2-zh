// Traditional Chinese game client: finds the English base, class and mod names of a Chinese
// item (the mod data is in English), and translates mod texts to Traditional Chinese for display.
// Names and stat texts come from Sidekick and Exiled Exchange 2 (MIT), built from the game and
// the official Trade API.

import { classLabel, familyOf, statKey } from "./french";
import { canSpawn, type ModData } from "./possible-mods";
import type { ParsedItem } from "./parser";

export interface ChineseData {
  /** Traditional Chinese base name -> English base name. */
  bases: Record<string, string>;
  /** English item name (bases, currency, uniques, omens…) -> Traditional Chinese name. */
  names: Record<string, string>;
  /** Traditional Chinese unique name -> English unique name. */
  englishNames?: Record<string, string>;
  /** Traditional Chinese stat key (see zhStatKey) -> English stat key (see statKey). */
  toEnglish: Record<string, string>;
  /** Chinese stat texts shared by several English stats: every candidate key. */
  toEnglishAll?: Record<string, string[]>;
  /** English stat key -> Traditional Chinese text, with "#" for each value. */
  toChinese: Record<string, string>;
  /** Traditional Chinese item class label -> English internal item class label. */
  itemClasses?: Record<string, string>;
  /** English internal item class label -> Traditional Chinese item class label. */
  classNames?: Record<string, string>;
  /** English property label (waystone summary…) -> Traditional Chinese label. */
  properties?: Record<string, string>;
}

/** Stat text normalised for matching Traditional Chinese text across spaces and punctuation. */
export function zhStatKey(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/\s*[—–-]\s*(?:無法變動的值|無法使用的值|unscalable value|valeur non modulable)\s*$/i, "")
    .replace(/#\{\d+\}/g, "#")
    // Parenthesised ranges use "-" in English, but the Chinese client may use "到"/"至".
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

/** Values of an English mod text ("+(80-89)", "48", "(1-4)"…), in order. */
const values = (text: string) =>
  text.match(/[+-]?\(?\d+(?:[.,]\d+)?(?:\s*[-–—~～]\s*[+-]?\d+(?:[.,]\d+)?)?\)?(?:\([^)]*\))?/g) ?? [];

/** Traditional Chinese version of an English mod text, or the English text when unknown. */
export function chineseModText(text: string, zh: ChineseData | undefined): string {
  if (!zh) return text;
  return text
    .split("\n")
    .map((line) => {
      const template = zh.toChinese[statKey(line)];
      if (typeof template !== "string") return line;
      const v = values(line);
      const used = new Set<number>();
      let next = 0;
      return template.replace(/#\{(\d+)\}|#/g, (_, index: string | undefined) => {
        if (index !== undefined) {
          const n = Number(index);
          used.add(n);
          next = Math.max(next, n + 1);
          return v[n] ?? `#{${index}}`;
        }
        let i = next;
        while (used.has(i)) i++;
        used.add(i);
        next = i + 1;
        return v[i] ?? "#";
      });
    })
    .join("\n");
}

const compact = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/\s+/g, "");

const reverseCache = new WeakMap<ChineseData, Map<string, string>>();

/** English name of a Chinese item name (currency, omen, essence, unique…): exact, both maps. */
export function chineseNameToEnglish(label: string, zh: ChineseData): string | undefined {
  const direct = zh.bases[label] ?? zh.englishNames?.[label];
  if (direct) return direct;
  let reverse = reverseCache.get(zh);
  if (!reverse) {
    reverse = new Map();
    for (const [english, chinese] of Object.entries(zh.names)) if (!reverse.has(chinese)) reverse.set(chinese, english);
    reverseCache.set(zh, reverse);
  }
  return reverse.get(label);
}

/** English base of a Chinese name line (magic items wrap it with affix names). */
export function chineseBase(label: string, zh: ChineseData): string | undefined {
  const direct = zh.bases[label];
  if (direct) return direct;
  const wanted = compact(label);
  let best: string | undefined;
  let bestLength = 0;
  for (const [name, english] of Object.entries(zh.bases)) {
    const key = compact(name);
    if (key.length > bestLength && wanted.includes(key)) {
      best = english;
      bestLength = key.length;
    }
  }
  return best;
}

/** Every English stat key a line from a Traditional Chinese client can stand for. */
export function englishStatKeys(text: string, zh: ChineseData | undefined): string[] {
  if (!zh) return [];
  const key = zhStatKey(text);
  const primary = zh.toEnglish[key];
  const all = zh.toEnglishAll?.[key] ?? [];
  return primary ? [primary, ...all.filter((candidate) => candidate !== primary)] : all;
}

/** English stat key of a line copied from a Traditional Chinese client, else its normal key. */
export function englishStatKey(text: string, zh: ChineseData | undefined): string {
  if (!zh) return statKey(text);
  return englishStatKeys(text, zh)[0] ?? statKey(text);
}

/**
 * Rewrites a Traditional Chinese item in place so the rest of the app can use it: English base,
 * item class, unique name and affix names. Display texts stay Traditional Chinese.
 */
export function resolveChinese(item: ParsedItem, data: ModData): ParsedItem {
  const zh = data.zh;
  if (item.language !== "zh" || !zh) return item;
  const base = chineseBase(item.baseType, zh) ?? chineseNameToEnglish(item.baseType, zh);
  if (base) {
    item.baseLabel = item.baseType;
    item.baseType = base;
  }
  if (item.name && item.rarity === "Unique") {
    const english = zh.englishNames?.[item.name] ?? chineseNameToEnglish(item.name, zh);
    if (english) {
      item.nameLabel = item.name;
      item.name = english;
    }
  }
  const repoeClass = base ? data.bases[base]?.itemClass : undefined;
  if (repoeClass) item.itemClass = classLabel(repoeClass);
  else if (zh.itemClasses?.[item.itemClass]) item.itemClass = zh.itemClasses[item.itemClass];
  const baseDef = base ? data.bases[base] : undefined;
  // The tier in the advanced copy is the base's own tier family (a base can lack some tiers
  // other bases have: the 2nd tier on Utility Wraps is Unreal, not the global 2nd tier).
  const pool = baseDef ? [...data.mods.filter((m) => canSpawn(m, baseDef)), ...data.desecrated] : [...data.mods, ...data.desecrated];
  for (const mod of item.mods) {
    if (mod.kind !== "prefix" && mod.kind !== "suffix") continue;
    const keys = mod.lines.map((line) => englishStatKey(line, zh));
    const family = familyOf(pool, mod.kind, keys);
    const def = mod.tier ? family[mod.tier - 1] : family[0];
    if (def) mod.name = def.name;
  }
  return item;
}

/** Traditional Chinese name of an English item/base/currency name. */
export const chineseGameName = (english: string, zh: ChineseData | undefined) => zh?.names[english] ?? english;
