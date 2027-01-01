import { it, expect } from 'vitest'
import { sql } from 'drizzle-orm'
import { createDatabase } from '@f1/database'
import { careerStateSchema } from '@f1/shared'
import { buildApp } from '../../apps/server/src/app.js'
import { secret } from '../../apps/server/src/identity/crypto.js'

// A dedicated, disposable database prepared by scripts/test-modes-database.ts --prepare-only.
const url = process.env.CAREER_TEST_DATABASE_URL
it.skipIf(!url)(
  'runs a pinned Career Path game as a restricted role, with owner and duplicate protection',
  async () => {
    const adminUrl = new URL(url!)
    if (
      adminUrl.hostname !== '127.0.0.1' ||
      !/^\/f1_modes_test_career_[a-z0-9_]+$/.test(adminUrl.pathname) ||
      adminUrl.search
    )
      throw Error('Dedicated local career fixture required')
    const runtime = new URL(adminUrl)
    runtime.username = 'f1_modes_test_app'
    const admin = createDatabase(adminUrl.href),
      db = createDatabase(runtime.href)
    const app = buildApp({
      database: db.db,
      legacyIdentityFixture: true,
      modesEntryEnabled: true,
      quickV2Enabled: true,
      identityEnabled: true,
      identityEncryptionKey: secret(),
      datasetVersion: 'identity-fixture-v3',
      chooseIndex: () => 0,
    })
    try {
      await admin.db.execute(sql`SELECT * FROM modes_test_safety_marker`)
      await admin.db.execute(sql`
 INSERT INTO seasons(year) VALUES (2000),(2001) ON CONFLICT DO NOTHING;
 INSERT INTO constructors(id,external_id,name) VALUES ('career-a','career-a','Team A'),('career-b','career-b','Team B') ON CONFLICT DO NOTHING;
 INSERT INTO races(id,external_id,season,round,race_date,name,circuit_external_id,is_indy500,source_url)
 SELECT 'fixture-'||i,'fixture-'||i,CASE WHEN i<16 THEN 2000 ELSE 2001 END,i,'2000-01-01','Synthetic','fixture',false,'fixture' FROM generate_series(1,30) i ON CONFLICT DO NOTHING;
 INSERT INTO race_results(id,race_id,driver_id,constructor_id,started,issues,raw)
 SELECT 'start-'||i,'fixture-'||i,'jolpica:driver:identity_alpha',CASE WHEN i<16 THEN 'career-a' ELSE 'career-b' END,true,'[]','{}' FROM generate_series(1,30) i ON CONFLICT DO NOTHING;
 UPDATE driver_stats SET last_start_year=2001, constructor_ids=ARRAY['career-a','career-b']
 WHERE driver_id='jolpica:driver:identity_alpha' AND dataset_version='identity-fixture-v3';
 UPDATE driver_career_timelines SET stages=(SELECT jsonb_agg(s) FROM
 (SELECT constructor_id AS "constructorId",jsonb_agg(id) AS "resultIds" FROM race_results WHERE driver_id='jolpica:driver:identity_alpha' GROUP BY constructor_id) s)
 WHERE driver_id='jolpica:driver:identity_alpha' AND dataset_version='identity-fixture-v3';
 `)
      async function visitor() {
        const session = await app.inject({
          method: 'GET',
          url: '/api/v3/modes/session',
          headers: { origin: 'http://localhost:5173' },
        })
        expect(session.statusCode, session.body).toBe(200)
        return {
          cookie: session.cookies.map((c) => c.name + '=' + c.value).join('; '),
          origin: 'http://localhost:5173',
          'x-f1-mode-contract': 'quick-v2',
          'x-f1-csrf': String(session.json().csrfToken),
        }
      }
      const headers = await visitor(),
        path = '/api/v3/quick/career'
      const created = await app.inject({
        method: 'POST',
        url: path,
        headers,
        payload: { difficulty: 'normal' },
      })
      expect(created.statusCode, created.body).toBe(200)
      const game = careerStateSchema.parse(created.json()),
        urlGame = path + '/' + game.id
      expect(game.answer).toBeUndefined()
      expect(game.stages).toHaveLength(2)
      expect(game.stages[0]?.years).toBeUndefined()
      expect(
        (await app.inject({ method: 'GET', url: urlGame, headers: await visitor() })).statusCode,
      ).toBe(404)
      const guess = (key: string) =>
        app.inject({
          method: 'POST',
          url: urlGame + '/guess',
          headers,
          payload: { driverId: 'jolpica:driver:identity_' + key },
        })
      expect(
        (await Promise.all([guess('beta'), guess('beta')])).map((r) => r.statusCode).sort(),
      ).toEqual([200, 409])
      const restored = await app.inject({ method: 'GET', url: urlGame, headers })
      expect(restored.json().hints).toHaveLength(1)
      expect(restored.json().guesses).toHaveLength(1)
      expect((await guess('alpha')).json()).toMatchObject({
        status: 'won',
        answer: { id: 'jolpica:driver:identity_alpha' },
      })
      expect((await guess('gamma')).statusCode).toBe(409)
    } finally {
      await app.close()
      await db.close()
      await admin.close()
    }
  },
  30000,
)
