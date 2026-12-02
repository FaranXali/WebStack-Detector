/**
 * The only place the popup touches the Chrome API. Wrapping it keeps the
 * component testable with a small stub instead of a whole browser.
 */
export async function readActiveTabUrl(): Promise<string | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  return tab?.url
}

export async function openTab(url: string): Promise<void> {
  await chrome.tabs.create({ url })
}
