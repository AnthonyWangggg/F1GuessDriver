import { z } from 'zod'
export const awardBook = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      condition: z.string(),
      tier: z.string(),
      ap: z.number(),
      title: z.string().nullable(),
      target: z.number(),
      value: z.number(),
      earned: z.string().nullable(),
      fresh: z.boolean(),
    }),
  ),
  pins: z.array(z.string()),
  title: z.string().nullable(),
  newDrivers: z.array(z.object({ id: z.string(), name: z.string() })),
})
export const garage = z.object({
  total: z.number(),
  collected: z.number(),
  rows: z.array(
    z.object({
      name: z.string(),
      nameZh: z.string().nullable(),
      year: z.number().nullable(),
      nationalityCode: z.string().nullable(),
      collected: z.boolean(),
    }),
  ),
})
export const saved = z.object({ ok: z.literal(true) })
