/** Milliseconds elapsed since a `performance.now()` timestamp, rounded for reporting. */
export function elapsedMs(startedAt: number): number {
  return Math.max(0, Math.round(performance.now() - startedAt))
}

/**
 * Race an operation against a deadline.
 *
 * Probes must never hang the readiness endpoint, and a hanging TCP connect is
 * exactly how that happens. The timer is always cleared so a slow-but-successful
 * probe cannot leak a handle.
 */
export async function withTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined

  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs} ms`))
    }, timeoutMs)
  })

  try {
    return await Promise.race([operation, timeout])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}
