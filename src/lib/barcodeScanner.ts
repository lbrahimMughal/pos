import { useEffect, useRef } from 'react'

const SCAN_GAP_MS = 50
const MIN_BARCODE_LENGTH = 3

function isTextInput(element: Element | null): boolean {
  if (!element) return false
  const tag = element.tagName.toLowerCase()
  if (tag === 'textarea') return true
  if (tag === 'input') {
    const type = (element as HTMLInputElement).type?.toLowerCase()
    return type !== 'button' && type !== 'submit' && type !== 'checkbox' && type !== 'radio'
  }
  if (element.getAttribute('contenteditable') === 'true') return true
  return false
}

function isBarcodeTarget(element: Element | null): boolean {
  return element?.getAttribute('data-barcode-target') === 'true' || false
}

export function useBarcodeScanner(onScan: (code: string) => void, enabled = true) {
  const bufferRef = useRef('')
  const lastKeyTimeRef = useRef(0)
  const timeoutRef = useRef<number | null>(null)

  useEffect(() => {
    if (!enabled) return

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as Element | null

      // Ignore normal typing in text inputs unless this is an explicit barcode target field.
      if (isTextInput(target) && !isBarcodeTarget(target)) {
        return
      }

      const now = Date.now()
      const elapsed = now - lastKeyTimeRef.current
      lastKeyTimeRef.current = now

      if (elapsed > SCAN_GAP_MS) {
        bufferRef.current = ''
      }

      if (timeoutRef.current) {
        window.clearTimeout(timeoutRef.current)
      }
      timeoutRef.current = window.setTimeout(() => {
        bufferRef.current = ''
      }, SCAN_GAP_MS)

      if (event.key === 'Enter') {
        const code = bufferRef.current.trim()
        bufferRef.current = ''
        if (code.length >= MIN_BARCODE_LENGTH) {
          event.preventDefault()
          onScan(code)
        }
        return
      }

      // Only accumulate printable characters.
      if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
        bufferRef.current += event.key
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current)
    }
  }, [enabled, onScan])
}
