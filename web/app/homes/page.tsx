'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import PublicHeader from '@/lib/PublicHeader'
import { getErrorMessage } from '@/lib/errors'
import { KENYA_COUNTIES } from '@/lib/kenyaLocations'
import KejaMap, { type KejaMapMarker, type KejaMapPoint } from '@/lib/KejaMap'
import PropertySearchAreaPicker from '@/lib/PropertySearchAreaPicker'
import { isListingStale } from '@/lib/listingFreshness'
import { useKejaLanguage } from '@/lib/language'
import { useLowDataMode } from '@/lib/LowDataMode'
import { getPublicListingPromotionRanks } from '@/lib/subscriptionPromotions'
import AutomatedPublicationNotice from '@/lib/AutomatedPublicationNotice'

interface NearbyService {
  category: string
  name: string
  distance_m: number
}

interface PropertyMapPoint {
  property_id: string
  latitude: number
  longitude: number
  is_approximate: boolean
}

interface ResidentialProperty {
  id: string
  created_at: string
  last_confirmed_at: string
  title: string
  listing_type: 'rent' | 'sale' | 'short_stay'
  property_type: string
  monthly_rent: number | null
  sale_price: number | null
  nightly_price: number | null
  land_size_acres: number | null
  commercial_use: string | null
  bedrooms: number
  bathrooms: number
  size_sqm: number | null
  parking_spaces: number
  water_available: boolean
  electricity_available: boolean
  internet_available: boolean
  pets_allowed: boolean
  furnished: boolean
  available_date: string | null
  location_label: string
  county: string | null
  town: string | null
  ward: string | null
  listing_status: string
  verification_status: string
  auto_published_at: string | null
  featured_until: string | null
  promotionTierRank: number
  rental_property_media: Array<{ storage_path: string; media_type: 'image' | 'video' }>
  property_nearby_services: NearbyService[]
  rental_property_reviews: Array<{ rating: number }>
  coverUrl?: string
}

const servicePhrases: Array<{ keys: string[]; category: string }> = [
  { keys: ['hospital', 'healthcare'], category: 'hospital' },
  { keys: ['school'], category: 'school' },
  { keys: ['university', 'campus'], category: 'university' },
  { keys: ['supermarket', 'grocer'], category: 'supermarket' },
  { keys: ['pharmacy', 'chemist'], category: 'pharmacy' },
  { keys: ['matatu', 'stage'], category: 'matatu_stage' },
  { keys: ['bus stop', 'busstop'], category: 'bus_stop' },
  { keys: ['petrol', 'fuel'], category: 'petrol_station' },
  { keys: ['restaurant', 'restaurants'], category: 'restaurant' },
  { keys: ['bank', 'atm'], category: 'bank' },
]

function parseSearch(query: string) {
  const normalized = query.toLowerCase()
  const bedrooms = normalized.match(/(\d+)\s*(?:bed|bedroom)/)?.[1]
  const budget = normalized.match(/(?:under|below|less than|up to|max(?:imum)?|<=?)\s*(?:ksh|kes)?\s*([\d,]+)/)?.[1]
  const radiusKm = normalized.match(/(?:within|near(?:by)?(?: within)?)\s*(500\s*m|[\d.]+\s*km)/)?.[1]
  const radiusMeters = radiusKm
    ? radiusKm.includes('m') && !radiusKm.includes('km')
      ? Number.parseFloat(radiusKm) : Number.parseFloat(radiusKm) * 1000
    : 5000
  return {
    bedrooms: bedrooms ? Number(bedrooms) : null,
    budget: budget ? Number(budget.replaceAll(',', '')) : null,
    radiusMeters,
    requiredCategories: servicePhrases
      .filter(({ keys }) => keys.some((key) => normalized.includes(key)))
      .map(({ category }) => category),
    parking: /\bparking\b/.test(normalized),
    water: /\bwater\b/.test(normalized),
    location: normalized.match(/\bin\s+([a-z][a-z\s-]*?)(?=,| under | below | near | with |$)/)?.[1]?.trim() ?? '',
  }
}

function formatKes(amount: number): string {
  return `KSh ${new Intl.NumberFormat('en-KE').format(amount)}`
}

function summarizeNearbyServices(property: ResidentialProperty, categories: string[], radius: number, noListingsLabel: string, listedLabel: string): string {
  const services = property.property_nearby_services
    .filter((service) => categories.includes(service.category) && service.distance_m <= radius)
    .sort((a, b) => a.distance_m - b.distance_m)
  if (services.length === 0) return noListingsLabel
  return `${services.length} ${listedLabel} · ${services.slice(0, 2).map((service) => service.name).join(', ')}`
}

function distanceMeters(fromLat: number, fromLon: number, toLat: number, toLon: number): number {
  const radians = (degrees: number) => degrees * Math.PI / 180
  const latitudeDelta = radians(toLat - fromLat)
  const longitudeDelta = radians(toLon - fromLon)
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(fromLat)) * Math.cos(radians(toLat)) * Math.sin(longitudeDelta / 2) ** 2
  return Math.round(6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine)))
}

function isPointInPolygon(point: KejaMapPoint, polygon: KejaMapPoint[]): boolean {
  let inside = false
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const currentPoint = polygon[index]
    const previousPoint = polygon[previous]
    const crossesLatitude = (currentPoint.latitude > point.latitude) !== (previousPoint.latitude > point.latitude)
    const intersectionLongitude = (previousPoint.longitude - currentPoint.longitude)
      * (point.latitude - currentPoint.latitude)
      / (previousPoint.latitude - currentPoint.latitude)
      + currentPoint.longitude
    if (crossesLatitude && point.longitude < intersectionLongitude) inside = !inside
  }
  return inside
}

export default function HomesMarketplacePage() {
  const { t } = useKejaLanguage()
  const { enabled: lowData } = useLowDataMode()
  const [properties, setProperties] = useState<ResidentialProperty[]>([])
  const [mapPointsById, setMapPointsById] = useState<Map<string, PropertyMapPoint>>(new Map())
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')
  const [search, setSearch] = useState('')
  const [county, setCounty] = useState('')
  const [listingType, setListingType] = useState<'rent' | 'sale' | 'short_stay'>('rent')
  const [propertyType, setPropertyType] = useState('all')
  const [maxPrice, setMaxPrice] = useState('')
  const [minBedrooms, setMinBedrooms] = useState('')
  const [availableBy, setAvailableBy] = useState('')
  const [petsAllowed, setPetsAllowed] = useState(false)
  const [furnishedOnly, setFurnishedOnly] = useState(false)
  const [parkingRequired, setParkingRequired] = useState(false)
  const [waterRequired, setWaterRequired] = useState(false)
  const [electricityRequired, setElectricityRequired] = useState(false)
  const [internetRequired, setInternetRequired] = useState(false)
  const [sortOrder, setSortOrder] = useState<'featured' | 'newest' | 'price_asc' | 'price_desc'>('featured')
  const [serviceRadius, setServiceRadius] = useState(2000)
  const [selectedLocation, setSelectedLocation] = useState<{ latitude: number; longitude: number } | null>(null)
  const [selectedServiceCategory, setSelectedServiceCategory] = useState('all')
  const [presentation, setPresentation] = useState<'list' | 'map'>('list')
  const [areaMapOpen, setAreaMapOpen] = useState(false)
  const [searchArea, setSearchArea] = useState<KejaMapPoint[]>([])
  const [draftArea, setDraftArea] = useState<KejaMapPoint[]>([])
  const [favorites, setFavorites] = useState<Set<string>>(new Set())
  const [comparison, setComparison] = useState<Set<string>>(new Set())
  const [userId, setUserId] = useState<string | null>(null)
  const [actionMessage, setActionMessage] = useState('')
  const [savingSearch, setSavingSearch] = useState(false)
  const [currentTime, setCurrentTime] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    async function loadListings() {
      try {
        setLoading(true)
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) throw sessionError
        const currentUserId = sessionData.session?.user.id ?? null
        if (active) setUserId(currentUserId)

        let listingsQuery = supabase.from('rental_properties').select(`
            id,created_at,title,listing_type,property_type,monthly_rent,sale_price,nightly_price,land_size_acres,commercial_use,bedrooms,bathrooms,
            size_sqm,parking_spaces,water_available,electricity_available,internet_available,pets_allowed,furnished,available_date,location_label,county,town,ward,
            listing_status,verification_status,auto_published_at,featured_until,last_confirmed_at,
            rental_property_media(storage_path,media_type),
            property_nearby_services(category,name,distance_m),
            public_rental_property_reviews(rating)
          `).in('listing_status', ['available', 'available_soon', 'occupied']).eq('verification_status', 'verified')
        if (county) listingsQuery = listingsQuery.eq('county', county)
        const [{ data, error }, favoriteResult] = await Promise.all([
          listingsQuery.order('created_at', { ascending: false }).limit(200),
          currentUserId
            ? supabase.from('rental_property_favorites').select('property_id').eq('user_id', currentUserId)
            : Promise.resolve({ data: [], error: null }),
        ])
        if (error) throw error
        if (favoriteResult.error) throw favoriteResult.error

        const promotionRanks = await getPublicListingPromotionRanks(
          'property',
          (data ?? []).map((property) => property.id),
        )
        const rows = ((data ?? []) as unknown as ResidentialProperty[]).map((property) => ({
          ...property,
          promotionTierRank: promotionRanks.get(property.id) ?? 0,
        })).sort((a, b) => {
          const aFeatured = a.featured_until ? new Date(a.featured_until).getTime() > Date.now() : false
          const bFeatured = b.featured_until ? new Date(b.featured_until).getTime() > Date.now() : false
          return b.promotionTierRank - a.promotionTierRank
            || Number(bFeatured) - Number(aFeatured)
            || new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        })
        const coverPaths = rows.map((property) =>
          property.rental_property_media.find((media) => media.media_type === 'image')?.storage_path
        ).filter((path): path is string => Boolean(path))
        const urls = new Map<string, string>()
        if (coverPaths.length) {
          if (lowData) {
            const compressedPaths = coverPaths.slice(0, 36)
            const signedUrls = await Promise.all(compressedPaths.map(async (path) => {
              const { data: signed, error: signedError } = await supabase.storage
                .from('rental-property-media')
                .createSignedUrl(path, 300, {
                  transform: { width: 640, height: 400, quality: 55, resize: 'cover' },
                })
              if (signedError) throw signedError
              return { path, signedUrl: signed.signedUrl }
            }))
            for (const signed of signedUrls) urls.set(signed.path, signed.signedUrl)
          } else {
            const { data: signedUrls, error: signedError } = await supabase.storage
              .from('rental-property-media')
              .createSignedUrls(coverPaths, 300)
            if (signedError) throw signedError
            for (const signed of signedUrls ?? []) {
              if (signed.path && signed.signedUrl) urls.set(signed.path, signed.signedUrl)
            }
          }
        }

        if (active) {
          setProperties(rows.map((property) => ({
            ...property,
            coverUrl: property.rental_property_media.find((media) => media.media_type === 'image')
              ? urls.get(property.rental_property_media.find((media) => media.media_type === 'image')?.storage_path ?? '')
              : undefined,
          })))
          setFavorites(new Set((favoriteResult.data ?? []).map((row) => row.property_id)))
        }
      } catch (error) {
        if (active) setErrorMessage(getErrorMessage(error))
      } finally {
        if (active) setLoading(false)
      }
    }

    const timer = window.setTimeout(() => {
      setCurrentTime(Date.now())
      const saved = window.localStorage.getItem('keja-property-comparison')
      if (!saved) return
      try {
        setComparison(new Set(JSON.parse(saved) as string[]))
      } catch {
        window.localStorage.removeItem('keja-property-comparison')
      }
    }, 0)
    void loadListings()
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [county, lowData])

  const needsMapPoints = presentation === 'map'
    || selectedLocation !== null
    || areaMapOpen
    || searchArea.length >= 3

  useEffect(() => {
    let active = true
    if (!needsMapPoints || properties.length === 0) {
      return () => { active = false }
    }

    async function loadMapPoints() {
      try {
        const { data, error } = await supabase.rpc('rental_property_map_points', {
          property_ids: properties.map((property) => property.id),
        })
        if (error) throw error
        if (active) {
          setMapPointsById(new Map(
            ((data ?? []) as PropertyMapPoint[]).map((point) => [point.property_id, point])
          ))
        }
      } catch (error) {
        if (active) {
          setActionMessage(getErrorMessage(error))
          setMapPointsById(new Map())
        }
      }
    }

    void loadMapPoints()
    return () => { active = false }
  }, [properties, needsMapPoints])

  const parsed = useMemo(() => parseSearch(search), [search])
  const recommendedProperties = useMemo(() => {
    const savedProperties = properties.filter((property) => favorites.has(property.id))
    if (savedProperties.length === 0) return []

    return properties
      .filter((property) => property.listing_type === listingType
        && !favorites.has(property.id)
        && property.listing_status !== 'occupied')
      .map((property) => {
        const price = listingType === 'rent' ? property.monthly_rent : listingType === 'short_stay' ? property.nightly_price : property.sale_price
        const score = Math.max(...savedProperties.map((saved) => {
          let similarity = 0
          if (saved.location_label.toLowerCase() === property.location_label.toLowerCase()) similarity += 3
          else if (saved.location_label.toLowerCase().includes(property.location_label.toLowerCase())
            || property.location_label.toLowerCase().includes(saved.location_label.toLowerCase())) similarity += 2
          if (saved.property_type === property.property_type) similarity += 2
          if (Math.abs(saved.bedrooms - property.bedrooms) <= 1) similarity += 1
          const savedPrice = listingType === 'rent' ? saved.monthly_rent : listingType === 'short_stay' ? saved.nightly_price : saved.sale_price
          if (price && savedPrice && Math.abs(price - savedPrice) / Math.max(price, savedPrice) <= 0.3) similarity += 1
          return similarity
        }))
        return { property, score }
      })
      .filter(({ score }) => score >= 3)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(({ property }) => property)
  }, [properties, favorites, listingType])

  const filteredProperties = useMemo(() => properties.filter((property) => {
    const price = listingType === 'rent' ? property.monthly_rent : listingType === 'short_stay' ? property.nightly_price : property.sale_price
    const fullLocation = [property.location_label, property.ward, property.town, property.county].filter(Boolean).join(' ')
    const queryText = `${property.title} ${property.property_type} ${fullLocation}`.toLowerCase()
    const matchesLocation = parsed.location
      ? fullLocation.toLowerCase().includes(parsed.location)
      : true
    const matchesQuery = !search || queryText.includes(search.toLowerCase())
      || (parsed.location.length > 0 && matchesLocation)
    const requiredCategories = parsed.requiredCategories
    const mapPoint = mapPointsById.get(property.id)
    return property.listing_type === listingType
      && (propertyType === 'all' || property.property_type === propertyType)
      && matchesQuery
      && matchesLocation
      && (!county || (property.county ?? property.location_label).toLowerCase().includes(county.toLowerCase()))
      && (price !== null && price !== undefined)
      && (!selectedLocation
        || (mapPoint !== undefined
          && distanceMeters(selectedLocation.latitude, selectedLocation.longitude, mapPoint.latitude, mapPoint.longitude) <= serviceRadius))
      && (searchArea.length < 3 || (mapPoint !== undefined && isPointInPolygon(mapPoint, searchArea)))
      && (!maxPrice || price <= Number(maxPrice))
      && (!parsed.budget || price <= parsed.budget)
      && (!minBedrooms || property.bedrooms >= Number(minBedrooms))
      && (!availableBy || property.listing_status === 'available'
        || (property.listing_status === 'available_soon'
          && property.available_date !== null
          && property.available_date <= availableBy))
      && (!petsAllowed || property.pets_allowed)
      && (!furnishedOnly || property.furnished)
      && (!parkingRequired || property.parking_spaces > 0)
      && (!waterRequired || property.water_available)
      && (!electricityRequired || property.electricity_available)
      && (!internetRequired || property.internet_available)
      && (parsed.bedrooms === null || property.bedrooms === parsed.bedrooms)
      && (!parsed.parking || property.parking_spaces > 0)
      && (!parsed.water || property.water_available)
      && (selectedServiceCategory === 'all' || property.property_nearby_services.some(
        (service) => service.category === selectedServiceCategory && service.distance_m <= serviceRadius
      ))
      && requiredCategories.every((category) => property.property_nearby_services.some(
        (service) => service.category === category && service.distance_m <= Math.min(serviceRadius, parsed.radiusMeters)
      ))
  }), [properties, listingType, propertyType, search, county, maxPrice, minBedrooms, availableBy, petsAllowed, furnishedOnly, parkingRequired, waterRequired, electricityRequired, internetRequired, serviceRadius, selectedServiceCategory, selectedLocation, searchArea, mapPointsById, parsed])
  const sortedProperties = useMemo(() => [...filteredProperties].sort((a, b) => {
    if (sortOrder === 'newest') return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    if (sortOrder === 'price_asc' || sortOrder === 'price_desc') {
      const getPrice = (property: ResidentialProperty) => listingType === 'rent'
        ? property.monthly_rent ?? Number.POSITIVE_INFINITY
        : listingType === 'short_stay'
          ? property.nightly_price ?? Number.POSITIVE_INFINITY
          : property.sale_price ?? Number.POSITIVE_INFINITY
      return (getPrice(a) - getPrice(b)) * (sortOrder === 'price_asc' ? 1 : -1)
    }
    const aFeatured = currentTime !== null && a.featured_until ? new Date(a.featured_until).getTime() > currentTime : false
    const bFeatured = currentTime !== null && b.featured_until ? new Date(b.featured_until).getTime() > currentTime : false
    return b.promotionTierRank - a.promotionTierRank
      || Number(bFeatured) - Number(aFeatured)
  }), [currentTime, filteredProperties, listingType, sortOrder])

  const useCurrentLocation = () => {
    setActionMessage('')
    if (!navigator.geolocation) {
      setActionMessage('Location search is not supported by this browser.')
      return
    }

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setSelectedLocation({ latitude: coords.latitude, longitude: coords.longitude })
        setActionMessage('Showing homes within the selected radius. Distances use approximate public map pins.')
      },
      (error) => {
        setActionMessage(error.code === error.PERMISSION_DENIED
          ? 'Location permission was denied. Allow location access in your browser to search nearby.'
          : 'Your location could not be determined. Try again or search by area name.')
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    )
  }

  const changeComparison = (propertyId: string) => {
    setComparison((current) => {
      const next = new Set(current)
      if (next.has(propertyId)) next.delete(propertyId)
      else if (next.size < 3) next.add(propertyId)
      else {
        setActionMessage('Compare up to three properties at a time.')
        return current
      }
      window.localStorage.setItem('keja-property-comparison', JSON.stringify([...next]))
      return next
    })
  }

  const toggleFavorite = async (propertyId: string) => {
    if (!userId) {
      setActionMessage('Sign in from the dashboard to save properties.')
      return
    }
    setActionMessage('')
    const isFavorite = favorites.has(propertyId)
    const result = isFavorite
      ? await supabase.from('rental_property_favorites').delete().eq('user_id', userId).eq('property_id', propertyId)
      : await supabase.from('rental_property_favorites').insert({ user_id: userId, property_id: propertyId })
    if (result.error) {
      setActionMessage(getErrorMessage(result.error))
      return
    }
    setFavorites((current) => {
      const next = new Set(current)
      if (isFavorite) next.delete(propertyId)
      else next.add(propertyId)
      return next
    })
  }

  const saveCurrentSearch = async () => {
    if (!userId) {
      setActionMessage('Sign in to save a search and get new-listing notifications.')
      return
    }
    if (selectedLocation) {
      setActionMessage('Saved-search alerts currently support area-name searches, not browser-location radius searches. Clear your location to save this search.')
      return
    }
    setSavingSearch(true)
    setActionMessage('')
    const { error } = await supabase.from('rental_saved_searches').insert({
      user_id: userId,
      search_text: search.trim().slice(0, 300),
      location: parsed.location,
      county: county || null,
      listing_type: listingType,
      max_price: maxPrice ? Number(maxPrice) : parsed.budget,
      min_bedrooms: minBedrooms ? Number(minBedrooms) : parsed.bedrooms,
      service_categories: [...new Set([
        ...parsed.requiredCategories,
        ...(selectedServiceCategory === 'all' ? [] : [selectedServiceCategory]),
      ])],
      service_radius_m: Math.min(serviceRadius, parsed.radiusMeters),
      notify_new_listings: true,
    })
    setActionMessage(error
      ? getErrorMessage(error)
      : 'Search saved. You’ll get an in-app notification when a verified listing matches its main filters.')
    setSavingSearch(false)
  }

  const comparedProperties = properties.filter((property) => comparison.has(property.id))
  const mapMarkers = useMemo(() => sortedProperties.flatMap((property) => {
    const point = mapPointsById.get(property.id)
    return point
      ? [{
          id: property.id,
          latitude: point.latitude,
          longitude: point.longitude,
          label: `${property.title} · ${property.location_label}`,
          href: `/properties/${property.id}`,
        }]
      : []
  }), [sortedProperties, mapPointsById])
  const areaMarkers = useMemo<KejaMapMarker[]>(() => properties.flatMap((property) => {
    const point = mapPointsById.get(property.id)
    return point
      ? [{
          id: property.id,
          latitude: point.latitude,
          longitude: point.longitude,
          label: `${property.title} · ${property.location_label}`,
          href: `/properties/${property.id}`,
        }]
      : []
  }), [properties, mapPointsById])

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <PublicHeader />

      <section id="main-content" tabIndex={-1} className="bg-emerald-950 px-5 py-10 text-white sm:py-14">
        <div className="mx-auto max-w-7xl">
          <p className="text-sm font-semibold uppercase tracking-wide text-lime-300">{t('homes')}</p>
          <h1 className="mt-2 text-3xl font-extrabold sm:text-4xl">{t('homeSearchTitle')}</h1>
          <p className="mt-2 max-w-2xl text-sm text-emerald-100">{t('homeSearchDescription')} Try “2 bedroom in Ruiru under 25,000 near a hospital with parking and water”.</p>
          <div className="mt-6 grid gap-3 rounded-2xl bg-white p-3 text-slate-900 shadow-xl md:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto_auto]">
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('naturalSearch')} aria-label="Search residential properties" className="min-w-0 rounded-lg border border-slate-300 px-4 py-3" />
            <select value={county} onChange={(event) => setCounty(event.target.value)} aria-label={t('county')} className="rounded-lg border border-slate-300 bg-white px-3 py-3">
              <option value="">{t('allCounties')}</option>
              {KENYA_COUNTIES.map((name) => <option key={name}>{name}</option>)}
            </select>
            <select value={listingType} onChange={(event) => setListingType(event.target.value as 'rent' | 'sale' | 'short_stay')} aria-label="Listing type" className="rounded-lg border border-slate-300 bg-white px-3 py-3">
              <option value="rent">{t('forRent')}</option>
              <option value="sale">{t('forSale')}</option>
              <option value="short_stay">{t('shortStays')}</option>
            </select>
            <select value={propertyType} onChange={(event) => setPropertyType(event.target.value)} aria-label="Property type" className="rounded-lg border border-slate-300 bg-white px-3 py-3">
              <option value="all">{t('allPropertyTypes')}</option>
              {['apartment', 'house', 'bedsitter', 'studio', 'townhouse', 'land', 'commercial', 'short_stay', 'other'].map((type) => <option key={type} value={type}>{type.replaceAll('_', ' ')}</option>)}
            </select>
            <input type="number" min="0" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} placeholder={listingType === 'rent' ? t('maxMonthlyPrice') : listingType === 'short_stay' ? t('maxNightlyPrice') : t('maxPriceKes')} aria-label={t('maxPriceKes')} className="w-full rounded-lg border border-slate-300 px-3 py-3 md:w-44" />
            <select value={minBedrooms} onChange={(event) => setMinBedrooms(event.target.value)} aria-label={t('anyBedrooms')} className="rounded-lg border border-slate-300 bg-white px-3 py-3">
              <option value="">{t('anyBedrooms')}</option>
              {[0, 1, 2, 3, 4, 5].map((beds) => <option key={beds} value={beds}>{beds === 0 ? t('bedsitterStudio') : `${beds}+ ${t('bedrooms')}`}</option>)}
            </select>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-blue-100">
            <button type="button" onClick={useCurrentLocation} className="rounded-md bg-white px-3 py-1.5 font-semibold text-blue-900">
              {selectedLocation ? t('refreshMyLocation') : t('useMyLocation')}
            </button>
            {selectedLocation && (
              <button type="button" onClick={() => setSelectedLocation(null)} className="underline underline-offset-2">
                {t('clearLocation')}
              </button>
            )}
            <button type="button" onClick={() => {
              setDraftArea(searchArea)
              setAreaMapOpen(true)
            }} className="rounded-md bg-white px-3 py-1.5 font-semibold text-blue-900">
              {searchArea.length >= 3 ? t('editMapArea') : t('drawSearchArea')}
            </button>
            {searchArea.length >= 3 && (
              <button type="button" onClick={() => setSearchArea([])} className="underline underline-offset-2">
                {t('clearDrawnArea')}
              </button>
            )}
            <label>
              {t('locationRadius')}
              <select value={serviceRadius} onChange={(event) => setServiceRadius(Number(event.target.value))} className="ml-2 rounded-md border-0 bg-white px-2 py-1.5 text-slate-900">
                <option value={500}>500 m</option><option value={1000}>1 km</option><option value={2000}>2 km</option><option value={5000}>5 km</option>
              </select>
            </label>
            <label>
              {t('service')}
              <select value={selectedServiceCategory} onChange={(event) => setSelectedServiceCategory(event.target.value)} className="ml-2 rounded-md border-0 bg-white px-2 py-1.5 text-slate-900">
                <option value="all">{t('anyService')}</option>
                {[
                  ['hospital', 'Hospital'], ['school', 'School'], ['university', 'University'],
                  ['supermarket', 'Supermarket'], ['pharmacy', 'Pharmacy'], ['bank', 'Bank'],
                  ['atm', 'ATM'], ['petrol_station', 'Petrol station'], ['matatu_stage', 'Matatu stage'],
                  ['bus_stop', 'Bus stop'], ['railway_station', 'Railway station'],
                  ['restaurant', 'Restaurant'], ['cafe', 'Cafe'], ['gym', 'Gym'],
                  ['mosque', 'Mosque'], ['church', 'Church'], ['police_station', 'Police station'],
                  ['fire_station', 'Fire station'], ['park', 'Park'], ['shop', 'Shop'],
                  ['mpesa_agent', 'M-Pesa agent'],
                ].map(([category, label]) => <option key={category} value={category}>{label}</option>)}
              </select>
            </label>
            <span>Natural search filters beds, budget, location, amenities and named services.</span>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <button type="button" onClick={() => void saveCurrentSearch()} disabled={savingSearch} className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-blue-900 disabled:opacity-60">
              {savingSearch ? t('savingSearch') : t('saveThisSearch')}
            </button>
            <Link href="/saved-searches" className="text-sm font-semibold text-blue-100 underline underline-offset-2">{t('manageSavedSearches')}</Link>
            <Link href="/saved" className="text-sm font-semibold text-blue-100 underline underline-offset-2">{t('savedHomes')}</Link>
          </div>
          <details className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-sm">
            <summary className="cursor-pointer font-bold">{t('moreFilters')} <span className="ml-1 text-sm font-medium text-slate-500">({[availableBy !== '', petsAllowed, furnishedOnly, parkingRequired, waterRequired, electricityRequired, internetRequired].filter(Boolean).length} {t('selectedFilters')})</span></summary>
            <div className="mt-4 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-sm font-semibold text-slate-700">{t('availableBy')}
                <input type="date" value={availableBy} min={currentTime ? new Date(currentTime).toISOString().slice(0, 10) : undefined} onChange={(event) => setAvailableBy(event.target.value)} className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal" />
                <span className="mt-1 block text-xs font-normal text-slate-500">{t('availableDateHelp')}</span>
              </label>
              <fieldset className="sm:col-span-2 lg:col-span-2">
                <legend className="text-sm font-semibold text-slate-700">{t('homeFeatures')}</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-700"><input type="checkbox" checked={petsAllowed} onChange={(event) => setPetsAllowed(event.target.checked)} className="size-4 accent-emerald-800" />{t('petsAllowed')}</label>
                  <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-700"><input type="checkbox" checked={furnishedOnly} onChange={(event) => setFurnishedOnly(event.target.checked)} className="size-4 accent-emerald-800" />{t('furnished')}</label>
                  <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-700"><input type="checkbox" checked={parkingRequired} onChange={(event) => setParkingRequired(event.target.checked)} className="size-4 accent-emerald-800" />{t('parking')}</label>
                  <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-700"><input type="checkbox" checked={waterRequired} onChange={(event) => setWaterRequired(event.target.checked)} className="size-4 accent-emerald-800" />{t('waterAvailable')}</label>
                  <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-700"><input type="checkbox" checked={electricityRequired} onChange={(event) => setElectricityRequired(event.target.checked)} className="size-4 accent-emerald-800" />{t('electricity')}</label>
                  <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-700"><input type="checkbox" checked={internetRequired} onChange={(event) => setInternetRequired(event.target.checked)} className="size-4 accent-emerald-800" />{t('internet')}</label>
                </div>
              </fieldset>
            </div>
          </details>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">{t('residentialListings')} <span className="text-base font-medium text-slate-500">({filteredProperties.length})</span></h2>
            <p className="mt-1 text-sm text-slate-500">{t('approximatePinsNote')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-sm font-semibold text-slate-700">{t('sort')}
              <select value={sortOrder} onChange={(event) => setSortOrder(event.target.value as typeof sortOrder)} className="ml-2 rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="featured">{t('featuredFirst')}</option>
                <option value="newest">{t('newest')}</option>
                <option value="price_asc">{t('priceLowHigh')}</option>
                <option value="price_desc">{t('priceHighLow')}</option>
              </select>
            </label>
            <div className="flex rounded-lg border border-slate-300 bg-white p-1 text-sm">
              <button type="button" onClick={() => setPresentation('list')} aria-pressed={presentation === 'list'} className={`rounded-md px-3 py-1.5 ${presentation === 'list' ? 'bg-emerald-800 text-white' : 'text-slate-700'}`}>{t('list')}</button>
              <button type="button" onClick={() => setPresentation('map')} aria-pressed={presentation === 'map'} className={`rounded-md px-3 py-1.5 ${presentation === 'map' ? 'bg-emerald-800 text-white' : 'text-slate-700'}`}>{t('map')}</button>
            </div>
          </div>
        </div>

        {actionMessage && <p role="status" aria-live="polite" className="mt-4 rounded-lg bg-blue-50 p-3 text-sm text-blue-900">{actionMessage}</p>}
        {searchArea.length >= 3 && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{t('searchAreaActive')}</p>}
        {errorMessage && <p role="alert" aria-live="assertive" className="mt-5 rounded-lg bg-red-50 p-4 text-sm text-red-800">{errorMessage}</p>}
        {recommendedProperties.length > 0 && (
          <section className="mt-6 rounded-xl border border-blue-100 bg-blue-50 p-5">
            <h2 className="text-lg font-bold">Recommended from your saved homes</h2>
            <p className="mt-1 text-sm text-slate-600">Suggestions use similarities in location, property type, bedroom count, and price from homes you’ve saved.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {recommendedProperties.map((property) => (
                <Link key={property.id} href={`/properties/${property.id}`} className="rounded-lg border border-blue-100 bg-white p-4 hover:border-blue-400">
                  <p className="font-semibold">{property.title}</p>
                  <p className="mt-1 text-sm text-slate-600">{property.location_label} · {property.bedrooms} bedrooms</p>
                  <p className="mt-2 text-sm font-bold text-blue-700">
                    {formatKes((property.listing_type === 'rent' ? property.monthly_rent : property.listing_type === 'short_stay' ? property.nightly_price : property.sale_price) ?? 0)}
                    {property.listing_type === 'rent' ? ' / month' : property.listing_type === 'short_stay' ? ' / night' : ''}
                  </p>
                </Link>
              ))}
            </div>
          </section>
        )}
        {loading ? <p role="status" aria-live="polite" className="py-12 text-center text-slate-600">Loading homes...</p>
          : filteredProperties.length === 0 ? <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
            <p aria-hidden="true" className="text-3xl">⌂</p>
            <h3 className="mt-3 text-lg font-bold text-slate-900">{t('noHomesMatchTitle')}</h3>
            <p className="mt-2 text-sm text-slate-600">{t('noHomesMatchHelp')}</p>
            <button type="button" onClick={() => {
              setSearch('')
              setCounty('')
              setListingType('rent')
              setPropertyType('all')
              setMaxPrice('')
              setMinBedrooms('')
              setAvailableBy('')
              setPetsAllowed(false)
              setFurnishedOnly(false)
              setParkingRequired(false)
              setWaterRequired(false)
              setElectricityRequired(false)
              setInternetRequired(false)
              setSelectedLocation(null)
              setSearchArea([])
              setDraftArea([])
              setSelectedServiceCategory('all')
              setServiceRadius(2000)
              setSortOrder('featured')
            }} className="mt-5 rounded-lg bg-emerald-800 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-900">{t('clearAllFilters')}</button>
          </div>
            : (
              <div className={`mt-6 grid items-start gap-5 ${presentation === 'map' ? 'lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)]' : 'sm:grid-cols-2 xl:grid-cols-3'}`}>
                <div className={presentation === 'map' ? 'grid content-start gap-4' : 'contents'}>
                  {sortedProperties.map((property) => {
                    const price = property.listing_type === 'rent' ? property.monthly_rent : property.listing_type === 'short_stay' ? property.nightly_price : property.sale_price
                    const mapPoint = mapPointsById.get(property.id)
                    const selectedDistance = selectedLocation && mapPoint
                      ? distanceMeters(selectedLocation.latitude, selectedLocation.longitude, mapPoint.latitude, mapPoint.longitude)
                      : null
                    const nearby = property.property_nearby_services
                      .filter((service) => service.distance_m <= serviceRadius)
                      .sort((a, b) => a.distance_m - b.distance_m)
                      .slice(0, 2)
                    return (
                      <article key={property.id} className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-lg">
                        {property.coverUrl ? (
                          <div className="relative aspect-[16/10] overflow-hidden bg-slate-100">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={property.coverUrl} alt={property.title} loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]" />
                            <span className="absolute left-3 top-3 rounded-full bg-white/95 px-3 py-1 text-xs font-bold capitalize text-slate-800 shadow-sm">{property.listing_status === 'available' ? 'Available' : property.listing_status.replaceAll('_', ' ')}</span>
                            {currentTime !== null && property.featured_until && new Date(property.featured_until).getTime() > currentTime && <span className="absolute right-3 top-3 rounded-full bg-lime-300 px-3 py-1 text-xs font-bold text-emerald-950 shadow-sm">Featured</span>}
                          </div>
                        ) : <div className="relative flex aspect-[16/10] items-center justify-center bg-gradient-to-br from-emerald-50 via-white to-lime-100 text-sm font-medium text-slate-500">Photos coming soon<span className="absolute left-3 top-3 rounded-full bg-white/95 px-3 py-1 text-xs font-bold capitalize text-slate-800 shadow-sm">{property.listing_status === 'available' ? 'Available' : property.listing_status.replaceAll('_', ' ')}</span></div>}
                        <div className="p-5">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-xs font-bold uppercase tracking-wide text-emerald-800">{property.property_type.replaceAll('_', ' ')}</p>
                              <h3 className="mt-1 text-lg font-bold leading-snug">{property.title}</h3>
                              <p className="mt-2 text-sm text-slate-600">📍 {property.location_label}</p>
                              {property.listing_status === 'available_soon' && property.available_date && <p className="mt-1 text-xs font-semibold text-emerald-800">{t('availableFrom')} {new Date(`${property.available_date}T00:00:00`).toLocaleDateString('en-KE')}</p>}
                              {selectedDistance !== null && (
                                <p className="mt-1 text-xs text-slate-500">
                                  About {selectedDistance < 1000
                                    ? `${selectedDistance} m`
                                    : `${(selectedDistance / 1000).toFixed(1)} km`} from your selected location
                                </p>
                              )}
                            </div>
                            <button type="button" onClick={() => void toggleFavorite(property.id)} aria-pressed={favorites.has(property.id)} aria-label={favorites.has(property.id) ? 'Remove saved property' : 'Save property'} className="grid size-10 shrink-0 place-items-center rounded-full border border-slate-200 text-xl text-rose-600 transition hover:border-rose-200 hover:bg-rose-50">{favorites.has(property.id) ? '♥' : '♡'}</button>
                          </div>
                          <p className="mt-3 text-xl font-extrabold text-emerald-900">{price === null ? 'Price on request' : formatKes(price)}{property.listing_type === 'rent' ? <span className="text-xs font-medium text-slate-500"> / month</span> : property.listing_type === 'short_stay' ? <span className="text-xs font-medium text-slate-500"> / night</span> : null}</p>
                          <AutomatedPublicationNotice publishedAt={property.auto_published_at} />
                          {property.property_type === 'land' ? <p className="mt-2 text-sm text-slate-700">{property.land_size_acres ? `${property.land_size_acres} acres` : 'Land size not listed'}</p>
                            : property.property_type === 'commercial' ? <p className="mt-2 text-sm text-slate-700">{property.commercial_use || 'Commercial property'}</p>
                              : <p className="mt-2 text-sm text-slate-700">{property.bedrooms} beds · {property.bathrooms} baths · {property.size_sqm ? `${property.size_sqm} m²` : 'Size not listed'}</p>}
                          {property.rental_property_reviews.length > 0 && <p className="mt-2 text-sm text-amber-700">★ {(property.rental_property_reviews.reduce((total, review) => total + review.rating, 0) / property.rental_property_reviews.length).toFixed(1)} <span className="text-xs text-slate-500">({property.rental_property_reviews.length} reviews)</span></p>}
                          {isListingStale(property.last_confirmed_at) && <p className="mt-2 rounded-md bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900">{t('staleAvailability')}</p>}
                          {nearby.length > 0 && <p className="mt-2 text-xs text-slate-600">{nearby.map((service) => `${service.name} ${service.distance_m < 1000 ? `${service.distance_m} m` : `${(service.distance_m / 1000).toFixed(1)} km`}`).join(' · ')}</p>}
                          <div className="mt-4 flex items-center justify-between gap-3">
                            <Link href={`/properties/${property.id}`} className="rounded-lg bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-900">View property</Link>
                            <label className="text-xs text-slate-600"><input type="checkbox" checked={comparison.has(property.id)} onChange={() => changeComparison(property.id)} className="mr-1 accent-emerald-800" />Compare</label>
                            {property.verification_status === 'verified' && !property.auto_published_at && <span className="text-xs font-semibold text-emerald-700">✓ Verified</span>}
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
                {presentation === 'map' && (
                  <div className="space-y-2 lg:sticky lg:top-4">
                    <p className="text-xs text-slate-600">{t('approximatePins')}</p>
                    {mapMarkers.length > 0
                      ? <KejaMap markers={mapMarkers} className="h-[460px]" />
                      : <div className="flex h-[460px] items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">{t('mapLocationsMissing')}</div>}
                  </div>
                )}
              </div>
            )}

        {comparedProperties.length > 0 && (
          <section className="mt-10 overflow-x-auto rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-lg font-bold">{t('comparingHomes')} ({comparedProperties.length}/3)</h2>
              <button type="button" onClick={() => { setComparison(new Set()); window.localStorage.removeItem('keja-property-comparison') }} className="text-sm font-semibold text-blue-700 hover:underline">Clear comparison</button>
            </div>
            <table className="mt-4 w-full min-w-[600px] text-left text-sm">
              <thead><tr><th className="p-2">Property</th>{comparedProperties.map((property) => <th key={property.id} className="p-2">{property.title}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                <tr><th className="p-2">Location</th>{comparedProperties.map((property) => <td key={property.id} className="p-2">{property.location_label}</td>)}</tr>
                <tr><th className="p-2">Price</th>{comparedProperties.map((property) => <td key={property.id} className="p-2">{formatKes(property.listing_type === 'rent' ? property.monthly_rent ?? 0 : property.listing_type === 'short_stay' ? property.nightly_price ?? 0 : property.sale_price ?? 0)}{property.listing_type === 'short_stay' ? ' / night' : property.listing_type === 'rent' ? ' / month' : ''}</td>)}</tr>
                <tr><th className="p-2">Bedrooms / baths</th>{comparedProperties.map((property) => <td key={property.id} className="p-2">{property.bedrooms} / {property.bathrooms}</td>)}</tr>
                <tr><th className="p-2">Parking / water</th>{comparedProperties.map((property) => <td key={property.id} className="p-2">{property.parking_spaces} / {property.water_available ? 'Available' : 'Not listed'}</td>)}</tr>
                <tr><th className="p-2">{t('nearbySchools')}</th>{comparedProperties.map((property) => <td key={property.id} className="p-2">{summarizeNearbyServices(property, ['school', 'university'], serviceRadius, t('noNearbyListings'), t('listed'))}</td>)}</tr>
                <tr><th className="p-2">{t('nearbyShops')}</th>{comparedProperties.map((property) => <td key={property.id} className="p-2">{summarizeNearbyServices(property, ['shop', 'supermarket'], serviceRadius, t('noNearbyListings'), t('listed'))}</td>)}</tr>
                <tr><th className="p-2">{t('nearbyTransport')}</th>{comparedProperties.map((property) => <td key={property.id} className="p-2">{summarizeNearbyServices(property, ['bus_stop', 'matatu_stage', 'railway_station'], serviceRadius, t('noNearbyListings'), t('listed'))}</td>)}</tr>
              </tbody>
            </table>
            <p className="mt-3 text-xs text-slate-500">{t('areaCompareNote')}</p>
          </section>
        )}
      </section>
      {areaMapOpen && (
        <PropertySearchAreaPicker
          markers={areaMarkers}
          selectedArea={draftArea}
          onAreaChange={setDraftArea}
          onApply={() => setSearchArea(draftArea)}
          onClose={() => setAreaMapOpen(false)}
        />
      )}
    </main>
  )
}
