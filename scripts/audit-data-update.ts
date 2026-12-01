import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { sql } from 'drizzle-orm'
import { JSDOM } from 'jsdom'
import { DRIVER_LOCALIZATIONS, localizedDriverName } from '@f1/shared'
import { asOfDate, main, option, withDatabase } from './lib/runtime.js'

main(async () => {
  const cutoff = asOfDate()
  const output = option('output')
  if (!output) throw new Error('--output requires a private audit report path')

  await withDatabase(async (db) => {
    const report = await db.transaction(
      async (tx) => {
        const { rows: tables } = await tx.execute<{ schema: string; name: string }>(sql`
          select schemaname as schema, tablename as name from pg_tables
          where schemaname in ('public', 'drizzle') order by schemaname, tablename
        `)
        const inventory = []
        for (const { schema, name } of tables) {
          const table = sql`${sql.identifier(schema)}.${sql.identifier(name)}`
          const { rows } = await tx.execute(sql`
            select count(*)::int as count,
              md5(coalesce(string_agg(h, '' order by h), '')) as hash
            from (select md5(to_jsonb(t)::text) as h from ${table} t) fingerprints
          `)
          inventory.push({ schema, name, ...rows[0] })
        }
        const { rows: versions } = await tx.execute(sql`
          select v.version, v.stats_as_of, v.rules_version, v.validation_status,
            count(s.driver_id)::int as drivers,
            count(*) filter (where s.eligible)::int as eligible,
            md5(to_jsonb(v)::text) as metadata_hash,
            md5(coalesce(string_agg(md5(to_jsonb(s)::text), '' order by s.driver_id), '')) as stats_hash,
            (select md5(coalesce(string_agg(md5(to_jsonb(t)::text), '' order by t.driver_id), ''))
              from driver_career_timelines t where t.dataset_version = v.version) as timeline_hash
          from dataset_versions v left join driver_stats s on s.dataset_version = v.version
          group by v.version order by stats_as_of, v.version
        `)
        const { rows: races } = await tx.execute<{
          round: number
          winner_code: string | null
          winner_laps: number | null
          results: number
        }>(sql`
          select r.season, r.round, r.race_date, r.name, r.results_complete,
            r.source_result_count, count(rr.id)::int as results,
            max(rr.raw #>> '{Driver,code}') filter (where rr.credited_win) as winner_code,
            max(rr.laps) filter (where rr.credited_win) as winner_laps
          from races r left join race_results rr on rr.race_id = r.id
          where r.season = extract(year from ${cutoff}::date)
          group by r.id order by r.round
        `)
        const { rows: latest } = await tx.execute(sql`
          select max(race_date) as latest_calendar,
            max(race_date) filter (where results_complete and exists
              (select 1 from race_results rr where rr.race_id = r.id)) as latest_results
          from races r
        `)
        const { rows: standings } = await tx.execute(sql`
          select year, standings_round, standings_complete, results_complete, is_final
          from seasons where year = extract(year from ${cutoff}::date)
        `)
        const { rows: drivers } = await tx.execute<{
          id: string
          english: string
          stored: string | null
          source: string | null
          nationality: string | null
        }>(sql`
          select id, concat_ws(' ', given_name, family_name) as english,
            display_name_zh as stored, source_url as source, nationality_code as nationality
          from drivers order by id
        `)
        const names = drivers.map((driver) => {
          const catalog = DRIVER_LOCALIZATIONS[driver.id]
          const displayed =
            localizedDriverName(driver.id) ?? (driver.stored?.trim() || driver.english)
          return { ...driver, displayed, hasHan: /\p{Script=Han}/u.test(displayed), catalog }
        })
        const { rows: invalidConstraints } = await tx.execute(sql`
          select conrelid::regclass::text as relation, conname
          from pg_constraint where contype = 'f' and not convalidated
            and connamespace = 'public'::regnamespace order by 1, 2
        `)
        return {
          cutoff,
          latest: latest[0],
          standings: standings[0] ?? null,
          inventory,
          versions,
          races,
          names,
          invalidConstraints,
        }
      },
      { accessMode: 'read only', isolationLevel: 'repeatable read' },
    )
    const officialSummary = option('official-summary')
    const classificationChecks = []
    if (officialSummary) {
      const dom = new JSDOM(await readFile(officialSummary, 'utf8'))
      try {
        const [header, ...rounds] = [...dom.window.document.querySelectorAll('table tr')].map(
          (row) => [...row.querySelectorAll('th,td')].map((cell) => cell.textContent?.trim()),
        )
        if (header?.join('|') !== 'Grand Prix|Date|Winner|Team|Laps|Time' || !rounds.length)
          throw new Error('Unexpected F1 season summary')
        for (const [i, row] of rounds.entries()) {
          const race = report.races.find(({ round }) => round === i + 1)
          const code = row[2]?.slice(-3)
          const laps = Number(row[4])
          classificationChecks.push({
            round: i + 1,
            code,
            laps,
            status: !race?.results
              ? 'missing'
              : race.winner_code === code && race.winner_laps === laps
                ? 'match'
                : 'mismatch',
          })
        }
      } finally {
        dom.window.close()
      }
    }
    await mkdir(dirname(output), { recursive: true })
    await writeFile(output, JSON.stringify({ ...report, classificationChecks }, null, 2) + '\n', {
      flag: 'wx',
    })
    console.info(
      JSON.stringify({
        latest: report.latest,
        drivers: report.names.length,
        localized: report.names.filter((driver) => driver.hasHan).length,
        tables: report.inventory.length,
      }),
    )
  })
})
