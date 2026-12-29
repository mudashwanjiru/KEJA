'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import PublicHeader from '@/lib/PublicHeader'
import { getErrorMessage } from '@/lib/errors'
import { supabase } from '@/lib/supabase'

interface PropertyOffer {
  id: string
  property_id: string
  proposed_rent: number
  desired_move_in: string
  message: string
  status: 'pending' | 'accepted' | 'declined'
  created_at: string
  rental_properties: { title: string; owner_id: string } | null
}

function formatKes(amount: number) {
  return `KSh ${new Intl.NumberFormat('en-KE').format(amount)}`
}

export default function OffersPage() {
  const [offers, setOffers] = useState<PropertyOffer[]>([])
  const [userId, setUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [updatingId, setUpdatingId] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    async function loadOffers() {
      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) throw sessionError
        const currentUserId = sessionData.session?.user.id ?? null
        if (active) setUserId(currentUserId)
        if (!currentUserId) {
          if (active) setMessage('Sign in to view your rental offers.')
          return
        }

        const { data, error } = await supabase.from('rental_property_offers')
          .select('id,property_id,proposed_rent,desired_move_in,message,status,created_at,rental_properties(title,owner_id)')
          .order('created_at', { ascending: false })
          .limit(100)
        if (error) throw error
        if (active) setOffers((data ?? []) as unknown as PropertyOffer[])
      } catch (error) {
        if (active) setMessage(getErrorMessage(error))
      } finally {
        if (active) setLoading(false)
      }
    }
    void loadOffers()
    return () => { active = false }
  }, [])

  async function respondToOffer(offer: PropertyOffer, status: 'accepted' | 'declined') {
    setUpdatingId(offer.id)
    setMessage('')
    const { data, error } = await supabase.from('rental_property_offers')
      .update({ status })
      .eq('id', offer.id)
      .eq('status', 'pending')
      .select('id,status')
      .maybeSingle()
    if (error) {
      setMessage(getErrorMessage(error))
    } else if (!data) {
      setMessage('This offer could not be updated. Refresh the page and check its latest status.')
    } else {
      setOffers((current) => current.map((item) => item.id === offer.id ? { ...item, status } : item))
    }
    setUpdatingId(null)
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <PublicHeader />
      <section id="main-content" className="mx-auto max-w-4xl px-5 py-8">
        <h1 className="text-3xl font-bold">Rental offers</h1>
        <p className="mt-2 text-sm text-slate-600">Review offers you have sent and proposals owners have received. Offers are non-binding.</p>
        {!userId && !loading && <p className="mt-5 rounded-lg bg-blue-50 p-4 text-sm text-blue-900">{message} <Link href="/dashboard" className="font-semibold underline">Sign in</Link></p>}
        {userId && message && <p role="status" className="mt-5 rounded-lg bg-blue-50 p-4 text-sm text-blue-900">{message}</p>}
        {loading ? <p role="status" className="py-12 text-center text-slate-600">Loading offers…</p>
          : userId && offers.length === 0 ? <p className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-600">No rental offers yet. Open a rental listing to propose rent and a move-in date.</p>
            : <div className="mt-6 space-y-4">{offers.map((offer) => {
              const isOwner = offer.rental_properties?.owner_id === userId
              return (
                <article key={offer.id} className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-emerald-800">{isOwner ? 'Received offer' : 'Your offer'}</p>
                      <h2 className="mt-1 text-lg font-bold">{offer.rental_properties?.title ?? 'Rental listing'}</h2>
                      <Link href={`/properties/${offer.property_id}`} className="mt-1 inline-block text-sm font-semibold text-blue-700 underline">Open listing</Link>
                    </div>
                    <span className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${offer.status === 'pending' ? 'bg-amber-100 text-amber-900' : offer.status === 'accepted' ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-200 text-slate-700'}`}>{offer.status}</span>
                  </div>
                  <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                    <div><dt className="text-slate-500">Proposed monthly rent</dt><dd className="font-bold">{formatKes(Number(offer.proposed_rent))}</dd></div>
                    <div><dt className="text-slate-500">Preferred move-in</dt><dd className="font-semibold">{new Date(`${offer.desired_move_in}T00:00:00`).toLocaleDateString('en-KE')}</dd></div>
                  </dl>
                  {offer.message && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{offer.message}</p>}
                  <p className="mt-3 text-xs text-slate-500">Sent {new Date(offer.created_at).toLocaleString('en-KE')}. This proposal is non-binding; confirm terms directly with the other party.</p>
                  {isOwner && offer.status === 'pending' && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button type="button" disabled={updatingId === offer.id} onClick={() => void respondToOffer(offer, 'accepted')} className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Accept offer</button>
                      <button type="button" disabled={updatingId === offer.id} onClick={() => void respondToOffer(offer, 'declined')} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">Decline</button>
                    </div>
                  )}
                </article>
              )
            })}</div>}
      </section>
    </main>
  )
}
