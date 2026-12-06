import { Link } from 'react-router-dom'
import { useAuth } from '../../features/auth/context'

/**
 * The account row at the bottom of the rail. It states the current ownership
 * model in one line instead of hiding it behind a menu.
 */
export function AccountAction() {
  const { session, isLoading } = useAuth()

  return (
    <div className="border-line mt-auto border-t px-5 py-4">
      <p className="text-ink-faint text-[10px] font-medium tracking-[0.14em] uppercase">Account</p>

      {isLoading ? (
        <p className="text-ink-faint mt-1.5 font-mono text-[11px]">checking session…</p>
      ) : (
        <Link to="/account" className="group mt-1.5 block">
          <span className="text-ink-muted group-hover:text-ink block truncate text-[12px] transition-colors duration-150">
            {session.user?.email ?? 'Guest session'}
          </span>
          <span className="text-ink-faint mt-0.5 block font-mono text-[10px]">
            {session.user !== null
              ? 'signed in · history synced'
              : session.configured
                ? 'sign-in available'
                : 'local history only'}
          </span>
        </Link>
      )}
    </div>
  )
}
