/**
 * Othello Game Page
 * Main game interface for Othello
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import { ANIMATION_TIMING, ARCADE_URL } from '@/types/othello.types'
import { Board } from '@/components/Board'
import { GameControls } from '@/components/GameControls'
import { VictoryDialog } from '@/components/VictoryDialog'
import { LeaderboardDialog } from '@/components/LeaderboardDialog'
import { Tutorial } from '@/components/Tutorial'
import { OpponentChip } from '@/components/OpponentChip'
import { ConfirmSwitchDialog } from '@/components/ConfirmSwitchDialog'
import type { Difficulty } from '@/types/othello.types'
import { Button } from '@/components/ui/button'
import { ArrowLeftIcon, VolumeIcon, VolumeOffIcon, HelpIcon } from '@shared/icons'
import { useOthelloGame } from '@/hooks/useOthelloGame'
import { useLeaderboard } from '@/hooks/useLeaderboard'
import { useGameAudio } from '@/hooks/useGameAudio'
import { useCharacterSelection } from '@/hooks/useCharacterSelection'
import { useBentleyStats } from '@/hooks/useBentleyStats'
import { getInitialDifficulty, hasCharacterParam } from '@/lib/characterParam'
import { STORAGE_KEYS } from '@/lib/storageKeys'

export function OthelloGame() {
  const {
    gameState,
    flipEvent,
    handlePlayerMove,
    startNewGame,
    changeDifficulty,
    undoMove,
    canUndo,
    hint,
    canHint,
    showHint,
  } = useOthelloGame(getInitialDifficulty())

  const { character, changeCharacter } = useCharacterSelection(gameState.difficulty)
  const { recordBentleyWin: recordLocalBentleyWin, recordBentleyLoss: recordLocalBentleyLoss, recordBentleyDraw } = useBentleyStats()
  const { stats, recordWin, recordLoss, recordDraw, updatePlayerName, resetStats } = useLeaderboard()
  const { isMuted, toggleMute, playDiscPlace, playDiscFlip, playVictory, playDefeat, playDraw } =
    useGameAudio()

  const [showVictoryDialog, setShowVictoryDialog] = useState(false)
  const [showLeaderboard, setShowLeaderboard] = useState(false)
  // Show tutorial automatically for first-time users (lazy initialization)
  const [showTutorial, setShowTutorial] = useState(() => {
    // Never auto-open when the arcade launched us with a character
    if (hasCharacterParam()) return false
    try {
      return localStorage.getItem(STORAGE_KEYS.TUTORIAL_COMPLETED) !== 'true'
    } catch {
      return true
    }
  })

  // Play sound when moves are made
  const prevMoveCountRef = useRef(gameState.moveHistory.length)
  useEffect(() => {
    if (gameState.moveHistory.length > prevMoveCountRef.current) {
      playDiscPlace()

      if (flipEvent && flipEvent.flipped.length > 0) {
        setTimeout(() => playDiscFlip(), ANIMATION_TIMING.SOUND_FLIP_DELAY)
      }
    }
    prevMoveCountRef.current = gameState.moveHistory.length
  }, [gameState.moveHistory.length, flipEvent, playDiscPlace, playDiscFlip])

  // Track previous status to detect game end
  const prevStatusRef = useRef(gameState.status)

  useEffect(() => {
    // Detect game ending
    if (prevStatusRef.current === 'playing' && gameState.status !== 'playing') {
      // Count total discs flipped (from move history)
      const totalFlips = gameState.moveHistory.length

      // Calculate margin for wins
      const margin = Math.abs(gameState.blackCount - gameState.whiteCount)

      // Check if perfect game (opponent has 0 discs)
      const isPerfect =
        (gameState.winner === 1 && gameState.whiteCount === 0) ||
        (gameState.winner === 2 && gameState.blackCount === 0)

      if (gameState.status === 'won') {
        if (gameState.winner === 1) {
          // Player wins
          playVictory()
          recordWin(margin, totalFlips, isPerfect)

          // Track Bentley stats if playing on hard
          if (gameState.difficulty === 'hard') {
            recordLocalBentleyWin(margin, totalFlips, isPerfect) // Local stats
          }
        } else if (gameState.winner === 2) {
          // AI wins
          playDefeat()
          recordLoss(totalFlips)

          // Track Bentley stats if playing on hard
          if (gameState.difficulty === 'hard') {
            recordLocalBentleyLoss(margin, totalFlips) // Local stats
          }
        }
      } else if (gameState.status === 'draw') {
        playDraw()
        recordDraw(totalFlips)

        // Track Bentley stats if playing on hard
        if (gameState.difficulty === 'hard') {
          recordBentleyDraw(totalFlips)
        }
      }

      // Show victory dialog - This setState is intentional and safe:
      // We're responding to external state change (game ending) to show UI element
      // This only runs once per game end due to prevStatusRef check
      setShowVictoryDialog(true)
    }

    prevStatusRef.current = gameState.status
  }, [
    gameState.status,
    gameState.difficulty,
    gameState.winner,
    gameState.moveHistory.length,
    gameState.blackCount,
    gameState.whiteCount,
    playVictory,
    playDefeat,
    playDraw,
    recordWin,
    recordLoss,
    recordDraw,
    recordLocalBentleyWin,
    recordLocalBentleyLoss,
    recordBentleyDraw,
    gameState.mode,
    setShowVictoryDialog,
  ])

  // Changing opponent always starts a fresh game; with a game in progress the player
  // confirms first, so the opponent can never change under a running game.
  const [pendingDifficulty, setPendingDifficulty] = useState<Difficulty | null>(null)
  const applyDifficulty = (difficulty: Difficulty) => {
    setShowVictoryDialog(false)
    changeDifficulty(difficulty)
    changeCharacter(difficulty)
  }
  const handleDifficultyChange = (difficulty: Difficulty) => {
    if (difficulty === gameState.difficulty) return
    if (gameState.status === 'playing' && gameState.moveHistory.length > 0) {
      setPendingDifficulty(difficulty)
    } else {
      applyDifficulty(difficulty)
    }
  }
  const pendingName = pendingDifficulty
    ? { easy: 'Bella', medium: 'Coop', hard: 'Bentley' }[pendingDifficulty]
    : ''

  const handleNewGame = useCallback(() => {
    setShowVictoryDialog(false)
    startNewGame()
  }, [startNewGame])

  // handlePlayAgain is the same as handleNewGame - reuse it
  const handlePlayAgain = handleNewGame

  const handleCellClick = useCallback((row: number, col: number) => {
    if (gameState.currentPlayer === 1 && gameState.status === 'playing') {
      handlePlayerMove(row, col)
    }
  }, [gameState.currentPlayer, gameState.status, handlePlayerMove])

  const handleShowTutorial = useCallback(() => {
    setShowTutorial(true)
  }, [])

  // Tutorial completion is handled by the Tutorial component (stores in localStorage)
  const handleTutorialComplete = useCallback(() => {
    // No-op - the Tutorial component handles localStorage
  }, [])

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      // Ignore if typing in an input
      if ((e.target as HTMLElement).tagName === 'INPUT') return

      switch (e.key.toLowerCase()) {
        case 'n':
          handleNewGame()
          break
        case 'l':
          setShowLeaderboard(true)
          break
        case 'm':
          toggleMute()
          break
        case 'h':
          setShowTutorial(true)
          break
        case 'u':
          if (canUndo) {
            undoMove()
          }
          break
      }
    }

    window.addEventListener('keydown', handleKeyPress)
    return () => window.removeEventListener('keydown', handleKeyPress)
  }, [handleNewGame, toggleMute, canUndo, undoMove])

  const opponent = character.name
  // A pass: the same side moved twice in a row, so the other side had no legal move
  const lastMoveOwner = gameState.lastMove?.player
  const passed =
    gameState.status === 'playing' &&
    lastMoveOwner !== undefined &&
    lastMoveOwner === gameState.currentPlayer
  const turnText =
    gameState.status === 'won'
      ? gameState.winner === 1
        ? 'You won'
        : `${opponent} won`
      : gameState.status === 'draw'
        ? 'Draw'
        : gameState.currentPlayer === 1
          ? passed
            ? `${opponent} has no move: your turn again`
            : 'Your turn'
          : passed
            ? `You have no move: ${opponent} plays again`
            : `${opponent} is thinking`
  const turnActive =
    gameState.status !== 'playing' ? 'over' : gameState.currentPlayer === 1 ? 'you' : 'opponent'

  return (
    <div className="arcade-page">
      <a
        href="#game-board"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:text-foreground"
      >
        Skip to game board
      </a>

      <header className="arcade-topbar">
        <div className="flex flex-1 items-center">
          <a
            href={ARCADE_URL}
            className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeftIcon size={18} />
            Arcade
          </a>
        </div>
        <h1 className="arcade-display sr-only text-xl sm:not-sr-only">Othello</h1>
        <div className="flex flex-1 items-center justify-end gap-1">
          <OpponentChip
            character={character}
            difficulty={gameState.difficulty}
            onDifficultyChange={handleDifficultyChange}
          />
          <Button
            variant="ghost"
            size="icon"
            className="h-11 w-11 shrink-0"
            onClick={toggleMute}
            aria-label={isMuted ? 'Unmute sound effects' : 'Mute sound effects'}
          >
            {isMuted ? <VolumeOffIcon /> : <VolumeIcon />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-11 w-11 shrink-0"
            onClick={handleShowTutorial}
            aria-label="How to play"
          >
            <HelpIcon />
          </Button>
        </div>
      </header>

      <main className="arcade-stage">
        <div className="arcade-score">
          <div>
            <strong className="flex items-center gap-2">
              <span className="othello-chip" data-side="dark" aria-hidden="true" />
              {gameState.blackCount}
            </strong>
            You
          </div>
          <div
            className="arcade-turn max-w-[11rem] text-center leading-snug whitespace-normal sm:max-w-none"
            data-active={passed && gameState.currentPlayer === 2 ? 'you' : turnActive}
          >
            {turnText}
          </div>
          <div className="arcade-player">
            <img className="arcade-avatar" data-character={character.id} src={character.avatar} alt="" />
            <div>
              <strong className="flex items-center justify-end gap-2">
                {gameState.whiteCount}
                <span className="othello-chip" data-side="light" aria-hidden="true" />
              </strong>
              {opponent}
            </div>
          </div>
        </div>

        <div id="game-board" className="flex w-full justify-center">
          <Board
            board={gameState.board}
            validMoves={gameState.validMoves}
            lastMove={gameState.lastMove}
            flipEvent={flipEvent}
            currentPlayer={gameState.currentPlayer}
            onCellClick={handleCellClick}
            disabled={gameState.status !== 'playing' || gameState.currentPlayer !== 1}
            gameStatus={gameState.status}
            winner={gameState.winner}
            hint={hint}
          />
        </div>

        <GameControls
          onNewGame={handleNewGame}
          onShowLeaderboard={() => setShowLeaderboard(true)}
          onShowHelp={handleShowTutorial}
          onUndo={undoMove}
          canUndo={canUndo}
          onHint={showHint}
          canHint={canHint}
          playing={gameState.status === 'playing'}
        />
        <p className="sr-only" aria-live="polite">
          {hint ? `Hint: ${'abcdefgh'[hint.col]}${hint.row + 1}` : ''}
        </p>
      </main>

      {/* Screen Reader Live Region for Accessibility */}
      <div role="status" aria-live="polite" className="sr-only">
        {gameState.status === 'playing' &&
          gameState.currentPlayer === 1 &&
          turnText}
        {gameState.status === 'playing' &&
          gameState.currentPlayer === 2 &&
          turnText}
        {gameState.status === 'won' &&
          gameState.winner === 1 &&
          `You won! Black ${gameState.blackCount}, White ${gameState.whiteCount}`}
        {gameState.status === 'won' &&
          gameState.winner === 2 &&
          `${character.name} won. Black ${gameState.blackCount}, White ${gameState.whiteCount}`}
        {gameState.status === 'draw' &&
          `Game ended in a draw. Black ${gameState.blackCount}, White ${gameState.whiteCount}`}
      </div>

      <ConfirmSwitchDialog
        open={pendingDifficulty !== null}
        title={`Play ${pendingName} instead?`}
        onConfirm={() => {
          if (pendingDifficulty) applyDifficulty(pendingDifficulty)
          setPendingDifficulty(null)
        }}
        onCancel={() => setPendingDifficulty(null)}
      />

      {/* Victory Dialog */}
      <VictoryDialog
        open={showVictoryDialog}
        winner={gameState.winner}
        blackCount={gameState.blackCount}
        whiteCount={gameState.whiteCount}
        onPlayAgain={handlePlayAgain}
        onClose={() => setShowVictoryDialog(false)}
        character={character}
        stats={stats}
      />

      {/* Leaderboard Dialog */}
      <LeaderboardDialog
        open={showLeaderboard}
        onClose={() => setShowLeaderboard(false)}
        stats={stats}
        onResetStats={resetStats}
        onUpdatePlayerName={updatePlayerName}
      />

      {/* Tutorial Dialog */}
      <Tutorial
        open={showTutorial}
        opponentName={opponent}
        onClose={() => setShowTutorial(false)}
        onComplete={handleTutorialComplete}
      />
    </div>
  )
}
