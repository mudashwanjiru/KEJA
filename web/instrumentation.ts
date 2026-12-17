import type { Instrumentation } from 'next'
import { recordServerError } from '@/lib/adminMonitoring'

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  await recordServerError(context.routePath, request.method, error)
}
