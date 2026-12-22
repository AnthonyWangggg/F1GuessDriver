import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import RaceSelect from './RaceSelect.vue'

it.each([
  ['gb', 'GBR'],
  ['英国', 'GBR'],
  ['Mc L', 'mclaren'],
  ['迈凯', 'mclaren'],
  ['麦克', 'mclaren'],
])('filters %s and confirms by keyboard', async (query, value) => {
  const w = mount(RaceSelect, {
    props: {
      label: '筛选',
      modelValue: '',
      search: '搜索',
      options: [
        { value: '', label: '全部' },
        { value: 'GBR', label: '英国（GBR）' },
        { value: 'mclaren', label: 'McLaren（迈凯伦）', aliases: ['麦克拉伦'] },
      ],
    },
  })
  await w.get('button').trigger('click')
  await w.get('input').setValue(query)
  expect(w.findAll('[role=option]')).toHaveLength(1)
  await w.get('input').trigger('keydown', { key: 'Enter', isComposing: true })
  expect(w.emitted('change')).toBeUndefined()
  await w.get('input').trigger('keydown', { key: 'Enter' })
  expect(w.emitted('update:modelValue')).toEqual([[value]])
  expect(w.find('[role=listbox]').exists()).toBe(false)
  w.unmount()
})
