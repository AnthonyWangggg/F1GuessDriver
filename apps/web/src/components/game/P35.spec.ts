import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import AnswerProfile from './AnswerProfile.vue'
import CareerTimeline from './CareerTimeline.vue'
import { driver, fixtureGame, fixtureAnswerProfile } from '../../test-fixtures'

it('mobile career starts folded, keeps the explicit choice and resets for a new game', async () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as MediaQueryList),
  )
  const profile = fixtureAnswerProfile({
    ...fixtureGame(),
    rulesVersion: 'v3',
    status: 'revealed',
    answer: driver,
  })
  const wrapper = mount(AnswerProfile, { props: { profile, loading: false, error: '' } })
  expect(wrapper.get('details').attributes('open')).toBeUndefined()
  expect(wrapper.get('summary').text()).toContain('1 支不同车队 · 1 段效力经历')
  await wrapper.get('summary').trigger('click')
  expect(wrapper.get('details').attributes('open')).toBeDefined()
  await wrapper.setProps({ profile: { ...profile } })
  expect(wrapper.get('details').attributes('open')).toBeDefined()
  await wrapper.setProps({ profile: { ...profile, gameId: 'another-game' } })
  expect(wrapper.get('details').attributes('open')).toBeUndefined()
  wrapper.unmount()
  vi.unstubAllGlobals()
})
it('renders an independent rail with n-1 connectors and no tail on the final node', () => {
  const stages = Array.from({ length: 3 }, (_, i) => ({
    constructorId: `team:${i % 2}`,
    name: '测试车队',
    order: i + 1,
    parallel: false,
  }))
  const wrapper = mount(CareerTimeline, { props: { stages, responsive: true } })
  expect(wrapper.findAll('.timeline-rail')).toHaveLength(3)
  expect(wrapper.findAll('.timeline-connector')).toHaveLength(2)
  expect(wrapper.findAll('li')[2]!.find('.timeline-connector').exists()).toBe(false)
  expect(wrapper.get('[role=region]').attributes('tabindex')).toBe('0')
  wrapper.unmount()
})

it('shows bilingual stages in recorded order and scrolls with a mouse', async () => {
  const wrapper = mount(CareerTimeline, {
    props: {
      responsive: true,
      stages: ['mercedes', 'ferrari', 'mercedes'].map((id, i) => ({
        constructorId: 'jolpica:constructor:' + id,
        name: id === 'mercedes' ? 'Mercedes' : 'Ferrari',
        order: i + 1,
        parallel: false,
      })),
    },
  })
  expect(wrapper.findAll('.team-name strong').map((el) => el.text())).toEqual([
    'Mercedes',
    'Ferrari',
    'Mercedes',
  ])
  expect(wrapper.get('.team-name small').text()).toBe('梅赛德斯')
  const region = wrapper.get('[role=region]')
  const el = region.element as HTMLElement
  Object.defineProperties(el, {
    scrollWidth: { value: 540 },
    clientWidth: { value: 340 },
    setPointerCapture: { value: vi.fn() },
  })
  function pointer(type: string, clientX: number) {
    el.dispatchEvent(new PointerEvent(type, { pointerType: 'mouse', pointerId: 1, clientX }))
  }
  pointer('pointerdown', 200)
  pointer('pointermove', 100)
  expect(el.scrollLeft).toBe(100)
  pointer('lostpointercapture', 100)
  pointer('pointermove', 50)
  expect(el.scrollLeft).toBe(100)
  el.dispatchEvent(new WheelEvent('wheel', { deltaY: 40 }))
  expect(el.scrollLeft).toBe(140)
  wrapper.unmount()
})
