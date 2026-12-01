import 'dotenv/config'
import { ConfigError, loadConfig } from '../config/env'
import { startWorker } from './run'

async function main(): Promise<void> {
  const config = loadConfig()
  await startWorker(config)
}

void main().catch((error: unknown) => {
  if (error instanceof ConfigError) {
    // Configuration problems are the user's to fix; print every issue rather
    // than only the first.
    console.error(error.message)
  } else {
    console.error('StackScan worker failed to start:', error)
  }
  process.exit(1)
})
