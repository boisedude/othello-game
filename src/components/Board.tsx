/**
 * Board Component
 * Billiard-green cloth in a wide walnut frame, coordinates set into the frame.
 * Everything is sized from the board's width, so it scales with --arcade-col.
 */

import { useMemo, useState, useCallback } from 'react'
import { cn } from '@/lib/utils'
import type { Board as BoardType, Move, ValidMove, Player, GameStatus } from '@/types/othello.types'
import { BOARD_SIZE } from '@/types/othello.types'
import type { FlipEvent } from '@/hooks/useOthelloGame'
import { Cell } from './Cell'

/** Stagger between rings of flips, outward from the placed disc */
const FLIP_STAGGER_MS = 35

interface BoardProps {
  board: BoardType
  validMoves: ValidMove[]
  lastMove?: Move
  flipEvent: FlipEvent | null
  /** Whose move it is, for the hover preview */
  currentPlayer: Player
  onCellClick: (row: number, col: number) => void
  disabled?: boolean
  className?: string
  gameStatus?: GameStatus
  winner?: Player | null
  /** Square to mark as the suggested move */
  hint?: { row: number; col: number } | null
}

const key = (row: number, col: number) => `${row},${col}`

export function Board({
  board,
  validMoves,
  lastMove,
  flipEvent,
  currentPlayer,
  onCellClick,
  disabled = false,
  className,
  gameStatus = 'playing',
  winner = null,
  hint = null,
}: BoardProps) {
  const validMoveMap = useMemo(() => new Map(validMoves.map(m => [key(m.row, m.col), m])), [validMoves])

  // Each flipped disc waits by its distance from the placed disc, so the line turns over outward
  const flipDelays = useMemo(() => {
    const map = new Map<string, number>()
    if (!flipEvent) return map
    for (const d of flipEvent.flipped) {
      const distance = Math.max(Math.abs(d.row - flipEvent.placed.row), Math.abs(d.col - flipEvent.placed.col))
      map.set(key(d.row, d.col), (distance - 1) * FLIP_STAGGER_MS)
    }
    return map
  }, [flipEvent])

  // Hover preview (mouse only): ghost disc and the discs it would turn
  const [hovered, setHovered] = useState<string | null>(null)
  const hoveredMove = !disabled && hovered ? validMoveMap.get(hovered) : undefined
  const wouldFlip = useMemo(
    () => new Set(hoveredMove?.flippedPositions.map(p => key(p.row, p.col)) ?? []),
    [hoveredMove]
  )
  const handleHover = useCallback((row: number, col: number) => setHovered(key(row, col)), [])
  const handleHoverEnd = useCallback(() => setHovered(null), [])

  const loser: Player | null = gameStatus === 'won' && winner !== null ? (winner === 1 ? 2 : 1) : null
  const placedKey = flipEvent ? key(flipEvent.placed.row, flipEvent.placed.col) : null

  return (
    <div className={cn('arcade-board othello-frame', className)}>
      <div className="othello-files" aria-hidden="true">
        {Array.from({ length: BOARD_SIZE }, (_, i) => (
          <span key={i}>{'abcdefgh'[i]}</span>
        ))}
      </div>
      <div className="othello-ranks" aria-hidden="true">
        {Array.from({ length: BOARD_SIZE }, (_, i) => (
          <span key={i}>{i + 1}</span>
        ))}
      </div>

      <div role="grid" aria-label="Othello board" className="othello-cloth">
        {board.map((row, rowIndex) => (
          <div key={rowIndex} role="row" className="contents">
            {row.map((cell, colIndex) => {
              const k = key(rowIndex, colIndex)
              const flipDelay = flipDelays.get(k)
              const isFlipping = flipDelay !== undefined
              const isPlaced = k === placedKey
              const isValid = validMoveMap.has(k)
              return (
                <Cell
                  key={k}
                  player={cell}
                  row={rowIndex}
                  col={colIndex}
                  isValidMove={isValid}
                  showLegalDot={isValid && !disabled}
                  isFlipping={isFlipping}
                  flipDelay={flipDelay}
                  isPlaced={isPlaced}
                  animationKey={isFlipping || isPlaced ? `m${flipEvent?.id}` : 'still'}
                  isLastMove={lastMove?.row === rowIndex && lastMove?.col === colIndex}
                  isHint={hint?.row === rowIndex && hint?.col === colIndex}
                  ghost={hovered === k && hoveredMove ? currentPlayer : null}
                  wouldFlip={wouldFlip.has(k)}
                  isDimmed={loser !== null && cell === loser}
                  onClick={onCellClick}
                  onHover={handleHover}
                  onHoverEnd={handleHoverEnd}
                  disabled={disabled}
                />
              )
            })}
          </div>
        ))}
        {/* The four guide dots at the corners of the centre 4x4 */}
        <span className="othello-guide" style={{ left: '25%', top: '25%' }} aria-hidden="true" />
        <span className="othello-guide" style={{ left: '75%', top: '25%' }} aria-hidden="true" />
        <span className="othello-guide" style={{ left: '25%', top: '75%' }} aria-hidden="true" />
        <span className="othello-guide" style={{ left: '75%', top: '75%' }} aria-hidden="true" />
      </div>
    </div>
  )
}
