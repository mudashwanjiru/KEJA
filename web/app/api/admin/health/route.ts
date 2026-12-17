import { createClient } from '@supabase/supabase-js'
import { withApiMonitoring } from '@/lib/adminMonitoring'
import { getAdminServiceConfiguration } from '@/lib/adminServiceHealth'

async function getHandler(request: Request) {
  const accessToken = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!accessToken) return Response.json({ error: 'Administrator sign-in is required.' }, { status: 401 })

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!supabaseUrl || !anonKey) {
    return Response.json({ error: 'Supabase is not configured on the server.' }, { status: 503 })
  }

  const supabase = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  })

  const { data: monitoring, error: monitoringError } = await supabase.rpc('admin_platform_monitoring')
  if (monitoringError) {
    const isUnauthorized = monitoringError.message.includes('MFA-verified administrator')
    return Response.json(
      { error: isUnauthorized ? 'MFA-verified administrator access is required.' : 'Platform monitoring data is unavailable.' },
      { status: isUnauthorized ? 403 : 503 },
    )
  }

  const [jobsResult, observabilityResult] = await Promise.all([
    supabase.rpc('admin_notification_job_health'),
    supabase.rpc('admin_observability_dashboard'),
  ])
  const { data: jobs, error: jobsError } = jobsResult
  if (jobsError) {
    return Response.json({ error: 'Notification job health is unavailable. Apply the latest admin monitoring migration.' }, { status: 503 })
  }
  if (observabilityResult.error) {
    return Response.json({ error: 'Application health history is unavailable. Apply the full observability migration.' }, { status: 503 })
  }

  const observability = observabilityResult.data as {
    services: Array<{
      service_name: string
      status: 'healthy' | 'unavailable' | 'unconfigured'
      checked_at: string
      latency_ms: number | null
      error_code: string | null
    }>
  }
  const liveHealthByName = new Map(observability.services.map((service) => [service.service_name, service]))
  const integrations = getAdminServiceConfiguration().map((service) => {
    const healthName = service.name === 'Admin WhatsApp alerts' ? 'SMS / WhatsApp notifications' : service.name
    const liveHealth = liveHealthByName.get(healthName)
    return {
      ...service,
      status: !service.configured ? 'unconfigured' : liveHealth?.status ?? 'not_checked',
      checked_at: liveHealth?.checked_at ?? null,
      latency_ms: liveHealth?.latency_ms ?? null,
      error_code: liveHealth?.error_code ?? null,
    }
  })

  return Response.json(
    { monitoring, jobs, integrations, observability },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } },
  )
}

export const GET = withApiMonitoring('/api/admin/health', 'GET', getHandler)
