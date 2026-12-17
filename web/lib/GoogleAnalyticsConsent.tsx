'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useState, useSyncExternalStore } from 'react'

type ConsentChoice = 'accepted' | 'rejected'
type ConsentSnapshot = ConsentChoice | 'pending'
type AnalyticsArguments = [string, ...unknown[]]

declare global {
  interface Window {
    dataLayer?: AnalyticsArguments[]
    gtag?: (...args: AnalyticsArguments) => void
  }
}

const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID
const CONSENT_STORAGE_KEY = 'mtaa-analytics-consent'
const CONSENT_CHANGE_EVENT = 'mtaa-analytics-consent-changed'
let inMemoryConsent: ConsentChoice | undefined

function subscribeToConsent(callback: () => void) {
  window.addEventListener('storage', callback)
  window.addEventListener(CONSENT_CHANGE_EVENT, callback)
  return () => {
    window.removeEventListener('storage', callback)
    window.removeEventListener(CONSENT_CHANGE_EVENT, callback)
  }
}

function getConsentSnapshot(): ConsentSnapshot {
  if (inMemoryConsent) return inMemoryConsent
  try {
    const savedChoice = window.localStorage.getItem(CONSENT_STORAGE_KEY)
    return savedChoice === 'accepted' || savedChoice === 'rejected' ? savedChoice : 'pending'
  } catch (error) {
    console.error('Could not read analytics consent:', error)
    return 'pending'
  }
}

function getServerConsentSnapshot(): ConsentSnapshot {
  return 'pending'
}

export default function GoogleAnalyticsConsent() {
  const pathname = usePathname()
  const consent = useSyncExternalStore(subscribeToConsent, getConsentSnapshot, getServerConsentSnapshot)
  const [storageError, setStorageError] = useState('')

  useEffect(() => {
    if (!GA_MEASUREMENT_ID) return
    if (consent !== 'accepted') {
      window.gtag?.('consent', 'update', { analytics_storage: 'denied' })
      return
    }

    if (!window.gtag) {
      window.dataLayer = window.dataLayer ?? []
      window.gtag = (...args) => window.dataLayer?.push(args)
      window.gtag('consent', 'default', {
        analytics_storage: 'granted',
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
      })
      window.gtag('js', new Date())
      window.gtag('config', GA_MEASUREMENT_ID, {
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      })
      const script = document.createElement('script')
      script.id = 'mtaa-google-analytics'
      script.async = true
      script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_MEASUREMENT_ID)}`
      document.head.appendChild(script)
    } else {
      window.gtag('consent', 'update', { analytics_storage: 'granted' })
    }
  }, [consent])

  useEffect(() => {
    if (consent !== 'accepted' || !GA_MEASUREMENT_ID || !window.gtag) return
    window.gtag('event', 'page_view', {
      page_path: pathname,
      page_location: `${window.location.origin}${pathname}`,
      page_title: document.title,
    })
  }, [consent, pathname])

  useEffect(() => {
    if (consent !== 'accepted') return
    const page = pathname === '/' ? '/' : `/${pathname.split('/')[1]}`
    void fetch('/api/monitoring/activity', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ page }),
      keepalive: true,
    }).catch((error: unknown) => {
      console.error('Could not record opted-in page activity:', error)
    })
  }, [consent, pathname])

  if (!GA_MEASUREMENT_ID) return null

  function chooseConsent(choice: ConsentChoice) {
    try {
      window.localStorage.setItem(CONSENT_STORAGE_KEY, choice)
      inMemoryConsent = choice
      window.dispatchEvent(new Event(CONSENT_CHANGE_EVENT))
      setStorageError('')
    } catch (error) {
      console.error('Could not save analytics consent:', error)
      inMemoryConsent = 'rejected'
      window.dispatchEvent(new Event(CONSENT_CHANGE_EVENT))
      setStorageError('Your browser could not save this choice. Analytics will stay off.')
    }
  }

  return consent === 'pending' ? (
    <aside aria-label="Analytics preferences" className="fixed bottom-4 left-4 z-[110] w-[min(24rem,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl">
      <h2 className="font-bold">Help us improve MTAA</h2>
      <p className="mt-1 text-sm leading-5 text-slate-600">Optional Google Analytics measures site visits. It is off unless you accept. Search terms and account details are not sent as page URLs.</p>
      {storageError && <p role="alert" className="mt-2 text-xs text-amber-800">{storageError}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => chooseConsent('accepted')} className="rounded-lg bg-emerald-800 px-3 py-2 text-sm font-semibold text-white">Accept analytics</button>
        <button type="button" onClick={() => chooseConsent('rejected')} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-800">Reject</button>
      </div>
    </aside>
  ) : (
    <button
      type="button"
      onClick={() => {
        inMemoryConsent = undefined
        try {
          window.localStorage.removeItem(CONSENT_STORAGE_KEY)
        } catch (error) {
          console.error('Could not reopen analytics preferences:', error)
          inMemoryConsent = 'rejected'
          setStorageError('Your browser could not reopen these preferences. Analytics will stay off.')
        }
        window.dispatchEvent(new Event(CONSENT_CHANGE_EVENT))
      }}
      className="fixed bottom-4 left-4 z-[110] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-lg"
    >
      Privacy settings
    </button>
  )
}
