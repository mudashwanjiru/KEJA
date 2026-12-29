'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { getErrorMessage } from '@/lib/errors'
import { supabase } from '@/lib/supabase'
import { getStallMediaValidationError, uploadStallMedia } from '@/lib/stallMedia'
import { MAX_LISTING_PHOTOS, MAX_LISTING_VIDEOS } from '@/lib/listingMedia'
import KejaMap from '@/lib/KejaMap'
import { isListingStale, LISTING_CONFIRMATION_INTERVAL_DAYS } from '@/lib/listingFreshness'
import AutomatedPublicationNotice from '@/lib/AutomatedPublicationNotice'
import {
  claimSubscriptionListingPromotion,
  getSubscriptionPromotionBalance,
  type SubscriptionPromotionBalance,
} from '@/lib/subscriptionPromotions'

interface Stall {
  id: string
  stall_number: string
  monthly_rent: number
  size_sqft: number | null
  status: string
  review_status: string
  auto_published_at: string | null
  location_label: string
  county: string | null
  town: string | null
  category: string
  featured_until: string | null
  latitude: number | null
  longitude: number | null
  last_confirmed_at: string
}

interface Inquiry {
  id: string
  stall_id: string
  applicant_id: string
  business_name: string
  contact_phone: string
  message: string
  status: 'pending' | 'contacted' | 'accepted' | 'declined'
  created_at: string
}

const formatKes = (amount: number) => `KSh ${new Intl.NumberFormat('en-KE').format(amount)}`

export default function CommercialLandlordDashboard() {
  const [user, setUser] = useState<User | null>(null)
  const [checkingAuth, setCheckingAuth] = useState(true)
  const [loading, setLoading] = useState(false)
  const [stalls, setStalls] = useState<Stall[]>([])
  const [inquiries, setInquiries] = useState<Inquiry[]>([])
  const [error, setError] = useState('')
  const [updatingInquiry, setUpdatingInquiry] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [pinEditingId, setPinEditingId] = useState<string | null>(null)
  const [selectedPin, setSelectedPin] = useState<{ latitude: number; longitude: number } | null>(null)
  const [savingPin, setSavingPin] = useState(false)
  const [promotionBalance, setPromotionBalance] = useState<SubscriptionPromotionBalance | null>(null)
  const [claimingPromotion, setClaimingPromotion] = useState<string | null>(null)
  const [uploadingMediaFor, setUploadingMediaFor] = useState<string | null>(null)
  const [deletingStallId, setDeletingStallId] = useState<string | null>(null)
  const [savingAvailabilityFor, setSavingAvailabilityFor] = useState<string | null>(null)
  const [currentTime, setCurrentTime] = useState<number | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => setCurrentTime(Date.now()), 0)
    return () => window.clearTimeout(timer)
  }, [])

  const loadDashboard = useCallback(async (ownerId: string) => {
    setLoading(true)
    setError('')
    try {
      const { data: stallRows, error: stallError } = await supabase
        .from('stalls')
        .select('id,stall_number,monthly_rent,size_sqft,status,review_status,auto_published_at,location_label,county,town,category,featured_until,last_confirmed_at')
        .eq('owner_id', ownerId)
        .order('stall_number')
      if (stallError) throw stallError
      const currentPromotionBalance = await getSubscriptionPromotionBalance()
      setPromotionBalance(currentPromotionBalance)
      const baseStalls = (stallRows ?? []) as Omit<Stall, 'latitude' | 'longitude'>[]
      const { data: mapPoints, error: mapPointsError } = baseStalls.length
        ? await supabase.rpc('commercial_stall_map_points', { stall_ids: baseStalls.map((stall) => stall.id) })
        : { data: [], error: null }
      if (mapPointsError) throw mapPointsError
      const mapPointById = new Map(((mapPoints ?? []) as Array<{
        stall_id: string
        latitude: number
        longitude: number
      }>).map((point) => [
        point.stall_id,
        { latitude: point.latitude, longitude: point.longitude },
      ]))
      const ownedStalls = baseStalls.map((stall) => ({
        ...stall,
        latitude: mapPointById.get(stall.id)?.latitude ?? null,
        longitude: mapPointById.get(stall.id)?.longitude ?? null,
      }))
      setStalls(ownedStalls)

      if (ownedStalls.length === 0) {
        setInquiries([])
        return
      }

      const { data: inquiryRows, error: inquiryError } = await supabase
        .from('stall_inquiries')
        .select('id,stall_id,applicant_id,business_name,contact_phone,message,status,created_at')
        .in('stall_id', ownedStalls.map((stall) => stall.id))
        .order('created_at', { ascending: false })
      if (inquiryError) throw inquiryError
      setInquiries((inquiryRows ?? []) as Inquiry[])
    } catch (loadError) {
      console.error('Could not load commercial landlord dashboard:', loadError)
      setError(`Could not load your stall dashboard: ${getErrorMessage(loadError)}`)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let isMounted = true
    async function checkSession() {
      try {
        const { data, error: authError } = await supabase.auth.getUser()
        if (authError) throw authError
        if (isMounted) {
          setUser(data.user)
          if (data.user) void loadDashboard(data.user.id)
        }
      } catch (authError) {
        console.error('Could not check landlord sign-in:', authError)
        if (isMounted) setError(`Could not check sign-in status: ${getErrorMessage(authError)}`)
      } finally {
        if (isMounted) setCheckingAuth(false)
      }
    }
    void checkSession()
    return () => { isMounted = false }
  }, [loadDashboard])

  async function updateInquiry(inquiryId: string, status: Inquiry['status']) {
    setUpdatingInquiry(inquiryId)
    setNotice('')
    try {
      const { error: updateError } = await supabase
        .from('stall_inquiries')
        .update({ status })
        .eq('id', inquiryId)
        .select('id')
        .single()
      if (updateError) throw updateError
      setInquiries((current) => current.map((inquiry) => inquiry.id === inquiryId ? { ...inquiry, status } : inquiry))
      setNotice('Application status updated.')
    } catch (updateError) {
      console.error('Could not update stall inquiry:', updateError)
      setNotice(`Could not update application: ${getErrorMessage(updateError)}`)
    } finally {
      setUpdatingInquiry(null)
    }
  }

  async function addStallMedia(stall: Stall, files: File[]) {
    if (!user || files.length === 0) return
    const validationError = getStallMediaValidationError(files)
    if (validationError) {
      setError(validationError)
      return
    }

    setUploadingMediaFor(stall.id)
    setError('')
    setNotice('')
    try {
      const { data: existingMedia, error: existingMediaError } = await supabase
        .from('stall_media')
        .select('media_type')
        .eq('stall_id', stall.id)
      if (existingMediaError) throw existingMediaError

      const existingPhotos = (existingMedia ?? []).filter((item) => item.media_type === 'image').length
      const existingVideos = (existingMedia ?? []).filter((item) => item.media_type === 'video').length
      const newPhotos = files.filter((file) => file.type.startsWith('image/')).length
      const newVideos = files.filter((file) => file.type.startsWith('video/')).length
      if (existingPhotos + newPhotos > MAX_LISTING_PHOTOS) {
        throw new Error(`This stall can have no more than ${MAX_LISTING_PHOTOS} photos.`)
      }
      if (existingVideos + newVideos > MAX_LISTING_VIDEOS) {
        throw new Error(`This stall can have no more than ${MAX_LISTING_VIDEOS} videos.`)
      }

      await uploadStallMedia(user.id, stall.id, files)
      setNotice(`Photos/videos added to ${stall.stall_number}.`)
      await loadDashboard(user.id)
    } catch (uploadError) {
      console.error('Could not add photos/videos to stall:', uploadError)
      setError(`Could not add photos/videos to ${stall.stall_number}: ${getErrorMessage(uploadError)}`)
    } finally {
      setUploadingMediaFor(null)
    }
  }

  async function deleteStall(stall: Stall) {
    if (!user || !window.confirm(
      `Permanently delete "${stall.stall_number}" at ${stall.location_label}? This also removes its applications and cannot be undone.`
    )) return

    setDeletingStallId(stall.id)
    setError('')
    setNotice('')
    try {
      const { data: mediaRows, error: mediaError } = await supabase
        .from('stall_media')
        .select('storage_path')
        .eq('stall_id', stall.id)
      if (mediaError) throw mediaError

      const { data: deletedRows, error: deleteError } = await supabase
        .from('stalls')
        .delete()
        .eq('id', stall.id)
        .eq('owner_id', user.id)
        .select('id')
      if (deleteError) throw deleteError
      if (!deletedRows?.length) throw new Error('The listing was not found or you do not have permission to delete it.')

      setStalls((current) => current.filter((item) => item.id !== stall.id))
      setInquiries((current) => current.filter((item) => item.stall_id !== stall.id))
      if (pinEditingId === stall.id) {
        setPinEditingId(null)
        setSelectedPin(null)
      }

      const mediaPaths = (mediaRows ?? []).map((item) => item.storage_path)
      if (mediaPaths.length > 0) {
        const { error: cleanupError } = await supabase.storage
          .from('commercial-stall-media')
          .remove(mediaPaths)
        if (cleanupError) {
          console.error('Stall was deleted, but its media could not be removed:', cleanupError)
          setNotice(`Listing deleted. Some photos/videos could not be cleaned up: ${getErrorMessage(cleanupError)}`)
          return
        }
      }
      setNotice(`Listing "${stall.stall_number}" deleted.`)
    } catch (deleteError) {
      console.error('Could not delete commercial stall:', deleteError)
      setError(`Could not delete "${stall.stall_number}": ${getErrorMessage(deleteError)}`)
    } finally {
      setDeletingStallId(null)
    }
  }

  async function updateAvailability(stall: Stall, status: 'vacant' | 'occupied') {
    if (!user || status === stall.status.toLowerCase()) return

    setSavingAvailabilityFor(stall.id)
    setError('')
    setNotice('')
    try {
      const { data, error: updateError } = await supabase
        .from('stalls')
        .update({ status })
        .eq('id', stall.id)
        .eq('owner_id', user.id)
        .select('id,status')
        .single()
      if (updateError) throw updateError

      setStalls((current) => current.map((item) => item.id === stall.id
        ? { ...item, status: data.status }
        : item))
      setNotice(`${stall.stall_number} marked ${status}.`)
    } catch (updateError) {
      console.error('Could not update stall availability:', updateError)
      setError(`Could not update ${stall.stall_number}: ${getErrorMessage(updateError)}`)
    } finally {
      setSavingAvailabilityFor(null)
    }
  }

  const confirmStallFreshness = async (stall: Stall) => {
    setNotice('')
    const { data, error: confirmError } = await supabase.rpc('confirm_keja_listing_freshness', {
      p_listing_type: 'stall',
      p_listing_id: stall.id,
    })
    if (confirmError) {
      setError(getErrorMessage(confirmError))
      return
    }
    setStalls((current) => current.map((item) => item.id === stall.id
      ? { ...item, last_confirmed_at: data }
      : item))
    setNotice(`Availability confirmed for ${stall.stall_number}.`)
    setError('')
  }

  const saveStallPin = async () => {
    if (!pinEditingId || !selectedPin) return
    const stallId = pinEditingId
    const point = selectedPin
    setSavingPin(true)
    setNotice('')
    setError('')
    try {
      const { error: saveError } = await supabase.rpc('set_commercial_stall_map_point', {
        p_stall_id: stallId,
        p_latitude: point.latitude,
        p_longitude: point.longitude,
      })
      if (saveError) throw saveError

      setStalls((current) => current.map((stall) => stall.id === stallId
        ? { ...stall, latitude: point.latitude, longitude: point.longitude }
        : stall))
      setNotice('Approximate map pin saved. Public map pins are rounded for privacy.')
      setPinEditingId(null)
      setSelectedPin(null)
    } catch (saveError) {
      console.error('Could not save commercial stall map pin:', saveError)
      setError(`Could not save approximate map pin: ${getErrorMessage(saveError)}`)
    } finally {
      setSavingPin(false)
    }
  }

  const applyIncludedPromotion = async (stallId: string) => {
    if (!user) return
    setClaimingPromotion(stallId)
    setNotice('')
    setError('')
    try {
      const result = await claimSubscriptionListingPromotion('stall', stallId)
      setNotice(`Included boost applied for 30 days. ${result.remaining} boost${result.remaining === 1 ? '' : 's'} remain this subscription month.`)
      await loadDashboard(user.id)
    } catch (promotionError) {
      setError(getErrorMessage(promotionError))
    } finally {
      setClaimingPromotion(null)
    }
  }

  const selectMapPoint = useCallback((point: { latitude: number; longitude: number }) => {
    setSelectedPin(point)
  }, [])

  const stallNames = new Map(stalls.map((stall) => [stall.id, stall.stall_number]))
  const pendingCount = inquiries.filter((inquiry) => inquiry.status === 'pending').length

  return (
    <main id="main-content" className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4">
          <Link href="/" className="text-lg font-black tracking-tight text-emerald-950">MTAA</Link>
          <nav aria-label="Landlord navigation" className="flex items-center gap-4 text-sm">
            <Link href="/" className="font-medium text-slate-600 hover:text-blue-700">Browse stalls</Link>
            <Link href="/dashboard" className="font-medium text-slate-600 hover:text-blue-700">Account</Link>
          </nav>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-5 py-10 sm:py-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-bold uppercase tracking-wider text-blue-700">Commercial landlord</p>
            <h1 className="mt-1 text-3xl font-extrabold tracking-tight sm:text-4xl">Stall dashboard</h1>
            <p className="mt-2 text-slate-600">Track your listings and respond to tenant inquiries.</p>
          </div>
          <Link href="/post" className="rounded-lg bg-blue-700 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-800">+ List a stall</Link>
        </div>

        {checkingAuth ? (
          <p className="py-16 text-center text-slate-600">Checking sign-in…</p>
        ) : !user ? (
          <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
            <h2 className="text-xl font-bold">Sign in to manage your spaces</h2>
            <p className="mt-2 max-w-2xl text-slate-600">Your listings and applicant contact details are private to your account.</p>
            <Link href="/dashboard" className="mt-5 inline-flex rounded-lg bg-blue-700 px-5 py-3 font-semibold text-white hover:bg-blue-800">Sign in or create an account</Link>
          </section>
        ) : (
          <>
            <section aria-label="Listing summary" className="mt-8 grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-sm font-medium text-slate-500">Your spaces</p>
                <p className="mt-2 text-3xl font-extrabold">{stalls.length}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-sm font-medium text-slate-500">Available</p>
                <p className="mt-2 text-3xl font-extrabold">{stalls.filter((stall) => stall.status.toLowerCase() === 'vacant').length}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-sm font-medium text-slate-500">New applications</p>
                <p className="mt-2 text-3xl font-extrabold">{pendingCount}</p>
              </div>
            </section>

            {error && <p role="alert" className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</p>}
            {notice && <p role="status" className="mt-6 rounded-lg bg-blue-50 p-4 text-sm text-blue-900">{notice}</p>}
            {loading ? (
              <p className="py-12 text-center text-slate-600">Loading your spaces and inquiries…</p>
            ) : (
              <>
                <section className="mt-8">
                  <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <h2 className="text-2xl font-bold">Your listings</h2>
                      <p className="mt-1 text-sm text-slate-600">Complete listings publish automatically after checks. Automated checks do not independently verify listings.</p>
                      {promotionBalance && promotionBalance.allowance > 0 && (
                        <p className="mt-1 text-sm font-medium text-amber-800">
                          {promotionBalance.remaining} included 30-day boost{promotionBalance.remaining === 1 ? '' : 's'} left this subscription month.
                        </p>
                      )}
                    </div>
                    <Link href="/dashboard" className="text-sm font-semibold text-blue-700 hover:underline">Manage subscription and account</Link>
                  </div>
                  {stalls.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
                      <p className="font-semibold">No commercial spaces yet</p>
                      <p className="mt-2 text-sm text-slate-600">Add a complete stall listing to publish it after automated checks.</p>
                      <Link href="/post" className="mt-4 inline-block font-semibold text-blue-700 hover:underline">Post a stall &rarr;</Link>
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                      <table className="w-full min-w-[640px] text-left text-sm">
                        <thead className="bg-slate-100 text-xs uppercase tracking-wide text-slate-600">
                          <tr><th className="px-4 py-3">Space</th><th className="px-4 py-3">Location</th><th className="px-4 py-3">Rent</th><th className="px-4 py-3">Availability</th><th className="px-4 py-3">Review</th><th className="px-4 py-3">Actions</th></tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {stalls.map((stall) => (
                            <tr key={stall.id}>
                              <td className="px-4 py-4"><p className="font-semibold">{stall.stall_number}</p><p className="mt-1 text-xs text-slate-500">{stall.category}{stall.size_sqft ? ` · ${stall.size_sqft} sq. ft.` : ''}</p>{currentTime !== null && stall.featured_until && new Date(stall.featured_until).getTime() > currentTime && <p className="mt-1 text-xs font-semibold text-amber-700">Featured until {new Date(stall.featured_until).toLocaleDateString()}</p>}</td>
                              <td className="px-4 py-4 text-slate-600">{[stall.location_label, stall.town, stall.county].filter(Boolean).join(', ')}</td>
                              <td className="px-4 py-4 font-semibold">{formatKes(stall.monthly_rent)} / mo</td>
                              <td className="px-4 py-4">
                                <label className="sr-only" htmlFor={`availability-${stall.id}`}>Availability for {stall.stall_number}</label>
                                <select
                                  id={`availability-${stall.id}`}
                                  value={stall.status.toLowerCase()}
                                  disabled={savingAvailabilityFor !== null}
                                  onChange={(event) => {
                                    if (event.target.value === 'vacant' || event.target.value === 'occupied') {
                                      void updateAvailability(stall, event.target.value)
                                    }
                                  }}
                                  className="rounded-md border border-slate-300 bg-white px-2 py-1.5 capitalize text-slate-700 disabled:opacity-60"
                                >
                                  <option value="vacant">Vacant</option>
                                  <option value="occupied">Occupied</option>
                                </select>
                                {savingAvailabilityFor === stall.id && <span className="ml-2 text-xs text-slate-500">Saving…</span>}
                              </td>
                              <td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${stall.review_status === 'approved' ? 'bg-emerald-100 text-emerald-800' : stall.review_status === 'rejected' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>{stall.review_status}</span><AutomatedPublicationNotice publishedAt={stall.auto_published_at} /></td>
                              <td className="space-y-2 px-4 py-4">
                                <label className="block text-xs font-semibold text-blue-700">
                                  {uploadingMediaFor === stall.id ? 'Uploading photos/videos…' : 'Add photos/videos'}
                                  <input
                                    type="file"
                                    multiple
                                    accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
                                    disabled={uploadingMediaFor !== null}
                                    onChange={(event) => {
                                      const files = Array.from(event.currentTarget.files ?? [])
                                      event.currentTarget.value = ''
                                      if (files.length > 0) void addStallMedia(stall, files)
                                    }}
                                    className="mt-1 block w-full text-xs font-normal text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-blue-50 file:px-2 file:py-1 file:text-xs file:font-semibold file:text-blue-700"
                                  />
                                </label>
                                <button
                                  type="button"
                                  disabled={deletingStallId !== null || uploadingMediaFor !== null}
                                  onClick={() => void deleteStall(stall)}
                                  className="block text-left text-xs font-semibold text-rose-700 underline disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {deletingStallId === stall.id ? 'Deleting listing…' : 'Delete listing'}
                                </button>
                                {isListingStale(stall.last_confirmed_at) ? (
                                  <>
                                    <span className="block text-xs text-amber-800">Not confirmed in {LISTING_CONFIRMATION_INTERVAL_DAYS} days</span>
                                    <button type="button" onClick={() => void confirmStallFreshness(stall)} className="block rounded-md bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800">Confirm available</button>
                                  </>
                                ) : <span className="block text-xs text-slate-500">Confirmed {new Date(stall.last_confirmed_at).toLocaleDateString()}</span>}
                                {promotionBalance && promotionBalance.remaining > 0 && stall.review_status === 'approved' && stall.status.toLowerCase() === 'vacant' && (
                                  <button
                                    type="button"
                                    disabled={claimingPromotion === stall.id}
                                    onClick={() => void applyIncludedPromotion(stall.id)}
                                    className="block rounded-md bg-amber-100 px-3 py-1.5 text-left text-xs font-semibold text-amber-950 hover:bg-amber-200 disabled:opacity-60"
                                  >
                                    {claimingPromotion === stall.id ? 'Applying boost...' : `Use 30-day boost (${promotionBalance.remaining} left)`}
                                  </button>
                                )}
                                <button type="button" onClick={() => {
                                  setPinEditingId(stall.id)
                                  setSelectedPin(stall.latitude !== null && stall.longitude !== null
                                    ? { latitude: stall.latitude, longitude: stall.longitude }
                                    : null)
                                }} className="block text-left text-xs font-semibold text-blue-700 underline">{stall.latitude !== null ? 'Update map pin' : 'Add map pin'}</button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {pinEditingId && <section className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div><h3 className="font-semibold">Set an approximate pin for {stallNames.get(pinEditingId)}</h3><p className="mt-1 text-sm text-slate-600">Click the map near the space. The public map rounds locations to protect privacy.</p></div>
                      <button type="button" onClick={() => { setPinEditingId(null); setSelectedPin(null) }} className="text-sm font-semibold text-slate-700 underline">Cancel</button>
                    </div>
                    <KejaMap selectable selectedPoint={selectedPin} onPointSelect={selectMapPoint} className="mt-3 h-72" />
                    {selectedPin && <p className="mt-2 text-xs text-slate-600">Selected pin: {selectedPin.latitude.toFixed(5)}, {selectedPin.longitude.toFixed(5)}</p>}
                    <button type="button" disabled={!selectedPin || savingPin} onClick={() => void saveStallPin()} className="mt-3 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{savingPin ? 'Saving pin…' : 'Save approximate pin'}</button>
                  </section>}
                </section>

                <section className="mt-10">
                  <div className="mb-4">
                    <h2 className="text-2xl font-bold">Inquiries and applications</h2>
                    <p className="mt-1 text-sm text-slate-600">Reply directly using the applicant’s contact number.</p>
                  </div>
                  {inquiries.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-white p-7 text-slate-600">No inquiries yet. New applications will appear here.</div>
                  ) : (
                    <div className="space-y-4">
                      {inquiries.map((inquiry) => (
                        <article key={inquiry.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <h3 className="text-lg font-bold">{inquiry.business_name}</h3>
                              <p className="mt-1 text-sm text-slate-600">For {stallNames.get(inquiry.stall_id) ?? 'your stall'} · {new Date(inquiry.created_at).toLocaleDateString()}</p>
                            </div>
                            <span className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${inquiry.status === 'accepted' ? 'bg-emerald-100 text-emerald-800' : inquiry.status === 'declined' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>{inquiry.status}</span>
                          </div>
                          <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-700">{inquiry.message}</p>
                          <p className="mt-3 text-sm"><span className="font-semibold">Phone:</span> <a className="text-blue-700 underline" href={`tel:${inquiry.contact_phone}`}>{inquiry.contact_phone}</a></p>
                          {inquiry.status === 'pending' || inquiry.status === 'contacted' ? (
                            <div className="mt-4 flex flex-wrap gap-2">
                              <button type="button" disabled={updatingInquiry === inquiry.id} onClick={() => void updateInquiry(inquiry.id, 'contacted')} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Mark contacted</button>
                              <button type="button" disabled={updatingInquiry === inquiry.id} onClick={() => void updateInquiry(inquiry.id, 'accepted')} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">Accept</button>
                              <button type="button" disabled={updatingInquiry === inquiry.id} onClick={() => void updateInquiry(inquiry.id, 'declined')} className="rounded-lg bg-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-300 disabled:opacity-50">Decline</button>
                            </div>
                          ) : null}
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </>
        )}
      </div>
    </main>
  )
}
