import { DEFAULT_SCORING_POLICY } from './scoring.js'

const METRIC_KEYS = new Set([
  'output_value',
  'output_seconds',
  'output_items',
  'standard_hours',
  'coefficient'
])

function metric(key, label, unit, higherIsBetter = true) {
  return {
    key,
    label,
    unit,
    higher_is_better: higherIsBetter,
    target_source: key === 'output_value' || key === 'output_items' ? 'target_output' : key === 'standard_hours' ? 'target_hours' : null,
    value_source: key
  }
}

export const INDUSTRY_TEMPLATES = Object.freeze([
  Object.freeze({
    id: 'general_workload',
    name: '通用工时',
    industry: 'general',
    description: '适用于通用岗位，以标准投入和产出量衡量工作负荷与完成情况。',
    scoring_policy_id: DEFAULT_SCORING_POLICY.id,
    metric_definitions: Object.freeze([
      metric('output_value', '产出量', '项'),
      metric('standard_hours', '标准工时', '小时')
    ])
  }),
  Object.freeze({
    id: 'project_delivery',
    name: '项目交付',
    industry: 'project',
    description: '适用于项目制工作，关注交付数量、标准投入与产出效率。',
    scoring_policy_id: DEFAULT_SCORING_POLICY.id,
    metric_definitions: Object.freeze([
      metric('output_value', '交付量', '项'),
      metric('output_items', '完成项数', '项'),
      metric('standard_hours', '标准工时', '小时')
    ])
  }),
  Object.freeze({
    id: 'sales_performance',
    name: '销售业绩',
    industry: 'sales',
    description: '适用于销售岗位，以销售产出和标准投入评估业绩。',
    scoring_policy_id: DEFAULT_SCORING_POLICY.id,
    metric_definitions: Object.freeze([
      metric('output_value', '销售额', '元'),
      metric('output_items', '成交单数', '笔'),
      metric('standard_hours', '标准工时', '小时')
    ])
  }),
  Object.freeze({
    id: 'customer_service',
    name: '客户服务',
    industry: 'service',
    description: '适用于客服岗位，关注服务完成量与响应投入。',
    scoring_policy_id: DEFAULT_SCORING_POLICY.id,
    metric_definitions: Object.freeze([
      metric('output_items', '服务单数', '单'),
      metric('output_value', '服务量', '次'),
      metric('standard_hours', '标准工时', '小时')
    ])
  }),
  Object.freeze({
    id: 'manufacturing_output',
    name: '生产运营',
    industry: 'manufacturing',
    description: '适用于生产运营岗位，以生产数量和标准投入评估产出。',
    scoring_policy_id: DEFAULT_SCORING_POLICY.id,
    metric_definitions: Object.freeze([
      metric('output_items', '生产数量', '件'),
      metric('output_value', '产出量', '件'),
      metric('standard_hours', '标准工时', '小时')
    ])
  }),
  Object.freeze({
    id: 'quality_compliance',
    name: '质量合规',
    industry: 'quality',
    description: '适用于质量管理岗位，关注合格数量、产出量与标准投入。',
    scoring_policy_id: DEFAULT_SCORING_POLICY.id,
    metric_definitions: Object.freeze([
      metric('output_items', '合格数量', '件'),
      metric('output_value', '检查产出', '件'),
      metric('standard_hours', '标准工时', '小时')
    ])
  }),
  Object.freeze({
    id: 'detail_task',
    name: 'Detail 任务',
    industry: 'general',
    description: '历史 task-centric 项目的兼容模板。',
    scoring_policy_id: DEFAULT_SCORING_POLICY.id,
    metric_definitions: Object.freeze([
      metric('output_value', '产出量', '秒'),
      metric('standard_hours', '标准工时', '小时'),
      metric('coefficient', '绩效系数', '')
    ])
  })
])

export const DEFAULT_INDUSTRY_TEMPLATE = INDUSTRY_TEMPLATES.find((template) => template.id === 'general_workload')
export const DETAIL_TASK_TEMPLATE = INDUSTRY_TEMPLATES.find((template) => template.id === 'detail_task')

export function getIndustryTemplate(templateId) {
  return INDUSTRY_TEMPLATES.find((template) => template.id === templateId) || null
}

export function isMetricKey(key) {
  return METRIC_KEYS.has(key)
}
