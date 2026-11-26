/**
 * Othello search engine (Bentley, and Coop at a reduced setting).
 *
 * Representation: each side is a 64-bit bitboard held as two 32-bit halves
 * (lo = squares 0..31, rows 1 to 4; hi = squares 32..63, rows 5 to 8), square = row * 8 + col.
 * The search always works from the side to move: P = mover's discs, O = opponent's discs.
 *
 * Midgame: iterative deepening negascout (PVS) with a transposition table keyed by
 * tabulation Zobrist hashing, move ordering by TT move, corners, then fewest opponent replies.
 * Endgame: an exact solver (win/loss/draw first, then exact disc difference) with parity
 * ordering, fastest-first ordering in the deeper part and a dedicated last-empty routine.
 *
 * Pure TypeScript: no DOM, no dependencies. Module state (tables) is reused between calls.
 */

// ---------------------------------------------------------------------------
// Bit helpers
// ---------------------------------------------------------------------------

const NOT_A = 0xfefefefe | 0 // every square except column a (col 0)
const NOT_H = 0x7f7f7f7f // every square except column h (col 7)

const BIT_LO = new Int32Array(64)
const BIT_HI = new Int32Array(64)
for (let s = 0; s < 64; s++) {
  if (s < 32) BIT_LO[s] = (1 << s) | 0
  else BIT_HI[s] = (1 << (s - 32)) | 0
}

function pc(x: number): number {
  x = x - ((x >>> 1) & 0x55555555)
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333)
  return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24
}

// Accumulators for functions that produce a 64-bit result
let accLo = 0
let accHi = 0

/** Dumb7fill toward higher squares by n bits; ORs legal targets into acc. */
function fillUp(
  pLo: number, pHi: number, omLo: number, omHi: number, emLo: number, emHi: number, n: number
): void {
  const m = 32 - n
  let tLo = (pLo << n) & omLo
  let tHi = ((pHi << n) | (pLo >>> m)) & omHi
  for (let i = 0; i < 5; i++) {
    const sHi = (tHi << n) | (tLo >>> m)
    tLo |= (tLo << n) & omLo
    tHi |= sHi & omHi
  }
  accLo |= (tLo << n) & emLo
  accHi |= ((tHi << n) | (tLo >>> m)) & emHi
}

/** Dumb7fill toward lower squares by n bits; ORs legal targets into acc. */
function fillDown(
  pLo: number, pHi: number, omLo: number, omHi: number, emLo: number, emHi: number, n: number
): void {
  const m = 32 - n
  let tLo = ((pLo >>> n) | (pHi << m)) & omLo
  let tHi = (pHi >>> n) & omHi
  for (let i = 0; i < 5; i++) {
    const sLo = (tLo >>> n) | (tHi << m)
    tHi |= (tHi >>> n) & omHi
    tLo |= sLo & omLo
  }
  accLo |= ((tLo >>> n) | (tHi << m)) & emLo
  accHi |= (tHi >>> n) & emHi
}

/** Legal moves for P into accLo/accHi. */
function genMoves(pLo: number, pHi: number, oLo: number, oHi: number): void {
  accLo = 0
  accHi = 0
  const eLo = ~(pLo | oLo)
  const eHi = ~(pHi | oHi)
  const oaLo = oLo & NOT_A
  const oaHi = oHi & NOT_A
  const ohLo = oLo & NOT_H
  const ohHi = oHi & NOT_H
  const eaLo = eLo & NOT_A
  const eaHi = eHi & NOT_A
  const ehLo = eLo & NOT_H
  const ehHi = eHi & NOT_H
  fillUp(pLo, pHi, oaLo, oaHi, eaLo, eaHi, 1) // east
  fillUp(pLo, pHi, oaLo, oaHi, eaLo, eaHi, 9) // south-east
  fillUp(pLo, pHi, ohLo, ohHi, ehLo, ehHi, 7) // south-west
  fillUp(pLo, pHi, oLo, oHi, eLo, eHi, 8) // south
  fillDown(pLo, pHi, ohLo, ohHi, ehLo, ehHi, 1) // west
  fillDown(pLo, pHi, ohLo, ohHi, ehLo, ehHi, 9) // north-west
  fillDown(pLo, pHi, oaLo, oaHi, eaLo, eaHi, 7) // north-east
  fillDown(pLo, pHi, oLo, oHi, eLo, eHi, 8) // north
}

function mobility(pLo: number, pHi: number, oLo: number, oHi: number): number {
  genMoves(pLo, pHi, oLo, oHi)
  return pc(accLo) + pc(accHi)
}

// Rays from every square in the 8 directions, as square lists
const DIRS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1],
]
const RAY_SQ = new Int8Array(64 * 8 * 7)
const RAY_LEN = new Uint8Array(64 * 8)
const NEIGH_LO = new Int32Array(64)
const NEIGH_HI = new Int32Array(64)
for (let s = 0; s < 64; s++) {
  const r0 = s >> 3
  const c0 = s & 7
  for (let d = 0; d < 8; d++) {
    const [dr, dc] = DIRS[d]
    let r = r0 + dr
    let c = c0 + dc
    let len = 0
    while (r >= 0 && r < 8 && c >= 0 && c < 8) {
      const t = r * 8 + c
      RAY_SQ[(s * 8 + d) * 7 + len] = t
      if (len === 0) {
        NEIGH_LO[s] |= BIT_LO[t]
        NEIGH_HI[s] |= BIT_HI[t]
      }
      len++
      r += dr
      c += dc
    }
    RAY_LEN[s * 8 + d] = len
  }
}

/** Discs P flips by playing sq, into accLo/accHi (0,0 when the move is illegal). */
function computeFlips(sq: number, pLo: number, pHi: number, oLo: number, oHi: number): void {
  let rLo = 0
  let rHi = 0
  if ((oLo & NEIGH_LO[sq]) | (oHi & NEIGH_HI[sq])) {
    const base = sq * 8
    for (let d = 0; d < 8; d++) {
      const len = RAY_LEN[base + d]
      if (len < 2) continue
      const off = (base + d) * 7
      let tLo = 0
      let tHi = 0
      for (let k = 0; k < len; k++) {
        const s = RAY_SQ[off + k]
        const bl = BIT_LO[s]
        const bh = BIT_HI[s]
        if ((oLo & bl) | (oHi & bh)) {
          tLo |= bl
          tHi |= bh
        } else {
          if (k > 0 && (pLo & bl) | (pHi & bh)) {
            rLo |= tLo
            rHi |= tHi
          }
          break
        }
      }
    }
  }
  accLo = rLo
  accHi = rHi
}

// ---------------------------------------------------------------------------
// Hashing (tabulation Zobrist over the 16 bytes of P and O) and tables
// ---------------------------------------------------------------------------

const ZK1 = new Int32Array(16 * 256)
const ZK2 = new Int32Array(16 * 256)
{
  let seed = 0x9e3779b9 | 0
  const next = () => {
    // mulberry32
    seed = (seed + 0x6d2b79f5) | 0
    let t = seed
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return (t ^ (t >>> 14)) | 0
  }
  for (let i = 0; i < 16 * 256; i++) {
    ZK1[i] = next()
    ZK2[i] = next()
  }
}

let h1 = 0
let h2 = 0
function hash(pLo: number, pHi: number, oLo: number, oHi: number): void {
  let a = 0
  let b = 0
  let i = pLo & 255
  a ^= ZK1[i]; b ^= ZK2[i]
  i = 256 + ((pLo >>> 8) & 255); a ^= ZK1[i]; b ^= ZK2[i]
  i = 512 + ((pLo >>> 16) & 255); a ^= ZK1[i]; b ^= ZK2[i]
  i = 768 + (pLo >>> 24); a ^= ZK1[i]; b ^= ZK2[i]
  i = 1024 + (pHi & 255); a ^= ZK1[i]; b ^= ZK2[i]
  i = 1280 + ((pHi >>> 8) & 255); a ^= ZK1[i]; b ^= ZK2[i]
  i = 1536 + ((pHi >>> 16) & 255); a ^= ZK1[i]; b ^= ZK2[i]
  i = 1792 + (pHi >>> 24); a ^= ZK1[i]; b ^= ZK2[i]
  i = 2048 + (oLo & 255); a ^= ZK1[i]; b ^= ZK2[i]
  i = 2304 + ((oLo >>> 8) & 255); a ^= ZK1[i]; b ^= ZK2[i]
  i = 2560 + ((oLo >>> 16) & 255); a ^= ZK1[i]; b ^= ZK2[i]
  i = 2816 + (oLo >>> 24); a ^= ZK1[i]; b ^= ZK2[i]
  i = 3072 + (oHi & 255); a ^= ZK1[i]; b ^= ZK2[i]
  i = 3328 + ((oHi >>> 8) & 255); a ^= ZK1[i]; b ^= ZK2[i]
  i = 3584 + ((oHi >>> 16) & 255); a ^= ZK1[i]; b ^= ZK2[i]
  i = 3840 + (oHi >>> 24); a ^= ZK1[i]; b ^= ZK2[i]
  h1 = a
  h2 = b
}

const EXACT = 1
const LOWER = 2
const UPPER = 3

// Midgame table: 2^19 entries (about 5 MB)
const TT_BITS = 19
const TT_MASK = (1 << TT_BITS) - 1
const ttLock = new Int32Array(1 << TT_BITS)
const ttScore = new Int32Array(1 << TT_BITS)
const ttDepth = new Int8Array(1 << TT_BITS)
const ttFlag = new Uint8Array(1 << TT_BITS)
const ttMove = new Int8Array(1 << TT_BITS)

// Endgame table: 2^18 entries; scores are exact disc differences, valid at any depth
const ET_BITS = 18
const ET_MASK = (1 << ET_BITS) - 1
const etLock = new Int32Array(1 << ET_BITS)
const etScore = new Int8Array(1 << ET_BITS)
const etFlag = new Uint8Array(1 << ET_BITS)
const etMove = new Int8Array(1 << ET_BITS)

/** Forget everything the tables hold (tests use it for determinism). */
export function clearTables(): void {
  ttFlag.fill(0)
  etFlag.fill(0)
}

// ---------------------------------------------------------------------------
// Static square data
// ---------------------------------------------------------------------------

// Used only for move ordering at shallow depths, never as the evaluation
const SQ_ORDER_W = new Int32Array([
  20, -3, 11, 8, 8, 11, -3, 20,
  -3, -7, -4, 1, 1, -4, -7, -3,
  11, -4, 2, 2, 2, 2, -4, 11,
  8, 1, 2, -3, -3, 2, 1, 8,
  8, 1, 2, -3, -3, 2, 1, 8,
  11, -4, 2, 2, 2, 2, -4, 11,
  -3, -7, -4, 1, 1, -4, -7, -3,
  20, -3, 11, 8, 8, 11, -3, 20,
])

const CORNER_LO = 0x81 // a1 (0), h1 (7)
const CORNER_HI = 0x81000000 | 0 // a8 (56), h8 (63)

// Corner, its X square and its two C squares
const CORNER_GROUPS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 9, 1, 8],
  [7, 14, 6, 15],
  [56, 49, 57, 48],
  [63, 54, 62, 55],
]

// Edge walks from each corner, for the stable-disc count
const EDGE_WALKS: number[][] = []
for (const [corner, step] of [
  [0, 1], [0, 8], [7, -1], [7, 8], [56, 1], [56, -8], [63, -1], [63, -8],
] as const) {
  const walk: number[] = []
  for (let k = 0; k < 8; k++) walk.push(corner + step * k)
  EDGE_WALKS.push(walk)
}
const EDGES: ReadonlyArray<readonly [number, number]> = [
  [0xff, 0], // row 1
  [0, 0xff000000 | 0], // row 8
  [0x01010101, 0x01010101], // column a
  [0x80808080 | 0, 0x80808080 | 0], // column h
]

// Endgame square order (best squares first) and quadrant of each square for parity
const END_ORDER: number[] = Array.from({ length: 64 }, (_, s) => s).sort(
  (a, b) => SQ_ORDER_W[b] - SQ_ORDER_W[a]
)
const QUAD = new Uint8Array(64)
for (let s = 0; s < 64; s++) QUAD[s] = 1 << (((s >> 5) << 1) | ((s & 7) >> 2))

// ---------------------------------------------------------------------------
// Evaluation (side to move's point of view)
// ---------------------------------------------------------------------------

export const WIN_SCORE = 30000
const INF = 1 << 30

function stableMask(
  ownLo: number, ownHi: number, bothLo: number, bothHi: number
): number {
  // Stable discs of `own` on the edges: runs anchored on an owned corner, and full edges
  let sLo = 0
  let sHi = 0
  for (let w = 0; w < 8; w++) {
    const walk = EDGE_WALKS[w]
    for (let k = 0; k < 8; k++) {
      const s = walk[k]
      if (((ownLo & BIT_LO[s]) | (ownHi & BIT_HI[s])) === 0) break
      sLo |= BIT_LO[s]
      sHi |= BIT_HI[s]
    }
  }
  for (let e = 0; e < 4; e++) {
    const [mLo, mHi] = EDGES[e]
    if ((bothLo & mLo) === mLo && (bothHi & mHi) === mHi) {
      sLo |= ownLo & mLo
      sHi |= ownHi & mHi
    }
  }
  return pc(sLo) + pc(sHi)
}

function terminalScore(pLo: number, pHi: number, oLo: number, oHi: number): number {
  const diff = pc(pLo) + pc(pHi) - pc(oLo) - pc(oHi)
  return diff > 0 ? WIN_SCORE + diff : diff < 0 ? -WIN_SCORE + diff : 0
}

export function evaluate(pLo: number, pHi: number, oLo: number, oHi: number): number {
  const discP = pc(pLo) + pc(pHi)
  const discO = pc(oLo) + pc(oHi)
  const empties = 64 - discP - discO
  const mobP = mobility(pLo, pHi, oLo, oHi)
  const mobO = mobility(oLo, oHi, pLo, pHi)
  if (mobP === 0 && mobO === 0) return terminalScore(pLo, pHi, oLo, oHi)

  // Frontier (potential mobility): discs next to an empty square
  const eLo = ~(pLo | oLo)
  const eHi = ~(pHi | oHi)
  const eaLo = eLo & NOT_H // empties that may shift east (+1 / -7 / +9)
  const eaHi = eHi & NOT_H
  const ehLo = eLo & NOT_A // empties that may shift west
  const ehHi = eHi & NOT_A
  const adjLo =
    (eaLo << 1) | (eaLo << 9) | ((eaLo >>> 7) | (eaHi << 25)) |
    (ehLo >>> 1) | (ehHi << 31) | (ehLo << 7) | ((ehLo >>> 9) | (ehHi << 23)) |
    (eLo << 8) | ((eLo >>> 8) | (eHi << 24))
  const adjHi =
    ((eaHi << 1) | (eaLo >>> 31)) | ((eaHi << 9) | (eaLo >>> 23)) | (eaHi >>> 7) |
    (ehHi >>> 1) | ((ehHi << 7) | (ehLo >>> 25)) | (ehHi >>> 9) |
    ((eHi << 8) | (eLo >>> 24)) | (eHi >>> 8)
  const frontP = pc(pLo & adjLo) + pc(pHi & adjHi)
  const frontO = pc(oLo & adjLo) + pc(oHi & adjHi)

  // Corners and the squares next to empty corners
  const cornerP = pc(pLo & CORNER_LO) + pc(pHi & CORNER_HI)
  const cornerO = pc(oLo & CORNER_LO) + pc(oHi & CORNER_HI)
  let xs = 0
  let cs = 0
  for (let g = 0; g < 4; g++) {
    const grp = CORNER_GROUPS[g]
    const c = grp[0]
    if (((pLo | oLo) & BIT_LO[c]) | ((pHi | oHi) & BIT_HI[c])) continue
    for (let k = 1; k < 4; k++) {
      const s = grp[k]
      const mine = (pLo & BIT_LO[s]) | (pHi & BIT_HI[s])
      const theirs = (oLo & BIT_LO[s]) | (oHi & BIT_HI[s])
      const v = mine ? 1 : theirs ? -1 : 0
      if (k === 1) xs += v
      else cs += v
    }
  }

  const bothLo = pLo | oLo
  const bothHi = pHi | oHi
  const stab = stableMask(pLo, pHi, bothLo, bothHi) - stableMask(oLo, oHi, bothLo, bothHi)

  // Phase: 1 at the start, 0 at the end
  const t = empties / 60
  let score =
    (6 + 8 * t) * (mobP - mobO) +
    (60 * (mobP - mobO)) / (mobP + mobO + 2) +
    (2 + 3 * t) * (frontO - frontP) +
    (60 + 20 * t) * (cornerP - cornerO) -
    (20 + 25 * t) * xs -
    (4 + 10 * t) * cs +
    (14 + 6 * (1 - t)) * stab
  if (empties < 24) {
    score += (24 - empties) * 0.35 * (discP - discO)
    score += (empties & 1 ? 1 : -1) * (24 - empties) * 0.4
  }
  return Math.round(score)
}

// ---------------------------------------------------------------------------
// Midgame search
// ---------------------------------------------------------------------------

// Thrown to unwind a search when its clock or node budget runs out
const TIMEOUT = new Error('search timeout')

let nodes = 0
let deadline = Infinity
let nodeLimit = Infinity
let abortable = true

function tick(): void {
  if ((++nodes & 1023) === 0 && abortable) {
    if (nodes >= nodeLimit || (deadline !== Infinity && now() >= deadline)) throw TIMEOUT
  }
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

const MAX_PLY = 128
const MAX_MOVES = 40
const MV = new Int8Array(MAX_PLY * MAX_MOVES)
const MKEY = new Int32Array(MAX_PLY * MAX_MOVES)
const MFLO = new Int32Array(MAX_PLY * MAX_MOVES)
const MFHI = new Int32Array(MAX_PLY * MAX_MOVES)

/** Fills the move list at `ply` with P's legal moves and their flips; returns the count. */
function listMoves(
  pLo: number, pHi: number, oLo: number, oHi: number, mLo: number, mHi: number, ply: number
): number {
  const base = ply * MAX_MOVES
  let n = 0
  while (mLo) {
    const b = mLo & -mLo
    mLo ^= b
    const sq = 31 - Math.clz32(b)
    computeFlips(sq, pLo, pHi, oLo, oHi)
    MV[base + n] = sq
    MFLO[base + n] = accLo
    MFHI[base + n] = accHi
    n++
  }
  while (mHi) {
    const b = mHi & -mHi
    mHi ^= b
    const sq = 63 - Math.clz32(b)
    computeFlips(sq, pLo, pHi, oLo, oHi)
    MV[base + n] = sq
    MFLO[base + n] = accLo
    MFHI[base + n] = accHi
    n++
  }
  return n
}

/** Orders by key, highest first, by selection at the point of use. */
function pickNext(base: number, i: number, n: number): void {
  let best = i
  let bk = MKEY[base + i]
  for (let j = i + 1; j < n; j++) {
    if (MKEY[base + j] > bk) {
      bk = MKEY[base + j]
      best = j
    }
  }
  if (best !== i) {
    const a = base + i
    const b = base + best
    let t = MV[a]; MV[a] = MV[b]; MV[b] = t
    t = MKEY[a]; MKEY[a] = MKEY[b]; MKEY[b] = t
    t = MFLO[a]; MFLO[a] = MFLO[b]; MFLO[b] = t
    t = MFHI[a]; MFHI[a] = MFHI[b]; MFHI[b] = t
  }
}

function scoreMoves(
  pLo: number, pHi: number, oLo: number, oHi: number,
  base: number, n: number, depth: number, hashMove: number
): void {
  for (let i = 0; i < n; i++) {
    const sq = MV[base + i]
    let key: number
    if (sq === hashMove) key = 1 << 29
    else if (BIT_LO[sq] & CORNER_LO || BIT_HI[sq] & CORNER_HI) key = (1 << 28) + SQ_ORDER_W[sq]
    else if (depth >= 3) {
      const fLo = MFLO[base + i]
      const fHi = MFHI[base + i]
      // Fewest replies for the opponent first, corners for the opponent count extra
      genMoves(oLo ^ fLo, oHi ^ fHi, pLo | fLo | BIT_LO[sq], pHi | fHi | BIT_HI[sq])
      const reply = pc(accLo) + pc(accHi) + 2 * (pc(accLo & CORNER_LO) + pc(accHi & CORNER_HI))
      key = -reply * 64 + SQ_ORDER_W[sq]
    } else key = SQ_ORDER_W[sq]
    MKEY[base + i] = key
  }
}

function pvs(
  pLo: number, pHi: number, oLo: number, oHi: number,
  depth: number, alpha: number, beta: number, ply: number
): number {
  tick()
  if (depth <= 0) return evaluate(pLo, pHi, oLo, oHi)

  hash(pLo, pHi, oLo, oHi)
  const idx = h1 & TT_MASK
  const lock = h2
  let hashMove = -1
  if (ttFlag[idx] !== 0 && ttLock[idx] === lock) {
    hashMove = ttMove[idx]
    if (ttDepth[idx] >= depth) {
      const s = ttScore[idx]
      const f = ttFlag[idx]
      if (f === EXACT) return s
      if (f === LOWER && s >= beta) return s
      if (f === UPPER && s <= alpha) return s
    }
  }

  genMoves(pLo, pHi, oLo, oHi)
  const mLo = accLo
  const mHi = accHi
  if ((mLo | mHi) === 0) {
    genMoves(oLo, oHi, pLo, pHi)
    if ((accLo | accHi) === 0) return terminalScore(pLo, pHi, oLo, oHi)
    return -pvs(oLo, oHi, pLo, pHi, depth, -beta, -alpha, ply + 1)
  }

  const base = ply * MAX_MOVES
  const n = listMoves(pLo, pHi, oLo, oHi, mLo, mHi, ply)
  scoreMoves(pLo, pHi, oLo, oHi, base, n, depth, hashMove)

  const alpha0 = alpha
  let best = -INF
  let bestMove = -1
  for (let i = 0; i < n; i++) {
    pickNext(base, i, n)
    const sq = MV[base + i]
    const fLo = MFLO[base + i]
    const fHi = MFHI[base + i]
    const cpLo = oLo ^ fLo
    const cpHi = oHi ^ fHi
    const coLo = pLo | fLo | BIT_LO[sq]
    const coHi = pHi | fHi | BIT_HI[sq]
    let v: number
    if (i === 0) v = -pvs(cpLo, cpHi, coLo, coHi, depth - 1, -beta, -alpha, ply + 1)
    else {
      v = -pvs(cpLo, cpHi, coLo, coHi, depth - 1, -alpha - 1, -alpha, ply + 1)
      if (v > alpha && v < beta) v = -pvs(cpLo, cpHi, coLo, coHi, depth - 1, -beta, -alpha, ply + 1)
    }
    if (v > best) {
      best = v
      bestMove = sq
      if (v > alpha) {
        alpha = v
        if (alpha >= beta) break
      }
    }
  }

  // Depth-preferred replacement
  if (ttFlag[idx] === 0 || ttLock[idx] === lock || ttDepth[idx] <= depth) {
    ttLock[idx] = lock
    ttScore[idx] = best
    ttDepth[idx] = depth
    ttMove[idx] = bestMove
    ttFlag[idx] = best <= alpha0 ? UPPER : best >= beta ? LOWER : EXACT
  }
  return best
}

// ---------------------------------------------------------------------------
// Endgame solver (exact disc difference, side to move's point of view)
// ---------------------------------------------------------------------------

const EN_NEXT = new Int8Array(65)
const EN_PREV = new Int8Array(65)
const HEAD = 64
let parity = 0

function setupEmpties(pLo: number, pHi: number, oLo: number, oHi: number): number {
  let prev = HEAD
  let count = 0
  parity = 0
  for (const s of END_ORDER) {
    if (((pLo | oLo) & BIT_LO[s]) | ((pHi | oHi) & BIT_HI[s])) continue
    EN_NEXT[prev] = s
    EN_PREV[s] = prev
    prev = s
    parity ^= QUAD[s]
    count++
  }
  EN_NEXT[prev] = HEAD
  EN_PREV[HEAD] = prev
  return count
}

function removeEmpty(s: number): void {
  EN_NEXT[EN_PREV[s]] = EN_NEXT[s]
  EN_PREV[EN_NEXT[s]] = EN_PREV[s]
  parity ^= QUAD[s]
}

function restoreEmpty(s: number): void {
  EN_NEXT[EN_PREV[s]] = s
  EN_PREV[EN_NEXT[s]] = s
  parity ^= QUAD[s]
}

function finalDiff(pLo: number, pHi: number, oLo: number, oHi: number): number {
  return pc(pLo) + pc(pHi) - pc(oLo) - pc(oHi)
}

/** One empty square left. */
function solve1(pLo: number, pHi: number, oLo: number, oHi: number): number {
  const sq = EN_NEXT[HEAD]
  const diff = pc(pLo) + pc(pHi) - pc(oLo) - pc(oHi)
  computeFlips(sq, pLo, pHi, oLo, oHi)
  let n = pc(accLo) + pc(accHi)
  if (n > 0) return diff + 2 * n + 1
  computeFlips(sq, oLo, oHi, pLo, pHi)
  n = pc(accLo) + pc(accHi)
  if (n > 0) return diff - 2 * n - 1
  return diff
}

/** Few empties: no table, no move generation, odd quadrants first. */
function solveShallow(
  pLo: number, pHi: number, oLo: number, oHi: number,
  alpha: number, beta: number, empties: number, passed: boolean
): number {
  tick()
  let best = -INF
  for (let pass = 0; pass < 2; pass++) {
    const wantOdd = pass === 0
    for (let s = EN_NEXT[HEAD]; s !== HEAD; s = EN_NEXT[s]) {
      if (((parity & QUAD[s]) !== 0) !== wantOdd) continue
      computeFlips(s, pLo, pHi, oLo, oHi)
      const fLo = accLo
      const fHi = accHi
      if ((fLo | fHi) === 0) continue
      removeEmpty(s)
      const cpLo = oLo ^ fLo
      const cpHi = oHi ^ fHi
      const coLo = pLo | fLo | BIT_LO[s]
      const coHi = pHi | fHi | BIT_HI[s]
      const v =
        empties === 2
          ? -solve1(cpLo, cpHi, coLo, coHi)
          : -solveShallow(cpLo, cpHi, coLo, coHi, -beta, -alpha, empties - 1, false)
      restoreEmpty(s)
      if (v > best) {
        best = v
        if (v > alpha) {
          alpha = v
          if (alpha >= beta) return best
        }
      }
    }
  }
  if (best !== -INF) return best
  if (passed) return finalDiff(pLo, pHi, oLo, oHi)
  return -solveShallow(oLo, oHi, pLo, pHi, -beta, -alpha, empties, true)
}

const SHALLOW_EMPTIES = 6

function solveDeep(
  pLo: number, pHi: number, oLo: number, oHi: number,
  alpha: number, beta: number, empties: number, ply: number
): number {
  tick()
  hash(pLo, pHi, oLo, oHi)
  const idx = h1 & ET_MASK
  const lock = h2
  let hashMove = -1
  if (etFlag[idx] !== 0 && etLock[idx] === lock) {
    hashMove = etMove[idx]
    const s = etScore[idx]
    const f = etFlag[idx]
    if (f === EXACT) return s
    if (f === LOWER) {
      if (s >= beta) return s
      if (s > alpha) alpha = s
    } else if (f === UPPER) {
      if (s <= alpha) return s
      if (s < beta) beta = s
    }
  }

  genMoves(pLo, pHi, oLo, oHi)
  const mLo = accLo
  const mHi = accHi
  if ((mLo | mHi) === 0) {
    genMoves(oLo, oHi, pLo, pHi)
    if ((accLo | accHi) === 0) return finalDiff(pLo, pHi, oLo, oHi)
    return -solveDeep(oLo, oHi, pLo, pHi, -beta, -alpha, empties, ply + 1)
  }

  const base = ply * MAX_MOVES
  const n = listMoves(pLo, pHi, oLo, oHi, mLo, mHi, ply)
  for (let i = 0; i < n; i++) {
    const sq = MV[base + i]
    if (sq === hashMove) {
      MKEY[base + i] = 1 << 29
      continue
    }
    const fLo = MFLO[base + i]
    const fHi = MFHI[base + i]
    genMoves(oLo ^ fLo, oHi ^ fHi, pLo | fLo | BIT_LO[sq], pHi | fHi | BIT_HI[sq])
    const reply = pc(accLo) + pc(accHi) + pc(accLo & CORNER_LO) + pc(accHi & CORNER_HI)
    MKEY[base + i] = -reply * 32 + (parity & QUAD[sq] ? 8 : 0) + (SQ_ORDER_W[sq] >> 2)
  }

  const alpha0 = alpha
  let best = -INF
  let bestMove = -1
  for (let i = 0; i < n; i++) {
    pickNext(base, i, n)
    const sq = MV[base + i]
    const fLo = MFLO[base + i]
    const fHi = MFHI[base + i]
    const cpLo = oLo ^ fLo
    const cpHi = oHi ^ fHi
    const coLo = pLo | fLo | BIT_LO[sq]
    const coHi = pHi | fHi | BIT_HI[sq]
    removeEmpty(sq)
    let v: number
    const e = empties - 1
    if (e <= SHALLOW_EMPTIES) {
      v = -solveShallow(cpLo, cpHi, coLo, coHi, -beta, -alpha, e, false)
    } else if (i === 0) {
      v = -solveDeep(cpLo, cpHi, coLo, coHi, -beta, -alpha, e, ply + 1)
    } else {
      v = -solveDeep(cpLo, cpHi, coLo, coHi, -alpha - 1, -alpha, e, ply + 1)
      if (v > alpha && v < beta) v = -solveDeep(cpLo, cpHi, coLo, coHi, -beta, -alpha, e, ply + 1)
    }
    restoreEmpty(sq)
    if (v > best) {
      best = v
      bestMove = sq
      if (v > alpha) {
        alpha = v
        if (alpha >= beta) break
      }
    }
  }

  etLock[idx] = lock
  etScore[idx] = best
  etMove[idx] = bestMove
  etFlag[idx] = best <= alpha0 ? UPPER : best >= beta ? LOWER : EXACT
  return best
}

function solve(
  pLo: number, pHi: number, oLo: number, oHi: number,
  alpha: number, beta: number, empties: number, ply: number
): number {
  if (empties === 0) return finalDiff(pLo, pHi, oLo, oHi)
  if (empties === 1) {
    return solve1(pLo, pHi, oLo, oHi)
  }
  if (empties <= SHALLOW_EMPTIES) return solveShallow(pLo, pHi, oLo, oHi, alpha, beta, empties, false)
  return solveDeep(pLo, pHi, oLo, oHi, alpha, beta, empties, ply)
}

// ---------------------------------------------------------------------------
// Root
// ---------------------------------------------------------------------------

export interface EngineOptions {
  /** Wall-clock budget in ms (default 700). Depth 1 always completes regardless. */
  timeMs?: number
  /** Stop iterative deepening at this depth (fixed-depth play, tests). */
  maxDepth?: number
  /** Node budget instead of (or as well as) a clock, for deterministic tests. */
  nodeLimit?: number
  /** Exact solve when empties are at most this (default 16). 0 turns the solver off. */
  exactEmpties?: number
  /** Try a win/loss/draw solve when empties are at most this (default 20). */
  wldEmpties?: number
  /**
   * Choose at random among root moves within this many eval units of the best
   * (default: 6 in the first moves of the game, 0 afterwards).
   */
  varietyMargin?: number
  /** Random source in [0, 1) for the variety choice (default Math.random). */
  random?: () => number
}

export interface EngineResult {
  /** Square index row * 8 + col. */
  move: number
  /** Midgame eval units, or for solved positions WIN_SCORE plus the disc difference. */
  score: number
  /** Last fully searched midgame depth. */
  depth: number
  /** 'exact' disc difference, 'wld' win/loss/draw, or 'heuristic'. */
  solved: 'exact' | 'wld' | 'heuristic'
  /** Exact final disc difference (mover minus opponent) when solved is 'exact'. */
  discDiff?: number
  nodes: number
  ms: number
}

const ROOT_PLY = 0

function rootMoves(pLo: number, pHi: number, oLo: number, oHi: number): number[] {
  genMoves(pLo, pHi, oLo, oHi)
  const n = listMoves(pLo, pHi, oLo, oHi, accLo, accHi, ROOT_PLY)
  const out: number[] = []
  for (let i = 0; i < n; i++) out.push(MV[i])
  return out
}

function childOf(sq: number, pLo: number, pHi: number, oLo: number, oHi: number): [number, number, number, number] {
  computeFlips(sq, pLo, pHi, oLo, oHi)
  return [oLo ^ accLo, oHi ^ accHi, pLo | accLo | BIT_LO[sq], pHi | accHi | BIT_HI[sq]]
}

/** Midgame search of every root move at `depth`; reorders `moves` best first. */
function searchRootDepth(
  moves: number[], pLo: number, pHi: number, oLo: number, oHi: number, depth: number
): number {
  let alpha = -INF
  const beta = INF
  let bestIdx = 0
  for (let i = 0; i < moves.length; i++) {
    const [a, b, c, d] = childOf(moves[i], pLo, pHi, oLo, oHi)
    let v: number
    if (i === 0) v = -pvs(a, b, c, d, depth - 1, -beta, -alpha, 1)
    else {
      v = -pvs(a, b, c, d, depth - 1, -alpha - 1, -alpha, 1)
      if (v > alpha) v = -pvs(a, b, c, d, depth - 1, -beta, -alpha, 1)
    }
    if (v > alpha) {
      alpha = v
      bestIdx = i
    }
  }
  const m = moves.splice(bestIdx, 1)[0]
  moves.unshift(m)
  return alpha
}

/** Root moves (after the first) whose score is at least best - margin. */
function nearBest(
  moves: number[], pLo: number, pHi: number, oLo: number, oHi: number,
  depth: number, bestScore: number, margin: number
): number[] {
  const out = [moves[0]]
  const floor = bestScore - margin
  for (let i = 1; i < moves.length; i++) {
    const [a, b, c, d] = childOf(moves[i], pLo, pHi, oLo, oHi)
    // Null window just below the floor: v >= floor means within the margin
    const v = -pvs(a, b, c, d, depth - 1, -floor, -floor + 1, 1)
    if (v >= floor) out.push(moves[i])
  }
  return out
}

function solveRoot(
  moves: number[], pLo: number, pHi: number, oLo: number, oHi: number,
  empties: number, alpha: number, beta: number
): { move: number; score: number } {
  setupEmpties(pLo, pHi, oLo, oHi)
  let best = -INF
  let bestMove = moves[0]
  for (let i = 0; i < moves.length; i++) {
    const sq = moves[i]
    const [a, b, c, d] = childOf(sq, pLo, pHi, oLo, oHi)
    removeEmpty(sq)
    let v: number
    try {
      if (i === 0) v = -solve(a, b, c, d, -beta, -alpha, empties - 1, 1)
      else {
        v = -solve(a, b, c, d, -alpha - 1, -alpha, empties - 1, 1)
        if (v > alpha && v < beta) v = -solve(a, b, c, d, -beta, -alpha, empties - 1, 1)
      }
    } finally {
      restoreEmpty(sq)
    }
    if (v > best) {
      best = v
      bestMove = sq
      if (v > alpha) {
        alpha = v
        if (alpha >= beta) break
      }
    }
  }
  return { move: bestMove, score: best }
}

/**
 * Best move for the side owning P. Returns move -1 only when P has no legal move.
 */
export function search(
  pLo: number, pHi: number, oLo: number, oHi: number, options: EngineOptions = {}
): EngineResult {
  const start = now()
  const timeMs = options.timeMs ?? 700
  nodes = 0
  // A clock that does not move (fake timers) must not hang the search: cap nodes far above
  // what any device searches in the time
  nodeLimit = options.nodeLimit ?? (Number.isFinite(timeMs) ? Math.max(200000, timeMs * 20000) : Infinity)
  const maxDepth = options.maxDepth ?? 60
  const exactEmpties = options.exactEmpties ?? 16
  const wldEmpties = Math.max(exactEmpties, options.wldEmpties ?? 20)
  const empties = 64 - pc(pLo) - pc(pHi) - pc(oLo) - pc(oHi)
  const random = options.random ?? Math.random
  const margin = options.varietyMargin ?? (empties > 50 ? 6 : 0)

  const moves = rootMoves(pLo, pHi, oLo, oHi)
  const result: EngineResult = { move: -1, score: 0, depth: 0, solved: 'heuristic', nodes: 0, ms: 0 }
  if (moves.length === 0) return result
  // Static order to start; depth 1 replaces it
  moves.sort((x, y) => SQ_ORDER_W[y] - SQ_ORDER_W[x])
  result.move = moves[0]

  const finalDeadline = timeMs === Infinity ? Infinity : start + timeMs
  const willSolve = exactEmpties > 0 && empties <= wldEmpties
  // Leave most of the clock to the solver when one will run
  const midShare = !willSolve ? 1 : empties <= exactEmpties ? 0.15 : 0.3
  deadline = finalDeadline === Infinity ? Infinity : start + timeMs * midShare
  const midMaxDepth = Math.min(maxDepth, Math.max(1, empties - 1))
  const wantVariety = margin > 0 && moves.length > 1

  let lastScore = 0
  for (let depth = 1; depth <= midMaxDepth; depth++) {
    abortable = depth > 1
    try {
      lastScore = searchRootDepth(moves, pLo, pHi, oLo, oHi, depth)
    } catch (e) {
      if (e !== TIMEOUT) throw e
      break
    } finally {
      abortable = true
    }
    result.move = moves[0]
    result.score = lastScore
    result.depth = depth
    if (Math.abs(lastScore) >= WIN_SCORE) break // the game's end is inside the horizon
    const elapsed = now() - start
    // The next depth costs several times this one; do not start what cannot finish
    if (deadline !== Infinity && elapsed > (deadline - start) * (wantVariety ? 0.3 : 0.45)) break
  }

  if (wantVariety && result.depth > 0) {
    deadline = finalDeadline
    try {
      const near = nearBest(moves, pLo, pHi, oLo, oHi, result.depth, lastScore, margin)
      result.move = near[Math.floor(random() * near.length) % near.length]
    } catch (e) {
      if (e !== TIMEOUT) throw e
    }
  }

  if (willSolve) {
    deadline = finalDeadline
    try {
      if (empties > exactEmpties) {
        const wld = solveRoot(moves, pLo, pHi, oLo, oHi, empties, -1, 1)
        // Keep the midgame choice when every move loses; it may still swindle a win
        if (wld.score >= 0) {
          result.move = wld.move
          result.solved = 'wld'
          result.score = wld.score > 0 ? WIN_SCORE : 0
        }
        // Order the exact try with the proven move first
        const i = moves.indexOf(wld.move)
        if (i > 0) moves.unshift(moves.splice(i, 1)[0])
      }
      const ex = solveRoot(moves, pLo, pHi, oLo, oHi, empties, -64, 64)
      result.move = ex.move
      result.solved = 'exact'
      result.discDiff = ex.score
      result.score = ex.score > 0 ? WIN_SCORE + ex.score : ex.score < 0 ? -WIN_SCORE + ex.score : 0
    } catch (e) {
      if (e !== TIMEOUT) throw e
    }
  }

  deadline = Infinity
  nodeLimit = Infinity
  result.nodes = nodes
  result.ms = now() - start
  return result
}

// ---------------------------------------------------------------------------
// Board conversion and helpers for the rest of the game
// ---------------------------------------------------------------------------

export type Cell = 1 | 2 | null

/** Bitboards [pLo, pHi, oLo, oHi] for `player` to move. */
export function toBitboards(board: ReadonlyArray<ReadonlyArray<Cell>>, player: 1 | 2): [number, number, number, number] {
  let pLo = 0
  let pHi = 0
  let oLo = 0
  let oHi = 0
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const v = board[r][c]
      if (v === null) continue
      const s = r * 8 + c
      if (v === player) {
        pLo |= BIT_LO[s]
        pHi |= BIT_HI[s]
      } else {
        oLo |= BIT_LO[s]
        oHi |= BIT_HI[s]
      }
    }
  }
  return [pLo, pHi, oLo, oHi]
}

/** Legal move squares for the side to move, ascending. */
export function legalMoves(pLo: number, pHi: number, oLo: number, oHi: number): number[] {
  return rootMoves(pLo, pHi, oLo, oHi).sort((a, b) => a - b)
}

/** Discs flipped by playing sq, as square indices ascending (empty when illegal). */
export function flipsFor(sq: number, pLo: number, pHi: number, oLo: number, oHi: number): number[] {
  if (((pLo | oLo) & BIT_LO[sq]) | ((pHi | oHi) & BIT_HI[sq])) return []
  computeFlips(sq, pLo, pHi, oLo, oHi)
  const out: number[] = []
  for (let s = 0; s < 64; s++) if ((accLo & BIT_LO[s]) | (accHi & BIT_HI[s])) out.push(s)
  return out
}

/** Engine search on a game board; null when `player` has no legal move. */
export function searchBoard(
  board: ReadonlyArray<ReadonlyArray<Cell>>, player: 1 | 2, options: EngineOptions = {}
): (EngineResult & { row: number; col: number }) | null {
  const [pLo, pHi, oLo, oHi] = toBitboards(board, player)
  const res = search(pLo, pHi, oLo, oHi, options)
  if (res.move < 0) return null
  return { ...res, row: res.move >> 3, col: res.move & 7 }
}
