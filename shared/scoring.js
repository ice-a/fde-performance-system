const DEFAULT_RULES = Object.freeze([
  Object.freeze({ min_rate: 0.7, max_rate: null, coefficient: 1.2, label: '超额 70% 及以上' }),
  Object.freeze({ min_rate: 0.5, max_rate: 0.7, coefficient: 1.1, label: '超额 50%–70%' }),
  Object.freeze({ min_rate: 0.3, max_rate: 0.5, coefficient: 1.05, label: '超额 30%–50%' }),
  Object.freeze({ min_rate: 0, max_rate: 0.3, coefficient: 1, label: '完成目标至超额 30%' }),
  Object.freeze({ min_rate: -0.2, max_rate: 0, coefficient: 0.95, label: '缺口 20% 以内' }),
  Object.freeze({ min_rate: -0.4, max_rate: -0.2, coefficient: 0.9, label: '缺口 20%–40%' }),
  Object.freeze({ min_rate: -0.5, max_rate: -0.4, coefficient: 0.8, label: '缺口 40%–50%' }),
  Object.freeze({ min_rate: -0.8, max_rate: -0.5, coefficient: 0.7, label: '缺口 50%–80%' }),
  Object.freeze({ min_rate: -1, max_rate: -0.8, coefficient: 0.6, label: '缺口 80%–100%' }),
  Object.freeze({ min_rate: null, max_rate: -1, coefficient: 0.5, label: '缺口 100% 以上' })
])

export const SCORING_POLICIES = Object.freeze({
  workload: Object.freeze({
    id: 'workload',
    name: '投入偏差系数',
    description: '以目标投入为基准，根据实际投入相对目标的偏差计算系数。',
    basis: 'target_hours',
    direction: 'higher_is_better',
    rules: DEFAULT_RULES
  })
})

export const DEFAULT_SCORING_POLICY = SCORING_POLICIES.workload

export function getScoringPolicy(policyId) {
  return SCORING_POLICIES[policyId] || DEFAULT_SCORING_POLICY
}

export function coefficientForRate(rate, policy = DEFAULT_SCORING_POLICY) {
  const normalizedRate = Number(rate) || 0
  const rules = policy?.rules || DEFAULT_RULES
  const rule = rules.find((item) => {
    const aboveMinimum = item.min_rate === null || item.min_rate === undefined || normalizedRate >= item.min_rate
    const belowMaximum = item.max_rate === null || item.max_rate === undefined || normalizedRate < item.max_rate
    return aboveMinimum && belowMaximum
  })
  return rule?.coefficient ?? DEFAULT_RULES[DEFAULT_RULES.length - 1].coefficient
}

export function scoreWorkload(targetHours, standardHours, followupHours, policy = DEFAULT_SCORING_POLICY) {
  const target = Number(targetHours) || 0
  const standard = Number(standardHours) || 0
  const followup = Number(followupHours) || 0
  const totalHours = standard + followup
  const excessRate = target > 0 ? (totalHours - target) / target : 0
  return {
    total_hours: totalHours,
    excess_rate: excessRate,
    coefficient: coefficientForRate(excessRate, policy)
  }
}
