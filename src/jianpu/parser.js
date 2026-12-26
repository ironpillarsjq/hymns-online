/**
 * Thin compatibility entry for Jianpu DSL parsing.
 *
 * The three display modes are completely decoupled into independent parsers:
 * - Regular (常规):    ./parsers/regularParser.js    -> parseRegularScore
 * - Big (大字):        ./parsers/bigParser.js        -> parseBigScore
 * - Projection (投影): ./parsers/projectionParser.js -> parseProjectionScore
 */

import {
  parseRegularScore,
  parseBigScore,
  parseProjectionScore,
  SCORE_PARSERS,
  getScoreParser,
  parseScoreByMode,
} from './parsers/index.js'

export {
  parseRegularScore,
  parseBigScore,
  parseProjectionScore,
  SCORE_PARSERS,
  getScoreParser,
  parseScoreByMode,
}

/**
 * Parse a Jianpu DSL string by dispatching to the mode-specific parser.
 * Defaults to `'regular'` when `options.mode` is omitted.
 * @param {string} dslText
 * @param {{ id?: number|string, mode?: 'regular'|'big'|'projection' }} [options]
 * @returns {object} ScoreIR
 */
export function parseScore(dslText, options = {}) {
  const mode = options?.mode || 'regular'
  return parseScoreByMode(mode, dslText, options)
}
