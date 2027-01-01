<script setup lang="ts">
import type { CareerStage } from '@f1/shared'
import { careerMarks } from '../../config/career-marks'
import { constructorName } from '../../services/display'
import ConstructorMark from './ConstructorMark.vue'
import TeamName from './TeamName.vue'
defineProps<{ stages: CareerStage[] }>()
const accents: Record<string, string> = {
  mclaren: '#ff8600',
  mercedes: '#00b9a9',
  ferrari: '#e52038',
  williams: '#2775ef',
  red_bull: '#364cbb',
  alpine: '#0085de',
  aston_martin: '#008574',
  renault: '#ecbb18',
  sauber: '#28b66b',
  jaguar: '#008657',
  bmw: '#398ad3',
  haas: '#cf2338',
  honda: '#d32534',
  toyota: '#e22c38',
  porsche: '#c2a05c',
  audi: '#999fa8',
}
function ranges(years: number[]) {
  const groups: number[][] = []
  for (const year of years) {
    const last = groups.at(-1)
    if (last && last.at(-1)! + 1 === year) last.push(year)
    else groups.push([year])
  }
  return groups.map((g) => (g.length === 1 ? String(g[0]) : g[0] + '–' + g.at(-1))).join(' / ')
}
</script>
<template>
  <ol class="path-grid" aria-label="按正式起步顺序排列的车队">
    <li
      v-for="(stage, i) in stages"
      :key="i"
      :style="{
        '--team':
          accents[stage.constructorId.replace(/^jolpica:constructor:/, '')] ?? 'var(--muted-ink)',
      }"
    >
      <b class="stage-no" aria-hidden="true">{{ String(i + 1).padStart(2, '0') }}</b>
      <ConstructorMark
        :constructor-id="stage.constructorId"
        :name="stage.name"
        :marks="careerMarks"
      />
      <TeamName :label="constructorName(stage.constructorId, stage.name)" />
      <small v-if="stage.years">{{ ranges(stage.years) }} · {{ stage.starts }} 次起步</small>
    </li>
  </ol>
</template>
<style scoped>
.path-grid {
  --gap: 34px;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(166px, 100%), 1fr));
  gap: 16px var(--gap);
  list-style: none;
  padding: 0;
  margin: 0;
  overflow: clip;
}
li {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 21px 12px 15px;
  text-align: center;
  min-width: 0;
  border: 1px solid var(--line);
  border-top: 4px solid var(--team);
  border-radius: 14px;
  background: linear-gradient(
    150deg,
    color-mix(in srgb, var(--team) 9%, var(--surface)),
    var(--surface) 65%
  );
}
li:only-child {
  width: min(100%, 360px);
  justify-self: center;
}
li:not(:last-child)::after {
  content: '';
  position: absolute;
  top: 50%;
  left: calc(100% + var(--gap) / 2);
  width: 10px;
  height: 10px;
  border-right: 2px solid var(--muted-ink);
  border-top: 2px solid var(--muted-ink);
  transform: translate(-65%, -50%) rotate(45deg);
}
.stage-no {
  position: absolute;
  top: 9px;
  left: 12px;
  font-size: 16px;
  font-weight: 900;
  line-height: 1;
  font-style: italic;
  font-variant-numeric: tabular-nums;
  color: var(--muted-ink);
}
.path-grid :deep(.constructor-mark) {
  width: min(108px, 100%);
  height: 52px;
  flex-basis: 52px;
  border-radius: 10px;
}
.path-grid :deep(.constructor-mark:has(img)) {
  background: white;
  border-color: transparent;
  box-shadow: 0 2px 10px #071d400a;
}
.path-grid :deep(.constructor-mark img) {
  width: 86%;
  height: 70%;
  max-width: 94px;
  max-height: 36px;
  object-fit: contain;
}
.path-grid :deep(.team-name) {
  max-width: 100%;
  font-size: 17px;
  line-height: 1.3;
}
small {
  color: var(--muted-ink);
  font-size: 12px;
}
@media (max-width: 650px) {
  .path-grid {
    --gap: 16px;
    grid-template-columns: repeat(auto-fit, minmax(min(92px, 100%), 1fr));
    row-gap: 10px;
  }
  li {
    padding: 23px 5px 10px;
    gap: 6px;
    border-radius: 10px;
  }
  .stage-no {
    font-size: 12px;
    top: 5px;
    left: 7px;
  }
  li:not(:last-child)::after {
    width: 6px;
    height: 6px;
  }
  .path-grid :deep(.constructor-mark) {
    height: 38px;
    flex-basis: 38px;
  }
  .path-grid :deep(.team-name) {
    font-size: 13px;
  }
}
</style>
