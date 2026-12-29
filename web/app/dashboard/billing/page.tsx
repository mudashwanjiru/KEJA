'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { getErrorMessage } from '@/lib/errors'
import {
  getSubscriptionErrorMessage,
  SUBSCRIPTION_PLAN_LABELS,
  SUBSCRIPTION_PLAN_PRICES,
  type PaidSubscriptionPlan,
} from '@/lib/subscription'

interface PaymentStatusResponse {
  status?: 'pending' | 'paid' | 'failed'
  error?: string
  missingSettings?: string[]
  paymentId?: string
  checkoutUrl?: string
  message?: string
}

interface SubscriptionInfo {
  activeUntil: string | null
  plan: 'starter' | PaidSubscriptionPlan | null
  freeMonthUsed: boolean
}

async function getSubscriptionInfo(userId: string): Promise<SubscriptionInfo> {
  const { data, error } = await supabase
    .from('subscriptions')
    .select('active_until,plan,free_month_used_at')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) throw error
  const plan = data?.plan === 'starter' || data?.plan === 'pro' || data?.plan === 'premier'
    ? data.plan
    : null
  return {
    activeUntil: data?.active_until ?? null,
    plan,
    freeMonthUsed: Boolean(data?.free_month_used_at),
  }
}

export default function BillingPage() {
  const [userId, setUserId] = useState<string | null>(null)
  const [accessToken, setAccessToken] = useState<string | null>(null)
  const [authChecking, setAuthChecking] = useState(true)
  const [subscriptionChecking, setSubscriptionChecking] = useState(false)
  const [activeUntil, setActiveUntil] = useState<string | null>(null)
  const [subscriptionPlan, setSubscriptionPlan] = useState<SubscriptionInfo['plan']>(null)
  const [freeMonthUsed, setFreeMonthUsed] = useState(false)
  const [hasActiveSubscription, setHasActiveSubscription] = useState(false)
  const [selectedPlan, setSelectedPlan] = useState<PaidSubscriptionPlan>('pro')
  const [startingFreeMonth, setStartingFreeMonth] = useState(false)
  const [phoneNumber, setPhoneNumber] = useState('')
  const [checkoutEmail, setCheckoutEmail] = useState('')
  const [paymentGateway, setPaymentGateway] = useState<'mpesa' | 'pesapal'>('mpesa')
  const [paymentId, setPaymentId] = useState<string | null>(null)
  const [paymentStatus, setPaymentStatus] = useState<'idle' | 'pending' | 'paid' | 'failed'>('idle')
  const [startingPayment, setStartingPayment] = useState(false)
  const [checkingPayment, setCheckingPayment] = useState(false)
  const [showMpesaCancellationInstructions, setShowMpesaCancellationInstructions] = useState(false)
  const [message, setMessage] = useState('')
  const [hasError, setHasError] = useState(false)

  useEffect(() => {
    let isMounted = true

    supabase.auth.getSession().then(async ({ data, error }) => {
      if (!isMounted) return
      if (error) {
        setMessage(`Could not check sign-in status: ${error.message}`)
        setHasError(true)
        setAuthChecking(false)
        return
      }

      const session = data.session
      setUserId(session?.user.id ?? null)
      setAccessToken(session?.access_token ?? null)
      setCheckoutEmail(session?.user.email ?? '')
      setAuthChecking(false)
      if (!session) return

      setSubscriptionChecking(true)
      try {
        const subscription = await getSubscriptionInfo(session.user.id)
        if (isMounted) {
          setActiveUntil(subscription.activeUntil)
          setSubscriptionPlan(subscription.plan)
          setFreeMonthUsed(subscription.freeMonthUsed)
          setHasActiveSubscription(
            subscription.activeUntil !== null && new Date(subscription.activeUntil).getTime() > Date.now(),
          )
        }
      } catch (subscriptionError) {
        if (isMounted) {
          setMessage(getSubscriptionErrorMessage(subscriptionError))
          setHasError(true)
        }
      } finally {
        if (isMounted) setSubscriptionChecking(false)
      }
    })

    return () => {
      isMounted = false
    }
  }, [])

  const checkPayment = useCallback(async (id: string, gateway: 'mpesa' | 'pesapal' = paymentGateway) => {
    if (!accessToken || !userId) return

    setCheckingPayment(true)
    setPaymentId(id)
    setPaymentGateway(gateway)
    setPaymentStatus('pending')
    setMessage(gateway === 'mpesa'
      ? 'Waiting for M-Pesa confirmation...'
      : 'Checking Pesapal for your card or bank payment...')
    setHasError(false)

    try {
      const response = await fetch(`/api/payments/${gateway}/status?id=${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: 'no-store',
      })
      const result = await response.json() as PaymentStatusResponse

      if (!response.ok) throw new Error(result.error || 'Could not check payment status.')
      if (result.status === 'paid') {
        setPaymentStatus('paid')
        setMessage('Payment confirmed. Your subscription is active.')
        const subscription = await getSubscriptionInfo(userId)
        setActiveUntil(subscription.activeUntil)
        setSubscriptionPlan(subscription.plan)
        setFreeMonthUsed(subscription.freeMonthUsed)
        setHasActiveSubscription(
          subscription.activeUntil !== null && new Date(subscription.activeUntil).getTime() > Date.now(),
        )
        return
      }
      if (result.status === 'failed') {
        setPaymentStatus('failed')
        setMessage(gateway === 'mpesa'
          ? 'M-Pesa reported that this request failed. Check your phone, then send another prompt if you still need to pay.'
          : 'Pesapal did not complete the payment. You can try checkout again.')
        setHasError(true)
        return
      }

      setPaymentStatus('pending')
      setMessage(result.message || 'Payment is still being confirmed. Check your phone, then check the status again shortly.')
    } catch (error) {
      setMessage(getErrorMessage(error))
      setHasError(true)
    } finally {
      setCheckingPayment(false)
    }
  }, [accessToken, userId, paymentGateway])

  useEffect(() => {
    if (!paymentId || paymentStatus !== 'pending' || !accessToken) return

    const interval = window.setInterval(() => {
      void checkPayment(paymentId, paymentGateway)
    }, 5000)

    return () => window.clearInterval(interval)
  }, [accessToken, checkPayment, paymentGateway, paymentId, paymentStatus])

  useEffect(() => {
    if (!accessToken || !userId || typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const returnedPaymentId = params.get('pesapal') === 'return' ? params.get('id') : null
    if (!returnedPaymentId || !/^[0-9a-f-]{36}$/i.test(returnedPaymentId)) return
    const timer = window.setTimeout(() => {
      void checkPayment(returnedPaymentId, 'pesapal')
    }, 0)
    window.history.replaceState({}, '', window.location.pathname)
    return () => window.clearTimeout(timer)
  }, [accessToken, userId, checkPayment])

  const handleSubscribe = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!accessToken) return

    setStartingPayment(true)
    setMessage('')
    setHasError(false)

    try {
      if (paymentGateway === 'pesapal') {
        const response = await fetch('/api/payments/pesapal/start', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ email: checkoutEmail, plan: selectedPlan }),
        })
        const result = await response.json() as PaymentStatusResponse
        if (result.paymentId) {
          setPaymentId(result.paymentId)
          setPaymentGateway('pesapal')
          setPaymentStatus('pending')
        }
        if (result.checkoutUrl) {
          window.location.assign(result.checkoutUrl)
          return
        }
        if (!response.ok) throw new Error(result.error || 'Could not start Pesapal checkout.')
        throw new Error(result.error || 'Pesapal did not return a checkout link.')
      }

      const response = await fetch('/api/payments/mpesa/start', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ phoneNumber, plan: selectedPlan }),
      })
      const result = await response.json() as PaymentStatusResponse & { message?: string }

      if (!response.ok) {
        if (result.paymentId) {
          setPaymentId(result.paymentId)
          setPaymentStatus('pending')
          setMessage(result.error || 'A payment request is still pending.')
          setHasError(true)
          return
        }

        const missingSettingsMessage = result.missingSettings?.length
          ? ` Missing server settings: ${result.missingSettings.join(', ')}.`
          : ''
        throw new Error(`${result.error || 'Could not start M-Pesa payment.'}${missingSettingsMessage}`)
      }

      setMessage(result.message || 'Check your phone and enter your M-Pesa PIN.')
      if (result.paymentId) await checkPayment(result.paymentId, 'mpesa')
    } catch (error) {
      setMessage(getErrorMessage(error))
      setHasError(true)
    } finally {
      setStartingPayment(false)
    }
  }

  const startFreeMonth = async () => {
    if (!accessToken) return
    setStartingFreeMonth(true)
    setMessage('')
    setHasError(false)
    try {
      const response = await fetch('/api/payments/subscription/trial', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      const result = await response.json() as { activeUntil?: string; error?: string }
      if (!response.ok) throw new Error(result.error || 'Could not start the free month.')
      if (!result.activeUntil) throw new Error('The free month started, but its expiry date was not returned.')
      setActiveUntil(result.activeUntil)
      setSubscriptionPlan('starter')
      setFreeMonthUsed(true)
      setHasActiveSubscription(new Date(result.activeUntil).getTime() > Date.now())
      setMessage('Your free Starter month is active. You can post unlimited listings until it expires.')
    } catch (error) {
      setMessage(getErrorMessage(error))
      setHasError(true)
    } finally {
      setStartingFreeMonth(false)
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-4">
          <Link href="/" className="text-lg font-black tracking-tight text-emerald-950">MTAA</Link>
          <Link href="/dashboard" className="text-sm font-medium text-slate-700 hover:text-blue-700">Dashboard</Link>
        </div>
      </header>

      <section className="mx-auto max-w-3xl px-6 py-10">
        <h1 className="text-3xl font-bold tracking-tight">Listing subscription</h1>

        {message && (
          <p
            role={hasError ? 'alert' : 'status'}
            className={`mt-5 rounded-md px-4 py-3 text-sm ${hasError ? 'bg-red-50 text-red-800' : 'bg-green-50 text-green-800'}`}
          >
            {message}
          </p>
        )}

        {authChecking ? (
          <p className="mt-8 text-slate-600">Checking sign-in...</p>
        ) : !userId ? (
          <div className="mt-8 border-t border-slate-200 pt-6">
            <p className="text-slate-700">Sign in or register before subscribing.</p>
            <Link href="/dashboard" className="mt-4 inline-block rounded-md bg-blue-700 px-5 py-3 font-semibold text-white hover:bg-blue-800">
              Continue to sign in
            </Link>
          </div>
        ) : subscriptionChecking ? (
          <p className="mt-8 text-slate-600">Checking subscription...</p>
        ) : hasActiveSubscription ? (
          <div className="mt-8 border-t border-slate-200 pt-6">
            <p className="font-semibold text-green-800">
              Your {subscriptionPlan === 'starter' ? 'Starter' : subscriptionPlan ? SUBSCRIPTION_PLAN_LABELS[subscriptionPlan] : 'listing'} access is active.
            </p>
            <p className="mt-2 text-sm text-slate-600">Access through {activeUntil ? new Date(activeUntil).toLocaleDateString() : ''}.</p>
            <p className="mt-2 text-sm text-slate-600">Post unlimited listings during your active month. Renewals are manual.</p>
            <Link href="/dashboard" className="mt-5 inline-block rounded-md bg-blue-700 px-5 py-3 font-semibold text-white hover:bg-blue-800">
              Continue to dashboard
            </Link>
          </div>
        ) : (
          <div className="mt-8 max-w-xl border-t border-slate-200 pt-6">
            <h2 className="text-lg font-semibold">Choose your listing plan</h2>
            <p className="mt-2 text-sm text-slate-600">
              {freeMonthUsed
                ? 'Your free month has been used. Choose Pro or Premier to continue posting. Payments and renewals are manual.'
                : 'Start free with Starter, or choose Pro or Premier now. Paid plans include monthly listing promotions.'}
            </p>
            <fieldset className="mt-5 grid gap-3 sm:grid-cols-2">
              <legend className="sr-only">Choose a subscription plan</legend>
              {!freeMonthUsed && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                  <p className="font-bold">Starter</p>
                  <p className="mt-1 text-xl font-black">Free <span className="text-sm font-medium text-slate-600">/ first month</span></p>
                  <p className="mt-2 text-sm text-slate-700">Unlimited listings. No included promotion boosts.</p>
                  <button
                    type="button"
                    onClick={() => void startFreeMonth()}
                    disabled={startingFreeMonth || startingPayment || paymentStatus === 'pending'}
                    className="mt-4 rounded-md bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {startingFreeMonth ? 'Starting free month...' : 'Start free Starter month'}
                  </button>
                </div>
              )}
              {(['pro', 'premier'] as const).map((plan) => (
                <label key={plan} className={`cursor-pointer rounded-xl border p-4 ${selectedPlan === plan ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-100' : 'border-slate-200 bg-white'}`}>
                  <input
                    type="radio"
                    name="subscription-plan"
                    value={plan}
                    checked={selectedPlan === plan}
                    onChange={() => setSelectedPlan(plan)}
                    disabled={startingFreeMonth || startingPayment || checkingPayment || paymentStatus === 'pending'}
                    className="sr-only"
                  />
                  <span className="block font-bold">{SUBSCRIPTION_PLAN_LABELS[plan]}</span>
                  <span className="mt-1 block text-xl font-black">KES {SUBSCRIPTION_PLAN_PRICES[plan].toLocaleString()}<span className="text-sm font-medium text-slate-600"> / month</span></span>
                  <span className="mt-2 block text-sm text-slate-600">Unlimited listings</span>
                  <span className="mt-1 block text-sm font-semibold text-amber-800">
                    {plan === 'pro' ? '1 included 30-day boost per month' : '3 included 30-day boosts per month'}
                  </span>
                </label>
              ))}
            </fieldset>

            <form onSubmit={handleSubscribe} className="mt-6 space-y-4">
              <fieldset className="space-y-3">
                <legend className="mb-2 text-sm font-semibold">Choose a payment method</legend>
                <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 bg-white p-4">
                  <input
                    type="radio"
                    name="payment-method"
                    value="mpesa"
                    checked={paymentGateway === 'mpesa'}
                    onChange={() => setPaymentGateway('mpesa')}
                    className="mt-1"
                  />
                  <span><span className="block font-semibold">M-Pesa prompt</span><span className="mt-1 block text-sm text-slate-600">Receive a Daraja STK prompt on your phone and enter your M-Pesa PIN.</span></span>
                </label>
                <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 bg-white p-4">
                  <input
                    type="radio"
                    name="payment-method"
                    value="pesapal"
                    checked={paymentGateway === 'pesapal'}
                    onChange={() => setPaymentGateway('pesapal')}
                    className="mt-1"
                  />
                  <span><span className="block font-semibold">Card or bank payment</span><span className="mt-1 block text-sm text-slate-600">Continue to Pesapal’s secure checkout. Available methods depend on the merchant account.</span></span>
                </label>
              </fieldset>

              {paymentGateway === 'mpesa' ? <div>
                <label htmlFor="mpesa-phone" className="mb-1 block text-sm font-semibold">M-Pesa phone number</label>
                <input
                  id="mpesa-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="07XXXXXXXX or 2547XXXXXXXX"
                  value={phoneNumber}
                  onChange={(event) => setPhoneNumber(event.target.value)}
                  required
                  className="w-full rounded-md border border-slate-300 bg-white px-4 py-3 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div> : <div>
                <label htmlFor="checkout-email" className="mb-1 block text-sm font-semibold">Email for your Pesapal receipt</label>
                <input
                  id="checkout-email"
                  type="email"
                  autoComplete="email"
                  value={checkoutEmail}
                  onChange={(event) => setCheckoutEmail(event.target.value)}
                  required
                  className="w-full rounded-md border border-slate-300 bg-white px-4 py-3 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>}

              <button
                type="submit"
                disabled={startingFreeMonth || startingPayment || checkingPayment || paymentStatus === 'pending'}
                className="rounded-md bg-green-700 px-5 py-3 font-semibold text-white hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {startingPayment
                  ? paymentGateway === 'mpesa' ? 'Starting M-Pesa...' : 'Opening secure checkout...'
                  : paymentGateway === 'mpesa'
                    ? paymentStatus === 'failed' ? 'Send another M-Pesa prompt' : `Pay KES ${SUBSCRIPTION_PLAN_PRICES[selectedPlan].toLocaleString()} with M-Pesa`
                    : paymentStatus === 'failed' ? 'Try card / bank checkout again' : `Pay KES ${SUBSCRIPTION_PLAN_PRICES[selectedPlan].toLocaleString()} by card / bank`}
              </button>
            </form>

            {paymentId && paymentStatus === 'pending' && !checkingPayment && (
              <>
                <button
                  type="button"
                  onClick={() => void checkPayment(paymentId)}
                  className="mt-4 text-sm font-semibold text-blue-700 underline"
                >
                  Check payment status
                </button>
                {paymentGateway === 'mpesa' && (
                  <div className="mt-3">
                    <button
                      type="button"
                      aria-expanded={showMpesaCancellationInstructions}
                      aria-controls="mpesa-cancellation-instructions"
                      onClick={() => setShowMpesaCancellationInstructions((shown) => !shown)}
                      className="text-sm font-semibold text-slate-700 underline"
                    >
                      {showMpesaCancellationInstructions ? 'Hide cancellation steps' : 'How to cancel the prompt'}
                    </button>
                    {showMpesaCancellationInstructions && (
                      <div
                        id="mpesa-cancellation-instructions"
                        role="note"
                        className="mt-2 rounded-md bg-amber-50 p-3 text-sm text-amber-950"
                      >
                        <p>
                          Cancel or reject the prompt on your phone; this site cannot cancel it remotely. Afterward, check the result here. The request stays pending until M-Pesa confirms the cancellation. If you already entered your PIN, check the status before trying again.
                        </p>
                        <button
                          type="button"
                          onClick={() => void checkPayment(paymentId, 'mpesa')}
                          className="mt-3 font-semibold underline"
                        >
                          I cancelled it on my phone — check result
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </section>
    </main>
  )
}