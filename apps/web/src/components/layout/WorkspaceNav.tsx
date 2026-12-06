import { NavLink } from 'react-router-dom'
import { cn } from '../../lib/cn'

const NAV_ITEMS = [
  { label: 'Scan', to: '/', end: true },
  { label: 'History', to: '/history', end: false },
  { label: 'System', to: '/system', end: false },
  { label: 'Account', to: '/account', end: false },
] as const

/**
 * The three destinations that exist. There is no disabled placeholder: a
 * navigation item that leads nowhere is worse than no item.
 */
export function WorkspaceNav({ variant }: { variant: 'rail' | 'bar' }) {
  if (variant === 'bar') {
    return (
      <nav aria-label="Primary" className="flex items-center gap-4">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn(
                'text-[12px] transition-colors duration-150',
                isActive ? 'text-ink' : 'text-ink-muted hover:text-ink',
              )
            }
          >
            {item.label}
          </NavLink>
        ))}
      </nav>
    )
  }

  return (
    <nav aria-label="Workspace" className="px-3">
      <p className="text-ink-faint px-2.5 pb-2 text-[10px] font-medium tracking-[0.14em] uppercase">
        Workspace
      </p>
      <ul>
        {NAV_ITEMS.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  'relative flex items-center rounded-sm px-2.5 py-1.5 text-[13px] transition-colors duration-150',
                  isActive
                    ? 'bg-raised text-ink'
                    : 'text-ink-muted hover:bg-raised/60 hover:text-ink',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'bg-accent absolute left-0 h-3.5 w-[2px] rounded-full',
                      isActive ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                  {item.label}
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
