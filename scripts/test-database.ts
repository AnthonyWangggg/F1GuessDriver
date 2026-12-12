import { execFileSync } from 'node:child_process'
import { main } from './lib/runtime.js'
import { confirmIsolatedTestDatabase } from './lib/test-database-target.js'

// The integration suite creates and drops only its random p1_test_* schema.
main(async () => {
  const connection = await confirmIsolatedTestDatabase(
    process.env.TEST_DATABASE_URL,
    process.env.DATABASE_URL ? [process.env.DATABASE_URL] : [],
  )
  execFileSync(
    process.execPath,
    ['node_modules/vitest/vitest.mjs', 'run', 'tests/historical-data/database.spec.ts'],
    {
      env: { ...process.env, TEST_DATABASE_URL: connection },
      stdio: 'inherit',
    },
  )
})
