'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { KENYA_COUNTIES } from '@/lib/kenyaLocations'
import { useKejaLanguage } from '@/lib/language'
import KejaMap from '@/lib/KejaMap'
import { isListingStale } from '@/lib/listingFreshness'
import { getSchemaMismatchMessage } from '@/lib/errors'
import { getPublicListingPromotionRanks } from '@/lib/subscriptionPromotions'
import AutomatedPublicationNotice from '@/lib/AutomatedPublicationNotice'

const CATEGORIES = ['Fashion & Apparel', 'Electronics', 'Food & Beverage', 'Beauty & Wellness', 'General']

interface Stall {
  id: string
  stall_number: string
  monthly_rent: number
  size_sqft: number | null
  status: string
  auto_published_at: string | null
  location_label: string
  county: string | null
  town: string | null
  category: string
  description: string
  featured_until: string | null
  promotionTierRank: number
  latitude: number | null
  longitude: number | null
  last_confirmed_at: string
  stall_media: Array<{ storage_path: string; media_type: 'image' | 'video'; position: number }>
  coverUrl?: string
}

interface HomeListing {
  id: string
  title: string
  listing_type: 'rent' | 'sale' | 'short_stay'
  property_type: string
  monthly_rent: number | null
  sale_price: number | null
  nightly_price: number | null
  bedrooms: number
  bathrooms: number
  size_sqm: number | null
  location_label: string
  featured_until: string | null
  created_at: string
  promotionTierRank: number
  rental_property_media: Array<{ storage_path: string; media_type: 'image' | 'video' }>
  coverUrl?: string
}

const formatKes = (amount: number) => `KSh ${new Intl.NumberFormat('en-KE').format(amount)}`

const liveCategories = [
  { icon: '⌂', title: 'Homes & rentals', detail: 'Find a place to call home.', href: '/homes' },
  { icon: '▦', title: 'Business spaces', detail: 'Stalls and commercial property.', href: '#listings' },
  { icon: '⚒', title: 'Home services', detail: 'Connect with trusted local pros.', href: '/services' },
]

export default function Home() {
  const { t } = useKejaLanguage()
  const [stalls, setStalls] = useState<Stall[]>([])
  const [featuredHomes, setFeaturedHomes] = useState<HomeListing[]>([])
  const [homesLoading, setHomesLoading] = useState(true)
  const [homesError, setHomesError] = useState('')
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('all')
  const [maxRent, setMaxRent] = useState('')
  const [availability, setAvailability] = useState('')
  const [county, setCounty] = useState('')
  const [stallPresentation, setStallPresentation] = useState<'list' | 'map'>('list')
  const [signedIn, setSignedIn] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [currentTime, setCurrentTime] = useState<number | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => setCurrentTime(Date.now()), 0)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSignedIn(Boolean(session))
    })
    void supabase.auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session)))
    return () => {
      window.clearTimeout(timer)
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    let isMounted = true

    async function fetchStalls() {
      try {
        setLoading(true)
        setErrorMsg(null)
        let query = supabase
          .from('stalls')
          .select('id,stall_number,monthly_rent,size_sqft,status,auto_published_at,location_label,county,town,category,description,featured_until,last_confirmed_at,stall_media(storage_path,media_type,position)')
        if (county) query = query.eq('county', county)
        const { data, error } = await query.order('monthly_rent', { ascending: true })

        if (error) throw error
        const rows = data ?? []
        const promotionRanks = await getPublicListingPromotionRanks(
          'stall',
          rows.map((stall) => stall.id),
        )
        const { data: mapPoints, error: mapPointsError } = rows.length
          ? await supabase.rpc('commercial_stall_map_points', { stall_ids: rows.map((stall) => stall.id) })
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
        const stallRows = (rows as Stall[]).map((stall) => ({
          ...stall,
          promotionTierRank: promotionRanks.get(stall.id) ?? 0,
        })).sort((a, b) => {
          const aFeatured = a.featured_until ? new Date(a.featured_until).getTime() > Date.now() : false
          const bFeatured = b.featured_until ? new Date(b.featured_until).getTime() > Date.now() : false
          return b.promotionTierRank - a.promotionTierRank
            || Number(bFeatured) - Number(aFeatured)
            || a.monthly_rent - b.monthly_rent
        })
        const coverPaths = stallRows
          .map((stall) => stall.stall_media
            ?.filter((media) => media.media_type === 'image')
            .sort((a, b) => a.position - b.position)[0]?.storage_path)
          .filter((path): path is string => Boolean(path))
        const coverUrlByPath = new Map<string, string>()
        if (coverPaths.length) {
          const { data: signedUrls, error: signedError } = await supabase.storage
            .from('commercial-stall-media')
            .createSignedUrls(coverPaths, 300)
          if (signedError) throw signedError
          for (const signed of signedUrls ?? []) {
            if (signed.path && signed.signedUrl) coverUrlByPath.set(signed.path, signed.signedUrl)
          }
        }
        if (isMounted) setStalls(stallRows.map((stall) => {
          const coverPath = stall.stall_media
            ?.filter((media) => media.media_type === 'image')
            .sort((a, b) => a.position - b.position)[0]?.storage_path
          return {
            ...stall,
            latitude: mapPointById.get(stall.id)?.latitude ?? null,
            longitude: mapPointById.get(stall.id)?.longitude ?? null,
            coverUrl: coverPath ? coverUrlByPath.get(coverPath) : undefined,
          }
        }))
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : typeof error === 'object' &&
                error !== null &&
                'message' in error &&
                typeof error.message === 'string'
              ? error.message
              : String(error)
        const errorName = error instanceof Error ? error.name : 'Unknown error'
        const isNetworkError = /failed to fetch|networkerror|load failed|fetch failed/i.test(message)
        const schemaMismatchMessage = getSchemaMismatchMessage(error)

        if (!isNetworkError) {
          console.error(`Error fetching stalls (${errorName}): ${message}`, error)
        }
        if (isMounted) {
          setErrorMsg(
            isNetworkError
              ? 'Cannot connect to Supabase. Confirm the project is active and the Project URL and publishable key in web/.env.local match Project Settings → API.'
              : schemaMismatchMessage ?? `Could not load spaces: ${message}`
          )
        }
      } finally {
        if (isMounted) setLoading(false)
      }
    }

    void fetchStalls()
    return () => { isMounted = false }
  }, [county])

  useEffect(() => {
    let isMounted = true

    async function fetchHomes() {
      try {
        const { data, error } = await supabase
          .from('rental_properties')
          .select('id,title,listing_type,property_type,monthly_rent,sale_price,nightly_price,bedrooms,bathrooms,size_sqm,location_label,featured_until,created_at,rental_property_media(storage_path,media_type)')
          .eq('verification_status', 'verified')
          .in('listing_status', ['available', 'available_soon'])
          .order('created_at', { ascending: false })
          .limit(60)
        if (error) throw error

        const rows = (data ?? []) as HomeListing[]
        const promotionRanks = await getPublicListingPromotionRanks(
          'property',
          rows.map((property) => property.id),
        )
        const now = Date.now()
        const topHomes = rows.map((property) => ({
          ...property,
          promotionTierRank: promotionRanks.get(property.id) ?? 0,
        })).sort((a, b) => {
          const aFeatured = a.featured_until ? new Date(a.featured_until).getTime() > now : false
          const bFeatured = b.featured_until ? new Date(b.featured_until).getTime() > now : false
          return b.promotionTierRank - a.promotionTierRank
            || Number(bFeatured) - Number(aFeatured)
            || new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        }).slice(0, 6)

        const coverPaths = topHomes.map((property) =>
          property.rental_property_media.find((media) => media.media_type === 'image')?.storage_path
        ).filter((path): path is string => Boolean(path))
        const coverUrlByPath = new Map<string, string>()
        if (coverPaths.length) {
          const { data: signedUrls, error: signedError } = await supabase.storage
            .from('rental-property-media')
            .createSignedUrls(coverPaths, 300)
          if (signedError) throw signedError
          for (const signed of signedUrls ?? []) {
            if (signed.path && signed.signedUrl) coverUrlByPath.set(signed.path, signed.signedUrl)
          }
        }

        if (isMounted) {
          setFeaturedHomes(topHomes.map((property) => {
            const coverPath = property.rental_property_media
              .find((media) => media.media_type === 'image')?.storage_path
            return { ...property, coverUrl: coverPath ? coverUrlByPath.get(coverPath) : undefined }
          }))
        }
      } catch (error) {
        console.error('Could not load homepage homes:', error)
        if (isMounted) setHomesError('Homes are temporarily unavailable. You can still browse all homes.')
      } finally {
        if (isMounted) setHomesLoading(false)
      }
    }

    void fetchHomes()
    return () => { isMounted = false }
  }, [])

  const filteredStalls = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    const rentLimit = maxRent === '' ? null : Number(maxRent)
    return stalls.filter((stall) => {
      const matchesSearch = !query || [
        stall.stall_number,
        stall.location_label,
        stall.county,
        stall.town,
        stall.category,
        stall.description,
      ].some((value) => value?.toLowerCase().includes(query))
      const matchesCategory = selectedCategory === 'all' || stall.category === selectedCategory
      const matchesRent = rentLimit === null || stall.monthly_rent <= rentLimit
      const matchesAvailability = !availability || stall.status.toLowerCase() === availability
      return matchesSearch && matchesCategory && matchesRent && matchesAvailability
        && (!county || stall.county === county)
    }).sort((a, b) => {
      const aFeatured = currentTime !== null && a.featured_until ? new Date(a.featured_until).getTime() > currentTime : false
      const bFeatured = currentTime !== null && b.featured_until ? new Date(b.featured_until).getTime() > currentTime : false
      return b.promotionTierRank - a.promotionTierRank
        || Number(bFeatured) - Number(aFeatured)
        || a.monthly_rent - b.monthly_rent
    })
  }, [availability, county, currentTime, maxRent, searchQuery, selectedCategory, stalls])
  const stallMapMarkers = useMemo(() => filteredStalls.flatMap((stall) => (
    stall.latitude === null || stall.longitude === null
      ? []
      : [{
          id: stall.id,
          latitude: stall.latitude,
          longitude: stall.longitude,
          label: `${stall.stall_number} · ${stall.location_label}`,
          href: `/stalls/${stall.id}`,
        }]
  )), [filteredStalls])

  return (
    <main id="main-content" className="min-h-screen bg-[#f7f8f5] text-slate-900">
      <header className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/95 shadow-sm backdrop-blur">
        <nav aria-label="Main navigation" className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-4">
          <Link href="/" className="flex items-center gap-2 text-2xl font-black tracking-tight text-emerald-950">
            <span aria-hidden="true" className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-violet-700 via-fuchsia-700 to-rose-700 text-lg text-white shadow-lg shadow-fuchsia-900/20">M</span>
            MTAA
          </Link>
          <button
            type="button"
            aria-expanded={mobileMenuOpen}
            aria-controls="primary-links"
            onClick={() => setMobileMenuOpen((open) => !open)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-800 sm:hidden"
          >
            {mobileMenuOpen ? 'Close menu' : 'Menu'}
          </button>
          <div id="primary-links" className={`${mobileMenuOpen ? 'flex' : 'hidden'} w-full flex-col gap-1 border-t border-slate-200 pt-3 sm:flex sm:w-auto sm:flex-row sm:items-center sm:gap-2 sm:border-0 sm:pt-0`}>
            <Link href="#explore" className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-900">{t('explore')}</Link>
            <Link href="/search" className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-900">{t('search')}</Link>
            <Link href="/homes" className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-900">{t('homes')}</Link>
            <Link href="/services" className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-900">{t('services')}</Link>
            <Link href="/assistant" className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-900">{t('guide')}</Link>
            <Link href="/dashboard" className="rounded-lg border border-emerald-700 px-3 py-2 text-sm font-bold text-emerald-900 hover:bg-emerald-50">
              {signedIn ? 'My MTAA' : 'Sign in'}
            </Link>
            <Link href="/landlord" className="rounded-lg bg-emerald-800 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-900">{t('listWithKeja')}</Link>
          </div>
        </nav>
      </header>

      <section className="relative isolate overflow-hidden bg-emerald-950 px-5 py-16 text-white sm:py-24">
        <div aria-hidden="true" className="absolute -right-20 -top-32 -z-10 size-96 rounded-full bg-lime-400/10 blur-3xl" />
        <div aria-hidden="true" className="absolute -bottom-48 left-1/4 -z-10 size-96 rounded-full bg-emerald-400/10 blur-3xl" />
        <div className="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-[1.4fr_0.6fr]">
          <div>
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-emerald-700 bg-emerald-900/70 px-3 py-1.5 text-xs font-bold uppercase tracking-[0.16em] text-lime-200">
              <span aria-hidden="true" className="size-2 rounded-full bg-lime-300" />
              Made for life in Kenya
            </p>
            <h1 className="max-w-3xl text-4xl font-black leading-tight tracking-tight sm:text-6xl">
              {t('findYourPlace')}
              <span className="block text-lime-300">Build what&apos;s next.</span>
            </h1>
            <p className="mt-5 max-w-2xl text-lg leading-8 text-emerald-100 sm:text-xl">
              {t('heroCopy')}
            </p>
            <form action="/search" className="mt-7 flex flex-col gap-2 rounded-2xl bg-white p-2 text-slate-900 shadow-xl shadow-emerald-950/20 sm:flex-row">
              <label className="sr-only" htmlFor="homepage-marketplace-search">Search MTAA</label>
              <input
                id="homepage-marketplace-search"
                name="q"
                type="search"
                minLength={2}
                maxLength={100}
                placeholder="Search homes, areas, business spaces or services"
                className="min-w-0 flex-1 rounded-xl px-4 py-3.5 outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-emerald-200"
              />
              <button type="submit" className="rounded-xl bg-lime-300 px-6 py-3.5 font-bold text-emerald-950 transition hover:bg-lime-200">Search MTAA</button>
            </form>
            <div className="mt-3 flex flex-wrap gap-2 text-sm font-semibold text-emerald-100">
              <Link href="/homes" className="rounded-full border border-emerald-700 px-3 py-1.5 hover:bg-emerald-900">Homes to rent or buy</Link>
              <Link href="#listings" className="rounded-full border border-emerald-700 px-3 py-1.5 hover:bg-emerald-900">Business spaces</Link>
              <Link href="/services" className="rounded-full border border-emerald-700 px-3 py-1.5 hover:bg-emerald-900">Home services</Link>
              <Link href="/jobs" className="rounded-full border border-emerald-700 px-3 py-1.5 hover:bg-emerald-900">Property jobs</Link>
            </div>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/search" className="rounded-xl bg-lime-300 px-5 py-3.5 font-bold text-emerald-950 transition hover:bg-lime-200">
                {t('searchAcrossKeja')}
              </Link>
              <Link href="#explore" className="rounded-xl bg-lime-300 px-5 py-3.5 font-bold text-emerald-950 transition hover:bg-lime-200">
                {t('exploreKeja')}
              </Link>
              <Link href="#listings" className="rounded-xl border border-emerald-600 px-5 py-3.5 font-bold text-white transition hover:bg-emerald-900">
                Find a business space
              </Link>
            </div>
          </div>
          <aside className="rounded-3xl border border-white/10 bg-white/5 p-6 shadow-2xl backdrop-blur-sm sm:p-8">
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-lime-300">One platform</p>
            <p className="mt-3 text-3xl font-extrabold leading-tight">For the place you live, work and grow.</p>
            <div className="mt-6 grid grid-cols-2 gap-3 text-sm font-semibold text-emerald-50">
              <div className="rounded-xl bg-white/5 p-3"><span className="mr-2 text-lime-300">01</span>Find a home</div>
              <div className="rounded-xl bg-white/5 p-3"><span className="mr-2 text-lime-300">02</span>Grow a business</div>
              <div className="rounded-xl bg-white/5 p-3"><span className="mr-2 text-lime-300">03</span>Get local help</div>
              <div className="rounded-xl bg-white/5 p-3"><span className="mr-2 text-lime-300">04</span>Find opportunity</div>
            </div>
          </aside>
        </div>
      </section>

      <section id="homes" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-14 sm:px-6 sm:py-18">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-emerald-800">Places to call your own</p>
            <h2 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">Homes worth a closer look.</h2>
            <p className="mt-2 max-w-2xl text-slate-600">Compare price, space, location, and the details that matter before you arrange a visit.</p>
          </div>
          <Link href="/homes" className="rounded-lg border border-emerald-800 px-4 py-2.5 text-sm font-bold text-emerald-900 transition hover:bg-emerald-50">Explore all homes <span aria-hidden="true">→</span></Link>
        </div>
        {homesLoading ? (
          <div role="status" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((item) => <div key={item} className="h-80 animate-pulse rounded-2xl bg-emerald-50" />)}
            <span className="sr-only">Loading homes</span>
          </div>
        ) : homesError ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950">
            <p>{homesError}</p>
            <Link href="/homes" className="mt-3 inline-flex font-bold underline underline-offset-2">Browse homes</Link>
          </div>
        ) : featuredHomes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <h3 className="text-lg font-bold">New homes are on their way</h3>
            <p className="mt-2 text-sm text-slate-600">Explore all homes or post a property on MTAA.</p>
            <Link href="/homes" className="mt-4 inline-flex rounded-lg bg-emerald-800 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-900">Explore homes</Link>
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {featuredHomes.map((property) => {
              const price = property.listing_type === 'rent'
                ? property.monthly_rent
                : property.listing_type === 'short_stay'
                  ? property.nightly_price
                  : property.sale_price
              const listingLabel = property.listing_type === 'rent'
                ? 'For rent'
                : property.listing_type === 'short_stay'
                  ? 'Short stay'
                  : 'For sale'
              const photoCount = property.rental_property_media.filter((media) => media.media_type === 'image').length
              const hasVideo = property.rental_property_media.some((media) => media.media_type === 'video')
              return (
                <article key={property.id} className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-1 hover:border-emerald-200 hover:shadow-xl">
                  <Link href={`/properties/${property.id}`} className="block">
                    <div className="relative aspect-[16/10] overflow-hidden bg-gradient-to-br from-emerald-100 via-lime-50 to-teal-100">
                      {property.coverUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={property.coverUrl} alt={property.title} loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                      )}
                      <span className="absolute left-3 top-3 rounded-full bg-white/95 px-3 py-1 text-xs font-bold text-emerald-950 shadow-sm">{listingLabel}</span>
                      {currentTime !== null && property.featured_until && new Date(property.featured_until).getTime() > currentTime && (
                        <span className="absolute right-3 top-3 rounded-full bg-lime-300 px-3 py-1 text-xs font-bold text-emerald-950 shadow-sm">Featured</span>
                      )}
                      <span className="absolute bottom-3 left-3 rounded-full bg-slate-950/75 px-3 py-1 text-xs font-semibold text-white">
                        {photoCount} {photoCount === 1 ? 'photo' : 'photos'}{hasVideo ? ' · Video tour' : ''}
                      </span>
                    </div>
                  </Link>
                  <div className="p-5">
                    <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">{property.property_type.replaceAll('_', ' ')}</p>
                    <h3 className="mt-1 line-clamp-1 text-xl font-bold text-slate-950">
                      <Link href={`/properties/${property.id}`} className="hover:text-emerald-800">{property.title}</Link>
                    </h3>
                    <p className="mt-2 line-clamp-1 text-sm text-slate-600">{property.location_label}</p>
                    <p className="mt-4 text-2xl font-black tracking-tight text-emerald-950">
                      {price === null ? 'Price on request' : formatKes(Number(price))}
                      {property.listing_type === 'rent' ? <span className="text-sm font-medium text-slate-500"> / month</span>
                        : property.listing_type === 'short_stay' ? <span className="text-sm font-medium text-slate-500"> / night</span> : null}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t border-slate-100 pt-4 text-sm text-slate-600">
                      <span>{property.bedrooms} beds</span>
                      <span>{property.bathrooms} baths</span>
                      {property.size_sqm && <span>{property.size_sqm} m²</span>}
                      <span className="font-semibold text-emerald-800">✓ Verified</span>
                    </div>
                    <Link href={`/properties/${property.id}`} className="mt-5 inline-flex w-full items-center justify-center rounded-xl bg-emerald-800 px-4 py-3 text-sm font-bold text-white transition hover:bg-emerald-900">See property details</Link>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      <section id="explore" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-14 sm:px-6 sm:py-20">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-emerald-800">The MTAA marketplace</p>
            <h2 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">Start with what you need.</h2>
            <p className="mt-3 max-w-2xl text-slate-600">Find a home, a business space, or a trusted local service.</p>
          </div>
          <span className="rounded-full bg-emerald-100 px-3 py-1.5 text-sm font-bold text-emerald-900">{t('ecosystem')}</span>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {liveCategories.map((category) => (
            <Link key={category.title} href={category.href} className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-1 hover:border-emerald-300 hover:shadow-lg">
              <span aria-hidden="true" className="grid size-12 place-items-center rounded-2xl bg-emerald-50 text-2xl font-bold text-emerald-800 transition group-hover:bg-emerald-800 group-hover:text-white">{category.icon}</span>
              <h3 className="mt-4 text-lg font-bold">{category.title}</h3>
              <p className="mt-1 text-sm leading-6 text-slate-600">{category.detail}</p>
              <span className="mt-4 inline-flex items-center gap-1 text-sm font-bold text-emerald-800">Explore <span aria-hidden="true" className="transition group-hover:translate-x-1">→</span></span>
            </Link>
          ))}
        </div>

        <div className="mt-8 grid gap-3 rounded-2xl border border-emerald-100 bg-emerald-50 p-5 sm:grid-cols-[1fr_auto] sm:items-center">
          <div>
            <p className="font-bold text-emerald-950">Listing with MTAA?</p>
            <p className="mt-1 text-sm text-slate-600">Create an account, verify your details, activate your plan, then publish.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/dashboard" className="rounded-lg border border-emerald-700 bg-white px-4 py-2.5 text-sm font-bold text-emerald-900 hover:bg-emerald-100">
              {signedIn ? 'Open My MTAA' : 'Sign in or register'}
            </Link>
            <Link href="/landlord" className="rounded-lg bg-emerald-800 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-900">Post a listing</Link>
          </div>
        </div>
      </section>

      <section id="listings" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-14 sm:px-6 sm:py-20">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-emerald-800">For biashara</p>
            <h2 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">Find a space for your next move.</h2>
            <p className="mt-2 text-slate-600">{t('everydayLife')}</p>
          </div>
          <Link href="/post" className="rounded-lg px-3 py-2 text-sm font-bold text-emerald-800 hover:bg-emerald-50">List your space <span aria-hidden="true">→</span></Link>
        </div>

        <div className="mb-6 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-sm font-semibold text-slate-700">
            {t('searchSpaces')}
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={t('areaStallKeyword')}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
          </label>
          <label className="text-sm font-semibold text-slate-700">
            {t('county')}
            <select value={county} onChange={(event) => setCounty(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100">
              <option value="">{t('allCounties')}</option>
              {KENYA_COUNTIES.map((name) => <option key={name}>{name}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold text-slate-700">
            {t('category')}
            <select value={selectedCategory} onChange={(event) => setSelectedCategory(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100">
              <option value="all">{t('allCategories')}</option>
              {CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold text-slate-700">
            {t('maxMonthlyRent')}
            <input
              type="number"
              min="0"
              inputMode="numeric"
              value={maxRent}
              onChange={(event) => setMaxRent(event.target.value)}
              placeholder={t('anyBudget')}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
          </label>
          <label className="text-sm font-semibold text-slate-700">
            {t('availability')}
            <select value={availability} onChange={(event) => setAvailability(event.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-normal focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100">
              <option value="">{t('anyAvailability')}</option>
              <option value="vacant">{t('available')}</option>
              <option value="occupied">{t('occupied')}</option>
            </select>
          </label>
        </div>

        <p className="mb-4 text-sm text-slate-500" aria-live="polite">
          {loading ? t('loading') : `${filteredStalls.length} ${filteredStalls.length === 1 ? t('spaceCountOne') : t('spaceCount')}`}
        </p>
        <div className="mb-4 flex gap-2">
          <button type="button" aria-pressed={stallPresentation === 'list'} onClick={() => setStallPresentation('list')} className={`rounded-lg px-3 py-2 text-sm font-semibold ${stallPresentation === 'list' ? 'bg-emerald-800 text-white' : 'border border-slate-300 bg-white text-slate-700'}`}>{t('list')}</button>
          <button type="button" aria-pressed={stallPresentation === 'map'} onClick={() => setStallPresentation('map')} className={`rounded-lg px-3 py-2 text-sm font-semibold ${stallPresentation === 'map' ? 'bg-emerald-800 text-white' : 'border border-slate-300 bg-white text-slate-700'}`}>{t('map')}</button>
        </div>

        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white py-16 text-center text-slate-600">Loading available spaces…</div>
        ) : errorMsg ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-5 py-8 text-center text-red-800">{errorMsg}</div>
        ) : filteredStalls.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-14 text-center">
            <h3 className="text-lg font-semibold">{t('noStallsMatch')}</h3>
            <p className="mt-2 text-slate-600">{t('widenStallSearch')}</p>
            <button type="button" onClick={() => { setSearchQuery(''); setSelectedCategory('all'); setMaxRent(''); setAvailability(''); setCounty('') }} className="mt-4 font-semibold text-emerald-800 hover:underline">
              {t('clearFilters')}
            </button>
          </div>
        ) : (
          <>
          {stallPresentation === 'map' && (
            <section aria-label="Map of commercial spaces" className="mb-6">
              <p className="mb-2 text-xs text-slate-600">{stallMapMarkers.length} {t('stallsWithPins')}. {t('approximatePins')}</p>
              {stallMapMarkers.length
                ? <KejaMap markers={stallMapMarkers} className="h-[460px]" />
                : <div className="flex h-72 items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">{t('noStallPins')}</div>}
            </section>
          )}
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredStalls.map((stall, index) => (
              <article key={stall.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                {stall.coverUrl ? (
                  <div className="relative h-48 bg-slate-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={stall.coverUrl} alt={`${stall.stall_number} in ${stall.location_label}`} className="h-full w-full object-cover" />
                    <span className="absolute left-4 top-4 rounded-full bg-white/95 px-3 py-1 text-xs font-bold capitalize text-emerald-800 shadow-sm">{stall.status}</span>
                    <span className="absolute right-4 top-4 rounded-full bg-white/95 px-3 py-1 text-xs font-bold text-emerald-900 shadow-sm">✓ Reviewed</span>
                  </div>
                ) : (
                  <div className={`relative flex h-48 items-end bg-gradient-to-br ${index % 3 === 0 ? 'from-emerald-100 via-lime-50 to-teal-100' : index % 3 === 1 ? 'from-amber-100 via-orange-50 to-yellow-100' : 'from-sky-100 via-cyan-50 to-emerald-100'} p-5`}>
                    <span aria-hidden="true" className="absolute right-5 top-3 text-6xl text-emerald-900 opacity-20">⌂</span>
                    <span className="rounded-full bg-white/90 px-3 py-1 text-xs font-bold capitalize text-emerald-800">{stall.status}</span>
                    <span className="absolute right-4 top-4 rounded-full bg-white/90 px-3 py-1 text-xs font-bold text-emerald-900">✓ Reviewed</span>
                  </div>
                )}
                <div className="p-5">
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">{stall.category}</p>
                  <h3 className="mt-1 text-xl font-bold">{stall.stall_number}</h3>
                  {currentTime !== null && stall.featured_until && new Date(stall.featured_until).getTime() > currentTime && <span className="mt-2 inline-flex rounded-full bg-lime-100 px-2.5 py-1 text-xs font-bold text-emerald-900">Featured</span>}
                  <p className="mt-1 text-sm text-slate-600">{[stall.location_label, stall.town, stall.county].filter(Boolean).join(', ') || 'Location available on request'}</p>
                  {isListingStale(stall.last_confirmed_at) && <p className="mt-2 text-xs font-semibold text-amber-800">{t('staleAvailability')}</p>}
                  <p className="mt-3 line-clamp-2 min-h-10 text-sm leading-5 text-slate-600">{stall.description || 'A flexible commercial space ready for your business.'}</p>
                  <AutomatedPublicationNotice publishedAt={stall.auto_published_at} />
                  <div className="mt-5 flex items-end justify-between border-t border-slate-100 pt-4">
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{t('monthlyRent')}</p>
                      <p className="mt-0.5 font-bold text-emerald-900">{formatKes(stall.monthly_rent)}<span className="text-sm font-medium text-slate-500"> / mo</span></p>
                      {stall.size_sqft && <p className="mt-1 text-xs text-slate-500">{stall.size_sqft} sq. ft.</p>}
                    </div>
                    <Link href={`/stalls/${stall.id}`} className="rounded-lg bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-900">{t('viewSpace')}</Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
          </>
        )}
      </section>

      <footer className="border-t border-slate-200 bg-white px-5 py-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 text-sm text-slate-600">
          <Link href="/" className="font-black tracking-tight text-emerald-950">MTAA</Link>
          <p>One platform. Many solutions. Everyday needs.</p>
          <div className="flex flex-wrap gap-4">
            <Link href="/homes" className="hover:text-emerald-800">Homes</Link>
            <Link href="/services" className="hover:text-emerald-800">Services</Link>
            <Link href="/jobs" className="hover:text-emerald-800">Jobs</Link>
            <Link href="/terms" className="hover:text-emerald-800">Terms</Link>
            <Link href="/privacy" className="hover:text-emerald-800">Privacy</Link>
          </div>
        </div>
      </footer>
    </main>
  )
}
