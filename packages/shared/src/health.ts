/** Outcome of probing a single infrastructure dependency. */
export type ProbeStatus = 'up' | 'down'

export interface ProbeResult {
  status: ProbeStatus
  /** Round-trip time of the probe in milliseconds. */
  latencyMs: number
  /** The operation that was actually executed, e.g. "SELECT 1". Never invented. */
  detail: string
  /** The real failure message when the probe failed, so the UI can explain it. */
  error: string | null
}

export interface DependencySnapshot {
  database: ProbeResult
  redis: ProbeResult
}

export type ReadinessStatus = 'ok' | 'degraded'

/**
 * Liveness: the process is running and able to serve HTTP. Deliberately free of
 * dependency checks, so a database blip never causes a restart.
 */
export interface LivenessResponse {
  status: 'ok'
  service: string
  version: string
  uptimeSeconds: number
  timestamp: string
}

/**
 * Readiness: the process can do useful work. Returned with HTTP 503 when any
 * dependency is down, while the body still describes exactly what failed.
 */
export interface ReadinessResponse {
  status: ReadinessStatus
  checkedAt: string
  dependencies: DependencySnapshot
}

export interface ServiceInfo {
  name: string
  version: string
  environment: 'development' | 'test' | 'production'
  nodeVersion: string
  startedAt: string
  uptimeSeconds: number
}

/** Payload for the System screen: real runtime facts plus live dependency state. */
export interface SystemOverview {
  service: ServiceInfo
  dependencies: DependencySnapshot
}

/** Uniform error envelope returned by the API. */
export interface ApiErrorBody {
  error: {
    code: string
    message: string
    requestId: string
  }
}
