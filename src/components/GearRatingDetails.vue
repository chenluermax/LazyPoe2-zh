<script setup lang="ts">
import { computed } from "vue";
import { gameName, itemModText } from "../i18n";
import { ratingText } from "../i18n-gear-rating.zh-TW";
import {
  ratingGradeColor, ratingGradeName, type CraftLine, type GearRating, type RatingPart,
} from "../item/gear-rating";
import { RATING_PRESETS } from "../item/gear-rating-presets";

const props = defineProps<{ rating: GearRating }>();
const emit = defineEmits<{ layout: [] }>();
const grade = computed(() => props.rating.use.grade === undefined ? undefined : ratingGradeName(props.rating.use.grade));
const gradeColor = computed(() => ratingGradeColor(props.rating.use.grade));
const highlights = computed(() => props.rating.use.parts.filter((part) => part.points > 0)
  .sort((left, right) => right.points - left.points).slice(0, 2));
const points = (value: number) => Math.round(value * 10) / 10;
const partLabel = (part: RatingPart) => part.section === "base" ? gameName(part.label) : itemModText(ratingText(part.label));
const status: Record<CraftLine["status"], string> = {
  retained: "Target modifier already present",
  fractured: "Target modifier is fractured",
  available: "Can add in an open affix slot",
  level: "Item level too low",
  conflict: "Blocked by a modifier group",
  slot: "No open affix slot",
  unknown: "Cannot verify this target",
  unavailable: "Unavailable on this base or game data version",
};
</script>

<template>
  <section class="gear-rating">
    <p class="headline" :style="{ color: gradeColor }">
      <b>{{ ratingText("Use rating") }}</b>
      <template v-if="rating.use.score !== undefined">
        · {{ rating.use.status === 'partial' ? ratingText("At least {n}/100", { n: rating.use.score }) : `${rating.use.score}/100` }}
      </template>
      <template v-if="grade"> · {{ ratingText(grade) }}</template>
    </p>
    <p v-if="rating.use.issues.length" class="rating-note">{{ rating.use.issues.map((issue) => ratingText(issue)).join(" · ") }}</p>
    <p v-if="highlights.length" class="rating-note">{{ highlights.map(partLabel).join(" · ") }}</p>
    <p v-if="rating.craft" class="headline">
      <b>{{ ratingText("Craft rating") }}</b>
      <template v-if="rating.craft.score !== undefined">
        · {{ rating.craft.status === 'partial' ? ratingText("At least {n}/100", { n: rating.craft.score }) : `${rating.craft.score}/100` }}
      </template>
      <template v-if="rating.craft.status === 'blocked'"> · {{ ratingText("Target blocked") }}</template>
      <template v-else-if="rating.craft.status === 'partial'"> · {{ ratingText("Information incomplete") }}</template>
    </p>
    <details v-if="rating.use.parts.length || rating.craft" @toggle="emit('layout')">
      <summary>{{ ratingText("Rating breakdown") }}</summary>
      <p class="rating-note">{{ ratingText(RATING_PRESETS[rating.preset]) }} · {{ ratingText("Game data {version}", { version: rating.dataVersion }) }}</p>
      <p v-if="rating.facts.base" class="rating-note">
        {{ gameName(rating.facts.baseName) }}
        <span v-if="rating.facts.base.props.armour"> · {{ ratingText("Armour") }} {{ rating.facts.base.props.armour }}</span>
        <span v-if="rating.facts.base.props.evasion"> · {{ ratingText("Evasion Rating") }} {{ rating.facts.base.props.evasion }}</span>
        <span v-if="rating.facts.base.props.energyShield"> · {{ ratingText("Energy Shield") }} {{ rating.facts.base.props.energyShield }}</span>
        <span v-if="rating.facts.base.props.physical"> · {{ ratingText("Physical Damage") }} {{ rating.facts.base.props.physical.join("–") }}</span>
      </p>
      <ul v-if="rating.use.parts.length" class="parts">
        <li v-for="part in rating.use.parts" :key="part.id">
          <span>{{ partLabel(part) }}</span>
          <span v-if="part.value !== undefined && part.target !== undefined" class="value">{{ points(part.value) }} / {{ part.target }}</span>
          <span>{{ part.unknown ? ratingText("Unknown") : `${points(part.points)} / ${points(part.max)}` }}</span>
        </li>
      </ul>
      <template v-if="rating.craft">
        <p v-if="rating.craft.issues.length" class="rating-note">{{ rating.craft.issues.map((issue) => ratingText(issue)).join(" · ") }}</p>
        <ul class="parts">
          <li v-for="part in rating.craft.parts" :key="part.label">
            <span>{{ ratingText(part.label) }}</span><span>{{ points(part.points) }} / {{ part.max }}</span>
          </li>
        </ul>
        <ul class="parts">
          <li v-for="line in rating.craft.lines" :key="`${line.target.source}:${line.target.kind}:${line.target.family}`">
            <span>{{ itemModText(line.label) }}</span>
            <span>{{ ratingText(status[line.status]) }}<template v-if="line.itemLevel"> · {{ ratingText("ilvl {n}", { n: line.itemLevel }) }}</template></span>
          </li>
        </ul>
      </template>
    </details>
  </section>
</template>

<style scoped>
.gear-rating { color: #c9c2ad; margin: 0.25rem 0; }
.headline, .rating-note { margin: 0.16rem 0; }
.rating-note { color: #a59d8a; font-size: 0.86em; }
summary { color: #bda879; cursor: pointer; font-size: 0.9em; }
.parts { display: grid; gap: 0.12rem; list-style: none; margin: 0.3rem 0; padding: 0; font-size: 0.88em; }
.parts li { display: flex; justify-content: space-between; gap: 0.55rem; }
.parts li > :first-child { flex: 1; white-space: pre-line; }
.parts li > :last-child { text-align: right; }
.value { color: #a59d8a; }
</style>
