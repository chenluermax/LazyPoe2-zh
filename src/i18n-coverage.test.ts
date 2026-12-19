import { expect, it } from "vitest";
import modData from "./data/mod-data.json";
import rareGloves from "./item/fixtures/rare-gloves.txt?raw";
import { parseItem } from "./item/parser";
import { desecratedMods, possibleMods, type ModData } from "./item/possible-mods";
import { CURRENCIES, applyCurrency, omensFor, type Grade } from "./item/currency";
import { DICTIONARIES, language, t } from "./i18n";

it.each(["fr", "zh"] as const)("every currency message has a %s version", (selectedLanguage) => {
  language.value = selectedLanguage;
  const data = modData as unknown as ModData;
  const gloves = parseItem(rareGloves)!;
  const items = [gloves, { ...gloves, rarity: "Magic", mods: gloves.mods.slice(0, 1) }, { ...gloves, rarity: "Normal", mods: [] }, { ...gloves, corrupted: true }];
  const missing = new Set<string>();
  const label = selectedLanguage === "fr" ? "French" : "Traditional Chinese";
  for (const item of items) {
    const possible = possibleMods(item, data)!;
    for (const c of CURRENCIES) {
      for (const g of (c.grades?.map((x) => x.id) ?? ["normal"]) as Grade[]) {
        const omenSets = [[], ...omensFor(c.id).map((o) => [o.name])];
        for (const omens of omenSets) {
          const out = applyCurrency(item, possible, c.id, g, { omens, desecrated: desecratedMods(item, data), essences: data.essences, itemClass: "Gloves" });
          for (const text of [out.error, out.note, out.info]) {
            if (!text) continue;
            const translated = t(text);
            // Translated sentence by sentence: what stays English is missing.
            for (const s of text.split(/(?<=[.!?])\s+/)) if (translated.includes(s) && t(s) === s) missing.add(s);
          }
        }
      }
      if (t(c.effect) === c.effect) missing.add(c.effect);
    }
  }
  expect([...missing], `Missing ${label} messages`).toEqual([]);
});

it("keeps the French and Traditional Chinese dictionaries aligned with their placeholders", () => {
  const frenchKeys = Object.keys(DICTIONARIES.fr).sort();
  const chineseKeys = Object.keys(DICTIONARIES.zh).sort();
  expect(chineseKeys).toEqual(frenchKeys);
  const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
  for (const [language, dictionary] of Object.entries(DICTIONARIES)) {
    for (const [english, translated] of Object.entries(dictionary)) {
      expect(placeholders(translated), `${language} placeholders for ${english}`).toEqual(placeholders(english));
    }
  }
});
