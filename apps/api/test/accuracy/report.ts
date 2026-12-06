import { createDetectionEngine } from '../../src/fingerprint/engine.ts'
import { catalogueRules } from '../fingerprint/test-catalogue.ts'
import { ACCURACY_CORPUS } from './corpus.ts'
import { evaluateAccuracy, formatAccuracy } from './metrics.ts'

/**
 * Printable accuracy report: `npm run test:accuracy` from the repository root.
 *
 * The test suite enforces the same budget; this entry point exists so the
 * measured numbers and any mismatches can be read without a failing assertion.
 */

const PRECISION_FLOOR = 0.95
const RECALL_FLOOR = 0.95

const engine = createDetectionEngine(catalogueRules())
const report = evaluateAccuracy(
  ACCURACY_CORPUS.map((testCase) => ({
    name: testCase.name,
    expected: testCase.expected,
    actual: engine
      .detect(testCase.source, testCase.observations)
      .map((detection) => detection.technology.slug),
  })),
)

console.log(`Detection accuracy: ${formatAccuracy(report)}`)
console.log(
  `True positives ${String(report.truePositives)} · false positives ${String(
    report.falsePositives,
  )} · false negatives ${String(report.falseNegatives)}`,
)

const mismatches = report.outcomes.filter(
  (outcome) => outcome.falsePositives.length > 0 || outcome.falseNegatives.length > 0,
)

for (const outcome of mismatches) {
  console.log(`\n${outcome.name}`)
  if (outcome.falsePositives.length > 0) {
    console.log(`  false positives: ${outcome.falsePositives.join(', ')}`)
  }
  if (outcome.falseNegatives.length > 0) {
    console.log(`  false negatives: ${outcome.falseNegatives.join(', ')}`)
  }
}

if (report.precision < PRECISION_FLOOR || report.recall < RECALL_FLOOR) {
  console.error(
    `\nAccuracy below budget: precision >= ${String(PRECISION_FLOOR)}, recall >= ${String(
      RECALL_FLOOR,
    )}`,
  )
  process.exitCode = 1
}
