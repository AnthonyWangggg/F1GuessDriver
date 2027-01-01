import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import PathGrid from './PathGrid.vue'
it('preserves returns, breaks and exact constructor IDs, and falls back after image failure', async () => {
  const stage = { constructorId: 'jolpica:constructor:mclaren', name: 'McLaren' }
  const grid = mount(PathGrid, {
    props: {
      stages: [
        { ...stage, years: [1998, 1999, 2001], starts: 8 },
        { ...stage, constructorId: 'independent' },
        stage,
      ],
    },
  })
  expect(grid.findAll('li')).toHaveLength(3)
  expect(grid.text()).toContain('1998–1999 / 2001')
  expect(grid.findAll('img')).toHaveLength(2)
  expect(grid.get('img').attributes('src')).toBe('/career-marks/mclaren.svg')
  await grid.get('img').trigger('error')
  expect(grid.findAll('.constructor-initials')).toHaveLength(2)
})
