'use client'

import { useEffect, useRef, useState } from 'react'

export interface KejaMapMarker {
  id: string
  latitude: number
  longitude: number
  label: string
  href?: string
}

export interface KejaMapPoint {
  latitude: number
  longitude: number
}

interface KejaMapProps {
  markers?: KejaMapMarker[]
  className?: string
  selectable?: boolean
  selectedPoint?: { latitude: number; longitude: number } | null
  onPointSelect?: (point: { latitude: number; longitude: number }) => void
  drawArea?: boolean
  selectedArea?: KejaMapPoint[]
  onAreaPointAdd?: (point: KejaMapPoint) => void
}

const KENYA_CENTER: [number, number] = [-0.0236, 37.9062]

export default function KejaMap({
  markers = [],
  className = '',
  selectable = false,
  selectedPoint = null,
  onPointSelect,
  drawArea = false,
  selectedArea = [],
  onAreaPointAdd,
}: KejaMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<import('leaflet').Map | null>(null)
  const areaLayerRef = useRef<import('leaflet').Layer | null>(null)
  const drawAreaRef = useRef(drawArea)
  const selectedAreaRef = useRef(selectedArea)
  const onAreaPointAddRef = useRef(onAreaPointAdd)
  const selectableRef = useRef(selectable)
  const onPointSelectRef = useRef(onPointSelect)
  const [mapError, setMapError] = useState('')

  useEffect(() => {
    drawAreaRef.current = drawArea
    selectedAreaRef.current = selectedArea
    onAreaPointAddRef.current = onAreaPointAdd
    selectableRef.current = selectable
    onPointSelectRef.current = onPointSelect
  }, [drawArea, selectedArea, onAreaPointAdd, onPointSelect, selectable])

  useEffect(() => {
    let active = true
    let map: import('leaflet').Map | undefined

    async function initializeMap() {
      try {
        const L = await import('leaflet')
        if (!active || !containerRef.current) return

        map = L.map(containerRef.current, { scrollWheelZoom: false })
        mapRef.current = map
        if (drawAreaRef.current) map.doubleClickZoom.disable()
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap contributors',
          maxZoom: 19,
        }).addTo(map)

        const points = drawAreaRef.current && selectedAreaRef.current.length > 0
          ? selectedAreaRef.current.map(({ latitude, longitude }) => [latitude, longitude] as [number, number])
          : markers.map((marker) => [marker.latitude, marker.longitude] as [number, number])
        if (selectedPoint) points.push([selectedPoint.latitude, selectedPoint.longitude])

        if (points.length === 0) {
          map.setView(KENYA_CENTER, 6)
        } else if (points.length === 1) {
          map.setView(points[0], selectable ? 13 : 12)
        } else {
          map.fitBounds(L.latLngBounds(points).pad(0.15), { maxZoom: 13 })
        }

        markers.forEach((marker, index) => {
          const icon = L.divIcon({
            className: '',
            html: `<span class="keja-map-marker">${index + 1}</span>`,
            iconSize: [30, 30],
            iconAnchor: [15, 15],
          })
          const leafletMarker = L.marker([marker.latitude, marker.longitude], { icon }).addTo(map!)
          if (marker.href) {
            const popup = document.createElement('div')
            const link = document.createElement('a')
            link.href = marker.href
            link.textContent = marker.label
            link.className = 'font-semibold text-blue-700 underline'
            popup.append(link)
            leafletMarker.bindPopup(popup)
          } else {
            const label = document.createElement('span')
            label.textContent = marker.label
            leafletMarker.bindTooltip(label)
          }
        })

        const handleMapClick = (event: MouseEvent) => {
          if (event.target instanceof Element && event.target.closest('.leaflet-control')) return
          const latlng = map!.mouseEventToLatLng(event)
          const point = {
            latitude: Number(latlng.lat.toFixed(6)),
            longitude: Number(latlng.lng.toFixed(6)),
          }
          if (drawAreaRef.current && onAreaPointAddRef.current) {
            onAreaPointAddRef.current(point)
          } else if (selectableRef.current) {
            onPointSelectRef.current?.(point)
          }
        }
        map.getContainer().addEventListener('click', handleMapClick, true)
        map.getContainer().style.cursor = selectable || drawAreaRef.current ? 'crosshair' : ''

        if (selectedPoint) {
          L.circleMarker([selectedPoint.latitude, selectedPoint.longitude], {
            radius: 9,
            color: '#065f46',
            fillColor: '#34d399',
            fillOpacity: 0.9,
          }).addTo(map)
        }

        if (selectedAreaRef.current.length >= 2) {
          const vertices = selectedAreaRef.current.map(({ latitude, longitude }) => [latitude, longitude] as [number, number])
          areaLayerRef.current = selectedAreaRef.current.length >= 3
            ? L.polygon(vertices, { color: '#047857', fillColor: '#34d399', fillOpacity: 0.18, weight: 3 }).addTo(map)
            : L.polyline(vertices, { color: '#047857', dashArray: '6 6', weight: 3 }).addTo(map)
        }

        window.setTimeout(() => map?.invalidateSize(), 0)
      } catch (error) {
        console.error('Could not initialize MTAA map:', error)
        if (active) setMapError('The map could not be loaded. Check your internet connection and try again.')
      }
    }

    void initializeMap()
    return () => {
      active = false
      if (mapRef.current === map) mapRef.current = null
      areaLayerRef.current = null
      map?.remove()
    }
  }, [markers, onPointSelect, selectable, selectedPoint])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (drawArea) map.doubleClickZoom.disable()
    else map.doubleClickZoom.enable()
  }, [drawArea])

  useEffect(() => {
    let active = true
    async function updateArea() {
      const map = mapRef.current
      if (!map) return
      const L = await import('leaflet')
      if (!active || mapRef.current !== map) return
      areaLayerRef.current?.remove()
      areaLayerRef.current = null
      if (selectedArea.length < 2) return
      const vertices = selectedArea.map(({ latitude, longitude }) => [latitude, longitude] as [number, number])
      areaLayerRef.current = selectedArea.length >= 3
        ? L.polygon(vertices, { color: '#047857', fillColor: '#34d399', fillOpacity: 0.18, weight: 3 }).addTo(map)
        : L.polyline(vertices, { color: '#047857', dashArray: '6 6', weight: 3 }).addTo(map)
    }
    void updateArea()
    return () => { active = false }
  }, [selectedArea])

  return (
    <div className={`relative overflow-hidden rounded-xl bg-slate-100 ${className}`}>
      <div ref={containerRef} className="h-full min-h-[300px] w-full" aria-label="Map of approximate listing locations" />
      {mapError && <p role="alert" className="absolute inset-x-4 bottom-4 rounded-lg bg-white p-3 text-sm text-red-800 shadow">{mapError}</p>}
    </div>
  )
}
