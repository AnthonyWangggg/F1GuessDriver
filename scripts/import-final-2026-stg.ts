import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { createDatabase } from '@f1/database'
import { importFinal } from './import-final-2026.js'
import { BASE, hashSchema, loadFinalSource, reviewSchema, sha256 } from './lib/final-2026-source.js'

const role = 'f1_final_2026_stg'
const target = 'f1dg3_stg'
const contentHash = 'e39fab6ca7a6962696136547de88910415d555e20b985b3846abb81f35dece81'
const reviewHash = 'e8d3a1c951a314c86f56f49926ef122ef7be521291536bcaec87429f67d67d48'
const root = '/srv/f1-final-2026-stg/inputs'

async function run() {
  assert.equal(process.platform, 'linux')
  assert.equal(process.argv.length, 2)
  assert.ok(process.getuid?.() && process.geteuid?.() === process.getuid())
  assert.equal(userInfo().username, role)
  const grant = z
    .object({
      environment: z.literal('stg'),
      database: z.literal(target),
      port: z.literal(5432),
      role: z.literal(role),
      operation: z.string().regex(/^[a-f0-9]{32}$/),
      notBefore: z.iso.datetime({ offset: true }),
      expiresAt: z.iso.datetime({ offset: true }),
      oldPin: z.literal(BASE),
      contentHash: z.literal(contentHash),
      baselineSha256: hashSchema,
      databaseOid: z.number().int().positive(),
      cluster: z.string().regex(/^[A-Za-z0-9_.-]{1,64}$/),
      journal: z.array(z.tuple([hashSchema, z.number().int()])).length(15),
    })
    .parse(JSON.parse(readFileSync(0, 'utf8')))
  const inWindow = () =>
    assert.ok(
      Date.parse(grant.notBefore) <= Date.now() && Date.now() < Date.parse(grant.expiresAt),
      'Approval window closed',
    )
  inWindow()
  const reviewed = readFileSync(root + '/review.json')
  assert.equal(sha256(reviewed), reviewHash)
  const source = loadFinalSource(root + '/f1db-json-splitted.zip')
  const review = reviewSchema.parse(JSON.parse(reviewed.toString('utf8')))
  const db = createDatabase(
    'postgresql://f1_final_2026_stg@localhost:5432/f1dg3_stg?host=%2Fvar%2Frun%2Fpostgresql&sslmode=disable',
    { max: 1, statement_timeout: 120000 },
  )
  try {
    const receipt = await db.db.transaction(
      async (tx) => {
        await tx.execute(sql`set local search_path=pg_catalog,public`)
        await tx.execute(sql`set local lock_timeout='3s'`)
        await tx.execute(sql`set local TimeZone='UTC'`)
        const {
          rows: [identity],
        } = await tx.execute(sql`
        select current_database() as name, current_user as role, session_user as session_role,
          inet_server_addr() is null as socket, current_setting('port')::int as port,
          current_setting('cluster_name') as cluster, d.oid::int as oid,
          not (r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolreplication or r.rolbypassrls)
            and not has_schema_privilege(current_user,'public','CREATE')
            and not has_schema_privilege(current_user,'drizzle','CREATE')
            and not has_table_privilege(current_user,'public.game_sessions','INSERT,UPDATE,DELETE,TRUNCATE')
            and not has_table_privilege(current_user,'drizzle.__drizzle_migrations','INSERT,UPDATE,DELETE,TRUNCATE')
            as restricted
        from pg_database d cross join pg_roles r where d.datname=current_database() and r.rolname=current_user
      `)
        assert.deepEqual(identity, {
          name: target,
          role,
          session_role: role,
          socket: true,
          port: 5432,
          cluster: grant.cluster,
          oid: grant.databaseOid,
          restricted: true,
        })
        const {
          rows: [journal],
        } = await tx.execute(sql`
        select json_agg(json_build_array(hash,created_at) order by id) as entries
        from drizzle.__drizzle_migrations`)
        assert.deepEqual(journal?.entries, grant.journal, 'Migration journal drift')
        inWindow()
        const result = await importFinal(
          tx,
          source,
          review,
          reviewHash,
          contentHash,
          grant.baselineSha256,
          false,
        )
        inWindow()
        return result
      },
      { isolationLevel: 'serializable' },
    )
    console.log(JSON.stringify({ operation: grant.operation, target, contentHash, receipt }))
  } finally {
    await db.close()
  }
}
void run().catch(() => {
  console.error(
    'STG one-shot worker rejected or rolled back. Inspect authorized diagnostic evidence.',
  )
  process.exitCode = 1
})
