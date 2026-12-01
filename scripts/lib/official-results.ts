import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { z } from 'zod'
import { racePage, standingsPage } from './races.js'
import { sourceConstructor } from './model.js'

export async function officialResults(directory: string) {
  const hashes: Record<string, string> = {}
  async function input(filename: string) {
    const body = await readFile(join(directory, filename))
    hashes[filename] = createHash('sha256').update(body).digest('hex')
    return body.toString('utf8')
  }
  async function json(filename: string) {
    return z.record(z.string(), z.unknown()).parse(JSON.parse(await input(filename)))
  }
  async function table(filename: string, columns: string[]) {
    const dom = new JSDOM(await input(filename))
    try {
      const [header, ...rows] = [...dom.window.document.querySelectorAll('table tr')].map((tr) =>
        [...tr.querySelectorAll('th, td')].map((td) =>
          (td.textContent ?? '').replace(/\s+/gu, ' ').trim(),
        ),
      )
      if (
        JSON.stringify(header) !== JSON.stringify(columns) ||
        !rows.length ||
        rows.some((row) => row.length !== columns.length)
      )
        throw new Error(`Unexpected official table shape: ${filename}`)
      return rows
    } finally {
      dom.window.close()
    }
  }
  const calendar = racePage(await json('2026-races.json'))
  const [standing] = standingsPage(await json('2026-driverStandings.json'))
  const constructors = z
    .object({
      MRData: z.object({
        StandingsTable: z.object({
          StandingsLists: z.tuple([
            z.object({
              season: z.literal('2026'),
              round: z.literal('21'),
              ConstructorStandings: z.array(
                z.object({
                  Constructor: sourceConstructor,
                  position: z.string(),
                  points: z.string(),
                }),
              ),
            }),
          ]),
        }),
      }),
    })
    .parse(await json('2026-constructorStandings.json')).MRData.StandingsTable
    .StandingsLists[0].ConstructorStandings
  if (!standing || standing.season !== '2026' || standing.round !== '21')
    throw new Error('Jolpica driver standings do not represent the target round')
  const drivers = standing.DriverStandings
  const officialDrivers = await table('drivers.html', [
    'Pos.',
    'Driver',
    'Nationality',
    'Team',
    'Pts.',
  ])
  const officialTeams = await table('team.html', ['Pos.', 'Team', 'Pts.'])
  const countries = await table('pole-positions.html', ['Grand Prix', 'Winner', 'Time'])
  const officialCode = (name: string) => name.slice(-3)
  if (
    drivers.length !== officialDrivers.length ||
    new Set(drivers.map(({ Driver }) => Driver.code)).size !== drivers.length ||
    officialDrivers.some(
      ([position, name, , , points]) =>
        !drivers.some(
          (entry) =>
            entry.Driver.code === officialCode(name!) &&
            entry.position === position &&
            entry.points === points,
        ),
    ) ||
    constructors.length !== officialTeams.length ||
    officialTeams.some(
      ([position, , points]) =>
        !constructors.some((entry) => entry.position === position && entry.points === points),
    )
  )
    throw new Error('Official and Jolpica standings differ')
  const teamIds: Record<string, string> = {
    Mercedes: 'mercedes',
    Ferrari: 'ferrari',
    'Red Bull Racing': 'red_bull',
    McLaren: 'mclaren',
    'Racing Bulls': 'rb',
    Alpine: 'alpine',
    'Haas F1 Team': 'haas',
    Audi: 'audi',
    Williams: 'williams',
    'Aston Martin': 'aston_martin',
    Cadillac: 'cadillac',
  }
  if (
    officialTeams.some(
      ([position, name]) =>
        !constructors.some(
          (entry) =>
            entry.position === position && entry.Constructor.constructorId === teamIds[name!],
        ),
    )
  )
    throw new Error('Official and Jolpica constructor identities differ')

  const resultColumns = ['Pos.', 'No.', 'Driver', 'Team', 'Laps', 'Time / Retired', 'Pts.']
  const qualifyColumns = ['Pos.', 'No.', 'Driver', 'Team', 'Q1', 'Q2', 'Q3', 'Laps']
  const weekends = []
  for (const [round, slug, country] of [
    [17, 'singapore', 'SingaporeSingapore'],
    [18, 'united-states', 'United States of AmericaUnited States'],
    [19, 'mexico', 'MexicoMexico'],
    [20, 'brazil', 'BrazilBrazil'],
    [21, 'las-vegas', 'United States of AmericaLas Vegas'],
  ] as const) {
    const eventId = 1279 + round
    const race = calendar.find((row) => row.season === 2026 && row.round === round)
    const sourceUrl = `https://www.formula1.com/en/results/2026/races/${eventId}/${slug}/race-result`
    const classification = await table(`${eventId}-official.html`, resultColumns)
    const qualifying = await table(`${eventId}-qualifying.html`, qualifyColumns)
    const grid = await table(`${eventId}-starting-grid.html`, [
      'Pos.',
      'No.',
      'Driver',
      'Team',
      'Time',
    ])
    const fastest = await table(`${eventId}-fastest-laps.html`, [
      'Pos.',
      'No.',
      'Driver',
      'Team',
      'Lap',
      'Time of Day',
      'Time',
      'Avg. Speed',
    ])
    const sprint = round === 17 ? await table(`${eventId}-sprint-results.html`, resultColumns) : []
    const sprintQualifying =
      round === 17 ? await table(`${eventId}-sprint-qualifying.html`, qualifyColumns) : []
    const pole = countries.filter(([label]) => label === `Flag of ${country}`)
    if (
      !race ||
      classification.length !== 22 ||
      qualifying.length !== 22 ||
      grid.length !== 22 ||
      pole.length !== 1 ||
      (round === 17 && (sprint.length !== 22 || sprintQualifying.length !== 22))
    )
      throw new Error(`Incomplete official coverage: round ${round}`)
    const award = drivers.find(({ Driver }) => Driver.code === officialCode(pole[0]![1]!))
    if (!award || !classification.some((row) => officialCode(row[2]!) === award.Driver.code))
      throw new Error(`Awarded pole identity not found: round ${round}`)
    const Results = classification.map(
      ([position, number, name, team, laps, result, points], i) => {
        const driver = drivers.find(({ Driver }) => Driver.code === officialCode(name!))
        const constructor = constructors.find(
          ({ Constructor }) => Constructor.constructorId === teamIds[team!],
        )
        const match = (rows: string[][]) =>
          rows.filter((row) => row[1] === number && row[2] === name && row[3] === team)
        const gridEntry = match(grid)
        const qualifyingEntry = match(qualifying)
        const lap = match(fastest)
        if (
          !driver ||
          !constructor ||
          gridEntry.length !== 1 ||
          qualifyingEntry.length !== 1 ||
          !/^\d+$/.test(laps!) ||
          lap.length > 1 ||
          !/^(\d+|NC|DQ|DSQ)$/.test(position!) ||
          !/^\d+(\.\d+)?$/.test(points!) ||
          (laps === '0' && result !== 'DNS')
        )
          throw new Error(`Unresolved classification: round ${round}, car ${number}`)
        return {
          Driver: driver.Driver,
          Constructor: constructor.Constructor,
          number: number!,
          position: /^\d+$/.test(position!) ? position! : String(i + 1),
          positionText: position!,
          grid: /^\d+$/.test(gridEntry[0]![0]!) ? gridEntry[0]![0]! : '0',
          laps: laps!,
          points: points!,
          status: result === 'DNS' ? 'Did not start' : result === 'DNF' ? 'Retired' : result!,
          official: {
            sourceUrl,
            classification: result,
            qualifying: qualifyingEntry[0],
            fastestLap: lap[0] ?? null,
          },
        }
      },
    )
    if (new Set(Results.map((row) => row.Driver.driverId)).size !== Results.length)
      throw new Error(`Duplicate driver in official results: round ${round}`)
    weekends.push({
      race: { ...race, Results },
      sourceUrl,
      eventId,
      pole: { driverId: award.Driver.driverId, time: pole[0]![2]! },
      sessions: { classification, qualifying, grid, fastest, sprint, sprintQualifying },
    })
  }
  const [vegas] = racePage(await json('2026-21-results.json'))
  const officialVegas = weekends.at(-1)!.race
  if (
    !vegas ||
    vegas.round !== 21 ||
    vegas.date !== officialVegas.date ||
    vegas.Results?.length !== officialVegas.Results.length ||
    officialVegas.Results.some(
      (o) =>
        !vegas.Results?.some(
          (j) =>
            o.Driver.driverId === j.Driver.driverId &&
            o.Constructor.constructorId === j.Constructor.constructorId &&
            o.number === j.number &&
            o.laps === j.laps &&
            o.points === j.points &&
            (/^\d+$/.test(o.positionText)
              ? o.positionText === j.positionText
              : !/^\d+$/.test(j.positionText ?? '')) &&
            (o.status === 'Did not start') === (j.status === 'Did not start'),
        ),
    )
  )
    throw new Error('Las Vegas race classification differs across sources')

  return { weekends, drivers, constructors, hashes }
}
