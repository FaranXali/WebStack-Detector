import { StackMark } from './StackMark'

const NAV_ITEMS = [{ label: 'System', current: true }] as const

/**
 * Left rail. It contains only what exists: one destination, and two facts about
 * the build. Placeholder navigation for unbuilt pages would be invented UI.
 */
export function Rail() {
  return (
    <aside className="border-line bg-sunken hidden border-r lg:flex lg:flex-col">
      <div className="flex items-center gap-2 px-5 pt-5 pb-6">
        <StackMark className="text-accent size-4" />
        <span className="text-ink text-[13px] font-medium tracking-[-0.01em]">StackScan</span>
      </div>

      <nav aria-label="Workspace" className="px-3">
        <p className="text-ink-faint px-2.5 pb-2 text-[10px] font-medium tracking-[0.14em] uppercase">
          Workspace
        </p>
        <ul>
          {NAV_ITEMS.map((item) => (
            <li key={item.label}>
              <a
                href="/"
                aria-current={item.current ? 'page' : undefined}
                className="bg-raised text-ink hover:bg-overlay relative flex items-center rounded-sm px-2.5 py-1.5 text-[13px] transition-colors duration-150"
              >
                <span className="bg-accent absolute left-0 h-3.5 w-[2px] rounded-full" />
                {item.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="border-line mt-auto border-t px-5 py-4">
        <p className="text-ink-faint text-[10px] font-medium tracking-[0.14em] uppercase">Build</p>
        <p className="text-ink-muted mt-1.5 font-mono text-[11px]">phase 5 · repositories</p>
        <p className="text-ink-faint mt-1 font-mono text-[11px]">local environment</p>
      </div>
    </aside>
  )
}
