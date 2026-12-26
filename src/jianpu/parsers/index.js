/**
 * Decoupled mode-specific Jianpu parsers registry.
 *
 * Each display mode (`regular`, `big`, `projection`) has its own standalone parser
 * with zero cross-coupling so rules in one mode can evolve independently.
 */

import { parseRegularScore } from './regularParser.js'
import { parseBigScore } from './bigParser.js'
import { parseProjectionScore } from './projectionParser.js'

export { parseRegularScore } from './regularParser.js'
export { parseBigScore } from './bigParser.js'
export { parseProjectionScore } from './projectionParser.js'

export const SCORE_PARSERS = Object.freeze({
  regular: parseRegularScore,
  big: parseBigScore,
  projection: parseProjectionScore,
})

/**
 * Return the dedicated parser function for a given mode.
 * @param {'regular'|'big'|'projection'} mode
 * @returns {(dslText: string, options?: { id?: number|string }) => object}
 */
export function getScoreParser(mode) {
  return SCORE_PARSERS[mode] || parseRegularScore
}

/**
 * Parse a Jianpu DSL string using the dedicated parser for `mode`.
 * @param {'regular'|'big'|'projection'} mode
 * @param {string} dslText
 * @param {{ id?: number|string }} [options]
 * @returns {object} ScoreIR
 */
export function parseScoreByMode(mode, dslText, options = {}) {
  const parser = getScoreParser(mode)
  return parser(dslText, options)
}
