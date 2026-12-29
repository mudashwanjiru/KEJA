'use client'

import { useEffect, useRef, useState } from 'react'
import { useKejaLanguage } from '@/lib/language'

interface GalleryMedia {
  id: string
  media_type: 'image' | 'video'
  caption: string | null
  signedUrl?: string
}

export default function PropertyMediaGallery({ media, title }: { media: GalleryMedia[]; title: string }) {
  const { t } = useKejaLanguage()
  const images = media.filter((item) => item.media_type === 'image' && item.signedUrl)
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const touchStartX = useRef<number | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (activeIndex === null) {
      if (dialog.open) dialog.close()
    } else if (!dialog.open) {
      dialog.showModal()
    }
  }, [activeIndex])

  function movePhoto(offset: number) {
    setActiveIndex((current) => current === null ? null : (current + offset + images.length) % images.length)
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDialogElement>) {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      movePhoto(-1)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      movePhoto(1)
    }
  }

  const activeImage = activeIndex === null ? null : images[activeIndex]

  return (
    <>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {media.filter((item) => item.signedUrl).map((item) => {
          if (item.media_type === 'video') {
            return (
              <figure key={item.id} className="overflow-hidden rounded-xl bg-slate-950">
                <video src={item.signedUrl} controls preload="metadata" className="aspect-video w-full object-contain" />
                {item.caption && <figcaption className="bg-white px-3 py-2 text-sm text-slate-600">{item.caption}</figcaption>}
              </figure>
            )
          }
          const imageIndex = images.findIndex((image) => image.id === item.id)
          return (
            <figure key={item.id} className="overflow-hidden rounded-xl bg-slate-100">
              <button type="button" onClick={() => setActiveIndex(imageIndex)} aria-label={`${t('viewPhotoFullscreen')} ${imageIndex + 1}`} className="group relative block w-full cursor-zoom-in">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.signedUrl} alt={item.caption ?? title} loading="lazy" decoding="async" className="aspect-video w-full object-cover transition duration-300 group-hover:scale-[1.02]" />
                <span className="absolute bottom-3 right-3 rounded-full bg-slate-950/75 px-3 py-1.5 text-xs font-semibold text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">{t('viewPhotoFullscreen')}</span>
              </button>
              {item.caption && <figcaption className="bg-white px-3 py-2 text-sm text-slate-600">{item.caption}</figcaption>}
            </figure>
          )
        })}
      </div>

      <dialog
        ref={dialogRef}
        aria-label={t('propertyPhotoViewer')}
        onClose={() => setActiveIndex(null)}
        onKeyDown={handleKeyDown}
        onTouchStart={(event) => { touchStartX.current = event.touches[0]?.clientX ?? null }}
        onTouchEnd={(event) => {
          if (touchStartX.current === null) return
          const endX = event.changedTouches[0]?.clientX
          if (endX !== undefined) {
            const distance = endX - touchStartX.current
            if (Math.abs(distance) > 48) movePhoto(distance < 0 ? 1 : -1)
          }
          touchStartX.current = null
        }}
        onClick={(event) => { if (event.target === event.currentTarget) setActiveIndex(null) }}
        className="fixed inset-0 m-0 h-dvh max-h-dvh w-screen max-w-none overflow-hidden border-0 bg-slate-950/95 p-0 text-white backdrop:bg-slate-950/90"
      >
        {activeImage && (
          <div className="flex h-full flex-col">
            <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
              <p className="text-sm font-semibold text-white/80">{(activeIndex ?? 0) + 1} {t('photoOf')} {images.length}</p>
              <button type="button" autoFocus onClick={() => setActiveIndex(null)} aria-label={t('closePhotoViewer')} className="grid size-10 place-items-center rounded-full bg-white/10 text-2xl hover:bg-white/20">×</button>
            </div>
            <div className="relative flex min-h-0 flex-1 items-center justify-center px-3 pb-3 sm:px-16">
              {images.length > 1 && <button type="button" onClick={() => movePhoto(-1)} aria-label={t('previousPhoto')} className="absolute left-3 z-10 grid size-11 place-items-center rounded-full bg-white/15 text-2xl hover:bg-white/25 sm:left-6">‹</button>}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={activeImage.signedUrl} alt={activeImage.caption ?? title} className="max-h-full max-w-full object-contain" />
              {images.length > 1 && <button type="button" onClick={() => movePhoto(1)} aria-label={t('nextPhoto')} className="absolute right-3 z-10 grid size-11 place-items-center rounded-full bg-white/15 text-2xl hover:bg-white/25 sm:right-6">›</button>}
            </div>
            <div className="min-h-12 px-4 pb-5 text-center sm:px-8">
              <p className="text-sm text-white/90">{activeImage.caption || title}</p>
              {images.length > 1 && <p className="mt-1 text-xs text-white/60">{t('browsePhotosHint')}</p>}
            </div>
          </div>
        )}
      </dialog>
    </>
  )
}
