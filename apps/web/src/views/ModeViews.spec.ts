import { afterEach, beforeEach, it, expect, vi } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { createPinia } from 'pinia'
import ModeGameView from './ModeGameView.vue'
import ModeSelectView from './ModeSelectView.vue'
import ConfirmGameDialog from '../components/game/ConfirmGameDialog.vue'
import DriverSearch from '../components/game/DriverSearch.vue'
import { modesApi, modeSession } from '../services/modes'
import { api, ApiError } from '../services/api'
import { fixtureGame, driver } from '../test-fixtures'
vi.mock('../services/modes', () => ({
  modeSession: vi.fn(),
  modesApi: {
    capabilities: vi.fn(),
    quick: vi.fn(),
    assist: vi.fn(),
    catalog: vi.fn(),
    quickGuess: vi.fn(),
    quickReveal: vi.fn(),
    daily: vi.fn(),
    dailyEntry: vi.fn(),
    dailyGuess: vi.fn(),
    active: vi.fn(),
    create: vi.fn(),
    replace: vi.fn(),
    enter: vi.fn(),
  },
}))
vi.mock('../services/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('../services/api')>()
  return { ...original, api: { ...original.api, constructors: vi.fn() } }
})
const wrappers: VueWrapper[] = []
beforeEach(() => {
  vi.mocked(modeSession).mockResolvedValue({
    contract: 'modes-v1',
    principalId: crypto.randomUUID(),
    csrfToken: 'a'.repeat(64),
  })
  vi.mocked(modesApi.quick).mockResolvedValue({
    contract: 'quick-v2',
    revision: 1,
    game: fixtureGame(),
  })
  vi.mocked(modesApi.capabilities).mockResolvedValue({
    contract: 'modes-v1',
    enabled: true,
    quick: true,
    daily: false,
    matching: false,
  })
  vi.mocked(modesApi.active).mockResolvedValue({ contract: 'quick-v2', games: [] })
  vi.mocked(api.constructors).mockResolvedValue({
    datasetVersion: 'test-version',
    constructors: [],
  })
})
afterEach(() => {
  for (const w of wrappers) w.unmount()
  wrappers.length = 0
  vi.clearAllMocks()
})
async function render(path: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/quick/:id', component: ModeGameView },
      { path: '/daily-v2/:id', component: ModeGameView },
      { path: '/play/:mode', component: ModeSelectView },
    ],
  })
  await router.push(path)
  await router.isReady()
  const wrapper = mount(path.startsWith('/play') ? ModeSelectView : ModeGameView, {
    global: {
      plugins: [router, createPinia()],
      stubs: {
        AppHeader: true,
        AppFooter: true,
        DriverSearch: true,
        GuessTable: true,
        ConfirmGameDialog: true,
        RaceDialog: {
          props: ['open'],
          template: '<div v-if="open" role="dialog"><slot/><slot name="actions"/></div>',
        },
      },
    },
  })
  wrappers.push(wrapper)
  await flushPromises()
  return { wrapper, router }
}

it('restores final candidates, waits for explicit submission and shows assisted settlement', async () => {
  const game = { ...fixtureGame(), attemptsUsed: 9, attemptsRemaining: 1, maxAttempts: 10 }
  const assist = {
    hints: [],
    finalists: Array.from({ length: 5 }, (_, i) => ({ ...driver, id: driver.id + i })),
  }
  const result = { contract: 'quick-v2' as const, revision: 3, game, assist }
  vi.mocked(modesApi.quick).mockResolvedValueOnce(result)
  vi.mocked(modesApi.quickGuess).mockResolvedValueOnce({
    ...result,
    game: {
      ...game,
      attemptsUsed: 10,
      attemptsRemaining: 0,
      status: 'won',
      answer: assist.finalists[0]!,
    },
  })
  const { wrapper } = await render('/quick/' + game.id)
  const dialog = wrapper.get<HTMLDialogElement>('.final-dialog')
  dialog.element.showModal = vi.fn()
  dialog.element.close = vi.fn()
  vi.mocked(modesApi.catalog).mockResolvedValueOnce([])
  await wrapper.get('.last-lap').trigger('click')
  expect(dialog.element.showModal).toHaveBeenCalledOnce()
  const buttons = dialog.findAll('.shortlist button')
  expect(buttons).toHaveLength(5)
  const confirm = dialog.get<HTMLButtonElement>('.primary')
  expect(confirm.element.disabled).toBe(true)
  await buttons[0]!.trigger('click')
  expect(confirm.element.disabled).toBe(false)
  expect(modesApi.quickGuess).not.toHaveBeenCalled()
  await confirm.trigger('click')
  await flushPromises()
  expect(modesApi.quickGuess).toHaveBeenCalledWith(
    game.id,
    expect.objectContaining({ driverId: assist.finalists[0]!.id }),
  )
  expect(wrapper.text()).toContain('绝地翻盘')
  expect(wrapper.get('.race-stats').text()).toContain('最后一圈已使用')
  expect(wrapper.find('.quick-tools').exists()).toBe(false)
})
it('fills only known hints and preserves unrelated manual criteria, including zero wins', async () => {
  const game = fixtureGame()
  vi.mocked(modesApi.quick).mockResolvedValueOnce({
    contract: 'quick-v2',
    revision: 3,
    game,
    assist: {
      hints: [
        { kind: 'decade', value: '1970' },
        { kind: 'initial', value: 'H' },
        { kind: 'team', value: 'team' },
      ],
    },
  })
  const row = { driver, country: 'GBR', teams: ['team', 'other'], year: 1979, starts: 12, wins: 0 }
  vi.mocked(modesApi.catalog).mockResolvedValueOnce([
    row,
    { ...row, year: 1980 },
    { ...row, wins: 1 },
    { ...row, driver: { ...driver, familyName: 'Smith' } },
  ])
  const { wrapper } = await render('/quick/' + game.id)
  const drawer = wrapper.get<HTMLDialogElement>('.filter-drawer')
  drawer.element.showModal = vi.fn()
  drawer.element.close = vi.fn()
  await wrapper.get('.quick-tools .tools button').trigger('click')
  await flushPromises()
  await drawer.findAll('input')[4]!.setValue('0')
  await drawer.get('.text-link').trigger('click')
  expect(drawer.findAll('input').map((i) => i.element.value)).toEqual([
    '1970',
    '1979',
    '',
    '',
    '0',
    'H',
  ])
  expect(drawer.findAll('.results button')).toHaveLength(1)
  await drawer.get('.results button').trigger('click')
  expect(wrapper.findComponent(DriverSearch).props('modelValue')).toEqual(driver)
  expect(modesApi.quickGuess).not.toHaveBeenCalled()
})
it('keeps the exact request key after an unknown outcome and locks changing the driver until synchronized', async () => {
  vi.mocked(modesApi.quickGuess)
    .mockRejectedValueOnce(new ApiError('NETWORK_ERROR'))
    .mockResolvedValueOnce({
      contract: 'quick-v2',
      revision: 2,
      game: { ...fixtureGame(), attemptsUsed: 1, attemptsRemaining: 7 },
    })
  const { wrapper } = await render('/quick/' + fixtureGame().id)
  wrapper.findComponent(DriverSearch).vm.$emit('update:modelValue', driver)
  await flushPromises()
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(wrapper.text()).toContain('上次提交结果尚未确认')
  expect(wrapper.findComponent(DriverSearch).props('disabled')).toBe(true)
  const first = vi.mocked(modesApi.quickGuess).mock.calls[0]![1]
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(vi.mocked(modesApi.quickGuess).mock.calls[1]![1]).toEqual(first)
  expect(wrapper.text()).toContain('已使用 1 / 8 次')
})
it('discards a private game response after navigating to another game', async () => {
  let complete!: (value: Awaited<ReturnType<typeof modesApi.quick>>) => void
  vi.mocked(modesApi.quick).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        complete = resolve
      }),
  )
  const { wrapper, router } = await render('/quick/' + fixtureGame().id)
  const other = crypto.randomUUID()
  vi.mocked(modesApi.quick).mockResolvedValueOnce({
    contract: 'quick-v2',
    revision: 1,
    game: { ...fixtureGame(), id: other, attemptsUsed: 2, attemptsRemaining: 6 },
  })
  await router.push('/quick/' + other)
  await flushPromises()
  complete({ contract: 'quick-v2', revision: 1, game: fixtureGame() })
  await flushPromises()
  expect(wrapper.text()).toContain('已使用 2 / 8 次')
})
it('shows three difficulty choices for unavailable BO3 and never creates a quick or daily game', async () => {
  const { wrapper } = await render('/play/match')
  expect(wrapper.findAll('input[type="radio"]')).toHaveLength(3)
  expect(wrapper.text()).toContain('BO3 难度匹配暂未开放')
  expect(wrapper.findAll('button').map((b) => b.text())).not.toContain('新开游戏')
  expect(modesApi.create).not.toHaveBeenCalled()
  expect(modesApi.enter).not.toHaveBeenCalled()
})
it('shows difficulty states and treats the exclusive historical deadline as expired', async () => {
  vi.mocked(modesApi.capabilities).mockResolvedValue({
    contract: 'modes-v1',
    enabled: true,
    quick: true,
    daily: true,
    matching: false,
  })
  const id = crypto.randomUUID()
  const submitBefore = '2026-10-10T16:00:00.000Z'
  vi.mocked(modesApi.daily).mockResolvedValue({
    contract: 'daily-v2',
    date: '2026-10-11',
    serverNow: submitBefore,
    challenges: [
      { difficulty: 'beginner', state: 'not-started' },
      { difficulty: 'normal', state: 'playing' },
      { difficulty: 'historical', state: 'lost' },
    ].map(({ difficulty, state }) => ({
      difficulty,
      state,
      comparisonRulesVersion: 'v3',
      modeContract: 'daily-v2',
      datasetVersion: 'test-version',
      maxAttempts: 8,
      submitBefore: '2026-10-12T16:00:00.000Z',
      entryId: null,
    })) as Awaited<ReturnType<typeof modesApi.daily>>['challenges'],
    unfinished: [
      { id, difficulty: 'normal', date: '2026-10-09', submitBefore },
      { id: crypto.randomUUID(), difficulty: 'normal', date: '2026-10-11', submitBefore },
    ],
  })
  const { wrapper } = await render('/play/daily')
  expect(
    wrapper.findAll('.difficulty-card .status-badge').map((badge) => badge.attributes('data-tone')),
  ).toEqual(['neutral', 'blue', 'success'])
  expect(wrapper.findAll('.daily-history-link')).toHaveLength(1)
  const history = wrapper.get('.daily-history-link')
  expect(history.attributes('href')).toBe('/daily-v2/' + id)
  expect(history.text()).toContain('已过期')
  expect(wrapper.findAll('main > button.primary')).toHaveLength(0)
})

it('requires confirmation and retries the same reveal key after an unconfirmed response', async () => {
  vi.mocked(modesApi.quickReveal).mockRejectedValue(new ApiError('NETWORK_ERROR'))
  const { wrapper } = await render('/quick/' + fixtureGame().id)
  await wrapper
    .findAll('button')
    .find((b) => b.text() === '查看答案')!
    .trigger('click')
  const dialog = wrapper.findComponent(ConfirmGameDialog)
  expect(dialog.props('open')).toBe(true)
  expect(modesApi.quickReveal).not.toHaveBeenCalled()
  dialog.vm.$emit('confirm')
  await flushPromises()
  expect(wrapper.findComponent(DriverSearch).props('disabled')).toBe(true)
  const first = vi.mocked(modesApi.quickReveal).mock.calls[0]
  dialog.vm.$emit('confirm')
  await flushPromises()
  expect(vi.mocked(modesApi.quickReveal).mock.calls[1]).toEqual(first)
})
