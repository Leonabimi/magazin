// use-escape.ts — Escape closes a dialog (expected on desktop and with a
// keyboard). With dialogs stacked, only the top-most one closes.

import * as React from 'react'

export function useEscape(ref: React.RefObject<HTMLElement | null>, onClose?: () => void) {
  React.useEffect(() => {
    if (!onClose) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const open = document.querySelectorAll('.modal-bg')
      if (open[open.length - 1] !== ref.current) return
      e.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ref, onClose])
}
