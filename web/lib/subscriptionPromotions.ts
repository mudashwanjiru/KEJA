import { supabase } from '@/lib/supabase'

export type SubscriptionPromotionPlan = 'starter' | 'pro' | 'premier'

export interface SubscriptionPromotionBalance {
  plan: SubscriptionPromotionPlan | null
  allowance: number
  used: number
  remaining: number
  periodStart: string | null
}

export interface SubscriptionPromotionClaim {
  featuredUntil: string
  remaining: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function getSubscriptionPromotionBalance(): Promise<SubscriptionPromotionBalance> {
  const { data, error } = await supabase.rpc('get_subscription_promotion_balance')
  if (error) throw error
  if (!isRecord(data)) throw new Error('Could not read the included promotion balance.')

  const plan = data.plan === 'starter' || data.plan === 'pro' || data.plan === 'premier'
    ? data.plan
    : null
  if (
    typeof data.allowance !== 'number'
    || typeof data.used !== 'number'
    || typeof data.remaining !== 'number'
    || (data.period_start !== null && typeof data.period_start !== 'string')
  ) {
    throw new Error('The included promotion balance returned an invalid response.')
  }

  return {
    plan,
    allowance: data.allowance,
    used: data.used,
    remaining: data.remaining,
    periodStart: data.period_start,
  }
}

export async function claimSubscriptionListingPromotion(
  listingType: 'property' | 'stall',
  listingId: string,
): Promise<SubscriptionPromotionClaim> {
  const { data, error } = await supabase.rpc('claim_subscription_listing_promotion', {
    p_listing_type: listingType,
    p_listing_id: listingId,
  })
  if (error) throw error
  if (!isRecord(data) || typeof data.featured_until !== 'string' || typeof data.remaining !== 'number') {
    throw new Error('The promotion was applied, but its result could not be verified.')
  }

  return { featuredUntil: data.featured_until, remaining: data.remaining }
}
