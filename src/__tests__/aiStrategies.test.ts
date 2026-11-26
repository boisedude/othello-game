// Character move choice: every opponent returns legal moves

import { getAIMove } from '@/lib/aiStrategies'
import { clearTables } from '@/lib/engine'
import {
  createInitialBoard,
  createEmptyBoard,
  executeMove,
  getValidMoves,
  getOpponent,
  isValidMove,
} from '@/lib/othelloRules'
import type { Board, Difficulty, Player } from '@/types/othello.types'

function midgame(seed: number, plies: number): { board: Board; player: Player } {
  let s = seed
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647
  let board = createInitialBoard()
  let player: Player = 1
  for (let i = 0; i < plies; i++) {
    let moves = getValidMoves(board, player)
    if (moves.length === 0) {
      player = getOpponent(player)
      moves = getValidMoves(board, player)
      if (moves.length === 0) break
    }
    const m = moves[Math.floor(rand() * moves.length)]
    board = executeMove(board, m.row, m.col, player)
    player = getOpponent(player)
  }
  if (getValidMoves(board, player).length === 0) player = getOpponent(player)
  return { board, player }
}

beforeEach(() => clearTables())

describe('getAIMove', () => {
  const levels: Difficulty[] = ['easy', 'medium', 'hard']

  it.each(levels)('%s returns legal moves for both colours through a game', difficulty => {
    for (let k = 0; k < 8; k++) {
      const { board, player } = midgame(k + 1, 6 * k + 2)
      if (getValidMoves(board, player).length === 0) continue
      const move = getAIMove(board, player, difficulty, { timeMs: 20 })
      expect(isValidMove(board, move.row, move.col, player)).toBe(true)
    }
  })

  it('throws when the side has no move (the hook never asks then)', () => {
    const board = createEmptyBoard()
    board[0][0] = 2
    for (const d of levels) expect(() => getAIMove(board, 1, d)).toThrow('No valid moves available')
  })

  it('takes the only legal move', () => {
    const board = createEmptyBoard()
    board[3][3] = 2
    board[3][4] = 1
    for (const d of levels) expect(getAIMove(board, 1, d, { timeMs: 20 })).toEqual({ row: 3, col: 2 })
  })

  it('Bella picks at random', () => {
    const board = createInitialBoard()
    const seen = new Set<string>()
    for (let i = 0; i < 40; i++) {
      const m = getAIMove(board, 1, 'easy')
      seen.add(`${m.row},${m.col}`)
    }
    expect(seen.size).toBeGreaterThan(1)
  })

  it('Coop and Bentley take a free corner that wins outright', () => {
    // Black to move; a1 captures the whole diagonal
    const board = createEmptyBoard()
    for (let i = 1; i < 7; i++) board[i][i] = 2
    board[7][7] = 1
    for (const d of ['medium', 'hard'] as const) {
      expect(getAIMove(board, 1, d, { timeMs: 50 })).toEqual({ row: 0, col: 0 })
    }
  })
})
