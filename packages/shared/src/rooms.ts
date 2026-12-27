import { z } from 'zod'
import { driverIdSchema, publicDriverSchema, guessHistorySchema } from './game.js'
const pool = z
  .array(driverIdSchema)
  .min(5)
  .refine((ids) => new Set(ids).size === ids.length)
const code = z.string().regex(/^[A-F0-9]{8}$/)
const password = z.string().max(64)
const name = z.string().trim().min(1).max(40)

const range = z
  .tuple([z.int().nonnegative().nullable(), z.int().nonnegative().nullable()])
  .refine(([min, max]) => min === null || max === null || min <= max)
const choices = z.array(z.string().min(1).max(160)).refine((a) => new Set(a).size === a.length)
export const fairFilters = z.strictObject({
  preset: z.enum(['beginner', 'normal', 'all']),
  country: choices,
  team: choices,
  years: range,
  starts: range,
  wins: range,
  titles: range,
})
export type FairFilters = z.infer<typeof fairFilters>
export const minimumFairPool = (attempts: number) => 5 * attempts
export const roomRules = z.strictObject({
  name: z.string().trim().max(64),
  pool,
  poolName: name,
  fair: fairFilters.optional(),
  bestOf: z
    .number()
    .int()
    .min(1)
    .max(99)
    .refine((n) => n % 2 === 1)
    .nullable(),
  attempts: z.number().int().positive(),
  seconds: z.number().int().min(30).max(1800),
  spectators: z.boolean(),
})
export type RoomRules = z.infer<typeof roomRules>
export const roomCatalog = z.strictObject({
  version: z.string(),
  teams: z.record(z.string(), z.string()),
  entries: z.array(
    z.strictObject({
      driver: publicDriverSchema,
      aliases: z.array(z.string()),
      country: z.string(),
      teams: z.array(z.string()),
      years: z.array(z.number().int()),
      starts: z.number(),
      wins: z.number(),
      titles: z.number(),
      beginner: z.boolean(),
      normal: z.boolean(),
    }),
  ),
  templates: z.array(
    z.strictObject({
      id: z.uuid(),
      name,
      version: z.string(),
      drivers: z.array(driverIdSchema),
      fair: fairFilters.optional(),
    }),
  ),
})
export type RoomCatalog = z.infer<typeof roomCatalog>
// One bit per eligible driver, in stable ID order for the locked dataset.
export function encodeRoomPool(ids: string[], catalog: RoomCatalog) {
  const selected = new Set(ids)
  return catalog.entries
    .map((e) => e.driver.id)
    .sort()
    .map((id) => (selected.has(id) ? '1' : '0'))
    .join('')
}
const submittedPool = z.union([pool, z.string().regex(/^[01]+$/)])

export function fairCandidates(entries: RoomCatalog['entries'], f: FairFilters) {
  const within = (n: number, [min, max]: FairFilters['years']) =>
    (min === null || n >= min) && (max === null || n <= max)
  return entries.filter(
    (e) =>
      (f.preset === 'all' || e[f.preset]) &&
      (!f.country.length || f.country.includes(e.country)) &&
      (!f.team.length || e.teams.some((t) => f.team.includes(t))) &&
      (f.years.every((y) => y === null) || e.years.some((y) => within(y, f.years))) &&
      within(e.starts, f.starts) &&
      within(e.wins, f.wins) &&
      within(e.titles, f.titles),
  )
}
const submittedRules = z.union([
  roomRules.omit({ fair: true }).extend({ pool: submittedPool }),
  roomRules.omit({ pool: true, poolName: true }).required({ fair: true }),
])
export type SubmittedRules = z.infer<typeof submittedRules>

export const roomCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('create'),
    rules: submittedRules,
    password,
    version: z.string(),
  }),
  z.strictObject({
    action: z.literal('save'),
    id: z.uuid().optional(),
    name,
    drivers: z.union([submittedPool, z.strictObject({ fair: fairFilters })]),
    version: z.string(),
  }),
  z.strictObject({ action: z.literal('delete'), id: z.uuid() }),
  z.strictObject({ action: z.literal('join'), code, password, watch: z.boolean() }),
  z.strictObject({
    action: z.literal('edit'),
    code,
    rules: submittedRules,
    password: password.optional(),
    revision: z.number().int(),
  }),
  z.strictObject({ action: z.literal('kick'), code, member: z.uuid() }),
  z.strictObject({ action: z.literal('guess'), code, round: z.uuid(), driver: driverIdSchema }),
  z.strictObject({ action: z.literal('surrender'), code, round: z.uuid() }),
  z.strictObject({
    action: z.enum(['start', 'ready', 'reset', 'finish', 'unready']),
    code,
    revision: z.number().int(),
  }),
  z.strictObject({ action: z.enum(['sync', 'leave', 'extend']), code }),
])
export type RoomCommand = z.infer<typeof roomCommand>
const visibleRoomRules = roomRules.omit({ pool: true, poolName: true })
export function publicRoomRules({ name, bestOf, attempts, seconds, spectators, fair }: RoomRules) {
  return { name, bestOf, attempts, seconds, spectators, ...(fair ? { fair } : {}) }
}
const card = visibleRoomRules.extend({
  code,
  host: z.string(),
  locked: z.boolean(),
  occupied: z.boolean(),
  watching: z.number(),
  playing: z.boolean(),
  mine: z.boolean(),
})
export const roomLobby = z.array(card)
const member = z.strictObject({ id: z.uuid(), name: z.string(), remaining: z.number() })
export const roomView = z.strictObject({
  code,
  version: z.string(),
  revision: z.number(),
  now: z.number(),
  idleUntil: z.number(),
  rules: roomRules.partial({ pool: true, poolName: true }),
  locked: z.boolean(),
  role: z.enum(['host', 'guest', 'watch']),
  host: member,
  guest: member.nullable(),
  watchers: z.array(member),
  ready: z.boolean(),
  phase: z.enum(['waiting', 'racing', 'interval', 'finished']),
  wins: z.tuple([z.number(), z.number()]),
  round: z.uuid(),
  number: z.number(),
  deadline: z.number(),
  decider: z.boolean(),
  message: z.string(),
  guesses: z.array(guessHistorySchema),
  colors: z.array(z.array(z.array(z.string()))),
  answer: publicDriverSchema.nullable(),
})
export type RoomView = z.infer<typeof roomView>
export const roomReply = z.union([roomView, z.strictObject({ ok: z.literal(true) })])
