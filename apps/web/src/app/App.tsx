import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from '../components/layout/AppShell'
import { AccountPage } from '../features/auth/AccountPage'
import { AuthProvider } from '../features/auth/AuthProvider'
import { HomePage } from '../features/home/HomePage'
import { NotFoundPage } from '../features/not-found/NotFoundPage'
import { HistoryPage } from '../features/scans/HistoryPage'
import { ScanReportPage } from '../features/scans/ScanReportPage'
import { SystemPage } from '../features/system/SystemPage'

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<HomePage />} />
            <Route path="history" element={<HistoryPage />} />
            <Route path="scans/:id" element={<ScanReportPage />} />
            <Route path="account" element={<AccountPage />} />
            <Route path="system" element={<SystemPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
