import { describe, expect, it } from 'vitest'
import { formatEndpoint } from '../src/lib/urls'
import { describeDatabaseError } from '../src/services/database'

const endpoint = 'localhost:5432/stackscan'

describe('describeDatabaseError', () => {
  it('translates a structured unreachable-database cause', () => {
    // Shape produced by @prisma/adapter-pg for one class of connection failure.
    const prismaError = {
      name: 'PrismaClientKnownRequestError',
      message: '\nInvalid `prisma.$queryRaw()` invocation:\n\n\n',
      meta: {
        driverAdapterError: {
          name: 'DriverAdapterError',
          cause: { kind: 'DatabaseNotReachable', host: '127.0.0.1', port: 5432 },
        },
      },
    }

    expect(describeDatabaseError(prismaError, endpoint)).toBe(
      "Can't reach database server at 127.0.0.1:5432",
    )
  })

  it('translates a connection-refused code when no structured cause is present', () => {
    // The same failure against `localhost` arrives with meta undefined and only
    // a code, which is why both paths are handled.
    const prismaError = {
      name: 'PrismaClientKnownRequestError',
      message: '\nInvalid `prisma.$queryRaw()` invocation:\n\n\n',
      code: 'ECONNREFUSED',
      meta: undefined,
    }

    expect(describeDatabaseError(prismaError, endpoint)).toBe(
      "Can't reach database server at localhost:5432/stackscan",
    )
  })

  it('keeps a genuine driver message and appends its code', () => {
    const error = {
      name: 'PrismaClientKnownRequestError',
      message: 'Relation "scans" does not exist',
      code: 'P2010',
    }

    expect(describeDatabaseError(error, endpoint)).toBe('Relation "scans" does not exist (P2010)')
  })

  it('never returns an empty string', () => {
    expect(describeDatabaseError({ message: '\n\n\n' }, endpoint)).toBe('Unknown error')
  })
})

describe('formatEndpoint', () => {
  it('removes credentials and query parameters', () => {
    expect(
      formatEndpoint('postgresql://stackscan:super-secret@localhost:5432/stackscan?schema=public'),
    ).toBe('localhost:5432/stackscan')
    expect(formatEndpoint('redis://:top-secret@cache.internal:6379/0')).toBe(
      'cache.internal:6379/0',
    )
  })

  it('does not throw on a malformed value', () => {
    expect(formatEndpoint('not a url')).toBe('the configured endpoint')
  })
})
