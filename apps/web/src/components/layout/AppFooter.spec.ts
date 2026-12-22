import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import AppHeader from './AppHeader.vue'
import AppFooter from './AppFooter.vue'

it('将小电视和用户名放入同一个可访问的 B 站主页链接', () => {
  const footer = mount(AppFooter)
  expect(footer.find('.bilibili-link').exists()).toBe(false)
  const header = mount(AppHeader, { global: { stubs: { RouterLink: true, RulesDialog: true } } })
  const link = header.get('a[href="https://space.bilibili.com/8514528"]')
  expect(link.text()).toBe('千早爱爱元')
  expect(link.get('svg').attributes('aria-hidden')).toBe('true')
  expect(link.attributes('aria-label')).toContain('千早爱爱元的 B 站主页')
  expect(link.attributes('target')).toBe('_blank')
  expect(link.attributes('rel')).toContain('noopener')
  header.unmount()
})
