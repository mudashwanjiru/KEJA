'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

const STORAGE_KEY = 'mtaa-low-data-mode'

interface LowDataModeValue {
  enabled: boolean
  toggle: () => void
  error: string
}

const LowDataModeContext = createContext<LowDataModeValue | null>(null)

export function LowDataModeProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const readPreference = () => {
      try {
        setEnabled(window.localStorage.getItem(STORAGE_KEY) === 'true')
        setError('')
      } catch {
        setError('Your browser could not read the data-saving preference.')
      }
    }

    readPreference()
    window.addEventListener('storage', readPreference)
    return () => window.removeEventListener('storage', readPreference)
  }, [])

  function toggle() {
    const next = !enabled
    try {
      window.localStorage.setItem(STORAGE_KEY, String(next))
      setEnabled(next)
      setError('')
    } catch {
      setError('Your browser could not save the data-saving preference.')
    }
  }

  return (
    <LowDataModeContext.Provider value={{ enabled, toggle, error }}>
      {children}
    </LowDataModeContext.Provider>
  )
}

export function useLowDataMode() {
  const value = useContext(LowDataModeContext)
  if (!value) throw new Error('useLowDataMode must be used inside LowDataModeProvider')
  return value
}
