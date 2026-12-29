'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { getErrorMessage } from '@/lib/errors'
import PublicHeader from '@/lib/PublicHeader'

interface SavedProperty {
  id: string
  title: string
  listing_type: string
  monthly_rent: number | null
  sale_price: number | null
  nightly_price: number | null
  bedrooms: number
  bathrooms: number
  location_label: string
  property_type: string
  listing_status: string
  available_date: string | null
}

function readOfflineProperties(userId: string): SavedProperty[] {
  const saved = window.localStorage.getItem(`mtaa-offline-saved-properties:${userId}`)
  if (!saved) return []
  const parsed: unknown = JSON.parse(saved)
  if (!Array.isArray(parsed)) throw new Error('Saved offline property data is invalid.')
  return parsed.filter((property): property is SavedProperty => (
    typeof property === 'object'
    && property !== null
    && typeof property.id === 'string'
    && typeof property.title === 'string'
    && typeof property.location_label === 'string'
    && typeof property.listing_type === 'string'
    && typeof property.property_type === 'string'
    && typeof property.listing_status === 'string'
    && (typeof property.available_date === 'string' || property.available_date === null)
  ))
}

export default function SavedPropertiesPage() {
  const [properties, setProperties] = useState<SavedProperty[]>([])
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [offlineCopy, setOfflineCopy] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    let currentUserId: string | null = null
    async function loadSaved() {
      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) throw sessionError
        if (!sessionData.session) {
          if (active) {
            setUserId(null)
            setMessage('Sign in to view your saved properties.')
          }
          return
        }
        currentUserId = sessionData.session.user.id
        if (active) setUserId(currentUserId)
        const { data, error } = await supabase.from('rental_property_favorites')
          .select('rental_properties(id,title,listing_type,monthly_rent,sale_price,nightly_price,bedrooms,bathrooms,location_label,property_type,listing_status,available_date)')
          .eq('user_id', currentUserId)
        if (error) throw error
        if (active) {
          const nextProperties = (data ?? []).flatMap((favorite) => favorite.rental_properties
            ? [favorite.rental_properties as unknown as SavedProperty]
            : [])
          setProperties(nextProperties)
          setOfflineCopy(false)
          try {
            window.localStorage.setItem(`mtaa-offline-saved-properties:${currentUserId}`, JSON.stringify(nextProperties))
            setMessage('')
          } catch {
            setMessage('Saved homes loaded, but this browser could not store an offline copy.')
          }
        }
      } catch (error) {
        if (active && currentUserId) {
          try {
            const offlineProperties = readOfflineProperties(currentUserId)
            if (offlineProperties.length > 0) {
              setProperties(offlineProperties)
              setOfflineCopy(true)
              setMessage('Showing the saved copy from this device. Prices and availability may have changed.')
            } else {
              setMessage(getErrorMessage(error))
            }
          } catch (storageError) {
            setMessage(`${getErrorMessage(error)} Offline saved homes could not be read: ${getErrorMessage(storageError)}`)
          }
        } else if (active) {
          setMessage(getErrorMessage(error))
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void loadSaved()
    return () => { active = false }
  }, [])

  const removeSaved = async (propertyId: string) => {
    if (!userId) return
    const { error } = await supabase.from('rental_property_favorites').delete().eq('property_id', propertyId)
    if (error) setMessage(getErrorMessage(error))
    else {
      const nextProperties = properties.filter((property) => property.id !== propertyId)
      setProperties(nextProperties)
      try {
        window.localStorage.setItem(`mtaa-offline-saved-properties:${userId}`, JSON.stringify(nextProperties))
        setMessage('')
      } catch {
        setMessage('The saved home was removed online, but the offline copy could not be updated.')
      }
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <PublicHeader />
      <section className="mx-auto max-w-6xl px-5 py-8">
        <h1 className="text-3xl font-bold">Saved properties</h1>
        <p className="mt-2 text-sm text-slate-600">Your favourite homes, available across your signed-in sessions. Offline copies stay on this device.</p>
        {message && <p role="status" className="mt-5 rounded-lg bg-blue-50 p-3 text-sm text-blue-900">{message}</p>}
        {loading ? <p className="py-10 text-slate-600">Loading saved homes...</p>
          : properties.length === 0 ? <p className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-600">No saved properties yet. Browse homes and select the heart to save one.</p>
            : <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{properties.map((property) => {
              const price = property.listing_type === 'sale' ? property.sale_price : property.listing_type === 'short_stay' ? property.nightly_price : property.monthly_rent
              return <article key={property.id} className="rounded-xl border border-slate-200 bg-white p-5"><p className="text-sm text-slate-600">{property.location_label}</p><h2 className="mt-1 text-lg font-bold">{property.title}</h2><p className="mt-1 text-xs capitalize text-slate-500">{property.property_type.replaceAll('_', ' ')} · {property.listing_status.replaceAll('_', ' ')}</p><p className="mt-2 font-bold text-blue-700">{price === null ? 'Price on request' : `KSh ${Number(price).toLocaleString()}`}{property.listing_type === 'rent' ? ' / month' : property.listing_type === 'short_stay' ? ' / night' : ''}</p><p className="mt-1 text-sm text-slate-600">{property.bedrooms} bedrooms · {property.bathrooms} bathrooms</p>{property.available_date && <p className="mt-1 text-xs text-slate-500">Available from {new Date(`${property.available_date}T00:00:00`).toLocaleDateString('en-KE')}</p>}<div className="mt-4 flex items-center justify-between">{!offlineCopy && <><Link href={`/properties/${property.id}`} className="text-sm font-semibold text-blue-700 hover:underline">View property</Link><button onClick={() => void removeSaved(property.id)} className="text-sm font-semibold text-rose-700 hover:underline">Remove</button></>}</div></article>
            })}</div>}
      </section>
    </main>
  )
}
