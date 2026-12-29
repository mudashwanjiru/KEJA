'use client'

import { useEffect } from 'react'
import { supabase } from '@/lib/supabase'

const USER_KEY = 'mtaa-offline-saved-user-id'

export default function OfflineSupport() {
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/service-worker.js').catch((error: unknown) => {
        console.error('Could not register the offline saved-listings shell:', error)
      })
    }

    let active = true
    const updateUserMarker = (userId: string | null) => {
      try {
        if (userId) window.localStorage.setItem(USER_KEY, userId)
        else window.localStorage.removeItem(USER_KEY)
      } catch (error) {
        console.error('Could not update the offline saved-listings account marker:', error)
      }
    }

    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) {
        console.error('Could not read the current session for offline listings:', error)
        return
      }
      if (active) updateUserMarker(data.session?.user.id ?? null)
    })

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        updateUserMarker(session?.user.id ?? null)
      }
    })

    return () => {
      active = false
      authListener.subscription.unsubscribe()
    }
  }, [])

  return null
}
