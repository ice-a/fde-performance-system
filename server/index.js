import express from 'express'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEPARTMENTS, PROJECT_TYPE_OPTIONS, STATUS_OPTIONS } from '../shared/app-config.js'
import { DEFAULT_SCORING_POLICY, getScoringPolicy } from '../shared/scoring.js'
import {
  RepositoryError,
  annualReport,
  backupStore,
  batchUpdateWeekly,
  commitWeeklyImport,
  createWeekly,
  createWeeklyTemplate,
  createProject,
  createTask,
  deleteWeekly,
  deleteProject,
  deleteTask,
  employeeJsonDocument,
  employeePerformance,
  getProject,
  initStore,
  listArchives,
  listIndustryTemplates,
  listWeekly,
  listEmployees,
  listProjectWeekly,
  listProjects,
  listResults,
  listTasks,
  monthlyReport,
  previewWeeklyImport,
  projectAnalysis,
  projectJsonDocument,
  projectListOptions,
  projectSummaryDocument,
  readArchive,
  storageStatus,
  trendReport,
  updateWeekly,
  updateEmployee,
  updateProject,
  updateProjectStatus,
  updateResult,
  updateTask,
  validateStore
} from './json-repository.js'

const app = express()
const serverDir = dirname(fileURLToPath(import.meta.url))
const distDir = join(serverDir, '..', 'dist')
const PORT = Number(process.env.PORT) || 3001
const HOST = process.env.HOST || '0.0.0.0'
const VALID_STATUSES = new Set(STATUS_OPTIONS.map((item) => item.id))
const VALID_PROJECT_TYPES = new Set(PROJECT_TYPE_OPTIONS.map((item) => item.id))
const VALID_DEPARTMENTS = new Set(DEPARTMENTS.map((item) => item.id))

app.disable('x-powered-by')
app.use(express.json({ limit: '10mb' }))

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function badRequest(message) {
  throw new HttpError(400, message)
}

function requiredText(value, field) {
  if (typeof value !== 'string' || !value.trim()) badRequest(`${field}不能为空`)
  return value.trim()
}

function optionalText(value, field) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') badRequest(`${field}必须是字符串`)
  return value.trim() || null
}

function numeric(value, field, defaultValue = 0) {
  if (value === undefined || value === null || value === '') return defaultValue
  const number = Number(value)
  if (!Number.isFinite(number)) badRequest(`${field}必须是有效数字`)
  return number
}

function yearNumber(value, field = 'year') {
  const number = Number(value)
  if (!Number.isInteger(number) || number < 1900 || number > 9999) badRequest(`${field}必须是有效年份`)
  return number
}

function monthNumber(value, field = 'month') {
  const number = Number(value)
  if (!Number.isInteger(number) || number < 1 || number > 12) badRequest(`${field}必须是 1 到 12 之间的整数`)
  return number
}

function positiveId(value, field = 'ID') {
  const number = Number(value)
  if (!Number.isInteger(number) || number < 1) badRequest(`${field} 必须是正整数`)
  return number
}

function weekStart(value) {
  const date = requiredText(value, 'week_start')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) badRequest('week_start 必须是 YYYY-MM-DD 格式')
  const parsed = new Date(`${date}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) badRequest('week_start 必须是有效日期')
  if (parsed.getUTCDay() !== 1) badRequest('week_start 必须是周一')
  const end = new Date(parsed)
  end.setUTCDate(end.getUTCDate() + 6)
  return { week_start: date, week_end: end.toISOString().slice(0, 10) }
}

function projectType(value, fallback = 'monthly') {
  if (value === undefined || value === null || value === '') return fallback
  const type = requiredText(value, 'project_type')
  if (!VALID_PROJECT_TYPES.has(type)) badRequest('project_type 必须是 monthly、special 或 temporary')
  return type
}

function projectDescription(value, fallback = '') {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'string') badRequest('description 必须是字符串')
  return value.trim()
}

function departmentId(value, fallback = 'general') {
  if (value === undefined || value === null || value === '') return fallback
  const id = requiredText(value, 'department_id')
  if (!VALID_DEPARTMENTS.has(id)) badRequest(`department_id 必须是：${[...VALID_DEPARTMENTS].join('、')}`)
  return id
}

function weeksValue(value) {
  if (!Array.isArray(value) || value.length !== 5) badRequest('weeks 必须包含 5 个数字')
  return value.map((week, index) => {
    const number = Number(week)
    if (!Number.isFinite(number) || number < 0) badRequest(`weeks[${index}] 必须是非负数字`)
    return number
  })
}

function allowedFields(body, allowed, label) {
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) badRequest(`不支持更新字段 ${key}`)
  }
  void label
}

function projectInput(body, partial = false, current = null) {
  const input = {}
  input.name = body.name === undefined && partial ? current.name : requiredText(body.name, 'name')
  input.year = body.year === undefined && partial ? current.year : yearNumber(body.year)
  input.month = body.month === undefined && partial ? current.month : monthNumber(body.month)
  input.project_type = projectType(body.project_type, partial ? current.project_type : 'monthly')
  input.department_id = departmentId(body.department_id, partial ? current.department_id : 'general')
  input.description = projectDescription(body.description, partial ? current.description : '')
  input.template_id = body.template_id === undefined
    ? (partial ? current.template_id : 'general_workload')
    : requiredText(body.template_id, 'template_id')
  input.period_start = body.period_start === undefined && partial ? current.period_start : optionalText(body.period_start, 'period_start')
  input.period_end = body.period_end === undefined && partial ? current.period_end : optionalText(body.period_end, 'period_end')
  if (input.period_start && input.period_end && input.period_start > input.period_end) badRequest('period_start 不能晚于 period_end')
  if (body.employees !== undefined) {
    if (!Array.isArray(body.employees)) badRequest('employees 必须是数组')
    input.employees = body.employees.map((entry) => {
      if (!entry || typeof entry !== 'object') badRequest('employees 中的每一项必须是对象')
      return {
        name: requiredText(entry.name, '成员姓名'),
        target_hours: numeric(entry.target_hours, `成员 ${entry.name} 的 target_hours`),
        target_output: numeric(entry.target_output, `成员 ${entry.name} 的 target_output`),
        output_unit: optionalText(entry.output_unit, `成员 ${entry.name} 的 output_unit`) || ''
      }
    })
  }
  return input
}

function weeklyInput(body, partial = false, current = null) {
  const input = {}
  input.employee_id = body.employee_id === undefined && partial ? current.employee_id : positiveId(body.employee_id, '成员 ID')
  const dates = body.week_start === undefined && partial
    ? { week_start: current.week_start, week_end: current.week_end }
    : weekStart(body.week_start)
  input.week_start = dates.week_start
  input.week_end = dates.week_end
  input.task_name = body.task_name === undefined && partial ? current.task_name : requiredText(body.task_name, 'task_name')
  input.output_value = body.output_value === undefined && partial ? current.output_value : numeric(body.output_value, 'output_value')
  input.unit_seconds = body.unit_seconds === undefined && partial ? current.unit_seconds : numeric(body.unit_seconds, 'unit_seconds')
  input.notes = body.notes === undefined && partial ? current.notes : (optionalText(body.notes, 'notes') || '')
  if (input.output_value < 0) badRequest('output_value 不能为负数')
  if (input.unit_seconds < 0) badRequest('unit_seconds 不能为负数')
  return input
}

function resultInput(body, current) {
  const input = {}
  for (const key of ['target_hours', 'target_output', 'output_value', 'output_seconds', 'output_items', 'standard_hours', 'followup_count', 'followup_hours']) {
    if (body[key] !== undefined) input[key] = numeric(body[key], key)
  }
  if (body.output_unit !== undefined) input.output_unit = optionalText(body.output_unit, 'output_unit') || ''
  if (body.notes !== undefined) input.notes = optionalText(body.notes, 'notes') || ''
  void current
  return input
}

function downloadJson(response, filename, document) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`)
  response.send(JSON.stringify(document, null, 2))
}

  app.get('/api/health', (_request, response) => {
  response.json({ data: { status: 'ok', timestamp: new Date().toISOString() } })
})

app.get('/api/config', (_request, response) => {
  response.json({ data: { departments: DEPARTMENTS, statuses: STATUS_OPTIONS, project_types: PROJECT_TYPE_OPTIONS, scoring_policy: DEFAULT_SCORING_POLICY } })
})

app.get('/api/employees', (request, response) => {
  const filters = {}
  if (request.query.department_id !== undefined && request.query.department_id !== '') filters.department_id = departmentId(request.query.department_id)
  response.json({ data: listEmployees(filters) })
})

app.put('/api/employees/:id', (request, response) => {
  const id = positiveId(request.params.id, '成员 ID')
  const body = request.body || {}
  const input = {}
  if (body.name !== undefined) input.name = requiredText(body.name, 'name')
  if (body.department_id !== undefined) input.department_id = departmentId(body.department_id)
  if (body.active !== undefined) {
    if (body.active !== 0 && body.active !== 1) badRequest('active 只接受 0 或 1')
    input.active = body.active
  }
  response.json({ data: updateEmployee(id, input) })
})

app.get('/api/employees/:id/performance', (request, response) => {
  const id = positiveId(request.params.id, '成员 ID')

  response.json({ data: employeePerformance(id, year) })
})

app.get('/api/employees/:id/export.json', (request, response) => {
  const id = positiveId(request.params.id, '成员 ID')
  const year = request.query.year === undefined || request.query.year === '' ? undefined : yearNumber(request.query.year)
  const document = employeeJsonDocument(id, year)
  const suffix = year === undefined ? '' : `-${year}`
  downloadJson(response, `${document.employee.name}${suffix}-月度绩效.json`, document)
})

app.get('/api/scoring-rules', (request, response) => {
  const policy = getScoringPolicy(request.query.policy_id || DEFAULT_SCORING_POLICY.id)
  response.json({ data: policy.rules })
})

app.get('/api/weekly', (request, response) => {
  const filters = {}
  if (request.query.year !== undefined && request.query.year !== '') filters.year = yearNumber(request.query.year)
  if (request.query.month !== undefined && request.query.month !== '') filters.month = monthNumber(request.query.month)
  if (request.query.project_id !== undefined && request.query.project_id !== '') filters.project_id = positiveId(request.query.project_id, '项目 ID')
  if (request.query.employee_id !== undefined && request.query.employee_id !== '') filters.employee_id = positiveId(request.query.employee_id, '成员 ID')
  if (request.query.week_start !== undefined && request.query.week_start !== '') filters.week_start = request.query.week_start
  if (request.query.week_end !== undefined && request.query.week_end !== '') filters.week_end = request.query.week_end
  if (request.query.q !== undefined && String(request.query.q).trim()) filters.q = String(request.query.q).trim()
  response.json({ data: listWeekly(filters) })
})

app.get('/api/industry-templates', (_request, response) => {
  response.json({ data: listIndustryTemplates() })
})

app.get('/api/imports/weekly/template.json', (request, response) => {
  const id = positiveId(request.query.project_id, '项目 ID')
  const document = createWeeklyTemplate(id)
  downloadJson(response, `周度记录导入模板-${document.period.key}.json`, document)
})

app.post('/api/imports/weekly/preview', (request, response) => {
  const body = request.body || {}
  const id = positiveId(body.project_id, '项目 ID')
  if (!Object.prototype.hasOwnProperty.call(body, 'document')) badRequest('document 不能为空')
  response.json({ data: previewWeeklyImport(id, body.document) })
})

app.post('/api/imports/weekly/commit', (request, response) => {
  const body = request.body || {}
  const id = positiveId(body.project_id, '项目 ID')
  const mode = requiredText(body.mode, 'mode')
  if (!Object.prototype.hasOwnProperty.call(body, 'document')) badRequest('document 不能为空')
  response.json({ data: commitWeeklyImport(id, mode, body.document) })
})

app.get('/api/project-options', (_request, response) => {
  response.json({ data: projectListOptions() })
})

app.get('/api/projects', (request, response) => {
  const filters = {}
  if (request.query.year !== undefined && request.query.year !== '') filters.year = yearNumber(request.query.year)
  if (request.query.month !== undefined && request.query.month !== '') filters.month = monthNumber(request.query.month)
  if (request.query.id !== undefined && request.query.id !== '') filters.id = positiveId(request.query.id, '项目 ID')
  if (request.query.status !== undefined && request.query.status !== '') {
    const status = String(request.query.status)
    if (!VALID_STATUSES.has(status)) badRequest('status 必须是 draft、processing 或 completed')
    filters.status = status
  }
  if (request.query.department_id !== undefined && request.query.department_id !== '') filters.department_id = departmentId(request.query.department_id)
  if (request.query.q !== undefined && String(request.query.q).trim()) filters.q = String(request.query.q).trim()
  response.json({ data: listProjects(filters) })
})

app.post('/api/projects', (request, response) => {
  const input = projectInput(request.body || {})
  response.status(201).json({ data: createProject(input) })
})

app.get('/api/projects/:id', (request, response) => {
  response.json({ data: getProject(positiveId(request.params.id, '项目 ID')) })
})

app.get('/api/projects/:id/analysis', (request, response) => {
  response.json({ data: projectAnalysis(positiveId(request.params.id, '项目 ID')) })
})

app.get('/api/projects/:id/weekly', (request, response) => {
  response.json({ data: listProjectWeekly(positiveId(request.params.id, '项目 ID')) })
})

app.post('/api/projects/:id/weekly', (request, response) => {
  const id = positiveId(request.params.id, '项目 ID')
  const input = weeklyInput(request.body || {})
  response.status(201).json({ data: createWeekly(id, input) })
})

app.put('/api/weekly/batch', (request, response) => {
  const body = request.body || {}
  if (!Array.isArray(body.ids) || !body.ids.length) badRequest('ids 必须是非空数组')
  const input = { ids: body.ids.map((value) => positiveId(value, '周度记录 ID')) }
  if (body.employee_id !== undefined) input.employee_id = positiveId(body.employee_id, '成员 ID')
  if (body.week_start !== undefined) {
    const dates = weekStart(body.week_start)
    input.week_start = dates.week_start
    input.week_end = dates.week_end
  }
  if (input.employee_id === undefined && input.week_start === undefined) badRequest('至少需要一个调整项：employee_id 或 week_start')
  response.json({ data: batchUpdateWeekly(input) })
})

app.put('/api/weekly/:id', (request, response) => {
  const id = positiveId(request.params.id, '周度记录 ID')
  const body = request.body || {}
  allowedFields(body, ['employee_id', 'week_start', 'task_name', 'output_value', 'unit_seconds', 'notes'], '周度记录')
  const current = listWeekly().find((entry) => entry.id === id)
  if (!current) throw new HttpError(404, '周度记录不存在')
  response.json({ data: updateWeekly(id, weeklyInput(body, true, current)) })
})

app.delete('/api/weekly/:id', (request, response) => {
  const id = positiveId(request.params.id, '周度记录 ID')
  response.json({ data: deleteWeekly(id) })
})

app.put('/api/projects/:id', (request, response) => {
  const id = positiveId(request.params.id, '项目 ID')
  const body = request.body || {}
  const current = getProject(id).project
  const input = projectInput(body, true, current)
  response.json({ data: updateProject(id, input) })
})

app.delete('/api/projects/:id', (request, response) => {
  const id = positiveId(request.params.id, '项目 ID')
  response.json({ data: deleteProject(id) })
})

app.put('/api/projects/:id/status', (request, response) => {
  const id = positiveId(request.params.id, '项目 ID')
  const status = requiredText(request.body?.status, 'status')
  response.json({ data: updateProjectStatus(id, status) })
})

app.get('/api/projects/:id/results', (request, response) => {
  response.json({ data: listResults(positiveId(request.params.id, '项目 ID')) })
})

app.put('/api/results/:id', (request, response) => {
  const id = positiveId(request.params.id, '绩效结果 ID')
  const body = request.body || {}
  allowedFields(body, ['target_hours', 'target_output', 'output_unit', 'output_value', 'output_seconds', 'output_items', 'standard_hours', 'followup_count', 'followup_hours', 'notes'], '绩效结果')
  response.json({ data: updateResult(id, resultInput(body, null)) })
})

app.get('/api/projects/:id/tasks', (request, response) => {
  response.json({ data: listTasks(positiveId(request.params.id, '项目 ID')) })
})

app.post('/api/projects/:id/tasks', (request, response) => {
  const id = positiveId(request.params.id, '项目 ID')
  const body = request.body || {}
  const input = {
    employee_id: positiveId(body.employee_id, '成员 ID'),
    task_name: requiredText(body.task_name, 'task_name'),
    weeks: weeksValue(body.weeks),
    unit_seconds: numeric(body.unit_seconds, 'unit_seconds'),
    difficulty: numeric(body.difficulty, 'difficulty', 1),
    notes: optionalText(body.notes, 'notes') || ''
  }
  if (input.unit_seconds < 0) badRequest('unit_seconds 不能为负数')
  if (input.difficulty < 0) badRequest('difficulty 不能为负数')
  response.status(201).json({ data: createTask(id, input) })
})

app.put('/api/tasks/:id', (request, response) => {
  const id = positiveId(request.params.id, '任务 ID')
  const body = request.body || {}
  allowedFields(body, ['employee_id', 'task_name', 'weeks', 'unit_seconds', 'difficulty', 'notes'], '任务')
  const input = {}
  if (body.employee_id !== undefined) input.employee_id = positiveId(body.employee_id, '成员 ID')
  if (body.task_name !== undefined) input.task_name = requiredText(body.task_name, 'task_name')
  if (body.weeks !== undefined) input.weeks = weeksValue(body.weeks)
  if (body.unit_seconds !== undefined) input.unit_seconds = numeric(body.unit_seconds, 'unit_seconds')
  if (body.difficulty !== undefined) input.difficulty = numeric(body.difficulty, 'difficulty')
  if (body.notes !== undefined) input.notes = optionalText(body.notes, 'notes') || ''
  if (input.unit_seconds !== undefined && input.unit_seconds < 0) badRequest('unit_seconds 不能为负数')
  if (input.difficulty !== undefined && input.difficulty < 0) badRequest('difficulty 不能为负数')
  response.json({ data: updateTask(id, input) })
})

app.delete('/api/tasks/:id', (request, response) => {
  const id = positiveId(request.params.id, '任务 ID')
  response.json({ data: deleteTask(id) })
})

app.get('/api/reports/monthly', (request, response) => {
  const year = yearNumber(request.query.year)
  const month = monthNumber(request.query.month)
  response.json({ data: monthlyReport(year, month) })
})

app.get('/api/reports/annual', (request, response) => {
  const year = yearNumber(request.query.year)
  response.json({ data: annualReport(year) })
})

app.get('/api/reports/trend', (request, response) => {
  const year = yearNumber(request.query.year)
  response.json({ data: trendReport(year) })
})

app.get('/api/months', (_request, response) => {
  response.json({ data: listArchives() })
})

app.get('/api/months/:year/:month', (request, response) => {
  const year = yearNumber(request.params.year)
  const month = monthNumber(request.params.month)
  const document = readArchive(year, month)
  if (!document) throw new HttpError(404, '月度档案不存在')
  response.json({ data: document })
})

app.get('/api/projects/:id/export.json', (request, response) => {
  const id = positiveId(request.params.id, '项目 ID')
  const document = projectJsonDocument(id)
  downloadJson(response, `月度绩效-${document.period.key}-${document.project.name}.json`, document)
})

app.get('/api/projects/:id/summary.json', (request, response) => {
  const id = positiveId(request.params.id, '项目 ID')
  const document = projectSummaryDocument(id)
  downloadJson(response, `项目汇总-${document.period.key}-${document.project.name}.json`, document)
})

app.get('/api/storage/status', (_request, response) => {
  response.json({ data: storageStatus() })
})

app.get('/api/storage/validate', (_request, response) => {
  response.json({ data: validateStore() })
})

app.post('/api/storage/backup', (_request, response) => {
  response.json({ data: backupStore() })
})

if (existsSync(distDir)) {
  app.use(express.static(distDir))
  app.use((request, response, next) => {
    if (request.method !== 'GET' || request.path.startsWith('/api/')) return next()
    response.sendFile(join(distDir, 'index.html'))
  })
}

app.use((request, _response, next) => {
  next(new HttpError(404, `接口不存在：${request.method} ${request.originalUrl}`))
})

app.use((error, _request, response, _next) => {
  const isJsonSyntaxError = error instanceof SyntaxError && error.status === 400 && 'body' in error
  const status = isJsonSyntaxError ? 400 : (error.status || (error instanceof RepositoryError ? error.status : 500))
  if (status >= 500) console.error(error)
  const message = isJsonSyntaxError ? '请求体不是有效的 JSON' : (status >= 500 ? '服务器内部错误' : error.message)
  response.status(status).json({ error: message })
})

initStore()

app.listen(PORT, HOST, () => {
  console.log(`Performance API listening on http://${HOST}:${PORT}`)
})
