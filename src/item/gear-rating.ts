import { clipboardRatingFacts, listingRatingFacts, usesAffixSlot, type GearRatingFacts, type RatingModifier, type RatingStat } from "./gear-rating-facts";
import {
  defaultJewelRules, defaultRatingChecks, defaultRatingCombos, isRatingEnabled, ratingMetricLabel, ratingFlag,
  RATING_LEVELS, STAT_KEYS, type CraftTarget, type GearRatingConfig, type JewelRule,
} from "./gear-rating-presets";
import { statKey } from "./french";
import type { ListingItem } from "./listing-item";
import type { ParsedItem } from "./parser";
import { canSpawn, type ModData, type ModDef } from "./possible-mods";
import { lineResistances, lineValue } from "./trade";

export interface RatingPart {
  id: string;
  label: string;
  section: "base" | "attributes" | "utility" | "combination";
  points: number;
  max: number;
  value?: number;
  target?: number;
  unknown?: boolean;
  required?: number;
}

export type RatingIssue = "Gear base is unknown" | "No rating rules for this item type" | "Identify this item to rate it" |
  "Modifier information is incomplete" | "Requires a passive tree socket" | "An essential requirement was not met";

export interface UseRating {
  status: "complete" | "partial" | "unavailable";
  score?: number;
  grade?: 0 | 1 | 2 | 3;
  parts: RatingPart[];
  issues: RatingIssue[];
}

export interface CraftLine {
  target: CraftTarget;
  label: string;
  status: "retained" | "fractured" | "available" | "level" | "conflict" | "slot" | "unknown" | "unavailable";
  itemLevel?: number;
}

export interface CraftRating {
  status: "complete" | "partial" | "blocked";
  score?: number;
  lines: CraftLine[];
  parts: { label: string; points: number; max: number }[];
  issues: string[];
}

export interface GearRating {
  preset: GearRatingConfig["preset"];
  dataVersion: string;
  use: UseRating;
  craft?: CraftRating;
  facts: GearRatingFacts;
}

const round = (value: number) => Math.round(value * 10) / 10;
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

const gradeNames = ["Low match", "Fair match", "Good match", "Excellent match"] as const;
const gradeColors = ["#ff8a8a", "#e6b477", "#c9be92", "#8fd6a8"] as const;
export const ratingGradeName = (grade: NonNullable<UseRating["grade"]>) => gradeNames[grade];
export const ratingGradeColor = (grade?: UseRating["grade"]) => grade === undefined ? undefined : gradeColors[grade];

function useResult(parts: RatingPart[], issues: RatingIssue[], config: GearRatingConfig): UseRating {
  const partial = parts.some((part) => part.unknown) ||
    issues.includes("Modifier information is incomplete") || issues.includes("Requires a passive tree socket");
  const required = parts.some((part) => part.required !== undefined && !part.unknown && (part.value ?? 0) < part.required);
  if (required) issues.push("An essential requirement was not met");
  const score = round(Math.min(100, sum(parts.map((part) => part.points))));
  if (partial) return { status: "partial", score, parts, issues };
  const [fair, good, excellent] = config.levels ?? RATING_LEVELS;
  const grade = score >= excellent && !required ? 3 : score >= good ? 2 : score >= fair ? 1 : 0;
  return { status: "complete", score, grade, parts, issues };
}

function statusOnly(issue: RatingIssue): UseRating {
  return { status: "unavailable", parts: [], issues: [issue] };
}

function mappedValue(stat: RatingStat, keys: readonly string[]): number | undefined {
  if (!stat.keys.length || !stat.keys.every((key) => keys.includes(key))) return undefined;
  return stat.value;
}

function propertyValue(facts: GearRatingFacts, pattern: RegExp): number | undefined {
  for (const line of facts.properties) {
    const match = pattern.exec(line);
    if (match) return Number(match[1].replace(",", "."));
  }
}

function metricReader(facts: GearRatingFacts, config: GearRatingConfig, data: ModData) {
  const values = new Map<string, number | undefined>();
  const stats = facts.modifiers.flatMap((mod) => mod.stats).filter((stat) => !stat.bonded || ratingFlag(config, "bonded"));
  const resistance = new Map<string, number>();
  for (const stat of stats) {
    const valuesOfResistance = lineResistances(stat.text.replace(/^[^:：]+[:：]\s*/, ""), data);
    for (const { resistance: key, value } of valuesOfResistance) resistance.set(key, (resistance.get(key) ?? 0) + value);
  }
  return (metric: string): number | undefined => {
    if (values.has(metric)) return values.get(metric);
    const actual = (() => {
      if (metric === "physicalDps") return facts.dps?.physical;
      if (metric === "elementalDps") return facts.dps?.elemental;
      if (metric === "armour" || metric === "evasion" || metric === "energyShield") {
        return facts.defences?.[metric] ?? (facts.base?.props[metric] ? undefined : facts.defences ? 0 : undefined);
      }
      if (metric === "block") return propertyValue(facts, /^(?:Block(?: chance)?|Chance to Block|格擋(?:率|機率)?)\s*[:：]\s*(\d+(?:[.,]\d+)?)/i);
      if (["fire", "cold", "lightning", "chaos"].includes(metric)) return resistance.get(metric) ?? (facts.modsPresent ? 0 : undefined);
      const keys = Object.prototype.hasOwnProperty.call(STAT_KEYS, metric) ? STAT_KEYS[metric] : [metric];
      if (stats.some((stat) => stat.keys.some((key) => keys.includes(key)) && !stat.keys.every((key) => keys.includes(key)))) return undefined;
      const rolls = stats.flatMap((stat) => {
        const value = mappedValue(stat, keys);
        return value === undefined ? [] : [value];
      });
      return rolls.length ? sum(rolls) : facts.modsPresent ? 0 : undefined;
    })();
    values.set(metric, actual);
    return actual;
  };
}

function regularRating(facts: GearRatingFacts, config: GearRatingConfig, data: ModData): UseRating {
  const category = facts.category!;
  const override = config.overrides?.[category];
  const checks = (override?.checks ?? defaultRatingChecks(config, category, facts.base!.tags))
    .filter((check) => check.weight > 0 && ratingFlag(config, check.flag));
  const unique = checks.filter((check, index) => checks.findIndex((entry) => entry.metric === check.metric) === index);
  if (!unique.length) return statusOnly("No rating rules for this item type");

  const combos = (override?.combos ?? defaultRatingCombos(config, category, unique))
    .filter((combo) => ratingFlag(config, combo.flag));
  const groupLimits = new Map<string, number>();
  for (const combo of combos) groupLimits.set(combo.group, Math.max(groupLimits.get(combo.group) ?? 0, combo.points));
  const comboBudget = Math.min(25, sum([...groupLimits.values()]));
  const baseValue = override?.baseScores?.[facts.baseName];
  const baseMax = Number.isFinite(baseValue) ? 15 : 0;
  const attributes = unique.filter((check) => check.section === "attributes");
  const utility = unique.filter((check) => check.section === "utility");
  const attributesBudget = attributes.length ? (utility.length ? 60 : 85 - comboBudget) : 0;
  const utilityBudget = utility.length ? (attributes.length ? 25 - comboBudget : 85 - comboBudget) : 0;
  const normalBudget = attributesBudget + utilityBudget;
  const scale = (100 - baseMax - comboBudget) / (normalBudget || 1);
  const sectionBudget = { attributes: attributesBudget * scale, utility: utilityBudget * scale };
  const weight = { attributes: sum(attributes.map((check) => check.weight)), utility: sum(utility.map((check) => check.weight)) };
  const metric = metricReader(facts, config, data);
  const parts: RatingPart[] = [];
  if (baseMax) parts.push({
    id: "base", label: facts.baseName, section: "base", points: baseMax * clamp(baseValue! / 100), max: baseMax,
    value: baseValue, target: 100,
  });
  for (const check of unique) {
    const value = metric(check.metric);
    const max = sectionBudget[check.section] * check.weight / weight[check.section];
    const label = ratingMetricLabel(check.metric);
    const knownRule = label !== undefined ||
      Object.prototype.hasOwnProperty.call(data.trade ?? {}, check.metric) ||
      facts.modifiers.some((mod) => mod.stats.some((stat) => stat.keys.includes(check.metric)));
    parts.push({
      id: check.metric, label: label ?? check.metric, section: check.section, max,
      value: knownRule ? value : undefined, target: check.target, required: check.required,
      points: knownRule && value !== undefined ? max * clamp((value - check.floor) / (check.target - check.floor)) : 0,
      unknown: !knownRule || value === undefined,
    });
  }
  const actualComboBudget = sum([...groupLimits.values()]);
  for (const [group, limit] of groupLimits) {
    const options = combos.filter((combo) => combo.group === group).map((combo) => {
      const requirements = combo.all.map(({ metric: key, minimum }) => ({ value: metric(key), minimum }));
      const failed = requirements.some(({ value, minimum }) => value !== undefined && value < minimum);
      const unknown = !failed && requirements.some(({ value }) => value === undefined);
      return { combo, points: failed || unknown ? 0 : combo.points, unknown };
    });
    const ranked = [...options].sort((left, right) => right.points - left.points || right.combo.points - left.combo.points);
    const best = ranked[0];
    parts.push({
      id: `combo:${group}`, label: best.combo.id, section: "combination",
      max: comboBudget * limit / actualComboBudget, points: comboBudget * best.points / actualComboBudget,
      unknown: options.some((option) => option.unknown && option.combo.points > best.points),
    });
  }
  const issues: RatingIssue[] = [];
  if (!facts.modsPresent || facts.modifiers.some((mod) =>
    mod.stats.some((stat) => !stat.recognized && (!stat.bonded || ratingFlag(config, "bonded"))))) {
    issues.push("Modifier information is incomplete");
  }
  return useResult(parts, issues, config);
}

const jewelRolls = new WeakMap<ModData, { revision: string; bases: Map<string, Map<string, number>> }>();

function rollIndex(facts: GearRatingFacts, data: ModData, source: RatingModifier["source"]): Map<string, number> {
  const revision = `${data.version}:${data.generatedAt}`;
  let cached = jewelRolls.get(data);
  if (cached?.revision !== revision) {
    cached = { revision, bases: new Map() };
    jewelRolls.set(data, cached);
  }
  const kind = source === "fractured" ? "explicit" : source === "enchant" ? "implicit" : source;
  const key = `${facts.baseName}:${kind}`;
  const existing = cached.bases.get(key);
  if (existing) return existing;
  const result = new Map<string, number>();
  cached.bases.set(key, result);
  const base = facts.base;
  if (!base) return result;
  const pools: Partial<Record<typeof kind, ModDef[]>> = {
    implicit: data.corruptions, desecrated: data.desecrated, bloodforged: data.bloodforged, explicit: data.mods,
  };
  const texts = kind === "crafted" ?
    data.essences.flatMap((essence) => essence.targets).filter((target) =>
      target.classes.includes(base.itemClass) && (!target.bases || target.bases.includes(facts.baseName))).map((target) => target.text) :
    (pools[kind] ?? []).filter((def) => canSpawn(def, base)).map((def) => def.text);
  for (const line of texts.flatMap((text) => text.split("\n"))) {
    const stat = statKey(line);
    const { value, range } = lineValue(line);
    const maximum = range ? Math.max(...range) : value ?? 0;
    if (maximum > (result.get(stat) ?? 0)) result.set(stat, maximum);
  }
  return result;
}

function maxRoll(rule: JewelRule, mod: RatingModifier, facts: GearRatingFacts, data: ModData): number | undefined {
  if (rule.target !== undefined && Number.isFinite(rule.target) && rule.target > 0) return rule.target;
  return rollIndex(facts, data, mod.source).get(rule.key);
}

interface JewelContribution {
  part: RatingPart;
  rule: JewelRule;
  source: RatingModifier["source"];
}

function jewelRating(facts: GearRatingFacts, config: GearRatingConfig, data: ModData): UseRating {
  const allRules = config.overrides?.jewel?.jewelRules ?? defaultJewelRules(config.preset, config.element, config.jewelDefence);
  if (!allRules.length) return statusOnly("No rating rules for this item type");
  const rules = new Map(allRules.filter((rule) => ratingFlag(config, rule.flag) && rule.weight > 0).map((rule) => [rule.key, rule]));
  const isRadius = facts.base!.tags.includes("radius_jewel") || facts.baseName.startsWith("Time-Lost ");
  const issues: RatingIssue[] = [];
  if (isRadius) issues.push("Requires a passive tree socket");
  if (!facts.modsPresent || facts.modifiers.some((mod) => mod.uncertainGrouping)) issues.push("Modifier information is incomplete");
  const countedRoles: JewelRule["role"][] = [];
  const entries: JewelContribution[] = [];
  for (const [index, mod] of facts.modifiers.entries()) {
    if (mod.uncertainGrouping) continue;
    const choices: { stat: RatingStat; rule: JewelRule; points: number; target?: number; unknown: boolean }[] = [];
    for (const stat of mod.stats) {
      if (stat.bonded && !ratingFlag(config, "bonded")) continue;
      if (isRadius && /radius|passive skills/i.test(stat.keys.join(" "))) continue;
      if (!stat.recognized && !stat.keys.some((key) => rules.has(key)) && !issues.includes("Modifier information is incomplete")) {
        issues.push("Modifier information is incomplete");
      }
      const rule = stat.keys.length === 1 ? rules.get(stat.keys[0]) : undefined;
      if (!rule) {
        if (stat.keys.some((key) => rules.has(key)) && !issues.includes("Modifier information is incomplete")) {
          issues.push("Modifier information is incomplete");
        }
        continue;
      }
      const target = maxRoll(rule, mod, facts, data);
      const unknown = !target || stat.value === undefined;
      choices.push({ stat, rule, target, points: unknown ? 0 : 20 * clamp(rule.weight) * clamp(stat.value! / target!), unknown });
    }
    const best = choices.sort((left, right) => right.points - left.points)[0];
    if (!best) continue;
    entries.push({
      part: {
        id: `jewel:${index}`, label: best.stat.text, section: "attributes", max: 20,
        points: best.points, value: best.stat.value, target: best.target, unknown: best.unknown || choices.some((entry) => entry.unknown),
      },
      rule: best.rule,
      source: mod.source,
    });
  }
  const used = new Set<string>();
  const ordered = entries.sort((left, right) => right.part.points - left.part.points || Number(usesAffixSlot(right.source)) - Number(usesAffixSlot(left.source)));
  const distinct = ordered.filter((entry) => {
    if (used.has(entry.rule.key)) return false;
    used.add(entry.rule.key);
    return true;
  });
  if (entries.some((entry) => entry.part.unknown) && !issues.includes("Modifier information is incomplete")) {
    issues.push("Modifier information is incomplete");
  }
  const parts = distinct.slice(0, 4).map((entry) => {
    if (entry.rule.weight >= 1 && entry.part.points > 0 && usesAffixSlot(entry.source)) countedRoles.push(entry.rule.role);
    return entry.part;
  });
  const damage = countedRoles.filter((role) => role === "damage").length;
  const defence = countedRoles.filter((role) => role === "defence").length;
  const attackCombo = countedRoles.includes("speed") && damage > 0 ? (damage >= 2 ? 20 : 10) : 0;
  const defenceCombo = defence >= 3 ? 20 : defence >= 2 ? 10 : 0;
  const combo = Math.max(attackCombo, defenceCombo);
  parts.push({
    id: "combo:jewel", label: attackCombo >= defenceCombo ? "Damage and speed" : "Complementary defences",
    section: "combination", max: 20, points: combo,
  });
  return useResult(parts, issues, config);
}

function definitionsFor(target: CraftTarget, facts: GearRatingFacts, data: ModData): ModDef[] {
  const pool = target.source === "desecrated" ? data.desecrated : data.mods;
  return pool.filter((def) => def.kind === target.kind && def.type === target.family && canSpawn(def, facts.base!))
    .sort((left, right) => right.level - left.level).slice(0, target.minTier);
}

function craftRating(facts: GearRatingFacts, targets: CraftTarget[], data: ModData, basePreference?: number): CraftRating {
  const lines: CraftLine[] = [];
  const issues: string[] = [];
  const parts: CraftRating["parts"] = [];
  if (!facts.base) return { status: "partial", lines, parts, issues: ["Gear base is unknown"] };
  if (facts.locked) return { status: "blocked", lines, parts, issues: ["This item is locked for the selected crafting path"] };
  if (facts.unidentified) return { status: "partial", lines, parts, issues: ["Identify this item to check its affix slots"] };
  const current = facts.modifiers.filter((mod) => usesAffixSlot(mod.source));
  const slotsKnown = facts.modsPresent && !facts.hasUnmodelledAffixCapacity &&
    current.every((mod) => mod.kind !== undefined && !mod.uncertainGrouping);
  const room = {
    prefix: facts.affixesPerSide - current.filter((mod) => mod.kind === "prefix").length,
    suffix: facts.affixesPerSide - current.filter((mod) => mod.kind === "suffix").length,
  };
  const reserved = new Set<string>();
  const reachable: number[] = [];
  const retained: number[] = [];
  const baseFit: number[] = [];
  const roomFit: number[] = [];
  for (const target of targets) {
    const defs = definitionsFor(target, facts, data);
    const label = defs[0]?.text ?? target.family;
    const make = (status: CraftLine["status"], itemLevel?: number) => lines.push({ target, label, status, itemLevel });
    const ids = new Set(defs.map((def) => def.id));
    const exact = current.find((mod) => mod.source !== "crafted" && mod.candidates.length > 0 && mod.candidates.every((def) => ids.has(def.id)));
    const possiblyRetained = current.some((mod) => mod.source !== "crafted" && mod.candidates.some((def) => ids.has(def.id)));
    baseFit.push(defs.length ? 1 : 0);
    retained.push(exact?.source === "fractured" ? 1 : exact ? 0.8 : 0);
    if (exact) {
      make(exact.source === "fractured" ? "fractured" : "retained");
      reachable.push(1);
      roomFit.push(1);
      continue;
    }
    if (!defs.length) {
      make("unavailable");
      continue;
    }
    const minLevel = Math.min(...defs.map((def) => def.level));
    if (target.source === "natural" && facts.itemLevel !== undefined && facts.itemLevel < minLevel) {
      make("level", minLevel);
      continue;
    }
    if (possiblyRetained || (target.source === "natural" && facts.itemLevel === undefined)) {
      make("unknown");
      continue;
    }
    reachable.push(1);
    const candidates = defs.filter((def) => target.source === "desecrated" || def.level <= facts.itemLevel!);
    const conflicts = new Set(current.flatMap((mod) =>
      mod.candidates.length ? mod.candidates[0].groups.filter((group) => mod.candidates.every((def) => def.groups.includes(group))) : []));
    const open = candidates.find((def) => def.groups.every((group) => !conflicts.has(group) && !reserved.has(group)));
    if (!open) {
      make("conflict");
      continue;
    }
    if (!slotsKnown) {
      make("unknown");
      continue;
    }
    if (room[target.kind] <= 0) {
      make("slot");
      continue;
    }
    if (current.some((mod) => !mod.candidates.length || mod.candidates.some((def) => def.groups.some((group) => open.groups.includes(group))))) {
      make("unknown");
      continue;
    }
    room[target.kind]--;
    open.groups.forEach((group) => reserved.add(group));
    roomFit.push(1);
    make("available");
  }
  if (!slotsKnown) issues.push("Affix slots could not be verified");
  const denominator = targets.length;
  parts.push(
    { label: "Target availability", points: 35 * sum(reachable) / denominator, max: 35 },
    { label: "Retained modifiers", points: 25 * sum(retained) / denominator, max: 25 },
    { label: "Base suitability", points: 20 * sum(baseFit) / denominator *
      (Number.isFinite(basePreference) ? clamp(basePreference! / 100) : 1), max: 20 },
    { label: "Affix space", points: 20 * sum(roomFit) / denominator, max: 20 },
  );
  const score = round(sum(parts.map((part) => part.points)));
  const status = lines.some((line) => ["level", "conflict", "slot", "unavailable"].includes(line.status)) ? "blocked" :
    lines.some((line) => line.status === "unknown") ? "partial" : "complete";
  return { status, score, lines, parts, issues };
}

export function evaluateGear(facts: GearRatingFacts, data: ModData, config?: GearRatingConfig): GearRating | undefined {
  if (!isRatingEnabled(config) || !["Normal", "Magic", "Rare"].includes(facts.rarity)) return undefined;
  if (facts.base && !facts.category) return undefined;
  const use = !facts.category ? statusOnly("Gear base is unknown") :
    facts.unidentified ? statusOnly("Identify this item to rate it") :
    facts.rarity === "Normal" ? statusOnly("No rating rules for this item type") :
    facts.category === "jewel" ? jewelRating(facts, config, data) : regularRating(facts, config, data);
  const category = facts.category ? config.overrides?.[facts.category] : undefined;
  const craft = category?.craft?.length ? craftRating(facts, category.craft, data, category.baseScores?.[facts.baseName]) : undefined;
  return { preset: config.preset, dataVersion: data.version, use, craft, facts };
}

export function rateCopiedGear(item: ParsedItem, data: ModData, config?: GearRatingConfig): GearRating | undefined {
  return isRatingEnabled(config) ? evaluateGear(clipboardRatingFacts(item, data), data, config) : undefined;
}

export function rateListingGear(item: ListingItem | undefined, data: ModData, config?: GearRatingConfig): GearRating | undefined {
  return item && isRatingEnabled(config) ? evaluateGear(listingRatingFacts(item, data), data, config) : undefined;
}
