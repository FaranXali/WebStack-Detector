import { AccountAction } from './AccountAction'
import { StackMark } from './StackMark'
import { WorkspaceNav } from './WorkspaceNav'

/**
 * Left rail. It carries the destinations, the build phase and the environment.
 * The mobile layout moves navigation into the compact bar in `AppShell`.
 */
export function Rail() {
  return (
    <aside className="border-line bg-sunken hidden border-r lg:flex lg:flex-col">
      <div className="flex items-center gap-2 px-5 pt-5 pb-6">
        <StackMark className="text-accent size-4" />
        <span className="text-ink text-[13px] font-medium tracking-[-0.01em]">StackScan</span>
      </div>

      <WorkspaceNav variant="rail" />

      <AccountAction />

      <div className="border-line border-t px-5 py-4">
        <p className="text-ink-faint text-[10px] font-medium tracking-[0.14em] uppercase">Build</p>
        <p className="text-ink-muted mt-1.5 font-mono text-[11px]">phase 9 · accounts</p>
        <p className="text-ink-faint mt-1 font-mono text-[11px]">local environment</p>
      </div>
    </aside>
  )
}
