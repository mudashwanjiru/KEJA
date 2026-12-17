import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms",
  description: "Draft terms for using MTAA's property, business-space, and local-service marketplace.",
};

export default function TermsPage() {
  return (
    <main id="main-content" className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white px-5 py-4">
        <div className="mx-auto flex max-w-4xl items-center justify-between">
          <Link href="/" className="text-xl font-black text-emerald-950">MTAA</Link>
          <Link href="/" className="text-sm font-semibold text-emerald-800 hover:underline">Back to marketplace</Link>
        </div>
      </header>
      <article className="mx-auto max-w-4xl px-5 py-10 sm:py-16">
        <p className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-semibold text-amber-950">
          Draft for operator and legal review. Confirm the registered operator, jurisdiction, support contact, cancellation/refund rules, and dispute process before production.
        </p>
        <h1 className="text-3xl font-black tracking-tight sm:text-4xl">Terms of use</h1>
        <p className="mt-4 leading-7 text-slate-600">
          These draft terms summarize the current marketplace flows and need review and approval by MTAA&apos;s operator before they become binding terms.
        </p>

        <div className="mt-8 space-y-8">
          <section>
            <h2 className="text-xl font-bold">Marketplace information</h2>
            <p className="mt-3 leading-7 text-slate-700">
              Listings, prices, availability, service details, and user-submitted information are provided by their owners or providers. Verification and moderation are limited checks and do not guarantee identity, title, condition, safety, quality, availability, or outcomes. Confirm details directly before making a decision or payment.
            </p>
          </section>
          <section>
            <h2 className="text-xl font-bold">Accounts and submissions</h2>
            <p className="mt-3 leading-7 text-slate-700">
              Users must provide accurate information, protect their sign-in credentials, and only submit content they are authorized to share. Some publishing features require a confirmed account, an active subscription, and moderation approval. Do not post passwords, payment credentials, sensitive health information, or another person&apos;s private information.
            </p>
          </section>
          <section>
            <h2 className="text-xl font-bold">Payments and requests</h2>
            <p className="mt-3 leading-7 text-slate-700">
              Subscription charges are separate from rent, property sale prices, service fees, and booking arrangements. The app does not collect residential rent or short-stay booking payments. Payment terms, cancellation, refunds, and dispute handling must be confirmed by the operator and relevant payment provider before purchase.
            </p>
          </section>
          <section>
            <h2 className="text-xl font-bold">Safety and reports</h2>
            <p className="mt-3 leading-7 text-slate-700">
              Users should inspect properties and confirm provider credentials, terms, and safety directly. Report suspicious or inaccurate listings through the available reporting flow. Healthcare listings are not independently credential-verified by MTAA; check credentials with the relevant regulator.
            </p>
          </section>
          <section>
            <h2 className="text-xl font-bold">Operator details and contact</h2>
            <p className="mt-3 rounded-lg bg-white p-4 text-sm text-slate-700">
              The registered operator, applicable jurisdiction, support contact, refund/cancellation terms, and dispute process must be supplied and reviewed before these draft terms are finalized.
            </p>
          </section>
        </div>
        <p className="mt-10 text-sm text-slate-600">See also <Link href="/privacy" className="font-semibold text-emerald-800 underline">Privacy notice</Link>.</p>
      </article>
    </main>
  );
}
