// Parser for Path of Exile 2 clipboard text in English, French, Spanish and Traditional Chinese.
// Supports the advanced copy (Ctrl+Alt+C), which annotates each modifier
// with its affix type, name, tier and tags. A French or Chinese item keeps its own texts
// for display; french.ts / chinese.ts then find its English base and mod names.

import { parseWeaponStats, type WeaponStats } from "./weapon";
import kalguuran from "../data/kalguuran-skills.json";

export type ModKind = "prefix" | "suffix" | "implicit" | "unique" | "other";

export interface ParsedMod {
  kind: ModKind;
  /** Extra words before "Prefix/Suffix Modifier", e.g. "Desecrated". */
  qualifier?: string;
  /** Affix name, e.g. "Minstrel's". */
  name?: string;
  tier?: number;
  tags: string[];
  /** Stat lines, as shown in game (a hybrid mod has several). */
  lines: string[];
}

export type GameLanguage = "en" | "fr" | "es" | "zh";

export interface Defences {
  armour?: number;
  evasion?: number;
  energyShield?: number;
}

/** Defence lines of the properties section, English, French or Traditional Chinese. */
export const DEFENCE_LINES: [keyof Defences, RegExp][] = [
  ["armour", /^(?:Armour|Armadura|Armure|護甲值)\s*[:：]\s*(\d+)/],
  ["evasion", /^(?:Evasion Rating|Índice de evasión|Score d['’][ée]vasion|[ÉE]vasion|閃避值)\s*[:：]\s*(\d+)/],
  ["energyShield", /^(?:Energy Shield|Escudo de energía|Bouclier d['’][ée]nergie|能量護盾)\s*[:：]\s*(\d+)/],
];

export interface ParsedItem {
  /** Language of the game client that copied the item. */
  language?: GameLanguage;
  /** Item class as shown in game (in the game's language). */
  itemClassLabel?: string;
  /** Base name as shown in game, for French items. */
  baseLabel?: string;
  /** Rare/unique name as shown in game, when rewritten to English for the trade site. */
  nameLabel?: string;
  itemClass: string;
  rarity: string;
  /** Rare/unique name. Undefined for normal and magic items. */
  name?: string;
  /** Base type for normal/rare/unique items; full name line for magic items. */
  baseType: string;
  itemLevel?: number;
  /** "Requires: Level 61": the character level needed to use it. */
  requiredLevel?: number;
  quality?: number;
  /** Catalyst category as copied, distinct from ordinary equipment quality. */
  qualityType?: string;
  /** Socket count only; clipboard S markers do not identify the installed augments. */
  augmentSockets?: number;
  gem?: { kind: "skill" | "support"; level?: number; supportSockets?: number; kalguuran?:boolean; augmentedLevel?:boolean };
  corrupted: boolean;
  /** Sanctified (Omen of Sanctification) or Mirrored: can't be modified any more. */
  sanctified?: boolean;
  mirrored?: boolean;
  unidentified: boolean;
  /** Tier shown on some unidentified items, e.g. "Unidentified (Tier 2)"; gone once identified. */
  unidentifiedTier?: number;
  /** True when the text comes from the advanced copy (Ctrl+Alt+C). */
  isAdvancedCopy: boolean;
  runes: string[];
  enchants: string[];
  /** "Grants Skill: Level 17 Withering Presence" lines (some uniques), outside the modifiers. */
  grantedSkills?: string[];
  grantedSkillLevels?: { name: string; level: number }[];
  /** Allocated notables outside the modifiers (Distorted Amulet). Anointed ones are in `enchants`. */
  allocations?: string[];
  mods: ParsedMod[];
  /** Damage and attack speed, for weapons. */
  weapon?: WeaponStats;
  /** Armour, evasion and energy shield as shown (quality and the item's mods included). */
  defences?: Defences;
  /** The properties section's lines as shown ("Monster Pack Size: +17% (augmented)"…). */
  properties?: string[];
  /** Stackable items (currency, essences…): how many are in the stack. */
  stackSize?: number;
}

/** "Grants Skill: Level 17 X", as the game and the official trade site write it; in Spanish the level comes last. */
const SKILL_LINE =
  /^(?:Grants Skill|Conf[èe]re la comp[ée]tence|Octroie l['’]Aptitude|Otorga la habilidad|賦予技能)\s*[:：]\s*(.+)$/i;
const SKILL_LEVEL = /^(?:Level|Niveau|Nivel|等級)\s+(\d+)\s+(.+)$/i;
const SKILL_LEVEL_LAST = /^(.+?) de nivel (\d+)(\s*\([^)]*\))?$/i;
/** The skill a line grants and its level; `level` undefined when the line has none. */
export function grantedSkill(line: string): { name: string; level?: number } | undefined {
  const said = SKILL_LINE.exec(line)?.[1];
  if (!said) return undefined;
  const first = SKILL_LEVEL.exec(said);
  if (first) return { name: first[2]!, level: Number(first[1]) };
  const last = SKILL_LEVEL_LAST.exec(said);
  // "(augmented)" stays with the name, as when the level comes first.
  return last ? { name: last[1]! + (last[3] ?? ""), level: Number(last[2]) } : { name: said };
}
/** The same line at another level, in its own language. */
export const withSkillLevel = (line: string, level: number) =>
  line.replace(/((?:Level|Niveau|Nivel|等級)\s+)\d+/i, `$1${level}`);

export const SECTION_SEPARATOR = "--------";

const MOD_HEADER =
  /^\{ (?:(.+?) )?(Prefix|Suffix|Implicit|Unique) Modifier(?: "([^"]*)")?(?: \((?:Tier|Rank): (\d+)\))?(?: [—–-] (.+?))? \}$/;

/** Words of the copied text, per game language. */
interface Labels {
  itemClass: RegExp;
  rarity: RegExp;
  itemLevel: RegExp;
  quality: RegExp;
  corrupted: string;
  sanctified: string;
  mirrored: string;
  unidentified: string;
  rarities: Record<string, string>;
}

const LABELS: Record<GameLanguage, Labels> = {
  en: {
    itemClass: /^Item Class: (.+)$/,
    rarity: /^Rarity: (.+)$/,
    itemLevel: /^Item Level: (\d+)/,
    quality: /^Quality: \+(\d+)%/,
    corrupted: "Corrupted",
    sanctified: "Sanctified",
    mirrored: "Mirrored",
    unidentified: "Unidentified",
    rarities: {},
  },
  es: {
    itemClass: /^Clase de objeto: (.+)$/, rarity: /^Rareza: (.+)$/,
    itemLevel: /^Nivel de objeto: (\d+)/, quality: /^Calidad: \+(\d+)%/,
    corrupted: "Corrupto", sanctified: "Santificado", mirrored: "Reflejado", unidentified: "Sin identificar",
    rarities: { Normal: "Normal", Mágico: "Magic", Raro: "Rare", Único: "Unique" },
  },
  fr: {
    itemClass: /^Classe d['’]objet ?: (.+)$/,
    rarity: /^Raret[ée] ?: (.+)$/,
    itemLevel: /^Niveau de l['’]objet ?: (\d+)/,
    quality: /^Qualit[ée] ?: \+(\d+)%/,
    corrupted: "Corrompu",
    sanctified: "Sanctifié",
    mirrored: "Reflété",
    unidentified: "Non identifié",
    rarities: { Normal: "Normal", Magique: "Magic", Rare: "Rare", Unique: "Unique" },
  },
  zh: {
    itemClass: /^(?:物品種類|物品類別|物品种类|物品类别)\s*[:：]\s*(.+)$/,
    rarity: /^稀有度\s*[:：]\s*(.+)$/,
    itemLevel: /^(?:物品等級|物品等级)\s*[:：]\s*(\d+)/,
    quality: /^(?:品質|品质)\s*[:：]\s*\+?\s*(\d+)\s*%/,
    corrupted: "已汙染",
    sanctified: "聖化的",
    mirrored: "已複製",
    unidentified: "未鑑定",
    rarities: {
      Normal: "Normal",
      中: "Normal",
      普通: "Normal",
      魔法: "Magic",
      稀有: "Rare",
      傳奇: "Unique",
      通貨: "Currency",
      寶石: "Gem",
      命運卡: "Divination Card",
      任務: "Quest",
    },
  },
};

/**
 * Localized modifier header, e.g. { Préfixe : « Name » (Palier : 7) — Vie }. Read loosely
 * (words in any order), since the exact layout varies with the qualifiers.
 */
function localizedModHeader(line: string): RegExpExecArray | null {
  const outer = /^\{ (.+) \}$/.exec(line);
  if (!outer) return null;
  const [body, tags] = outer[1].split(" — ");
  const kind = /pr[ée]fixe|prefijo/i.test(body)
    ? "Prefix"
    : /suffixe|sufijo/i.test(body)
      ? "Suffix"
      : /implicite|implícito/i.test(body)
        ? "Implicit"
        : /unique|único/i.test(body)
          ? "Unique"
          : undefined;
  if (!kind) return null;
  const qualifiers = [
    /fissur[ée]|fracturado/i.test(body) ? "Fractured" : "",
    /profan[ée]|profanado/i.test(body) ? "Desecrated" : "",
    /artisanat|fabricación/i.test(body) ? "Crafted" : "",
  ].filter(Boolean);
  const name = /[«"]\s*([^»"]+?)\s*[»"]/.exec(body)?.[1];
  const tier = /(?:Palier|Rang|Grado) ?: ?(\d+)/.exec(body)?.[1];
  const match = [line, qualifiers.join(" ") || undefined, kind, name, tier, tags] as unknown as RegExpExecArray;
  return match;
}

/** Traditional Chinese modifier header, e.g. { 前綴 "Minstrel's" (階層：2) — 生命 }. */
function chineseModHeader(line: string): RegExpExecArray | null {
  const outer = /^\{ ?(.*?) ?\}$/.exec(line);
  if (!outer) return null;
  const parts = outer[1].split(/\s*[—–]\s*/);
  const body = parts[0];
  const tags = parts.slice(1).join(" — ");
  const kind = /前綴/.test(body)
    ? "Prefix"
    : /後綴/.test(body)
      ? "Suffix"
      : /固定詞綴|固定|汙染附魔|污染附魔/.test(body)
        ? "Implicit"
        : /傳奇詞綴|傳奇/.test(body)
          ? "Unique"
          : /附魔|工藝|瓦爾/.test(body)
            ? "Other"
            : undefined;
  if (!kind) return null;
  const qualifiers = [
    /已破裂|已破碎/.test(body) ? "Fractured" : "",
    /已褻瀆|褻瀆/.test(body) ? "Desecrated" : "",
    /已工藝|工藝/.test(body) ? "Crafted" : "",
  ].filter(Boolean);
  const name = /"([^"]*)"|「([^」]*)」|“([^”]*)”/.exec(body);
  const tier = /(?:階層|階級)\s*[:：]\s*(\d+)/.exec(body)?.[1];
  return [line, qualifiers.join(" ") || undefined, kind, name?.[1] ?? name?.[2] ?? name?.[3], tier, tags] as unknown as RegExpExecArray;
}

export function parseItem(text: string): ParsedItem | null {
  const lines = text.replace(/[\uFEFF\u200B]/g, "").replace(/\r/g, "").split("\n").map((l) => l.trimEnd());
  const sections: string[][] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (line === SECTION_SEPARATOR) {
      sections.push(current);
      current = [];
    } else if (line !== "") {
      current.push(line);
    }
  }
  sections.push(current);

  const header = (sections[0] ?? []).map((l) => l.trimStart());
  const language =
    (Object.keys(LABELS) as GameLanguage[]).find((lang) => header.some((l) => LABELS[lang].itemClass.test(l))) ??
    (header.includes("Rarity: Gem") &&
    sections.some((s) => s.some((l) => l.startsWith("Place one or more Skill Gems into this Meta Gem")))
      ? "en"
      : undefined);
  if (!language) return null;
  const labels = LABELS[language];
  const find = (re: RegExp) => header.map((l) => re.exec(l)?.[1]).find(Boolean)?.trim();
  const itemClass = find(labels.itemClass) ?? (header.includes("Rarity: Gem") ? "Skill Gems" : undefined);
  const rarityText = find(labels.rarity);
  if (!itemClass || !rarityText) return null;
  const rarity = labels.rarities[rarityText] ?? rarityText;

  const nameLines = header.filter((l) => !labels.itemClass.test(l) && !labels.rarity.test(l));
  const item: ParsedItem = {
    language,
    itemClassLabel: itemClass,
    itemClass,
    rarity,
    name: nameLines.length >= 2 ? nameLines[0] : undefined,
    baseType: nameLines[nameLines.length - 1] ?? "",
    corrupted: false,
    unidentified: false,
    isAdvancedCopy: false,
    runes: [],
    enchants: [],
    mods: [],
  };
  if(["Skill Gems","Support Gems"].includes(itemClass)) item.gem={kind:itemClass==="Support Gems"?"support":"skill"};
  if(item.gem?.kind==="skill" && kalguuran.skills.includes(item.baseType)) item.gem.kalguuran=true;

  for (const section of sections.slice(1)) {
    parseSection(section, item, labels);
  }
  // The properties section comes first, before any modifier.
  if (sections[1] && !sections[1].some((l) => /^\{ /.test(l))) item.properties = [...sections[1]];
  item.weapon = sections[1] ? parseWeaponStats(sections[1]) : undefined;
  for (const line of sections[1] ?? []) {
    for (const [key, re] of DEFENCE_LINES) {
      const m = re.exec(line.trim());
      if (m) (item.defences ??= {})[key] = Number(m[1]);
    }
  }
  return item;
}

function parseSection(section: string[], item: ParsedItem, labels: Labels): void {
  if (section.length === 0) return;

  for (const line of section) {
    if(item.gem){
      const level=/^(?:Level|Niveau|Nivel)\s*:\s*(\d+)/.exec(line);
      if(level) { item.gem.level=Number(level[1]); if(/\(augmented\)/.test(line))item.gem.augmentedLevel=true; }
      const support=/^(?:Sockets|Engarces|Ch[âa]sses)\s*:\s*((?:G\s*)+)$/.exec(line);
      if(support) item.gem.supportSockets=(support[1].match(/G/g)??[]).length;
    }
    const itemLevel = labels.itemLevel.exec(line);
    if (itemLevel) item.itemLevel = Number(itemLevel[1]);
    // "Requires: Level 61, 42 Dex" (French: "Nécessite : Niveau 61", Chinese: "需求: 等級 61"),
    // or a "Requirements:" section with a "Level: 61" line.
    const required =
      /^(?:Requires|Requirements|Requiere|N[ée]cessite|Requiert|Pr[ée]requis|需求)\s*[:：]?\s*(?:Level|Niveau|Nivel|等級)\s*[:：]?\s*(\d+)/i.exec(line) ??
      (/^(?:Requirements|Requiere|Pr[ée]requis|N[ée]cessite|需求)\s*[:：]?$/i.test(section[0])
        ? /^(?:Level|Niveau|Nivel|等級)\s*[:：]\s*(\d+)/i.exec(line)
        : null);
    if (required) item.requiredLevel = Number(required[1]);
    const stack = /^(?:Stack Size|Taille de la pile|Taille de pile|Taille de l['’]ensemble|Tamaño de la pila|堆疊數量)\s*[:：]\s*([\d\s.,\u00a0]+)\//.exec(line);
    if (stack) item.stackSize = Number(stack[1].replace(/[\s.,\u00a0]/g, ""));
    const quality = labels.quality.exec(line);
    if (quality) item.quality = Number(quality[1]);
    const catalyst = /^(?:Quality|Qualit[ée]|Calidad|品質)\s*\(([^)]+)\)\s*:\s*\+(\d+)%/.exec(line);
    if (catalyst) {
      item.qualityType = catalyst[1];
      item.quality = Number(catalyst[2]);
    }
    const sockets = /^(?:Sockets|Engarces|Ch[âa]sses)\s*:\s*(.*?)\s*$/.exec(line);
    if (sockets && /^(?:S\s*)*$/.test(sockets[1])) item.augmentSockets = (sockets[1].match(/S/g) ?? []).length;
    if (sameStatus(line, labels.corrupted)) item.corrupted = true;
    if (sameStatus(line, labels.sanctified)) item.sanctified = true;
    if (sameStatus(line, labels.mirrored)) item.mirrored = true;
    if (
      line === labels.unidentified ||
      line.startsWith(`${labels.unidentified} (`) ||
      line.startsWith(`${labels.unidentified}（`)
    ) {
      item.unidentified = true;
      const tier = /[（(]\s*(?:Tier|Palier|Rang|Grado|階層|階級)\s*[:：]?\s*(\d+)\s*[）)]$/.exec(line);
      if (tier) item.unidentifiedTier = Number(tier[1]);
    }
  }

  const headerOf = (line: string) => {
    if (item.language === "zh") return chineseModHeader(line) ?? MOD_HEADER.exec(line);
    if (item.language === "en") return MOD_HEADER.exec(line);
    return localizedModHeader(line);
  };
  // Lines under a modifier header belong to that modifier: only the ones before it are read here.
  const firstHeader = section.findIndex((l) => headerOf(l));
  const loose = (firstHeader < 0 ? section : section.slice(0, firstHeader)).filter((l) => /^(?:Allocates |配置).+/.test(l));
  const anointed = loose.filter((l) => l.endsWith(" (enchant)"));
  item.enchants.push(...anointed.map((l) => stripSuffix(l, " (enchant)")));
  const allocations = loose.filter((l) => !anointed.includes(l));
  if (allocations.length) item.allocations = [...new Set([...(item.allocations ?? []), ...allocations])];
  if (section.some((l) => headerOf(l))) {
    item.isAdvancedCopy = true;
    parseAdvancedMods(section, item, headerOf);
    return;
  }

  // Sections without modifier headers: granted skills, runes, enchants, or plain (simple copy) mods.
  const skills = section.filter((l) => grantedSkill(l));
  if (skills.length) item.grantedSkills = [...(item.grantedSkills ?? []), ...skills];
  for(const line of skills){
    const skill=grantedSkill(line);
    if(skill?.level!==undefined) (item.grantedSkillLevels??=[]).push({name:skill.name,level:skill.level});
  }
  if (section.every((l) => l.endsWith(" (rune)"))) {
    item.runes.push(...section.map((l) => stripSuffix(l, " (rune)")));
  } else if (section.every((l) => l.endsWith(" (enchant)"))) {
    item.enchants.push(...section.filter((l) => !anointed.includes(l)).map((l) => stripSuffix(l, " (enchant)")));
  }
}

/** Status lines are exact; tolerate the two common Traditional variants of "corrupted". */
function sameStatus(line: string, label: string): boolean {
  return line === label || line.replace(/污/g, "汙") === label;
}

function parseAdvancedMods(section: string[], item: ParsedItem, headerOf: (l: string) => RegExpExecArray | null): void {
  let mod: ParsedMod | undefined;
  for (const line of section) {
    const header = headerOf(line);
    if (header) {
      const [, qualifier, kind, name, tier, tags] = header;
      mod = {
        kind: kind.toLowerCase() as ModKind,
        qualifier: qualifier || undefined,
        name: name || undefined,
        tier: tier ? Number(tier) : undefined,
        tags: tags ? tags.split(/\s*[,，]\s*/).filter(Boolean) : [],
        lines: [],
      };
      item.mods.push(mod);
    } else if (mod) {
      mod.lines.push(line);
    }
  }
}

function stripSuffix(line: string, suffix: string): string {
  return line.slice(0, -suffix.length);
}

/**
 * Copied with Ctrl+C instead of Ctrl+Alt+C: affix types and tiers are missing. The advanced
 * copy is recognised by its modifier headers, so a Normal item (no modifiers, hence no
 * headers) is never flagged.
 */
export function isSimpleCopy(item: ParsedItem): boolean {
  // An unidentified item has no modifier to read: that isn't a simple copy.
  return !item.isAdvancedCopy && !item.unidentified && item.rarity !== "Normal";
}

export interface AffixSlots {
  prefixes: { used: number; max: number };
  suffixes: { used: number; max: number };
}

/** True for a Desecrated modifier, revealed or not. */
export const isDesecrated = (mod: ParsedMod) =>
  !!mod.qualifier?.includes("Desecrated") ||
  mod.lines.some((l) => /Unrevealed|Desecrated|Profan|non révél|sin revelar|未揭露|已褻瀆|褻瀆/i.test(l));
/** True for a Desecrated modifier the Well of Souls hasn't revealed yet. */
export const isUnrevealed = (mod: ParsedMod) =>
  isDesecrated(mod) &&
  mod.lines.some((l) => /Unrevealed|non révél|sin revelar|未揭露|^Desecrated (?:Prefix|Suffix)$|^已褻瀆(?:前綴|後綴)?$/i.test(l));
/** The side of a hidden modifier; its text says it when the copy doesn't. */
export const hiddenSide = (mod: ParsedMod): "prefix" | "suffix" =>
  mod.kind === "prefix" || mod.kind === "suffix"
    ? mod.kind
    : mod.lines.some((l) => /pr[ée]fixe?|prefijo|前綴/i.test(l))
      ? "prefix"
      : "suffix";
export const isFractured = (mod: ParsedMod) => !!mod.qualifier?.includes("Fractured");

/**
 * Flasks, charms and relics are Normal or Magic only. Tablets too: only an Atlas passive
 * ("Your Tablets may be upgraded to Rare") can make one Rare, no currency can.
 */
export function canBeRare(item: ParsedItem): boolean {
  return !/\b(Flasks?|Charms?|Tablets?|Relics?)$/.test(item.itemClass);
}

/** "+1 Prefix Modifier allowed", "-1 Suffix Modifier allowed", in the game's three languages. */
const LIMIT_LINES = [
  /^([+-]?\d+)(?:\([^)]*\))? (prefix|suffix) modifiers? allowed\b/i,
  /^([+-]?\d+)(?:\([^)]*\))? modificateurs? (préfixe|suffixe) autorisés?(?![\p{L}])/iu,
  /^([+-]?\d+)(?:\([^)]*\))? modificador(?:es)? de (prefijo|sufijo) permitidos?(?![\p{L}])/iu,
];
/** How many more (or fewer) modifiers of a side these lines allow. */
function limitChange(lines: string[], side: "prefix" | "suffix"): number {
  let n = 0;
  for (const line of lines)
    for (const re of LIMIT_LINES) {
      const m = re.exec(line);
      if (m && /^pr/i.test(m[2]) === (side === "prefix")) n += Number(m[1]);
    }
  return n;
}
/** Astrid's Creativity, in the trade site's own texts; a rune a simulated step socketed starts with its target ("All Equipment: "). */
const CRAFTED_LINES = [
  /^(?:All Equipment: )?Can have (\d+)(?:\([^)]*\))? additional Crafted Modifiers?$/i,
  /^Peut avoir (\d+)(?:\([^)]*\))? Modificateurs? d['’]artisanat supplémentaires?$/i,
  /^Puede tener (\d+)(?:\([^)]*\))? modificador(?:es)? de fabricación adicional(?:es)?$/i,
];
/** Crafted modifiers the item can have: one (GGG, 0.5.0), and what its own lines add. */
export const craftedLimit = (item: ParsedItem) =>
  [...item.mods.flatMap((m) => m.lines), ...item.runes, ...item.enchants].reduce((n, line) => n + Number(CRAFTED_LINES.map((re) => re.exec(line)?.[1]).find(Boolean) ?? 0), 1);
export const craftedCount = (item: ParsedItem) => item.mods.filter((m) => m.qualifier?.includes("Crafted")).length;

/** A modifier that changes how many prefixes or suffixes the item can have. */
export const changesLimits = (mod: ParsedMod) => (["prefix", "suffix"] as const).some((side) => limitChange(mod.lines, side) !== 0);

/**
 * Maximum number of prefixes or suffixes for an item, per crafting rules; a Rare item's own
 * modifiers can change it, each side on its own. On a Magic item, what they do isn't known.
 */
export function maxAffixes(item: ParsedItem, side: "prefix" | "suffix"): number {
  switch (item.rarity) {
    case "Magic":
      return 1;
    case "Rare":
      return Math.max(0, (item.itemClass.endsWith("Jewel") || item.itemClass === "Jewels" ? 2 : 3) + limitChange(item.mods.flatMap((m) => m.lines), side));
    default:
      return 0;
  }
}

export function affixSlots(item: ParsedItem): AffixSlots {
  const count = (kind: ModKind) => item.mods.filter((m) => m.kind === kind).length;
  return {
    prefixes: { used: count("prefix"), max: maxAffixes(item, "prefix") },
    suffixes: { used: count("suffix"), max: maxAffixes(item, "suffix") },
  };
}
