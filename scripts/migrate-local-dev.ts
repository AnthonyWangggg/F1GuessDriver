import { readFile, writeFile } from 'node:fs/promises'
import { Pool } from '@f1/database'
import { z } from 'zod'
import { catalogDigest, migrationBundle } from './lib/first-upgrade.js'
import { databaseUrl, main, option } from './lib/runtime.js'

const connect = (pool: Pool) => pool.connect()
type Client = Awaited<ReturnType<typeof connect>>

const schema = z.object({
  catalog: z.string().length(64),
  journal: z.number().int(),
  tables: z.record(z.string(), z.object({ count: z.number().int(), hash: z.string() })),
})
const receipt = z.object({
  bundle: z.string().length(64),
  before: schema,
  after: schema,
})
const folder = 'packages/database/migrations'
const originalJournals = 7

async function capture(client: Client, bundle: Awaited<ReturnType<typeof migrationBundle>>) {
  const { rows: inventory } = await client.query<{ name: string }>(`
    SELECT tablename AS name FROM pg_tables WHERE schemaname='public'
    ORDER BY tablename COLLATE "C"
  `)
  const exists = (await client.query("SELECT to_regclass('drizzle.__drizzle_migrations') AS name"))
    .rows[0]?.name
  const journal = exists
    ? (await client.query('SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id'))
        .rows
    : []
  if (
    journal.length > bundle.migrations.length ||
    journal.some(
      (row, index) =>
        row.hash !== bundle.migrations[index]?.hash ||
        String(row.created_at) !== String(bundle.migrations[index]?.when),
    )
  )
    throw new Error('Migration journal differs from the checked-in SQL prefix')
  const tables: z.infer<typeof schema>['tables'] = {}
  for (const { name } of inventory) {
    if (!/^[a-z][a-z_0-9]*$/u.test(name)) throw new Error('Unexpected SQL identifier')
    const projection =
      name === 'game_sessions'
        ? "to_jsonb(t) - ARRAY['mode_contract','principal_id','revision']"
        : 'to_jsonb(t)'
    tables[name] = (
      await client.query<{ count: number; hash: string }>(`
      SELECT count(*)::int AS count, md5(coalesce(string_agg(h,'' ORDER BY h),'')) AS hash
      FROM (SELECT md5((${projection})::text) AS h FROM public."${name}" t) rows
    `)
    ).rows[0]!
  }
  return { catalog: await catalogDigest(client), journal: journal.length, tables }
}

function equal(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right)
}

main(async () => {
  const mode = option('mode')
  const output = option('output')
  const url = new URL(databaseUrl())
  const dev =
    url.hostname === 'localhost' && url.port === '5432' && url.pathname === '/f1_driver_guess'
  const rehearsal =
    url.hostname === '127.0.0.1' &&
    url.port === '55526' &&
    /^\/f1_restore_test_stage2_(current|previous|reference)_cn$/.test(url.pathname)
  if (
    !output ||
    url.search ||
    url.hash ||
    !(
      (mode === 'inspect' && (dev || rehearsal)) ||
      (mode === 'rehearse' && rehearsal && url.pathname.endsWith('_current_cn')) ||
      (mode === 'apply' && dev)
    )
  )
    throw new Error('Expected an explicit approved local DEV or stage 2 rehearsal target')

  const bundle = await migrationBundle(folder)
  const planPath = option('receipt')
  if (mode !== 'inspect' && !planPath)
    throw new Error('Migration needs the reference or rehearsal receipt')
  const plan = planPath ? (JSON.parse(await readFile(planPath, 'utf8')) as unknown) : null
  const pool = new Pool({ connectionString: url.toString(), connectionTimeoutMillis: 5000 })
  try {
    const client = await connect(pool)
    try {
      await client.query(
        mode === 'inspect' ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN',
      )
      await client.query(
        "SET LOCAL search_path=public,pg_catalog; SET LOCAL TIME ZONE 'UTC'; SET LOCAL lock_timeout='2500ms'; SET LOCAL statement_timeout='30000ms'",
      )
      if (mode !== 'inspect') {
        const target = (
          await client.query(`
          SELECT current_database() AS name, inet_server_port() AS port, host(inet_server_addr()) AS host,
            pg_try_advisory_xact_lock(19501960) AS locked
        `)
        ).rows[0]
        if (
          !target?.locked ||
          target.name !== url.pathname.slice(1) ||
          target.port !== Number(url.port) ||
          !['127.0.0.1', '::1'].includes(target.host)
        )
          throw new Error('Local target verification failed or another data job is active')
        const { rows: locked } = await client.query<{ namespace: string; name: string }>(`
          SELECT schemaname AS namespace, tablename AS name FROM pg_tables
          WHERE schemaname IN ('public','drizzle') ORDER BY 1,2
        `)
        for (const { namespace, name } of locked) {
          if (!/^[a-z_][a-z_0-9]*$/u.test(name)) throw new Error('Unexpected SQL identifier')
          await client.query(`LOCK TABLE ${namespace}."${name}" IN SHARE ROW EXCLUSIVE MODE`)
        }
      }
      const before = await capture(client, bundle)
      if (mode === 'inspect') {
        await writeFile(output, JSON.stringify(before, null, 2) + '\n', { flag: 'wx' })
        await client.query('COMMIT')
        console.info(
          JSON.stringify({ journal: before.journal, tables: Object.keys(before.tables).length }),
        )
        return
      }
      if (
        before.journal !== originalJournals ||
        before.tables.game_sessions?.count !== 828 ||
        before.tables.game_guesses?.count !== 1246
      )
        throw new Error(
          'Original DEV journal or protected game counts changed, take a new backup and rehearse',
        )
      const expected = mode === 'apply' ? receipt.parse(plan) : null
      if (expected && (expected.bundle !== bundle.journalSha || !equal(expected.before, before)))
        throw new Error('DEV differs from the rehearsed migration input')
      const targetSchema = expected?.after ?? schema.parse(plan)
      if (targetSchema.journal !== bundle.migrations.length)
        throw new Error('Incomplete 3.0 reference catalog')
      for (const migration of bundle.migrations.slice(before.journal)) {
        for (const statement of migration.statements) await client.query(statement)
        await client.query(
          'INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES($1,$2)',
          [migration.hash, migration.when],
        )
      }
      const after = await capture(client, bundle)
      const { rows: business } = await client.query(`
        SELECT count(*)::int AS incompatible FROM public.game_sessions
        WHERE mode_contract <> 'legacy' OR principal_id IS NOT NULL OR revision <> 1
      `)
      if (
        business[0]?.incompatible !== 0 ||
        after.catalog !== targetSchema.catalog ||
        after.journal !== targetSchema.journal ||
        Object.entries(before.tables).some(
          ([table, value]) => !equal(after.tables[table], value),
        ) ||
        Object.entries(after.tables).some(
          ([table, value]) => !before.tables[table] && value.count !== 0,
        ) ||
        (expected && !equal(expected.after, after))
      )
        throw new Error(
          'Migrated catalog, protected contents or legacy semantics differ; transaction rolled back',
        )
      const result = { bundle: bundle.journalSha, before, after }
      await client.query('COMMIT')
      await writeFile(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' })
      console.info(
        JSON.stringify({
          status: 'PASS',
          mode,
          applied: after.journal - before.journal,
          tablesBefore: Object.keys(before.tables).length,
          tablesAfter: Object.keys(after.tables).length,
          catalog: after.catalog,
        }),
      )
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined)
      throw error
    } finally {
      client.release()
    }
  } finally {
    await pool.end()
  }
})
