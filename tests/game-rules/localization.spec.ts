import { describe, it, expect } from 'vitest'
import {
  DRIVER_LOCALIZATIONS,
  CONSTRUCTOR_LOCALIZATIONS,
  normalizeDisplaySearch,
  localizedDriverMatches,
  localizedDriverName,
  localizedConstructorName,
} from '../../packages/shared/src/localization.js'
import { publicDriver } from '../../apps/server/src/services/games.js'

describe('display localization, isolated from historical rules', () => {
  it('preserves stable identities, provenance and explicit uncertainty', () => {
    expect(Object.keys(DRIVER_LOCALIZATIONS)).toHaveLength(882)
    expect(Object.keys(CONSTRUCTOR_LOCALIZATIONS)).toHaveLength(139)
    for (const [id, entry] of Object.entries(DRIVER_LOCALIZATIONS)) {
      expect(id).toMatch(/^jolpica:driver:/)
      expect(entry.name).toMatch(/\p{Script=Han}/u)
      expect(entry.source).toMatch(/^(https:\/\/|user:)/)
      expect(['community', 'owner-reviewed', 'source-attested', 'transliteration']).toContain(
        entry.status,
      )
    }
    expect(localizedDriverName('unknown')).toBeNull()
    expect(localizedConstructorName('unknown', 'English Fallback')).toBe('English Fallback')
  })
  it('handles punctuation, fullwidth input, accents and Chinese name separators', () => {
    expect(normalizeDisplaySearch(' Ｍａｘ—Vérstappen ')).toBe('maxverstappen')
    expect(normalizeDisplaySearch('刘易斯・汉密尔顿')).toBe('刘易斯汉密尔顿')
    expect(localizedDriverMatches(' 麦克斯 维斯塔潘 ')).toContain('jolpica:driver:max_verstappen')
    expect(localizedDriverMatches('瓦尔特里·博塔斯')).toContain('jolpica:driver:bottas')
    expect(localizedDriverMatches('塞纳')).toContain('jolpica:driver:senna')
    expect(localizedDriverMatches('冼拿')).toContain('jolpica:driver:senna')
    expect(localizedDriverMatches('舒马赫')).toEqual(
      expect.arrayContaining([
        'jolpica:driver:michael_schumacher',
        'jolpica:driver:ralf_schumacher',
      ]),
    )
    expect(localizedDriverMatches('   ')).toEqual([])
    expect(localizedDriverMatches('汉'.repeat(101))).toEqual([])
  })
  it('does not alias constructor succession to a shared ID', () => {
    expect(localizedConstructorName('jolpica:constructor:ferrari', 'Ferrari')).toBe('法拉利')
    expect(localizedConstructorName('jolpica:constructor:force_india', 'Force India')).not.toBe(
      '阿斯顿·马丁',
    )
    expect(DRIVER_LOCALIZATIONS['jolpica:driver:hamilton']?.name).toBe('刘易斯·汉密尔顿')
  })
  it('presents one name while keeping historical searches tied to the same driver', () => {
    expect(localizedDriverName('jolpica:driver:pietsch')).toBe('保罗·皮奇')
    expect(localizedDriverMatches('保羅·皮希')).toEqual(['jolpica:driver:pietsch'])
    expect(localizedDriverName('jolpica:driver:rodriguez')).toBe('佩德罗·罗德里格斯')
    expect(localizedDriverMatches('佩德羅··羅德里格斯 (賽車手)')).toEqual([
      'jolpica:driver:rodriguez',
    ])
    expect(localizedDriverMatches('里卡多·羅德里格斯')).toEqual([
      'jolpica:driver:ricardo_rodriguez',
    ])
  })
  it('indexes Japanese native spellings and their simplified display names', () => {
    expect(localizedDriverName('jolpica:driver:ryo_hirakawa')).toBe('平川亮')
    expect(localizedDriverMatches('岩佐步梦')).toEqual(['jolpica:driver:ayumu_iwasa'])
    expect(localizedDriverMatches('岩佐歩夢')).toEqual(['jolpica:driver:ayumu_iwasa'])
    expect(localizedDriverMatches('拉斐尔·卡马拉')).toEqual(['jolpica:driver:rafael_camara'])
  })
  it('indexes project transliterations while retaining exact source IDs and provenance', () => {
    expect(localizedDriverMatches('雷德曼')).toEqual(['jolpica:driver:redman'])
    expect(DRIVER_LOCALIZATIONS['jolpica:driver:Cannoc']).toMatchObject({
      name: '约翰·坎农',
      status: 'transliteration',
      identity: 'jolpica:driver:Cannoc',
    })
  })
  it('indexes corrected driver identities and keeps rejected team labels out of search', () => {
    for (const [id, name] of [
      ['ader', '沃尔特·阿德尔'],
      ['alliot', '菲利普·阿利奥'],
      ['bailey', '朱利安·贝利'],
      ['biondetti', '克莱门特·比翁代蒂'],
      ['brooks', '托尼·布鲁克斯'],
      ['claes', '约翰尼·克拉斯'],
      ['eaton', '乔治·伊顿'],
      ['faulkner', '沃尔特·福克纳'],
      ['gardner', '弗兰克·加德纳'],
      ['hayje', '博伊·海耶'],
      ['marimon', '奥诺弗雷·马里蒙'],
      ['penske', '罗杰·潘世奇'],
      ['trevor_taylor', '特雷弗·泰勒'],
    ] as const) {
      expect(localizedDriverName(`jolpica:driver:${id}`)).toBe(name)
      expect(localizedDriverMatches(name)).toEqual([`jolpica:driver:${id}`])
    }
    expect(localizedDriverMatches('比利时车队')).not.toContain('jolpica:driver:claes')
    expect(localizedDriverMatches('彭斯克车队')).not.toContain('jolpica:driver:penske')
  })
  it('displays Boy Hayje and retains the legacy full-name search without conflating Brett Lunger', () => {
    const id = 'jolpica:driver:hayje'
    const original = {
      id,
      externalId: 'hayje',
      givenName: 'Boy',
      familyName: 'Lunger',
      displayNameZh: null,
    }
    expect(publicDriver(original)).toEqual({
      ...original,
      familyName: 'Hayje',
      displayNameZh: '博伊·海耶',
    })
    expect(original.familyName).toBe('Lunger')
    expect(localizedDriverMatches('Boy Hayje')).toEqual([id])
    expect(localizedDriverMatches('Boy Lunger')).toEqual([id])
    expect(localizedDriverMatches('Brett Lunger')).not.toContain(id)
  })
  it('uses reviewed spellings while preserving identity-safe regional aliases and family distinctions', () => {
    expect(localizedDriverName('jolpica:driver:antonelli')).toBe('基米·安东内利')
    expect(localizedDriverName('jolpica:driver:vettel')).toBe('塞巴斯蒂安·维特尔')
    expect(localizedDriverMatches('赛巴斯蒂安·维泰尔')).toContain('jolpica:driver:vettel')
    expect(localizedDriverMatches('约斯·维斯塔潘')).toContain('jolpica:driver:verstappen')
    expect(localizedDriverMatches('约斯·维斯塔潘')).not.toContain('jolpica:driver:max_verstappen')
    expect(localizedDriverMatches('麦克斯·维斯塔潘')).not.toContain('jolpica:driver:verstappen')
  })
})
