import { expect, type Browser, type Page } from '@playwright/test'
import type { Database } from '@f1/database'
import { sql } from 'drizzle-orm'
import { roomRules, roomView, roomCatalog, type RoomCommand } from '@f1/shared'
import { captureV3 } from './v3-visual.js'
export async function checkRooms(browser: Browser, db: Database, origin: string) {
  const host = await browser.newPage(),
    guest = await browser.newPage({ viewport: { width: 375, height: 812 } }),
    watch = await browser.newPage()
  const path = origin + '/api/v3/rooms'
  const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
  const tokens = new Map<Page, string>()
  async function post(page: Page, body: RoomCommand) {
    if (!tokens.has(page))
      tokens.set(
        page,
        (await (await page.request.get(origin + '/api/v3/modes/session')).json()).csrfToken,
      )
    const csrfToken = tokens.get(page)!
    return page.request.post(path, {
      headers: { origin, 'x-f1-mode-contract': 'rooms-v1', 'x-f1-csrf': csrfToken },
      data: body,
    })
  }
  try {
    for (const page of [host, guest, watch]) {
      page.setDefaultTimeout(8000)
      await page.goto(origin + '/rooms')
      await button(page, '知道了').click()
    }
    for (const page of [host, guest]) {
      const field = await page.getByLabel('房间码', { exact: true }).boundingBox()
      const submit = await button(page, '前往房间').boundingBox()
      expect(field!.x + field!.width).toBeLessThan(submit!.x)
      expect(Math.abs(field!.y - submit!.y)).toBeLessThan(1)
      expect(submit!.x + submit!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
    }
    await button(host, '创建房间').click()
    await expect(host.locator('.modes').getByText('公平对战')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    const backgrounds = await host
      .locator('.modes button')
      .evaluateAll((buttons) => buttons.map((button) => getComputedStyle(button).backgroundColor))
    expect(backgrounds[0]).not.toEqual(backgrounds[1])
    await host.locator('.modes').getByText('自选题库').click()
    await expect(host.getByRole('heading', { name: /选择答案车手/ })).toBeVisible()
    await button(host, '历史困难').click()
    const count = await host.locator('.drivers label').count()
    expect(count).toBeGreaterThan(0)
    await expect(host.locator('.drivers input:checked')).toHaveCount(count)
    await expect(host.locator('.drivers img').first()).toBeVisible()
    await host.getByRole('combobox', { name: '国籍', exact: true }).click()
    const option = host.getByRole('option').first()
    await option.click()
    await expect(option).toHaveAttribute('aria-selected', 'true')
    await option.click()
    await expect(option).toHaveAttribute('aria-selected', 'false')
    await host.keyboard.press('Escape')
    for (const name of ['国籍', '车队']) {
      await host.getByRole('combobox', { name, exact: true }).click()
      await option.click()
      await host.keyboard.press('Escape')
    }
    const countries = host.getByRole('group', { name: '已选国籍' })
    const teams = host.getByRole('group', { name: '已选车队' })
    await expect(countries.getByRole('button')).toHaveCount(1)
    await countries.getByRole('button').click()
    await expect(countries).toHaveCount(0)
    await expect(teams.getByRole('button')).toHaveCount(1)
    await teams.getByRole('button').click()
    await host.getByLabel('结束年份').fill('1999')
    await expect(host.locator('.drivers label')).toHaveCount(0)
    await host.getByLabel('结束年份').fill('2001')
    await expect(host.locator('.drivers label')).toHaveCount(count)
    await button(host, '重置筛选').click()
    await button(host, 'BO1').click()
    await button(host, '6次').click()
    await button(host, '210秒').click()
    await host.getByLabel('允许观战').check()
    await host.getByPlaceholder('默认使用你的用户名').fill('Pit test')
    await host.getByPlaceholder('留空免密').fill('track')
    await host.getByText(/我的题库模板/).click()
    await host.getByPlaceholder('模板名称').fill('测试模板')
    await button(host, '保存模板').click()
    await expect(host.getByText('个人模板已保存')).toBeVisible()
    await captureV3(host, 'room-editor', host.getByRole('heading', { level: 1 }))
    await button(host, '创建房间').click()
    await expect(host).toHaveURL(/rooms\/[A-F0-9]{8}$/)
    const code = host.url().split('/').at(-1)!
    const sync = async (page: Page) =>
      roomView.parse(await (await post(page, { action: 'sync', code })).json())
    const room = await sync(host)
    const editable = roomRules.parse(room.rules)
    expect(editable.pool).toHaveLength(count)
    const stored = roomCatalog.parse(await (await host.request.get(path + '/catalog')).json())
    expect(stored.templates[0]?.drivers).toEqual(room.rules.pool)
    for (const pool of ['11111', '1'.padEnd(count, '0')]) {
      expect(
        (
          await post(host, {
            action: 'edit',
            code,
            revision: room.revision,
            rules: { ...editable, pool },
          })
        ).status(),
      ).toBe(409)
    }
    expect(room.rules).toMatchObject({ bestOf: 1, seconds: 210, attempts: 6 })
    expect(
      (
        await post(host, {
          action: 'edit',
          code,
          revision: room.revision,
          rules: { ...editable, attempts: editable.pool.length + 1 },
        })
      ).status(),
    ).toBe(409)
    expect(
      roomCatalog.parse(await (await guest.request.get(path + '/catalog')).json()).templates,
    ).toHaveLength(0)
    await guest.getByLabel('搜索房间').fill('Pit test')
    await expect(guest.locator('.item .mode-tag')).toHaveText('自选题库')
    await button(guest, '公平对战').click()
    await expect(guest.locator('.item')).toHaveCount(0)
    await button(guest, '自选题库').click()
    await expect(guest.getByRole('heading', { name: /Pit test/ })).toBeVisible()
    await button(guest, '加入房间').click()
    await guest.getByLabel('房间密码').fill('bad')
    await button(guest, '加入比赛').click()
    await expect(guest.getByRole('alert')).toContainText('房间密码错误')
    await guest.getByLabel('房间密码').fill('track')
    await button(guest, '加入比赛').click()
    await button(guest, '准备').click()
    await button(watch, '观战').click()
    await watch.getByLabel('房间密码').fill('track')
    await button(watch, '进入观战').click()
    await expect(watch.getByText('观众', { exact: true })).toBeVisible()
    await button(host, '开始比赛').click()
    await expect(guest.getByRole('combobox')).toBeVisible()
    await host.reload()
    await expect(host.getByRole('combobox')).toBeVisible()
    await expect(guest.getByText(/本房题库|测试模板|位候选车手/)).toHaveCount(0)
    for (const player of [host, guest, watch]) {
      const response = await sync(player)
      expect(response.rules).not.toHaveProperty('pool')
      expect(response.rules).not.toHaveProperty('poolName')
    }
    await guest.getByText(/观众 · 1/).click()
    await expect(guest.locator('.spectators li')).toHaveCount(1)
    await expect(guest.locator('.spectators li span')).not.toBeEmpty()
    await expect(guest.locator('.spectators img')).toHaveJSProperty('naturalWidth', 128)
    await expect(guest.locator('.spectators button')).toHaveCount(0)
    await expect(guest.locator('.round-clock .timer')).toBeVisible()
    await expect(guest.locator('.cockpit .attempt-meter')).toContainText('06/06')
    await expect(guest.locator('.cockpit .table-panel')).toBeVisible()
    await captureV3(guest, 'room-race', guest.getByRole('heading', { level: 1 }))
    const active = await sync(host)
    expect(active.answer).toBeNull()
    const { answer } = (
      await db.execute<{ answer: string }>(
        sql`select state->'answer'->>'id' answer from custom_rooms where code=${code}`,
      )
    ).rows[0]!
    const wrong = editable.pool.find((d) => d !== answer)!
    const guess: RoomCommand = { action: 'guess', code, driver: wrong, round: active.round }
    expect((await post(watch, guess)).status()).toBe(409)
    const attempts = await Promise.all([post(host, guess), post(host, guess)])
    expect(attempts.map((r) => r.status()).sort()).toEqual([200, 409])
    await expect(guest.locator('.opponent-progress')).toContainText('1 / 6 次')
    await expect(guest.locator('.opponent-progress .color-list span')).toHaveCount(8)
    await expect(host.locator('.cockpit .attempt-meter')).toContainText('05/06')
    await expect(host.locator('.cockpit tbody tr')).toHaveCount(1)
    await host.getByText(/观众 · 1/).click()
    await expect(host.locator('.spectators button')).toHaveCount(0)
    await expect(host.getByText('管理观众')).toBeVisible()
    await captureV3(host, 'room-host', host.getByRole('heading', { level: 1 }))
    await captureV3(guest, 'room-progress', guest.getByRole('heading', { level: 1 }))
    const observer = await sync(watch)
    expect(observer.guesses).toEqual([])
    expect(observer.colors[0]).toHaveLength(1)
    expect(observer.answer).toBeNull()
    expect(
      (
        await watch.request.get(
          path + '/timeline?' + new URLSearchParams({ code, round: active.round, driverId: wrong }),
        )
      ).status(),
    ).toBe(409)
    const pair = await Promise.all([guest, host].map((p) => post(p, { ...guess, driver: answer })))
    expect(pair.map((r) => r.status()).sort()).toEqual([200, 409])
    const final = await sync(host)
    expect(final.phase).toBe('finished')
    expect(final.wins[0] + final.wins[1]).toBe(1)
    expect(final.answer?.id).toBe(answer)
    expect(
      (await db.execute(sql`select * from room_collections where driver_id=${answer}`)).rowCount,
    ).toBe(1)
    expect((await db.execute(sql`select * from points_ledger`)).rowCount).toBe(0)
    await expect(button(host, '再来一场')).toBeVisible()
    await expect(host.getByRole('dialog')).toContainText('最终比分')
    await expect(host.getByRole('dialog')).toContainText('答案车手资料')
    if (process.env.V3_VISUAL_EVIDENCE)
      await host
        .getByRole('dialog')
        .screenshot({ path: process.env.V3_VISUAL_EVIDENCE + '/custom-final.png' })
    await button(host, '关闭结果').click()
    await host.getByRole('link', { name: '解散房间' }).click()
    await button(host, '取消').click()
    await expect(host).toHaveURL(new RegExp(code + '$'))
    await host.getByRole('link', { name: '解散房间' }).click()
    await button(host, '确认解散').click()
    await expect(host).toHaveURL(origin + '/rooms')
    expect((await post(guest, { action: 'sync', code })).status()).toBe(404)

    await button(host, '创建房间').click()
    await expect(host.locator('.drivers')).toHaveCount(0)
    const limit = Math.floor(count / 5)
    const attemptsControl = host.locator('.setting').filter({ hasText: '每局猜测次数' })
    await attemptsControl.getByRole('button', { name: '自定义' }).click()
    await attemptsControl.locator('input').fill(String(limit + 1))
    await expect(button(host, '创建房间')).toBeDisabled()
    await attemptsControl.locator('input').fill(String(limit))
    await host.getByLabel('起始年份').fill('2000')
    await host.getByText(/我的筛选模板/).click()
    await host.getByPlaceholder('模板名称').fill('公平测试')
    await button(host, '保存模板').click()
    await expect(host.getByText('个人模板已保存')).toBeVisible()
    const template = roomCatalog
      .parse(await (await host.request.get(path + '/catalog')).json())
      .templates.find((t) => t.fair)!
    expect(template.drivers).toHaveLength(0)
    expect(template.fair?.years).toEqual([2000, null])
    await host.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      window.scrollTo({ top: 0, behavior: 'instant' })
    })
    await captureV3(host, 'fair-editor', host.getByRole('heading', { level: 1 }))
    await button(host, '创建房间').click()
    await expect(host).toHaveURL(/rooms\/[A-F0-9]{8}$/)
    const fairCode = host.url().split('/').at(-1)!
    const state = async () =>
      roomView.parse(await (await post(host, { action: 'sync', code: fairCode })).json())
    const initial = await state()
    expect(initial.rules).not.toHaveProperty('pool')
    const fair = initial.rules.fair!
    expect(fair).toEqual(template.fair)
    const editRules = {
      name: 'Test',
      bestOf: 3,
      seconds: 180,
      spectators: false,
      fair,
      attempts: limit,
    }
    expect(
      (
        await post(host, {
          action: 'edit',
          code: fairCode,
          revision: initial.revision,
          rules: { ...editRules, attempts: limit + 1 },
        })
      ).status(),
    ).toBe(409)
    await guest.goto(origin + '/rooms')
    await button(guest, '公平对战').click()
    await expect(guest.locator('.item .mode-tag')).toHaveText('公平对战')
    await captureV3(guest, 'fair-lobby', guest.getByRole('heading', { level: 1 }))
    await button(guest, '加入房间').click()
    await expect(guest.locator('.room-scope p')).toHaveText(
      await host.locator('.room-scope p').innerText(),
    )
    await button(guest, '准备').click()
    await expect(button(host, '开始比赛')).toBeEnabled()
    const ready = await state()
    expect(
      (
        await post(host, {
          action: 'edit',
          code: fairCode,
          revision: ready.revision,
          rules: editRules,
        })
      ).ok(),
    ).toBe(true)
    await expect(button(host, '开始比赛')).toBeDisabled()
    await expect(button(guest, '准备')).toBeVisible()
    await button(guest, '准备').click()
    await button(host, '开始比赛').click()
    await expect(guest.getByRole('combobox')).toBeVisible()
    const current = await state()
    expect(current.rules).not.toHaveProperty('pool')
    const url = path + '/profile?' + new URLSearchParams({ code: fairCode, round: current.round })
    expect((await guest.request.get(url)).status()).toBe(409)
    await guest.getByRole('link', { name: '退出房间' }).click()
    await button(guest, '取消').click()
    await button(guest, '投降本局').click()
    await button(guest, '取消，继续本局').click()
    await button(guest, '投降本局').click()
    await button(guest, '确认投降本局').click()
    await expect(guest.getByRole('dialog')).toContainText('当前比分')
    expect((await guest.request.get(url)).status()).toBe(200)
    expect((await watch.request.get(url)).status()).toBe(409)
    await expect(host.getByRole('dialog')).toContainText('答案车手资料')
    await button(host, '关闭结果').click()
    await host.getByRole('link', { name: '解散房间' }).click()
    await button(host, '确认解散').click()
    await expect(host).toHaveURL(origin + '/rooms')
  } finally {
    await Promise.all([host.close(), guest.close(), watch.close()])
  }
}
