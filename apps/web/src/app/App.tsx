import { AppShell } from '../components/layout/AppShell'
import { SystemPage } from '../features/system/SystemPage'

export function App() {
  return (
    <AppShell>
      <SystemPage />
    </AppShell>
  )
}
