import { Converter as toTraditional } from 'opencc-js/cn2t'
import { Converter as toSimplified } from 'opencc-js/t2cn'

export const traditional = toTraditional({ from: 'cn', to: 'twp' })
export const simplified = toSimplified({ from: 'tw', to: 'cn' })
