<script setup lang="ts">
import { computed, ref } from "vue";
import { gameName, itemModText } from "../i18n";
import { ratingText } from "../i18n-gear-rating.zh-TW";
import { modData, modDataVersion, readItem } from "../mod-data";
import GearRatingDetails from "./GearRatingDetails.vue";
import { rateCopiedGear } from "../item/gear-rating";
import { ratingCategory, type GearCategory } from "../item/gear-rating-facts";
import {
  DEFAULT_RATING, defaultJewelRules, defaultRatingChecks, RATING_CATEGORIES,
  RATING_LEVELS, RATING_PRESETS, ratingFlag, ratingMetricLabel, validRatingConfig, type CraftTarget, type GearRatingConfig,
  type JewelRule, type PresetId, type RatingCategoryOverride, type RatingFlag,
} from "../item/gear-rating-presets";
import { canSpawn, type BaseDef, type ModDef } from "../item/possible-mods";

const props = defineProps<{ config?: GearRatingConfig }>();
const emit = defineEmits<{ change: [config: GearRatingConfig] }>();
const config = computed(() => validRatingConfig(props.config) ? props.config : DEFAULT_RATING);
const update = (change: Partial<GearRatingConfig>) => emit("change", { ...config.value, ...change });
const changePreset = (event: Event) => update({ preset: (event.target as HTMLSelectElement).value as PresetId });
const category = ref<GearCategory>("boots");
const baseName = ref("");
const previewText = ref("");
const error = ref("");
const ruleJson = ref("");
const editingJson = ref(false);

const preview = computed(() => {
  void modDataVersion.revision;
  const item = readItem(previewText.value);
  return item ? rateCopiedGear(item, modData, { ...config.value, enabled: true }) : undefined;
});
const referenceBases = computed(() => {
  void modDataVersion.revision;
  return Object.entries(modData.bases).filter(([, base]) => ratingCategory(base) === category.value)
    .sort(([leftName, left], [rightName, right]) => right.level - left.level || leftName.localeCompare(rightName));
});
const reference = computed<[string, BaseDef] | undefined>(() =>
  referenceBases.value.find(([name]) => name === baseName.value) ?? referenceBases.value[0]);
const current = computed(() => config.value.overrides?.[category.value] ?? {});
const checks = computed(() => current.value.checks ?? defaultRatingChecks(config.value, category.value, reference.value?.[1].tags ?? []));
const jewelRules = computed(() => current.value.jewelRules ?? defaultJewelRules(config.value.preset, config.value.element, config.value.jewelDefence));

function updateCategory(change: Partial<RatingCategoryOverride>) {
  update({ overrides: { ...config.value.overrides, [category.value]: { ...current.value, ...change } } });
}

function resetCategory() {
  const rest = { ...config.value.overrides };
  delete rest[category.value];
  update({ overrides: rest });
  editingJson.value = false;
  error.value = "";
}

const numberInput = (event: Event) => (event.target as HTMLInputElement).valueAsNumber;
function setCheck(index: number, key: "weight" | "target" | "floor" | "required", event: Event) {
  const value = numberInput(event);
  if (!Number.isFinite(value) && key !== "required") return;
  const previous = checks.value[index];
  const next = { ...previous, [key]: Number.isFinite(value) ? value : undefined };
  if (next.target <= next.floor || next.weight < 0) {
    (event.target as HTMLInputElement).value = String(previous[key] ?? "");
    return;
  }
  updateCategory({ checks: checks.value.map((entry, offset) => offset === index ? next : entry) });
}

function setJewel(index: number, key: "weight" | "target", event: Event) {
  const value = numberInput(event);
  if (key === "weight" ? !Number.isFinite(value) || value < 0 || value > 1 : value <= 0) {
    (event.target as HTMLInputElement).value = String(jewelRules.value[index][key] ?? "");
    return;
  }
  updateCategory({ jewelRules: jewelRules.value.map((entry, offset) => offset === index ?
    { ...entry, [key]: Number.isFinite(value) ? value : undefined } : entry) });
}

function changeLevels(index: number, event: Event) {
  const old = config.value.levels ?? RATING_LEVELS;
  const next: [number, number, number] = [...old];
  next[index] = numberInput(event);
  if (next.every((value) => value > 0 && value <= 100) && next[0] < next[1] && next[1] < next[2]) {
    update({ levels: next });
  } else {
    (event.target as HTMLInputElement).value = String(old[index]);
  }
}

const FLAGS: { id: RatingFlag; label: string }[] = [
  { id: "arrows", label: "Uses additional arrows" }, { id: "critical", label: "Uses critical strikes" },
  { id: "bonded", label: "Activates Bonded effects" }, { id: "companions", label: "Uses companions" },
  { id: "recentMelee", label: "Hits with melee recently" }, { id: "boss", label: "Rates damage against rare and unique enemies" },
];

const craftSide = ref<CraftTarget["kind"]>("prefix");
const craftSource = ref<CraftTarget["source"]>("natural");
const craftFamily = ref("");
const craftTier = ref(1);
const craftOptions = computed(() => {
  const base = reference.value?.[1];
  if (!base) return [];
  const options = new Map<string, ModDef>();
  const pool = craftSource.value === "desecrated" ? modData.desecrated : modData.mods;
  for (const mod of pool) {
    if (mod.kind !== craftSide.value || !canSpawn(mod, base)) continue;
    if ((options.get(mod.type)?.level ?? -1) < mod.level) options.set(mod.type, mod);
  }
  return [...options.values()].sort((left, right) => left.text.localeCompare(right.text));
});

function addCraftTarget() {
  if (!craftOptions.value.some((mod) => mod.type === craftFamily.value)) return;
  const target = { kind: craftSide.value, source: craftSource.value, family: craftFamily.value, minTier: Math.max(1, Math.trunc(craftTier.value) || 1) };
  const kept = (current.value.craft ?? []).filter((other) =>
    other.kind !== target.kind || other.source !== target.source || other.family !== target.family);
  updateCategory({ craft: [...kept, target] });
}

function showEditor() {
  ruleJson.value = JSON.stringify(current.value, null, 2);
  editingJson.value = true;
  error.value = "";
}

function saveEditor() {
  try {
    const value = JSON.parse(ruleJson.value) as RatingCategoryOverride;
    const next = { ...config.value, overrides: { ...config.value.overrides, [category.value]: value } };
    if (!validRatingConfig(next)) throw new Error();
    emit("change", next);
    editingJson.value = false;
    error.value = "";
  } catch {
    error.value = "The rating rules could not be read.";
  }
}

const checked = (event: Event) => (event.target as HTMLInputElement).checked;
const jewelLabel = (rule: JewelRule) => itemModText(rule.key);
</script>

<template>
  <section class="rating-settings">
    <label class="enable">
      <input type="checkbox" :checked="config.enabled" @change="update({ enabled: checked($event) })" />
      <b>{{ ratingText("Rule-based gear rating") }}</b>
    </label>
    <template v-if="config.enabled">
      <label>
        {{ ratingText("Rating preset") }}
        <select :value="config.preset" @change="changePreset">
          <option v-for="(label, id) in RATING_PRESETS" :key="id" :value="id">{{ ratingText(label) }}</option>
        </select>
      </label>
      <label v-if="config.preset === 'spell' || config.preset === 'jewelSpell'">
        {{ ratingText("Main damage type") }}
        <select :value="config.element ?? ''" @change="update({ element: (($event.target as HTMLSelectElement).value || undefined) as GearRatingConfig['element'] })">
          <option value="">{{ ratingText("No specific element") }}</option>
          <option value="fire">{{ ratingText("Fire damage") }}</option>
          <option value="cold">{{ ratingText("Cold damage") }}</option>
          <option value="lightning">{{ ratingText("Lightning damage") }}</option>
          <option value="chaos">{{ ratingText("Chaos damage") }}</option>
        </select>
      </label>
      <label v-if="config.preset === 'jewelDefence'">
        {{ ratingText("Main defence") }}
        <select :value="config.jewelDefence ?? ''" @change="update({ jewelDefence: (($event.target as HTMLSelectElement).value || undefined) as GearRatingConfig['jewelDefence'] })">
          <option value="">{{ ratingText("Any defence") }}</option>
          <option value="armour">{{ ratingText("Armour") }}</option>
          <option value="evasion">{{ ratingText("Evasion Rating") }}</option>
          <option value="energyShield">{{ ratingText("Energy Shield") }}</option>
        </select>
      </label>
      <details>
        <summary>{{ ratingText("Rating conditions and thresholds") }}</summary>
        <div class="flags">
          <label v-for="flag in FLAGS" :key="flag.id">
            <input type="checkbox" :checked="ratingFlag(config, flag.id)"
              @change="update({ flags: { ...config.flags, [flag.id]: checked($event) } })" />
            {{ ratingText(flag.label) }}
          </label>
        </div>
        <div class="controls">
          <label v-for="(level, index) in (config.levels ?? RATING_LEVELS)" :key="index">
            {{ ratingText(index === 0 ? "Fair match" : index === 1 ? "Good match" : "Excellent match") }}
            <input type="number" min="1" max="100" :value="level" @change="changeLevels(index, $event)" />
          </label>
        </div>
      </details>
      <details>
        <summary>{{ ratingText("Edit rules by item type") }}</summary>
        <div class="controls">
          <label>
            {{ ratingText("Item type") }}
            <select v-model="category" @change="baseName = ''; craftFamily = ''; editingJson = false; error = ''">
              <option v-for="(label, id) in RATING_CATEGORIES" :key="id" :value="id">{{ ratingText(label) }}</option>
            </select>
          </label>
          <label v-if="reference">
            {{ ratingText("Reference base") }}
            <select :value="reference[0]" @change="baseName = ($event.target as HTMLSelectElement).value; craftFamily = ''">
              <option v-for="[name] in referenceBases" :key="name" :value="name">{{ gameName(name) }}</option>
            </select>
          </label>
        </div>
        <table v-if="category !== 'jewel' && checks.length">
          <thead><tr><th>{{ ratingText("Attribute") }}</th><th>{{ ratingText("Weight") }}</th><th>{{ ratingText("Start value") }}</th><th>{{ ratingText("Full points at") }}</th><th>{{ ratingText("Required value") }}</th></tr></thead>
          <tbody>
            <tr v-for="(entry, index) in checks" :key="`${entry.metric}:${entry.section}`">
              <td>{{ itemModText(ratingText(ratingMetricLabel(entry.metric) ?? entry.metric)) }}</td>
              <td><input type="number" min="0" :aria-label="ratingText('Weight')" :value="entry.weight" @change="setCheck(index, 'weight', $event)" /></td>
              <td><input type="number" :aria-label="ratingText('Start value')" :value="entry.floor" @change="setCheck(index, 'floor', $event)" /></td>
              <td><input type="number" :aria-label="ratingText('Full points at')" :value="entry.target" @change="setCheck(index, 'target', $event)" /></td>
              <td><input type="number" :aria-label="ratingText('Required value')" :value="entry.required ?? ''" @change="setCheck(index, 'required', $event)" /></td>
            </tr>
          </tbody>
        </table>
        <table v-else-if="category === 'jewel' && jewelRules.length">
          <thead><tr><th>{{ ratingText("Attribute") }}</th><th>{{ ratingText("Weight") }}</th><th>{{ ratingText("Full points at") }}</th></tr></thead>
          <tbody>
            <tr v-for="(entry, index) in jewelRules" :key="entry.key">
              <td>{{ jewelLabel(entry) }}</td>
              <td><input type="number" min="0" max="1" step="0.05" :aria-label="ratingText('Weight')" :value="entry.weight" @change="setJewel(index, 'weight', $event)" /></td>
              <td><input type="number" min="0" :aria-label="ratingText('Full points at')" :value="entry.target ?? ''" @change="setJewel(index, 'target', $event)" /></td>
            </tr>
          </tbody>
        </table>
        <p v-else class="help">{{ ratingText("No rating rules for this item type") }}</p>
        <h4>{{ ratingText("Craft targets") }}</h4>
        <div class="controls">
          <select v-model="craftSide" :aria-label="ratingText('Affix side')" @change="craftFamily = ''">
            <option value="prefix">{{ ratingText("Prefix") }}</option>
            <option value="suffix">{{ ratingText("Suffix") }}</option>
          </select>
          <select v-model="craftSource" :aria-label="ratingText('Modifier source')" @change="craftFamily = ''">
            <option value="natural">{{ ratingText("Natural modifier") }}</option>
            <option value="desecrated">{{ ratingText("Desecrated") }}</option>
          </select>
          <select v-model="craftFamily" class="craft-family" :aria-label="ratingText('Target modifier')">
            <option value="">{{ ratingText("Target modifier") }}</option>
            <option v-for="mod in craftOptions" :key="mod.type" :value="mod.type">{{ itemModText(mod.text) }}</option>
          </select>
          <label>{{ ratingText("Worst accepted tier") }} <input v-model.number="craftTier" type="number" min="1" max="20" /></label>
          <button type="button" :disabled="!craftFamily" @click="addCraftTarget">{{ ratingText("Add") }}</button>
        </div>
        <ul class="targets">
          <li v-for="(target, index) in (current.craft ?? [])" :key="`${target.source}:${target.kind}:${target.family}`">
            {{ itemModText((target.source === 'desecrated' ? modData.desecrated : modData.mods).find((mod) => mod.type === target.family && mod.kind === target.kind)?.text ?? target.family) }} · T{{ target.minTier }}
            <button type="button" :title="ratingText('Remove')" @click="updateCategory({ craft: (current.craft ?? []).filter((_, offset) => index !== offset) })">×</button>
          </li>
        </ul>
        <div class="controls">
          <button v-if="!editingJson" type="button" @click="showEditor">{{ ratingText("Edit rule JSON") }}</button>
          <button type="button" @click="resetCategory">{{ ratingText("Reset this item type") }}</button>
        </div>
        <template v-if="editingJson">
          <textarea v-model="ruleJson" rows="8" spellcheck="false" :aria-label="ratingText('Edit rule JSON')" />
          <button type="button" @click="saveEditor">{{ ratingText("Save") }}</button>
          <button type="button" @click="editingJson = false">{{ ratingText("Cancel") }}</button>
          <p v-if="error" class="error">{{ ratingText(error) }}</p>
        </template>
      </details>
      <details>
        <summary>{{ ratingText("Preview a gear rating") }}</summary>
        <textarea v-model="previewText" rows="5" :placeholder="ratingText('Paste the text copied with Ctrl+C')" />
        <GearRatingDetails v-if="preview" :rating="preview" />
        <p v-else-if="previewText.trim()" class="help">{{ ratingText("No supported non-unique equipment was found.") }}</p>
      </details>
    </template>
  </section>
</template>

<style scoped>
.rating-settings { display: grid; gap: 0.45rem; margin: 0.65rem 0; }
.enable, .controls, .flags { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
.controls, .flags { margin: 0.45rem 0; }
.flags label { display: flex; align-items: center; gap: 0.3em; }
summary { cursor: pointer; color: #c9af7a; }
table { width: 100%; text-align: left; border-collapse: collapse; }
td, th { padding: 0.16rem 0.25rem; }
th { font-size: 0.86em; }
textarea { display: block; box-sizing: border-box; width: 100%; margin: 0.4rem 0; }
input[type=number] { width: 4.7em; }
.craft-family { max-width: 100%; }
.targets { margin: 0.3rem 0; padding-left: 1.2rem; }
.error { color: #ff8a8a; }
.help { color: #a59d8a; }
</style>
