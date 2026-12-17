import { createSupabaseAdmin } from '@/lib/supabaseAdmin'
import { withApiMonitoring } from '@/lib/adminMonitoring'

const trackedPages = new Set([
  '/',
  '/admin',
  '/assistant',
  '/bookings',
  '/caretaker',
  '/cart',
  '/community',
  '/dashboard',
  '/directory',
  '/financing',
  '/homes',
  '/insights',
  '/jobs',
  '/landlord',
  '/neighborhoods',
  '/notifications',
  '/post',
  '/privacy',
  '/properties',
  '/saved',
  '/search',
  '/services',
  '/settings',
  '/stalls',
  '/tenant',
  '/terms',
])

async function postHandler(request: Request) {
  const origin = request.headers.get('origin')
  let originMatches = false
  try {
    originMatches = Boolean(origin) && new URL(origin as string).origin === new URL(request.url).origin
  } catch {
    originMatches = false
  }
  if (!originMatches) {
    return Response.json({ error: 'Same-origin activity reports are required.' }, { status: 403 })
  }

  const contentLength = Number(request.headers.get('content-length') ?? 0)
  if (contentLength > 512) return Response.json({ error: 'Activity event is too large.' }, { status: 413 })

  let page: unknown
  try {
    const body = await request.json() as { page?: unknown }
    page = body.page
  } catch {
    return Response.json({ error: 'Invalid activity event.' }, { status: 400 })
  }
  if (typeof page !== 'string' || !trackedPages.has(page)) {
    return Response.json({ error: 'Unsupported page category.' }, { status: 400 })
  }

  try {
    const admin = createSupabaseAdmin()
    const { error } = await admin.from('admin_request_metrics').insert({
      route: page,
      method: 'GET',
      event_type: 'page_view',
      status_code: 204,
      sample_weight: 1,
    })
    if (error) throw error
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('Could not record an opted-in page view:', error instanceof Error ? error.name : 'unknown_error')
    return Response.json({ error: 'Could not record page activity.' }, { status: 500 })
  }
}

export const POST = withApiMonitoring('/api/monitoring/activity', 'POST', postHandler)
