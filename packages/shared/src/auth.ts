/**
 * Authentication contracts.
 *
 * The product stays usable without an account: a guest cookie still owns scans.
 * `configured` says whether the server has Google OAuth credentials, so the
 * client can hide a sign-in action that would only fail.
 */

export interface AuthUser {
  id: string
  email: string
  name: string | null
}

export interface SessionResponse {
  user: AuthUser | null
  /** False when Google OAuth environment variables are absent. */
  configured: boolean
}
