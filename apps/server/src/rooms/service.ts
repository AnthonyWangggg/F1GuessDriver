import { randomBytes } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import {
  drivers,
  driverAliases,
  constructors,
  driverCareerTimelines,
  type Database,
} from '@f1/database'
import {
  fairCandidates,
  minimumFairPool,
  type FairFilters,
  type SubmittedRules,
  publicRoomRules,
  roomCatalog,
  roomLobby,
  type RoomCommand,
  type RoomRules,
} from '@f1/shared'
import type { IdentityTx } from '../identity/access.js'
import { hashPassword, verifyPassword } from '../identity/crypto.js'
import { GameService, publicDriver } from '../services/games.js'
import { ApiError } from '../services/errors.js'
import { answerPool, beginnerGroups } from '../game/difficulty.js'
import { compareDrivers } from '../game/rules.js'
import {
  type Room,
  findMember,
  slot,
  createRoom,
  reset,
  member,
  requireRoom,
  startRound,
  settle,
  tick,
  present,
  expired,
  lease,
  idle,
} from './domain.js'

type RecordRow = {
  locked: boolean
  code: string
  state: Room
  dataset_version: string
  password_hash: string | null
}
async function clock(tx: IdentityTx) {
  return Number(
    (
      await tx.execute<{ ms: string }>(
        sql`select floor(extract(epoch from clock_timestamp())*1000) as ms`,
      )
    ).rows[0]!.ms,
  )
}
async function displayName(tx: IdentityTx, id: string) {
  const row = (
    await tx.execute<{ name: string }>(
      sql`select username||'#'||tag as name from identity_accounts where principal_id=${id}`,
    )
  ).rows[0]
  return row?.name ?? '游客·' + id.slice(0, 12)
}
function expiry(r: Room) {
  return new Date(
    Math.min(
      r.host.seen + lease,
      r.phase === 'waiting' || r.phase === 'finished' ? r.idleUntil : Infinity,
    ),
  )
}
// A stint may include a break. Only include seasons with recorded evidence.
export function representedYears(
  stages: { startYear: number; endYear: number; resultIds?: string[] }[],
) {
  const years = new Set<number>()
  for (const stage of stages) {
    years.add(stage.startYear)
    years.add(stage.endYear)
    for (const id of stage.resultIds ?? []) {
      const match = /^jolpica:result:(\d{4}):/.exec(id)
      if (match) years.add(Number(match[1]))
    }
  }
  return [...years].sort((a, b) => a - b)
}
export class RoomService {
  private data: GameService
  constructor(
    db: Database,
    private version?: string,
  ) {
    this.data = new GameService(db, version)
  }
  private async pool(tx: IdentityTx, version: string) {
    const meta = await this.data.version(tx, version)
    requireRoom(meta.rulesVersion === 'v3', 'DATASET_UNAVAILABLE')
    return answerPool(await this.data.eligibleSnapshots(tx, meta), 'historical')
  }
  async catalog(tx: IdentityTx, id: string, version?: string) {
    const meta = await this.data.version(tx, version ?? this.version)
    const rows = await this.pool(tx, meta.version)
    const groups = beginnerGroups(rows, Number(meta.statsAsOf.slice(0, 4)))
    const easy = new Set([...groups.modern, ...groups.legend].map((d) => d.driverId))
    const normal = new Set(answerPool(rows, 'normal').map((d) => d.driverId))
    const timelines = await tx
      .select({ id: driverCareerTimelines.driverId, stages: driverCareerTimelines.stages })
      .from(driverCareerTimelines)
      .where(eq(driverCareerTimelines.datasetVersion, meta.version))
    const years = new Map(timelines.map((t) => [t.id, representedYears(t.stages)]))
    const names = new Map((await tx.select().from(drivers)).map((d) => [d.id, publicDriver(d)]))
    const aliases = new Map<string, string[]>()
    for (const a of await tx
      .select({ id: driverAliases.driverId, alias: driverAliases.alias })
      .from(driverAliases)) {
      const list = aliases.get(a.id) ?? []
      list.push(a.alias)
      aliases.set(a.id, list)
    }
    const teams = Object.fromEntries(
      (await tx.select().from(constructors)).map((t) => [t.id, t.name]),
    )
    const templates = (
      await tx.execute(
        sql`select id,name,dataset_version as version,case when jsonb_typeof(drivers->0)='object' then '[]'::jsonb else drivers end as drivers, drivers->0->'fair' as fair from room_templates where principal_id=${id} order by name`,
      )
    ).rows.map(({ fair, ...t }) => (fair ? { ...t, fair } : t))
    return roomCatalog.parse({
      version: meta.version,
      templates,
      teams,
      entries: rows.map((d) => ({
        driver: names.get(d.driverId),
        aliases: aliases.get(d.driverId) ?? [],
        country: d.nationalityCode,
        teams: d.constructorIds,
        years: years.get(d.driverId) ?? [],
        starts: d.raceStarts,
        wins: d.wins,
        titles: d.championships,
        beginner: easy.has(d.driverId),
        normal: normal.has(d.driverId),
      })),
    })
  }
  async lobby(tx: IdentityTx, id: string, search: string) {
    const rows = (
      await tx.execute<RecordRow>(
        sql`select code,state - 'answer' - 'guesses' - 'picks' as state,password_hash is not null as locked from custom_rooms where expires_at>clock_timestamp() and (position(lower(${search}) in lower(state->'rules'->>'name'))>0 or position(upper(${search}) in code)>0 or host_id=${id}) order by (state->>'phase'='waiting') desc,created_at desc`,
      )
    ).rows
    const now = await clock(tx)
    return roomLobby.parse(
      rows.flatMap(({ state: r, code, locked }) => {
        if (expired(r, now)) return []
        return [
          {
            ...publicRoomRules(r.rules),
            code,
            host: r.host.name,
            locked,
            occupied: !!r.guest && now - r.guest.seen < lease,
            watching: r.watchers.filter((m) => now - m.seen < lease).length,
            playing: r.phase !== 'waiting',
            mine: !!findMember(r, id),
          },
        ]
      }),
    )
  }

  private async fairPool(
    tx: IdentityTx,
    id: string,
    version: string,
    f: FairFilters,
    attempts: number,
  ) {
    const { entries } = await this.catalog(tx, id, version)
    const countries = new Set(entries.map((e) => e.country)),
      teams = new Set(entries.flatMap((e) => e.teams))
    const last = Math.max(1950, ...entries.map((e) => e.years.at(-1) ?? 1950))
    requireRoom(
      f.country.every((c) => countries.has(c)) &&
        f.team.every((t) => teams.has(t)) &&
        f.years.every((y) => y === null || (y >= 1950 && y <= last)),
      'ROOM_POOL',
    )
    const candidates = fairCandidates(entries, f)
    requireRoom(candidates.length >= minimumFairPool(attempts), 'ROOM_FAIR_SIZE')
    return candidates.map((e) => e.driver.id)
  }
  private async resolveRules(
    tx: IdentityTx,
    id: string,
    version: string,
    rules: SubmittedRules,
  ): Promise<RoomRules> {
    if ('fair' in rules)
      return {
        ...rules,
        poolName: '公平对战',
        pool: await this.fairPool(tx, id, version, rules.fair, rules.attempts),
      }
    return { ...rules, pool: await this.resolvePool(tx, version, rules.pool, rules.attempts) }
  }
  private async resolvePool(
    tx: IdentityTx,
    version: string,
    input: string | string[],
    attempts = 1,
  ) {
    const all = new Set((await this.pool(tx, version)).map((d) => d.driverId))
    requireRoom(attempts <= all.size, 'ROOM_POOL')
    if (typeof input === 'string') {
      requireRoom(input.length === all.size, 'ROOM_POOL')
      const ids = [...all].sort().filter((_, index) => input[index] === '1')
      requireRoom(ids.length >= 5, 'ROOM_POOL')
      return ids
    }
    requireRoom(
      input.every((id) => all.has(id)),
      'ROOM_POOL',
    )
    return input
  }
  async profile(tx: IdentityTx, id: string, code: string, round: string) {
    const row = (
      await tx.execute<RecordRow>(
        sql`select state,dataset_version from custom_rooms where code=${code} and expires_at>clock_timestamp()`,
      )
    ).rows[0]
    requireRoom(row && row.state.round === round, 'ROOM_LEFT')
    const r = row.state,
      viewer = findMember(r, id),
      now = await clock(tx)
    requireRoom(
      viewer &&
        now - viewer.seen < lease &&
        !expired(r, now) &&
        r.answer &&
        (r.phase === 'interval' || r.phase === 'finished'),
      'ROOM_LEFT',
    )
    return this.data.revealedProfile(tx, {
      id: round,
      datasetVersion: row.dataset_version,
      answerDriverId: r.answer.id,
      rulesVersion: 'v3',
      status: 'revealed',
    })
  }
  async timeline(tx: IdentityTx, id: string, code: string, round: string, driverId: string) {
    const row = (
      await tx.execute<RecordRow>(
        sql`select state,dataset_version from custom_rooms where code=${code} and expires_at>clock_timestamp()`,
      )
    ).rows[0]
    requireRoom(row && row.state.round === round, 'ROOM_LEFT')
    const side = slot(row.state, id)
    requireRoom(
      side !== null &&
        (await clock(tx)) - findMember(row.state, id)!.seen < lease &&
        row.state.guesses[side].some((g) => g.driver.id === driverId),
      'ROOM_LEFT',
    )
    return this.data.career(tx, { id: round, datasetVersion: row.dataset_version }, driverId, false)
  }
  async act(tx: IdentityTx, id: string, b: RoomCommand) {
    if (b.action === 'delete') {
      await tx.execute(sql`delete from room_templates where id=${b.id} and principal_id=${id}`)
      return { ok: true }
    }
    if (b.action === 'save' || b.action === 'create') {
      const current = await this.data.version(tx, this.version)
      requireRoom(current.version === b.version, 'ROOM_POOL')
      if (b.action === 'save') {
        // Legacy templates store IDs. A single tagged object stores a reusable filter without IDs.
        let ids: string[] | { fair: FairFilters }[]
        if (typeof b.drivers === 'object' && !Array.isArray(b.drivers)) {
          await this.fairPool(tx, id, b.version, b.drivers.fair, 1)
          ids = [b.drivers]
        } else ids = await this.resolvePool(tx, b.version, b.drivers)
        const match = (
          await tx.execute(
            sql`select id from room_templates where principal_id=${id} and name=${b.name}`,
          )
        ).rows[0]
        requireRoom(!match || match.id === b.id, 'ROOM_TEMPLATE_NAME')
        if (b.id) {
          const updated = await tx.execute(
            sql`update room_templates set name=${b.name},drivers=${JSON.stringify(ids)}::jsonb,dataset_version=${b.version} where id=${b.id} and principal_id=${id}`,
          )
          requireRoom(updated.rowCount)
        } else
          await tx.execute(
            sql`insert into room_templates(principal_id,name,drivers,dataset_version) values (${id},${b.name},${JSON.stringify(ids)}::jsonb,${b.version})`,
          )
        return { ok: true }
      }
      const resolved = await this.resolveRules(tx, id, b.version, b.rules)
      await tx.execute(sql`delete from custom_rooms where expires_at<=clock_timestamp()`)
      const password = b.password ? await hashPassword(b.password) : null
      const code = randomBytes(4).toString('hex').toUpperCase()
      const now = await clock(tx),
        host = member(id, await displayName(tx, id), now)
      const r = createRoom(this.named(resolved, host.name), host, now)
      const inserted = await tx.execute(
        sql`insert into custom_rooms(code,host_id,dataset_version,password_hash,state,expires_at) values(${code},${id},${b.version},${password},${JSON.stringify(r)}::jsonb,${expiry(r)}) on conflict do nothing`,
      )
      requireRoom(inserted.rowCount, 'ROOM_ALREADY_HOST')
      return present(r, code, b.version, !!password, id, now)
    }
    const { code } = b
    const row = (
      await tx.execute<RecordRow>(sql`select * from custom_rooms where code=${code} for update`)
    ).rows[0]
    const now = await clock(tx)
    if (!row || expired(row.state, now)) throw new ApiError(404, 'ROOM_GONE', 'Room expired')
    const r = row.state,
      version = row.dataset_version,
      person = (driver: string) => this.data.person(tx, driver)
    let password = row.password_hash
    await tick(r, now, person)
    const who = findMember(r, id)
    if (b.action === 'join' && !who) {
      requireRoom(now - r.host.seen < 10000, 'ROOM_RECONNECT')
      if (password && !(await verifyPassword(b.password, password)))
        throw new ApiError(403, 'ROOM_PASSWORD', 'Wrong password')
      const applicant = member(id, await displayName(tx, id), now)
      if (b.watch) {
        requireRoom(r.rules.spectators && r.watchers.length < 50, 'ROOM_FULL')
        r.watchers.push(applicant)
      } else {
        requireRoom(!r.guest && r.phase === 'waiting', 'ROOM_FULL')
        r.guest = applicant
        r.ready = false
        r.revision++
        r.idleUntil = now + idle
      }
    } else {
      requireRoom(who, 'ROOM_LEFT')
      who.seen = now
      const side = slot(r, id)
      if ('revision' in b) requireRoom(r.revision === b.revision)
      if ('round' in b) requireRoom(r.round === b.round && r.phase === 'racing')
      switch (b.action) {
        case 'leave':
          if (side === 0) {
            await tx.execute(sql`delete from custom_rooms where code=${code}`)
            return { ok: true }
          }
          if (side === 1) {
            r.guest = null
            if (r.phase === 'finished') {
              r.ready = false
              r.revision++
            } else reset(r, now, r.phase === 'waiting' ? '对手已退出' : '对手退出，房主赢得本场')
          } else r.watchers = r.watchers.filter((w) => w.principal !== id)
          break
        case 'extend':
          requireRoom(side === 0)
          r.idleUntil = now + idle
          break
        case 'kick':
          requireRoom(side === 0)
          if (b.member === r.guest?.id) {
            requireRoom(r.phase === 'waiting')
            r.guest = null
            r.ready = false
            r.revision++
          } else r.watchers = r.watchers.filter((w) => w.id !== b.member)
          break
        case 'edit':
          requireRoom(side === 0 && r.phase === 'waiting')
          r.rules = this.named(await this.resolveRules(tx, id, version, b.rules), r.host.name)
          if (b.password !== undefined)
            password = b.password ? await hashPassword(b.password) : null
          if (!b.rules.spectators) r.watchers = []
          reset(r, now, '设置已修改，请重新准备')
          break
        case 'ready':
        case 'unready':
          requireRoom(side === 1 && r.phase === 'waiting')
          r.ready = b.action === 'ready'
          r.revision++
          r.idleUntil = now + idle
          break
        case 'start':
          requireRoom(
            side === 0 && r.phase === 'waiting' && r.ready && r.guest && now - r.guest.seen < 10000,
          )
          await startRound(r, now, person)
          break
        case 'finish':
          requireRoom(side === 0 && r.phase === 'interval' && r.rules.bestOf === null)
          r.phase = 'finished'
          r.revision++
          r.idleUntil = now + idle
          break
        case 'reset':
          requireRoom(side === 0 && r.phase === 'finished')
          reset(r, now)
          break
        case 'surrender':
          requireRoom(side !== null)
          settle(r, side === 0 ? 1 : 0, now, '对方投降')
          break
        case 'guess': {
          requireRoom(side !== null && r.answer)
          const list = r.guesses[side]
          requireRoom(list.length < r.rules.attempts)
          requireRoom(!list.some((g) => g.driver.id === b.driver), 'DUPLICATE_GUESS')
          const result = compareDrivers(
            await this.data.snapshot(tx, b.driver, version),
            await this.data.snapshot(tx, r.answer.id, version),
            'v3',
          )
          list.push({
            ...result,
            attemptNumber: list.length + 1,
            driver: await person(b.driver),
            createdAt: new Date(now).toISOString(),
          })
          if (result.isCorrect) {
            await tx.execute(
              sql`insert into room_collections(principal_id,driver_id,dataset_version) values(${id},${b.driver},${version}) on conflict do nothing`,
            )
            await tx.execute(
              sql`insert into driver_collection(principal_id,driver_id,dataset_version,earned) values(${id},${b.driver},${version},clock_timestamp()) on conflict do nothing`,
            )
            settle(r, side, now, '率先猜中')
          } else if (r.guesses.every((a) => a.length >= r.rules.attempts))
            settle(r, null, now, '双方次数用尽')
          break
        }
      }
    }
    await tx.execute(
      sql`update custom_rooms set state=${JSON.stringify(r)}::jsonb,password_hash=${password},expires_at=${expiry(r)} where code=${code}`,
    )
    return b.action === 'leave' ? { ok: true } : present(r, code, version, !!password, id, now)
  }
  private named(rules: RoomRules, host: string) {
    return { ...rules, name: rules.name || (host + '的房间').slice(0, 64) }
  }
}
