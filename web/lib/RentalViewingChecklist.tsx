'use client'

import { useEffect, useState } from 'react'
import { useKejaLanguage } from '@/lib/language'

const CHECKLIST_ITEMS = [
  { id: 'water', label: 'checkWater' },
  { id: 'electricity', label: 'checkElectricity' },
  { id: 'locks', label: 'checkLocks' },
  { id: 'condition', label: 'checkCondition' },
  { id: 'network', label: 'checkNetwork' },
  { id: 'costs', label: 'checkCosts' },
  { id: 'lease', label: 'checkLease' },
] as const

type StorageMessageKey = '' | 'checklistStorageUnavailable' | 'checklistStorageUnreadable' | 'checklistStorageFailed'

export default function RentalViewingChecklist({ propertyId }: { propertyId: string }) {
  const { t } = useKejaLanguage()
  const [checked, setChecked] = useState<string[]>([])
  const [storageMessage, setStorageMessage] = useState<StorageMessageKey>('')
  const storageKey = `mtaa-viewing-checklist:${propertyId}`

  useEffect(() => {
    const timer = window.setTimeout(() => {
      let saved: string | null
      try {
        saved = window.localStorage.getItem(storageKey)
      } catch {
        setChecked([])
        setStorageMessage('checklistStorageUnavailable')
        return
      }
      if (!saved) {
        setChecked([])
        setStorageMessage('')
        return
      }
      try {
        const parsed: unknown = JSON.parse(saved)
        if (!Array.isArray(parsed)) throw new Error('Saved checklist is not a list.')
        setChecked(parsed.filter((value): value is string =>
          typeof value === 'string' && CHECKLIST_ITEMS.some((item) => item.id === value)
        ))
      } catch {
        setChecked([])
        setStorageMessage('checklistStorageUnreadable')
      }
    }, 0)
    return () => window.clearTimeout(timer)
  }, [storageKey])

  function updateChecklist(next: string[]) {
    setChecked(next)
    setStorageMessage('')
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      setStorageMessage('checklistStorageFailed')
    }
  }

  const progress = Math.round((checked.length / CHECKLIST_ITEMS.length) * 100)

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">{t('viewingChecklist')}</h2>
          <p className="mt-1 text-sm text-slate-600">{t('checklistIntro')}</p>
        </div>
        {checked.length > 0 && <button type="button" onClick={() => updateChecklist([])} className="shrink-0 text-xs font-semibold text-emerald-800 underline underline-offset-2">{t('resetChecklist')}</button>}
      </div>
      <div className="mt-4">
        <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Checklist completion" aria-valuemin={0} aria-valuemax={CHECKLIST_ITEMS.length} aria-valuenow={checked.length}>
          <div className="h-full rounded-full bg-emerald-700 transition-[width]" style={{ width: `${progress}%` }} />
        </div>
        <p className="mt-1 text-xs text-slate-500">{checked.length} / {CHECKLIST_ITEMS.length} {t('checked')}</p>
      </div>
      <ul className="mt-3 space-y-1">
        {CHECKLIST_ITEMS.map((item) => (
          <li key={item.id}>
            <label className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-2 text-sm text-slate-700 transition hover:bg-slate-50">
              <input type="checkbox" checked={checked.includes(item.id)} onChange={(event) => {
                const next = event.target.checked
                  ? [...checked, item.id]
                  : checked.filter((value) => value !== item.id)
                updateChecklist(next)
              }} className="mt-0.5 size-4 shrink-0 accent-emerald-800" />
              {t(item.label)}
            </label>
          </li>
        ))}
      </ul>
      {storageMessage && <p role="status" className="mt-2 text-xs text-amber-800">{t(storageMessage)}</p>}
      <p className="mt-3 border-t border-slate-100 pt-3 text-xs leading-5 text-slate-500">{t('checklistSafetyNote')}</p>
    </section>
  )
}
