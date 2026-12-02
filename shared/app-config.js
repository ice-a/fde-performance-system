export const DEPARTMENTS = Object.freeze([
  Object.freeze({ id: 'general', name: '通用部门' }),
  Object.freeze({ id: 'product', name: '产品与研发' }),
  Object.freeze({ id: 'sales', name: '销售与市场' }),
  Object.freeze({ id: 'service', name: '客户与交付' }),
  Object.freeze({ id: 'operations', name: '运营与供应链' }),
  Object.freeze({ id: 'quality', name: '质量与合规' }),
  Object.freeze({ id: 'support', name: '职能支持' })
])

export const STATUS_OPTIONS = Object.freeze([
  Object.freeze({ id: 'draft', label: '草稿' }),
  Object.freeze({ id: 'processing', label: '处理中' }),
  Object.freeze({ id: 'completed', label: '已完成' })
])

export const PROJECT_TYPE_OPTIONS = Object.freeze([
  Object.freeze({ id: 'monthly', label: '周期项目', description: '按月度或其他固定周期汇总' }),
  Object.freeze({ id: 'special', label: '专项项目', description: '围绕专项成果持续跟踪' }),
  Object.freeze({ id: 'temporary', label: '临时任务', description: '短期或一次性工作安排' })
])

export const NAV_ITEMS = Object.freeze([
  Object.freeze({ to: '/', label: '工作总览', mark: '01' }),
  Object.freeze({ to: '/projects', label: '业务台账', mark: '02' }),
  Object.freeze({ to: '/weekly', label: '周期记录', mark: '03' }),
  Object.freeze({ to: '/imports/weekly', label: '批量导入', mark: '04' }),
  Object.freeze({ to: '/reports', label: '汇总报表', mark: '05' }),
  Object.freeze({ to: '/employees', label: '成员档案', mark: '06' }),
  Object.freeze({ to: '/rules', label: '评分策略', mark: '07' }),
  Object.freeze({ to: '/archive', label: '周期档案', mark: '08' }),
  Object.freeze({ to: '/storage', label: '存储管理', mark: '09' })
])

export const APP_CONFIG = Object.freeze({
  title: '通用工作绩效台账',
  shortTitle: '工作绩效台账',
  subtitle: '面向多领域、多部门的工作量与绩效管理',
  documentSuffix: '通用工作绩效管理系统',
  seal: '绩',
  brandTagline: 'WORK PERFORMANCE LEDGER',
  defaultDepartmentId: 'general',
  defaultTemplateId: 'general_workload',
  defaultScoringPolicyId: 'workload'
})

export function getDepartmentName(departmentId) {
  return DEPARTMENTS.find((department) => department.id === departmentId)?.name || departmentId || '通用部门'
}

export function getStatusLabel(statusId) {
  return STATUS_OPTIONS.find((status) => status.id === statusId)?.label || statusId || '未知状态'
}

export function getProjectTypeLabel(typeId) {
  return PROJECT_TYPE_OPTIONS.find((type) => type.id === typeId)?.label || typeId || '未分类'
}

export default APP_CONFIG
