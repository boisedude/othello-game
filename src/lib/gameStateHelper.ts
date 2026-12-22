/**
 * Game State Helper Functions
 * Creates and manages initial game state
 */

import type { GameState, GameMode, Difficulty, Player } from '@/types/othello.types'
import { createInitialBoard, getValidMoves, countDiscs } from './othelloRules'

/**
 * Creates the initial game state
 */
export function createInitialGameState(
  mode: GameMode = 'pvc',
  difficulty: Difficulty = 'medium',
  starter: Player = 1
): GameState {
  const board = createInitialBoard()
  const { black, white } = countDiscs(board)

  return {
    board,
    currentPlayer: starter,
    status: 'playing',
    winner: null,
    mode,
    difficulty,
    moveHistory: [],
    blackCount: black,
    whiteCount: white,
    validMoves: getValidMoves(board, starter),
    undoHistory: [], // Empty undo history for new game
  }
}
