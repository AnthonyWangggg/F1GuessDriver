import { z } from 'zod'
import { difficultySchema, publicDriverSchema } from './game.js'

export const careerLimits = { beginner: 6, normal: 5, historical: 5 } as const
export const pathStageSchema = z
  .object({
    constructorId: z.string(),
    name: z.string(),
    years: z.array(z.number().int()).optional(),
    starts: z.number().int().positive().optional(),
  })
  .strict()
export const careerHintSchema = z
  .object({
    key: z.enum([
      'nationality',
      'titles',
      'wins',
      'initials',
      'surname',
      'decades',
      'titlesWins',
      'letter',
      'starts',
      'podiumsWins',
      'years',
    ]),
    value: z.string(),
  })
  .strict()
export const careerStateSchema = z
  .object({
    id: z.uuid(),
    datasetVersion: z.string(),
    difficulty: difficultySchema,
    status: z.enum(['playing', 'won', 'lost', 'revealed']),
    stages: z.array(pathStageSchema).min(1),
    hints: z.array(careerHintSchema),
    guesses: z.array(z.object({ driver: publicDriverSchema, stages: z.array(pathStageSchema) })),
    answer: publicDriverSchema.optional(),
  })
  .strict()
export type CareerStage = z.infer<typeof pathStageSchema>
export type CareerHint = z.infer<typeof careerHintSchema>
export type CareerState = z.infer<typeof careerStateSchema>
