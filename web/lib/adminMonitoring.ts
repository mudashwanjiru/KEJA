import 'server-only'

import { after } from 'next/server'
import { createSupabaseAdmin } from '@/lib/supabaseAdmin'

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
type MetricEvent = {
  route: string
  method: HttpMethod
  event_type: 'api_request' | 'server_error'
  status_code: number
  duration_ms?: number
  rss_bytes?: number
  heap_used_bytes?: number
  heap_total_bytes?: number
  cpu_user_microseconds?: number
  cpu_system_microseconds?: number
  sample_weight?: number
  error_code?: string
}

type ApiHandler = (request: Request) => Promise<Response>

async function writeMetric(event: MetricEvent) {
  try {
    const admin = createSupabaseAdmin()
    const { error } = await admin.from('admin_request_metrics').insert(event)
    if (error) console.error('Could not persist an admin monitoring metric:', error.code ?? 'database_error')
  } catch (error) {
    console.error('Could not persist an admin monitoring metric:', error instanceof Error ? error.name : 'unknown_error')
  }
}

export function recordServerError(route: string, method: string, error: unknown) {
  const safeMethod: HttpMethod = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)
    ? method as HttpMethod
    : 'GET'
  const errorName = error instanceof Error && /^[A-Za-z0-9._-]{1,80}$/.test(error.name)
    ? error.name
    : 'ServerError'
  return writeMetric({
    route: route.slice(0, 200),
    method: safeMethod,
    event_type: 'server_error',
    status_code: 500,
    error_code: errorName,
  })
}

export function withApiMonitoring(route: string, method: HttpMethod, handler: ApiHandler): ApiHandler {
  return async (request) => {
    const startedAt = performance.now()
    let responseStatus = 500
    let threw = false

    try {
      const response = await handler(request)
      responseStatus = response.status
      return response
    } catch (error) {
      threw = true
      throw error
    } finally {
      const durationMs = Math.max(0, Math.round(performance.now() - startedAt))
      if (!threw && (responseStatus >= 500 || durationMs >= 2000 || Math.random() < 0.1)) {
        const sampleWeight = responseStatus >= 500 || durationMs >= 2000 ? 1 : 10
        after(() => writeMetric({
          route,
          method,
          event_type: 'api_request',
          status_code: responseStatus,
          duration_ms: durationMs,
          sample_weight: sampleWeight,
        }))
      }
    }
  }
}
