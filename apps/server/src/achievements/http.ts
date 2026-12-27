import { sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Database } from '@f1/database'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { awardBook, garage, DRIVER_LOCALIZATIONS } from '@f1/shared'
import { parseRequest } from '../middleware/validation.js'
import { checkOrigin } from '../middleware/security.js'
import { consumeSharedLimit } from '../identity/limits.js'
import { resolvePrincipal } from '../identity/principal.js'
import type { IdentityTx } from '../identity/access.js'
import { ApiError } from '../services/errors.js'
import { awards } from './catalog.js'
import { project } from './projection.js'

async function book(tx: IdentityTx, id: string, own: boolean) {
  const progress = own ? (await project(tx, id)).progress : new Map<string, number>()
  const unlocked = (
    await tx.execute<{ badge: string; earned: Date; seen: boolean; ap: number }>(
      sql`select * from achievement_unlocks where principal_id=${id} and (${own} or public_after<=now()) order by earned desc,badge`,
    )
  ).rows
  const slots = (
    await tx.execute<{ slot: number; badge: string }>(
      sql`select slot,badge from achievement_showcase where principal_id=${id} order by slot`,
    )
  ).rows.filter((s) => unlocked.some((u) => u.badge === s.badge))
  const pins = slots.filter((s) => s.slot > 0).map((s) => s.badge)
  const newDrivers = own
    ? (
        await tx.execute(
          sql`select id,concat_ws(' ',given_name,family_name) as name from driver_collection join drivers on id=driver_id where principal_id=${id} and not seen order by earned desc`,
        )
      ).rows
    : []
  const items = awards
    .filter((a) => own || unlocked.some((u) => u.badge === a.id))
    .map((a) => {
      const u = unlocked.find((u) => u.badge === a.id),
        secret = a.hidden && !u
      return {
        id: a.id,
        name: secret ? '隐藏成就' : a.name,
        condition: secret ? '解锁后揭晓' : a.condition,
        title: secret ? null : a.title,
        tier: a.tier,
        ap: u?.ap ?? a.ap,
        target: secret ? 1 : a.target,
        value: u
          ? a.target
          : secret
            ? 0
            : a.id === 'GOAT'
              ? unlocked.length
              : (progress.get(a.id) ?? 0),
        earned: u ? new Date(u.earned).toISOString() : null,
        fresh: own && !!u && !u.seen,
      }
    })
  return awardBook.parse({
    items,
    pins,
    title: slots.find((s) => s.slot === 0)?.badge ?? null,
    newDrivers,
  })
}
export function registerAchievements(
  app: FastifyInstance,
  db: Database,
  origins: readonly string[],
  version?: string,
) {
  async function run<T>(req: FastifyRequest, fn: (tx: IdentityTx, id: string) => Promise<T>) {
    checkOrigin(req, origins)
    if (req.method !== 'GET' && req.headers['x-f1-game-contract'] !== 'v3')
      throw new ApiError(403, 'ORIGIN_NOT_ALLOWED', 'Game contract required')
    await consumeSharedLimit(db, 'achievement-ip', req.ip, 90)
    return db.transaction(async (tx) => fn(tx, (await resolvePrincipal(tx, req, true))!.id))
  }
  app.post('/api/v3/me/achievements/sync', (req) => {
    parseRequest(z.strictObject({}), req.body)
    return run(req, (tx, id) => book(tx, id, true))
  })
  app.get('/api/v3/profiles/:id/showcase', async (req) => {
    const { id } = parseRequest(z.strictObject({ id: z.uuid() }), req.params)
    checkOrigin(req, origins)
    await consumeSharedLimit(db, 'showcase-ip', req.ip, 90)
    return db.transaction((tx) => book(tx, id, false))
  })
  app.put('/api/v3/me/showcase', (req) => {
    const { pins, title } = parseRequest(
      z.strictObject({
        pins: z
          .array(z.string().max(4))
          .max(3)
          .refine((a) => new Set(a).size === a.length),
        title: z.string().max(4).nullable(),
      }),
      req.body,
    )
    return run(req, async (tx, id) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${id}, 731))`)
      const owned = (
        await tx.execute<{ badge: string }>(
          sql`select badge from achievement_unlocks where principal_id=${id}`,
        )
      ).rows
      if (
        [title, ...pins].some(
          (b, i) =>
            b !== null &&
            (!owned.some((u) => u.badge === b) || (!i && !awards.find((a) => a.id === b)?.title)),
        )
      )
        throw new ApiError(400, 'INVALID_INPUT', 'Invalid award')
      await tx.execute(sql`delete from achievement_showcase where principal_id=${id}`)
      for (const [slot, b] of [title, ...pins].entries())
        if (b) await tx.execute(sql`insert into achievement_showcase values(${id},${slot},${b})`)
      return { ok: true }
    })
  })
  app.post('/api/v3/me/achievement-notices/ack', (req) => {
    const { badges, drivers } = parseRequest(
      z.strictObject({
        badges: z.array(z.string().max(4)).max(71),
        drivers: z.array(z.string().max(150)).max(2000),
      }),
      req.body,
    )
    return run(req, async (tx, id) => {
      await tx.execute(
        sql`update achievement_unlocks set seen=true where principal_id=${id} and badge in (select jsonb_array_elements_text(${JSON.stringify(badges)}::jsonb))`,
      )
      await tx.execute(
        sql`update driver_collection set seen=true where principal_id=${id} and driver_id in (select jsonb_array_elements_text(${JSON.stringify(drivers)}::jsonb))`,
      )
      return { ok: true }
    })
  })
  app.get('/api/v3/me/collection', (req) => {
    const { page } = parseRequest(
      z.strictObject({ page: z.coerce.number().int().min(1).max(10000) }),
      req.query,
    )
    return run(req, async (tx, id) => {
      const rows = (
        await tx.execute<{
          total: number
          count: number
          id: string
          given: string
          family: string
          zh: string | null
          nationality: string | null
          year: number | null
          collected: boolean
        }>(sql`select d.id,d.given_name as given,d.family_name as family,d.display_name_zh as zh,s.nationality_code as nationality,s.debut_year as year,c.driver_id is not null as collected,
 count(*) over()::int as total,count(c.driver_id) over()::int as count from driver_stats s join drivers d on d.id=s.driver_id left join driver_collection c on c.driver_id=s.driver_id and c.principal_id=${id}
 where s.eligible and s.dataset_version=coalesce(${version ?? null}::text,(select version from dataset_versions where rules_version='v3' and validation_status='valid' order by stats_as_of desc,created_at desc limit 1))
 order by collected desc,d.family_name,d.id limit 24 offset ${(page - 1) * 24}`)
      ).rows
      return garage.parse({
        total: rows[0]?.total ?? 0,
        collected: rows[0]?.count ?? 0,
        rows: rows.map(({ id, given, family, zh, nationality, year, collected }) => {
          const entry = DRIVER_LOCALIZATIONS[id]
          const english = entry?.englishName
          return {
            name: [english?.givenName ?? given, english?.familyName ?? family]
              .filter(Boolean)
              .join(' '),
            nameZh: entry?.name ?? zh,
            nationalityCode: nationality,
            year,
            collected,
          }
        }),
      })
    })
  })
}
