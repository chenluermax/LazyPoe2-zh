import { statKey } from "./chinese-data.mjs";

export function tradeAugmentIds(groups) {
  return Object.fromEntries(["rune", "enchant"].map((kind) => {
    const entries = groups.find((group) => group.id === kind)?.entries ?? [];
    if (!entries.length) throw new Error(`trade ${kind} stats are missing`);
    const stats = {};
    for (const { id, text } of entries) {
      const local = / \(local\)$/i.test(text);
      const key = statKey(text.replace(/ \(local\)$/i, "").replace(/\u2019/g, "'"));
      const ids = ((stats[key] ??= {})[local ? "local" : "global"] ??= []);
      if (!ids.includes(id)) ids.push(id);
    }
    return [kind, stats];
  }));
}
