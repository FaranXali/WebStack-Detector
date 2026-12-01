import { Outlet } from 'react-router-dom'
import { Rail } from './Rail'
import { StackMark } from './StackMark'
import { WorkspaceNav } from './WorkspaceNav'

/**
 * Application chrome: a rail on desktop, a compact bar on smaller screens, and a
 * single content column capped at a readable measure.
 */
export function AppShell() {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[220px_minmax(0,1fr)]">
      <a
        href="#main"
        className="focus:border-line-strong focus:bg-overlay focus:text-ink sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-sm focus:border focus:px-3 focus:py-2 focus:text-[12px]"
      >
        Skip to content
      </a>

      <Rail />

      <div className="flex min-h-dvh flex-col">
        <div className="border-line flex items-center justify-between gap-4 border-b px-5 py-3 lg:hidden">
          <div className="flex shrink-0 items-center gap-2">
            <StackMark className="text-accent size-4" />
            <span className="text-ink text-[13px] font-medium tracking-[-0.01em]">StackScan</span>
          </div>
          <WorkspaceNav variant="bar" />
        </div>

        <main
          id="main"
          className="mx-auto w-full max-w-[1080px] flex-1 px-5 py-8 sm:px-8 sm:py-10 lg:px-12 lg:py-14"
        >
          <Outlet />
        </main>
      </div>
    </div>
  )
}
