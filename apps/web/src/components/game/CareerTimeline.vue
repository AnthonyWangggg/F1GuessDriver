<script setup lang="ts">
import TeamName from './TeamName.vue'
import type { CareerTimeline } from '@f1/shared'
import { constructorName } from '../../services/display'
withDefaults(defineProps<{ stages: CareerTimeline['stages']; responsive?: boolean }>(), {
  responsive: false,
})
let drag: { pointer: number; x: number; left: number } | undefined
function startDrag(event: PointerEvent) {
  const el = event.currentTarget as HTMLElement
  if (event.pointerType !== 'mouse' || event.button !== 0 || el.scrollWidth <= el.clientWidth)
    return
  el.setPointerCapture(event.pointerId)
  drag = { pointer: event.pointerId, x: event.clientX, left: el.scrollLeft }
}
function stopDrag() {
  drag = undefined
}
function move(event: PointerEvent) {
  if (!drag || drag.pointer !== event.pointerId) return
  const el = event.currentTarget as HTMLElement
  el.scrollLeft = drag.left + drag.x - event.clientX
}
function wheel(event: WheelEvent) {
  const el = event.currentTarget as HTMLElement
  if (event.ctrlKey || event.shiftKey || event.deltaX || el.scrollWidth <= el.clientWidth) return
  const before = el.scrollLeft
  el.scrollLeft +=
    event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientWidth : 1)
  if (before !== el.scrollLeft) event.preventDefault()
}
</script>
<template>
  <div
    class="timeline-scroll"
    @pointerdown="startDrag"
    @pointermove="move"
    @lostpointercapture="stopDrag"
    @wheel="wheel"
    :class="{ 'timeline-responsive': responsive }"
    :tabindex="responsive ? 0 : undefined"
    :role="responsive ? 'region' : undefined"
    :aria-label="responsive ? '职业生涯时间线，可横向滚动' : undefined"
  >
    <ol class="career-timeline" aria-label="按赛事记录排列的效力阶段">
      <li
        v-for="(stage, index) in stages"
        :key="`${stage.order}-${stage.constructorId}-${index}`"
        :data-constructor-id="stage.constructorId"
      >
        <span class="timeline-rail" aria-hidden="true"
          ><span class="timeline-order">{{ String(stage.order).padStart(2, '0') }}</span
          ><span v-if="index < stages.length - 1" class="timeline-connector"></span
        ></span>
        <div class="timeline-content">
          <TeamName :label="constructorName(stage.constructorId, stage.name)" />
          <span v-if="stage.startYear !== undefined" class="timeline-years"
            >{{ stage.startYear
            }}{{
              stage.endYear !== undefined && stage.endYear !== stage.startYear
                ? `—${stage.endYear}`
                : ''
            }}</span
          >
          <span v-if="stage.parallel" class="timeline-parallel">并列代表记录 · 同场先后未确认</span>
        </div>
      </li>
    </ol>
  </div>
</template>
