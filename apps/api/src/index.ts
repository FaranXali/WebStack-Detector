import 'dotenv/config'
import { ConfigError, loadConfig } from './config/env'
import { buildServer } from './server'

async function main(): Promise<void> {
  const config = loadConfig()
  const app = await buildServer({ config })

  let shuttingDown = false

  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return
    shuttingDown = true
    app.log.info({ signal }, 'Shutting down StackScan API')
    try {
      await app.close()
      process.exit(0)
    } catch (error) {
      app.log.error({ err: error }, 'Graceful shutdown failed')
      process.exit(1)
    }
  }

  process.on('SIGINT', () => {
    void shutdown('SIGINT')
  })
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM')
  })

  const address = await app.listen({ host: config.host, port: config.port })
  app.log.info({ address, environment: config.nodeEnv }, 'StackScan API listening')
}

void main().catch((error: unknown) => {
  if (error instanceof ConfigError) {
    // Configuration problems are the user's to fix, so print them without a
    // stack trace and exit non-zero.
    console.error(error.message)
    process.exit(1)
  }

  console.error('Failed to start StackScan API:', error)
  process.exit(1)
})
