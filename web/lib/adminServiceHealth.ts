import 'server-only'

export interface AdminServiceHealth {
  service_name: string
  status: 'healthy' | 'unavailable' | 'unconfigured'
  configured: boolean
  checked_at: string
  latency_ms: number | null
  error_code: string | null
}

type ProbeResult = boolean | { healthy: boolean; errorCode?: string }

function isHttpsUrl(value: string | undefined) {
  if (!value) return false
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

function hasValues(values: Array<string | undefined>) {
  return values.every((value) => Boolean(value?.trim()))
}

export function getAdminServiceConfiguration() {
  const appBaseUrl = process.env.APP_BASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const smsConfigured = hasValues([
    process.env.TWILIO_ACCOUNT_SID,
    process.env.TWILIO_AUTH_TOKEN,
    process.env.TWILIO_SMS_FROM,
    process.env.TWILIO_WHATSAPP_FROM,
    process.env.TWILIO_WHATSAPP_CONTENT_SID,
    serviceRoleKey,
  ]) && (process.env.KEJA_NOTIFICATION_CRON_SECRET?.length ?? 0) >= 32

  return [
    {
      name: 'M-Pesa',
      configured: hasValues([
        process.env.MPESA_CONSUMER_KEY,
        process.env.MPESA_CONSUMER_SECRET,
        process.env.MPESA_SHORTCODE,
        process.env.MPESA_PASSKEY,
        process.env.MPESA_CALLBACK_TOKEN,
        serviceRoleKey,
      ]) && (process.env.MPESA_CALLBACK_TOKEN?.length ?? 0) >= 32
        && isHttpsUrl(appBaseUrl)
        && (process.env.MPESA_ENVIRONMENT === undefined || ['sandbox', 'production'].includes(process.env.MPESA_ENVIRONMENT))
        && (process.env.MPESA_TRANSACTION_TYPE === undefined
          || ['CustomerPayBillOnline', 'CustomerBuyGoodsOnline'].includes(process.env.MPESA_TRANSACTION_TYPE)),
    },
    {
      name: 'Pesapal',
      configured: hasValues([
        process.env.PESAPAL_CONSUMER_KEY,
        process.env.PESAPAL_CONSUMER_SECRET,
        process.env.PESAPAL_IPN_TOKEN,
        serviceRoleKey,
      ]) && (process.env.PESAPAL_IPN_TOKEN?.length ?? 0) >= 32
        && isHttpsUrl(appBaseUrl)
        && (process.env.PESAPAL_ENVIRONMENT === undefined || ['sandbox', 'production'].includes(process.env.PESAPAL_ENVIRONMENT)),
    },
    { name: 'SMS / WhatsApp notifications', configured: smsConfigured },
    {
      name: 'AI assistant',
      configured: hasValues([process.env.GEMINI_API_KEY]),
    },
    {
      name: 'Admin WhatsApp alerts',
      configured: smsConfigured
        && hasValues([process.env.TWILIO_ADMIN_ALERT_CONTENT_SID, process.env.KEJA_ADMIN_ALERT_WHATSAPP])
        && /^\+[1-9]\d{7,14}$/.test(process.env.KEJA_ADMIN_ALERT_WHATSAPP ?? ''),
    },
  ]
}

async function probeRequest(
  service_name: string,
  configured: boolean,
  request: () => Promise<ProbeResult>,
): Promise<AdminServiceHealth> {
  const checkedAt = new Date().toISOString()
  if (!configured) {
    return {
      service_name,
      status: 'unconfigured',
      configured: false,
      checked_at: checkedAt,
      latency_ms: null,
      error_code: null,
    }
  }

  const startedAt = performance.now()
  try {
    const result = await request()
    const healthy = typeof result === 'boolean' ? result : result.healthy
    return {
      service_name,
      status: healthy ? 'healthy' : 'unavailable',
      configured: true,
      checked_at: checkedAt,
      latency_ms: Math.round(performance.now() - startedAt),
      error_code: healthy ? null : typeof result === 'boolean' ? 'provider_rejected_health_check' : result.errorCode ?? 'provider_rejected_health_check',
    }
  } catch (error) {
    const errorCode = error instanceof Error && error.name === 'TimeoutError'
      ? 'timeout'
      : error instanceof Error && error.name === 'AbortError'
        ? 'timeout'
        : 'network_error'
    return {
      service_name,
      status: 'unavailable',
      configured: true,
      checked_at: checkedAt,
      latency_ms: Math.round(performance.now() - startedAt),
      error_code: errorCode,
    }
  }
}

async function probeMpesa(): Promise<ProbeResult> {
  const environment = process.env.MPESA_ENVIRONMENT ?? 'sandbox'
  const baseUrl = environment === 'production'
    ? 'https://api.safaricom.co.ke'
    : 'https://sandbox.safaricom.co.ke'
  const authorization = Buffer.from(
    `${process.env.MPESA_CONSUMER_KEY}:${process.env.MPESA_CONSUMER_SECRET}`,
  ).toString('base64')
  const response = await fetch(`${baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${authorization}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(8_000),
  })
  if (!response.ok) return { healthy: false, errorCode: `http_${response.status}` }
  const result = await response.json() as { access_token?: string }
  return result.access_token ? true : { healthy: false, errorCode: 'invalid_auth_response' }
}

async function probePesapal(): Promise<ProbeResult> {
  const environment = process.env.PESAPAL_ENVIRONMENT ?? 'sandbox'
  const baseUrl = environment === 'production'
    ? 'https://pay.pesapal.com/v3'
    : 'https://cybqa.pesapal.com/pesapalv3'
  const response = await fetch(`${baseUrl}/api/Auth/RequestToken`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      consumer_key: process.env.PESAPAL_CONSUMER_KEY,
      consumer_secret: process.env.PESAPAL_CONSUMER_SECRET,
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(8_000),
  })
  if (!response.ok) return { healthy: false, errorCode: `http_${response.status}` }
  const result = await response.json() as { token?: string }
  return result.token ? true : { healthy: false, errorCode: 'invalid_auth_response' }
}

async function probeTwilio(): Promise<ProbeResult> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID
  const authToken = process.env.TWILIO_AUTH_TOKEN
  const authorization = Buffer.from(`${accountSid}:${authToken}`).toString('base64')
  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid ?? '')}.json`,
    {
      headers: { Authorization: `Basic ${authorization}`, Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
    },
  )
  return response.ok ? true : { healthy: false, errorCode: `http_${response.status}` }
}

async function probeGemini(): Promise<ProbeResult> {
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
    headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
    cache: 'no-store',
    signal: AbortSignal.timeout(8_000),
  })
  return response.ok ? true : { healthy: false, errorCode: `http_${response.status}` }
}

export async function checkAdminServices(): Promise<AdminServiceHealth[]> {
  const config = getAdminServiceConfiguration()
  const configuredByName = new Map(config.map((service) => [service.name, service.configured]))
  const checks = await Promise.all([
    probeRequest('M-Pesa', configuredByName.get('M-Pesa') ?? false, probeMpesa),
    probeRequest('Pesapal', configuredByName.get('Pesapal') ?? false, probePesapal),
    probeRequest('SMS / WhatsApp notifications', configuredByName.get('SMS / WhatsApp notifications') ?? false, probeTwilio),
    probeRequest('AI assistant', configuredByName.get('AI assistant') ?? false, probeGemini),
  ])
  return checks
}
