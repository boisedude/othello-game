/**
 * Opponent move choice for the three characters.
 *
 * Bella (easy): a random legal move.
 * Coop (medium): the engine at a shallow fixed depth, choosing loosely among near-equal moves.
 * Bentley (hard): the full engine on a clock (see engine.ts).
 */

import type { Board, Player, Difficulty } from '@/types/othello.types'
import { getValidMoves } from './othelloRules'
import { searchBoard, type EngineOptions } from './engine'

/** Bentley's clock per move in the worker. */
export const BENTLEY_TIME_MS = 700
/** Hint search on the human's turn. */
export const HINT_TIME_MS = 400

export interface AIMoveOptions {
  /** Overrides the character's clock (the synchronous fallback passes a smaller one). */
  timeMs?: number
}

const COOP: EngineOptions = {
  maxDepth: 3,
  exactEmpties: 8,
  wldEmpties: 8,
  varietyMargin: 20,
}

/**
 * Gets the opponent's move for a difficulty. Throws when `player` has no legal move
 * (the game hook only asks when it does: a side without a move passes in the rules).
 */
export function getAIMove(
  board: Board,
  player: Player,
  difficulty: Difficulty,
  options: AIMoveOptions = {}
): { row: number; col: number } {
  const validMoves = getValidMoves(board, player)
  if (validMoves.length === 0) {
    throw new Error('No valid moves available')
  }

  if (difficulty === 'easy') {
    const move = validMoves[Math.floor(Math.random() * validMoves.length)]
    return { row: move.row, col: move.col }
  }

  const engineOptions: EngineOptions =
    difficulty === 'medium'
      ? { ...COOP, timeMs: options.timeMs ?? 300 }
      : { timeMs: options.timeMs ?? BENTLEY_TIME_MS }
  const result = searchBoard(board, player, engineOptions)
  const legal = result && validMoves.find(m => m.row === result.row && m.col === result.col)
  // The engine agrees with the rules on legal moves; never hand back anything else
  const move = legal ?? validMoves[0]
  return { row: move.row, col: move.col }
}
