import { Pool } from '@f1/database'

export function isolatedTestDatabaseUrl(value: string | undefined, applicationUrls: string[]) {
  if (!value) throw new Error('Explicit TEST_DATABASE_URL is required for integration tests')
  const url = new URL(value)
  const name = url.pathname.slice(1)
  if (
    !['postgresql:', 'postgres:'].includes(url.protocol) ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
    !/^f1_restore_test_[a-z0-9_]+$/.test(name) ||
    url.hash ||
    [...url.searchParams.keys()].some((key) => key !== 'sslmode')
  )
    throw new Error('Integration tests require a dedicated loopback f1_restore_test_* database')
  if (
    applicationUrls.some(
      (candidate) => decodeURIComponent(new URL(candidate).pathname) === url.pathname,
    )
  )
    throw new Error('Integration test database must be separate from the application database')
  return { value, name }
}

export async function confirmIsolatedTestDatabase(
  value: string | undefined,
  applicationUrls: string[],
) {
  const target = isolatedTestDatabaseUrl(value, applicationUrls)
  const pool = new Pool({ connectionString: target.value, connectionTimeoutMillis: 5000 })
  try {
    const { rows } = await pool.query<{ name: string; loopback: boolean }>(
      "select current_database() as name, inet_server_addr() <<= ANY (ARRAY['127.0.0.0/8'::inet, '::1'::inet]) as loopback",
    )
    if (rows[0]?.name !== target.name || rows[0]?.loopback !== true)
      throw new Error('PostgreSQL did not confirm the isolated database identity')
  } finally {
    await pool.end()
  }
  return target.value
}
