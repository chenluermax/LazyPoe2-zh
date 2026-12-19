import { describe, expect, it } from "vitest";
import modData from "../data/mod-data.json";
import crossbow from "./fixtures/rare-crossbow.txt?raw";
import sword from "./fixtures/magic-sword.txt?raw";
import gloves from "./fixtures/rare-gloves.txt?raw";
import { resolveChinese } from "./chinese";
import { parseItem } from "./parser";
import { addedElemental } from "./trade";
import type { ModData } from "./possible-mods";
import { elementalDps, weaponDps } from "./weapon";

describe("weapon DPS", () => {
  it("adds up physical and elemental hits times attack speed", () => {
    const dps = weaponDps(parseItem(crossbow)!)!;
    // (28+113)/2 × 1.55 ; ((9+9)/2 + (2+38)/2) × 1.55
    expect(dps.physical).toBeCloseTo(109.275);
    expect(dps.elemental).toBeCloseTo(44.95);
    expect(dps.chaos).toBe(0);
    expect(dps.total).toBeCloseTo(154.225);
    expect(dps.physicalAtQ20).toBeCloseTo(109.275 * 1.2);
  });

  it("reads one line per element", () => {
    const dps = weaponDps(parseItem(sword)!)!;
    expect(dps.physical).toBeCloseTo(61 * 1.15);
    expect(dps.elemental).toBeCloseTo(28 * 1.15);
  });

  it("scales physical DPS to 20% quality, quality apart from increased physical damage", () => {
    // Line ends first: a checkout may store the fixture with Windows line ends (CRLF).
    const text = sword
      .replace(/\r/g, "")
      .replace("Item Class: Two Hand Swords\nRarity: Magic", "Item Class: Two Hand Swords\nRarity: Magic")
      .replace("--------\nPhysical Damage: 49-73", "--------\nQuality: +10% (augmented)\nPhysical Damage: 49-73\nChaos Damage: 10-20 (augmented)")
      .replace("+3 to Level of all Melee Skills", "+3 to Level of all Melee Skills\n{ Prefix Modifier \"Cruel\" (Tier: 5) — Damage, Physical, Attack }\n90(85-109)% increased Physical Damage");
    const dps = weaponDps(parseItem(text)!)!;
    expect(dps.chaos).toBeCloseTo(15 * 1.15);
    // 10% quality now, 90% increased: as the trade site counts it, quality multiplies on its own.
    expect(dps.physicalAtQ20).toBeCloseTo((dps.physical * 120) / 110);
  });

  it("reads a French copy", () => {
    const fr = "Classe d'objet : Arbalètes\nRareté : Rare\nNoyau\nArbalète\n--------\nDégâts physiques : 28-113\nDégâts élémentaires : 9-9 (augmented), 2-38 (augmented)\nAttaques par seconde : 1,55\n--------\nNiveau de l'objet : 77";
    expect(weaponDps(parseItem(fr)!)!.total).toBeCloseTo(154.225);
  });

  it("reads a Traditional Chinese copy, whose ranges use 到", () => {
    const zh = [
      "物品種類: 十字弓",
      "稀有度: 稀有",
      "鷹核",
      "蒼涼十字弓",
      "--------",
      "物理傷害: 28到113",
      "元素傷害: 9到9 (augmented), 2到38 (augmented)",
      "每秒攻擊次數: 1.55",
      "--------",
      "物品等級: 77",
    ].join("\n");
    const dps = weaponDps(parseItem(zh)!)!;
    expect(dps.physical).toBeCloseTo(109.275);
    expect(dps.elemental).toBeCloseTo(44.95);
    expect(dps.total).toBeCloseTo(154.225);
  });

  it("names each Traditional Chinese elemental line and uses its DPS", () => {
    const zh = [
      "物品種類: 單手劍",
      "稀有度: 稀有",
      "測試",
      "短劍",
      "--------",
      "物理傷害: 10到20",
      "火焰傷害: 10到20",
      "冰冷傷害: 10到10",
      "閃電傷害: 20到40",
      "每秒攻擊次數: 2.0",
      "--------",
      "物品等級: 1",
    ].join("\n");
    const item = parseItem(zh)!;
    expect(item.weapon?.elements).toEqual(["fire", "cold", "lightning"]);
    const dps = elementalDps(item, {})!;
    expect(dps.fire).toBeCloseTo(30);
    expect(dps.cold).toBeCloseTo(20);
    expect(dps.lightning).toBeCloseTo(60);
    expect(weaponDps(item)?.elemental).toBeCloseTo(110);
  });

  it("reads Traditional Chinese added elemental damage lines", () => {
    const item = resolveChinese(
      parseItem(
        [
          "物品種類: 單手劍",
          "稀有度: 稀有",
          "測試",
          "短劍",
          "--------",
          "{ 前綴 \"Flame\" (階層：1) — Fire, Attack }",
          "附加 10 至 20 火焰傷害",
        ].join("\n"),
      )!,
      modData as unknown as ModData,
    );
    expect(addedElemental(item, modData as unknown as ModData)).toEqual({ fire: [10, 20] });
  });

  it("is absent for armour", () => {
    expect(weaponDps(parseItem(gloves)!)).toBeUndefined();
  });
});
