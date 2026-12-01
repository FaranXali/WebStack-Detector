import { Link } from 'react-router-dom'
import { PageHeader } from '../../components/layout/PageHeader'
import { useDocumentTitle } from '../../lib/use-document-title'

export function NotFoundPage() {
  useDocumentTitle('Page not found')

  return (
    <div>
      <PageHeader
        eyebrow="404"
        title="Page not found"
        description="This route does not exist. The scan list and the scan form are one click away."
      />

      <div className="mt-9 flex flex-wrap gap-3">
        <Link
          to="/"
          className="border-line text-ink-muted hover:border-line-strong hover:bg-raised hover:text-ink text-2xs rounded-sm border px-2.5 py-1.5 font-mono tracking-[0.08em] uppercase transition-colors duration-150"
        >
          Scan a target
        </Link>
        <Link
          to="/history"
          className="border-line text-ink-muted hover:border-line-strong hover:bg-raised hover:text-ink text-2xs rounded-sm border px-2.5 py-1.5 font-mono tracking-[0.08em] uppercase transition-colors duration-150"
        >
          Scan history
        </Link>
      </div>
    </div>
  )
}
