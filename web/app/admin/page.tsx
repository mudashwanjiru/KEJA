'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { getErrorMessage } from '@/lib/errors'

const adminSections = [
  { title: 'Properties and reports', href: '/admin/properties', description: 'Review residential listings, verification requests, and reports.' },
  { title: 'Home services', href: '/admin/services', description: 'Review providers and customer reviews.' },
  { title: 'Community', href: '/admin/community', description: 'Moderate job posts, neighborhood places, and notices.' },
  { title: 'Directory', href: '/admin/directory', description: 'Review everyday marketplace listings.' },
  { title: 'County coverage', href: '/admin/coverage', description: 'Review listing and service coverage by county.' },
  { title: 'Location data', href: '/admin/locations', description: 'Import and maintain sourced ward reference data.' },
]

interface DashboardStats {
  property_count: number
  available_count: number
  rented_count: number
  sold_count: number
  pending_verification_count: number
  pending_report_count: number
  user_count: number
  agent_count: number
  landlord_count: number
  caretaker_count: number
  views_today: number
  leads_today: number
}

interface AuditEntry {
  id: string
  action: string
  details: Record<string, unknown>
  created_at: string
  admin_user_id: string
}

interface AdminMonitoringSnapshot {
  checked_at: string
  modules: Array<{
    name: string
    total: number
    pending: number
  }>
  activity: {
    registered_users: number
    new_users_24h: number
    property_views_24h: number
    service_requests_24h: number
  }
  payments: {
    pending: number
    paid_30d: number
    failed_30d: number
    revenue_30d_kes: number
    active_subscriptions: number
  }
  jobs: NotificationJobHealth
  integrations: Array<{
    name: string
    configured: boolean
    status: 'healthy' | 'unavailable' | 'unconfigured' | 'not_checked'
    checked_at: string | null
    latency_ms: number | null
    error_code: string | null
  }>
  observability: ObservabilitySnapshot
}

interface HistoryPoint {
  checked_at: string
  deployment_environment: string | null
  region: string | null
  process_uptime_seconds: number | null
  rss_bytes: number | null
  heap_used_bytes: number | null
  heap_total_bytes: number | null
  cpu_user_microseconds: number | null
  cpu_system_microseconds: number | null
  api_requests: number
  api_errors: number
  slow_requests: number
  p95_response_ms: number | null
  notification_pending: number
  notification_failed: number
  notification_stuck: number
  status: 'healthy' | 'degraded'
}

interface ObservabilitySnapshot {
  checked_at: string
  request_summary: {
    requests_24h: number
    errors_24h: number
    slow_requests_24h: number
    page_views_24h: number
    p95_response_ms: number | null
  }
  routes: Array<{
    route: string
    requests: number
    errors: number
    slow_requests: number
    p95_response_ms: number | null
  }>
  services: Array<{
    service_name: string
    status: 'healthy' | 'unavailable' | 'unconfigured'
    checked_at: string
    latency_ms: number | null
    error_code: string | null
  }>
  history: HistoryPoint[]
  active_alerts: Array<{
    alert_key: string
    severity: 'warning' | 'critical'
    title: string
    message: string
    first_seen_at: string
    last_seen_at: string
    last_notified_at: string | null
    last_notification_status: 'sent' | 'not_configured' | 'failed' | null
    whatsapp_error_code: string | null
  }>
  recent_alerts: Array<{
    alert_key: string
    event_type: 'opened' | 'reminder' | 'recovered'
    severity: 'warning' | 'critical'
    message: string
    occurred_at: string
    whatsapp_status: 'sent' | 'not_configured' | 'failed'
    whatsapp_error_code: string | null
  }>
  activity_by_route: Array<{
    route: string
    requests: number
    activity_type: 'api_request' | 'page_view'
  }>
  page_views_24h: number
}

interface NotificationJobHealth {
  checked_at: string
  pending_due: number
  pending_over_15m: number
  failed: number
  stuck_processing: number
  latest_run: null | {
    status: 'running' | 'succeeded' | 'failed'
    started_at: string
    completed_at: string | null
    claimed_count: number
    sent_count: number
    retried_count: number
    failed_count: number
    error_code: string | null
  }
}

interface AdminHealthResponse {
  monitoring: Omit<AdminMonitoringSnapshot, 'jobs' | 'integrations' | 'observability'>
  jobs: NotificationJobHealth
  integrations: AdminMonitoringSnapshot['integrations']
  observability: ObservabilitySnapshot
}

type ChartField = 'api_requests' | 'api_errors' | 'p95_response_ms' | 'rss_bytes'

function HistoryChart({
  data,
  field,
  title,
  color,
  formatValue,
}: {
  data: HistoryPoint[]
  field: ChartField
  title: string
  color: string
  formatValue: (value: number) => string
}) {
  const values = data
    .map((point) => point[field])
    .filter((value): value is number => value !== null)
  const minimum = values.length ? Math.min(...values) : 0
  const maximum = values.length ? Math.max(...values) : 0
  const range = Math.max(maximum - minimum, 1)
  const points = data.map((point, index) => {
    const value = point[field]
    if (value === null) return null
    const x = 8 + (index / Math.max(data.length - 1, 1)) * 284
    const y = 90 - ((value - minimum) / range) * 76
    return `${x},${y}`
  }).filter((point): point is string => point !== null).join(' ')

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-extrabold text-slate-800">{title}</h3>
      {values.length ? (
        <>
          <svg viewBox="0 0 300 100" role="img" aria-label={`${title} over the last 24 hours`} className="mt-3 h-28 w-full overflow-visible">
            <line x1="8" y1="90" x2="292" y2="90" stroke="#e2e8f0" strokeWidth="1" />
            <polyline points={points} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
          </svg>
          <div className="flex justify-between text-xs text-slate-500">
            <span>Min {formatValue(minimum)}</span>
            <span>Max {formatValue(maximum)}</span>
          </div>
        </>
      ) : (
        <p className="mt-5 text-sm text-slate-500">History will appear after scheduled health checks run.</p>
      )}
    </article>
  )
}

const EMPTY_STATS: DashboardStats = {
  property_count: 0,
  available_count: 0,
  rented_count: 0,
  sold_count: 0,
  pending_verification_count: 0,
  pending_report_count: 0,
  user_count: 0,
  agent_count: 0,
  landlord_count: 0,
  caretaker_count: 0,
  views_today: 0,
  leads_today: 0,
}

export default function AdminWorkspacePage() {
  const router = useRouter()
  const [authorized, setAuthorized] = useState(false)
  const [checking, setChecking] = useState(true)
  const [error, setError] = useState('')
  const [stats, setStats] = useState<DashboardStats>(EMPTY_STATS)
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([])
  const [monitoring, setMonitoring] = useState<AdminMonitoringSnapshot | null>(null)
  const [monitoringError, setMonitoringError] = useState('')
  const [refreshingMonitoring, setRefreshingMonitoring] = useState(false)
  const [monitoringFetchedAt, setMonitoringFetchedAt] = useState<number | null>(null)

  const refreshMonitoringSnapshot = useCallback(async () => {
    setRefreshingMonitoring(true)
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      if (!sessionData.session) throw new Error('Your administrator session has expired. Sign in again.')
      const response = await fetch('/api/admin/health', {
        headers: { Authorization: `Bearer ${sessionData.session.access_token}` },
        cache: 'no-store',
      })
      const result = await response.json() as AdminHealthResponse | { error: string }
      if (!response.ok || !('monitoring' in result)) {
        throw new Error('error' in result ? result.error : 'Monitoring data could not be loaded.')
      }
      setMonitoring({
        ...result.monitoring,
        jobs: result.jobs,
        integrations: result.integrations,
        observability: result.observability,
      })
      setMonitoringFetchedAt(Date.now())
      setMonitoringError('')
    } catch (error) {
      setMonitoringError(getErrorMessage(error))
    } finally {
      setRefreshingMonitoring(false)
    }
  }, [])

  async function signOutAdmin() {
    await supabase.rpc('record_admin_audit_event', {
      p_action: 'admin_sign_out',
      p_details: { method: 'manual' },
    })
    await supabase.auth.signOut()
    router.replace('/admin/login')
  }

  useEffect(() => {
    let active = true

    async function checkAccess() {
      try {
        const { data: { user }, error: userError } = await supabase.auth.getUser()
        if (userError) throw userError
        if (!user) {
          if (active) setError('Sign in with your administrator account to continue.')
          return
        }

        const { data, error: roleError } = await supabase.from('platform_user_roles')
          .select('role')
          .eq('user_id', user.id)
          .eq('role', 'admin')
          .maybeSingle()
        if (roleError) throw roleError
        const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
        if (assurance.error) throw assurance.error
        if (assurance.data.currentLevel !== 'aal2') {
          router.replace(`/admin/login?next=${encodeURIComponent('/admin')}`)
          return
        }
        if (active) {
          setAuthorized(Boolean(data))
          if (!data) setError('This account has not been granted administrator access.')
        }
        if (data) {
          const [statsResult, auditResult] = await Promise.all([
            supabase.rpc('admin_residential_dashboard_stats'),
            supabase
              .from('admin_audit_log')
              .select('id,admin_user_id,action,details,created_at')
              .order('created_at', { ascending: false })
              .limit(8),
          ])
          if (statsResult.error) throw statsResult.error
          if (auditResult.error) throw auditResult.error
          if (active) {
            const stat = Array.isArray(statsResult.data) ? statsResult.data[0] : statsResult.data
            setStats({ ...EMPTY_STATS, ...(stat as Partial<DashboardStats> | null) })
            setAuditEntries((auditResult.data ?? []) as AuditEntry[])
            void refreshMonitoringSnapshot()
          }
        }
      } catch (accessError) {
        if (active) setError(`Could not check administrator access: ${getErrorMessage(accessError)}`)
      } finally {
        if (active) setChecking(false)
      }
    }

    void checkAccess()
    return () => { active = false }
  }, [router, refreshMonitoringSnapshot])

  useEffect(() => {
    if (!authorized) return
    const interval = window.setInterval(() => { void refreshMonitoringSnapshot() }, 60_000)
    return () => {
      window.clearInterval(interval)
    }
  }, [authorized, refreshMonitoringSnapshot])

  const latestDispatcherRun = monitoring?.jobs.latest_run ?? null
  const latestDispatcherRunAt = latestDispatcherRun?.completed_at ?? latestDispatcherRun?.started_at
  const dispatcherRunAgeMinutes = latestDispatcherRunAt && monitoringFetchedAt !== null
    ? Math.floor((monitoringFetchedAt - new Date(latestDispatcherRunAt).getTime()) / 60_000)
    : null
  const dispatcherNeedsAttention = !latestDispatcherRun
    || latestDispatcherRun.status === 'failed'
    || (latestDispatcherRun.status === 'running' && (dispatcherRunAgeMinutes ?? 0) > 5)
    || (latestDispatcherRun.status === 'succeeded' && (dispatcherRunAgeMinutes ?? 0) > 15)
    || Boolean(monitoring?.jobs.pending_over_15m || monitoring?.jobs.failed || monitoring?.jobs.stuck_processing)
  const history = monitoring?.observability.history ?? []
  const latestSystemSample = history.length ? history[history.length - 1] : null

  return (
    <main id="main-content" className="min-h-screen bg-[#f4f3ee] text-slate-950 lg:flex">
      {authorized && (
        <aside className="hidden w-64 shrink-0 flex-col bg-[#12332d] px-5 py-7 text-white lg:flex">
          <Link href="/" className="flex items-center gap-3">
            <span aria-hidden="true" className="grid size-10 place-items-center rounded-xl bg-[#d5f064] text-lg font-black text-[#12332d]">M</span>
            <span>
              <span className="block text-lg font-black tracking-tight">MTAA</span>
              <span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-100/70">Control room</span>
            </span>
          </Link>

          <p className="mb-3 mt-12 px-3 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-100/55">Workspace</p>
          <nav aria-label="Admin workspace" className="space-y-1">
            <Link href="/admin" aria-current="page" className="flex items-center gap-3 rounded-xl bg-white/10 px-3 py-3 text-sm font-bold text-white">
              <span aria-hidden="true" className="grid size-7 place-items-center rounded-lg bg-[#d5f064] text-xs font-black text-[#12332d]">01</span>
              Overview
            </Link>
            {adminSections.map((section, index) => (
              <Link key={section.href} href={section.href} className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-emerald-50/75 transition hover:bg-white/10 hover:text-white">
                <span aria-hidden="true" className="grid size-7 place-items-center rounded-lg border border-white/15 text-[10px] font-bold text-emerald-100/70">{String(index + 2).padStart(2, '0')}</span>
                <span className="truncate">{section.title}</span>
              </Link>
            ))}
            <Link href="/admin/reviews" className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-emerald-50/75 transition hover:bg-white/10 hover:text-white">
              <span aria-hidden="true" className="grid size-7 place-items-center rounded-lg border border-white/15 text-[10px] font-bold text-emerald-100/70">08</span>
              Stall reviews
            </Link>
          </nav>

          <div className="mt-auto rounded-2xl border border-white/10 bg-white/5 p-4">
            <p className="text-xs font-bold text-white">Secure by design</p>
            <p className="mt-1 text-xs leading-5 text-emerald-50/65">Administrator access is protected with multi-factor authentication.</p>
          </div>
        </aside>
      )}

      <div className="min-w-0 flex-1">
        <header className="border-b border-slate-200/80 bg-white/80 px-5 py-4 sm:px-8">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
            <Link href="/" className="flex items-center gap-2 text-sm font-black tracking-tight text-[#12332d] lg:hidden">
              <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg bg-[#d5f064] text-sm">M</span>
              MTAA <span className="font-medium text-slate-400">/ Admin</span>
            </Link>
            <p className="hidden text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 lg:block">Platform operations <span className="mx-2 text-slate-300">/</span> Overview</p>
            {authorized ? (
              <button type="button" onClick={() => void signOutAdmin()} className="ml-auto rounded-full border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 transition hover:border-[#12332d] hover:text-[#12332d]">
                Lock admin session
              </button>
            ) : (
              <Link href="/dashboard" className="ml-auto text-sm font-semibold text-[#12332d] hover:underline">My account</Link>
            )}
          </div>
        </header>

        <section className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-10">
          {checking ? (
            <div role="status" className="rounded-2xl border border-slate-200 bg-white p-6 text-sm font-medium text-slate-600 shadow-sm">Checking administrator access…</div>
          ) : !authorized ? (
            <div className="max-w-2xl rounded-3xl border border-amber-300 bg-amber-50 p-6 text-amber-950 sm:p-8">
              <p role="alert" className="font-bold">{error}</p>
              <p className="mt-3 text-sm leading-6">
                Administrator access is granted by a trusted project owner in the Supabase SQL Editor. It cannot be requested or assigned from this page.
              </p>
              <Link href="/dashboard" className="mt-5 inline-flex rounded-full bg-[#12332d] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#1d4b40]">
                Sign in or register
              </Link>
            </div>
          ) : (
            <>
              <div className="mb-5 flex gap-2 overflow-x-auto pb-2 lg:hidden">
                {adminSections.map((section) => (
                  <Link key={section.href} href={section.href} className="shrink-0 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700">{section.title}</Link>
                ))}
                <Link href="/admin/reviews" className="shrink-0 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700">Stall reviews</Link>
              </div>

              <div className="relative overflow-hidden rounded-[2rem] bg-[#12332d] p-7 text-white sm:p-10">
                <div aria-hidden="true" className="absolute -right-12 -top-20 size-72 rounded-full border border-white/10 sm:size-96" />
                <div aria-hidden="true" className="absolute -right-2 -top-10 size-52 rounded-full border border-white/10 sm:size-72" />
                <div aria-hidden="true" className="absolute -bottom-28 right-28 size-56 rounded-full bg-[#d5f064]/10 blur-2xl" />
                <div className="relative max-w-2xl">
                  <p className="text-xs font-bold uppercase tracking-[0.22em] text-[#d5f064]">MTAA / Operations</p>
                  <h1 className="mt-4 text-3xl font-black tracking-tight sm:text-5xl">A clearer view of the marketplace.</h1>
                  <p className="mt-4 max-w-xl text-sm leading-6 text-emerald-50/75 sm:text-base">
                    Review listings, support local communities, and keep every part of the platform moving from one secure workspace.
                  </p>
                  <div className="mt-7 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-emerald-50/90">
                    <span aria-hidden="true" className="size-2 rounded-full bg-[#d5f064]" />
                    Secure administrator session
                  </div>
                </div>
              </div>

              <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6" aria-labelledby="monitoring-heading">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#527369]">Live operations</p>
                    <h2 id="monitoring-heading" className="mt-1 text-xl font-black tracking-tight">Platform monitoring</h2>
                    <p className="mt-1 text-sm text-slate-500">Vercel runtime samples, provider reachability, app traffic, jobs, and alerts.</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-xs font-bold ${monitoring ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>
                      <span aria-hidden="true" className={`size-2 rounded-full ${monitoring ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                      {monitoring ? 'Monitoring connected' : 'Monitoring unavailable'}
                    </span>
                    <button
                      type="button"
                      disabled={refreshingMonitoring}
                      onClick={() => { void refreshMonitoringSnapshot() }}
                      className="rounded-full border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:border-[#12332d] disabled:opacity-50"
                    >
                      {refreshingMonitoring ? 'Refreshing…' : 'Refresh'}
                    </button>
                  </div>
                </div>

                {monitoringError && (
                  <p role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                    Could not load the monitoring snapshot: {monitoringError}. Apply the latest Supabase migration, then refresh.
                  </p>
                )}

                {monitoring && (
                  <>
                    <p className="mt-4 text-xs text-slate-500">
                      Last checked <time dateTime={monitoring.checked_at}>{new Date(monitoring.checked_at).toLocaleString()}</time>
                      <span className="ml-2">· auto-refreshes every minute</span>
                    </p>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {monitoring.modules.map((module) => (
                        <article key={module.name} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-bold text-slate-800">{module.name}</h3>
                            <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-emerald-800">Connected</span>
                          </div>
                          <p className="mt-3 text-2xl font-black text-[#12332d]">{module.total.toLocaleString()}</p>
                          <p className="text-xs text-slate-500">records · {module.pending.toLocaleString()} awaiting review</p>
                        </article>
                      ))}
                    </div>

                    <div className="mt-4 grid gap-4 lg:grid-cols-2">
                      <article className="rounded-xl border border-slate-200 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3 className="text-sm font-extrabold text-slate-800">Connected service setup</h3>
                            <p className="mt-1 text-xs text-slate-500">Checks required server settings without exposing secrets.</p>
                          </div>
                          <span className="shrink-0 rounded-full bg-sky-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-sky-800">Configuration check</span>
                        </div>
                        <div className="mt-3 divide-y divide-slate-100">
                          {monitoring.integrations.map((integration) => {
                            const statusLabel = !integration.configured
                              ? 'Needs setup'
                              : integration.status === 'healthy'
                                ? `Online${integration.latency_ms === null ? '' : ` · ${integration.latency_ms} ms`}`
                                : integration.status === 'unavailable'
                                  ? `Unavailable${integration.error_code ? ` · ${integration.error_code}` : ''}`
                                  : 'Waiting for first check'
                            const statusClass = !integration.configured || integration.status === 'unavailable'
                              ? 'bg-amber-100 text-amber-900'
                              : integration.status === 'healthy'
                                ? 'bg-emerald-50 text-emerald-800'
                                : 'bg-slate-100 text-slate-700'
                            return (
                              <div key={integration.name} className="flex items-center justify-between gap-3 py-2.5">
                                <span className="text-sm font-medium text-slate-700">{integration.name}</span>
                                <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${statusClass}`}>
                                  {statusLabel}
                                </span>
                              </div>
                            )
                          })}
                        </div>
                        <p className="mt-3 text-xs leading-5 text-slate-500">
                              Provider checks run every five minutes using non-payment, non-message health requests. Credentials are never shown.
                        </p>
                      </article>

                      <article className={`rounded-xl border p-4 ${dispatcherNeedsAttention ? 'border-amber-200 bg-amber-50/60' : 'border-slate-200'}`}>
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3 className="text-sm font-extrabold text-slate-800">Notification delivery job</h3>
                            <p className="mt-1 text-xs text-slate-500">Tracks scheduled SMS / WhatsApp dispatch runs.</p>
                          </div>
                          <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${dispatcherNeedsAttention ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-800'}`}>
                            {dispatcherNeedsAttention ? 'Needs attention' : 'Running normally'}
                          </span>
                        </div>
                        <p className="mt-3 text-sm text-slate-700">
                          Last run: {latestDispatcherRunAt
                            ? `${latestDispatcherRun?.status} · ${new Date(latestDispatcherRunAt).toLocaleString()}`
                            : 'No run recorded'}
                          {latestDispatcherRun?.error_code && <span className="ml-1 font-semibold">({latestDispatcherRun.error_code})</span>}
                        </p>
                        <div className="mt-3 grid grid-cols-2 gap-3 text-sm text-slate-600">
                          <p><strong className="text-lg text-slate-900">{monitoring.jobs.pending_due}</strong><br />Due in queue</p>
                          <p><strong className="text-lg text-slate-900">{monitoring.jobs.pending_over_15m}</strong><br />Waiting over 15 min</p>
                          <p><strong className="text-lg text-slate-900">{monitoring.jobs.failed}</strong><br />Failed deliveries</p>
                          <p><strong className="text-lg text-slate-900">{monitoring.jobs.stuck_processing}</strong><br />Stuck processing</p>
                        </div>
                        {dispatcherNeedsAttention && (
                          <p role="alert" className="mt-3 text-xs font-semibold leading-5 text-amber-950">
                            {!latestDispatcherRun
                              ? 'No dispatcher heartbeat yet. Configure the scheduled POST /api/notifications/dispatch job.'
                              : latestDispatcherRun.status === 'failed'
                                ? 'The last dispatcher run failed. Check the deployment logs and the recorded failure code.'
                                : dispatcherRunAgeMinutes !== null && dispatcherRunAgeMinutes > 15
                                  ? 'No successful dispatcher run in the last 15 minutes. Check the scheduled job.'
                                  : 'Some notification deliveries are delayed, stuck, or failed. Review the delivery queue and job logs.'}
                          </p>
                        )}
                      </article>
                    </div>

                    <div className="mt-4 grid gap-4 lg:grid-cols-2">
                      <article className="rounded-xl border border-slate-200 p-4">
                        <h3 className="text-sm font-extrabold text-slate-800">User activity · last 24 hours</h3>
                        <div className="mt-3 grid grid-cols-2 gap-3">
                          <p className="text-sm text-slate-600"><strong className="text-xl text-[#12332d]">{monitoring.observability.page_views_24h}</strong><br />Opt-in page views</p>
                          <p className="text-sm text-slate-600"><strong className="text-xl text-[#12332d]">{monitoring.observability.request_summary.requests_24h.toLocaleString()}</strong><br />Estimated API requests</p>
                          <p className="text-sm text-slate-600"><strong className="text-xl text-[#12332d]">{monitoring.activity.new_users_24h}</strong><br />New accounts</p>
                          <p className="text-sm text-slate-600"><strong className="text-xl text-[#12332d]">{monitoring.activity.property_views_24h}</strong><br />Property views</p>
                          <p className="text-sm text-slate-600"><strong className="text-xl text-[#12332d]">{monitoring.activity.service_requests_24h}</strong><br />Service requests</p>
                          <p className="text-sm text-slate-600"><strong className="text-xl text-[#12332d]">{monitoring.activity.registered_users}</strong><br />Total accounts</p>
                        </div>
                      </article>
                      <article className="rounded-xl border border-slate-200 p-4">
                        <h3 className="text-sm font-extrabold text-slate-800">Payments · last 30 days</h3>
                        <div className="mt-3 grid grid-cols-2 gap-3">
                          <p className="text-sm text-slate-600"><strong className="text-xl text-[#12332d]">{monitoring.payments.pending}</strong><br />Pending payments</p>
                          <p className="text-sm text-slate-600"><strong className="text-xl text-[#12332d]">{monitoring.payments.paid_30d}</strong><br />Completed payments</p>
                          <p className="text-sm text-slate-600"><strong className="text-xl text-[#12332d]">{monitoring.payments.failed_30d}</strong><br />Failed payments</p>
                          <p className="text-sm text-slate-600"><strong className="text-xl text-[#12332d]">KES {monitoring.payments.revenue_30d_kes.toLocaleString()}</strong><br />Recorded revenue</p>
                        </div>
                        <p className="mt-3 text-xs text-slate-500">{monitoring.payments.active_subscriptions.toLocaleString()} active subscriptions</p>
                      </article>
                    </div>

                    <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                      {[
                        { label: 'API errors · 24h', value: monitoring.observability.request_summary.errors_24h.toLocaleString() },
                        { label: 'Slow API calls · 24h', value: monitoring.observability.request_summary.slow_requests_24h.toLocaleString() },
                        { label: 'Sampled API p95', value: monitoring.observability.request_summary.p95_response_ms === null ? '—' : `${monitoring.observability.request_summary.p95_response_ms} ms` },
                        { label: 'Latest Vercel sample', value: latestSystemSample?.status === 'healthy' ? 'Healthy' : latestSystemSample?.status === 'degraded' ? 'Degraded' : 'Waiting' },
                      ].map((metric) => (
                        <article key={metric.label} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{metric.label}</p>
                          <p className="mt-2 text-xl font-black text-[#12332d]">{metric.value}</p>
                        </article>
                      ))}
                    </div>

                    <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                      <HistoryChart
                        data={history}
                        field="api_requests"
                        title="API requests · 5 min"
                        color="#147d64"
                        formatValue={(value) => value.toLocaleString()}
                      />
                      <HistoryChart
                        data={history}
                        field="api_errors"
                        title="API errors · 5 min"
                        color="#dc2626"
                        formatValue={(value) => value.toLocaleString()}
                      />
                      <HistoryChart
                        data={history}
                        field="p95_response_ms"
                        title="API p95 · ms"
                        color="#d97706"
                        formatValue={(value) => `${Math.round(value)} ms`}
                      />
                      <HistoryChart
                        data={history.map((point) => ({
                          ...point,
                          rss_bytes: point.rss_bytes === null ? null : Math.round(point.rss_bytes / 1024 / 1024),
                        }))}
                        field="rss_bytes"
                        title="Function RSS · MB"
                        color="#2563eb"
                        formatValue={(value) => `${Math.round(value)} MB`}
                      />
                    </div>

                    <div className="mt-4 grid gap-4 lg:grid-cols-2">
                      <article className="rounded-xl border border-slate-200 p-4">
                        <h3 className="text-sm font-extrabold text-slate-800">Vercel function sample</h3>
                        {latestSystemSample ? (
                          <div className="mt-3 grid grid-cols-2 gap-3 text-sm text-slate-600">
                            <p><strong className="text-lg text-slate-900">{latestSystemSample.rss_bytes === null ? '—' : `${(latestSystemSample.rss_bytes / 1024 / 1024).toFixed(0)} MB`}</strong><br />RSS memory</p>
                            <p><strong className="text-lg text-slate-900">{latestSystemSample.heap_used_bytes === null ? '—' : `${(latestSystemSample.heap_used_bytes / 1024 / 1024).toFixed(0)} / ${(latestSystemSample.heap_total_bytes ?? 0) / 1024 / 1024} MB`}</strong><br />Heap used / total</p>
                            <p><strong className="text-lg text-slate-900">{latestSystemSample.process_uptime_seconds === null ? '—' : `${Math.floor(latestSystemSample.process_uptime_seconds / 60)} min`}</strong><br />Function process uptime</p>
                            <p><strong className="text-lg text-slate-900">{latestSystemSample.cpu_user_microseconds === null ? '—' : `${((latestSystemSample.cpu_user_microseconds + (latestSystemSample.cpu_system_microseconds ?? 0)) / 1000).toFixed(0)} ms`}</strong><br />CPU during probe</p>
                          </div>
                        ) : (
                          <p className="mt-3 text-sm text-slate-500">Waiting for the first scheduled Vercel health sample.</p>
                        )}
                        <p className="mt-3 text-xs leading-5 text-slate-500">
                          These are per-function invocation samples, not total Vercel fleet utilization. Vercel project-wide metrics remain available in Vercel Observability.
                          {latestSystemSample && ` Environment: ${latestSystemSample.deployment_environment ?? 'unknown'} · region: ${latestSystemSample.region ?? 'unknown'}.`}
                        </p>
                      </article>

                      <article className={`rounded-xl border p-4 ${monitoring.observability.active_alerts.length ? 'border-amber-200 bg-amber-50/60' : 'border-slate-200'}`}>
                        <div className="flex items-center justify-between gap-3">
                          <h3 className="text-sm font-extrabold text-slate-800">Operational alerts</h3>
                          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">{monitoring.observability.active_alerts.length} active</span>
                        </div>
                        {monitoring.observability.active_alerts.length ? (
                          <ul className="mt-3 space-y-3">
                            {monitoring.observability.active_alerts.map((alert) => (
                              <li key={alert.alert_key} className="border-l-2 border-amber-500 pl-3">
                                <p className="text-sm font-bold text-slate-900">{alert.title}</p>
                                <p className="mt-1 text-xs leading-5 text-slate-600">{alert.message}</p>
                                {alert.last_notification_status === 'not_configured' && <p className="mt-1 text-xs font-semibold text-amber-900">WhatsApp alert delivery is not configured.</p>}
                                {alert.whatsapp_error_code && <p className="mt-1 text-xs font-semibold text-amber-900">WhatsApp alert issue: {alert.whatsapp_error_code}</p>}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-3 text-sm text-slate-500">No active alerts.</p>
                        )}
                        <p className="mt-3 text-xs text-slate-500">WhatsApp notifications require an approved Twilio alert template and a configured admin destination.</p>
                      </article>
                    </div>

                    <div className="mt-4 grid gap-4 lg:grid-cols-2">
                      <article className="rounded-xl border border-slate-200 p-4">
                        <h3 className="text-sm font-extrabold text-slate-800">Busy API routes · last 24 hours</h3>
                        <div className="mt-3 divide-y divide-slate-100">
                          {monitoring.observability.routes.length ? monitoring.observability.routes.map((route) => (
                            <div key={route.route} className="flex items-center justify-between gap-3 py-2 text-xs">
                              <span className="min-w-0 truncate font-mono text-slate-700">{route.route}</span>
                              <span className="shrink-0 text-slate-500">{route.requests.toLocaleString()} req · {route.errors} errors · p95 {route.p95_response_ms ?? '—'} ms</span>
                            </div>
                          )) : <p className="py-2 text-sm text-slate-500">Route metrics will appear after API traffic is sampled.</p>}
                        </div>
                      </article>
                      <article className="rounded-xl border border-slate-200 p-4">
                        <h3 className="text-sm font-extrabold text-slate-800">Feature activity · last 24 hours</h3>
                        <div className="mt-3 divide-y divide-slate-100">
                          {monitoring.observability.activity_by_route.length ? monitoring.observability.activity_by_route.map((activity, index) => (
                            <div key={`${activity.activity_type}-${activity.route}-${index}`} className="flex items-center justify-between gap-3 py-2 text-xs">
                              <span className="min-w-0 truncate font-mono text-slate-700">{activity.route}</span>
                              <span className="shrink-0 text-slate-500">{activity.activity_type === 'page_view' ? 'opt-in views' : 'estimated API calls'} · {activity.requests.toLocaleString()}</span>
                            </div>
                          )) : <p className="py-2 text-sm text-slate-500">Activity appears after API use and opted-in page views.</p>}
                        </div>
                        <p className="mt-3 text-xs leading-5 text-slate-500">Successful API calls are sampled at 10%; errors and slow requests are recorded in full. Page views are counted only with analytics consent and stored as top-level page categories.</p>
                      </article>
                    </div>

                    <section className="mt-4 rounded-xl border border-slate-200 p-4" aria-labelledby="alert-history-heading">
                      <h3 id="alert-history-heading" className="text-sm font-extrabold text-slate-800">Recent alert history</h3>
                      {monitoring.observability.recent_alerts.length ? (
                        <div className="mt-3 divide-y divide-slate-100">
                          {monitoring.observability.recent_alerts.map((alert) => (
                            <div key={`${alert.alert_key}-${alert.occurred_at}`} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                              <span className="font-semibold text-slate-700">{alert.event_type === 'recovered' ? 'Recovered' : alert.event_type === 'reminder' ? 'Reminder' : 'Opened'} · {alert.message}</span>
                              <span className="text-slate-500">{new Date(alert.occurred_at).toLocaleString()} · WhatsApp {alert.whatsapp_status}{alert.whatsapp_error_code ? ` (${alert.whatsapp_error_code})` : ''}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-2 text-sm text-slate-500">Alert history will appear when the scheduled health checks find an issue.</p>
                      )}
                    </section>
                  </>
                )}
              </section>

              <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  { label: 'Registered accounts', value: stats.user_count, note: 'Platform users', tone: 'bg-[#edf1e8]' },
                  { label: 'Verified listings', value: stats.property_count, note: 'All property records', tone: 'bg-white' },
                  { label: 'Views today', value: stats.views_today, note: 'Listing page views', tone: 'bg-[#eef5fb]' },
                  { label: 'Viewing leads today', value: stats.leads_today, note: 'Viewing and stay requests', tone: 'bg-[#fff7df]' },
                ].map((metric) => (
                  <article key={metric.label} className={`rounded-2xl border border-slate-200/80 p-5 ${metric.tone}`}>
                    <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">{metric.label}</p>
                    <p className="mt-3 text-3xl font-black tracking-tight text-[#12332d]">{metric.value.toLocaleString()}</p>
                    <p className="mt-1 text-xs text-slate-500">{metric.note}</p>
                  </article>
                ))}
              </div>

              <div className="mt-5 grid gap-4 lg:grid-cols-3">
                <article className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
                  <p className="text-xs font-bold uppercase tracking-[0.14em] text-amber-800">Needs verification</p>
                  <p className="mt-2 text-3xl font-black text-amber-950">{stats.pending_verification_count}</p>
                  <Link href="/admin/properties" className="mt-3 inline-block text-sm font-bold text-amber-950 underline">Open property queue</Link>
                </article>
                <article className="rounded-2xl border border-rose-200 bg-rose-50 p-5">
                  <p className="text-xs font-bold uppercase tracking-[0.14em] text-rose-700">Open reports</p>
                  <p className="mt-2 text-3xl font-black text-rose-950">{stats.pending_report_count}</p>
                  <Link href="/admin/properties" className="mt-3 inline-block text-sm font-bold text-rose-950 underline">Review reports</Link>
                </article>
                <article className="rounded-2xl border border-slate-200 bg-white p-5">
                  <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Account roles</p>
                  <p className="mt-2 text-sm leading-7 text-slate-700">
                    <strong>{stats.agent_count}</strong> agents · <strong>{stats.landlord_count}</strong> landlords · <strong>{stats.caretaker_count}</strong> caretakers
                  </p>
                </article>
              </div>

              <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6" aria-labelledby="audit-heading">
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#527369]">Security</p>
                    <h2 id="audit-heading" className="mt-1 text-lg font-extrabold">Recent administrator activity</h2>
                  </div>
                  <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">MFA protected</span>
                </div>
                {auditEntries.length === 0 ? (
                  <p className="mt-5 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No administrator events have been recorded yet.</p>
                ) : (
                  <div className="mt-4 divide-y divide-slate-100">
                    {auditEntries.map((entry) => (
                      <div key={entry.id} className="flex items-start justify-between gap-4 py-3">
                        <div>
                          <p className="text-sm font-bold capitalize text-slate-800">{entry.action.replaceAll('_', ' ')}</p>
                          <p className="mt-1 text-xs text-slate-500">{Object.keys(entry.details).length ? JSON.stringify(entry.details) : 'No additional details'}</p>
                        </div>
                        <time className="shrink-0 text-xs text-slate-500" dateTime={entry.created_at}>
                          {new Date(entry.created_at).toLocaleString()}
                        </time>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <div className="mb-5 mt-10 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#527369]">Your workspaces</p>
                  <h2 className="mt-1 text-2xl font-black tracking-tight">Choose an area to manage</h2>
                </div>
                <p className="text-sm text-slate-500">Each area checks permissions for its data and actions.</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {adminSections.map((section, index) => (
                  <Link key={section.href} href={section.href} className="group rounded-2xl border border-[#e5e3db] bg-white p-5 transition duration-200 hover:-translate-y-0.5 hover:border-[#a7ba6c] hover:shadow-[0_16px_40px_-24px_rgba(18,51,45,0.35)] sm:p-6">
                    <div className="flex items-start justify-between gap-3">
                      <span className="grid size-11 place-items-center rounded-2xl bg-[#f1f3e8] text-xs font-black tracking-wide text-[#365d50]">{String(index + 1).padStart(2, '0')}</span>
                      <span aria-hidden="true" className="text-lg text-slate-300 transition group-hover:translate-x-1 group-hover:text-[#365d50]">→</span>
                    </div>
                    <h3 className="mt-5 text-lg font-extrabold tracking-tight">{section.title}</h3>
                    <p className="mt-2 min-h-12 text-sm leading-6 text-slate-600">{section.description}</p>
                    <span className="mt-5 inline-block text-xs font-bold uppercase tracking-[0.12em] text-[#365d50]">Open workspace</span>
                  </Link>
                ))}
              </div>

              <aside className="mt-5 flex flex-col gap-5 rounded-2xl border border-[#dfe5d6] bg-[#edf1e8] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#527369]">Separate reviewer access</p>
                  <h2 className="mt-1 text-lg font-extrabold">Commercial stall reviews</h2>
                  <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">
                    Stall review access is assigned separately to trusted reviewer accounts; administrator access alone does not grant it.
                  </p>
                </div>
                <Link href="/admin/reviews" className="inline-flex shrink-0 items-center justify-center rounded-full bg-[#12332d] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#1d4b40]">
                  Open review queue <span aria-hidden="true" className="ml-2">→</span>
                </Link>
              </aside>
            </>
          )}
        </section>
      </div>
    </main>
  )
}
