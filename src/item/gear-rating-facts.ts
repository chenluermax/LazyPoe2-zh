import { chineseBase } from "./chinese";
import { classLabel, statKey } from "./french";
import type { ListingItem } from "./listing-item";
import { maxAffixes, parseDefences, parseItem, type ParsedItem } from "./parser";
import { canSpawn, findBaseName, type AffixKind, type BaseDef, type ModData, type ModDef } from "./possible-mods";
import { englishStats, lineValue } from "./trade";
import { parseWeaponStats, weaponDps, type WeaponDps } from "./weapon";

export type GearCategory = "attackWeapon" | "casterWeapon" | "bodyArmour" | "helmet" | "gloves" |
  "boots" | "shield" | "focus" | "quiver" | "amulet" | "ring" | "belt" | "jewel";
export type ModifierSource = "explicit" | "fractured" | "crafted" | "desecrated" | "bloodforged" |
  "implicit" | "enchant" | "rune" | "skill";

export interface RatingStat {
  text: string;
  keys: string[];
  value?: number;
  rollRange?: [number, number];
  bonded: boolean;
  recognized: boolean;
}

interface RawGroup {
  source: ModifierSource;
  stats: RatingStat[];
  kind?: AffixKind;
  name?: string;
  tier?: number;
  grouped: boolean;
}

export interface RatingModifier {
  source: ModifierSource;
  stats: RatingStat[];
  kind?: AffixKind;
  tier?: number;
  candidates: ModDef[];
  uncertainGrouping: boolean;
}

export interface GearRatingFacts {
  baseName: string;
  base?: BaseDef;
  category?: GearCategory;
  rarity: string;
  itemLevel?: number;
  unidentified: boolean;
  locked: boolean;
  hasUnmodelledAffixCapacity: boolean;
  affixesPerSide: number;
  modsPresent: boolean;
  modifiers: RatingModifier[];
  dps?: WeaponDps;
  defences?: ParsedItem["defences"];
  properties: string[];
}

const AFFIX_SOURCES = new Set<ModifierSource>(["explicit", "fractured", "crafted", "desecrated", "bloodforged"]);
export const usesAffixSlot = (source: ModifierSource) => AFFIX_SOURCES.has(source);

const SOURCE_MARKER = /\s*\((fractured|crafted|desecrated|bloodforged|implicit|enchant|rune|破裂|破碎|已破裂|已破碎|工藝|已工藝|褻瀆|已褻瀆|固定|附魔|符文)\)\s*$/iu;
const LOCAL_SOURCES: Record<string, ModifierSource> = {
  破裂: "fractured", 破碎: "fractured", 已破裂: "fractured", 已破碎: "fractured",
  工藝: "crafted", 已工藝: "crafted", 褻瀆: "desecrated", 已褻瀆: "desecrated",
  固定: "implicit", 附魔: "enchant", 符文: "rune",
};
export const RECENT_MELEE_PROJECTILE = "#% increased projectile damage if you've dealt a melee hit in the past eight seconds";
const FIXED_STATS: Record<string, string> = {
  "#% increased projectile damage if you've dealt a melee hit in the past # seconds": RECENT_MELEE_PROJECTILE,
  "bow attacks fire an additional arrow": "bow attacks fire # additional arrows",
  "can have # additional crafted modifier": "can have # additional crafted modifiers",
};
const BONDED = /^(?:Bonded|共鳴|連結|羈絆|連繫|共振)\s*[:：]\s*/iu;
const STATUS = /^(?:corrupted|mirrored|sanctified|unidentified|已[污汙]染|已複製|聖化的|未鑑定)$/iu;
const COPY_METADATA = /^(?:Requires|Requirements|Quality|Sockets|Grants Skill|需求|品質|插槽|插孔|賦予技能)\s*[:：]|^(?:Allocates |配置)/iu;
const REMINDER = /^[（(][^\d+−-].*[）)]$/u;
const UNREVEALED = /unrevealed|未揭露|未揭示/i;

const poolIndex = new WeakMap<ModData, {
  revision: string;
  bases: Map<string, CandidatePool>;
  known: Set<string>;
}>();

const familyKey = (def: ModDef) => `${def.domain}:${def.kind}:${def.type}`;

function indexFor(data: ModData) {
  const revision = `${data.version}:${data.generatedAt}`;
  const existing = poolIndex.get(data);
  if (existing?.revision === revision) return existing;
  const known = new Set([
    ...Object.keys(data.trade ?? {}),
    ...Object.keys(data.zh?.toChinese ?? {}),
    "can have # additional crafted modifiers",
    "gain #% of damage as extra damage of all elements",
  ]);
  for (const def of [...data.mods, ...data.desecrated, ...data.corruptions, ...(data.bloodforged ?? [])]) {
    for (const line of def.text.split("\n")) known.add(statKey(line));
  }
  for (const essence of data.essences) {
    for (const target of essence.targets) {
      for (const line of target.text.split("\n")) known.add(statKey(line));
    }
  }
  const next = { revision, known, bases: new Map<string, CandidatePool>() };
  poolIndex.set(data, next);
  return next;
}

interface CandidatePool {
  byFirstStat: Map<string, ModDef[]>;
  tiers: Map<string, number>;
}

function candidateIndex(baseName: string, base: BaseDef, data: ModData): CandidatePool {
  const bases = indexFor(data).bases;
  const existing = bases.get(baseName);
  if (existing) return existing;
  const byFirstStat = new Map<string, ModDef[]>();
  const tiers = new Map<string, number>();
  const tierCounts = new Map<string, number>();
  const defs = [...data.mods, ...data.desecrated, ...(data.bloodforged ?? [])].filter((def) => canSpawn(def, base))
    .sort((left, right) => right.level - left.level);
  for (const def of defs) {
    const key = statKey(def.text.split("\n")[0]);
    const matches = byFirstStat.get(key) ?? [];
    matches.push(def);
    byFirstStat.set(key, matches);
    const family = familyKey(def);
    const tier = (tierCounts.get(family) ?? 0) + 1;
    tierCounts.set(family, tier);
    tiers.set(def.id, tier);
  }
  const result = { byFirstStat, tiers };
  bases.set(baseName, result);
  return result;
}

function normalizedStat(raw: string, data: ModData): RatingStat {
  const clean = raw.normalize("NFKC").replace(SOURCE_MARKER, "").trim();
  const body = clean.replace(BONDED, "");
  const keys = [...new Set(englishStats(body, data).map((key) =>
    Object.prototype.hasOwnProperty.call(FIXED_STATS, key) ? FIXED_STATS[key] : key))];
  const fixedArrow = /^(?:bow attacks fire an additional arrow|弓的攻擊額外發射一支箭矢)$/iu.test(body);
  if (fixedArrow && !keys.includes("bow attacks fire # additional arrows")) keys.push("bow attacks fire # additional arrows");
  const { value, range } = lineValue(keys.includes(RECENT_MELEE_PROJECTILE) ?
    body.replace(/(?:在)?過去\s*\d+\s*秒內/u, "") : body);
  const known = indexFor(data).known;
  return {
    text: clean,
    keys,
    value: fixedArrow ? 1 : value,
    rollRange: range,
    bonded: clean !== body,
    recognized: fixedArrow || keys.some((key) => known.has(key)),
  };
}

function sourceOf(text: string, fallback: ModifierSource = "explicit"): ModifierSource {
  const marker = SOURCE_MARKER.exec(text.normalize("NFKC"))?.[1]?.toLowerCase();
  return marker ? LOCAL_SOURCES[marker] ?? marker as ModifierSource : fallback;
}

function qualifierSource(qualifier?: string): ModifierSource {
  if (/fractured/i.test(qualifier ?? "")) return "fractured";
  if (/desecrated/i.test(qualifier ?? "")) return "desecrated";
  if (/crafted/i.test(qualifier ?? "")) return "crafted";
  if (/bloodforged/i.test(qualifier ?? "")) return "bloodforged";
  return "explicit";
}

function groupOf(lines: string[], source: ModifierSource, data: ModData, fields: Partial<RawGroup> = {}): RawGroup | undefined {
  const stats = lines.map((line) => line.trim()).filter((line) => line && !REMINDER.test(line))
    .map((line) => normalizedStat(line, data));
  return stats.length ? { source, stats, grouped: false, ...fields } : undefined;
}

function clipboardGroups(item: ParsedItem, data: ModData): RawGroup[][] {
  const groups: RawGroup[][] = [];
  const add = (group?: RawGroup) => { if (group) groups.push([group]); };
  for (const mod of item.mods) {
    if (mod.kind === "unique") continue;
    const kind = mod.kind === "prefix" || mod.kind === "suffix" ? mod.kind : undefined;
    const inferred = sourceOf(mod.lines[0] ?? "", qualifierSource(mod.qualifier));
    const source = mod.kind === "implicit" ? "implicit" : mod.kind === "other" && inferred === "explicit" ? "enchant" : inferred;
    add(groupOf(mod.lines, source, data, { kind, name: mod.name, tier: mod.tier, grouped: true }));
  }
  for (const [source, lines] of [["rune", item.runes], ["enchant", item.enchants], ["skill", item.grantedSkills ?? []]] as const) {
    for (const line of lines) add(groupOf([line], source, data, { grouped: true }));
  }
  for (const section of item.untypedModSections ?? []) {
    const loose = section.flatMap((line) => {
      if (STATUS.test(line) || COPY_METADATA.test(line)) return [];
      const source = sourceOf(line);
      const group = groupOf([line], source, data, { grouped: !usesAffixSlot(source) });
      return group ? [group] : [];
    });
    if (loose.length) groups.push(loose);
  }
  return groups;
}

function listingGroups(item: ListingItem, data: ModData): RawGroup[][] {
  const sections = item.modifierGroups ?? item.sections.flatMap((section) =>
    section.lines.map((line) => ({ kind: section.kind, lines: [line], grouped: false })),
  );
  const groups: RawGroup[][] = [];
  let lastSource: ModifierSource | undefined;
  let pending: RawGroup[] = [];
  for (const entry of sections) {
    const tier = /^([PS])(\d+)$/.exec(entry.lines[0]?.tier ?? "");
    const kind = tier?.[1] === "P" ? "prefix" : tier?.[1] === "S" ? "suffix" : undefined;
    if (entry.grouped) {
      pending = [];
      const group = groupOf(entry.lines.map(({ text }) => text), entry.kind, data, { kind, tier: tier ? Number(tier[2]) : undefined, grouped: true });
      if (group) groups.push([group]);
    } else {
      const loose = entry.lines.flatMap(({ text }, index) => {
        const group = groupOf([text], entry.kind, data, index === 0 ? { kind, tier: tier ? Number(tier[2]) : undefined } : {});
        return group ? [group] : [];
      });
      if (!loose.length) continue;
      if (!pending.length || lastSource !== entry.kind) {
        pending = [];
        groups.push(pending);
      }
      pending.push(...loose);
      lastSource = entry.kind;
    }
  }
  return groups;
}

function fitsObservedRoll(stat: RatingStat, line: string): boolean {
  const definition = lineValue(line);
  if (stat.rollRange && definition.range) {
    return stat.rollRange[0] === definition.range[0] && stat.rollRange[1] === definition.range[1];
  }
  if (stat.value === undefined || definition.value === undefined) return true;
  const [min, max] = definition.range ?? [definition.value, definition.value];
  return stat.value >= Math.min(min, max) && stat.value <= Math.max(min, max);
}

function candidatesOf(raw: RawGroup, pool: CandidatePool, itemLevel?: number): ModDef[] {
  if (!usesAffixSlot(raw.source) || raw.stats.some((stat) => UNREVEALED.test(stat.text))) return [];
  const candidates = [...new Set(raw.stats[0].keys.flatMap((key) => pool.byFirstStat.get(key) ?? []))];
  const named = raw.name ? candidates.filter((def) => def.name === raw.name) : [];
  const expectedDomain = raw.source === "desecrated" ? "desecrated" : raw.source === "bloodforged" ? "conquerors" : undefined;
  const matches = (named.length ? named : candidates).filter((def) => {
    if (raw.kind && raw.kind !== def.kind) return false;
    if (expectedDomain ? expectedDomain !== def.domain : def.domain === "desecrated" || def.domain === "conquerors") return false;
    if (itemLevel !== undefined && !expectedDomain && !raw.tier && raw.source !== "crafted" && def.level > itemLevel) return false;
    const lines = def.text.split("\n");
    return lines.length === raw.stats.length && lines.every((line, index) =>
      raw.stats[index].keys.includes(statKey(line)) && (!!raw.tier || raw.source === "crafted" || fitsObservedRoll(raw.stats[index], line)),
    );
  });
  if (!raw.tier || raw.source === "crafted") return matches;
  const hasObservedRoll = matches.filter((def) => def.text.split("\n").every((line, index) =>
    fitsObservedRoll(raw.stats[index], line)));
  const tierMatches = (hasObservedRoll.length ? hasObservedRoll : matches).filter((def) => pool.tiers.get(def.id) === raw.tier);
  return tierMatches.length ? tierMatches : hasObservedRoll.length ? hasObservedRoll : matches;
}

function resolvedGroup(raw: RawGroup, pool: CandidatePool, itemLevel?: number, uncertainGrouping = false): RatingModifier {
  const candidates = candidatesOf(raw, pool, itemLevel);
  const kinds = new Set(candidates.map((candidate) => candidate.kind));
  const kind = raw.kind ?? (kinds.size === 1 ? [...kinds][0] as AffixKind : undefined);
  const stats = raw.stats.map((stat, index) => {
    const keys = [...new Set(candidates.flatMap((def) => {
      const line = def.text.split("\n")[index];
      return line ? [statKey(line)] : [];
    }))];
    return keys.length === 1 ? { ...stat, keys, recognized: true } : stat;
  });
  return {
    source: raw.source,
    stats,
    candidates,
    kind,
    tier: raw.tier ?? (
      candidates.length === 1 && (raw.source === "explicit" || raw.source === "fractured") ?
        pool.tiers.get(candidates[0].id) : undefined
    ),
    uncertainGrouping,
  };
}

function resolveGroups(groups: RawGroup[][], pool: CandidatePool, itemLevel?: number): RatingModifier[] {
  return groups.flatMap((block) => {
    const out: RatingModifier[] = [];
    for (let index = 0; index < block.length; index++) {
      const raw = block[index];
      const single = resolvedGroup(raw, pool, itemLevel);
      if (raw.grouped || !usesAffixSlot(raw.source)) {
        out.push(single);
        continue;
      }
      const alternatives: { end: number; mod: RatingModifier }[] = [];
      const lengths = [...new Set(raw.stats[0].keys.flatMap((key) => (pool.byFirstStat.get(key) ?? []).map((def) => def.text.split("\n").length)))];
      for (const length of lengths) {
        if (length < 2 || length + index > block.length) continue;
        const others = block.slice(index + 1, index + length);
        if (others.some((next) => next.source !== raw.source || next.grouped || next.tier)) continue;
        const joined = resolvedGroup({ ...raw, stats: [raw, ...others].flatMap((group) => group.stats) }, pool, itemLevel);
        if (joined.candidates.length) alternatives.push({ end: index + length, mod: joined });
      }
      if (alternatives.length === 1 && (!single.candidates.length || block.slice(index + 1, alternatives[0].end)
        .some((next) => !candidatesOf(next, pool, itemLevel).length))) {
        out.push(alternatives[0].mod);
        index = alternatives[0].end - 1;
      } else if (alternatives.length) {
        const end = Math.max(...alternatives.map((choice) => choice.end));
        for (const next of block.slice(index, end)) out.push(resolvedGroup(next, pool, itemLevel, true));
        index = end - 1;
      } else {
        out.push(single);
      }
    }
    return out;
  });
}

export function ratingCategory(base: BaseDef): GearCategory | undefined {
  if (base.domain === "misc" && base.itemClass === "Jewel") return "jewel";
  if (base.domain !== "item") return undefined;
  const classes: Record<string, GearCategory> = {
    "Body Armour": "bodyArmour", Helmet: "helmet", Gloves: "gloves", Boots: "boots",
    Buckler: "shield", CrestShield: "shield", Targe: "shield", TowerShield: "shield",
    Focus: "focus", Quiver: "quiver", Amulet: "amulet", Ring: "ring", Belt: "belt",
    Staff: "casterWeapon", Sceptre: "casterWeapon", Wand: "casterWeapon",
  };
  return classes[base.itemClass] ?? (base.props.attacksPerSecond ? "attackWeapon" : undefined);
}

function distinctBase(label: string, rarity: string, data: ModData): string | undefined {
  const name = label.replace(/^Superior /, "");
  if (data.bases[name]) return name;
  const local = data.zh?.bases[name];
  if (local && data.bases[local]) return local;
  if (rarity !== "Magic") return undefined;
  const words = (` ${name} `).toLowerCase();
  const matches = Object.keys(data.bases).filter((candidate) => words.includes(` ${candidate.toLowerCase()} `));
  const longest = Math.max(0, ...matches.map((candidate) => candidate.length));
  const result = matches.filter((candidate) => candidate.length === longest);
  const localized = data.zh ? chineseBase(name, data.zh) : undefined;
  return result.length === 1 ? result[0] : !result.length ? localized : undefined;
}

export function parseGearRatingCopy(text: string, data: ModData): ParsedItem | null {
  const first = text.replace(/^[\uFEFF\u200B]+/, "").split(/\r?\n/, 1)[0]?.trim();
  if (!/^(?:Rarity|稀有度)\s*[:：]/i.test(first ?? "")) return null;
  const header = text.split(/\r?\n-{8}\r?\n/, 1)[0].split(/\r?\n/).filter((line) => line.trim());
  const rarity = /(?:Rarity|稀有度)\s*[:：]\s*(.+)/i.exec(first ?? "")?.[1]?.trim();
  const baseName = distinctBase(header[header.length - 1]?.trim() ?? "", rarity === "魔法" ? "Magic" : rarity ?? "", data);
  const base = baseName ? data.bases[baseName] : undefined;
  if (!base || !ratingCategory(base)) return null;
  const chinese = first?.startsWith("稀有度");
  const label = chinese ? "物品種類：" : "Item Class: ";
  return parseItem(`${label}${classLabel(base.itemClass)}\n${text.replace(/^[\uFEFF\u200B]+/, "")}`);
}

function factsFor(item: ParsedItem, baseName: string, data: ModData, groups: RawGroup[][], modsPresent: boolean): GearRatingFacts {
  const base = data.bases[baseName];
  const pool = base ? candidateIndex(baseName, base, data) : { byFirstStat: new Map(), tiers: new Map() };
  const modifiers = resolveGroups(groups, pool, item.itemLevel);
  return {
    baseName,
    base,
    category: base ? ratingCategory(base) : undefined,
    rarity: item.rarity,
    itemLevel: item.itemLevel,
    unidentified: item.unidentified,
    locked: item.corrupted || !!item.mirrored || !!item.sanctified,
    hasUnmodelledAffixCapacity: modifiers.some((mod) => mod.stats.some((stat) =>
      /additional (?!crafted )(?:(?:prefix|suffix|explicit|modifier)|(?:[^ ]+ )?(?:prefix|suffix) modifiers)|額外.{0,5}(?:前綴|後綴|顯性詞綴)/i.test(stat.text))),
    affixesPerSide: item.rarity === "Normal" ? maxAffixes({ ...item, rarity: "Rare" }) : maxAffixes(item),
    modsPresent,
    modifiers,
    dps: weaponDps(item),
    defences: item.defences,
    properties: item.properties ?? [],
  };
}

export function clipboardRatingFacts(item: ParsedItem, data: ModData): GearRatingFacts {
  const baseName = distinctBase(item.baseType, item.rarity, data) ?? (item.rarity === "Magic" ? findBaseName(item, data) : undefined) ?? item.baseType;
  const groups = clipboardGroups(item, data);
  return factsFor(item, baseName, data, groups,
    item.rarity === "Normal" || (!item.unidentified && groups.some((group) => group.some((mod) => usesAffixSlot(mod.source)))));
}

export function listingRatingFacts(listing: ListingItem, data: ModData): GearRatingFacts {
  const rarity = listing.rarity ?? "";
  const baseName = distinctBase(listing.canonicalBase ?? listing.base, rarity, data) ?? listing.canonicalBase ?? listing.base;
  const base = data.bases[baseName];
  const item: ParsedItem = {
    baseType: baseName,
    itemClass: base ? classLabel(base.itemClass) : "",
    rarity,
    corrupted: listing.corrupted,
    mirrored: listing.mirrored,
    sanctified: listing.sanctified,
    unidentified: listing.unidentified ?? false,
    isAdvancedCopy: false,
    runes: [],
    enchants: [],
    mods: [],
    itemLevel: listing.ilvl,
    properties: listing.properties,
    weapon: parseWeaponStats(listing.properties),
    defences: parseDefences(listing.properties),
  };
  const groups = listingGroups(listing, data);
  return factsFor(item, baseName, data, groups, rarity === "Normal" || (listing.hasModifierData ??
    groups.some((group) => group.some((mod) => usesAffixSlot(mod.source)))));
}
