'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { useKejaLanguage } from '@/lib/language'
import { useLowDataMode } from '@/lib/LowDataMode'

const links = [
  { href: '/homes', label: 'Homes' },
  { href: '/services', label: 'Services' },
  { href: '/jobs', label: 'Jobs' },
  { href: '/search', label: 'Search' },
  { href: '/directory', label: 'Directory' },
  { href: '/community', label: 'Community' },
  { href: '/offers', label: 'Offers' },
]

export default function PublicHeader() {
  const pathname = usePathname()
  const { t } = useKejaLanguage()
  const { enabled: lowData, toggle: toggleLowData, error: lowDataError } = useLowDataMode()
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 shadow-sm backdrop-blur">
      <nav aria-label="Main navigation" className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <Link href="/" onClick={() => setMenuOpen(false)} className="flex items-center gap-2 text-xl font-black tracking-tight text-emerald-950">
          <span aria-hidden="true" className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-violet-700 via-fuchsia-700 to-rose-700 text-base text-white shadow-lg shadow-fuchsia-900/20">M</span>
          MTAA
        </Link>
        <button type="button" aria-expanded={menuOpen} aria-controls="public-primary-links" onClick={() => setMenuOpen((open) => !open)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-800 sm:hidden">
          {menuOpen ? 'Close menu' : 'Menu'}
        </button>
        <div id="public-primary-links" className={`${menuOpen ? 'flex' : 'hidden'} w-full flex-col gap-1 border-t border-slate-200 pt-3 sm:flex sm:w-auto sm:flex-row sm:items-center sm:gap-1 sm:border-0 sm:pt-0`}>
          {links.map((link) => {
            const active = pathname === link.href || pathname.startsWith(`${link.href}/`)
            return <Link key={link.href} href={link.href} onClick={() => setMenuOpen(false)} aria-current={active ? 'page' : undefined} className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${active ? 'bg-emerald-50 text-emerald-900' : 'text-slate-600 hover:bg-slate-50 hover:text-emerald-900'}`}>{link.label}</Link>
          })}
          <button type="button" onClick={toggleLowData} aria-pressed={lowData} className="rounded-lg px-3 py-2 text-left text-sm font-semibold text-slate-600 hover:bg-slate-50 hover:text-emerald-900">
            {t('lowData')}: {lowData ? t('on') : t('off')}
          </button>
          {lowDataError && <p role="status" className="px-3 text-xs text-rose-700">{lowDataError}</p>}
          <Link href="/dashboard" onClick={() => setMenuOpen(false)} className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 hover:text-emerald-900">Sign in</Link>
          <Link href="/landlord" onClick={() => setMenuOpen(false)} className="mt-1 rounded-lg bg-emerald-800 px-4 py-2.5 text-center text-sm font-bold text-white transition hover:bg-emerald-900 sm:mt-0">List with MTAA</Link>
        </div>
      </nav>
    </header>
  )
}
