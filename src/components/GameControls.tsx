/**
 * Game Controls Component
 * One primary action, the rest quiet
 */

import { Button } from './ui/button'

interface GameControlsProps {
  onNewGame: () => void
  onShowLeaderboard: () => void
  onShowHelp?: () => void
  onUndo?: () => void
  canUndo?: boolean
  onHint?: () => void
  canHint?: boolean
  disabled?: boolean
}

export function GameControls({
  onNewGame,
  onShowLeaderboard,
  onShowHelp,
  onUndo,
  canUndo = false,
  onHint,
  canHint = false,
  disabled = false,
}: GameControlsProps) {
  return (
    <div className="arcade-controls">
      <Button onClick={onNewGame} disabled={disabled} className="h-11">
        New game
      </Button>

      {onUndo && (
        <Button onClick={onUndo} disabled={disabled || !canUndo} variant="outline" className="h-11">
          Undo
        </Button>
      )}

      {onHint && (
        <Button
          onClick={onHint}
          disabled={disabled || !canHint}
          variant="outline"
          className="h-11"
          aria-label="Hint: show Bentley's best move for you"
        >
          Hint
        </Button>
      )}

      <Button onClick={onShowLeaderboard} disabled={disabled} variant="outline" className="h-11">
        Stats
      </Button>

      {onShowHelp && (
        <Button onClick={onShowHelp} disabled={disabled} variant="outline" className="h-11">
          How to play
        </Button>
      )}
    </div>
  )
}
