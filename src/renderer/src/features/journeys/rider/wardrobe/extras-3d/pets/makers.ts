// How each pet is made, by its wardrobe id: for the views, and for the worker that sculpts them.
import { ducks, geese, goose1, pigeon } from './birds'
import { crab } from './crab'
import { croc } from './croc'
import { dog } from './dog'
import { adult, drake, elder, hatchling } from './dragon'
import { drone } from './drone'
import { ghost } from './ghost'
import type { Pet } from './pet'
import { phoenix } from './phoenix'
import { shark } from './shark'
import { ufo } from './ufo'

export const MAKERS = {
  'pet.shark': shark,
  'pet.croc': croc,
  'pet.pigeon': pigeon,
  'pet.dog': dog,
  'pet.crab': crab,
  'pet.goose': goose1,
  'pet.geese': geese,
  'pet.ducks': ducks,
  'pet.drone': drone,
  'pet.ghost': ghost,
  'pet.ufo': ufo,
  'pet.hatchling': hatchling,
  'pet.drake': drake,
  'pet.dragon': adult,
  'pet.elder': elder,
  'pet.phoenix': phoenix,
} satisfies Record<string, () => Pet>
export type PetId = keyof typeof MAKERS
