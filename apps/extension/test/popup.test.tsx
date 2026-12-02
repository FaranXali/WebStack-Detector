import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Popup } from '../src/Popup'

function stubChrome(url: string | undefined) {
  const query = vi.fn(() => Promise.resolve(url === undefined ? [] : [{ url }]))
  const create = vi.fn(() => Promise.resolve({}))
  vi.stubGlobal('chrome', { tabs: { query, create } })
  return { query, create }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Popup', () => {
  it('shows the active page and starts its scan in the web app', async () => {
    const { create } = stubChrome('https://example.com/pricing')
    render(<Popup />)

    expect(
      await screen.findByRole('heading', { level: 1, name: 'example.com/pricing' }),
    ).toBeInTheDocument()
    expect(screen.getByText('https://example.com/pricing')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Scan this page' }))

    await waitFor(() => {
      expect(create).toHaveBeenCalledWith({
        url: 'http://localhost:5173/?target=https%3A%2F%2Fexample.com%2Fpricing&autostart=1',
      })
    })
  })

  it('opens the dashboard without a target', async () => {
    const { create } = stubChrome('https://example.com/')
    render(<Popup />)

    await screen.findByRole('button', { name: 'Open dashboard' })
    fireEvent.click(screen.getByRole('button', { name: 'Open dashboard' }))

    await waitFor(() => {
      expect(create).toHaveBeenCalledWith({ url: 'http://localhost:5173/' })
    })
  })

  it('explains a page the scanner cannot fetch', async () => {
    stubChrome('chrome://extensions/')
    render(<Popup />)

    expect(
      await screen.findByRole('heading', { level: 1, name: 'This page can’t be scanned.' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Chrome pages, extension pages and local files/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Scan this page' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open dashboard' })).toBeInTheDocument()
  })

  it('retries when the active tab cannot be read', async () => {
    const query = vi
      .fn()
      .mockRejectedValueOnce(new Error('No access to the active tab'))
      .mockResolvedValueOnce([{ url: 'https://example.com/' }])
    const create = vi.fn(() => Promise.resolve({}))
    vi.stubGlobal('chrome', { tabs: { query, create } })

    render(<Popup />)

    expect(await screen.findByRole('alert')).toHaveTextContent('No access to the active tab')
    expect(
      screen.getByRole('heading', { level: 1, name: 'The active tab could not be read.' }),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(
      await screen.findByRole('heading', { level: 1, name: 'example.com' }),
    ).toBeInTheDocument()
    expect(query).toHaveBeenCalledTimes(2)
  })

  it('treats a browser tab without a URL as unscannable', async () => {
    stubChrome(undefined)
    render(<Popup />)

    expect(
      await screen.findByRole('heading', { level: 1, name: 'This page can’t be scanned.' }),
    ).toBeInTheDocument()
    expect(screen.getByText('The active tab did not expose a URL.')).toBeInTheDocument()
  })
})
