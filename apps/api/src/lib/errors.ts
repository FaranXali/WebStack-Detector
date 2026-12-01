/**
 * Error messages are shown to the person debugging the environment, so they are
 * surfaced (not swallowed) — but bounded, because a driver can produce very long
 * strings and the payload ends up in an HTTP response.
 */
const MAX_ERROR_LENGTH = 300

function readRawMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error

  // Some libraries throw plain objects with a message field; treat them the same
  // way rather than reporting "Unknown error" for a message we do have.
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message: unknown = error.message
    if (typeof message === 'string') return message
  }

  return ''
}

export function toErrorMessage(error: unknown): string {
  // Driver messages are frequently multi-line; collapse the whitespace so a
  // single-line UI element can display the whole message.
  const normalized = readRawMessage(error).replace(/\s+/g, ' ').trim()

  if (normalized.length === 0) return 'Unknown error'
  if (normalized.length <= MAX_ERROR_LENGTH) return normalized
  return `${normalized.slice(0, MAX_ERROR_LENGTH - 1)}…`
}

/**
 * An error whose code and message are safe to return to the client.
 *
 * Generic failures stay behind the error handler's 5xx message suppression;
 * domain errors such as "this URL resolves to a private address" are specific,
 * actionable and contain nothing internal.
 */
export class AppError extends Error {
  readonly code: string
  readonly statusCode: number

  constructor(code: string, message: string, statusCode: number) {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.statusCode = statusCode
  }
}

/**
 * A failure that retrying cannot fix: an invalid URL, a missing repository, a
 * rate limit whose reset window outlasts the retry budget.
 *
 * Kept independent of BullMQ so the processor can be tested without a queue;
 * the worker adapter maps this to BullMQ's `UnrecoverableError`.
 */
export class PermanentScanError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'PermanentScanError'
    this.code = code
  }
}
