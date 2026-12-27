import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Database } from '@f1/database'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { roomCommand, roomReply, driverIdSchema, timelineResponseSchema } from '@f1/shared'
import { RoomService } from './service.js'
import { IdentityCipher, safeEqual, sha256, type IdentityKey } from '../identity/crypto.js'
import { readIdentityCookie, ACCOUNT_COOKIE } from '../identity/http.js'
import { checkOrigin, rawOwnerIdentity } from '../middleware/security.js'
import { consumeSharedLimit } from '../identity/limits.js'
import { resolvePrincipal } from '../identity/principal.js'
import type { IdentityTx } from '../identity/access.js'
import { parseRequest } from '../middleware/validation.js'
import { ApiError } from '../services/errors.js'

export function registerRooms(
  app: FastifyInstance,
  db: Database,
  key: IdentityKey,
  origins: readonly string[],
  version?: string,
) {
  const service = new RoomService(db, version),
    cipher = new IdentityCipher(key)
  async function run<T>(req: FastifyRequest, fn: (tx: IdentityTx, id: string) => Promise<T>) {
    checkOrigin(req, origins)
    if (req.method === 'POST') {
      const account = readIdentityCookie(req, ACCOUNT_COOKIE),
        subject = account ? sha256(account) : rawOwnerIdentity(req)?.hash
      if (
        !req.headers.origin ||
        req.headers['x-f1-mode-contract'] !== 'rooms-v1' ||
        !subject ||
        !safeEqual(cipher.digest('csrf:' + subject), String(req.headers['x-f1-csrf'] ?? ''))
      )
        throw new ApiError(403, 'CSRF_REQUIRED', 'Invalid session')
    }
    await consumeSharedLimit(db, 'rooms-ip', req.ip, 600)
    return db.transaction(async (tx) => {
      await tx.execute(sql`set local lock_timeout='4s'`)
      await tx.execute(sql`set local statement_timeout='12s'`)
      return fn(tx, (await resolvePrincipal(tx, req, true))!.id)
    })
  }
  app.get('/api/v3/rooms/catalog', (req, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    const query = parseRequest(
      z.strictObject({ version: z.string().max(100).optional() }),
      req.query,
    )
    return run(req, (tx, id) => service.catalog(tx, id, query.version))
  })
  app.get('/api/v3/rooms', (req, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    const { search } = parseRequest(
      z.strictObject({ search: z.string().max(64).default('') }),
      req.query,
    )
    return run(req, (tx, id) => service.lobby(tx, id, search))
  })
  app.get('/api/v3/rooms/profile', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    const { code, round } = parseRequest(
      z.strictObject({ code: z.string().regex(/^[A-F0-9]{8}$/), round: z.uuid() }),
      req.query,
    )
    return run(req, (tx, id) => service.profile(tx, id, code, round))
  })
  app.get('/api/v3/rooms/timeline', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    const { code, round, driverId } = parseRequest(
      z.strictObject({
        code: z.string().regex(/^[A-F0-9]{8}$/),
        round: z.uuid(),
        driverId: driverIdSchema,
      }),
      req.query,
    )
    return timelineResponseSchema.parse(
      await run(req, (tx, id) => service.timeline(tx, id, code, round, driverId)),
    )
  })
  app.post('/api/v3/rooms', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    const body = parseRequest(roomCommand, req.body)
    if (['join', 'create', 'edit'].includes(body.action))
      await consumeSharedLimit(db, 'room-admission', req.ip, 25)
    return run(req, async (tx, id) => roomReply.parse(await service.act(tx, id, body)))
  })
}
