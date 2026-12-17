'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { FormEvent, useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { getErrorMessage } from '@/lib/errors'

type LoginStep = 'credentials' | 'verify' | 'enroll'

export default function AdminLoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<LoginStep>('credentials')
  const [factorId, setFactorId] = useState('')
  const [challengeId, setChallengeId] = useState('')
  const [qrCode, setQrCode] = useState('')
  const [secret, setSecret] = useState('')
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  const nextPath = useCallback(() => {
    const requested = new URLSearchParams(window.location.search).get('next')
    if (!requested) return '/admin'
    try {
      const destination = new URL(requested, window.location.origin)
      return destination.origin === window.location.origin
        ? `${destination.pathname}${destination.search}${destination.hash}`
        : '/admin'
    } catch {
      return '/admin'
    }
  }, [])

  async function beginTotpVerification(id: string) {
    const challenge = await supabase.auth.mfa.challenge({ factorId: id })
    if (challenge.error) throw challenge.error
    setFactorId(id)
    setChallengeId(challenge.data.id)
    setStep('verify')
  }

  useEffect(() => {
    let active = true
    const reason = new URLSearchParams(window.location.search).get('reason')
    if (reason === 'inactive') {
      queueMicrotask(() => {
        if (active) setMessage('Your secure admin session was locked after 30 minutes of inactivity.')
      })
    }
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active || !data.session) return
      const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      if (!assurance.error && assurance.data.currentLevel === 'aal2') {
        router.replace(nextPath())
      }
    })
    return () => { active = false }
  }, [nextPath, router])

  async function handleCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setMessage('')
    try {
      const normalizedEmail = email.trim().toLowerCase()
      setEmail(normalizedEmail)
      const { data, error } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password })
      if (error) throw error
      if (!data.session) throw new Error('The sign-in session could not be created.')

      const role = await supabase.from('platform_user_roles')
        .select('role')
        .eq('user_id', data.user.id)
        .eq('role', 'admin')
        .maybeSingle()
      if (role.error) throw role.error
      if (!role.data) {
        await supabase.auth.signOut()
        throw new Error('This account is not authorized for the MTAA admin workspace.')
      }

      const factors = await supabase.auth.mfa.listFactors()
      if (factors.error) throw factors.error
      const verifiedFactor = factors.data.totp.find((factor) => factor.status === 'verified')

      if (!verifiedFactor) {
        const enrollment = await supabase.auth.mfa.enroll({
          factorType: 'totp',
          friendlyName: 'MTAA Admin Authenticator',
        })
        if (enrollment.error) throw enrollment.error
        setFactorId(enrollment.data.id)
        setQrCode(enrollment.data.totp.qr_code)
        setSecret(enrollment.data.totp.secret)
        setStep('enroll')
        setMessage('Set up an authenticator app. This is required for every MTAA admin session.')
        return
      }

      await beginTotpVerification(verifiedFactor.id)
    } catch (error) {
      setMessage(getErrorMessage(error))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setMessage('')
    try {
      const verification = await supabase.auth.mfa.verify({
        factorId,
        challengeId,
        code: code.trim(),
      })
      if (verification.error) throw verification.error
      await supabase.rpc('record_admin_audit_event', {
        p_action: 'admin_sign_in',
        p_details: { method: 'password_totp' },
      })
      router.replace(nextPath())
    } catch (error) {
      setMessage(getErrorMessage(error))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setMessage('')
    try {
      const challenge = await supabase.auth.mfa.challenge({ factorId })
      if (challenge.error) throw challenge.error
      const verification = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.data.id,
        code: code.trim(),
      })
      if (verification.error) throw verification.error
      await supabase.rpc('record_admin_audit_event', {
        p_action: 'admin_sign_in',
        p_details: { method: 'password_totp_enrollment' },
      })
      setMessage('Authenticator enrolled. Opening the admin workspace…')
      router.replace(nextPath())
    } catch (error) {
      setMessage(getErrorMessage(error))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-slate-950 px-5 py-10 text-slate-900">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl sm:p-8">
        <Link href="/" className="text-sm font-black tracking-tight text-emerald-800">MTAA / Administration</Link>
        <h1 className="mt-5 text-3xl font-black tracking-tight">Secure admin access</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Administrators use a dedicated sign-in with password and authenticator verification.
        </p>

        {message && <p role="alert" className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">{message}</p>}

        {step === 'credentials' && (
          <form onSubmit={handleCredentials} className="mt-6 space-y-4">
            <label className="block text-sm font-semibold">Administrator email
              <input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-3" />
            </label>
            <label className="block text-sm font-semibold">Password
              <div className="mt-1.5 flex rounded-lg border border-slate-300 focus-within:border-emerald-700 focus-within:ring-2 focus-within:ring-emerald-100">
                <input type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="min-w-0 flex-1 rounded-l-lg px-3 py-3 outline-none" />
                <button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? 'Hide password' : 'Show password'} className="rounded-r-lg px-3 text-xs font-bold text-slate-600">
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </label>
            <button type="submit" disabled={submitting} className="w-full rounded-lg bg-emerald-900 px-4 py-3 font-bold text-white disabled:opacity-60">
              {submitting ? 'Checking access…' : 'Continue securely'}
            </button>
          </form>
        )}

        {step === 'verify' && (
          <form onSubmit={handleVerify} className="mt-6 space-y-4">
            <label className="block text-sm font-semibold">Authenticator code
              <input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} placeholder="6-digit code" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-3 text-center text-xl tracking-[0.4em]" />
            </label>
            <button type="submit" disabled={submitting} className="w-full rounded-lg bg-emerald-900 px-4 py-3 font-bold text-white disabled:opacity-60">
              {submitting ? 'Verifying…' : 'Verify and enter workspace'}
            </button>
          </form>
        )}

        {step === 'enroll' && (
          <form onSubmit={handleEnrollment} className="mt-6 space-y-4">
            {qrCode && <Image src={qrCode} alt="Authenticator setup QR code" width={192} height={192} unoptimized className="mx-auto size-48 rounded-lg border border-slate-200" />}
            {secret && <p className="break-all rounded-lg bg-slate-100 p-3 text-center text-xs">Manual key: <strong>{secret}</strong></p>}
            <label className="block text-sm font-semibold">Code from authenticator app
              <input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} placeholder="6-digit code" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-3 text-center text-xl tracking-[0.4em]" />
            </label>
            <button type="submit" disabled={submitting} className="w-full rounded-lg bg-emerald-900 px-4 py-3 font-bold text-white disabled:opacity-60">
              {submitting ? 'Enrolling…' : 'Complete secure setup'}
            </button>
          </form>
        )}

        <Link href="/" className="mt-6 block text-center text-sm font-semibold text-slate-600 underline">Return to MTAA marketplace</Link>
      </section>
    </main>
  )
}
