import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import RoomEditor from './RoomEditor.vue'
import type { RoomCatalog } from '@f1/shared'

const catalog: RoomCatalog = {
  version: 'test',
  teams: { a: 'Alpha', b: 'Beta' },
  templates: [],
  entries: Array.from({ length: 36 }, (_, i) => ({
    driver: {
      id: 'jolpica:driver:d' + i,
      externalId: 'd' + i,
      givenName: 'Driver',
      familyName: String(i),
      displayNameZh: null,
    },
    aliases: [],
    country: i % 2 ? 'GBR' : 'ITA',
    teams: [i % 3 ? 'a' : 'b'],
    years: i % 2 ? [1999, 2001] : [2000],
    starts: 10,
    wins: 0,
    titles: 0,
    beginner: false,
    normal: true,
  })),
}
describe('Room editor', () => {
  it('defaults to rule-based play, requires five candidates per guess and never submits IDs', async () => {
    const page = mount(RoomEditor, {
      props: { catalog: { ...catalog, entries: catalog.entries.slice(0, 30) }, busy: false },
    })
    try {
      const submit = page.get('.settings .primary')
      expect(page.get('.modes button').attributes('aria-pressed')).toBe('true')
      expect(page.find('.drivers').exists()).toBe(false)
      expect(submit.attributes('disabled')).toBeDefined()
      await page
        .findAll('button')
        .find((b) => b.text() === '6次')!
        .trigger('click')
      expect(submit.attributes('disabled')).toBeUndefined()
      await submit.trigger('click')
      const rules = page.emitted('submit')![0]![0]
      expect(rules).toMatchObject({ fair: { preset: 'all' }, attempts: 6 })
      expect(rules).not.toHaveProperty('pool')
      await page.get('[aria-label="结束年份"]').setValue('1999')
      expect(submit.attributes('disabled')).toBeDefined()
      await page.get('.modes button:last-child').trigger('click')
      expect(page.get<HTMLInputElement>('[aria-label="结束年份"]').element.value).toBe('')
      await page.get('.modes button:first-child').trigger('click')
      expect(page.get<HTMLInputElement>('[aria-label="结束年份"]').element.value).toBe('1999')
      await page.get('[aria-label="结束年份"]').setValue('2001')
      await page.get('[aria-label="起步最少"]').setValue('11')
      expect(submit.attributes('disabled')).toBeDefined()
    } finally {
      page.unmount()
    }
  })
  it('supports concurrent country and team selections, exact years and selection beyond 25', async () => {
    const page = mount(RoomEditor, { props: { catalog, busy: false } })
    try {
      await page.get('.modes button:last-child').trigger('click')
      const cards = () => page.findAll('.drivers label')
      const pickers = page.findAll('.theme-grid .race-select')
      const country = pickers[0]!,
        team = pickers[1]!
      await country.get('button').trigger('click')
      await country.findAll('[role=option]')[0]!.trigger('click')
      expect(cards()).toHaveLength(18)
      await country.findAll('[role=option]')[1]!.trigger('click')
      expect(cards()).toHaveLength(36)
      await team.get('button').trigger('click')
      await team.findAll('[role=option]')[0]!.trigger('click')
      expect(cards()).toHaveLength(24)
      await team.findAll('[role=option]')[1]!.trigger('click')
      expect(cards()).toHaveLength(36)
      await page.get('[aria-label="起始年份"]').setValue('2000')
      await page.get('[aria-label="结束年份"]').setValue('2000')
      expect(cards()).toHaveLength(18)
      await page.get('[aria-label="起始年份"]').setValue('2001')
      expect(cards()).toHaveLength(0)
      await page
        .findAll('button')
        .find((b) => b.text() === '重置筛选')!
        .trigger('click')
      await page
        .findAll('button')
        .find((b) => b.text() === '全部加入')!
        .trigger('click')
      expect(page.get('.total').text()).toContain('36')
      await page.get('.settings .primary').trigger('click')
      expect(page.emitted('submit')?.[0]?.[0]).toMatchObject({
        pool: catalog.entries.map((e) => e.driver.id),
      })
    } finally {
      page.unmount()
    }
  })
})
