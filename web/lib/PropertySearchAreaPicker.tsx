'use client'

import { useEffect, useRef } from 'react'
import KejaMap, { type KejaMapMarker, type KejaMapPoint } from '@/lib/KejaMap'
import { useKejaLanguage } from '@/lib/language'

interface PropertySearchAreaPickerProps {
  markers: KejaMapMarker[]
  selectedArea: KejaMapPoint[]
  onAreaChange: (area: KejaMapPoint[]) => void
  onApply: () => void
  onClose: () => void
}

export default function PropertySearchAreaPicker({
  markers,
  selectedArea,
  onAreaChange,
  onApply,
  onClose,
}: PropertySearchAreaPickerProps) {
  const { t } = useKejaLanguage()
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      if (dialog?.open) dialog.close()
    }
  }, [])

  function close() {
    dialogRef.current?.close()
    onClose()
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="search-area-title"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      className="fixed inset-0 m-0 h-dvh max-h-dvh w-screen max-w-none overflow-auto border-0 bg-slate-50 p-0 text-slate-900 backdrop:bg-slate-950/60"
    >
      <div className="mx-auto flex min-h-full max-w-6xl flex-col p-4 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="search-area-title" className="text-xl font-bold">{t('areaMapTitle')}</h2>
            <p className="mt-1 text-sm text-slate-600">{t('areaMapInstructions')}</p>
          </div>
          <button type="button" onClick={close} aria-label={t('closeAreaSearch')} className="grid size-10 shrink-0 place-items-center rounded-full border border-slate-300 bg-white text-2xl">×</button>
        </div>
        <div className="mt-4 flex-1">
          <KejaMap
            markers={markers}
            className="h-[min(68dvh,720px)]"
            drawArea
            selectedArea={selectedArea}
            onAreaPointAdd={(point) => onAreaChange([...selectedArea, point])}
          />
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-600">{selectedArea.length} {t('boundaryPoints')} · {t('needThreePoints')}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onAreaChange([])} disabled={selectedArea.length === 0} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50">{t('clearOutline')}</button>
            <button type="button" onClick={close} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold">{t('cancel')}</button>
            <button type="button" onClick={() => { onApply(); close() }} disabled={selectedArea.length < 3} className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{t('searchThisArea')}</button>
          </div>
        </div>
      </div>
    </dialog>
  )
}
