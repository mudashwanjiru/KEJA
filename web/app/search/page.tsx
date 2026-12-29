'use client'

import Link from 'next/link'
import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { getErrorMessage } from '@/lib/errors'
import { getHomeServiceCategoryLabel } from '@/lib/homeServices'
import { KENYA_COUNTIES } from '@/lib/kenyaLocations'
import { supabase } from '@/lib/supabase'
import PublicHeader from '@/lib/PublicHeader'
import { getPublicListingPromotionRanks } from '@/lib/subscriptionPromotions'
import AutomatedPublicationNotice from '@/lib/AutomatedPublicationNotice'

type Department = 'property' | 'space' | 'service' | 'job' | 'directory'
type DepartmentFilter = 'all' | Department

interface SearchResult {
  id: string
  department: Department
  title: string
  description: string
  location: string
  href: string
  category: string
  price: string | null
  priceAmount: number | null
  details?: string[]
  hasVideo?: boolean
  promotionTierRank: number
  featuredUntil?: string | null
  trustLabel: string
  auto_published_at: string | null
  imageUrl?: string
}

type SortOrder = 'relevance' | 'price-asc' | 'price-desc'
const RESULTS_PER_PAGE = 18

async function getSignedImageUrls(bucket: string, paths: string[]): Promise<Map<string, string>> {
  const uniquePaths = [...new Set(paths)]
  if (!uniquePaths.length) return new Map()
  const { data, error } = await supabase.storage.from(bucket).createSignedUrls(uniquePaths, 300)
  if (error) throw error
  return new Map((data ?? []).flatMap((item) => (
    item.path && item.signedUrl ? [[item.path, item.signedUrl] as const] : []
  )))
}

const DEPARTMENTS: Array<{ value: DepartmentFilter; label: string }> = [
  { value: 'all', label: 'Everything' },
  { value: 'property', label: 'Homes & land' },
  { value: 'space', label: 'Business spaces' },
  { value: 'service', label: 'Services & moving' },
  { value: 'job', label: 'Jobs' },
  { value: 'directory', label: 'Everyday listings' },
]

function SearchContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const searchText = searchParams.get('q')?.trim() ?? ''
  const [county, setCounty] = useState('')
  const [department, setDepartment] = useState<DepartmentFilter>('all')
  const [results, setResults] = useState<SearchResult[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [sortOrder, setSortOrder] = useState<SortOrder>('relevance')
  const [page, setPage] = useState(1)
  const [currentTime, setCurrentTime] = useState<number | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => setCurrentTime(Date.now()), 0)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    let active = true
    const term = searchText.replace(/[,.()%_*"'\\]/g, ' ').replace(/\s+/g, ' ').trim()

    if (term.length < 2) {
      return () => { active = false }
    }

    async function searchListings() {
      setLoading(true)
      setError('')
      try {
        const pattern = `%${term}%`
        let propertyQuery = supabase.from('rental_properties')
          .select('id,title,description,property_type,listing_type,monthly_rent,sale_price,nightly_price,location_label,county,town,ward,bedrooms,bathrooms,size_sqm,listing_status,verification_status,auto_published_at,featured_until,rental_property_media(storage_path,media_type,position)')
          .eq('verification_status', 'verified')
          .in('listing_status', ['available', 'available_soon', 'occupied'])
          .or(`title.ilike.${pattern},description.ilike.${pattern},location_label.ilike.${pattern},town.ilike.${pattern},ward.ilike.${pattern},county.ilike.${pattern}`)
          .limit(40)
        let spaceQuery = supabase.from('stalls')
          .select('id,stall_number,monthly_rent,size_sqft,status,auto_published_at,location_label,county,town,ward,category,description,featured_until,stall_media(storage_path,media_type,position)')
          .eq('status', 'vacant')
          .or(`stall_number.ilike.${pattern},location_label.ilike.${pattern},town.ilike.${pattern},ward.ilike.${pattern},county.ilike.${pattern},category.ilike.${pattern},description.ilike.${pattern}`)
          .limit(40)
        let serviceQuery = supabase.from('service_providers')
          .select('id,business_name,category,description,county,town,service_areas,starting_price,verification_status,auto_published_at')
          .eq('verification_status', 'verified')
          .or(`business_name.ilike.${pattern},category.ilike.${pattern},description.ilike.${pattern},county.ilike.${pattern},town.ilike.${pattern}`)
          .limit(40)
        let jobQuery = supabase.from('property_jobs')
          .select('id,title,category,employment_type,description,county,town,pay_min,pay_max,status,auto_published_at')
          .eq('status', 'open')
          .or(`title.ilike.${pattern},category.ilike.${pattern},description.ilike.${pattern},county.ilike.${pattern},town.ilike.${pattern}`)
          .limit(40)
        let directoryQuery = supabase.from('keja_directory_listings')
          .select('id,department,title,category,description,county,town,price,price_unit,auto_published_at')
          .eq('status', 'approved')
          .or(`title.ilike.${pattern},category.ilike.${pattern},description.ilike.${pattern},county.ilike.${pattern},town.ilike.${pattern}`)
          .limit(60)

        if (county) {
          propertyQuery = propertyQuery.eq('county', county)
          spaceQuery = spaceQuery.eq('county', county)
          serviceQuery = serviceQuery.eq('county', county)
          jobQuery = jobQuery.eq('county', county)
          directoryQuery = directoryQuery.eq('county', county)
        }

        const [properties, spaces, services, jobs, directory] = await Promise.all([
          propertyQuery,
          spaceQuery,
          serviceQuery,
          jobQuery,
          directoryQuery,
        ])
        const queryError = properties.error ?? spaces.error ?? services.error ?? jobs.error ?? directory.error
        if (queryError) throw queryError
        const [propertyPromotionRanks, spacePromotionRanks] = await Promise.all([
          getPublicListingPromotionRanks(
            'property',
            (properties.data ?? []).map((property) => property.id),
          ),
          getPublicListingPromotionRanks(
            'stall',
            (spaces.data ?? []).map((space) => space.id),
          ),
        ])
        const providerIds = (services.data ?? []).map((service) => service.id)
        const { data: providerMedia, error: providerMediaError } = providerIds.length
          ? await supabase.from('public_post_media')
            .select('provider_id,storage_path,media_type,position')
            .in('provider_id', providerIds)
            .eq('media_type', 'image')
            .order('position')
          : { data: [], error: null }
        if (providerMediaError) throw providerMediaError
        const firstImagePath = (items: Array<{ storage_path: string; media_type: string; position: number }> | null | undefined) => (
          [...(items ?? [])]
            .filter((item) => item.media_type === 'image')
            .sort((a, b) => a.position - b.position)[0]?.storage_path
        )
        const serviceImageById = new Map<string, string>()
        for (const media of providerMedia ?? []) {
          if (media.provider_id && !serviceImageById.has(media.provider_id)) {
            serviceImageById.set(media.provider_id, media.storage_path)
          }
        }
        const [propertyImageUrls, spaceImageUrls, serviceImageUrls] = await Promise.all([
          getSignedImageUrls('rental-property-media', (properties.data ?? [])
            .map((property) => firstImagePath(property.rental_property_media))
            .filter((path): path is string => Boolean(path))),
          getSignedImageUrls('commercial-stall-media', (spaces.data ?? [])
            .map((space) => firstImagePath(space.stall_media))
            .filter((path): path is string => Boolean(path))),
          getSignedImageUrls('public-post-media', [...serviceImageById.values()]),
        ])

        const propertyResults: SearchResult[] = (properties.data ?? []).map((property) => ({
          id: property.id,
          department: 'property',
          title: property.title,
          description: property.description,
          location: [property.location_label, property.ward, property.town, property.county].filter(Boolean).join(', '),
          href: `/properties/${property.id}`,
          category: `${property.property_type} · ${property.listing_type.replace('_', ' ')} · ${property.listing_status === 'available' ? 'vacant' : property.listing_status.replaceAll('_', ' ')}`,
          trustLabel: property.auto_published_at ? 'Published' : 'Verified property',
          auto_published_at: property.auto_published_at,
          details: [
            `${property.bedrooms} ${property.bedrooms === 1 ? 'bedroom' : 'bedrooms'}`,
            `${property.bathrooms} ${property.bathrooms === 1 ? 'bath' : 'baths'}`,
            ...(property.size_sqm ? [`${property.size_sqm} m²`] : []),
          ],
          hasVideo: property.rental_property_media.some((media) => media.media_type === 'video'),
          promotionTierRank: propertyPromotionRanks.get(property.id) ?? 0,
          featuredUntil: property.featured_until,
          imageUrl: (() => {
            const path = firstImagePath(property.rental_property_media)
            return path ? propertyImageUrls.get(path) : undefined
          })(),
          priceAmount: property.listing_type === 'sale'
            ? property.sale_price
            : property.listing_type === 'short_stay'
              ? property.nightly_price
              : property.monthly_rent,
          price: property.listing_type === 'sale'
            ? property.sale_price === null ? null : `KSh ${Number(property.sale_price).toLocaleString('en-KE')}`
            : property.listing_type === 'short_stay'
              ? property.nightly_price === null ? null : `KSh ${Number(property.nightly_price).toLocaleString('en-KE')} / night`
              : property.monthly_rent === null ? null : `KSh ${Number(property.monthly_rent).toLocaleString('en-KE')} / month`,
        }))
        const spaceResults: SearchResult[] = (spaces.data ?? []).map((space) => ({
          id: space.id,
          department: 'space',
          title: space.stall_number,
          description: space.description,
          location: [space.location_label, space.ward, space.town, space.county].filter(Boolean).join(', '),
          href: `/stalls/${space.id}`,
          category: space.category,
          trustLabel: space.auto_published_at ? 'Published' : 'Approved space',
          auto_published_at: space.auto_published_at,
          details: [
            'Vacant',
            ...(space.size_sqft ? [`${space.size_sqft} sq. ft.`] : []),
          ],
          hasVideo: space.stall_media.some((media) => media.media_type === 'video'),
          promotionTierRank: spacePromotionRanks.get(space.id) ?? 0,
          featuredUntil: space.featured_until,
          imageUrl: (() => {
            const path = firstImagePath(space.stall_media)
            return path ? spaceImageUrls.get(path) : undefined
          })(),
          priceAmount: Number(space.monthly_rent),
          price: `KSh ${Number(space.monthly_rent).toLocaleString('en-KE')} / month`,
        }))
        const serviceResults: SearchResult[] = (services.data ?? []).map((service) => ({
          id: service.id,
          department: 'service',
          title: service.business_name,
          description: service.description,
          location: [service.town, service.county].filter(Boolean).join(', '),
          href: `/services/${service.id}`,
          category: getHomeServiceCategoryLabel(service.category),
          trustLabel: service.auto_published_at ? 'Published' : 'Verified provider',
          auto_published_at: service.auto_published_at,
          promotionTierRank: 0,
          imageUrl: (() => {
            const path = serviceImageById.get(service.id)
            return path ? serviceImageUrls.get(path) : undefined
          })(),
          priceAmount: service.starting_price,
          price: service.starting_price === null
            ? null
            : `From KSh ${Number(service.starting_price).toLocaleString('en-KE')}`,
        }))
        const jobResults: SearchResult[] = (jobs.data ?? []).map((job) => ({
          id: job.id,
          department: 'job',
          title: job.title,
          description: job.description,
          location: [job.town, job.county].filter(Boolean).join(', '),
          href: '/jobs',
          category: `${job.category.replaceAll('_', ' ')} · ${job.employment_type.replaceAll('_', ' ')}`,
          trustLabel: job.auto_published_at ? 'Published' : 'Open position',
          auto_published_at: job.auto_published_at,
          promotionTierRank: 0,
          priceAmount: job.pay_min ?? job.pay_max,
          price: job.pay_min === null && job.pay_max === null
            ? null
            : job.pay_min === null
              ? `Up to KSh ${Number(job.pay_max).toLocaleString('en-KE')}`
              : job.pay_max === null
                ? `KSh ${Number(job.pay_min).toLocaleString('en-KE')}+`
                : `KSh ${Number(job.pay_min).toLocaleString('en-KE')}–${Number(job.pay_max).toLocaleString('en-KE')}`,
        }))
        const departmentLabels: Record<string, string> = {
          marketplace: 'Marketplace',
          food: 'Food & restaurants',
          health: 'Healthcare',
          education: 'Education',
          transport: 'Transport',
          accommodation: 'Hotels & stays',
          agriculture: 'Agriculture',
          events: 'Events',
          businesses: 'Business directory',
        }
        const directoryResults: SearchResult[] = (directory.data ?? []).map((listing) => ({
          id: listing.id,
          department: 'directory',
          title: listing.title,
          description: listing.description,
          location: [listing.town, listing.county].filter(Boolean).join(', '),
          href: `/directory?department=${listing.department}&q=${encodeURIComponent(term)}`,
          category: `${departmentLabels[listing.department] ?? 'Local listing'} · ${listing.category}`,
          trustLabel: listing.auto_published_at ? 'Published' : 'Approved listing',
          auto_published_at: listing.auto_published_at,
          promotionTierRank: 0,
          priceAmount: listing.price,
          price: listing.price === null
            ? null
            : `KSh ${Number(listing.price).toLocaleString('en-KE')}${listing.price_unit ? ` / ${listing.price_unit}` : ''}`,
        }))

        if (active) setResults([...propertyResults, ...spaceResults, ...serviceResults, ...jobResults, ...directoryResults])
      } catch (searchError) {
        console.error('Could not search MTAA listings:', searchError)
        if (active) setError(`Could not search listings: ${getErrorMessage(searchError)}`)
      } finally {
        if (active) setLoading(false)
      }
    }

    void searchListings()
    return () => { active = false }
  }, [county, searchText])

  const filteredResults = useMemo(
    () => searchText.length < 2
      ? []
      : department === 'all' ? results : results.filter((result) => result.department === department),
    [department, results, searchText],
  )
  const sortedResults = useMemo(() => {
    if (sortOrder === 'relevance') {
      return [...filteredResults].sort((a, b) => {
        const aFeatured = currentTime !== null && a.featuredUntil ? new Date(a.featuredUntil).getTime() > currentTime : false
        const bFeatured = currentTime !== null && b.featuredUntil ? new Date(b.featuredUntil).getTime() > currentTime : false
        return b.promotionTierRank - a.promotionTierRank
          || Number(bFeatured) - Number(aFeatured)
      })
    }
    return [...filteredResults].sort((a, b) => {
      if (a.priceAmount === null) return b.priceAmount === null ? 0 : 1
      if (b.priceAmount === null) return -1
      return sortOrder === 'price-asc'
        ? a.priceAmount - b.priceAmount
        : b.priceAmount - a.priceAmount
    })
  }, [currentTime, filteredResults, sortOrder])
  const pageCount = Math.max(1, Math.ceil(sortedResults.length / RESULTS_PER_PAGE))
  const visiblePage = Math.min(page, pageCount)
  const visibleResults = sortedResults.slice((visiblePage - 1) * RESULTS_PER_PAGE, visiblePage * RESULTS_PER_PAGE)

  function submitSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const query = String(formData.get('q') ?? '').trim()
    setPage(1)
    router.push(query ? `/search?q=${encodeURIComponent(query)}` : '/search')
  }

  return (
    <main id="main-content" className="min-h-screen bg-[#f7f8f5] text-slate-900">
      <PublicHeader />

      <section className="relative isolate overflow-hidden bg-emerald-950 px-5 py-12 text-white sm:py-16">
        <div aria-hidden="true" className="absolute -right-20 -top-32 -z-10 size-96 rounded-full bg-lime-400/10 blur-3xl" />
        <div className="mx-auto max-w-7xl">
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-lime-300">One search, across MTAA</p>
          <h1 className="mt-2 text-3xl font-black tracking-tight sm:text-5xl">Find what you need in Kenya.</h1>
          <p className="mt-3 max-w-2xl leading-7 text-emerald-100">Search verified homes, business spaces, service providers, moving support and property jobs in one place.</p>
          <form onSubmit={submitSearch} className="mt-7 grid gap-3 rounded-2xl bg-white p-3 text-slate-900 sm:grid-cols-[1fr_auto]">
            <label className="sr-only" htmlFor="keja-search">Search across MTAA</label>
            <input id="keja-search" name="q" type="search" defaultValue={searchText} minLength={2} maxLength={100} placeholder="Try “2 bedroom in Nakuru”, “mover”, or “electrician”" className="min-w-0 rounded-xl border border-slate-200 px-4 py-3.5 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100" />
            <button type="submit" className="rounded-xl bg-emerald-800 px-6 py-3.5 font-bold text-white hover:bg-emerald-900">Search MTAA</button>
          </form>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-9 sm:py-12">
        <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
          <label className="text-sm font-semibold text-slate-700">Filter by county
            <select value={county} onChange={(event) => { setCounty(event.target.value); setPage(1) }} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 sm:max-w-sm">
              <option value="">All counties</option>
              {KENYA_COUNTIES.map((name) => <option key={name}>{name}</option>)}
            </select>
          </label>
          {searchText && <p className="text-sm text-slate-600">Results for <span className="font-bold text-slate-900">“{searchText}”</span></p>}
        </div>

        <div className="mt-7 flex flex-wrap gap-2" aria-label="Filter results by department">
          {DEPARTMENTS.map((item) => (
            <button key={item.value} type="button" aria-pressed={department === item.value} onClick={() => { setDepartment(item.value); setPage(1) }} className={`rounded-full px-4 py-2 text-sm font-bold transition ${department === item.value ? 'bg-emerald-800 text-white' : 'border border-slate-300 bg-white text-slate-700 hover:border-emerald-700'}`}>
              {item.label}{item.value === 'all' ? ` (${results.length})` : ` (${results.filter((result) => result.department === item.value).length})`}
            </button>
          ))}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-600" aria-live="polite">
            {sortedResults.length > 0
              ? `Showing ${(visiblePage - 1) * RESULTS_PER_PAGE + 1}–${Math.min(visiblePage * RESULTS_PER_PAGE, sortedResults.length)} of ${sortedResults.length} results`
              : ''}
          </p>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
            Sort
            <select
              value={sortOrder}
              onChange={(event) => {
                setSortOrder(event.target.value as SortOrder)
                setPage(1)
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2"
            >
              <option value="relevance">Best match</option>
              <option value="price-asc">Price: low to high</option>
              <option value="price-desc">Price: high to low</option>
            </select>
          </label>
        </div>

        <div className="mt-6" aria-live="polite">
          {searchText.length < 2 ? <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center"><h2 className="text-xl font-bold">Start with one search</h2><p className="mt-2 text-slate-600">Search by name, service, job, property type, or Kenyan county.</p></div>
            : loading ? <p className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-slate-600">Searching across MTAA…</p>
            : error ? <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-6 text-red-800">{error}</p>
              : filteredResults.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center"><h2 className="text-xl font-bold">No matching listings yet</h2><p className="mt-2 text-slate-600">Try a different search or county. New departments will join this search as MTAA grows.</p></div>
                  : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{visibleResults.map((result) => (
              <article key={`${result.department}-${result.id}`} className="group flex flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-1 hover:border-emerald-200 hover:shadow-xl">
                <div className="relative aspect-[16/10] overflow-hidden bg-gradient-to-br from-emerald-100 via-lime-50 to-teal-100">
                  {result.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={result.imageUrl} alt={result.title} loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                  )}
                  <span className="absolute left-3 top-3 rounded-full bg-white/95 px-3 py-1 text-xs font-bold capitalize text-emerald-950 shadow-sm">
                    {result.department === 'property' ? 'Home & land' : result.department === 'space' ? 'Business space' : result.department === 'service' ? 'Service' : result.department === 'job' ? 'Job' : 'Everyday listing'}
                  </span>
                  {currentTime !== null && result.featuredUntil && new Date(result.featuredUntil).getTime() > currentTime && (
                    <span className="absolute right-3 top-3 rounded-full bg-lime-300 px-3 py-1 text-xs font-bold text-emerald-950 shadow-sm">Featured</span>
                  )}
                  {result.hasVideo && <span className="absolute bottom-3 left-3 rounded-full bg-slate-950/75 px-3 py-1 text-xs font-semibold text-white">Video tour available</span>}
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">{result.category}</p>
                  <h2 className="mt-2 line-clamp-2 text-xl font-bold leading-snug text-slate-950">{result.title}</h2>
                  <p className="mt-2 flex items-start gap-2 text-sm text-slate-600">
                    <span aria-hidden="true">⌖</span>
                    <span className="line-clamp-2">{result.location || 'Kenya'}</span>
                  </p>
                  <p className="mt-4 text-2xl font-black tracking-tight text-emerald-950">{result.price ?? 'Contact for price'}</p>
                  {result.details && result.details.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {result.details.map((detail) => <span key={detail} className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-950">{detail}</span>)}
                    </div>
                  )}
                  <p className="mt-4 line-clamp-3 flex-1 text-sm leading-6 text-slate-600">{result.description || 'Contact the lister for more information about this listing.'}</p>
                  <AutomatedPublicationNotice publishedAt={result.auto_published_at} />
                  <div className="mt-5 flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
                    <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">{result.trustLabel}</span>
                    <Link href={result.href} className="inline-flex items-center gap-2 rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-900">
                      View details <span aria-hidden="true">→</span>
                    </Link>
                  </div>
                </div>
              </article>
                  ))}
                    {pageCount > 1 && <nav aria-label="Search result pages" className="col-span-full flex items-center justify-center gap-3">
                      <button type="button" disabled={visiblePage === 1} onClick={() => setPage((current) => current - 1)} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50">Previous</button>
                      <span className="text-sm text-slate-600">Page {visiblePage} of {pageCount}</span>
                      <button type="button" disabled={visiblePage === pageCount} onClick={() => setPage((current) => current + 1)} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50">Next</button>
                    </nav>}
                  </div>}
        </div>
      </section>
    </main>
  )
}

export default function SearchPage() {
  return <Suspense fallback={<main className="min-h-screen bg-[#f7f8f5] p-10 text-center text-slate-600">Loading MTAA search…</main>}><SearchContent /></Suspense>
}
