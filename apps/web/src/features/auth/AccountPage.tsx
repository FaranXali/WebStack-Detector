import { Link, useSearchParams } from 'react-router-dom'
import { PageHeader } from '../../components/layout/PageHeader'
import { Button } from '../../components/ui/Button'
import { DataRow } from '../../components/ui/DataRow'
import { Section } from '../../components/ui/Section'
import { googleSignInUrl } from '../../lib/api-client'
import { useDocumentTitle } from '../../lib/use-document-title'
import { useAuth } from './context'

const GOOGLE_BUTTON_CLASS =
  'border-accent/40 bg-accent/10 text-ink hover:bg-accent/15 inline-flex items-center rounded-sm border px-2.5 py-1.5 text-2xs font-mono tracking-[0.08em] uppercase transition-colors duration-150'

const AUTH_MESSAGES: Record<string, { tone: 'ok' | 'warn'; text: string }> = {
  ok: {
    tone: 'ok',
    text: 'Signed in. Scans made in this browser before signing in were moved into the account.',
  },
  denied: {
    tone: 'warn',
    text: 'Google sign-in was cancelled. Nothing changed; this browser is still using a guest session.',
  },
  error: {
    tone: 'warn',
    text: 'Google sign-in could not be completed. Try again, or keep scanning as a guest.',
  },
}

function AuthResult({ result }: { result: string }) {
  const message = AUTH_MESSAGES[result]
  if (message === undefined) return null

  const isError = message.tone === 'warn'

  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={
        isError
          ? 'border-down/35 bg-down/[0.05] mt-6 border px-4 py-3.5'
          : 'border-up/35 bg-up/[0.05] mt-6 border px-4 py-3.5'
      }
    >
      <p
        className={
          isError
            ? 'text-2xs text-down font-mono tracking-[0.12em] uppercase'
            : 'text-2xs text-up font-mono tracking-[0.12em] uppercase'
        }
      >
        {isError ? 'Sign-in interrupted' : 'Sign-in complete'}
      </p>
      <p className="text-ink-muted mt-2 text-[12px] leading-relaxed">{message.text}</p>
    </div>
  )
}

function SignOutButton() {
  const { signOut } = useAuth()

  return (
    <Button
      onClick={() => {
        void signOut().catch(() => {
          // The page still shows the server's view on the next load; a failed
          // sign-out is not worth a blocking dialog.
        })
      }}
    >
      Sign out
    </Button>
  )
}

export function AccountPage() {
  const { session, isLoading } = useAuth()
  const [params] = useSearchParams()
  const authResult = params.get('auth')

  useDocumentTitle('Account')

  if (isLoading) {
    return (
      <div>
        <PageHeader
          eyebrow="Account"
          title="Reading session"
          description="Checking whether this browser is signed in."
        />
        <p className="text-2xs text-ink-faint mt-6 font-mono" aria-busy="true">
          Contacting the API…
        </p>
      </div>
    )
  }

  const { user, configured } = session

  if (user !== null) {
    return (
      <div>
        <PageHeader
          eyebrow="Account"
          title={user.name ?? user.email}
          description="Signed in with Google. Scan history belongs to this account and follows you to another browser."
          actions={<SignOutButton />}
        />

        {authResult !== null ? <AuthResult result={authResult} /> : null}

        <Section title="Identity">
          <dl className="divide-line divide-y">
            <DataRow label="Name">{user.name ?? 'not provided'}</DataRow>
            <DataRow label="Email">{user.email}</DataRow>
            <DataRow label="Account id">{user.id}</DataRow>
          </dl>
        </Section>

        <Section title="History">
          <div className="py-3.5">
            <p className="text-ink-muted max-w-[68ch] text-[12px] leading-relaxed">
              Every scan made while signed in is stored against the account. Scans made as a guest
              in this browser are kept, and were claimed at sign-in.
            </p>
            <Link
              to="/history"
              className="border-line text-ink-muted hover:border-line-strong hover:bg-raised hover:text-ink text-2xs mt-3 inline-flex rounded-sm border px-2.5 py-1.5 font-mono tracking-[0.08em] uppercase transition-colors duration-150"
            >
              Open scan history
            </Link>
          </div>
        </Section>

        <Section title="Session">
          <dl className="divide-line divide-y">
            <DataRow label="Method">Google OAuth</DataRow>
            <DataRow label="Storage">server-side session</DataRow>
            <DataRow label="Cookie">stackscan_session · HttpOnly</DataRow>
          </dl>
        </Section>

        <p className="text-ink-faint mt-4 font-mono text-[11px]">
          Signing out deletes the session on the server, not just the cookie in this browser.
        </p>
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        eyebrow="Account"
        title="Guest session"
        description={
          configured
            ? 'Scanning works without an account. Sign in only when you want the history to follow you to another browser.'
            : 'Google sign-in is not configured on this server. Guest scanning and history in this browser still work.'
        }
        actions={
          configured ? (
            <a href={googleSignInUrl()} className={GOOGLE_BUTTON_CLASS}>
              Continue with Google
            </a>
          ) : undefined
        }
      />

      {authResult !== null ? <AuthResult result={authResult} /> : null}

      <Section title="Guest history">
        <div className="py-3.5">
          <p className="text-ink-muted max-w-[68ch] text-[12px] leading-relaxed">
            This browser owns its scans through an opaque guest cookie. Clearing cookies, using a
            private window or switching browsers starts a separate history. It is not tied to a
            person.
          </p>
        </div>
      </Section>

      <Section title="With an account">
        <ul className="text-ink-muted space-y-2.5 py-3.5 text-[12px] leading-relaxed">
          <li>Scan history is stored against your Google account instead of this browser.</li>
          <li>Scans already made in this browser are moved into the account at sign-in.</li>
          <li>Reports remain readable only by their owner; there are no public links.</li>
        </ul>
      </Section>

      <p className="text-ink-faint mt-4 font-mono text-[11px]">
        The API stores a SHA-256 hash of the session token, never the token itself.
      </p>
    </div>
  )
}
