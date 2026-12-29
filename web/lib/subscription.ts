import { getErrorMessage } from '@/lib/errors'

export type PaidSubscriptionPlan = 'pro' | 'premier'

export const SUBSCRIPTION_PLAN_PRICES: Record<PaidSubscriptionPlan, number> = {
	pro: 500,
	premier: 1000,
}

export const SUBSCRIPTION_PLAN_LABELS: Record<PaidSubscriptionPlan, string> = {
	pro: 'Pro',
	premier: 'Premier',
}

export function getPaidSubscriptionPlan(plan: unknown): PaidSubscriptionPlan | null {
	return plan === 'pro' || plan === 'premier' ? plan : null
}

export function getSubscriptionPlanPrice(plan: unknown): number | null {
	const paidPlan = getPaidSubscriptionPlan(plan)
	return paidPlan ? SUBSCRIPTION_PLAN_PRICES[paidPlan] : null
}

export function getSubscriptionErrorMessage(error: unknown): string {
	const message = getErrorMessage(error)
	if (/could not find the table ['"]?public\.subscriptions|subscriptions.*schema cache/i.test(message)) {
		return 'Subscription setup is incomplete. Run 20261028000200_mpesa_subscriptions.sql in the Supabase SQL Editor, then refresh this page.'
	}
	return message
}