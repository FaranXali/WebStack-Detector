import { FINGERPRINT_RULES } from '../../src/fingerprint/catalogue/index.ts'
import {
  parseFingerprintRule,
  resolveRule,
  type FingerprintRule,
} from '../../src/fingerprint/rule-schema.ts'

/**
 * Builds the real catalogue with synthetic identities. Unit tests must not need
 * a database, so technology and rule ids are derived from the slugs.
 */
export function catalogueRules(): FingerprintRule[] {
  return FINGERPRINT_RULES.map((definition, index) => {
    const technology = {
      id: `tech:${definition.technologySlug}`,
      slug: definition.technologySlug,
      name: definition.technologySlug,
    }

    return resolveRule(parseFingerprintRule(definition.rule), {
      id: `rule:${definition.technologySlug}:${String(index)}`,
      technology,
    })
  })
}
