import type { FingerprintDefinition } from '../rule-schema'
import { BACKEND_RULES } from './backend'
import { BUILD_AND_RUNTIME_RULES } from './build-runtime'
import { CMS_AND_CSS_RULES } from './cms-css'
import { DATA_RULES } from './data'
import { FRONTEND_RULES } from './frontend'

/**
 * The initial fingerprint collection.
 *
 * Every technology in the blueprint's target list (§6) is covered, but coverage
 * is uneven on purpose: a technology is only detected through signals that
 * genuinely exist. Data stores and Webpack are GitHub-only because a website
 * cannot prove them.
 *
 * Every rule must have a fixture in `test/fingerprint/rule-fixtures.ts`; the
 * per-rule test fails if one is missing, so no rule ships untested.
 */
export const FINGERPRINT_RULES: FingerprintDefinition[] = [
  ...FRONTEND_RULES,
  ...CMS_AND_CSS_RULES,
  ...BACKEND_RULES,
  ...DATA_RULES,
  ...BUILD_AND_RUNTIME_RULES,
]
