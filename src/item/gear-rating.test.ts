import { describe, expect, it } from "vitest";
import bundled from "../data/mod-data.json";
import { itemModText, language } from "../i18n";
import { ratingText } from "../i18n-gear-rating.zh-TW";
import { modData, readItem } from "../mod-data";
import { resolveChinese } from "./chinese";
import { clipboardRatingFacts, listingRatingFacts, parseGearRatingCopy } from "./gear-rating-facts";
import { evaluateGear, rateCopiedGear, rateListingGear } from "./gear-rating";
import {
  RATING_CATEGORIES, RATING_PRESETS, defaultRatingChecks, ratingMetricLabel,
  type CraftTarget, type GearRatingConfig, type RatingCheck,
} from "./gear-rating-presets";
import { listingItem } from "./listing-item";
import { parseItem } from "./parser";
import type { ModData } from "./possible-mods";
import { DEFAULT_TRADE_OPTIONS, presetPicks, tradeQuery, tradeSearch, type Picks } from "./trade";

const data = bundled as unknown as ModData;
const config = (preset: GearRatingConfig["preset"], options: Partial<GearRatingConfig> = {}): GearRatingConfig =>
  ({ version: 1, enabled: true, preset, ...options });
const copy = (text: string, source = data) => {
  const item = parseItem(text) ?? parseGearRatingCopy(text, source);
  if (!item) throw new Error(`Could not parse: ${text.slice(0, 60)}`);
  return resolveChinese(item, source);
};

const arch = `Rarity: Rare
Dusk Arch
Warmonger Bow
--------
Quality: +20% (augmented)
Physical Damage: 225-390 (augmented)
Lightning Damage: 2-144
Critical Hit Chance: 5.00%
Attacks per Second: 1.39 (augmented)
--------
Requires: Level 77, 163 Dex
--------
Sockets: S S
--------
Item Level: 82
--------
Gain 5% of Damage as Extra Damage of all Elements (rune)
Bow Attacks fire an additional Arrow (rune)
Bonded: 20% increased Projectile Speed (rune)
Bonded: 8% chance to gain an additional random Charge when you gain a Charge (rune)
--------
+60 to Accuracy Rating (fractured)
Leeches 8.74% of Physical Damage as Life (fractured)
15% increased Light Radius (fractured)
160% increased Physical Damage
Adds 2 to 144 Lightning Damage
16% increased Attack Speed (desecrated)
Companions have 12% increased Attack Speed (desecrated)
Adds 16 to 41 Physical Damage (crafted)`;

const blast = `Rarity: Rare
Dusk Blast
Warmonger Bow
--------
Quality: +20% (augmented)
Physical Damage: 246-353 (augmented)
Critical Hit Chance: 5.00%
Attacks per Second: 1.41 (augmented)
--------
Requires: Level 77, 163 Dex
--------
Sockets: S S
--------
Item Level: 82
--------
Can have 1 additional Crafted Modifier (rune)
Bow Attacks fire an additional Arrow (rune)
Bonded: 20% increased Projectile Speed (rune)
--------
163% increased Physical Damage
98% increased Elemental Damage with Attacks
+29 to Dexterity
17% increased Attack Speed (desecrated)
Companions have 18% increased Attack Speed (desecrated)
Adds 22 to 28 Physical Damage (crafted)
+2 to Level of all Attack Skills (crafted)`;

const shoes = `Rarity: Rare
Demon Spur
Flax Sandals
--------
Quality: +10% (augmented)
Energy Shield: 56 (augmented)
--------
Requires: Level 56, 60 Int
--------
Sockets: S
--------
Item Level: 80
--------
5% increased Movement Speed (rune)
Bonded: 10% increased Cooldown Recovery Rate (rune)
--------
30% increased Movement Speed
+110 to maximum Life
+72 to maximum Mana
+37% to Cold Resistance
+28% to Lightning Resistance
+35% to Fire Resistance (crafted)`;

const shoesZh = `物品種類: 鞋子
稀有度: 稀有
惡魔 馬刺
亞麻便鞋
--------
品質: +10%
能量護盾: 56
--------
物品等級: 80
--------
增加5%移動速度 (符文)
連結：增加10%冷卻時間恢復率 (符文)
--------
增加30%移動速度
+110最大生命
+72最大魔力
+37%冰冷抗性
+28%閃電抗性
+35%火焰抗性 (工藝)`;

const jewel = `Item Class: Jewels
Rarity: Rare
Vortex Glimmer
Emerald
--------
Item Level: 81
--------
12% increased Damage with Bows
10% increased Projectile Damage
4% increased Attack Speed
12% increased Elemental Ailment Threshold`;

const jewelZh = `物品種類: 珠寶
稀有度: 稀有
漩渦 微光
綠寶石
--------
物品等級: 81
--------
持弓類武器時增加12%傷害
增加10%投射物傷害
增加4%攻擊速度
增加12%元素異常狀態門檻`;

const part = (rating: ReturnType<typeof rateCopiedGear>, id: string) => rating?.use.parts.find((entry) => entry.id === id);

describe("price checks for ordinary equipment copies", () => {
  const statFilters = (result: object) => (result as {
    query: { stats: { filters: { id: string; value: { min?: number; option?: number } }[] }[] };
  }).query.stats.flatMap(({ filters }) => filters.map(({ id, value }) => ({ id, ...value })));

  it("sends the English bow's copied rolls while keeping socketed runes optional", () => {
    const item = readItem(arch)!;
    const { found, query } = tradeSearch(item, modData);
    expect(found.unknown).toEqual([]);
    expect(item.mods).toEqual([]);
    expect(found.rows.filter(({ group }) => group === "modifier")).toHaveLength(8);
    expect(statFilters(query)).toEqual([
      { id: "explicit.stat_691932474", min: 60 },
      { id: "explicit.stat_55876295", min: 8.74 },
      { id: "explicit.stat_1263695895", min: 15 },
      { id: "explicit.stat_1509134228", min: 160 },
      { id: "explicit.stat_3336890334", min: 73 },
      { id: "explicit.stat_210067635", min: 16 },
      { id: "explicit.stat_666077204", min: 12 },
      { id: "explicit.stat_1940865751", min: 28 },
    ]);

    const runes = found.rows.filter(({ group }) => group === "rune");
    const defaults = presetPicks(found, "similar", DEFAULT_TRADE_OPTIONS);
    expect(runes.every(({ key }) => !defaults[key].checked)).toBe(true);
    const picks: Picks = Object.fromEntries(runes.map(({ key }) => [key, { ...defaults[key], checked: true }]));
    expect(statFilters(tradeQuery(found, picks, DEFAULT_TRADE_OPTIONS, item))).toEqual([
      { id: "rune.stat_731403740", min: 5 },
      { id: "rune.stat_3885405204", min: 1 },
      { id: "rune.stat_1631975646", min: 20 },
      { id: "rune.stat_1712188793", min: 8 },
    ]);
    expect(tradeSearch(readItem(blast)!, modData).found.rows).toContainEqual(expect.objectContaining({
      group: "rune", value: 1, target: { kind: "stat", id: "rune.stat_1963398329" },
    }));
  });

  it("uses Traditional Chinese modifiers and totals, with separate rune and explicit movement filters", () => {
    const item = readItem(shoesZh
      .replace("(符文)", "（符文）")
      .replace("(工藝)", "（工藝）")
      .replace("--------\n增加30%移動速度", "增加30%移動速度")
      .concat("\n（詞綴說明）\n已污染"))!;
    const { found, query } = tradeSearch(item, modData);
    expect(item.corrupted).toBe(true);
    expect(found.base).toBe("Flax Sandals");
    expect(found.unknown).toEqual([]);
    expect(statFilters(query)).toEqual(expect.arrayContaining([
      { id: "pseudo.pseudo_total_elemental_resistance", min: 100 },
      { id: "explicit.stat_2250533757", min: 30 },
      { id: "explicit.stat_3299347043", min: 110 },
      { id: "explicit.stat_3372524247", min: 35 },
    ]));
    const byTotal = statFilters(tradeSearch(item, modData, { totals: "total", minPercent: 90 }).query);
    expect(byTotal).toContainEqual({ id: "pseudo.pseudo_total_life", min: 99 });
    expect(byTotal.some(({ id }) => id === "explicit.stat_3299347043")).toBe(false);
    const modsOnly = statFilters(tradeSearch(item, modData, { totals: "mods" }).query);
    expect(modsOnly.some(({ id }) => id.startsWith("pseudo."))).toBe(false);
    expect(statFilters(tradeSearch(item, modData, { startTicks: "none" }).query)).toEqual([]);

    const runes = found.rows.filter(({ group }) => group === "rune");
    const defaults = presetPicks(found, "similar", DEFAULT_TRADE_OPTIONS);
    const picks: Picks = Object.fromEntries(runes.map(({ key }) => [key, { ...defaults[key], checked: true }]));
    expect(statFilters(tradeQuery(found, picks, DEFAULT_TRADE_OPTIONS, item))).toEqual([
      { id: "rune.stat_2250533757", min: 5 },
      { id: "rune.stat_232299587", min: 10 },
    ]);
  });

  it("keeps advanced rolls, tiers and preset selection when runes share the modifier section", () => {
    const advanced = arch.replace(
      /\n--------\n\+60 to Accuracy Rating[\s\S]*$/,
      '\n{ Prefix Modifier "Merciless" (Tier: 1) — Physical }\n160(150-165)% increased Physical Damage\n' +
      '{ Suffix Modifier "of Rage" (Tier: 4) — Speed }\n16(14-16)% increased Attack Speed',
    );
    const { found, query } = tradeSearch(readItem(`Item Class: Bows\n${advanced}`)!, modData, { totals: "mods" });
    expect(found.unknown).toEqual([]);
    expect(found.rows.filter(({ group }) => group === "rune")).toHaveLength(4);
    expect(found.rows.find(({ group }) => group === "prefix")).toMatchObject({ tier: 1, range: [150, 165] });
    expect(found.rows.find(({ group }) => group === "suffix")).toMatchObject({ tier: 4, range: [14, 16] });
    expect(statFilters(query)).toEqual([{ id: "explicit.stat_1509134228", min: 160 }]);
  });

  it("creates equivalent explicit filters for English and Traditional Chinese jewels", () => {
    const search = (text: string) => tradeSearch(readItem(text)!, modData, { totals: "mods" });
    const english = search(jewel);
    const chinese = search(jewelZh);
    expect(english.found.unknown).toEqual([]);
    expect(chinese.found.unknown).toEqual([]);
    expect(statFilters(english.query)).toHaveLength(4);
    expect(statFilters(chinese.query)).toEqual(statFilters(english.query));
  });
});

describe("local gear rating", () => {
  it("handles imported rating rules with malformed values and custom metric names", () => {
    const check: RatingCheck = { metric: "movement", floor: 0, target: 35, weight: 10, section: "attributes" };
    for (const malformed of [{ ...check, target: 0 }, { ...check, weight: -1 }, { ...check, metric: "" }]) {
      expect(rateCopiedGear(copy(shoes), data, config("life", { overrides: { boots: { checks: [malformed] } } }))).toBeUndefined();
    }
    const custom = config("life", { overrides: { boots: { checks: [{ ...check, metric: "constructor" }], combos: [] } } });
    expect(rateCopiedGear(copy(shoes), data, custom)?.use).toMatchObject({ status: "partial", score: 0 });
  });

  it("reads the sample bows, their panel DPS and independent rune and skill benefits", () => {
    const first = rateCopiedGear(copy(arch), data, config("physical"))!;
    const second = rateCopiedGear(copy(blast), data, config("physical"))!;
    expect(first.use.status).toBe("complete");
    expect(second.use.status).toBe("complete");
    expect(first.facts.dps?.physical).toBeCloseTo(427.425);
    expect(first.facts.dps?.elemental).toBeCloseTo(101.47);
    expect(second.facts.dps?.physical).toBeCloseTo(422.295);
    expect(part(first, "arrows")?.value).toBe(1);
    expect(part(first, "physicalAsExtra")?.value).toBe(5);
    expect(part(second, "attackLevels")?.value).toBe(2);
    expect(part(first, "attackSpeed")).toBeUndefined();
    expect(part(second, "attackSpeed")).toBeUndefined();
    const withoutArrows = rateCopiedGear(copy(arch), data, config("physical", { flags: { arrows: false } }))!;
    expect(part(withoutArrows, "arrows")).toBeUndefined();
    expect(part(withoutArrows, "combo:main")).toBeUndefined();
    expect(withoutArrows.use.score).toBeLessThan(first.use.score!);
  });

  it("uses actual movement and individual resistances of the sample shoes", () => {
    const english = rateCopiedGear(copy(shoes), data, config("life"))!;
    const traditional = rateCopiedGear(copy(shoesZh), data, config("life"))!;
    expect(english.use.status).toBe("complete");
    expect(traditional.use.status).toBe("complete");
    expect(traditional.use.score).toBe(english.use.score);
    expect(english.facts.defences?.energyShield).toBe(56);
    expect(part(english, "movement")?.value).toBe(35);
    expect(part(english, "life")?.value).toBe(110);
    expect(part(english, "fire")?.value).toBe(35);
    expect(part(english, "cold")?.value).toBe(37);
    expect(part(english, "lightning")?.value).toBe(28);
    expect(part(english, "cooldown")).toBeUndefined();
    const bonded = rateCopiedGear(copy(shoesZh), data, config("life", { flags: { bonded: true } }));
    expect(part(bonded, "cooldown")?.value).toBe(10);
  });

  it("compares advanced and ordinary English and Traditional Chinese copies with listings", () => {
    const englishAdvanced = jewel.replace("12% increased Damage with Bows", '{ Prefix Modifier (Tier: 1) }\n12(9-12)% increased Damage with Bows')
      .replace("10% increased Projectile Damage", '{ Prefix Modifier (Tier: 1) }\n10(8-12)% increased Projectile Damage')
      .replace("4% increased Attack Speed", '{ Suffix Modifier (Tier: 1) }\n4(2-4)% increased Attack Speed')
      .replace("12% increased Elemental Ailment Threshold", '{ Suffix Modifier (Tier: 1) }\n12(12-18)% increased Elemental Ailment Threshold');
    const traditionalAdvanced = jewelZh.replace("持弓類武器時增加12%傷害", "{ 前綴 (階層：1) }\n持弓類武器時增加12(9–12)%傷害")
      .replace("增加10%投射物傷害", "{ 前綴 (階層：1) }\n增加10(8–12)%投射物傷害")
      .replace("增加4%攻擊速度", "{ 後綴 (階層：1) }\n增加4(2–4)%攻擊速度")
      .replace("增加12%元素異常狀態門檻", "{ 後綴 (階層：1) }\n增加12(12–18)%元素異常狀態門檻");
    const listing = (copyText: string, base: string) => listingItem({
      baseType: base, frameType: 2, ilvl: 81,
      explicitMods: copyText.split("--------").slice(-1)[0].trim().split("\n").map((description, index) =>
        ({ description, mods: [{ tier: index < 2 ? "P1" : "S1" }] })),
    });
    const bow = config("jewelBow");
    for (const text of [jewel, jewelZh, englishAdvanced, traditionalAdvanced]) {
      expect(rateCopiedGear(copy(text), data, bow)?.use).toMatchObject({ score: 76.7, status: "complete" });
    }
    expect(rateListingGear(listing(jewel, "Emerald"), data, bow)?.use).toMatchObject({ score: 76.7, status: "complete" });
    expect(rateListingGear(listing(jewelZh, "綠寶石"), data, bow)?.use).toMatchObject({ score: 76.7, status: "complete" });
    expect(rateCopiedGear(copy(jewel), data, config("jewelSpell"))?.use.score).toBe(0);
    expect(rateCopiedGear(copy(jewel.replace("Rarity: Rare", "Rarity: Unique")), data, bow)).toBeUndefined();
  });

  it("supports conditions and one shared 20-point cap for an advanced mixed jewel modifier", () => {
    const combined = `Item Class: Jewels
Rarity: Rare
Example Jewel
Emerald
--------
Item Level: 82
--------
{ Prefix Modifier (Tier: 1) }
12% increased Damage with Bows
10% increased Projectile Damage
{ Suffix Modifier (Tier: 1) }
4% increased Attack Speed
{ Suffix Modifier (Tier: 1) }
18% increased Critical Damage Bonus`;
    const normal = rateCopiedGear(copy(combined), data, config("jewelBow"))!;
    const critical = rateCopiedGear(copy(combined), data, config("jewelBow", { flags: { critical: true } }))!;
    expect(normal.use.score).toBe(50);
    expect(critical.use.score).toBe(63);
    const listing = listingItem({
      baseType: "Emerald", frameType: 2, ilvl: 82,
      explicitMods: [{ description: "12% increased Damage with Bows\n10% increased Projectile Damage", mods: [{ tier: "P1" }] },
        { description: "4% increased Attack Speed", mods: [{ tier: "S1" }] }, { description: "18% increased Critical Damage Bonus", mods: [{ tier: "S1" }] }],
    });
    expect(rateListingGear(listing, data, config("jewelBow"))?.use.score).toBe(50);
  });

  it("uses the projectile damage roll instead of the recent-melee duration in both languages", () => {
    const english = jewel.replace("12% increased Elemental Ailment Threshold",
      "18% increased Projectile Damage if you've dealt a Melee Hit in the past eight seconds");
    const traditional = jewelZh.replace("增加12%元素異常狀態門檻",
      "如果你在過去8秒內以近戰擊中，增加18%則投射物傷害");
    for (const text of [english, traditional]) {
      expect(rateCopiedGear(copy(text), data, config("jewelBow"))?.use).toMatchObject({ score: 76.7, status: "complete" });
      const conditional = config("jewelBow", { flags: { recentMelee: true } });
      expect(rateCopiedGear(copy(text), data, conditional)?.use).toMatchObject({ score: 89.7, status: "complete" });
    }
  });

  it("shows partial results for missing listing data and for passive-tree dependent jewels", () => {
    const incomplete = listingItem({
      baseType: "Warmonger Bow", frameType: 2,
      properties: [{ name: "Physical Damage", values: [["225-390", 0]] }, { name: "Attacks per Second", values: [["1.39", 0]] }],
    });
    const listed = rateListingGear(incomplete, data, config("physical"));
    expect(listed?.use.status).toBe("partial");
    expect(listed?.use.grade).toBeUndefined();
    const radius = jewel.replace("Emerald", "Time-Lost Emerald").replace("12% increased Damage with Bows", "2% increased Damage with Bows")
      .replace("10% increased Projectile Damage", "2% increased Projectile Damage").replace("4% increased Attack Speed", "2% increased Attack Speed")
      .replace("12% increased Elemental Ailment Threshold", "24% increased Effect of Small Passive Skills in Radius");
    const rated = rateCopiedGear(copy(radius), data, config("jewelBow"));
    expect(rated?.use.status).toBe("partial");
    expect(rated?.use.issues).toContain("Requires a passive tree socket");
    expect(rated?.use.grade).toBeUndefined();
  });

  it("separates crafting from use, models item level, and reports full jewel suffixes", () => {
    const speed: CraftTarget = { family: "MovementVelocity", minTier: 1, kind: "prefix", source: "natural" };
    const withCraft = config("life", { overrides: { boots: { craft: [speed] } } });
    const initial = rateCopiedGear(copy(shoes), data, config("life"))!;
    const rated = rateCopiedGear(copy(shoes), data, withCraft)!;
    expect(rated.use).toEqual(initial.use);
    expect(rated.craft?.lines).toMatchObject([{ status: "level", itemLevel: 82 }]);

    const prefixOnly = jewel.split("\n4% increased Attack Speed")[0];
    const bows = config("jewelBow", { overrides: { jewel: {
      craft: [{ family: "IncreasedAttackSpeed", minTier: 1, kind: "suffix", source: "natural" }],
    } } });
    expect(rateCopiedGear(copy(prefixOnly), data, bows)?.craft?.lines[0].status).toBe("available");
    const full = prefixOnly + "\n12% increased Elemental Ailment Threshold\n12% increased Charm Effect Duration";
    expect(rateCopiedGear(copy(full), data, bows)?.craft?.lines[0].status).toBe("slot");
    const retained = rateCopiedGear(copy(jewel.replace("4% increased Attack Speed", "4% increased Attack Speed (fractured)")), data, bows)!;
    expect(retained.craft?.lines[0].status).toBe("fractured");
    expect(rateCopiedGear(copy(jewel + "\n--------\nCorrupted"), data, bows)?.craft?.status).toBe("blocked");
  });

  it("caps verdicts when a required attribute fails and takes the highest exclusive combination", () => {
    const checks: RatingCheck[] = [
      { metric: "movement", section: "attributes", floor: 0, target: 35, required: 36, weight: 1 },
    ];
    const overrides: GearRatingConfig["overrides"] = { boots: { checks, combos: [
      { id: "smaller", group: "movement", points: 10, all: [{ metric: "movement", minimum: 20 }] },
      { id: "larger", group: "movement", points: 20, all: [{ metric: "movement", minimum: 30 }] },
    ] } };
    const rated = rateCopiedGear(copy(shoes), data, config("life", { overrides }))!;
    expect(rated.use.score).toBe(100);
    expect(rated.use.grade).toBe(2);
    expect(rated.use.issues).toContain("An essential requirement was not met");
    expect(rated.use.parts.filter((entry) => entry.section === "combination")).toMatchObject([{ points: 20, max: 20 }]);
  });

  it("refreshes cached rolls and distinguishes missing targets on new data", () => {
    const local: ModData = { ...data };
    const base = copy(jewel, local);
    const bows = config("jewelBow", { overrides: { jewel: {
      craft: [{ family: "IncreasedAttackSpeed", minTier: 1, kind: "suffix", source: "natural" }],
    } } });
    expect(evaluateGear(clipboardRatingFacts(base, local), local, bows)?.craft?.lines[0].status).toBe("retained");
    local.mods = local.mods.filter((mod) => mod.domain !== "misc" || mod.type !== "IncreasedAttackSpeed");
    local.generatedAt += "-new";
    const result = evaluateGear(clipboardRatingFacts(base, local), local, bows);
    expect(result?.craft?.lines[0].status).toBe("unavailable");
    expect(result?.use.status).toBe("partial");
    expect(listingRatingFacts(listingItem({ baseType: "Emerald", frameType: 3 })!, local).rarity).toBe("Unique");
  });

  it("renders new rating labels in English and Traditional Chinese", () => {
    try {
      language.value = "en";
      expect(ratingText("At least {n}/100", { n: 51 })).toBe("At least 51/100");
      language.value = "zh";
      expect(ratingText("At least {n}/100", { n: 51 })).toBe("至少 51/100");
      expect(ratingText("Craft rating")).toBe("製作分");
      expect(itemModText(ratingText("constructor"))).toBe("constructor");
      for (const label of [...Object.values(RATING_CATEGORIES), ...Object.values(RATING_PRESETS)]) {
        expect(ratingText(label)).not.toBe(label);
      }
      for (const preset of Object.keys(RATING_PRESETS) as (keyof typeof RATING_PRESETS)[]) {
        for (const category of Object.keys(RATING_CATEGORIES) as (keyof typeof RATING_CATEGORIES)[]) {
          for (const check of defaultRatingChecks(config(preset), category, ["bow", "twohand", "int_armour"])) {
            const label = ratingMetricLabel(check.metric)!;
            expect(ratingText(label)).not.toBe(label);
          }
        }
      }
    } finally {
      language.value = "en";
    }
  });
});
