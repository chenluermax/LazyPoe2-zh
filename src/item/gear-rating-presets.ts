import type { GearCategory } from "./gear-rating-facts";
import type { AffixKind } from "./possible-mods";

export type RatingFlag = "arrows" | "critical" | "bonded" | "companions" | "recentMelee" | "boss";
export type RatingSection = "attributes" | "utility";

export interface RatingCheck {
  metric: string;
  section: RatingSection;
  floor: number;
  target: number;
  weight: number;
  required?: number;
  flag?: RatingFlag;
}

export interface RatingCombo {
  id: string;
  group: string;
  points: number;
  all: { metric: string; minimum: number }[];
  flag?: RatingFlag;
}

export interface JewelRule {
  key: string;
  role: "damage" | "speed" | "defence" | "utility";
  weight: number;
  flag?: RatingFlag;
  target?: number;
}

export interface CraftTarget {
  kind: AffixKind;
  family: string;
  source: "natural" | "desecrated";
  minTier: number;
}

export interface RatingCategoryOverride {
  checks?: RatingCheck[];
  combos?: RatingCombo[];
  baseScores?: Record<string, number>;
  jewelRules?: JewelRule[];
  craft?: CraftTarget[];
}

export interface GearRatingConfig {
  version: 1;
  enabled: boolean;
  preset: PresetId;
  levels?: [number, number, number];
  element?: "fire" | "cold" | "lightning" | "chaos";
  jewelDefence?: "armour" | "evasion" | "energyShield";
  flags?: Partial<Record<RatingFlag, boolean>>;
  overrides?: Partial<Record<GearCategory, RatingCategoryOverride>>;
}

type Defence = "armour" | "evasion" | "energyShield";
export type PresetId = "life" | "energyShield" | "physical" | "elemental" | "spell" | "jewelBow" | "jewelSpell" | "jewelMinion" | "jewelDefence";

export const RATING_PRESETS: Record<PresetId, string> = {
  life: "Life and resistances",
  energyShield: "Energy shield",
  physical: "Physical attacks",
  elemental: "Elemental attacks",
  spell: "Spell damage",
  jewelBow: "Bow projectile jewels",
  jewelSpell: "Spell jewels",
  jewelMinion: "Minion jewels",
  jewelDefence: "Defensive jewels",
};

export const DEFAULT_RATING: GearRatingConfig = { version: 1, enabled: false, preset: "life" };
export const RATING_LEVELS: [number, number, number] = [40, 60, 80];

const RATING_FLAGS = ["arrows", "critical", "bonded", "companions", "recentMelee", "boss"] as const;
const recordValue = (value: unknown): boolean =>
  !!value && typeof value === "object" && !Array.isArray(value);
const stringValue = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const validFlag = (value: RatingFlag | undefined) => value === undefined || RATING_FLAGS.includes(value);
const validEntries = <T>(entries: T[] | undefined, valid: (entry: T) => boolean) =>
  entries === undefined || (Array.isArray(entries) && entries.every((entry) => recordValue(entry) && valid(entry)));

export function isRatingEnabled(config?: GearRatingConfig | null): config is GearRatingConfig {
  return validRatingConfig(config) && config.enabled === true;
}

function validCategory(category: RatingCategoryOverride): boolean {
  return recordValue(category) &&
    validEntries(category.checks, (check) => stringValue(check.metric) && ["attributes", "utility"].includes(check.section) &&
      Number.isFinite(check.floor) && Number.isFinite(check.target) && check.target > check.floor &&
      Number.isFinite(check.weight) && check.weight >= 0 && (check.required === undefined || Number.isFinite(check.required)) && validFlag(check.flag)) &&
    validEntries(category.combos, (combo) => stringValue(combo.id) && stringValue(combo.group) &&
      Number.isFinite(combo.points) && combo.points > 0 && Array.isArray(combo.all) && combo.all.length > 0 &&
      validEntries(combo.all, (entry) => stringValue(entry.metric) && Number.isFinite(entry.minimum)) && validFlag(combo.flag)) &&
    validEntries(category.jewelRules, (rule) => stringValue(rule.key) && ["damage", "speed", "defence", "utility"].includes(rule.role) &&
      Number.isFinite(rule.weight) && rule.weight >= 0 && rule.weight <= 1 &&
      (rule.target === undefined || (Number.isFinite(rule.target) && rule.target > 0)) && validFlag(rule.flag)) &&
    validEntries(category.craft, (target) => stringValue(target.family) && ["prefix", "suffix"].includes(target.kind) &&
      ["natural", "desecrated"].includes(target.source) && Number.isInteger(target.minTier) && target.minTier > 0) &&
    (category.baseScores === undefined || (recordValue(category.baseScores) &&
      Object.values(category.baseScores).every((score) => Number.isFinite(score) && score >= 0 && score <= 100)));
}

export function validRatingConfig(config?: GearRatingConfig | null): config is GearRatingConfig {
  if (config?.version !== 1 || typeof config.enabled !== "boolean" ||
    !Object.prototype.hasOwnProperty.call(RATING_PRESETS, config.preset)) return false;
  if (config.levels !== undefined && (!Array.isArray(config.levels) || config.levels.length !== 3 ||
    !config.levels.every((value) => Number.isFinite(value) && value > 0 && value <= 100) ||
    config.levels[0] >= config.levels[1] || config.levels[1] >= config.levels[2])) return false;
  if (config.element !== undefined && !["fire", "cold", "lightning", "chaos"].includes(config.element)) return false;
  if (config.jewelDefence !== undefined && !["armour", "evasion", "energyShield"].includes(config.jewelDefence)) return false;
  if (config.flags !== undefined && (!recordValue(config.flags) ||
    !Object.entries(config.flags).every(([flag, value]) => RATING_FLAGS.includes(flag as RatingFlag) && typeof value === "boolean"))) return false;
  return config.overrides === undefined || (recordValue(config.overrides) &&
    Object.entries(config.overrides).every(([key, category]) =>
      Object.prototype.hasOwnProperty.call(RATING_CATEGORIES, key) && validCategory(category)));
}

export const RATING_CATEGORIES: Record<GearCategory, string> = {
  attackWeapon: "Attack weapons", casterWeapon: "Caster weapons", bodyArmour: "Body Armours",
  helmet: "Helmets", gloves: "Gloves", boots: "Boots", shield: "Shields", focus: "Foci",
  quiver: "Quivers", amulet: "Amulets", ring: "Rings", belt: "Belts", jewel: "Jewels",
};

export const STAT_KEYS: Record<string, string[]> = {
  movement: ["#% increased movement speed"],
  life: ["# to maximum life"],
  mana: ["# to maximum mana"],
  attributes: ["# to strength", "# to dexterity", "# to intelligence", "# to all attributes", "# to all stats", "# to strength and dexterity",
    "# to strength and intelligence", "# to dexterity and intelligence"],
  accuracy: ["# to accuracy rating", "#% increased accuracy rating"],
  attackSpeed: ["#% increased attack speed"],
  castSpeed: ["#% increased cast speed"],
  spellDamage: ["#% increased spell damage"],
  attackElementalDamage: ["#% increased elemental damage with attacks", "#% increased elemental damage with attack skills"],
  fireDamage: ["#% increased fire damage"],
  coldDamage: ["#% increased cold damage"],
  lightningDamage: ["#% increased lightning damage"],
  chaosDamage: ["#% increased chaos damage"],
  quiverPhysical: ["adds # to # physical damage to attacks", "adds # to # physical damage to bow attacks"],
  attackLevels: ["# to level of all attack skills", "# to level of all projectile skills", "# to level of all bow skills"],
  spellLevels: ["# to level of all spell skills"],
  fireSpellLevels: ["# to level of all fire spell skills"],
  coldSpellLevels: ["# to level of all cold spell skills"],
  lightningSpellLevels: ["# to level of all lightning spell skills"],
  chaosSpellLevels: ["# to level of all chaos spell skills"],
  arrows: ["bow attacks fire # additional arrows"],
  physicalAsExtra: ["gain #% of physical damage as extra damage of all elements", "gain #% of damage as extra damage of all elements"],
  companionSpeed: ["companions have #% increased attack speed"],
  criticalDamage: ["#% increased critical damage bonus"],
  cooldown: ["#% increased cooldown recovery rate"],
  spirit: ["# to spirit"],
  deflection: ["# to deflection rating", "#% increased deflection rating"],
  blockMods: ["#% increased block chance", "#% additional block chance"],
};

const METRIC_LABELS: Record<string, string> = {
  physicalDps: "Physical DPS", elementalDps: "Elemental DPS", movement: "Movement speed",
  life: "Maximum life", mana: "Maximum mana", energyShield: "Energy Shield", armour: "Armour",
  evasion: "Evasion Rating", fire: "Fire Resistance", cold: "Cold Resistance",
  lightning: "Lightning Resistance", chaos: "Chaos Resistance", attributes: "Attributes", accuracy: "Accuracy Rating",
  attackSpeed: "Attack speed", castSpeed: "Cast speed", spellDamage: "Spell damage",
  attackElementalDamage: "Elemental damage with attacks", fireDamage: "Fire damage", coldDamage: "Cold damage",
  lightningDamage: "Lightning damage", chaosDamage: "Chaos damage", attackLevels: "Attack skill levels", spellLevels: "Spell skill levels",
  fireSpellLevels: "Fire spell skill levels", coldSpellLevels: "Cold spell skill levels",
  lightningSpellLevels: "Lightning spell skill levels", chaosSpellLevels: "Chaos spell skill levels",
  arrows: "Additional arrows", physicalAsExtra: "Damage gained as extra elemental damage",
  companionSpeed: "Companion attack speed", criticalDamage: "Critical Damage Bonus",
  cooldown: "Cooldown recovery rate", spirit: "Spirit", deflection: "Deflection", block: "Block chance",
  quiverPhysical: "Added physical damage to bow attacks",
};

export const ratingMetricLabel = (metric: string): string | undefined =>
  Object.prototype.hasOwnProperty.call(METRIC_LABELS, metric) ? METRIC_LABELS[metric] : undefined;

const check = (metric: string, target: number, weight: number, floor = 0, required?: number, flag?: RatingFlag): RatingCheck =>
  ({ metric, section: "attributes", floor, target, weight, required, flag });
const utility = (metric: string, target: number, weight: number, flag?: RatingFlag, floor = 0): RatingCheck =>
  ({ metric, section: "utility", floor, target, weight, flag });
const combo = (id: string, points: number, all: RatingCombo["all"], flag?: RatingFlag): RatingCombo =>
  ({ id, group: "main", points, all, flag });

const defenceTargets: Partial<Record<GearCategory, Record<Defence, number>>> = {
  bodyArmour: { armour: 1800, evasion: 1800, energyShield: 650 },
  helmet: { armour: 550, evasion: 550, energyShield: 320 },
  gloves: { armour: 450, evasion: 450, energyShield: 230 },
  boots: { armour: 450, evasion: 450, energyShield: 230 },
  shield: { armour: 950, evasion: 950, energyShield: 380 },
  focus: { armour: 0, evasion: 0, energyShield: 300 },
};
const lifeTargets: Partial<Record<GearCategory, number>> = {
  bodyArmour: 185, helmet: 150, gloves: 145, boots: 145, shield: 160, focus: 135, amulet: 135, ring: 140, belt: 155,
};
const resistances = (): RatingCheck[] => [
  check("fire", 40, 12), check("cold", 40, 12), check("lightning", 40, 12), check("chaos", 24, 10),
];

function defenceCodes(tags: readonly string[]): Defence[] {
  const type = tags.find((tag) => /^(?:str|dex|int)(?:_(?:str|dex|int))?_(?:armour|shield)$/.test(tag));
  if (!type) return [];
  const values: Record<string, Defence> = { str: "armour", dex: "evasion", int: "energyShield" };
  return type.split("_").flatMap((part) => values[part] ? [values[part]] : []);
}

export function defaultRatingChecks(config: GearRatingConfig, category: GearCategory, tags: readonly string[]): RatingCheck[] {
  const { preset } = config;
  if (category === "jewel" || preset.startsWith("jewel")) return [];
  if (category === "attackWeapon") {
    if (preset !== "physical" && preset !== "elemental") return [];
    const bow = tags.includes("bow");
    const twoHand = tags.includes("twohand") || tags.includes("two_hand_weapon");
    const elemental = preset === "elemental";
    return [
      check(elemental ? "elementalDps" : "physicalDps", twoHand ? (elemental ? 645 : 535) : 415, 10),
      check(elemental ? "physicalDps" : "elementalDps", 160, 1),
      utility("attackLevels", 3, 5),
      ...(bow ? [utility("arrows", 1, 8, "arrows")] : []),
      ...(elemental ? [utility("attackElementalDamage", 125, 4)] : [utility("physicalAsExtra", 8, 3)]),
      utility("criticalDamage", 32, 3, "critical"),
      utility("accuracy", 250, 2),
      utility("companionSpeed", 18, 2, "companions"),
    ];
  }
  if (category === "casterWeapon") {
    if (preset !== "spell") return [];
    return [
      check("spellDamage", 150, 8), check("spellLevels", 5, 7), check("castSpeed", 30, 4),
      ...(config.element ? [utility(`${config.element}SpellLevels`, 5, 6), utility(`${config.element}Damage`, 125, 3)] : []),
      utility("mana", 155, 3), utility("criticalDamage", 35, 3, "critical"), utility("spirit", 50, 3),
    ];
  }
  if (category === "quiver") {
    if (preset !== "physical" && preset !== "elemental") return [];
    return [
      check("quiverPhysical", 30, preset === "physical" ? 7 : 3), check("attackSpeed", 15, 6),
      utility("arrows", 1, 8, "arrows"), utility("attackLevels", 2, 5),
      utility("criticalDamage", 35, 4, "critical"), utility("accuracy", 200, 2),
    ];
  }
  const naturalDefences = category === "focus" ? ["energyShield" as const] : defenceCodes(tags);
  const defences = preset === "energyShield" ? naturalDefences.filter((defence) => defence === "energyShield") : naturalDefences;
  const defenceChecks = defences.flatMap((defence) => {
    const target = defenceTargets[category]?.[defence];
    if (!target) return [];
    const hybrid = naturalDefences.length > 1;
    return [check(defence, target * (hybrid ? 0.65 : 1), preset === "energyShield" ? 38 : 15 / defences.length)];
  });
  if (preset === "energyShield" && defenceTargets[category] && !defenceChecks.length) {
    defenceChecks.push(check("energyShield", defenceTargets[category]!.energyShield, 38, 0, 1));
  }
  const lifeTarget = lifeTargets[category];
  return [
    ...(lifeTarget ? [check("life", lifeTarget, preset === "energyShield" ? 5 : 25)] : []),
    ...defenceChecks,
    ...(category === "boots" ? [check("movement", 35, 30, 0, preset === "energyShield" ? undefined : 25)] : []),
    ...resistances(),
    utility("attributes", 45, 5),
    utility("mana", 110, preset === "spell" ? 5 : 2),
    ...(category === "bodyArmour" || category === "amulet" ? [utility("spirit", 50, 5)] : []),
    ...(category === "shield" ? [utility("block", 40, 8)] : []),
    ...(defences.includes("evasion") ? [utility("deflection", 120, 4)] : []),
    ...(category === "boots" ? [utility("cooldown", 12, 3, "bonded")] : []),
    ...(preset === "spell" && (category === "amulet" || category === "focus") ? [utility("spellLevels", 3, 6), utility("castSpeed", 25, 5)] : []),
    ...((preset === "physical" || preset === "elemental") && category === "gloves" ? [utility("attackSpeed", 16, 5)] : []),
  ];
}

export function defaultRatingCombos(config: GearRatingConfig, category: GearCategory, checks: readonly RatingCheck[]): RatingCombo[] {
  if (!checks.length) return [];
  if (category === "boots") {
    const defence = config.preset === "energyShield" ? "energyShield" : "life";
    return [combo("Movement and survival", 8, [
      { metric: "movement", minimum: 30 }, { metric: defence, minimum: defence === "life" ? 100 : 130 },
    ])];
  }
  if (category === "attackWeapon" && checks.some((entry) => entry.metric === "arrows")) {
    const elemental = config.preset === "elemental";
    return [combo("Weapon damage and an additional arrow", 8, [
      { metric: elemental ? "elementalDps" : "physicalDps", minimum: elemental ? 470 : 400 },
      { metric: "arrows", minimum: 1 },
    ], "arrows")];
  }
  if (category === "casterWeapon") {
    return [combo("Spell damage and skill levels", 8, [
      { metric: "spellDamage", minimum: 85 }, { metric: "spellLevels", minimum: 3 },
    ])];
  }
  return [];
}

const jewel = (key: string, role: JewelRule["role"], weight = 1, flag?: RatingFlag, target?: number): JewelRule =>
  ({ key, role, weight, flag, target });

const BOW_JEWELS = [
  jewel("#% increased damage with bows", "damage"), jewel("#% increased projectile damage", "damage"),
  jewel("#% increased attack speed", "speed"), jewel("#% increased attack damage", "damage", 0.65),
  jewel("#% increased global physical damage", "damage", 0.65), jewel("#% increased accuracy rating with bows", "utility", 0.65),
  jewel("#% increased projectile speed", "utility", 0.65),
  jewel("#% increased critical damage bonus", "damage", 0.65, "critical"),
  jewel("#% increased projectile damage if you've dealt a melee hit in the past # seconds", "damage", 0.65, "recentMelee"),
  jewel("#% increased damage with hits against rare and unique enemies", "damage", 0.65, "boss"),
  jewel("companions have #% increased attack speed", "utility", 0.65, "companions"),
];
const SPELL_JEWELS = [
  jewel("#% increased spell damage", "damage"), jewel("#% increased cast speed", "speed"),
  jewel("#% increased elemental damage", "damage"), jewel("#% increased fire damage", "damage"),
  jewel("#% increased cold damage", "damage"), jewel("#% increased lightning damage", "damage"),
  jewel("#% increased chaos damage", "damage"), jewel("#% increased maximum energy shield", "defence", 0.65),
  jewel("#% increased mana regeneration rate", "utility", 0.65), jewel("#% increased critical damage bonus", "damage", 0.65, "critical"),
];
const MINION_JEWELS = [
  jewel("minions deal #% increased damage", "damage"), jewel("minions have #% increased attack and cast speed", "speed"),
  jewel("minions have #% increased maximum life", "defence", 0.65), jewel("minions have #% to chaos resistance", "defence", 0.65),
  jewel("minions have #% to all elemental resistances", "defence", 0.65),
  jewel("companions deal #% increased damage", "damage", 1, "companions"),
  jewel("companions have #% increased attack speed", "speed", 1, "companions"),
];
const DEFENCE_JEWELS = [
  jewel("#% increased maximum energy shield", "defence"), jewel("#% increased armour", "defence"),
  jewel("#% increased evasion rating", "defence"), jewel("#% increased block chance", "defence"),
  jewel("#% to maximum fire resistance", "defence"), jewel("#% to maximum cold resistance", "defence"),
  jewel("#% to maximum lightning resistance", "defence"), jewel("#% increased movement speed", "utility", 0.65),
  jewel("#% faster start of energy shield recharge", "utility", 0.65),
  jewel("#% increased elemental ailment threshold", "utility", 0.65), jewel("#% of damage taken recouped as life", "utility", 0.65),
];

export function ratingFlag(config: GearRatingConfig, flag: RatingFlag | undefined): boolean {
  return !flag || (config.flags?.[flag] ?? flag === "arrows");
}

export function defaultJewelRules(preset: PresetId, element?: GearRatingConfig["element"], targetDefence?: Defence): readonly JewelRule[] {
  if (preset === "physical" || preset === "elemental" || preset === "jewelBow") return BOW_JEWELS;
  if (preset === "spell" || preset === "jewelSpell") {
    const elementKeys: Record<string, string> = {
      "#% increased fire damage": "fire", "#% increased cold damage": "cold",
      "#% increased lightning damage": "lightning", "#% increased chaos damage": "chaos",
    };
    return SPELL_JEWELS.filter(({ key }) => {
      if (key === "#% increased elemental damage") return element !== "chaos";
      return !elementKeys[key] || elementKeys[key] === element;
    });
  }
  if (preset === "jewelMinion") return MINION_JEWELS;
  if (preset === "energyShield") return DEFENCE_JEWELS.filter((rule) => !/(?:increased armour|evasion rating)/.test(rule.key));
  if (preset === "jewelDefence" && targetDefence) {
    const keys: Record<Defence, string> = {
      armour: "#% increased armour", evasion: "#% increased evasion rating", energyShield: "#% increased maximum energy shield",
    };
    return DEFENCE_JEWELS.map((rule) =>
      Object.values(keys).includes(rule.key) && rule.key !== keys[targetDefence] ? { ...rule, weight: 0.65 } : rule);
  }
  return DEFENCE_JEWELS;
}
