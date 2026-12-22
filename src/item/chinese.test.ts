import { describe, expect, it } from "vitest";
import modData from "../data/mod-data.json";
import currencyDivine from "./fixtures/currency-divine.txt?raw";
import rareGloves from "./fixtures/rare-gloves.txt?raw";
import rareWaystone from "./fixtures/rare-waystone.txt?raw";
import uniqueBelt from "./fixtures/unique-belt.txt?raw";
import {
  chineseBase,
  chineseGameName,
  chineseModText,
  englishStatKeys,
  englishStatKey,
  resolveChinese,
  zhStatKey,
  type ChineseData,
} from "./chinese";
import { parseItem } from "./parser";
import { possibleMods, currentModTiers, type ModData } from "./possible-mods";

const data = modData as unknown as ModData;
const zh = data.zh as ChineseData;

const RARITY: Record<string, string> = { Normal: "中", Magic: "魔法", Rare: "稀有", Unique: "傳奇", Currency: "通貨" };
const PROPERTY: Record<string, string> = {
  "Evasion Rating": "閃避值",
  "Energy Shield": "能量護盾",
  Armour: "護甲值",
  "Waystone Tier": "換界石階級",
  "Revives Available": "可用的復活數",
  "Monster Pack Size": "怪群大小",
  "Magic Monsters": "魔法怪物",
  "Item Rarity": "物品稀有度",
};

function chineseHeader(line: string): string {
  const m = /^\{ (?:(.+?) )?(Prefix|Suffix|Implicit|Unique) Modifier(?: "([^"]*)")?(?: \((?:Tier|Rank): (\d+)\))?(?: [—–-] (.+?))? \}$/.exec(line);
  if (!m) return line;
  const [, qualifier, kind, name, tier, tags] = m;
  const q = qualifier
    ?.replace("Fractured", "已破裂")
    .replace("Desecrated", "已褻瀆")
    .replace("Crafted", "已工藝");
  const k = { Prefix: "前綴", Suffix: "後綴", Implicit: "固定詞綴", Unique: "傳奇詞綴" }[kind]!;
  const rest = `${q ? `${q} ` : ""}${k}${name ? ` "${name}"` : ""}${tier ? ` (階層：${tier})` : ""}${tags ? ` — ${tags}` : ""}`;
  return `{ ${rest} }`;
}

function translateLine(line: string): string {
  const tag = / \((?:rune|enchant)\)$/.exec(line)?.[0] ?? "";
  const body = tag ? line.slice(0, -tag.length) : line;
  const unscalable = body.replace(/\s*[—–-]\s*Unscalable Value$/i, "");
  const clean = unscalable !== body ? unscalable : body;
  const translated = chineseModText(clean, zh);
  return `${unscalable !== body ? `${translated} — 無法變動的值` : translated}${tag}`;
}

/** A copied item as the Traditional Chinese client would show it, from an English fixture. */
function toChinese(text: string, names: Record<string, string> = {}): string {
  return text
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => {
      if (!line) return line;
      if (line === "--------") return line;
      let m: RegExpExecArray | null;
      if ((m = /^Item Class: (.+)$/.exec(line))) return `物品種類: ${zh.classNames?.[m[1]] ?? m[1]}`;
      if ((m = /^Rarity: (.+)$/.exec(line))) return `稀有度: ${RARITY[m[1]] ?? m[1]}`;
      if ((m = /^Quality: (.+)$/.exec(line))) return `品質: ${m[1]}`;
      if ((m = /^Requires: Level (\d+).*$/.exec(line))) return `需求: 等級 ${m[1]}`;
      if ((m = /^Item Level: (\d+)$/.exec(line))) return `物品等級: ${m[1]}`;
      if ((m = /^Stack Size: (.+)$/.exec(line))) return `堆疊數量: ${m[1]}`;
      if ((m = /^([A-Za-z ]+): (.+)$/.exec(line)) && PROPERTY[m[1]]) return `${PROPERTY[m[1]]}: ${m[2]}`;
      if (line === "Corrupted") return "已汙染";
      if (line.startsWith("{ ")) return chineseHeader(line);
      const name = names[line] ?? zh.names[line];
      if (name) return name;
      return translateLine(line);
    })
    .join("\n");
}

describe("Traditional Chinese item parsing", () => {
  it("normalises Chinese stat keys, including positional placeholders and game suffixes", () => {
    expect(zhStatKey("增加 20% 攻擊速度")).toBe("增加#%攻擊速度");
    expect(zhStatKey("投射物對最初3.5公尺內目標造成0%更多擊中傷害，在7公尺後為#{2}%")).toBe(
      "投射物對最初#公尺內目標造成#%更多擊中傷害,在#公尺後為#%",
    );
    expect(zhStatKey("不能冰凍 — 無法變動的值")).toBe("不能冰凍");
    expect(zhStatKey("Corrupted Blood cannot be inflicted on you — Unscalable Value")).toBe(
      "corrupted blood cannot be inflicted on you",
    );
    expect(zhStatKey("增加 37(33到38)% 閃避和能量護盾")).toBe("增加#%閃避和能量護盾");
    expect(zhStatKey("攻擊附加 12 至 19 物理傷害")).toBe("攻擊附加#至#物理傷害");
    expect(zhStatKey("+(80到89) 最大生命")).toBe("#最大生命");
  });

  it("fills positional and ordinary placeholders in Chinese mod texts", () => {
    const projectile = "Projectiles deal 0% more Hit damage to targets in the first 3.5 metres of their movement, scaling up with distance travelled to reach (7-10)% after 7 metres";
    expect(chineseModText(projectile, zh)).toBe("投射物對最初3.5公尺內目標造成0%更多擊中傷害，隨飛行距離增加，在7公尺後為(7-10)%");
    const alternating = "Alternating every 5 seconds: take 10% more Damage from Hits, take 25% more Damage over Time".replace(", take", " take");
    expect(chineseModText(alternating, zh)).toBe("每隔5秒替換：\n承受10%更多擊中傷害\n承受25%更多持續傷害");
  });

  it("parses a Chinese advanced rare item and resolves its English base, class and affix names", () => {
    const item = resolveChinese(parseItem(toChinese(rareGloves, { "Vortex Grip": "猛毒之握" }))!, data);
    expect(item.language).toBe("zh");
    expect(item.baseLabel).toBe("實用裹手");
    expect(item.baseType).toBe("Utility Wraps");
    expect(item.itemClassLabel).toBe("手套");
    expect(item.itemClass).toBe("Gloves");
    expect(item.itemLevel).toBe(71);
    expect(item.requiredLevel).toBe(61);
    expect(item.quality).toBe(20);
    expect(item.defences).toEqual({ evasion: 402, energyShield: 127 });
    expect(item.mods.map((m) => m.name)).toEqual([
      "Minstrel's",
      "Unreal",
      "Cherub's",
      "of the Kiln",
      "of Raiding",
      "of the Parched",
    ]);
    // Display lines stay in Traditional Chinese.
    expect(item.mods[0].lines[0]).toContain("閃避");
    expect(item.mods[0].lines[0]).toContain("能量護盾");
    expect(item.runes).toHaveLength(1);
    expect(item.runes[0]).toContain("閃電抗性");
    expect(possibleMods(item, data)?.baseName).toBe("Utility Wraps");
    expect(currentModTiers(item, data).every((t) => !!t)).toBe(true);
  });

  it("parses a Chinese unique item, keeping the Chinese name for display", () => {
    const item = resolveChinese(parseItem(toChinese(uniqueBelt))!, data);
    expect(item.rarity).toBe("Unique");
    expect(item.nameLabel).toBe("澤佛伊的創世紀");
    expect(item.name).toBe("Zerphi's Genesis");
    expect(item.baseLabel).toBe("重革腰帶");
    expect(item.baseType).toBe("Heavy Belt");
    expect(item.itemClass).toBe("Belts");
    expect(item.mods.find((m) => m.lines.some((l) => l.includes("無法變動的值")))?.kind).toBe("unique");
  });

  it("parses a Chinese stackable currency and resolves its English name and class", () => {
    const item = resolveChinese(parseItem(toChinese(currencyDivine))!, data);
    expect(item.rarity).toBe("Currency");
    expect(item.baseLabel).toBe("神聖石");
    expect(item.baseType).toBe("Divine Orb");
    expect(item.itemClassLabel).toBe("可堆疊通貨");
    expect(item.itemClass).toBe("Stackable Currency");
    expect(item.stackSize).toBe(3);
  });

  it("parses Chinese corrupted, unidentified and magic item lines", () => {
    const corrupted = parseItem(
      ["物品種類: 手套", "稀有度: 稀有", "猛毒之握", "實用裹手", "--------", "已污染", "--------", "物品等級: 71"].join("\n"),
    )!;
    expect(corrupted.corrupted).toBe(true);

    const unidentified = parseItem(
      ["物品種類: 手套", "稀有度: 稀有", "實用裹手", "--------", "物品等級: 71", "--------", "未鑑定 (階級：2)"].join("\n"),
    )!;
    expect(unidentified.unidentified).toBe(true);
    expect(unidentified.unidentifiedTier).toBe(2);
    const fullwidth = parseItem(
      ["物品種類: 手套", "稀有度: 稀有", "實用裹手", "--------", "物品等級: 71", "--------", "未鑑定（階級：2）"].join("\n"),
    )!;
    expect(fullwidth.unidentified).toBe(true);
    expect(fullwidth.unidentifiedTier).toBe(2);

    const magic = resolveChinese(
      parseItem(["物品種類: 手套", "稀有度: 魔法", "吟遊詩人的 實用裹手", "--------", "物品等級: 10"].join("\n"))!,
      data,
    );
    expect(magic.baseLabel).toBe("吟遊詩人的 實用裹手");
    expect(magic.baseType).toBe("Utility Wraps");
  });

  it("tolerates clipboard BOM, zero-width spaces and full-width colons", () => {
    const item = resolveChinese(
      parseItem(
        [
          "\uFEFF\u200B  物品種類：手套",
          "稀有度：稀有",
          "猛毒之握",
          "實用裹手",
          "--------",
          "物品等級：71",
        ].join("\r\n"),
      )!,
      data,
    );
    expect(item.itemClassLabel).toBe("手套");
    expect(item.itemClass).toBe("Gloves");
    expect(item.baseLabel).toBe("實用裹手");
    expect(item.baseType).toBe("Utility Wraps");
    expect(item.itemLevel).toBe(71);
  });

  it("accepts the common Traditional Chinese item class header variants", () => {
    const copy = toChinese(rareGloves, { "Vortex Grip": "猛毒之握" });
    for (const header of ["物品類別", "物品種類"]) {
      const item = resolveChinese(parseItem(copy.replace("物品種類", header))!, data);
      expect(item.itemClassLabel).toBe("手套");
      expect(item.itemClass).toBe("Gloves");
      expect(item.baseType).toBe("Utility Wraps");
    }
  });

  it("reads Chinese waystone lines and resolves the base", () => {
    const item = resolveChinese(parseItem(toChinese(rareWaystone, { "Grim Haven": "陰森避風港" }))!, data);
    expect(item.baseLabel).toBe("換界石（階級 15）");
    expect(item.baseType).toBe("Waystone (Tier 15)");
    expect(item.itemClass).toBe("Waystones");
    expect(item.mods.map((m) => m.name)).toEqual(["Infernal", "Brutal", "of Erosion", "of Toughness"]);
    expect(item.corrupted).toBe(true);
  });

  it("finds Chinese bases inside magic names and translates the common game names", () => {
    expect(chineseBase("實用裹手", zh)).toBe("Utility Wraps");
    expect(chineseBase("吟遊詩人的 實用裹手", zh)).toBe("Utility Wraps");
    expect(chineseGameName("Exalted Orb", zh)).toBe("崇高石");
    expect(englishStatKey("增加 20% 攻擊速度", zh)).toBe("#% increased attack speed");
    expect(englishStatKeys("增加 20% 暈眩累積", zh)).toEqual(
      expect.arrayContaining(["causes #% increased stun buildup", "#% increased stun buildup"]),
    );
  });

  it("resolves Chinese names that are only in the name table (no English base entry)", () => {
    const item = resolveChinese(
      parseItem(["物品種類: 可堆疊通貨", "稀有度: 通貨", "瑟薇拉的血石", "--------", "堆疊數量: 1/20"].join("\n"))!,
      data,
    );
    expect(item.baseLabel).toBe("瑟薇拉的血石");
    expect(item.baseType).toBe("Bloodstone of Sevira");
  });
});
