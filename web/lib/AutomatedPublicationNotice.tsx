'use client'

export default function AutomatedPublicationNotice({ publishedAt }: { publishedAt: string | null }) {
  if (!publishedAt) return null

  return (
    <p className="text-xs font-medium text-slate-500">
      Published — automated checks passed; not independently verified.
    </p>
  )
}
