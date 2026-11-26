/**
 * Disc Component
 * A thick two-sided disc lit from above: charcoal on one face, ivory on the other.
 * A disc that just changed colour turns over about its vertical axis, starting on the
 * colour it had and ending on the colour it has now.
 */

import { memo } from 'react'
import type { CSSProperties } from 'react'
import { cn } from '@/lib/utils'
import type { Player } from '@/types/othello.types'

interface DiscProps {
  player: Player
  /** Turned over by the last move: animate from the other colour */
  isFlipping?: boolean
  /** Milliseconds before this disc starts to turn */
  flipDelay?: number
  /** Just placed: set down with a short scale-in */
  isPlaced?: boolean
  className?: string
}

export const Disc = memo(function Disc({
  player,
  isFlipping = false,
  flipDelay = 0,
  isPlaced = false,
  className,
}: DiscProps) {
  const side = player === 1 ? 'dark' : 'light'
  return (
    <div
      className={cn('othello-disc', isPlaced && 'othello-disc-placed', className)}
      data-side={side}
      style={isFlipping ? ({ '--flip-delay': `${flipDelay}ms` } as CSSProperties) : undefined}
    >
      <div className="othello-disc-shadow" />
      <div className={cn('othello-disc-coin', isFlipping && 'othello-disc-turning')}>
        <div className="othello-disc-body" />
        <div className="othello-disc-body" />
        <div className="othello-disc-body" />
        <div className="othello-disc-rim" />
        <div className="othello-disc-face othello-disc-face-dark" />
        <div className="othello-disc-face othello-disc-face-light" />
      </div>
    </div>
  )
})
