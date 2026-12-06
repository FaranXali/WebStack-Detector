/**
 * Precision and recall measurement.
 *
 * The detector is a set classifier per scan: it either reports a technology or
 * it does not. That makes the standard confusion matrix meaningful:
 *
 * - true positive  — expected and detected
 * - false positive — detected but not expected
 * - false negative — expected but not detected
 *
 * Precision answers "when it reports something, how often is it right?" and
 * recall answers "of the technologies that are there, how many did it find?".
 * Both matter: a detector that reports everything has perfect recall and
 * useless precision, and one that reports nothing has the reverse.
 */

export interface AccuracyCase {
  name: string
  expected: readonly string[]
  actual: readonly string[]
}

export interface CaseOutcome {
  name: string
  expected: string[]
  actual: string[]
  truePositives: string[]
  falsePositives: string[]
  falseNegatives: string[]
}

export interface AccuracyReport {
  cases: number
  truePositives: number
  falsePositives: number
  falseNegatives: number
  precision: number
  recall: number
  f1: number
  exactMatches: number
  exactMatchRate: number
  outcomes: CaseOutcome[]
}

function uniqueSorted(values: readonly string[]): string[] {
  return [...new Set(values)].sort()
}

/** A ratio with a vacuous denominator is 1, not NaN. */
function ratio(numerator: number, denominator: number): number {
  return denominator === 0 ? 1 : numerator / denominator
}

export function evaluateAccuracy(cases: readonly AccuracyCase[]): AccuracyReport {
  const outcomes: CaseOutcome[] = cases.map((testCase) => {
    const expected = uniqueSorted(testCase.expected)
    const actual = uniqueSorted(testCase.actual)
    const expectedSet = new Set(expected)
    const actualSet = new Set(actual)

    return {
      name: testCase.name,
      expected,
      actual,
      truePositives: actual.filter((slug) => expectedSet.has(slug)),
      falsePositives: actual.filter((slug) => !expectedSet.has(slug)),
      falseNegatives: expected.filter((slug) => !actualSet.has(slug)),
    }
  })

  const truePositives = outcomes.reduce((sum, outcome) => sum + outcome.truePositives.length, 0)
  const falsePositives = outcomes.reduce((sum, outcome) => sum + outcome.falsePositives.length, 0)
  const falseNegatives = outcomes.reduce((sum, outcome) => sum + outcome.falseNegatives.length, 0)

  const precision = ratio(truePositives, truePositives + falsePositives)
  const recall = ratio(truePositives, truePositives + falseNegatives)
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall)
  const exactMatches = outcomes.filter(
    (outcome) => outcome.falsePositives.length === 0 && outcome.falseNegatives.length === 0,
  ).length

  return {
    cases: outcomes.length,
    truePositives,
    falsePositives,
    falseNegatives,
    precision,
    recall,
    f1,
    exactMatches,
    exactMatchRate: ratio(exactMatches, outcomes.length),
    outcomes,
  }
}

/** Human-readable one-line summary, used by the test output and docs. */
export function formatAccuracy(report: AccuracyReport): string {
  return [
    `${String(report.cases)} cases`,
    `precision ${(report.precision * 100).toFixed(1)}%`,
    `recall ${(report.recall * 100).toFixed(1)}%`,
    `F1 ${(report.f1 * 100).toFixed(1)}%`,
    `exact ${String(report.exactMatches)}/${String(report.cases)}`,
  ].join(' · ')
}
