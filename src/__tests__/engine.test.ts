// Engine tests: agreement with the rules module, exact endgame play, forced moves, fuzz

import {
  searchBoard,
  toBitboards,
  legalMoves,
  flipsFor,
  clearTables,
  evaluate,
} from '@/lib/engine'
import {
  createInitialBoard,
  getValidMoves,
  executeMove,
  countDiscs,
  getOpponent,
} from '@/lib/othelloRules'
import type { Board, Player } from '@/types/othello.types'

function rng(seed: number) {
  let s = seed
  return () => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff
    return s / 0x80000000
  }
}

/** A position after `plies` random moves (passes handled), or null if the game ended. */
function randomPosition(rand: () => number, plies: number): { board: Board; player: Player } | null {
  let board = createInitialBoard()
  let player: Player = 1
  for (let i = 0; i < plies; i++) {
    let moves = getValidMoves(board, player)
    if (moves.length === 0) {
      player = getOpponent(player)
      moves = getValidMoves(board, player)
      if (moves.length === 0) return null
    }
    const m = moves[Math.floor(rand() * moves.length)]
    board = executeMove(board, m.row, m.col, player)
    player = getOpponent(player)
  }
  if (getValidMoves(board, player).length === 0) {
    player = getOpponent(player)
    if (getValidMoves(board, player).length === 0) return null
  }
  return { board, player }
}

function parse(rows: string[]): Board {
  return rows.map(r => [...r].map(ch => (ch === 'B' ? 1 : ch === 'W' ? 2 : null)))
}

/** Plain negamax over the rules module: final disc difference for `player`, best play. */
function bruteForce(board: Board, player: Player, passed = false): number {
  const moves = getValidMoves(board, player)
  if (moves.length === 0) {
    if (passed) {
      const { black, white } = countDiscs(board)
      return player === 1 ? black - white : white - black
    }
    return -bruteForce(board, getOpponent(player), true)
  }
  let best = -Infinity
  for (const m of moves) {
    const v = -bruteForce(executeMove(board, m.row, m.col, player), getOpponent(player))
    if (v > best) best = v
  }
  return best
}

beforeEach(() => clearTables())

describe('move generation agrees with the rules', () => {
  it('legal moves and flips match on random positions from many games', () => {
    const rand = rng(7)
    let positions = 0
    for (let g = 0; g < 60; g++) {
      let board = createInitialBoard()
      let player: Player = 1
      for (let ply = 0; ply < 70; ply++) {
        const expected = getValidMoves(board, player)
        const [a, b, c, d] = toBitboards(board, player)
        expect(legalMoves(a, b, c, d)).toEqual(
          expected.map(m => m.row * 8 + m.col).sort((x, y) => x - y)
        )
        for (const m of expected) {
          expect(flipsFor(m.row * 8 + m.col, a, b, c, d)).toEqual(
            m.flippedPositions.map(p => p.row * 8 + p.col).sort((x, y) => x - y)
          )
        }
        positions++
        if (expected.length === 0) {
          if (getValidMoves(board, getOpponent(player)).length === 0) break
          player = getOpponent(player)
          continue
        }
        const m = expected[Math.floor(rand() * expected.length)]
        board = executeMove(board, m.row, m.col, player)
        player = getOpponent(player)
      }
    }
    expect(positions).toBeGreaterThan(3000)
  })
})

describe('endgame solver', () => {
  it('matches a brute-force search on random positions with few empties', () => {
    const rand = rng(11)
    let checked = 0
    while (checked < 25) {
      const pos = randomPosition(rand, 53)
      if (!pos) continue
      const res = searchBoard(pos.board, pos.player, { timeMs: Infinity, maxDepth: 1 })!
      expect(res.solved).toBe('exact')
      expect(res.discDiff).toBe(bruteForce(pos.board, pos.player))
      // The move it plays achieves that score
      const after = executeMove(pos.board, res.row, res.col, pos.player)
      expect(-bruteForce(after, getOpponent(pos.player))).toBe(res.discDiff)
      checked++
    }
  })

  // Each position has exactly one move that does not lose (checked by the exact solver)
  const forced: Array<{ rows: string[]; player: Player; best: [number, number] }> = [
    {
      rows: ['WBBBB...', 'BWBBBB..', 'BBWWWWW.', 'BWBBWWWW', 'BBWBWBWW', 'BWBBBWWW', 'BBBBW.W.', '..BB.W.B'],
      player: 1,
      best: [7, 4],
    },
    {
      rows: ['BWW..W..', '.WWWW.W.', 'WWWWBBBW', 'WWWWWBBB', 'WWBWWWB.', 'WWWWWW.B', 'WWWWWWW.', 'WBBBB.B.'],
      player: 1,
      best: [7, 5],
    },
    {
      rows: ['..BBBWW.', 'BBBBWWBB', 'WBWWBWBB', '..BWWWWB', '..WWBWBB', '.WWBWBWB', '..WWWWWW', '.BWWWW.W'],
      player: 1,
      best: [0, 7],
    },
    {
      rows: ['.W.WWWB.', '.WWWWB..', '.WBBBBBW', 'WWWBWWB.', 'WWWBWWB.', 'WWWWWWW.', 'BWWWWBWW', 'WW.BW.BW'],
      player: 1,
      best: [7, 2],
    },
    {
      rows: ['WWWWWWWW', '.WWWWWBW', 'WWBWBWWB', 'WWBWBWWB', 'WBWBWWB.', 'WWBBBBBB', 'WWWWBB.W', 'BW..BBB.'],
      player: 1,
      best: [7, 7],
    },
  ]

  it.each(forced.map((f, i) => [i, f] as const))(
    'finds the only winning move in forced position %i within the budget',
    (_i, f) => {
      const res = searchBoard(parse(f.rows), f.player, { timeMs: 700 })!
      expect([res.row, res.col]).toEqual(f.best)
      expect(res.solved).toBe('exact')
      expect(res.discDiff).toBeGreaterThan(0)
    }
  )

  it('handles a pass inside the search', () => {
    // After c1 or f8 white has no reply, so black moves twice in a row and wins 6-0
    const board = parse(['BW......', '........', '........', '........', '........', '........', '........', '......WB'])
    const res = searchBoard(board, 1, { timeMs: Infinity, exactEmpties: 64 })!
    expect(res.solved).toBe('exact')
    expect(res.discDiff).toBe(bruteForce(board, 1))
    expect(res.discDiff).toBe(6)
  })
})

describe('never returns an illegal move', () => {
  it('fuzz: random positions at every stage, tiny node budgets and fixed depths', () => {
    const rand = rng(99)
    for (let k = 0; k < 150; k++) {
      const pos = randomPosition(rand, Math.floor(rand() * 58))
      if (!pos) continue
      const legal = getValidMoves(pos.board, pos.player).map(m => `${m.row},${m.col}`)
      const opts =
        k % 3 === 0
          ? { nodeLimit: 2000, timeMs: Infinity }
          : k % 3 === 1
            ? { maxDepth: 1 + (k % 4), timeMs: Infinity, exactEmpties: 0 }
            : { timeMs: 5 }
      const res = searchBoard(pos.board, pos.player, opts)
      expect(res).not.toBeNull()
      expect(legal).toContain(`${res!.row},${res!.col}`)
    }
  })

  it('returns null only when the side has no move', () => {
    const board = parse(['BW......', '........', '........', '........', '........', '........', '........', '........'])
    expect(searchBoard(board, 2, { timeMs: 10 })).toBeNull()
    expect(searchBoard(board, 1, { timeMs: 10 })).not.toBeNull()
  })

  it('depth 1 completes even with no time at all', () => {
    const res = searchBoard(createInitialBoard(), 1, { timeMs: 0 })!
    expect(res.depth).toBeGreaterThanOrEqual(1)
  })
})

describe('evaluation', () => {
  it('prefers owning a corner', () => {
    const base = parse(['........', '........', '........', '...WB...', '...BW...', '........', '........', '........'])
    const withCorner = base.map(r => [...r])
    withCorner[0][0] = 1
    const [a, b, c, d] = toBitboards(withCorner, 1)
    const [e, f, g, h] = toBitboards(base, 1)
    expect(evaluate(a, b, c, d)).toBeGreaterThan(evaluate(e, f, g, h))
  })
})

describe('opening variety', () => {
  it('varies among near-equal replies, and repeats the best move with no margin', () => {
    const board = executeMove(createInitialBoard(), 2, 3, 1)
    const seen = new Set<string>()
    for (let i = 0; i < 16; i++) {
      clearTables()
      let s = i * 7919 + 1
      const res = searchBoard(board, 2, {
        maxDepth: 4,
        timeMs: Infinity,
        varietyMargin: 60,
        random: () => (s = (s * 16807) % 2147483647) / 2147483647,
      })!
      seen.add(`${res.row},${res.col}`)
    }
    expect(seen.size).toBeGreaterThan(1)
    // With no margin the choice is the single best move every time
    const fixed = new Set<string>()
    for (let i = 0; i < 4; i++) {
      clearTables()
      const res = searchBoard(board, 2, { maxDepth: 4, timeMs: Infinity, varietyMargin: 0 })!
      fixed.add(`${res.row},${res.col}`)
    }
    expect(fixed.size).toBe(1)
  })
})
