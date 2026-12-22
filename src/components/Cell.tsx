/**
 * Cell Component
 * One square of cloth. A legal square is a button the size of the whole cell.
 */

import { memo } from 'react'
import type { PointerEvent } from 'react'
import { cn } from '@/lib/utils'
import type { Player } from '@/types/othello.types'
import { Disc } from './Disc'

const FILES = 'abcdefgh'

interface CellProps {
  player: Player | null
  row: number
  col: number
  isValidMove: boolean
  /** Show the dark legal-move dot */
  showLegalDot: boolean
  isFlipping: boolean
  flipDelay?: number
  isPlaced: boolean
  isLastMove: boolean
  isHint?: boolean
  /** Hover preview: a ghost disc of this colour on the square */
  ghost?: Player | null
  /** Hover preview: this disc would turn over */
  wouldFlip?: boolean
  /** Game over: this disc is on the losing side */
  isDimmed?: boolean
  onClick: (row: number, col: number) => void
  onHover?: (row: number, col: number) => void
  onHoverEnd?: () => void
  disabled?: boolean
  animationKey: string
}

export const Cell = memo(function Cell({
  player,
  row,
  col,
  isValidMove,
  showLegalDot,
  isFlipping,
  flipDelay = 0,
  isPlaced,
  isLastMove,
  isHint = false,
  ghost = null,
  wouldFlip = false,
  isDimmed = false,
  onClick,
  onHover,
  onHoverEnd,
  disabled = false,
  animationKey,
}: CellProps) {
  const playable = !disabled && isValidMove
  const handlePointerEnter = (event: PointerEvent<HTMLButtonElement>) => {
    if (playable && onHover && event.pointerType === 'mouse') onHover(row, col)
  }

  const name = `${FILES[col]}${row + 1}`
  const contents = player ? `${player === 1 ? 'black' : 'white'} disc` : 'empty'

  return (
    <button
      type="button"
      onClick={() => playable && onClick(row, col)}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={onHoverEnd}
      // Not the disabled attribute: that would drop keyboard focus after every move
      aria-disabled={!playable}
      tabIndex={playable ? 0 : -1}
      className={cn('othello-cell', playable && 'othello-cell-playable')}
      aria-label={`${name}, ${contents}${isValidMove ? ', legal move' : ''}${isLastMove ? ', last move' : ''}${isHint ? ', hint' : ''}`}
    >
      {showLegalDot && !player && <span className="othello-legal" aria-hidden="true" />}

      {isHint && !player && <span className="othello-hint arcade-hint" aria-hidden="true" />}

      {ghost && !player && (
        <span className="othello-ghost" aria-hidden="true">
          <Disc player={ghost} />
        </span>
      )}

      {player && (
        <span className={cn('othello-slot', isDimmed && 'othello-slot-dimmed')} aria-hidden="true">
          <Disc key={animationKey} player={player} isFlipping={isFlipping} flipDelay={flipDelay} isPlaced={isPlaced} />
          {isLastMove && <span className="othello-last" />}
          {wouldFlip && <span className="othello-would-flip" data-to={player === 1 ? 'light' : 'dark'} />}
        </span>
      )}
    </button>
  )
})
