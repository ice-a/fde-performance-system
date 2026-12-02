import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_INDUSTRY_TEMPLATE,
  DETAIL_TASK_TEMPLATE,
  INDUSTRY_TEMPLATES,
  getIndustryTemplate,
  isMetricKey
} from '../shared/industry-templates.js'
import { getScoringPolicy, scoreWorkload } from '../shared/scoring.js'

const serverDir = dirname(fileURLToPath(import.meta.url))
export const DATA_ROOT = resolve(process.env.DATA_DIR || resolve(serverDir, '..', 'data'))
export const MONTHLY_ROOT = join(DATA_ROOT, 'monthly')
export const BACKUP_ROOT = join(DATA_ROOT, 'backups')
const MANIFEST_PATH = join(DATA_ROOT, 'manifest.json')
const EMPLOYEES_PATH = join(DATA_ROOT, 'employees.json')
const SCHEMA_VERSION = 6
const VALID_STATUSES = new Set(['draft', 'processing', 'completed'])
const VALID_PROJECT_TYPES = new Set(['monthly', 'special', 'temporary'])

export class RepositoryError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function fail(status, message) {
  throw new RepositoryError(status, message)
}

function text(value) {
  return value === null || value === undefined ? '' : String(value).trim()
}

function number(value, fallback = 0) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function compareNames(left, right) {
  if (left === right) return 0
  return left < right ? -1 : 1
}

function archiveKey(year, month) {
  return `${Number(year)}-${String(Number(month)).padStart(2, '0')}`
}

function atomicJson(filePath, value) {
  mkdirSync(dirname(filePath), { recursive: true })
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`
  try {
    writeFileSync(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
    renameSync(temporaryPath, filePath)
  } catch (error) {
    rmSync(temporaryPath, { force: true })
    throw error
  }
}

function readJson(filePath, label) {
  if (!existsSync(filePath)) fail(500, `${label}不存在：${filePath}`)
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch (error) {
    fail(500, `${label}损坏，无法解析 JSON：${error.message}`)
  }
}

function emptyManifest() {
  const now = new Date().toISOString()
  return {
    schema_version: SCHEMA_VERSION,
    storage: 'json',
    created_at: now,
    updated_at: now,
    counts: { projects: 0, legacy_monthly_projects: 0, employees: 0, months: 0, results: 0, tasks: 0, weekly_entries: 0 },
    last_backup_at: null
  }
}

function normalizeResult(result, project, member) {
  const targetHours = number(result?.target_hours ?? member?.target_hours)
  const targetOutput = number(result?.target_output ?? member?.target_output)
  const outputUnit = text(result?.output_unit ?? member?.output_unit)
  const standardHours = number(result?.standard_hours)
  const baseStandardHours = number(result?.base_standard_hours, standardHours)
  const weeklyStandardHours = number(result?.weekly_standard_hours)
  const followupHours = number(result?.followup_hours)
  const totalHours = number(result?.total_hours, standardHours + followupHours)
  const excessRate = number(result?.excess_rate, targetHours > 0 ? (totalHours - targetHours) / targetHours : 0)
  return {
    id: Number(result?.id || 0),
    project_id: Number(project.id),
    employee_id: Number(member.employee_id),
    employee_name: member.name,
    target_hours: targetHours,
    target_output: targetOutput,
    output_unit: outputUnit,
    output_value: number(result?.output_value),
    output_seconds: number(result?.output_seconds),
    output_items: number(result?.output_items),
    standard_hours: standardHours,
    base_standard_hours: baseStandardHours,
    weekly_standard_hours: weeklyStandardHours,
    followup_count: number(result?.followup_count),
    followup_hours: followupHours,
    total_hours: totalHours,
    excess_rate: excessRate,
    coefficient: number(result?.coefficient, 1),
    notes: text(result?.notes)
  }
}

function normalizeTemplate(project) {
  const templateId = text(project.template_id) || DETAIL_TASK_TEMPLATE.id
  const template = getIndustryTemplate(templateId) || DETAIL_TASK_TEMPLATE
  const metricDefinitions = Array.isArray(project.metric_definitions) && project.metric_definitions.length
    ? project.metric_definitions.map((metric) => ({
      key: text(metric?.key),
      label: text(metric?.label),
      unit: text(metric?.unit),
      higher_is_better: metric?.higher_is_better !== false
    }))
    : template.metric_definitions.map((metric) => ({ ...metric }))
  return {
    template_id: template.id,
    template_name: template.name,
    industry: template.industry,
    scoring_policy_id: text(project.scoring_policy_id) || template.scoring_policy_id || 'workload',
    metric_definitions: metricDefinitions
  }
}

function normalizeProject(project, period) {
  const year = Number(project.year ?? period?.year)
  const month = Number(project.month ?? period?.month)
  const members = Array.isArray(project.employees) ? project.employees : []
  const employees = members.map((member) => {
    const employeeId = Number(member.employee_id ?? member.id)
    const name = text(member.name)
    const result = member.result ? normalizeResult(member.result, { id: project.id, year, month }, {
      employee_id: employeeId,
      name,
      target_hours: member.target_hours,
      target_output: member.target_output,
      output_unit: member.output_unit
    }) : null
    return {
      employee_id: employeeId,
      id: employeeId,
      name,
      department_id: text(member.department_id) || text(project.department_id) || 'general',
      active: Number(member.active ?? 1),
      target_hours: number(member.target_hours),
      target_output: number(member.target_output),
      output_unit: text(member.output_unit),
      result
    }
  })
  const tasks = (Array.isArray(project.tasks) ? project.tasks : []).map((task) => ({
    id: Number(task.id),
    project_id: Number(project.id),
    employee_id: Number(task.employee_id),
    name: text(task.name || task.employee_name),
    employee_name: text(task.name || task.employee_name),
    task_name: text(task.task_name),
    weeks: Array.isArray(task.weeks) ? task.weeks.map((value) => number(value)) : [],
    unit_seconds: number(task.unit_seconds),
    difficulty: number(task.difficulty, 1),
    output_seconds: number(task.output_seconds),
    standard_hours: number(task.standard_hours),
    notes: text(task.notes),
    created_at: task.created_at || null,
    updated_at: task.updated_at || null
  }))
  const weeklyEntries = (Array.isArray(project.weekly_entries) ? project.weekly_entries : []).map((entry) => ({
    id: Number(entry.id),
    project_id: Number(project.id),
    employee_id: Number(entry.employee_id),
    name: text(entry.name || entry.employee_name),
    employee_name: text(entry.name || entry.employee_name),
    week_start: text(entry.week_start),
    week_end: text(entry.week_end),
    task_name: text(entry.task_name),
    output_value: number(entry.output_value),
    unit_seconds: number(entry.unit_seconds),
    standard_hours: number(entry.standard_hours),
    notes: text(entry.notes),
    source_file: entry.source_file || null,
    source_key: entry.source_key || null,
    created_at: entry.created_at || null,
    updated_at: entry.updated_at || null
  }))
  const source = project.source && typeof project.source === 'object' ? project.source : {
    origin: 'json',
    legacy_summary_file: project.source_file || null,
    legacy_detail_file: project.source_files?.detail_file || null,
    legacy_detail_content: project.detail_content || null
  }
  const taskName = text(project.task_name ?? project.name)
  return {
    id: Number(project.id),
    name: text(project.name),
    task_name: taskName,
    year,
    month,
    period_start: project.period_start ?? project.period?.start ?? null,
    period_end: project.period_end ?? project.period?.end ?? null,
    status: VALID_STATUSES.has(project.status) ? project.status : 'draft',
    project_type: VALID_PROJECT_TYPES.has(project.project_type) ? project.project_type : 'monthly',
    department_id: text(project.department_id) || 'general',
    description: text(project.description),
    ...normalizeTemplate(project),
    source,
    created_at: project.created_at || null,
    updated_at: project.updated_at || null,
    employees,
    tasks,
    weekly_entries: weeklyEntries,
    totals: project.totals || {}
  }
}

function resultRows(project) {
  return project.employees.map((member) => member.result).filter(Boolean)
}

function resultTotals(rows) {
  const totals = {
    employee_count: rows.length,
    target_hours: 0,
    output_value: 0,
    output_seconds: 0,
    output_items: 0,
    standard_hours: 0,
    base_standard_hours: 0,
    weekly_standard_hours: 0,
    followup_count: 0,
    followup_hours: 0,
    total_hours: 0,
    weighted_coefficient: 0
  }
  let weightedHours = 0
  for (const row of rows) {
    totals.target_hours += row.target_hours
    totals.output_value += row.output_value
    totals.output_seconds += row.output_seconds
    totals.output_items += row.output_items
    totals.standard_hours += row.standard_hours
    totals.base_standard_hours += row.base_standard_hours
    totals.weekly_standard_hours += row.weekly_standard_hours
    totals.followup_count += row.followup_count
    totals.followup_hours += row.followup_hours
    totals.total_hours += row.total_hours
    weightedHours += row.total_hours
    totals.weighted_coefficient += row.coefficient * row.total_hours
  }
  totals.weighted_coefficient = weightedHours ? totals.weighted_coefficient / weightedHours : 0
  return totals
}

function monthlyTotals(projects) {
  const totals = {
    project_count: projects.length,
    employee_count: 0,
    target_hours: 0,
    output_value: 0,
    output_seconds: 0,
    output_items: 0,
    standard_hours: 0,
    base_standard_hours: 0,
    weekly_standard_hours: 0,
    followup_count: 0,
    followup_hours: 0,
    total_hours: 0,
    weighted_coefficient: 0,
    task_count: 0,
    weekly_entry_count: 0
  }
  let weightedHours = 0
  for (const project of projects) {
    const projectTotals = project.totals?.employee_count !== undefined
      ? project.totals
      : resultTotals(resultRows(project))
    totals.employee_count += number(projectTotals.employee_count)
    totals.target_hours += number(projectTotals.target_hours)
    totals.output_value += number(projectTotals.output_value)
    totals.output_seconds += number(projectTotals.output_seconds)
    totals.output_items += number(projectTotals.output_items)
    totals.standard_hours += number(projectTotals.standard_hours)
    totals.base_standard_hours += number(projectTotals.base_standard_hours)
    totals.weekly_standard_hours += number(projectTotals.weekly_standard_hours)
    totals.followup_count += number(projectTotals.followup_count)
    totals.followup_hours += number(projectTotals.followup_hours)
    totals.total_hours += number(projectTotals.total_hours)
    totals.weighted_coefficient += number(projectTotals.weighted_coefficient) * number(projectTotals.total_hours)
    weightedHours += number(projectTotals.total_hours)
    totals.task_count += project.tasks.length
    totals.weekly_entry_count += project.weekly_entries.length
  }
  totals.weighted_coefficient = weightedHours ? totals.weighted_coefficient / weightedHours : 0
  return totals
}

function canonicalProject(project) {
  return {
    ...project,
    name: project.task_name,
    task_name: project.task_name,
    employees: project.employees.map((member) => ({
      employee_id: member.employee_id,
      name: member.name,
      department_id: member.department_id || 'general',
      target_hours: member.target_hours,
      target_output: member.target_output,
      output_unit: member.output_unit,
      result: member.result
    })),
    tasks: project.tasks.map((task) => ({
      id: task.id,
      employee_id: task.employee_id,
      name: task.name,
      task_name: task.task_name,
      weeks: task.weeks,
      unit_seconds: task.unit_seconds,
      difficulty: task.difficulty,
      output_seconds: task.output_seconds,
      standard_hours: task.standard_hours,
      notes: task.notes,
      created_at: task.created_at,
      updated_at: task.updated_at
    })),
    weekly_entries: project.weekly_entries.map((entry) => ({
      id: entry.id,
      project_id: entry.project_id,
      employee_id: entry.employee_id,
      name: entry.name,
      employee_name: entry.employee_name,
      week_start: entry.week_start,
      week_end: entry.week_end,
      task_name: entry.task_name,
      output_value: entry.output_value,
      unit_seconds: entry.unit_seconds,
      standard_hours: entry.standard_hours,
      notes: entry.notes,
      source_file: entry.source_file,
      source_key: entry.source_key,
      created_at: entry.created_at,
      updated_at: entry.updated_at
    })),
    totals: {
      ...resultTotals(resultRows(project)),
      task_count: project.tasks.length,
      weekly_entry_count: project.weekly_entries.length
    }
  }
}

function loadState() {
  const manifest = existsSync(MANIFEST_PATH) ? readJson(MANIFEST_PATH, 'manifest.json') : emptyManifest()
  const employeeDocument = existsSync(EMPLOYEES_PATH) ? readJson(EMPLOYEES_PATH, 'employees.json') : { schema_version: 2, employees: [] }
  const employees = (employeeDocument.employees || []).map((employee) => ({
    id: Number(employee.id),
    name: text(employee.name),
    department_id: text(employee.department_id) || 'general',
    active: Number(employee.active ?? 1)
  }))
  const months = []
  if (existsSync(MONTHLY_ROOT)) {
    for (const name of readdirSync(MONTHLY_ROOT).filter((entry) => /^\d{4}-\d{2}\.json$/.test(entry)).sort()) {
      const document = readJson(join(MONTHLY_ROOT, name), `月度档案 ${name}`)
      const projects = (document.projects || []).map((project) => normalizeProject(project, document.period))
      months.push({
        key: document.period?.key || name.slice(0, 7),
        document,
        projects,
        legacy_monthly_summary: document.legacy_monthly_summary || null
      })
    }
  }
  return { manifest, employees, months, reservedIds: { project: 0, result: 0, task: 0, weekly: 0, employee: 0 } }
}

function stateProjects(state) {
  return state.months.flatMap((month) => month.projects)
}

function findProjectLocation(state, projectId) {
  for (const month of state.months) {
    const index = month.projects.findIndex((project) => project.id === Number(projectId))
    if (index >= 0) return { month, index }
  }
  return null
}

function getProjectState(state, projectId) {
  const location = findProjectLocation(state, projectId)
  if (!location) fail(404, '项目不存在')
  return { project: location.month.projects[location.index], location }
}

function maxId(items, selector) {
  return items.reduce((maximum, item) => Math.max(maximum, Number(selector(item) || 0)), 0)
}

function nextId(state) {
  const projects = stateProjects(state)
  const reserved = state.reservedIds || (state.reservedIds = { project: 0, result: 0, task: 0, weekly: 0, employee: 0 })
  const allocate = (kind, currentMaximum) => {
    const id = Math.max(currentMaximum, reserved[kind]) + 1
    reserved[kind] = id
    return id
  }
  return {
    project: allocate('project', maxId(projects, (project) => project.id)),
    result: allocate('result', maxId(projects.flatMap(resultRows), (result) => result.id)),
    task: allocate('task', maxId(projects.flatMap((project) => project.tasks), (task) => task.id)),
    weekly: allocate('weekly', maxId(projects.flatMap((project) => project.weekly_entries), (entry) => entry.id)),
    employee: allocate('employee', maxId(state.employees, (employee) => employee.id))
  }
}

function refreshTotals(project) {
  project.totals = {
    ...resultTotals(resultRows(project)),
    task_count: project.tasks.length,
    weekly_entry_count: project.weekly_entries.length
  }
  return project
}

function writeMonth(state, month, projects) {
  const canonicalProjects = projects.map(canonicalProject)
  const document = {
    schema_version: SCHEMA_VERSION,
    period: {
      year: Number(canonicalProjects[0]?.year ?? month.document?.period?.year ?? month.key.slice(0, 4)),
      month: Number(canonicalProjects[0]?.month ?? month.document?.period?.month ?? month.key.slice(5, 7)),
      key: month.key
    },
    generated_at: new Date().toISOString(),
    legacy_monthly_summary: month.legacy_monthly_summary ?? month.document?.legacy_monthly_summary ?? null,
    projects: canonicalProjects,
    totals: {
      ...(month.legacy_monthly_summary?.totals || monthlyTotals(canonicalProjects)),
      task_count: canonicalProjects.reduce((sum, project) => sum + project.tasks.length, 0),
      weekly_entry_count: canonicalProjects.reduce((sum, project) => sum + project.weekly_entries.length, 0),
      template_ids: [...new Set(canonicalProjects.map((project) => project.template_id))],
      template_names: [...new Set(canonicalProjects.map((project) => project.template_name))]
    }
  }
  const filePath = join(MONTHLY_ROOT, `${month.key}.json`)
  const legacySummary = month.legacy_monthly_summary ?? month.document?.legacy_monthly_summary ?? null
  if (!canonicalProjects.length && !legacySummary) {
    rmSync(filePath, { force: true })
    state.months = state.months.filter((entry) => entry.key !== month.key)
    return null
  }
  atomicJson(filePath, document)
  month.document = document
  month.projects = canonicalProjects.map((project) => normalizeProject(project, document.period))
  return document
}

function writeEmployees(state) {
  atomicJson(EMPLOYEES_PATH, {
    schema_version: 2,
    updated_at: new Date().toISOString(),
    employees: state.employees
  })
}

function writeManifest(state) {
  const projects = stateProjects(state)
  const now = new Date().toISOString()
  const manifest = {
    ...state.manifest,
    schema_version: SCHEMA_VERSION,
    storage: 'json',
    created_at: state.manifest.created_at || now,
    updated_at: now,
    counts: {
      projects: projects.length,
      legacy_monthly_projects: state.months.filter((month) => month.legacy_monthly_summary).length,
      employees: state.employees.length,
      months: state.months.length,
      results: projects.flatMap(resultRows).length,
      tasks: projects.flatMap((project) => project.tasks).length,
      weekly_entries: projects.flatMap((project) => project.weekly_entries).length
    },
    template_counts: projects.reduce((counts, project) => {
      counts[project.template_id] = (counts[project.template_id] || 0) + 1
      return counts
    }, {}),
    template_name_counts: projects.reduce((counts, project) => {
      counts[project.template_name] = (counts[project.template_name] || 0) + 1
      return counts
    }, {}),
    migration_issues: state.manifest.migration_issues || []
  }
  atomicJson(MANIFEST_PATH, manifest)
  state.manifest = manifest
  return manifest
}

function persistProject(state, location, project) {
  refreshTotals(project)
  writeMonth(state, location.month, location.month.projects)
  writeManifest(state)
}

function employeeByName(state, name, departmentId = 'general') {
  return state.employees.find((employee) => employee.name === name && employee.department_id === departmentId)
}

function upsertEmployee(state, name, departmentId = 'general') {
  const employeeName = text(name)
  if (!employeeName) fail(400, '成员姓名不能为空')
  let employee = employeeByName(state, employeeName, departmentId)
  if (!employee) {
    employee = { id: nextId(state).employee, name: employeeName, department_id: departmentId, active: 1 }
    state.employees.push(employee)
    state.employees.sort((left, right) => left.id - right.id)
  }
  return employee
}

function memberById(project, employeeId) {
  return project.employees.find((member) => member.employee_id === Number(employeeId))
}

function calculateResult(targetHours, standardHours, followupHours, policyId = 'workload') {
  return scoreWorkload(targetHours, standardHours, followupHours, getScoringPolicy(policyId))
}

function applyWeeklyRollup(project, employeeId) {
  const member = memberById(project, employeeId)
  if (!member) return
  const weeklyHours = project.weekly_entries
    .filter((entry) => entry.employee_id === Number(employeeId))
    .reduce((sum, entry) => sum + entry.standard_hours, 0)
  const result = member.result
  const standardHours = result.base_standard_hours + weeklyHours
  const calculated = calculateResult(result.target_hours, standardHours, result.followup_hours, project.scoring_policy_id)
  result.standard_hours = standardHours
  result.weekly_standard_hours = weeklyHours
  result.total_hours = calculated.total_hours
  result.excess_rate = calculated.excess_rate
  result.coefficient = calculated.coefficient
}

function assertMember(project, employeeId) {
  if (!memberById(project, employeeId)) fail(400, '该成员不在项目中')
}

function syncProjectMembers(state, project, members) {
  if (!Array.isArray(members)) fail(400, 'employees 必须是数组')
  const normalized = members.map((entry) => {
    if (!entry || typeof entry !== 'object') fail(400, 'employees 中的每一项必须是对象')
    const employee = upsertEmployee(state, entry.name, project.department_id || 'general')
    return {
      employee_id: employee.id,
      name: employee.name,
      department_id: employee.department_id,
      target_hours: number(entry.target_hours),
      target_output: number(entry.target_output),
      output_unit: text(entry.output_unit),
      result: {
        id: 0,
        project_id: project.id,
        employee_id: employee.id,
        employee_name: employee.name,
        target_hours: number(entry.target_hours),
        target_output: number(entry.target_output),
        output_unit: text(entry.output_unit),
        output_value: 0,
        output_seconds: 0,
        output_items: 0,
        standard_hours: 0,
        base_standard_hours: 0,
        weekly_standard_hours: 0,
        followup_count: 0,
        followup_hours: 0,
        total_hours: 0,
        excess_rate: 0,
        coefficient: 1,
        notes: ''
      }
    }
  })
  if (new Set(normalized.map((member) => member.employee_id)).size !== normalized.length) fail(400, 'employees 中不能重复包含同一成员')
  const ids = new Set(normalized.map((member) => member.employee_id))
  project.tasks = project.tasks.filter((task) => ids.has(task.employee_id))
  project.weekly_entries = project.weekly_entries.filter((entry) => ids.has(entry.employee_id))
  for (const member of normalized) {
    const current = memberById(project, member.employee_id)
    const result = current?.result || member.result
    const calculated = calculateResult(member.target_hours, result.standard_hours, result.followup_hours, project.scoring_policy_id)
    result.id = result.id || nextId(state).result
    result.project_id = project.id
    result.employee_id = member.employee_id
    result.employee_name = member.name
    result.target_hours = member.target_hours
    result.target_output = member.target_output
    result.output_unit = member.output_unit
    result.total_hours = calculated.total_hours
    result.excess_rate = calculated.excess_rate
    result.coefficient = calculated.coefficient
    member.result = result
  }
  project.employees = normalized
}

function sourceKey({ projectId, weekStart, employeeName, taskName, outputValue, unitSeconds, notes }) {
  return createHash('sha256').update(JSON.stringify([
    Number(projectId), weekStart, text(employeeName), text(taskName), Number(outputValue), Number(unitSeconds), text(notes)
  ])).digest('hex')
}

function publicProject(project) {
  const periodKey = `${project.year}.${String(project.month).padStart(2, '0')}`
  const baseTitle = project.name || project.task_name || '未命名项目'
  return {
    id: project.id,
    name: project.name,
    task_name: project.task_name,
    display_title: `${baseTitle} · ${periodKey}`,
    period_key: periodKey,
    year: project.year,
    month: project.month,
    period_start: project.period_start,
    period_end: project.period_end,
    status: project.status,
    project_type: project.project_type,
    department_id: project.department_id || 'general',
    description: project.description,
    template_id: project.template_id,
    template_name: project.template_name,
    industry: project.industry,
    scoring_policy_id: project.scoring_policy_id || 'workload',
    metric_definitions: project.metric_definitions,
    source_file: project.source?.legacy_summary_file || null,
    created_at: project.created_at,
    updated_at: project.updated_at
  }
}

export function initStore() {
  mkdirSync(MONTHLY_ROOT, { recursive: true })
  const state = loadState()
  if (!existsSync(MANIFEST_PATH)) writeManifest(state)
  if (!existsSync(EMPLOYEES_PATH)) writeEmployees(state)
  const validation = validateStore()
  if (!validation.valid) fail(500, `JSON 数据校验失败：${validation.issues.join('；')}`)
  return { root: DATA_ROOT, schema_version: SCHEMA_VERSION, counts: validation.counts }
}

export function listProjects(filters = {}) {
  const state = loadState()
  let projects = stateProjects(state)
  if (filters.year !== undefined) projects = projects.filter((project) => project.year === Number(filters.year))
  if (filters.month !== undefined) projects = projects.filter((project) => project.month === Number(filters.month))
  if (filters.id !== undefined) projects = projects.filter((project) => project.id === Number(filters.id))
  if (filters.status !== undefined) projects = projects.filter((project) => project.status === filters.status)
  if (filters.department_id !== undefined) projects = projects.filter((project) => project.department_id === filters.department_id)
  if (filters.q) projects = projects.filter((project) => project.name.includes(filters.q))
  return projects.sort((left, right) => right.year - left.year || right.month - left.month || right.id - left.id).map((project) => {
    const results = resultRows(project)
    const totals = resultTotals(results)
    return {
      ...publicProject(project),
      employee_count: project.employees.length,
      target_hours: totals.target_hours,
      total_hours: totals.total_hours,
      average_coefficient: results.length ? results.reduce((sum, result) => sum + result.coefficient, 0) / results.length : 0
    }
  })
}

export function getProject(projectId) {
  const state = loadState()
  const { project } = getProjectState(state, projectId)
  return {
    project: publicProject(project),
    employees: project.employees.map((member) => ({
      ...member,
      result: member.result
    })),
    tasks: project.tasks
  }
}

export function createProject(input) {
  const state = loadState()
  const now = new Date().toISOString()
  const project = normalizeProject({
    ...input,
    name: text(input.name),
    task_name: text(input.name),
    id: nextId(state).project,
    status: 'draft',
    template_id: input.template_id || DEFAULT_INDUSTRY_TEMPLATE.id,
    created_at: now,
    updated_at: now,
    employees: [],
    tasks: [],
    weekly_entries: []
  }, null)
  syncProjectMembers(state, project, input.employees || [])
  const month = { key: archiveKey(project.year, project.month), document: null, projects: [] }
  state.months.push(month)
  state.months.sort((left, right) => left.key.localeCompare(right.key))
  writeMonth(state, month, [project])
  writeEmployees(state)
  writeManifest(state)
  return publicProject(project)
}

export function updateProject(projectId, input) {
  const state = loadState()
  const { project, location } = getProjectState(state, projectId)
  if (input.name !== undefined) {
    project.name = text(input.name)
    project.task_name = project.name
  }
  if (input.project_type !== undefined) project.project_type = input.project_type
  if (input.department_id !== undefined) project.department_id = input.department_id
  if (input.description !== undefined) project.description = text(input.description)
  if (input.template_id !== undefined) {
    const template = getIndustryTemplate(input.template_id)
    if (!template) fail(400, `模板不存在：${input.template_id}`)
    project.template_id = template.id
    project.template_name = template.name
    project.industry = template.industry
    project.scoring_policy_id = template.scoring_policy_id || 'workload'
    project.metric_definitions = template.metric_definitions.map((metric) => ({ ...metric }))
  }
  if (input.period_start !== undefined) project.period_start = input.period_start
  if (input.period_end !== undefined) project.period_end = input.period_end
  if (input.employees !== undefined) syncProjectMembers(state, project, input.employees)
  project.updated_at = new Date().toISOString()
  persistProject(state, location, project)
  writeEmployees(state)
  return publicProject(project)
}

export function deleteProject(projectId) {
  const state = loadState()
  const { location } = getProjectState(state, projectId)
  location.month.projects.splice(location.index, 1)
  writeMonth(state, location.month, location.month.projects)
  writeManifest(state)
  return { deleted: true, id: Number(projectId) }
}

export function updateProjectStatus(projectId, status) {
  const state = loadState()
  const { project, location } = getProjectState(state, projectId)
  if (!VALID_STATUSES.has(status)) fail(400, 'status 必须是 draft、processing 或 completed')
  project.status = status
  project.updated_at = new Date().toISOString()
  persistProject(state, location, project)
  return publicProject(project)
}

export function listResults(projectId) {
  const state = loadState()
  const { project } = getProjectState(state, projectId)
  const results = resultRows(project).sort((left, right) => compareNames(left.employee_name, right.employee_name) || left.id - right.id)
  return {
    project_id: project.id,
    project_name: project.name,
    year: project.year,
    month: project.month,
    results,
    totals: resultTotals(results)
  }
}

export function updateResult(resultId, input) {
  const state = loadState()
  const projects = stateProjects(state)
  for (const project of projects) {
    const member = project.employees.find((entry) => entry.result?.id === Number(resultId))
    if (!member) continue
    const result = member.result
    if (input.target_hours !== undefined) result.target_hours = number(input.target_hours)
    if (input.target_output !== undefined) result.target_output = number(input.target_output)
    if (input.output_unit !== undefined) result.output_unit = text(input.output_unit)
    if (input.output_value !== undefined) result.output_value = number(input.output_value)
    if (input.output_seconds !== undefined) result.output_seconds = number(input.output_seconds)
    if (input.output_items !== undefined) result.output_items = number(input.output_items)
    if (input.standard_hours !== undefined) {
      const standardHours = number(input.standard_hours)
      if (standardHours < result.weekly_standard_hours - 1e-9) fail(400, '标准工时不能小于周度记录已汇总的工时')
      result.standard_hours = standardHours
      result.base_standard_hours = standardHours - result.weekly_standard_hours
    }
    if (input.followup_count !== undefined) result.followup_count = number(input.followup_count)
    if (input.followup_hours !== undefined) result.followup_hours = number(input.followup_hours)
    if (input.notes !== undefined) result.notes = text(input.notes)
    const calculated = calculateResult(result.target_hours, result.standard_hours, result.followup_hours, project.scoring_policy_id)
    Object.assign(result, calculated)
    member.target_hours = result.target_hours
    member.target_output = result.target_output
    member.output_unit = result.output_unit
    const location = findProjectLocation(state, project.id)
    project.updated_at = new Date().toISOString()
    persistProject(state, location, project)
    return result
  }
  fail(404, '绩效结果不存在')
}

export function listTasks(projectId) {
  const state = loadState()
  const { project } = getProjectState(state, projectId)
  return project.tasks.slice().sort((left, right) => compareNames(left.employee_name, right.employee_name) || left.id - right.id)
}

export function createTask(projectId, input) {
  const state = loadState()
  const { project, location } = getProjectState(state, projectId)
  assertMember(project, input.employee_id)
  const weeks = Array.isArray(input.weeks) ? input.weeks.map((value) => number(value)) : []
  const unitSeconds = number(input.unit_seconds)
  const difficulty = number(input.difficulty, 1)
  const outputSeconds = weeks.reduce((sum, value) => sum + value, 0) * unitSeconds * difficulty
  const now = new Date().toISOString()
  const member = memberById(project, input.employee_id)
  const task = {
    id: nextId(state).task,
    project_id: project.id,
    employee_id: Number(input.employee_id),
    name: member.name,
    employee_name: member.name,
    task_name: text(input.task_name),
    weeks,
    unit_seconds: unitSeconds,
    difficulty,
    output_seconds: outputSeconds,
    standard_hours: outputSeconds / 3600,
    notes: text(input.notes),
    created_at: now,
    updated_at: now
  }
  project.tasks.push(task)
  project.updated_at = now
  persistProject(state, location, project)
  return task
}

export function updateTask(taskId, input) {
  const state = loadState()
  for (const project of stateProjects(state)) {
    const task = project.tasks.find((entry) => entry.id === Number(taskId))
    if (!task) continue
    let employeeId = task.employee_id
    if (input.employee_id !== undefined) {
      employeeId = Number(input.employee_id)
      assertMember(project, employeeId)
    }
    const weeks = input.weeks === undefined ? task.weeks : input.weeks.map((value) => number(value))
    const unitSeconds = input.unit_seconds === undefined ? task.unit_seconds : number(input.unit_seconds)
    const difficulty = input.difficulty === undefined ? task.difficulty : number(input.difficulty)
    const outputSeconds = weeks.reduce((sum, value) => sum + value, 0) * unitSeconds * difficulty
    Object.assign(task, {
      employee_id: employeeId,
      name: memberById(project, employeeId).name,
      employee_name: memberById(project, employeeId).name,
      task_name: input.task_name === undefined ? task.task_name : text(input.task_name),
      weeks,
      unit_seconds: unitSeconds,
      difficulty,
      output_seconds: outputSeconds,
      standard_hours: outputSeconds / 3600,
      notes: input.notes === undefined ? task.notes : text(input.notes),
      updated_at: new Date().toISOString()
    })
    const location = findProjectLocation(state, project.id)
    project.updated_at = task.updated_at
    persistProject(state, location, project)
    return task
  }
  fail(404, '任务不存在')
}

export function deleteTask(taskId) {
  const state = loadState()
  for (const project of stateProjects(state)) {
    const index = project.tasks.findIndex((entry) => entry.id === Number(taskId))
    if (index < 0) continue
    project.tasks.splice(index, 1)
    project.updated_at = new Date().toISOString()
    persistProject(state, findProjectLocation(state, project.id), project)
    return { deleted: true, id: Number(taskId) }
  }
  fail(404, '任务不存在')
}

export function listWeekly(filters = {}) {
  const state = loadState()
  let entries = stateProjects(state).flatMap((project) => project.weekly_entries.map((entry) => ({
    ...entry,
    project_name: project.name,
    project_display_title: `${project.name || project.task_name || '未命名项目'} · ${project.year}.${String(project.month).padStart(2, '0')}`,
    year: project.year,
    month: project.month
  })))
  if (filters.year !== undefined) entries = entries.filter((entry) => entry.week_start.startsWith(String(filters.year).padStart(4, '0')))
  if (filters.month !== undefined) entries = entries.filter((entry) => entry.week_start.slice(5, 7) === String(filters.month).padStart(2, '0'))
  if (filters.project_id !== undefined) entries = entries.filter((entry) => entry.project_id === Number(filters.project_id))
  if (filters.employee_id !== undefined) entries = entries.filter((entry) => entry.employee_id === Number(filters.employee_id))
  if (filters.week_start !== undefined) entries = entries.filter((entry) => entry.week_start >= filters.week_start)
  if (filters.week_end !== undefined) entries = entries.filter((entry) => entry.week_start <= filters.week_end)
  if (filters.q) {
    const keyword = String(filters.q).toLowerCase()
    entries = entries.filter((entry) => [entry.task_name, entry.notes, entry.employee_name, entry.project_name].some((value) => String(value).toLowerCase().includes(keyword)))
  }
  return entries.sort((left, right) => right.week_start.localeCompare(left.week_start) || right.project_id - left.project_id || compareNames(left.employee_name, right.employee_name) || right.id - left.id)
}

export function listProjectWeekly(projectId) {
  const state = loadState()
  const { project } = getProjectState(state, projectId)
  return project.weekly_entries.slice().sort((left, right) => right.week_start.localeCompare(left.week_start) || compareNames(left.employee_name, right.employee_name) || right.id - left.id)
}

export function createWeekly(projectId, input) {
  const state = loadState()
  const { project, location } = getProjectState(state, projectId)
  assertMember(project, input.employee_id)
  const member = memberById(project, input.employee_id)
  const outputValue = number(input.output_value)
  const unitSeconds = number(input.unit_seconds)
  const now = new Date().toISOString()
  const entry = {
    id: nextId(state).weekly,
    project_id: project.id,
    employee_id: Number(input.employee_id),
    name: member.name,
    employee_name: member.name,
    week_start: text(input.week_start),
    week_end: text(input.week_end),
    task_name: text(input.task_name),
    output_value: outputValue,
    unit_seconds: unitSeconds,
    standard_hours: outputValue * unitSeconds / 3600,
    notes: text(input.notes),
    source_file: null,
    source_key: null,
    created_at: now,
    updated_at: now
  }
  project.weekly_entries.push(entry)
  applyWeeklyRollup(project, entry.employee_id)
  project.updated_at = now
  persistProject(state, location, project)
  return entry
}

export function updateWeekly(weeklyId, input) {
  const state = loadState()
  for (const project of stateProjects(state)) {
    const entry = project.weekly_entries.find((candidate) => candidate.id === Number(weeklyId))
    if (!entry) continue
    const previousEmployeeId = entry.employee_id
    if (input.employee_id !== undefined) {
      entry.employee_id = Number(input.employee_id)
      assertMember(project, entry.employee_id)
    }
    const member = memberById(project, entry.employee_id)
    entry.name = member.name
    entry.employee_name = member.name
    if (input.week_start !== undefined) {
      entry.week_start = text(input.week_start)
      entry.week_end = text(input.week_end)
    }
    if (input.task_name !== undefined) entry.task_name = text(input.task_name)
    if (input.output_value !== undefined) entry.output_value = number(input.output_value)
    if (input.unit_seconds !== undefined) entry.unit_seconds = number(input.unit_seconds)
    if (input.notes !== undefined) entry.notes = text(input.notes)
    entry.standard_hours = entry.output_value * entry.unit_seconds / 3600
    if (entry.source_file) {
      entry.source_key = sourceKey({
        projectId: project.id,
        weekStart: entry.week_start,
        employeeName: member.name,
        taskName: entry.task_name,
        outputValue: entry.output_value,
        unitSeconds: entry.unit_seconds,
        notes: entry.notes
      })
      const conflict = project.weekly_entries.find((candidate) => candidate.id !== entry.id && candidate.source_key === entry.source_key)
      if (conflict) fail(400, '更新后的导入记录与已有记录重复')
    }
    applyWeeklyRollup(project, previousEmployeeId)
    applyWeeklyRollup(project, entry.employee_id)
    project.updated_at = new Date().toISOString()
    persistProject(state, findProjectLocation(state, project.id), project)
    return entry
  }
  fail(404, '周度记录不存在')
}

export function deleteWeekly(weeklyId) {
  const state = loadState()
  for (const project of stateProjects(state)) {
    const index = project.weekly_entries.findIndex((entry) => entry.id === Number(weeklyId))
    if (index < 0) continue
    const [entry] = project.weekly_entries.splice(index, 1)
    applyWeeklyRollup(project, entry.employee_id)
    project.updated_at = new Date().toISOString()
    persistProject(state, findProjectLocation(state, project.id), project)
    return { deleted: true, id: Number(weeklyId) }
  }
  fail(404, '周度记录不存在')
}

export function batchUpdateWeekly(input) {
  const state = loadState()
  const ids = [...new Set(input.ids.map(Number))]
  const matches = stateProjects(state).flatMap((project) => project.weekly_entries
    .filter((entry) => ids.includes(entry.id))
    .map((entry) => ({ project, entry })))
  if (matches.length !== ids.length) fail(400, '所选周度记录不存在')
  if (new Set(matches.map(({ project }) => project.id)).size !== 1) fail(400, '批量调整的周度记录必须属于同一项目')
  const project = matches[0].project
  const affected = new Set()
  for (const { entry } of matches) {
    const previousEmployeeId = entry.employee_id
    if (input.employee_id !== undefined) {
      entry.employee_id = Number(input.employee_id)
      assertMember(project, entry.employee_id)
    }
    if (input.week_start !== undefined) {
      entry.week_start = text(input.week_start)
      entry.week_end = text(input.week_end)
    }
    const member = memberById(project, entry.employee_id)
    entry.name = member.name
    entry.employee_name = member.name
    if (entry.source_file) {
      entry.source_key = sourceKey({
        projectId: project.id,
        weekStart: entry.week_start,
        employeeName: member.name,
        taskName: entry.task_name,
        outputValue: entry.output_value,
        unitSeconds: entry.unit_seconds,
        notes: entry.notes
      })
      const conflict = project.weekly_entries.find((candidate) => candidate.id !== entry.id && candidate.source_key === entry.source_key)
      if (conflict) fail(400, '批量调整后的导入记录与已有记录重复')
    }
    affected.add(previousEmployeeId)
    affected.add(entry.employee_id)
  }
  for (const employeeId of affected) applyWeeklyRollup(project, employeeId)
  project.updated_at = new Date().toISOString()
  persistProject(state, findProjectLocation(state, project.id), project)
  const rows = matches.map(({ entry }) => entry).sort((left, right) => left.week_start.localeCompare(right.week_start) || compareNames(left.employee_name, right.employee_name) || left.id - right.id)
  return { updated_count: rows.length, rows }
}

function employeeStats(state, employee) {
  const entries = []
  for (const project of stateProjects(state)) {
    const member = memberById(project, employee.id)
    if (member) entries.push({ project, member })
  }
  entries.sort((left, right) => right.project.year - left.project.year || right.project.month - left.project.month || right.project.id - left.project.id)
  const results = entries.map(({ member }) => member.result)
  return {
    id: employee.id,
    name: employee.name,
    department_id: employee.department_id || 'general',
    active: employee.active,
    project_count: entries.length,
    total_hours: results.reduce((sum, result) => sum + result.total_hours, 0),
    average_coefficient: results.length ? results.reduce((sum, result) => sum + result.coefficient, 0) / results.length : 0,
    last_project: entries[0]?.project.name || null,
    last_project_id: entries[0]?.project.id || null
  }
}

export function listEmployees(filters = {}) {
  const state = loadState()
  return state.employees
    .filter((employee) => filters.department_id === undefined || employee.department_id === filters.department_id)
    .map((employee) => employeeStats(state, employee))
    .sort((left, right) => right.active - left.active || compareNames(left.name, right.name))
}

export function updateEmployee(employeeId, input) {
  const state = loadState()
  const employee = state.employees.find((entry) => entry.id === Number(employeeId))
  if (!employee) fail(404, '成员不存在')
  const oldName = employee.name
  if (input.name !== undefined) employee.name = text(input.name)
  if (input.department_id !== undefined) employee.department_id = text(input.department_id) || 'general'
  if (input.active !== undefined) employee.active = Number(input.active)
  if (!employee.name) fail(400, 'name不能为空')
  if (state.employees.some((entry) => entry.id !== employee.id && entry.name === employee.name && entry.department_id === employee.department_id)) fail(409, `姓名“${employee.name}”已被同部门其他成员使用`)
  for (const project of stateProjects(state)) {
    const member = memberById(project, employee.id)
    if (!member) continue
    member.name = employee.name
    member.department_id = employee.department_id
    if (member.result) member.result.employee_name = employee.name
    for (const task of project.tasks.filter((entry) => entry.employee_id === employee.id)) {
      task.name = employee.name
      task.employee_name = employee.name
    }
    for (const entry of project.weekly_entries.filter((entry) => entry.employee_id === employee.id)) {
      entry.name = employee.name
      entry.employee_name = employee.name
    }
  }
  writeEmployees(state)
  for (const month of state.months) writeMonth(state, month, month.projects)
  writeManifest(state)
  void oldName
  return employeeStats(state, employee)
}

export function employeePerformance(employeeId, year) {
  const state = loadState()
  if (!state.employees.some((entry) => entry.id === Number(employeeId))) fail(404, '成员不存在')
  const rows = []
  for (const project of stateProjects(state)) {
    if (year !== undefined && project.year !== Number(year)) continue
    const member = memberById(project, employeeId)
    if (!member || !member.result) continue
    rows.push({
      id: member.result.id,
      employee_id: member.employee_id,
      employee_name: member.name,
      year: project.year,
      month: project.month,
      project_id: project.id,
      project_name: project.name,
      project_type: project.project_type,
      project_status: project.status,
      template_id: project.template_id,
      template_name: project.template_name,
      industry: project.industry,
      ...member.result
    })
  }
  return rows.sort((left, right) => right.year - left.year || right.month - left.month || right.project_id - left.project_id || right.id - left.id)
}

function aggregateEmployees(rows) {
  const grouped = new Map()
  for (const row of rows) {
    const current = grouped.get(row.employee_id) || {
      employee_id: row.employee_id,
      employee_name: row.employee_name,
      months: new Set(),
      project_count: 0,
      target_hours: 0,
      output_value: 0,
      output_seconds: 0,
      output_items: 0,
      standard_hours: 0,
      followup_count: 0,
      followup_hours: 0,
      total_hours: 0,
      coefficient_sum: 0
    }
    current.months.add(`${row.year}-${row.month}`)
    current.project_count += 1
    current.target_hours += row.target_hours
    current.output_value += row.output_value
    current.output_seconds += row.output_seconds
    current.output_items += row.output_items
    current.standard_hours += row.standard_hours
    current.followup_count += row.followup_count
    current.followup_hours += row.followup_hours
    current.total_hours += row.total_hours
    current.coefficient_sum += row.coefficient
    grouped.set(row.employee_id, current)
  }
  return [...grouped.values()].map((row) => ({
    ...row,
    month_count: row.months.size,
    months: undefined,
    average_coefficient: row.project_count ? row.coefficient_sum / row.project_count : 0
  }))
}

function reportTotals(rows) {
  const employees = aggregateEmployees(rows)
  return {
    employee_count: employees.length,
    project_count: new Set(rows.map((row) => `${row.year}-${row.month}`)).size,
    month_count: new Set(rows.map((row) => `${row.year}-${row.month}`)).size,
    target_hours: rows.reduce((sum, row) => sum + row.target_hours, 0),
    output_value: rows.reduce((sum, row) => sum + row.output_value, 0),
    output_seconds: rows.reduce((sum, row) => sum + row.output_seconds, 0),
    output_items: rows.reduce((sum, row) => sum + row.output_items, 0),
    standard_hours: rows.reduce((sum, row) => sum + row.standard_hours, 0),
    followup_count: rows.reduce((sum, row) => sum + row.followup_count, 0),
    followup_hours: rows.reduce((sum, row) => sum + row.followup_hours, 0),
    total_hours: rows.reduce((sum, row) => sum + row.total_hours, 0),
    average_coefficient: rows.length ? rows.reduce((sum, row) => sum + row.coefficient, 0) / rows.length : 0
  }
}

function reportRows(state, year, month) {
  return stateProjects(state)
    .filter((project) => project.status === 'completed')
    .filter((project) => project.year === Number(year))
    .filter((project) => month === undefined || project.month === Number(month))
    .flatMap((project) => project.employees
      .filter((member) => member.result)
      .map((member) => ({
        ...member.result,
        employee_name: member.name,
        project_id: project.id,
        project_name: project.name,
        year: project.year,
        month: project.month,
        status: project.status
      })))
    .sort((left, right) => left.year - right.year || left.month - right.month || left.project_id - right.project_id || compareNames(left.employee_name, right.employee_name))
}

export function monthlyReport(year, month) {
  const state = loadState()
  const rows = reportRows(state, year, month)
  const projects = stateProjects(state)
    .filter((project) => project.status === 'completed' && project.year === Number(year) && project.month === Number(month))
    .sort((left, right) => left.id - right.id)
  const archive = state.months.find((entry) => entry.key === archiveKey(year, month))
  const legacy = archive?.legacy_monthly_summary
  return {
    year: Number(year),
    month: Number(month),
    projects: projects.map((project) => ({
      id: project.id,
      name: project.name,
      task_name: project.task_name,
      year: project.year,
      month: project.month,
      period_start: project.period_start,
      period_end: project.period_end,
      status: project.status,
      department_id: project.department_id || 'general',
      template_id: project.template_id,
      template_name: project.template_name,
      industry: project.industry,
      scoring_policy_id: project.scoring_policy_id || 'workload',
      metric_definitions: project.metric_definitions,
      results: []
    })),
    employees: aggregateEmployees(rows),
    totals: reportTotals(rows),
    legacy_monthly_summary: legacy || null
  }
}

export function annualReport(year) {
  const state = loadState()
  const rows = reportRows(state, year)
  return { year: Number(year), employees: aggregateEmployees(rows), totals: reportTotals(rows) }
}

export function trendReport(year) {
  const state = loadState()
  const months = []
  for (let month = 1; month <= 12; month += 1) {
    const rows = reportRows(state, year, month)
    const projectCount = stateProjects(state)
      .filter((project) => project.status === 'completed' && project.year === Number(year) && project.month === month)
      .length
    months.push({
      month,
      target_hours: rows.reduce((sum, row) => sum + row.target_hours, 0),
      standard_hours: rows.reduce((sum, row) => sum + row.standard_hours, 0),
      total_hours: rows.reduce((sum, row) => sum + row.total_hours, 0),
      average_coefficient: rows.length ? rows.reduce((sum, row) => sum + row.coefficient, 0) / rows.length : 0,
      project_count: projectCount
    })
  }
  return { year: Number(year), months }
}

export function projectAnalysis(projectId) {
  const state = loadState()
  const { project } = getProjectState(state, projectId)
  const employees = project.employees
    .filter((member) => member.result)
    .map((member) => ({
      employee_id: member.employee_id,
      employee_name: member.name,
      target_hours: member.result.target_hours,
      standard_hours: member.result.standard_hours,
      base_standard_hours: member.result.base_standard_hours,
      weekly_standard_hours: member.result.weekly_standard_hours,
      followup_hours: member.result.followup_hours,
      total_hours: member.result.total_hours,
      excess_rate: member.result.excess_rate,
      coefficient: member.result.coefficient,
      completion_rate: member.result.target_hours > 0 ? member.result.total_hours / member.result.target_hours : 0,
      output_value: member.result.output_value,
      output_items: member.result.output_items,
      output_seconds: member.result.output_seconds,
      target_output: member.result.target_output,
      output_unit: member.result.output_unit
    }))
    .filter((row) => [row.target_hours, row.target_output, row.output_value, row.standard_hours, row.base_standard_hours, row.weekly_standard_hours, row.followup_hours, row.total_hours].some((value) => Number(value || 0) !== 0))
    .sort((left, right) => right.total_hours - left.total_hours || compareNames(left.employee_name, right.employee_name) || left.employee_id - right.employee_id)
    .map((row, index) => ({ ...row, rank: index + 1 }))

  const detailContent = project.source?.legacy_detail_content || project.source?.detail_content || {}
  const taskGroups = detailContent.task_groups || []
  const taskTotals = new Map()
  if (taskGroups.length) {
    for (const task of taskGroups) {
      if (!task.task_name || (!Number(task.output_seconds) && !Number(task.standard_hours))) continue
      taskTotals.set(task.task_name, { task_name: task.task_name, output_seconds: Number(task.output_seconds || 0), standard_hours: Number(task.standard_hours || 0) })
    }
  } else {
    for (const task of project.tasks) {
      if (!task.task_name || (!task.output_seconds && !task.standard_hours)) continue
      const taskName = task.task_name.replace(/\s+/g, ' ').replace(/[（(]\d+[）)]$/, '').trim()
      const current = taskTotals.get(taskName) || { task_name: taskName, output_seconds: 0, standard_hours: 0 }
      current.output_seconds += task.output_seconds
      current.standard_hours += task.standard_hours
      taskTotals.set(taskName, current)
    }
  }
  const taskSeconds = [...taskTotals.values()].reduce((sum, task) => sum + task.output_seconds, 0)
  const taskDistribution = [...taskTotals.values()].map((task) => ({ ...task, share: taskSeconds > 0 ? task.output_seconds / taskSeconds : 0 })).sort((left, right) => right.output_seconds - left.output_seconds || left.task_name.localeCompare(right.task_name, 'zh-CN'))

  const weeklyEntryGroups = new Map()
  for (const entry of project.weekly_entries.filter((row) => row.standard_hours !== 0)) {
    const current = weeklyEntryGroups.get(entry.week_start) || { week_start: entry.week_start, week_end: entry.week_end, standard_hours: 0, entry_count: 0, employees: new Set() }
    current.week_end = entry.week_end
    current.standard_hours += entry.standard_hours
    current.entry_count += 1
    current.employees.add(entry.employee_id)
    weeklyEntryGroups.set(entry.week_start, current)
  }
  const weeklyEntryTrend = [...weeklyEntryGroups.values()].map((row) => ({ week_start: row.week_start, week_end: row.week_end, standard_hours: row.standard_hours, entry_count: row.entry_count, employee_count: row.employees.size }))
  const weeklyTrend = (detailContent.weekly_cycles || []).filter((cycle) => Number(cycle.output_seconds || 0) !== 0 || Number(cycle.standard_hours || 0) !== 0).map((cycle) => {
    const names = new Set()
    for (const task of cycle.tasks || []) for (const employee of task.employees || []) names.add(employee.employee_name)
    return {
      cycle_index: cycle.cycle_index,
      label: cycle.label,
      start_date: cycle.start_date,
      end_date: cycle.end_date,
      output_seconds: Number(cycle.output_seconds || 0),
      standard_hours: Number(cycle.standard_hours || 0),
      task_count: (cycle.tasks || []).length,
      employee_count: names.size
    }
  })
  const coefficientGroups = new Map()
  for (const employee of employees) coefficientGroups.set(employee.coefficient, (coefficientGroups.get(employee.coefficient) || 0) + 1)
  const coefficientDistribution = [...coefficientGroups.entries()].map(([coefficient, count]) => ({ coefficient, count })).sort((left, right) => left.coefficient - right.coefficient)
  const summaryRows = {
    employee_count: employees.length,
    target_hours: employees.reduce((sum, employee) => sum + employee.target_hours, 0),
    standard_hours: employees.reduce((sum, employee) => sum + employee.standard_hours, 0),
    base_standard_hours: employees.reduce((sum, employee) => sum + employee.base_standard_hours, 0),
    weekly_standard_hours: employees.reduce((sum, employee) => sum + employee.weekly_standard_hours, 0),
    followup_hours: employees.reduce((sum, employee) => sum + employee.followup_hours, 0),
    total_hours: employees.reduce((sum, employee) => sum + employee.total_hours, 0),
    weekly_cycle_count: weeklyTrend.length
  }
  const coefficients = employees.map((employee) => employee.coefficient)
  const averageCoefficient = coefficients.length ? coefficients.reduce((sum, value) => sum + value, 0) / coefficients.length : 0
  const highestCoefficient = coefficients.length ? Math.max(...coefficients) : 0
  const lowestCoefficient = coefficients.length ? Math.min(...coefficients) : 0
  const atRiskCount = employees.filter((employee) => employee.completion_rate < 1 || employee.coefficient < 1).length
  const workWeeks = weeklyEntryTrend.length
  const completionRate = summaryRows.target_hours > 0 ? summaryRows.total_hours / summaryRows.target_hours : 0
  const topTaskShare = taskDistribution[0]?.share || 0
  const weeklyHoursShare = summaryRows.total_hours > 0 ? summaryRows.weekly_standard_hours / summaryRows.total_hours : 0
  const followupHoursShare = summaryRows.total_hours > 0 ? summaryRows.followup_hours / summaryRows.total_hours : 0
  const highestEmployee = employees.find((employee) => employee.coefficient === highestCoefficient)
  const lowestEmployee = employees.find((employee) => employee.coefficient === lowestCoefficient)
  const insights = [
    { type: 'completion', title: '总完成率', detail: `项目总计工时 ${summaryRows.total_hours.toFixed(2)} 小时，目标工时 ${summaryRows.target_hours.toFixed(2)} 小时，完成率 ${(completionRate * 100).toFixed(1)}%。`, level: completionRate >= 1 ? 'success' : 'warning' },
    { type: 'coefficient_average', title: '平均绩效系数', detail: `项目成员平均绩效系数为 ${averageCoefficient.toFixed(2)}。`, level: averageCoefficient >= 1 ? 'success' : 'warning' },
    { type: 'coefficient_highest', title: '最高绩效系数成员', detail: highestEmployee ? `${highestEmployee.employee_name} 的绩效系数为 ${highestCoefficient.toFixed(2)}，排名第 ${highestEmployee.rank}。` : '暂无成员绩效数据。', level: highestEmployee ? 'success' : 'info' },
    { type: 'coefficient_lowest', title: '最低绩效系数成员', detail: lowestEmployee ? `${lowestEmployee.employee_name} 的绩效系数为 ${lowestCoefficient.toFixed(2)}，排名第 ${lowestEmployee.rank}。` : '暂无成员绩效数据。', level: lowestEmployee && lowestCoefficient < 1 ? 'warning' : 'info' },
    { type: 'risk', title: '风险人数', detail: `共有 ${atRiskCount} 人存在完成率不足 100% 或绩效系数低于 1 的情况。`, level: atRiskCount ? 'warning' : 'success' },
    { type: 'weekly_coverage', title: '周度覆盖周期', detail: `项目周度记录覆盖 ${workWeeks} 个周期，共 ${project.weekly_entries.length} 条周度记录；JSON 中识别出 ${weeklyTrend.length} 个有效周周期。`, level: workWeeks ? 'info' : 'warning' },
    { type: 'task_concentration', title: '任务集中度', detail: taskDistribution.length ? `最高占比任务为“${taskDistribution[0].task_name}”，占总任务产出的 ${(topTaskShare * 100).toFixed(1)}%。` : '暂无任务产出，无法评估任务集中度。', level: topTaskShare >= 0.5 ? 'warning' : 'info' },
    { type: 'hours_mix', title: '周度记录与手工工时占比', detail: `周度记录工时占总工时 ${(weeklyHoursShare * 100).toFixed(1)}%，需求跟进等手工工时占 ${(followupHoursShare * 100).toFixed(1)}%。`, level: 'info' }
  ]
  return {
    project: { id: project.id, name: project.name, year: project.year, month: project.month, status: project.status, project_type: project.project_type, department_id: project.department_id || 'general', period_start: project.period_start, period_end: project.period_end, template_id: project.template_id, template_name: project.template_name, industry: project.industry, scoring_policy_id: project.scoring_policy_id || 'workload', metric_definitions: project.metric_definitions },
    summary: { ...summaryRows, completion_rate: completionRate, average_coefficient: averageCoefficient, highest_coefficient: highestCoefficient, lowest_coefficient: lowestCoefficient, at_risk_count: atRiskCount, work_weeks: workWeeks, weekly_entry_count: project.weekly_entries.length },
    employees,
    task_distribution: taskDistribution,
    weekly_entry_trend: weeklyEntryTrend,
    weekly_trend: weeklyTrend,
    coefficient_distribution: coefficientDistribution,
    insights
  }
}

export function listArchives() {
  const state = loadState()
  return state.months.map((month) => ({
    year: month.document?.period?.year ?? Number(month.key.slice(0, 4)),
    month: month.document?.period?.month ?? Number(month.key.slice(5, 7)),
    key: month.key,
    schema_version: SCHEMA_VERSION,
    project_count: month.projects.length,
    weekly_entry_count: month.projects.reduce((sum, project) => sum + project.weekly_entries.length, 0),
    template_ids: [...new Set(month.projects.map((project) => project.template_id))],
    template_names: [...new Set(month.projects.map((project) => project.template_name))],
    legacy_monthly_project_count: month.legacy_monthly_summary ? 1 : 0,
    total_hours: month.legacy_monthly_summary?.totals?.total_hours ?? monthlyTotals(month.projects).total_hours,
    generated_at: month.document?.generated_at || null
  })).sort((left, right) => right.key.localeCompare(left.key))
}

export function readArchive(year, month) {
  const key = archiveKey(year, month)
  const filePath = join(MONTHLY_ROOT, `${key}.json`)
  if (!existsSync(filePath)) return null
  return readJson(filePath, `月度档案 ${key}.json`)
}

export function storageStatus() {
  const state = loadState()
  const projects = stateProjects(state)
  const validation = validateStore()
  let fileCount = 0
  const walk = (directory) => {
    if (!existsSync(directory)) return
    for (const name of readdirSync(directory)) {
      const filePath = join(directory, name)
      if (statSync(filePath).isDirectory()) walk(filePath)
      else fileCount += 1
    }
  }
  walk(MONTHLY_ROOT)
  fileCount += existsSync(MANIFEST_PATH) ? 1 : 0
  fileCount += existsSync(EMPLOYEES_PATH) ? 1 : 0
  return {
    mode: 'json',
    schema_version: SCHEMA_VERSION,
    root: DATA_ROOT,
    healthy: validation.valid,
    counts: validation.counts,
    template_counts: state.manifest.template_counts || {},
    template_name_counts: state.manifest.template_name_counts || {},
    migration_issues: state.manifest.migration_issues || [],
    files: fileCount,
    last_backup_at: state.manifest.last_backup_at || null
  }
}

export function validateStore() {
  const issues = []
  const warnings = []
  let state
  try {
    state = loadState()
  } catch (error) {
    return { valid: false, issues: [error.message], warnings: [], counts: { projects: 0, legacy_monthly_projects: 0, employees: 0, months: 0, results: 0, tasks: 0, weekly_entries: 0 } }
  }
  if (state.manifest.storage !== 'json') issues.push('manifest.json 的 storage 必须为 json')
  if (Number(state.manifest.schema_version) !== SCHEMA_VERSION) issues.push(`manifest.json 的 schema_version 必须为 ${SCHEMA_VERSION}`)
  const employeeIds = new Set()
  const employeeNames = new Set()
  for (const employee of state.employees) {
    if (!Number.isInteger(employee.id) || employee.id < 1) issues.push(`成员 ID 无效：${employee.id}`)
    if (!employee.name) issues.push(`成员 ${employee.id} 缺少姓名`)
    if (employeeIds.has(employee.id)) issues.push(`成员 ID 重复：${employee.id}`)
    if (employeeNames.has(`${employee.department_id || 'general'}:${employee.name}`)) issues.push(`同部门员工姓名重复：${employee.name}`)
    employeeIds.add(employee.id)
    employeeNames.add(`${employee.department_id || 'general'}:${employee.name}`)
  }
  const projectIds = new Set()
  const resultIds = new Set()
  const taskIds = new Set()
  const weeklyIds = new Set()
  for (const month of state.months) {
    if (Number(month.document?.schema_version) !== SCHEMA_VERSION) issues.push(`月度档案 ${month.key} 的 schema_version 必须为 ${SCHEMA_VERSION}`)
    if (month.key !== archiveKey(month.document?.period?.year, month.document?.period?.month)) issues.push(`月度档案 period 不一致：${month.key}`)
    for (const project of month.projects) {
      if (projectIds.has(project.id)) issues.push(`项目 ID 重复：${project.id}`)
      projectIds.add(project.id)
      if (!project.task_name) issues.push(`项目 ${project.id} 缺少 task_name`)
      if (project.name !== project.task_name) issues.push(`项目 ${project.id} 的 name 必须等于 task_name`)
      if (!getIndustryTemplate(project.template_id)) issues.push(`项目 ${project.id} 引用了不存在的模板 ${project.template_id}`)
      if (!Array.isArray(project.metric_definitions) || !project.metric_definitions.length) issues.push(`项目 ${project.id} 缺少 metric_definitions`)
      for (const metric of project.metric_definitions || []) {
        if (!isMetricKey(metric.key)) issues.push(`项目 ${project.id} 的指标 key 无效：${metric.key}`)
        if (!metric.label) issues.push(`项目 ${project.id} 的指标 ${metric.key} 缺少 label`)
      }
      for (const member of project.employees) {
        if (!employeeIds.has(member.employee_id)) issues.push(`项目 ${project.id} 引用了不存在的员工 ${member.employee_id}`)
        if (!member.result) {
          issues.push(`项目 ${project.id} 的员工 ${member.employee_id} 缺少绩效结果`)
          continue
        }
        if (!Number.isInteger(member.result.id) || member.result.id < 1) issues.push(`项目 ${project.id} 的绩效结果 ID 无效`)
        if (resultIds.has(member.result.id)) issues.push(`绩效结果 ID 重复：${member.result.id}`)
        resultIds.add(member.result.id)
      }
      for (const task of project.tasks) {
        if (!Number.isInteger(task.id) || task.id < 1) issues.push(`项目 ${project.id} 的任务 ID 无效`)
        if (taskIds.has(task.id)) issues.push(`任务 ID 重复：${task.id}`)
        taskIds.add(task.id)
      }
      for (const entry of project.weekly_entries) {
        if (!Number.isInteger(entry.id) || entry.id < 1) issues.push(`项目 ${project.id} 的周度记录 ID 无效`)
        if (weeklyIds.has(entry.id)) issues.push(`周度记录 ID 重复：${entry.id}`)
        weeklyIds.add(entry.id)
        if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.week_start)) issues.push(`项目 ${project.id} 的周度记录 ${entry.id} week_start 无效`)
        if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.week_end)) issues.push(`项目 ${project.id} 的周度记录 ${entry.id} week_end 无效`)
      }
    }
  }
  const projects = stateProjects(state)
  const counts = {
    projects: projects.length,
    legacy_monthly_projects: state.months.filter((month) => month.legacy_monthly_summary).length,
    employees: state.employees.length,
    months: state.months.length,
    results: projects.flatMap(resultRows).length,
    tasks: projects.flatMap((project) => project.tasks).length,
    weekly_entries: projects.flatMap((project) => project.weekly_entries).length
  }
  const manifestCounts = state.manifest.counts || {}
  for (const [key, value] of Object.entries(counts)) {
    if (manifestCounts[key] !== undefined && Number(manifestCounts[key]) !== value) warnings.push(`manifest.json 中 ${key} 计数为 ${manifestCounts[key]}，实际为 ${value}`)
  }
  return { valid: issues.length === 0, issues, warnings, counts }
}

export function backupStore() {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupPath = join(BACKUP_ROOT, timestamp)
  mkdirSync(backupPath, { recursive: true })
  copyFileSync(MANIFEST_PATH, join(backupPath, 'manifest.json'))
  copyFileSync(EMPLOYEES_PATH, join(backupPath, 'employees.json'))
  mkdirSync(join(backupPath, 'monthly'), { recursive: true })
  for (const name of readdirSync(MONTHLY_ROOT).filter((entry) => /^\d{4}-\d{2}\.json$/.test(entry))) {
    copyFileSync(join(MONTHLY_ROOT, name), join(backupPath, 'monthly', name))
  }
  const state = loadState()
  state.manifest.last_backup_at = new Date().toISOString()
  writeManifest(state)
  const backups = existsSync(BACKUP_ROOT) ? readdirSync(BACKUP_ROOT).filter((name) => statSync(join(BACKUP_ROOT, name)).isDirectory()).sort().reverse() : []
  for (const old of backups.slice(20)) rmSync(join(BACKUP_ROOT, old), { recursive: true, force: true })
  const counts = validateStore().counts
  return { backup_id: timestamp, path: backupPath, created_at: state.manifest.last_backup_at, counts }
}

export function previewWeeklyImport(projectId, document) {
  const state = loadState()
  const { project } = getProjectState(state, projectId)
  const entries = Array.isArray(document) ? document : document?.weekly_entries
  if (!Array.isArray(entries)) fail(400, 'document 必须是数组或包含 weekly_entries 数组')
  const members = new Set(project.employees.map((member) => member.name))
  const issues = []
  const rows = []
  entries.forEach((entry, index) => {
    const employeeName = text(entry?.employee_name ?? entry?.name)
    const weekStart = text(entry?.week_start)
    const taskName = text(entry?.task_name)
    const outputValue = entry?.output_value === undefined ? null : number(entry.output_value, NaN)
    const unitSeconds = entry?.unit_seconds === undefined ? null : number(entry.unit_seconds, NaN)
    const parsedWeekStart = /^\d{4}-\d{2}-\d{2}$/.test(weekStart) ? new Date(`${weekStart}T00:00:00Z`) : null
    if (!employeeName || !parsedWeekStart || Number.isNaN(parsedWeekStart.getTime()) || parsedWeekStart.toISOString().slice(0, 10) !== weekStart || parsedWeekStart.getUTCDay() !== 1 || !taskName || !Number.isFinite(outputValue) || !Number.isFinite(unitSeconds)) {
      issues.push({ row: index + 1, employee_name: employeeName, message: '周起始日、姓名、任务名称、产出量或单位秒数格式无效' })
      return
    }
    if (outputValue < 0 || unitSeconds < 0) {
      issues.push({ row: index + 1, employee_name: employeeName, message: '产出量和单位秒数不能为负数' })
      return
    }
    if (!members.has(employeeName)) {
      issues.push({ row: index + 1, employee_name: employeeName, message: '成员不在当前项目成员中，已跳过' })
      return
    }
    const parsedWeekEnd = new Date(parsedWeekStart)
    parsedWeekEnd.setUTCDate(parsedWeekEnd.getUTCDate() + 6)
    rows.push({
      week_start: weekStart,
      week_end: parsedWeekEnd.toISOString().slice(0, 10),
      employee_name: employeeName,
      task_name: taskName,
      output_value: outputValue,
      unit_seconds: unitSeconds,
      standard_hours: outputValue * unitSeconds / 3600,
      notes: text(entry?.notes),
      source_row: index + 1
    })
  })
  if (!rows.length && !issues.length) issues.push({ message: 'JSON 中没有周度记录' })
  return {
    format: 'json',
    rows,
    issues,
    summary: {
      total_rows: rows.length + issues.filter((issue) => issue.row).length,
      valid_rows: rows.length,
      skipped_rows: issues.filter((issue) => issue.row).length,
      standard_hours: rows.reduce((sum, row) => sum + row.standard_hours, 0)
    }
  }
}

export function commitWeeklyImport(projectId, mode, document) {
  if (!['merge', 'replace'].includes(mode)) fail(400, 'mode 必须是 merge 或 replace')
  const state = loadState()
  const { project, location } = getProjectState(state, projectId)
  const parsed = previewWeeklyImport(projectId, document)
  const sourceFile = text(document?.source_file || document?.filename || 'json-import')
  const prepared = parsed.rows.map((row) => {
    const member = project.employees.find((entry) => entry.name === row.employee_name)
    return {
      ...row,
      employeeId: member.employee_id,
      sourceKey: sourceKey({ projectId, weekStart: row.week_start, employeeName: row.employee_name, taskName: row.task_name, outputValue: row.output_value, unitSeconds: row.unit_seconds, notes: row.notes })
    }
  })
  const sourceKeys = new Set(prepared.map((row) => row.sourceKey))
  if (mode === 'replace') {
    project.weekly_entries = project.weekly_entries.filter((entry) => entry.source_key && sourceKeys.has(entry.source_key))
  } else {
    project.weekly_entries = project.weekly_entries.filter((entry) => entry.source_file !== sourceFile || (entry.source_key && sourceKeys.has(entry.source_key)))
  }
  let importedCount = 0
  const now = new Date().toISOString()
  for (const row of prepared) {
    const existing = project.weekly_entries.find((entry) => entry.source_key === row.sourceKey)
    if (existing) {
      existing.week_start = row.week_start
      existing.week_end = row.week_end
      existing.task_name = row.task_name
      existing.output_value = row.output_value
      existing.unit_seconds = row.unit_seconds
      existing.standard_hours = row.standard_hours
      existing.notes = row.notes
      existing.updated_at = now
      continue
    }
    const member = memberById(project, row.employeeId)
    project.weekly_entries.push({
      id: nextId(state).weekly,
      project_id: project.id,
      employee_id: row.employeeId,
      name: member.name,
      employee_name: member.name,
      week_start: row.week_start,
      week_end: row.week_end,
      task_name: row.task_name,
      output_value: row.output_value,
      unit_seconds: row.unit_seconds,
      standard_hours: row.standard_hours,
      notes: row.notes,
      source_file: sourceFile,
      source_key: row.sourceKey,
      created_at: now,
      updated_at: now
    })
    importedCount += 1
  }
  for (const employeeId of new Set(project.employees.map((member) => member.employee_id))) applyWeeklyRollup(project, employeeId)
  project.updated_at = now
  persistProject(state, location, project)
  return { filename: sourceFile, ...parsed, imported_count: importedCount }
}

export function createWeeklyTemplate(projectId) {
  const state = loadState()
  const { project } = getProjectState(state, projectId)
  return {
    schema_version: 6,
    period: { year: project.year, month: project.month, key: archiveKey(project.year, project.month) },
    weekly_entries: project.employees.map((member) => ({ week_start: '', week_end: '', employee_name: member.name, task_name: '', output_value: 0, unit_seconds: 0, notes: '' }))
  }
}

export function projectJsonDocument(projectId) {
  const state = loadState()
  const { project } = getProjectState(state, projectId)
  const archive = {
    id: project.id,
    name: project.name,
    task_name: project.task_name,
    year: project.year,
    month: project.month,
    period_start: project.period_start,
    period_end: project.period_end,
    status: project.status,
    project_type: project.project_type,
    department_id: project.department_id || 'general',
    description: project.description,
    template_id: project.template_id,
    template_name: project.template_name,
    industry: project.industry,
    scoring_policy_id: project.scoring_policy_id || 'workload',
    metric_definitions: project.metric_definitions,
    source: project.source,
    created_at: project.created_at,
    updated_at: project.updated_at,
    employees: project.employees,
    tasks: project.tasks,
    weekly_entries: project.weekly_entries,
    totals: project.totals
  }
  return { schema_version: 1, generated_at: new Date().toISOString(), period: { year: project.year, month: project.month, key: archiveKey(project.year, project.month) }, project: archive }
}

export function projectSummaryDocument(projectId) {
  const state = loadState()
  const { project } = getProjectState(state, projectId)
  return {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    period: { year: project.year, month: project.month, key: archiveKey(project.year, project.month) },
    project: { id: project.id, name: project.name, task_name: project.task_name, year: project.year, month: project.month, status: project.status, project_type: project.project_type, department_id: project.department_id || 'general', description: project.description, template_id: project.template_id, template_name: project.template_name, industry: project.industry, scoring_policy_id: project.scoring_policy_id || 'workload', metric_definitions: project.metric_definitions },
    employees: project.employees.map((member) => ({ id: member.employee_id, employee_id: member.employee_id, name: member.name, department_id: member.department_id || 'general', target_hours: member.target_hours, target_output: member.target_output, output_unit: member.output_unit, result: member.result })),
    totals: project.totals
  }
}

export function employeeJsonDocument(employeeId, year) {
  const state = loadState()
  const employee = state.employees.find((entry) => entry.id === Number(employeeId))
  if (!employee) fail(404, '成员不存在')
  const performance = employeePerformance(employeeId, year)
  const totalHours = performance.reduce((sum, row) => sum + row.total_hours, 0)
  const weightedHours = totalHours
  const weightedCoefficient = weightedHours ? performance.reduce((sum, row) => sum + row.coefficient * row.total_hours, 0) / weightedHours : 0
  return {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    employee,
    performance,
    totals: {
      project_count: performance.length,
      target_hours: performance.reduce((sum, row) => sum + row.target_hours, 0),
      standard_hours: performance.reduce((sum, row) => sum + row.standard_hours, 0),
      followup_count: performance.reduce((sum, row) => sum + row.followup_count, 0),
      followup_hours: performance.reduce((sum, row) => sum + row.followup_hours, 0),
      total_hours: totalHours,
      weighted_coefficient: weightedCoefficient
    }
  }
}

export function projectListOptions() {
  return listProjects().map(({ id, name, task_name, display_title, period_key, year, month, project_type, status, department_id, template_id, template_name, industry, scoring_policy_id, metric_definitions }) => ({ id, name, task_name, display_title, period_key, year, month, project_type, status, department_id, template_id, template_name, industry, scoring_policy_id, metric_definitions }))
}

export function listIndustryTemplates() {
  return INDUSTRY_TEMPLATES.map((template) => ({
    ...template,
    metric_definitions: template.metric_definitions.map((metric) => ({ ...metric }))
  }))
}
