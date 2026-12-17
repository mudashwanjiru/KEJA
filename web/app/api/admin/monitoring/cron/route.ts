import { timingSafeEqual } from 'node:crypto'
import { createSupabaseAdmin } from '@/lib/supabaseAdmin'
import { checkAdminServices, getAdminServiceConfiguration } from '@/lib/adminServiceHealth'
import { twilioRequest } from '@/lib/twilio'
import { withApiMonitoring } from '@/lib/adminMonitoring'

export const maxDuration = 60

interface DesiredAlert {
  key: string
  severity: 'warning' | 'critical'
  title: string
  message: string
}

interface AlertState {
  alert_key: string
  is_active: boolean
  first_seen_at: string
  last_notified_at: string | null
  last_attempted_at: string | null
  last_notification_status: 'sent' | 'not_configured' | 'failed' | null
}

function isWhatsAppConfigured() {
  return Boolean(
    process.env.KEJA_ADMIN_ALERT_WHATSAPP
      && process.env.TWILIO_WHATSAPP_FROM
      && process.env.TWILIO_ADMIN_ALERT_CONTENT_SID
      && process.env.TWILIO_ACCOUNT_SID
      && process.env.TWILIO_AUTH_TOKEN,
  )
}

function isAuthorized(request: Request) {
  const provided = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  const expected = process.env.CRON_SECRET ?? ''
  if (!provided || !expected) return false
  const providedBuffer = Buffer.from(provided)
  const expectedBuffer = Buffer.from(expected)
  return providedBuffer.length === expectedBuffer.length
    && timingSafeEqual(providedBuffer, expectedBuffer)
}

async function sendWhatsAppAlert(title: string, message: string) {
  const to = process.env.KEJA_ADMIN_ALERT_WHATSAPP
  const from = process.env.TWILIO_WHATSAPP_FROM
  const contentSid = process.env.TWILIO_ADMIN_ALERT_CONTENT_SID
  if (!to || !from || !contentSid || !process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN) {
    return { status: 'not_configured' as const, errorCode: null }
  }

  const form = new URLSearchParams({
    To: `whatsapp:${to}`,
    From: `whatsapp:${from.replace(/^whatsapp:/, '')}`,
    ContentSid: contentSid,
    ContentVariables: JSON.stringify({ '1': title.slice(0, 100), '2': message.slice(0, 500) }),
  })

  try {
    const result = await twilioRequest('/Messages.json', form)
    if (!result.sid) return { status: 'failed' as const, errorCode: 'twilio_missing_message_id' }
    return { status: 'sent' as const, errorCode: null }
  } catch (error) {
    if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
      return { status: 'failed' as const, errorCode: `twilio_${error.code}` }
    }
    return { status: 'failed' as const, errorCode: 'twilio_request_failed' }
  }
}

async function appendAlertEvent(
  admin: ReturnType<typeof createSupabaseAdmin>,
  alert: DesiredAlert,
  eventType: 'opened' | 'reminder' | 'recovered',
  whatsappStatus: 'sent' | 'not_configured' | 'failed',
  whatsappErrorCode: string | null,
) {
  const { error } = await admin.from('admin_monitoring_alert_events').insert({
    alert_key: alert.key,
    event_type: eventType,
    severity: alert.severity,
    message: alert.message,
    whatsapp_status: whatsappStatus,
    whatsapp_error_code: whatsappErrorCode,
  })
  if (error) throw error
}

async function updateAlertState(
  admin: ReturnType<typeof createSupabaseAdmin>,
  alert: DesiredAlert,
) {
  const { data: current, error: readError } = await admin
    .from('admin_monitoring_alert_state')
    .select('alert_key,is_active,first_seen_at,last_notified_at,last_attempted_at,last_notification_status')
    .eq('alert_key', alert.key)
    .maybeSingle()
  if (readError) throw readError

  const now = new Date()
  const isNew = !current || !(current as AlertState).is_active
  const currentState = current as AlertState | null
  const lastAttemptedAt = currentState?.last_attempted_at
    ? new Date(currentState.last_attempted_at).getTime()
    : currentState?.last_notified_at ? new Date(currentState.last_notified_at).getTime() : null
  const configuredAfterMissingSetup = currentState?.last_notification_status === 'not_configured'
    && isWhatsAppConfigured()
  const reminderDue = configuredAfterMissingSetup
    || (lastAttemptedAt !== null && now.getTime() - lastAttemptedAt >= 6 * 60 * 60 * 1000)

  const { error: saveError } = await admin.from('admin_monitoring_alert_state').upsert({
    alert_key: alert.key,
    is_active: true,
    severity: alert.severity,
    title: alert.title,
    message: alert.message,
    first_seen_at: isNew ? now.toISOString() : currentState?.first_seen_at,
    last_seen_at: now.toISOString(),
    resolved_at: null,
  })
  if (saveError) throw saveError

  if (!isNew && !reminderDue) return
  const notification = await sendWhatsAppAlert(alert.title, alert.message)
  await appendAlertEvent(
    admin,
    alert,
    isNew ? 'opened' : 'reminder',
    notification.status,
    notification.errorCode,
  )

  const { error: updateError } = await admin.from('admin_monitoring_alert_state')
    .update({
      last_notified_at: notification.status === 'sent' ? now.toISOString() : currentState?.last_notified_at,
      last_attempted_at: now.toISOString(),
      last_notification_status: notification.status,
      whatsapp_error_code: notification.errorCode,
    })
    .eq('alert_key', alert.key)
  if (updateError) throw updateError
}

async function resolveMissingAlerts(
  admin: ReturnType<typeof createSupabaseAdmin>,
  activeKeys: Set<string>,
) {
  const { data, error } = await admin
    .from('admin_monitoring_alert_state')
    .select('alert_key,severity,title,message')
    .eq('is_active', true)
  if (error) throw error

  for (const previous of data ?? []) {
    if (activeKeys.has(previous.alert_key)) continue
    const now = new Date().toISOString()
    const { error: updateError } = await admin.from('admin_monitoring_alert_state')
      .update({ is_active: false, resolved_at: now, last_seen_at: now, whatsapp_error_code: null })
      .eq('alert_key', previous.alert_key)
    if (updateError) throw updateError

    const recovered = {
      key: previous.alert_key,
      severity: previous.severity,
      title: `Recovered: ${previous.title}`,
      message: `The issue has cleared: ${previous.message}`,
    } satisfies DesiredAlert
    const notification = await sendWhatsAppAlert(recovered.title, recovered.message)
    await appendAlertEvent(admin, recovered, 'recovered', notification.status, notification.errorCode)
  }
}

async function getDesiredAlerts(
  admin: ReturnType<typeof createSupabaseAdmin>,
  services: Awaited<ReturnType<typeof checkAdminServices>>,
  snapshot: {
    api_errors: number
    p95_response_ms: number | null
    notification_pending: number
    notification_failed: number
    notification_stuck: number
  },
) {
  const alerts: DesiredAlert[] = []
  for (const service of services) {
    if (service.configured && service.status === 'unavailable') {
      alerts.push({
        key: `provider:${service.service_name}`,
        severity: 'critical',
        title: `${service.service_name} unavailable`,
        message: `The live ${service.service_name} health check failed (${service.error_code ?? 'unknown'}).`,
      })
    }
  }
  if (snapshot.api_errors >= 3) {
    alerts.push({
      key: 'app:api-errors',
      severity: 'critical',
      title: 'API errors elevated',
      message: `${snapshot.api_errors} API errors were observed in the last five minutes.`,
    })
  }
  if ((snapshot.p95_response_ms ?? 0) >= 2000) {
    alerts.push({
      key: 'app:slow-api',
      severity: 'warning',
      title: 'API responses are slow',
      message: `The sampled 95th-percentile API response time is ${snapshot.p95_response_ms} ms.`,
    })
  }
  if (snapshot.notification_pending > 0) {
    alerts.push({
      key: 'job:notification-backlog',
      severity: 'warning',
      title: 'Notification queue backlog',
      message: `${snapshot.notification_pending} notification deliveries are due.`,
    })
  }
  if (snapshot.notification_failed > 0) {
    alerts.push({
      key: 'job:notification-failures',
      severity: 'critical',
      title: 'Notification deliveries failed',
      message: `${snapshot.notification_failed} notification deliveries are in a failed state.`,
    })
  }
  if (snapshot.notification_stuck > 0) {
    alerts.push({
      key: 'job:notification-stuck',
      severity: 'critical',
      title: 'Notification deliveries are stuck',
      message: `${snapshot.notification_stuck} notification deliveries have been processing for over five minutes.`,
    })
  }

  const { data: latestRun, error: runError } = await admin
    .from('keja_notification_dispatch_runs')
    .select('status,started_at,completed_at,error_code')
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (runError) throw runError

  if (!latestRun) {
    alerts.push({
      key: 'job:notification-no-heartbeat',
      severity: 'warning',
      title: 'Notification dispatcher has not run',
      message: 'No notification dispatcher heartbeat has been recorded yet.',
    })
  } else {
    const lastRunAt = latestRun.completed_at ?? latestRun.started_at
    const stale = Date.now() - new Date(lastRunAt).getTime() > 15 * 60 * 1000
    if (latestRun.status === 'failed' || stale) {
      alerts.push({
        key: 'job:notification-stale',
        severity: 'critical',
        title: latestRun.status === 'failed' ? 'Notification dispatcher failed' : 'Notification dispatcher is stale',
        message: latestRun.status === 'failed'
          ? `The last dispatcher run failed (${latestRun.error_code ?? 'unknown'}).`
          : 'No notification dispatcher run has completed in the last 15 minutes.',
      })
    }
  }

  const memoryThresholdMb = Number(process.env.KEJA_ADMIN_MEMORY_WARN_MB ?? 1024)
  const currentRssMb = Math.round(process.memoryUsage().rss / 1024 / 1024)
  if (Number.isFinite(memoryThresholdMb) && currentRssMb >= memoryThresholdMb) {
    alerts.push({
      key: 'app:memory-high',
      severity: 'warning',
      title: 'Function memory is high',
      message: `The current monitoring function sampled ${currentRssMb} MB RSS (warning threshold ${memoryThresholdMb} MB).`,
    })
  }
  return alerts
}

async function getHandler(request: Request) {
  if (!isAuthorized(request)) return Response.json({ error: 'Unauthorized.' }, { status: 401 })

  try {
    const admin = createSupabaseAdmin()
    const cpuStarted = process.cpuUsage()
    const services = await checkAdminServices()
    const cpu = process.cpuUsage(cpuStarted)
    const memory = process.memoryUsage()
    const { data: snapshot, error: snapshotError } = await admin.rpc('record_admin_health_snapshot', {
      p_deployment_environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? 'unknown',
      p_region: process.env.VERCEL_REGION ?? 'unknown',
      p_process_uptime_seconds: Math.floor(process.uptime()),
      p_rss_bytes: memory.rss,
      p_heap_used_bytes: memory.heapUsed,
      p_heap_total_bytes: memory.heapTotal,
      p_cpu_user_microseconds: cpu.user,
      p_cpu_system_microseconds: cpu.system,
      p_service_checks: services.map((service) => ({
        ...service,
        configured: getAdminServiceConfiguration().find((item) => item.name === service.service_name)?.configured ?? false,
      })),
    })
    if (snapshotError) throw snapshotError

    const snapshotData = snapshot as {
      status: 'healthy' | 'degraded'
      api_errors: number
      p95_response_ms: number | null
      notification_pending: number
      notification_failed: number
      notification_stuck: number
    }
    const alerts = await getDesiredAlerts(admin, services, snapshotData)
    const activeKeys = new Set(alerts.map((alert) => alert.key))
    for (const alert of alerts) await updateAlertState(admin, alert)
    await resolveMissingAlerts(admin, activeKeys)

    return Response.json({
      status: snapshotData.status,
      alerts_opened_or_updated: alerts.length,
      providers_checked: services.length,
    })
  } catch (error) {
    console.error('Admin monitoring cron failed:', error instanceof Error ? error.name : 'unknown_error')
    return Response.json({ error: 'Monitoring checks could not be completed.' }, { status: 500 })
  }
}

export const GET = withApiMonitoring('/api/admin/monitoring/cron', 'GET', getHandler)
