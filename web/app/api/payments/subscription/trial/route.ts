import { createSupabaseAdmin } from '@/lib/supabaseAdmin'
import { withApiMonitoring } from '@/lib/adminMonitoring'

async function postHandler(request: Request) {
  const authorization = request.headers.get('authorization')
  const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null
  if (!token) return Response.json({ error: 'Sign in to start your free month.' }, { status: 401 })

  try {
    const admin = createSupabaseAdmin()
    const { data: authData, error: authError } = await admin.auth.getUser(token)
    if (authError || !authData.user) {
      return Response.json({ error: 'Your session expired. Sign in again.' }, { status: 401 })
    }

    const { data: activeUntil, error } = await admin.rpc('start_free_month_trial', {
      p_user_id: authData.user.id,
    })
    if (error) {
      if (/free month is unavailable/i.test(error.message)) {
        return Response.json({ error: 'The free month has already been used or a subscription already exists.' }, { status: 409 })
      }
      throw error
    }

    return Response.json({ activeUntil, plan: 'starter' })
  } catch (error) {
    console.error('Could not start free subscription month:', error)
    return Response.json({ error: 'Could not start the free month.' }, { status: 500 })
  }
}

export const POST = withApiMonitoring('/api/payments/subscription/trial', 'POST', postHandler)
