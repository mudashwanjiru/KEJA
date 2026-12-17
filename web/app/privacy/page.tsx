import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy",
  description: "How MTAA handles account, listing, inquiry, notification, and optional analytics information.",
};

export default function PrivacyPage() {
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
          Draft for operator and legal review. Add the registered operator, privacy contact, retention periods, and applicable legal details before production.
        </p>
        <h1 className="text-3xl font-black tracking-tight sm:text-4xl">Privacy notice</h1>
        <p className="mt-4 leading-7 text-slate-600">
          MTAA helps people discover homes, business spaces, and local services. This draft explains the information used by features currently in the app; the operator must confirm it against production practices before publishing as final.
        </p>

        <div className="mt-8 space-y-8">
          <section>
            <h2 className="text-xl font-bold">Information used</h2>
            <ul className="mt-3 list-disc space-y-2 pl-6 leading-7 text-slate-700">
              <li>Account details needed to sign in and manage listings.</li>
              <li>Listing details and uploaded photos or videos. Approved listing content is shown publicly.</li>
              <li>Inquiries, applications, and requests. Contact details are shared with the relevant listing owner or provider as described in the related flow.</li>
              <li>Saved homes, searches, and notification preferences. SMS or WhatsApp messages require verified contact details and user opt-in.</li>
              <li>Approximate device location is used only when a visitor chooses the nearby-search feature; location is not required to browse.</li>
            </ul>
          </section>
          <section>
            <h2 className="text-xl font-bold">Payments and service providers</h2>
            <p className="mt-3 leading-7 text-slate-700">
              Payment details are entered on the selected payment provider&apos;s hosted flow. MTAA verifies payment status with that provider. Do not send passwords, payment credentials, health records, or other sensitive information in listing inquiries or to the assistant.
            </p>
          </section>
          <section>
            <h2 className="text-xl font-bold">Optional analytics</h2>
            <p className="mt-3 leading-7 text-slate-700">
              If Google Analytics is configured, it remains off unless a visitor accepts analytics. The app sends page paths without search query strings and disables advertising signals. Google may process technical information under its own terms; the operator must review and describe that processing in the final notice.
            </p>
          </section>
          <section>
            <h2 className="text-xl font-bold">Storage, retention, and your choices</h2>
            <p className="mt-3 leading-7 text-slate-700">
              Account and marketplace records are stored in the services configured by the operator. Media uses private storage and approved media is delivered through temporary links. The operator must publish its retention periods, account deletion and privacy-request process, and any applicable legal basis before launch.
            </p>
            <p className="mt-3 rounded-lg bg-white p-4 text-sm text-slate-700">
              Privacy contact: the operator must add a monitored email address before this notice is finalized.
            </p>
          </section>
        </div>
        <p className="mt-10 text-sm text-slate-600">See also <Link href="/terms" className="font-semibold text-emerald-800 underline">Terms of use</Link>.</p>
      </article>
    </main>
  );
}
