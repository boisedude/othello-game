/**
 * Othello Game Hook
 * Main game state management with disc-flipping animations
 */

import { useState, useCallback, useRef, useEffect } from 'react'
import type { GameState, Difficulty, GameMode, UndoState } from '@/types/othello.types'
import { ANIMATION_TIMING } from '@/types/othello.types'
import { createInitialGameState } from '@/lib/gameStateHelper'
import { makeMove, isValidMove } from '@/lib/othelloRules'
import { requestAIMove, requestHint } from '@/lib/aiClient'

/** A suggested move for the human, tied to the board it was computed for. */
export interface Hint {
  row: number
  col: number
  board: GameState['board']
}

/**
 * Creates an undo state snapshot from the current game state
 */
function createUndoState(state: GameState): UndoState {
  return {
    board: state.board.map(row => [...row]), // Deep copy board
    currentPlayer: state.currentPlayer,
    status: state.status,
    blackCount: state.blackCount,
    whiteCount: state.whiteCount,
    validMoves: state.validMoves.map(m => ({ ...m, flippedPositions: [...m.flippedPositions] })),
    lastMove: state.lastMove ? { ...state.lastMove } : undefined,
    moveHistory: state.moveHistory.map(m => ({ ...m })),
  }
}

export function useOthelloGame(initialDifficulty: Difficulty = 'medium') {
  const [gameState, setGameState] = useState<GameState>(() =>
    createInitialGameState('pvc', initialDifficulty)
  )
  const [isAnimating, setIsAnimating] = useState(false)
  const [lastFlippedDiscs, setLastFlippedDiscs] = useState<Array<{ row: number; col: number }>>([])

  const aiMoveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const animationTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const aiMoveScheduledRef = useRef(false)
  // Bumped whenever an in-flight AI search stops being relevant (new game, undo,
  // opponent switch, unmount, effect re-run); late answers for an old value are dropped
  const aiGenerationRef = useRef(0)
  const [hint, setHint] = useState<Hint | null>(null)
  const [hintPending, setHintPending] = useState(false)
  // Bumped when a hint in flight stops being relevant (move, undo, new game)
  const hintGenerationRef = useRef(0)

  const clearHint = useCallback(() => {
    hintGenerationRef.current++
    setHint(null)
    setHintPending(false)
  }, [])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      // Invalidate answers still in flight (the live counter is the point)
      // eslint-disable-next-line react-hooks/exhaustive-deps
      aiGenerationRef.current++
      // eslint-disable-next-line react-hooks/exhaustive-deps
      hintGenerationRef.current++
      if (aiMoveTimeoutRef.current) {
        clearTimeout(aiMoveTimeoutRef.current)
      }
      if (animationTimeoutRef.current) {
        clearTimeout(animationTimeoutRef.current)
      }
    }
  }, [])

  // Handle AI move when it's AI's turn (Player 2 = White = Coop)
  useEffect(() => {
    if (
      gameState.currentPlayer === 2 &&
      gameState.status === 'playing' &&
      gameState.mode === 'pvc' &&
      !isAnimating &&
      !aiMoveScheduledRef.current
    ) {
      aiMoveScheduledRef.current = true

      const generation = ++aiGenerationRef.current
      const startedAt = Date.now()

      // Ask at once (the search runs in a worker) and hold the answer until the
      // shortest reply time has passed, so a quick answer still feels considered
      const applyAnswer = (aiMove: { row: number; col: number }) => {
        if (generation !== aiGenerationRef.current) return

        if (isValidMove(gameState.board, aiMove.row, aiMove.col, 2)) {
          // Find the flipped discs for animation
          const validMove = gameState.validMoves.find(
            m => m.row === aiMove.row && m.col === aiMove.col
          )

          setIsAnimating(true)
          setLastFlippedDiscs(validMove?.flippedPositions || [])

          animationTimeoutRef.current = setTimeout(() => {
            setGameState(prevState => {
              try {
                // Save undo state before AI move
                const undoState = createUndoState(prevState)
                const newState = makeMove(prevState, aiMove.row, aiMove.col)
                return {
                  ...newState,
                  undoHistory: [...prevState.undoHistory, undoState],
                }
              } catch {
                // AI move execution failed - return unchanged state
                return prevState
              }
            })
            setIsAnimating(false)
            setLastFlippedDiscs([])
            animationTimeoutRef.current = null
          }, ANIMATION_TIMING.FLIP_ANIMATION_DELAY)
        }
      }

      aiMoveTimeoutRef.current = setTimeout(() => {
        aiMoveTimeoutRef.current = null
        requestAIMove(gameState.board, 2, gameState.difficulty)
          .then(aiMove => {
            if (generation !== aiGenerationRef.current) return
            const wait = ANIMATION_TIMING.AI_MOVE_DELAY - (Date.now() - startedAt)
            if (wait <= 0) {
              applyAnswer(aiMove)
              return
            }
            aiMoveTimeoutRef.current = setTimeout(() => {
              aiMoveTimeoutRef.current = null
              applyAnswer(aiMove)
            }, wait)
          })
          .catch(() => {
            // AI move failed - reset animation state
            if (generation === aiGenerationRef.current) setIsAnimating(false)
          })
          .finally(() => {
            if (generation === aiGenerationRef.current) aiMoveScheduledRef.current = false
          })
      }, 0)
    }

    return () => {
      // Invalidate answers still in flight (the live counter is the point)
      // eslint-disable-next-line react-hooks/exhaustive-deps
      aiGenerationRef.current++
      if (aiMoveTimeoutRef.current) {
        clearTimeout(aiMoveTimeoutRef.current)
        aiMoveTimeoutRef.current = null
      }
      // The timer is gone, so the slot must be free or the opponent never replies
      // (React StrictMode re-runs this effect, and so does any state change mid-wait)
      aiMoveScheduledRef.current = false
    }
  }, [
    gameState.currentPlayer,
    gameState.status,
    gameState.mode,
    gameState.board,
    gameState.difficulty,
    gameState.validMoves,
    isAnimating,
  ])

  /**
   * Handles player's move
   */
  const handlePlayerMove = useCallback(
    (row: number, col: number) => {
      if (isAnimating || gameState.status !== 'playing' || gameState.currentPlayer !== 1) {
        return
      }

      if (!isValidMove(gameState.board, row, col, 1)) {
        return
      }
      clearHint()

      try {
        // Find the flipped discs for animation
        const validMove = gameState.validMoves.find(m => m.row === row && m.col === col)

        setIsAnimating(true)
        setLastFlippedDiscs(validMove?.flippedPositions || [])

        animationTimeoutRef.current = setTimeout(() => {
          setGameState(prevState => {
            try {
              // Save undo state before player move
              const undoState = createUndoState(prevState)
              const newState = makeMove(prevState, row, col)
              return {
                ...newState,
                undoHistory: [...prevState.undoHistory, undoState],
              }
            } catch {
              // Move execution failed - return unchanged state
              return prevState
            }
          })
          setIsAnimating(false)
          setLastFlippedDiscs([])
          animationTimeoutRef.current = null
        }, ANIMATION_TIMING.FLIP_ANIMATION_DELAY)
      } catch {
        // Error handling move - reset animation state
        setIsAnimating(false)
        setLastFlippedDiscs([])
      }
    },
    [gameState.board, gameState.status, gameState.currentPlayer, gameState.validMoves, isAnimating, clearHint]
  )

  /**
   * Starts a new game
   */
  const startNewGame = useCallback(
    (mode: GameMode = 'pvc', difficulty?: Difficulty) => {
      // Clear any pending AI moves and animations
      aiGenerationRef.current++
      if (aiMoveTimeoutRef.current) {
        clearTimeout(aiMoveTimeoutRef.current)
        aiMoveTimeoutRef.current = null
      }
      if (animationTimeoutRef.current) {
        clearTimeout(animationTimeoutRef.current)
        animationTimeoutRef.current = null
      }
      aiMoveScheduledRef.current = false
      setIsAnimating(false)
      setLastFlippedDiscs([])
      clearHint()

      const newDifficulty = difficulty ?? gameState.difficulty
      setGameState(createInitialGameState(mode, newDifficulty))
    },
    [gameState.difficulty, clearHint]
  )

  /**
   * Changes AI difficulty (starts new game)
   */
  const changeDifficulty = useCallback(
    (difficulty: Difficulty) => {
      startNewGame('pvc', difficulty)
    },
    [startNewGame]
  )

  /**
   * Undo the last move(s)
   * In VS AI mode: Undo both player's move AND AI's response (if any)
   * In PvP mode: Undo single move
   */
  const undoMove = useCallback(() => {
    // Don't allow undo during animation or if not playing
    if (isAnimating || gameState.status !== 'playing') {
      return
    }

    // Clear any pending AI moves
    aiGenerationRef.current++
    if (aiMoveTimeoutRef.current) {
      clearTimeout(aiMoveTimeoutRef.current)
      aiMoveTimeoutRef.current = null
    }
    aiMoveScheduledRef.current = false
    clearHint()

    setGameState(prevState => {
      if (prevState.undoHistory.length === 0) {
        return prevState
      }

      // In VS AI mode, we need to undo to the last state where it was player 1's turn
      // This means undoing both the AI's move and the player's move that triggered it
      if (prevState.mode === 'pvc') {
        // Find the most recent state where it was player 1's turn
        let undoCount = 0
        for (let i = prevState.undoHistory.length - 1; i >= 0; i--) {
          undoCount++
          if (prevState.undoHistory[i].currentPlayer === 1) {
            break
          }
        }

        // If we're currently on player 1's turn after AI passed, just undo one move
        if (prevState.currentPlayer === 1 && undoCount > 0) {
          const targetIndex = prevState.undoHistory.length - undoCount
          if (targetIndex < 0) {
            return prevState
          }
          const undoState = prevState.undoHistory[targetIndex]
          return {
            ...prevState,
            board: undoState.board.map(row => [...row]),
            currentPlayer: undoState.currentPlayer,
            status: undoState.status,
            blackCount: undoState.blackCount,
            whiteCount: undoState.whiteCount,
            validMoves: undoState.validMoves,
            lastMove: undoState.lastMove,
            moveHistory: undoState.moveHistory,
            winner: null,
            undoHistory: prevState.undoHistory.slice(0, targetIndex),
          }
        }

        // If it's AI's turn (player 2), undo just the player's last move
        if (prevState.currentPlayer === 2) {
          const undoState = prevState.undoHistory[prevState.undoHistory.length - 1]
          return {
            ...prevState,
            board: undoState.board.map(row => [...row]),
            currentPlayer: undoState.currentPlayer,
            status: undoState.status,
            blackCount: undoState.blackCount,
            whiteCount: undoState.whiteCount,
            validMoves: undoState.validMoves,
            lastMove: undoState.lastMove,
            moveHistory: undoState.moveHistory,
            winner: null,
            undoHistory: prevState.undoHistory.slice(0, -1),
          }
        }
      }

      // In PvP mode or fallback: just undo the last move
      const undoState = prevState.undoHistory[prevState.undoHistory.length - 1]
      return {
        ...prevState,
        board: undoState.board.map(row => [...row]),
        currentPlayer: undoState.currentPlayer,
        status: undoState.status,
        blackCount: undoState.blackCount,
        whiteCount: undoState.whiteCount,
        validMoves: undoState.validMoves,
        lastMove: undoState.lastMove,
        moveHistory: undoState.moveHistory,
        winner: null,
        undoHistory: prevState.undoHistory.slice(0, -1),
      }
    })
  }, [isAnimating, gameState.status, clearHint])

  /**
   * Check if undo is available
   * In VS AI mode: Can undo when it's player's turn and there's history
   * In PvP mode: Can undo when there's history
   */
  const canUndo =
    !isAnimating &&
    gameState.status === 'playing' &&
    gameState.undoHistory.length > 0 &&
    (gameState.mode === 'pvp' || gameState.currentPlayer === 1)

  const canHint =
    gameState.mode === 'pvc' &&
    gameState.status === 'playing' &&
    gameState.currentPlayer === 1 &&
    !isAnimating &&
    !hintPending

  /** Asks Bentley's engine for the human's best move and marks it. */
  const showHint = useCallback(() => {
    if (!canHint) return
    const board = gameState.board
    const generation = ++hintGenerationRef.current
    setHintPending(true)
    requestHint(board)
      .then(move => {
        if (generation !== hintGenerationRef.current) return
        setHint({ row: move.row, col: move.col, board })
      })
      .catch(() => {
        // No hint this time; the button stays usable
      })
      .finally(() => {
        if (generation === hintGenerationRef.current) setHintPending(false)
      })
  }, [canHint, gameState.board])

  // A hint belongs to the board it was computed for
  const activeHint = hint && hint.board === gameState.board ? hint : null

  return {
    gameState,
    isAnimating,
    lastFlippedDiscs,
    handlePlayerMove,
    startNewGame,
    changeDifficulty,
    undoMove,
    canUndo,
    hint: activeHint ? { row: activeHint.row, col: activeHint.col } : null,
    canHint,
    hintPending,
    showHint,
  }
}
