import { createSupabaseAdmin } from '@/lib/supabaseAdmin'
import { queryStkPush } from '@/lib/mpesa'
import { withApiMonitoring } from '@/lib/adminMonitoring'


async function getHandler(request: Request) {
  const authorization = request.headers.get('authorization')
  const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null
  const paymentId = new URL(request.url).searchParams.get('id')

  if (!token) return Response.json({ error: 'Sign in to check payment status.' }, { status: 401 })
  if (!paymentId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(paymentId)) {
    return Response.json({ error: 'Invalid payment ID.' }, { status: 400 })
  }

  try {
    const admin = createSupabaseAdmin()
    const { data: authData, error: authError } = await admin.auth.getUser(token)
    if (authError || !authData.user) {
      return Response.json({ error: 'Your session expired. Sign in again.' }, { status: 401 })
    }

    const { data: payment, error } = await admin
      .from('mpesa_payments')
      .select('status,checkout_request_id')
      .eq('request_id', paymentId)
      .eq('user_id', authData.user.id)
      .maybeSingle()

    if (error) throw error
    if (!payment) return Response.json({ error: 'Payment request not found.' }, { status: 404 })

    if (payment.status === 'pending' && payment.checkout_request_id) {
      let verification
      try {
        verification = await queryStkPush(payment.checkout_request_id)
      } catch (verificationError) {
        console.warn('M-Pesa has not confirmed the pending subscription payment yet:', verificationError)
        return Response.json({
          status: 'pending',
          message: 'M-Pesa has not confirmed the result yet. Check your phone and try checking the status again shortly.',
        })
      }
      const resultCode = String(verification.ResultCode)

      if (resultCode !== '0') {
        const { error: applyError } = await admin.rpc('apply_verified_mpesa_payment', {
          p_checkout_request_id: payment.checkout_request_id,
          p_result_code: resultCode,
          p_amount_kes: null,
          p_phone_number: null,
          p_receipt_number: null,
        })
        if (applyError) throw applyError

        const { data: updatedPayment, error: updatedPaymentError } = await admin
          .from('mpesa_payments')
          .select('status')
          .eq('request_id', paymentId)
          .eq('user_id', authData.user.id)
          .single()
        if (updatedPaymentError) throw updatedPaymentError
        return Response.json({ status: updatedPayment.status })
      }

      return Response.json({
        status: 'pending',
        message: 'M-Pesa accepted the prompt and payment is awaiting final confirmation. Do not start another prompt while this request is pending.',
      })
    }

    return Response.json({
      status: payment.status,
      ...(payment.status === 'pending' && {
        message: 'The M-Pesa request is still being prepared. Wait briefly, then check the status again.',
      }),
    })
  } catch (error) {
    console.error('Could not check M-Pesa payment status:', error)
    return Response.json({ error: 'Could not check payment status.' }, { status: 500 })
  }
}

export const GET = withApiMonitoring('/api/payments/mpesa/status', 'GET', getHandler)