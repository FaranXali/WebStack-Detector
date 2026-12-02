import { describe, expect, it } from 'vitest'
import { buildDashboardUrl, buildScanUrl } from '../src/urls'

describe('web app handoff URLs', () => {
  it('opens the landing page with an encoded target and autostart marker', () => {
    expect(buildScanUrl('https://example.com/pricing?a=1&b=2')).toBe(
      'http://localhost:5173/?target=https%3A%2F%2Fexample.com%2Fpricing%3Fa%3D1%26b%3D2&autostart=1',
    )
  })

  it('opens the dashboard root', () => {
    expect(buildDashboardUrl()).toBe('http://localhost:5173/')
  })
})
