export type ModifierSource = "explicit" | "fractured" | "crafted" | "desecrated" | "bloodforged" |
  "implicit" | "enchant" | "rune" | "skill";

const SOURCE_MARKER = /\s*[（(](fractured|crafted|desecrated|bloodforged|implicit|enchant|rune|破裂|破碎|已破裂|已破碎|工藝|已工藝|褻瀆|已褻瀆|固定|附魔|符文)[）)]\s*$/iu;
const LOCAL_SOURCES: Record<string, ModifierSource> = {
  破裂: "fractured", 破碎: "fractured", 已破裂: "fractured", 已破碎: "fractured",
  工藝: "crafted", 已工藝: "crafted", 褻瀆: "desecrated", 已褻瀆: "desecrated",
  固定: "implicit", 附魔: "enchant", 符文: "rune",
};

export const BONDED = /^(?:Bonded|命定|共鳴|連結|羈絆|連繫|共振)\s*[:：]\s*/iu;
export const isModifierReminder = (line: string) => /^[（(][^\d+−-].*[）)]$/u.test(line);

export function copiedModifier(line: string): { text: string; source?: ModifierSource } {
  const match = SOURCE_MARKER.exec(line);
  if (!match) return { text: line };
  const marker = match[1].toLowerCase();
  return { text: line.slice(0, match.index), source: LOCAL_SOURCES[marker] ?? marker as ModifierSource };
}
