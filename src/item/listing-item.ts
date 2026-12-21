/**
 * A trade-site listing's item (from the fetch answer the price check already has), as lines to
 * show in the overlay: no extra request.
 */

export interface ListingLine {
  text: string;
  /** The modifier's tier as the trade site gives it ("P6", "S3"). */
  tier?: string;
}

export interface ListingSection {
  kind: "enchant" | "rune" | "implicit" | "fractured" | "explicit" | "desecrated" | "crafted";
  lines: ListingLine[];
}

export interface ListingItem {
  name: string;
  base: string;
  ilvl?: number;
  corrupted: boolean;
  /** "Quality: +12%", "Evasion Rating: 422"… */
  properties: string[];
  sections: ListingSection[];
  rarity?: "Normal" | "Magic" | "Rare" | "Unique";
  unidentified?: boolean;
  mirrored?: boolean;
  sanctified?: boolean;
  canonicalBase?: string;
  hasModifierData?: boolean;
  modifierGroups?: { kind: ListingSection["kind"]; lines: ListingLine[]; grouped: boolean }[];
}

/** "[Evasion|Evasion] Rating" → "Evasion Rating", "[Physical] Damage" → "Physical Damage". */
export function plainText(s: string): string {
  return s.replace(/\[([^\]|]*)\|([^\]]*)\]/g, "$2").replace(/\[([^\]]*)\]/g, "$1");
}

const SECTIONS: [ListingSection["kind"], string][] = [
  ["enchant", "enchantMods"],
  ["rune", "runeMods"],
  ["implicit", "implicitMods"],
  ["fractured", "fracturedMods"],
  ["explicit", "explicitMods"],
  ["desecrated", "desecratedMods"],
  ["crafted", "craftedMods"],
];

function modGroups(raw: unknown): { lines: ListingLine[]; grouped: boolean }[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((m) => {
    if (typeof m === "string") return [{ lines: plainText(m).split("\n").map((text) => ({ text })), grouped: m.includes("\n") }];
    if (!m || typeof m.description !== "string") return [];
    const tier: string | undefined = m.mods?.[0]?.tier || undefined;
    const lines = plainText(m.description)
      .split("\n")
      .map((text, i) => (i === 0 && tier ? { text, tier } : { text }));
    return [{ lines, grouped: Array.isArray(m.mods) && m.mods.length === 1 }];
  });
}

function property(p: any): string | undefined {
  const name = plainText(String(p?.name ?? ""));
  const values: string[] = Array.isArray(p?.values) ? p.values.map((v: any) => String(v?.[0] ?? "")) : [];
  if (!name) return undefined;
  // displayMode 3: the values go into the name's {0}, {1}…
  if (/\{\d+\}/.test(name)) return name.replace(/\{(\d+)\}/g, (_, i) => values[Number(i)] ?? "");
  return values.length ? `${name}: ${values.join(", ")}` : name;
}

export function listingItem(item: any): ListingItem | undefined {
  if (!item || typeof item !== "object") return undefined;
  const base = plainText(String(item.typeLine || item.baseType || ""));
  const groups = SECTIONS.map(([kind, key]) => ({ kind, groups: modGroups(item[key]) }));
  const rarities = ["Normal", "Magic", "Rare", "Unique"] as const;
  const rarity = rarities.find((value) => value.toLowerCase() === String(item.rarity ?? "").toLowerCase()) ??
    (typeof item.frameType === "number" ? rarities[item.frameType] : undefined);
  return {
    name: plainText(String(item.name || "")),
    base,
    ilvl: typeof item.ilvl === "number" ? item.ilvl : undefined,
    corrupted: !!item.corrupted,
    properties: (Array.isArray(item.properties) ? item.properties : []).map(property).filter((x: string | undefined): x is string => !!x),
    sections: groups.map(({ kind, groups }) => ({ kind, lines: groups.flatMap((group) => group.lines) })).filter((section) => section.lines.length),
    modifierGroups: groups.flatMap(({ kind, groups }) => groups.map((group) => ({ kind, ...group }))),
    canonicalBase: typeof item.baseType === "string" ? plainText(item.baseType) : undefined,
    hasModifierData: SECTIONS.some(([kind, key]) => kind !== "rune" && kind !== "enchant" && kind !== "implicit" && Array.isArray(item[key])),
    rarity,
    unidentified: item.identified === false,
    mirrored: item.mirrored === true || item.duplicated === true,
    sanctified: item.sanctified === true,
  };
}
