'use client'

import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

export default function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname()
  const router = useRouter()
  const [authorized, setAuthorized] = useState(false)
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    if (pathname === '/admin/login') {
      return
    }

    let active = true
    let inactivityTimer: ReturnType<typeof setTimeout> | undefined
    const inactivityLimit = 30 * 60 * 1000

    const lockSession = async () => {
      await supabase.rpc('record_admin_audit_event', {
        p_action: 'admin_session_locked',
        p_details: { reason: 'inactivity', inactivity_limit_minutes: 30 },
      })
      await supabase.auth.signOut()
      if (active) router.replace('/admin/login?reason=inactive')
    }

    const resetInactivityTimer = () => {
      if (inactivityTimer) clearTimeout(inactivityTimer)
      inactivityTimer = setTimeout(() => { void lockSession() }, inactivityLimit)
    }

    const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const
    async function guard() {
      const { data: sessionData } = await supabase.auth.getSession()
      const session = sessionData.session
      if (!session) {
        if (active) router.replace(`/admin/login?next=${encodeURIComponent(pathname)}`)
        return
      }

      const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      if (assurance.error || assurance.data.currentLevel !== 'aal2') {
        if (active) router.replace(`/admin/login?next=${encodeURIComponent(pathname)}`)
        return
      }

      const role = await supabase.from('platform_user_roles')
        .select('role')
        .eq('user_id', session.user.id)
        .eq('role', 'admin')
        .maybeSingle()
      if (!active) return
      if (role.error || !role.data) {
        router.replace('/admin/login')
        return
      }
      setAuthorized(true)
      setChecking(false)
      resetInactivityTimer()
      activityEvents.forEach((eventName) => window.addEventListener(eventName, resetInactivityTimer, { passive: true }))
    }

    void guard()
    return () => {
      active = false
      if (inactivityTimer) clearTimeout(inactivityTimer)
      activityEvents.forEach((eventName) => window.removeEventListener(eventName, resetInactivityTimer))
    }
  }, [pathname, router])

  if (pathname === '/admin/login') return children
  if (checking) return (
    <main className="grid min-h-screen place-items-center bg-slate-950 text-white">
      <p role="status" className="text-sm font-semibold">Verifying secure administrator session…</p>
    </main>
  )
  if (!authorized) return null
  return children
}
