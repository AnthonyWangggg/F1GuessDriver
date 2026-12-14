import { describe, expect, it } from 'vitest'
import { calculateAll, type SnapshotInputs } from '../../scripts/lib/snapshot.js'

const synthetic = (isFinal: boolean): SnapshotInputs => ({
  statsAsOf: '2026-12-06',
  drivers: [
    {
      id: 'driver',
      externalId: 'fixture',
      givenName: 'Test',
      familyName: 'Driver',
      displayNameZh: null,
      nationality: null,
      nationalityCode: 'GBR',
      birthDate: null,
      sourceUrl: null,
    },
  ],
  constructors: [],
  teamAliases: [],
  aliases: [],
  results: [],
  races: [
    {
      id: 'fixture',
      externalId: 'fixture',
      season: 2026,
      round: 1,
      raceDate: '2026-12-06',
      name: 'Fixture',
      circuitExternalId: 'fixture',
      isIndy500: false,
      resultsComplete: true,
      sourceResultCount: 1,
      sourceUrl: 'https://example.invalid',
    },
  ],
  seasons: Array.from({ length: 77 }, (_, i) => ({
    year: 1950 + i,
    calendarComplete: true,
    resultsComplete: true,
    standingsComplete: true,
    isFinal: i < 76 || isFinal,
    standingsRound: 1,
  })),
  standings: [2025, 2026].map((season) => ({
    driverId: 'driver',
    season,
    position: 1,
    positionText: '1',
    points: '25',
    isChampion: true,
    sourceUrl: 'https://example.invalid',
  })),
})

describe('final championship cutoff', () => {
  it('keeps existing same-year exclusion with and without a final season flag', () => {
    expect(calculateAll(synthetic(false))[0]?.championships).toBe(1)
    expect(calculateAll(synthetic(true))[0]?.championships).toBe(1)
  })
  it('includes the final year only when its terminal round is explicitly certified', () => {
    expect(calculateAll(synthetic(true), { year: 2026, round: 1 })[0]?.championships).toBe(2)
    expect(() => calculateAll(synthetic(false), { year: 2026, round: 1 })).toThrow(
      'certified season',
    )
    expect(() => calculateAll(synthetic(true), { year: 2026, round: 2 })).toThrow(
      'certified season',
    )
  })
})
