import type { ApprovedConstructorMark } from './constructor-marks'

// Contemporary identifiers, not period-specific liveries or an endorsement.
const sources = {
  porsche: ['Porsche_Wordmark_Logo_Black', 'Porsche AG'],
  red_bull: ['Red_Bull_Racing_logo_ita', 'Unknown'],
  aston_martin: ['Aston_Martin_wordmark', 'Aston Martin'],
  jaguar: ['Jaguar_wordmark_2021', 'Jaguar Land Rover Limited'],
  bmw: ['BMW_Roundel', 'Fred the Oyster'],
  mclaren: ['McLaren_Speedmark', 'Ved havet'],
  mercedes: ['Mercedes-Benz_free_logo', 'Unknown'],
  alpine: ['Alpine_F1_Team_Logo', 'Alpine F1 Team'],
  renault: ['Renault_2021', 'Renault'],
  honda: ['Honda_Logo', 'Honda Motor Co., Ltd.'],
  audi: ['Audi_logo', 'Audi / FireDragonValo'],
  sauber: ['Sauber_F1_Team_logo', 'formula1.com'],
  ferrari: ['Ferrari_wordmark', 'Ferrari'],
  haas: ['Haas_F1_Team_Logo', 'Haas F1 Team'],
  toyota: ['Toyota_carlogo', 'Toyota Motor Corporation'],
  williams: ['Logo_Williams_F1', 'Juanchocarbonero'],
} as const
export const careerMarks: Readonly<Record<string, ApprovedConstructorMark>> = Object.fromEntries(
  Object.entries(sources).map(([key, [file, attribution]]) => {
    const constructorId = 'jolpica:constructor:' + key
    const ext = key === 'williams' || key === 'red_bull' ? '.png' : '.svg'
    const sourceUrl = 'https://commons.wikimedia.org/wiki/File:' + file + ext
    return [
      constructorId,
      {
        constructorId,
        attribution,
        sourceUrl,
        licenseUrl: sourceUrl + '#Licensing',
        license: 'Wikimedia Commons · 来源页标注为公有领域 · 商标归各自权利人所有',
        reviewedAt: '2027-01-01',
        src: '/career-marks/' + key + ext,
      },
    ]
  }),
)
