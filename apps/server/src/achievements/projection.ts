import { sql } from 'drizzle-orm'
import type { IdentityTx } from '../identity/access.js'
import { awards } from './catalog.js'
import { replay, type Event } from './engine.js'

// One statement gives all modes the same snapshot after the principal lock.
export async function project(tx: IdentityTx, id: string, preview = false) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${id}, 731))`)
  const rows = (
    await tx.execute<Event>(sql`
 with series as (
 select s.*,p.slot from bo3_series s join bo3_players p on p.series_id=s.id
 where p.principal_id=${id} and s.status='finished'
 and exists(select 1 from bo3_participation(s.id) where events>0)
 ), facts(source,ref,stamp,difficulty,version,day,expiry,status,limitn,hit,attempt,button,result,balance,ordinal) as (
 select 'quick',s.id,s.ended_at,s.difficulty,s.dataset_version,null::int,null::timestamptz,s.status,s.max_attempts,g.driver_id,g.attempt_number,b.attempt_number,null::jsonb,0,0
 from game_sessions s
 left join game_guesses g on g.game_id=s.id and g.is_correct and g.driver_id=s.answer_driver_id and s.status='won'
 left join game_guesses b on b.game_id=s.id and b.driver_id='jolpica:driver:button'
 where s.principal_id=${id} and s.mode_contract='quick-v2' and s.ended_at is not null and s.status in ('won','lost','revealed')
 union all
 select 'daily',e.id,coalesce(e.completed_at,c.submit_before),c.difficulty,c.dataset_version,c.challenge_date-date '1970-01-01',c.submit_before,e.status,c.max_attempts,g.driver_id,g.attempt_number,b.attempt_number,null,0,0
 from daily_v2_entries e join daily_v2_challenges c on c.id=e.challenge_id
 left join daily_v2_guesses g on g.entry_id=e.id and g.is_correct and g.driver_id=c.answer_driver_id and e.status='won'
 left join daily_v2_guesses b on b.entry_id=e.id and b.driver_id='jolpica:driver:button'
 where e.principal_id=${id} and (e.completed_at is not null or (e.attempts_used>0 and c.submit_before<=now()))
 union all
 select 'round',s.id,s.ended_at,s.difficulty,s.dataset_version,null,null,r.status,8,g.driver_id,g.attempt_number,b.attempt_number,null,0,r.round_number
 from series s join bo3_rounds r on r.series_id=s.id and r.status='revealed'
 join bo3_guesses g on g.round_id=r.id and g.principal_id=${id} and g.is_correct and g.driver_id=r.answer_driver_id
 left join bo3_guesses b on b.round_id=r.id and b.principal_id=g.principal_id and b.driver_id='jolpica:driver:button'
 union all
 select 'series',s.id,s.ended_at,s.difficulty,s.dataset_version,null,null,s.status,0,null,0,null,
 jsonb_build_object('won',s.winner_slot=s.slot,'mine',case s.slot when 0 then s.wins0 else s.wins1 end,
 'other',case s.slot when 1 then s.wins0 else s.wins1 end,'round',s.round_number,
 'natural',not exists(select from bo3_rounds where series_id=s.id and reason in ('disconnect','surrender')),
 'behind',(select winner_slot<>s.slot from bo3_rounds where series_id=s.id and winner_slot is not null order by round_number limit 1)),0,8
 from series s
 union all
 select 'points',l.source_id,l.created_at,null,null,null,c.submit_before,null,0,null,0,null,null,l.balance_after,0 from points_ledger l left join daily_v2_entries e on e.id=l.daily_entry_id left join daily_v2_challenges c on c.id=e.challenge_id where l.principal_id=${id}
 )
 select f.*,to_char(stamp at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at,
 to_char(expiry at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as deadline,
 d.championships,d.wins,d.race_starts,d.debut_year,i.driver_id is not null as indy
 from facts f left join driver_stats d on d.driver_id=f.hit and d.dataset_version=f.version
 left join achievement_indy i on i.driver_id=f.hit and i.dataset_version=f.version
 order by stamp,ref,ordinal`)
  ).rows
  const state = replay(rows)
  if (preview) return state
  const unlocks = awards.flatMap((a) => {
    const e = state.earned.get(a.id)
    return e ? [sql`(${id},${a.id},${e.at},${e.visible},${a.ap})`] : []
  })
  if (unlocks.length)
    await tx.execute(
      sql`insert into achievement_unlocks(principal_id,badge,earned,public_after,ap) values ${sql.join(unlocks, sql`,`)} on conflict do nothing`,
    )
  const cars = Array.from(
    state.drivers,
    ([driver, e]) => sql`(${id},${driver},${e.version},${e.at})`,
  )
  if (cars.length)
    await tx.execute(
      sql`insert into driver_collection(principal_id,driver_id,dataset_version,earned) values ${sql.join(cars, sql`,`)} on conflict do nothing`,
    )
  return state
}
