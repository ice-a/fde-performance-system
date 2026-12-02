import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { findDetailFile, parseDetailFile, relativeSourcePath } from './legacy/detail-parser.js'
import { DETAIL_TASK_TEMPLATE } from '../shared/industry-templates.js'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(scriptDir, '..')
const dataRoot = resolve(projectRoot, 'data')
const monthlyRoot = join(dataRoot, 'monthly')
const databasePath = resolve(projectRoot, 'data/legacy/sqlite/performance.db')
const dryRun = process.argv.includes('--dry-run')
const SCHEMA_VERSION = 6

function archiveKey(year, month) {
  return `${Number(year)}-${String(Number(month)).padStart(2, '0')}`
}

function parseWeeks(value) {
  if (Array.isArray(value)) return value
  try {
    const parsed = JSON.parse(value || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeJsonAtomic(filePath, value) {
  mkdirSync(dirname(filePath), { recursive: true })
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`
  try {
    writeFileSync(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
    renameSync(temporaryPath, filePath)
  } catch (error) {
    rmSync(temporaryPath, { force: true })
    throw error
  }
}

function loadPreviousArchives() {
  const archives = new Map()
  if (!existsSync(monthlyRoot)) return archives
  for (const name of readdirSync(monthlyRoot)) {
    if (!/^\d{4}-\d{2}\.json$/.test(name)) continue
    try {
      const document = JSON.parse(readFileSync(join(monthlyRoot, name), 'utf8'))
      for (const project of document.projects || []) {
        archives.set(Number(project.id), project)
      }
    } catch {
      // Invalid previous output is replaced from the authoritative SQLite source.
    }
  }
  return archives
}

function resultTotals(results) {
  const totals = {
    employee_count: results.length,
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
  for (const result of results) {
    totals.target_hours += result.target_hours
    totals.output_value += result.output_value
    totals.output_seconds += result.output_seconds
    totals.output_items += result.output_items
    totals.standard_hours += result.standard_hours
    totals.base_standard_hours += result.base_standard_hours
    totals.weekly_standard_hours += result.weekly_standard_hours
    totals.followup_count += result.followup_count
    totals.followup_hours += result.followup_hours
    totals.total_hours += result.total_hours
    weightedHours += result.total_hours
    totals.weighted_coefficient += result.coefficient * result.total_hours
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
    const projectTotals = project.totals.employee_count !== undefined
      ? project.totals
      : resultTotals(project.employees.map((employee) => employee.result).filter(Boolean))
    totals.employee_count += projectTotals.employee_count
    totals.target_hours += projectTotals.target_hours
    totals.output_value += projectTotals.output_value
    totals.output_seconds += projectTotals.output_seconds
    totals.output_items += projectTotals.output_items
    totals.standard_hours += projectTotals.standard_hours
    totals.base_standard_hours += projectTotals.base_standard_hours
    totals.weekly_standard_hours += projectTotals.weekly_standard_hours
    totals.followup_count += projectTotals.followup_count
    totals.followup_hours += projectTotals.followup_hours
    totals.total_hours += projectTotals.total_hours
    totals.weighted_coefficient += projectTotals.weighted_coefficient * projectTotals.total_hours
    weightedHours += projectTotals.total_hours
    totals.task_count += project.tasks.length
    totals.weekly_entry_count += project.weekly_entries.length
  }
  totals.weighted_coefficient = weightedHours ? totals.weighted_coefficient / weightedHours : 0
  return totals
}

function buildLegacyProject(db, project, previousProject) {
  const memberRows = db.prepare(`
    SELECT e.id AS employee_id, e.name, e.active,
           pe.target_hours AS member_target_hours,
           pe.target_output AS member_target_output,
           pe.output_unit AS member_output_unit,
           r.id AS result_id, r.project_id AS result_project_id,
           r.employee_id AS result_employee_id,
           r.target_hours AS result_target_hours,
           r.target_output AS result_target_output,
           r.output_unit AS result_output_unit,
           r.output_value, r.output_seconds, r.output_items,
           r.standard_hours, r.base_standard_hours,
           r.followup_count, r.followup_hours, r.total_hours,
           r.excess_rate, r.coefficient, r.notes
    FROM project_employees pe
    JOIN employees e ON e.id = pe.employee_id
    LEFT JOIN performance_results r
      ON r.project_id = pe.project_id AND r.employee_id = pe.employee_id
    WHERE pe.project_id = ?
    ORDER BY e.name, e.id
  `).all(project.id)

  const employees = memberRows.map((row) => ({
    employee_id: row.employee_id,
    name: row.name,
    active: row.active,
    target_hours: row.member_target_hours,
    target_output: row.member_target_output,
    output_unit: row.member_output_unit,
    result: row.result_id === null ? null : {
      id: row.result_id,
      project_id: row.result_project_id,
      employee_id: row.result_employee_id,
      target_hours: row.result_target_hours,
      target_output: row.result_target_output,
      output_unit: row.result_output_unit,
      output_value: row.output_value,
      output_seconds: row.output_seconds,
      output_items: row.output_items,
      standard_hours: row.standard_hours,
      base_standard_hours: row.base_standard_hours,
      weekly_standard_hours: 0,
      followup_count: row.followup_count,
      followup_hours: row.followup_hours,
      total_hours: row.total_hours,
      excess_rate: row.excess_rate,
      coefficient: row.coefficient,
      notes: row.notes
    }
  }))

  const tasks = db.prepare(`
    SELECT t.*, e.name AS employee_name
    FROM task_entries t
    JOIN employees e ON e.id = t.employee_id
    WHERE t.project_id = ?
    ORDER BY e.name, t.id
  `).all(project.id).map((row) => ({
    id: row.id,
    project_id: row.project_id,
    employee_id: row.employee_id,
    name: row.employee_name,
    employee_name: row.employee_name,
    task_name: row.task_name,
    weeks: parseWeeks(row.weeks_json),
    unit_seconds: row.unit_seconds,
    difficulty: row.difficulty,
    output_seconds: row.output_seconds,
    standard_hours: row.standard_hours,
    notes: row.notes,
    created_at: row.created_at,
    updated_at: row.updated_at
  }))

  const dailyEntries = db.prepare(`
    SELECT COUNT(*) AS count FROM daily_entries WHERE project_id = ?
  `).get(project.id).count

  const detailFile = project.source_file ? findDetailFile(project.source_file) : null
  const parsedDetail = detailFile
    ? parseDetailFile(detailFile, {
      year: project.year,
      month: project.month,
      sourceFile: relativeSourcePath(detailFile)
    })
    : null
  const legacyDetailFile = detailFile
    ? relativeSourcePath(detailFile)
    : previousProject?.source_files?.detail_file || previousProject?.source?.legacy_detail_file || null
  const legacyDetailContent = parsedDetail || previousProject?.detail_content ||
    previousProject?.source?.legacy_detail_content || null
  const results = employees.map((entry) => entry.result).filter(Boolean)

  return {
    id: project.id,
    name: project.name,
    year: project.year,
    month: project.month,
    period_start: project.period_start,
    period_end: project.period_end,
    status: project.status,
    project_type: project.project_type,
    description: project.description,
    created_at: project.created_at,
    updated_at: project.updated_at,
    source: {
      origin: 'json',
      legacy_summary_file: project.source_file || null,
      legacy_detail_file: legacyDetailFile,
      legacy_detail_content: legacyDetailContent
    },
    template_id: DETAIL_TASK_TEMPLATE.id,
    template_name: DETAIL_TASK_TEMPLATE.name,
    industry: DETAIL_TASK_TEMPLATE.industry,
    metric_definitions: DETAIL_TASK_TEMPLATE.metric_definitions.map((metric) => ({ ...metric })),
    employees,
    tasks,
    weekly_entries: [],
    migration_issues: dailyEntries > 0 ? [`原项目 ${project.id} 存在 ${dailyEntries} 条 daily_entries，未自动迁移为周度记录`] : [],
    totals: {
      ...resultTotals(results),
      task_count: tasks.length,
      weekly_entry_count: 0
    }
  }
}

function mergeTaskGroups(taskGroups) {
  return taskGroups.map((group) => {
    const employees = new Map()
    for (const entry of group.employees || []) {
      const current = employees.get(entry.employee_name) || {
        employee_name: entry.employee_name,
        weeks: [0, 0, 0, 0, 0],
        unit_seconds: Number(entry.unit_seconds || 0),
        output_seconds: 0,
        standard_hours: 0
      }
      const weeks = Array.isArray(entry.weeks) ? entry.weeks : []
      for (let index = 0; index < current.weeks.length; index += 1) current.weeks[index] += Number(weeks[index] || 0)
      if (!current.unit_seconds) current.unit_seconds = Number(entry.unit_seconds || 0)
      current.output_seconds += Number(entry.output_seconds || 0)
      current.standard_hours += Number(entry.standard_hours || 0)
      employees.set(entry.employee_name, current)
    }
    return {
      ...group,
      employees: [...employees.values()],
      weeks: (group.weeks || []).map(Number),
      unit_seconds: group.unit_seconds || [],
      output_seconds: Number(group.output_seconds || 0),
      standard_hours: Number(group.standard_hours || 0)
    }
  })
}

function employeeTaskGroups(taskGroups, employeeName) {
  return taskGroups
    .map((group) => {
      const employee = group.employees.find((entry) => entry.employee_name === employeeName)
      return employee ? { group, employee } : null
    })
    .filter(Boolean)
}

function allocateInteger(total, weights) {
  const amount = Math.max(0, Math.trunc(Number(total) || 0))
  const weightTotal = weights.reduce((sum, weight) => sum + Math.max(0, Number(weight) || 0), 0)
  const raw = weights.map((weight) => weightTotal > 0 ? amount * Math.max(0, Number(weight) || 0) / weightTotal : 0)
  const values = raw.map(Math.floor)
  let remainder = amount - values.reduce((sum, value) => sum + value, 0)
  const order = raw.map((value, index) => ({ index, fraction: value - values[index] }))
    .sort((left, right) => right.fraction - left.fraction || left.index - right.index)
  for (let index = 0; index < order.length && remainder > 0; index += 1, remainder -= 1) values[order[index].index] += 1
  return values
}

function allocateDecimal(total, weights) {
  const amount = Math.max(0, Number(total) || 0)
  const weightTotal = weights.reduce((sum, weight) => sum + Math.max(0, Number(weight) || 0), 0)
  const values = weights.map((weight) => weightTotal > 0 ? amount * Math.max(0, Number(weight) || 0) / weightTotal : 0)
  const difference = amount - values.reduce((sum, value) => sum + value, 0)
  if (values.length) values[values.length - 1] += difference
  return values
}

function buildTaskProjects(legacyProject, parsedDetail, now) {
  const taskGroups = mergeTaskGroups((parsedDetail?.task_groups || [])
    .filter((group) => group.task_name && (Number(group.output_seconds) > 0 || Number(group.standard_hours) > 0)))
  if (!taskGroups.length) return []

  const legacyMembers = legacyProject.employees.filter((member) => member.result)
  const legacyByName = new Map(legacyMembers.map((member) => [member.name, member]))
  const groupsByEmployee = new Map()
  for (const member of legacyMembers) {
    groupsByEmployee.set(member.name, employeeTaskGroups(taskGroups, member.name))
  }

  const allocations = new Map()
  for (const member of legacyMembers) {
    const entries = groupsByEmployee.get(member.name) || []
    if (!entries.length) continue
    const result = member.result
    const monthlyOutput = Number(result.output_value || 0)
    const monthlyStandard = Number(result.standard_hours || 0)
    const rawRatios = entries.map(({ employee }) => monthlyOutput > 0
      ? Number(employee.output_seconds || 0) / monthlyOutput
      : monthlyStandard > 0 ? Number(employee.standard_hours || 0) / monthlyStandard : 0)
    const ratioTotal = rawRatios.reduce((sum, ratio) => sum + Math.max(0, ratio), 0)
    const ratios = rawRatios.map((ratio) => ratioTotal > 0 ? Math.max(0, ratio) / ratioTotal : 1 / entries.length)
    const targetHours = allocateDecimal(result.target_hours, ratios)
    const standardHours = allocateDecimal(result.standard_hours, ratios)
    allocations.set(member.name, { entries, ratios, targetHours, standardHours })
  }

  for (const member of legacyMembers) {
    if (allocations.has(member.name)) continue
    const fallbackGroup = taskGroups[0]
    const fallbackEmployee = {
      employee_name: member.name,
      weeks: [0, 0, 0, 0, 0],
      unit_seconds: 0,
      output_seconds: 0,
      standard_hours: 0
    }
    allocations.set(member.name, {
      entries: [{ group: fallbackGroup, employee: fallbackEmployee }],
      ratios: [1],
      targetHours: [Number(member.result.target_hours || 0)],
      standardHours: [Number(member.result.standard_hours || 0)]
    })
  }

  const followupCounts = new Map()
  const followupHours = new Map()
  for (const member of legacyMembers) {
    const allocation = allocations.get(member.name)
    if (!allocation) continue
    const result = member.result
    const countValues = allocateInteger(result.followup_count, allocation.targetHours)
    const hourValues = allocateDecimal(result.followup_hours, allocation.targetHours)
    allocation.entries.forEach(({ group }, index) => {
      const key = `${member.name}\u0000${group.task_name}`
      followupCounts.set(key, countValues[index])
      followupHours.set(key, hourValues[index])
    })
  }

  const weeklyCycles = parsedDetail?.weekly_cycles || []
  return taskGroups.map((group, taskIndex) => {
    const groupEmployees = []
    const seenEmployeeNames = new Set()
    for (const employee of group.employees) {
      const legacy = legacyByName.get(employee.employee_name)
      if (!legacy?.result || seenEmployeeNames.has(employee.employee_name)) continue
      seenEmployeeNames.add(employee.employee_name)
      groupEmployees.push({ employee, legacy })
    }
    for (const member of legacyMembers) {
      if (seenEmployeeNames.has(member.name)) continue
      const allocation = allocations.get(member.name)
      if (!allocation?.entries.some((entry) => entry.group.task_name === group.task_name)) continue
      seenEmployeeNames.add(member.name)
      groupEmployees.push({
        employee: allocation.entries.find((entry) => entry.group.task_name === group.task_name).employee,
        legacy: member
      })
    }
    const employees = groupEmployees.map(({ employee, legacy }, employeeIndex) => {
      const allocation = allocations.get(legacy.name)
      const allocationIndex = allocation.entries.findIndex((entry) => entry.group.task_name === group.task_name)
      const result = legacy.result
      const targetHours = allocation.targetHours[allocationIndex]
      const standardHours = allocation.standardHours[allocationIndex]
      const followupCount = followupCounts.get(`${legacy.name}\u0000${group.task_name}`) || 0
      const followupHour = followupHours.get(`${legacy.name}\u0000${group.task_name}`) || 0
      const totalHours = standardHours + followupHour
      const excessRate = targetHours > 0 ? (totalHours - targetHours) / targetHours : 0
      return {
        employee_id: legacy.employee_id,
        name: legacy.name,
        target_hours: targetHours,
        target_output: 0,
        output_unit: '秒',
        result: {
          id: 0,
          project_id: legacy.id * 1000 + taskIndex + 1,
          employee_id: legacy.employee_id,
          employee_name: legacy.name,
          target_hours: targetHours,
          target_output: 0,
          output_unit: '秒',
          output_value: Number(employee.output_seconds || 0),
          output_seconds: Number(employee.output_seconds || 0),
          output_items: (employee.weeks || []).reduce((sum, week) => sum + Number(week || 0), 0),
          standard_hours: standardHours,
          base_standard_hours: standardHours,
          weekly_standard_hours: 0,
          followup_count: followupCount,
          followup_hours: followupHour,
          total_hours: totalHours,
          excess_rate: excessRate,
          coefficient: result.coefficient,
          notes: '由 Detail task_name 拆分'
        }
      }
    })

    const projectId = legacyProject.id * 1000 + taskIndex + 1
    const tasks = groupEmployees.map(({ employee }, employeeIndex) => ({
      id: 0,
      project_id: projectId,
      employee_id: employees[employeeIndex].employee_id,
      name: employees[employeeIndex].name,
      employee_name: employees[employeeIndex].name,
      task_name: group.task_name,
      weeks: Array.isArray(employee.weeks) ? employee.weeks.map(Number) : [],
      unit_seconds: Number(employee.unit_seconds || 0),
      difficulty: 1,
      output_seconds: Number(employee.output_seconds || 0),
      standard_hours: employees[employeeIndex].result.standard_hours,
      notes: '',
      created_at: now,
      updated_at: now
    }))
    const relatedCycles = weeklyCycles.filter((cycle) => (cycle.tasks || []).some((task) => task.task_name === group.task_name))
    const starts = relatedCycles.map((cycle) => cycle.start_date).filter(Boolean).sort()
    const ends = relatedCycles.map((cycle) => cycle.end_date).filter(Boolean).sort()
    const results = employees.map((employee) => employee.result)
    return {
      id: projectId,
      name: group.task_name,
      task_name: group.task_name,
      year: legacyProject.year,
      month: legacyProject.month,
      period_start: starts[0] || null,
      period_end: ends[ends.length - 1] || null,
      status: 'completed',
      project_type: 'monthly',
      description: '由 Detail task_name 拆分',
      created_at: now,
      updated_at: now,
      source: {
        origin: 'json',
        legacy_summary_file: legacyProject.source?.legacy_summary_file || null,
        legacy_detail_file: legacyProject.source?.legacy_detail_file || null,
        legacy_task_name: group.task_name,
        legacy_task: {
          task_name: group.task_name,
          employees: group.employees,
          weeks: group.weeks,
          unit_seconds: group.unit_seconds,
          output_seconds: group.output_seconds,
          standard_hours: group.standard_hours
        },
        legacy_cycles: relatedCycles
      },
      template_id: DETAIL_TASK_TEMPLATE.id,
      template_name: DETAIL_TASK_TEMPLATE.name,
      industry: DETAIL_TASK_TEMPLATE.industry,
      metric_definitions: DETAIL_TASK_TEMPLATE.metric_definitions.map((metric) => ({ ...metric })),
      employees,
      tasks,
      weekly_entries: [],
      totals: {
        ...resultTotals(results),
        task_count: tasks.length,
        weekly_entry_count: 0
      }
    }
  })
}

function migrate() {
  if (!existsSync(databasePath)) {
    throw new Error(`找不到 SQLite 数据源：${databasePath}`)
  }

  const db = new DatabaseSync(databasePath, { readOnly: true })
  try {
    const previousProjects = loadPreviousArchives()
    const now = new Date().toISOString()
    const employeeRows = db.prepare('SELECT id, name, active FROM employees ORDER BY id').all()
    const projectRows = db.prepare('SELECT * FROM projects ORDER BY year, month, id').all()
    const periods = db.prepare('SELECT DISTINCT year, month FROM projects ORDER BY year, month').all()
    const projectsByPeriod = new Map()
    const migrationIssues = []
    let resultId = 1
    let taskId = 1

    for (const project of projectRows) {
      const key = archiveKey(project.year, project.month)
      const legacyProject = buildLegacyProject(db, project, previousProjects.get(Number(project.id)))
      migrationIssues.push(...(legacyProject.migration_issues || []))
      const taskProjects = buildTaskProjects(legacyProject, legacyProject.source?.legacy_detail_content, now)
      for (const taskProject of taskProjects) {
        for (const employee of taskProject.employees) employee.result.id = resultId++
        for (const task of taskProject.tasks) task.id = taskId++
      }
      if (!projectsByPeriod.has(key)) projectsByPeriod.set(key, [])
      projectsByPeriod.get(key).push({ legacyProject, taskProjects })
    }

    const archiveStats = []
    let projectCount = 0
    let resultCount = 0
    let taskCount = 0
    for (const period of periods) {
      const key = archiveKey(period.year, period.month)
      const entries = projectsByPeriod.get(key) || []
      const legacyProject = entries[0]?.legacyProject || null
      const projects = entries.flatMap((entry) => entry.taskProjects)
      const document = {
        schema_version: SCHEMA_VERSION,
        period: { year: Number(period.year), month: Number(period.month), key },
        generated_at: now,
        legacy_monthly_summary: legacyProject,
        projects,
        totals: {
          ...(legacyProject?.totals || monthlyTotals(projects)),
          task_count: projects.reduce((sum, project) => sum + project.tasks.length, 0),
          weekly_entry_count: projects.reduce((sum, project) => sum + project.weekly_entries.length, 0),
          template_ids: [...new Set(projects.map((project) => project.template_id))],
          template_names: [...new Set(projects.map((project) => project.template_name))]
        }
      }
      if (!dryRun) writeJsonAtomic(join(monthlyRoot, `${key}.json`), document)
      projectCount += projects.length
      resultCount += projects.reduce((sum, project) => sum + project.employees.length, 0)
      taskCount += projects.reduce((sum, project) => sum + project.tasks.length, 0)
      archiveStats.push({
        key,
        legacy_projects: entries.length,
        projects: projects.length,
        employees: document.totals.employee_count,
        tasks: projects.reduce((sum, project) => sum + project.tasks.length, 0),
        weekly_entries: projects.reduce((sum, project) => sum + project.weekly_entries.length, 0),
        templates: [...new Set(projects.map((project) => project.template_name))],
        template_ids: [...new Set(projects.map((project) => project.template_id))],
        total_hours: document.totals.total_hours
      })
    }

    const employeeDocument = {
      schema_version: 1,
      updated_at: now,
      employees: employeeRows.map((row) => ({
        id: row.id,
        name: row.name,
        active: row.active
      }))
    }

    const counts = {
      projects: projectCount,
      legacy_monthly_projects: projectRows.length,
      employees: employeeRows.length,
      months: periods.length,
      results: resultCount,
      tasks: taskCount,
      weekly_entries: 0
    }

    const previousManifestPath = join(dataRoot, 'manifest.json')
    let createdAt = now
    let lastBackupAt = null
    if (existsSync(previousManifestPath)) {
      try {
        const previousManifest = JSON.parse(readFileSync(previousManifestPath, 'utf8'))
        createdAt = previousManifest.created_at || now
        lastBackupAt = previousManifest.last_backup_at || null
      } catch {
        // A malformed manifest is replaced by a valid migration manifest.
      }
    }
    const manifest = {
      schema_version: SCHEMA_VERSION,
      storage: 'json',
      created_at: createdAt,
      updated_at: now,
      counts,
      template_counts: archiveStats.reduce((result, archive) => {
        for (const template of archive.template_ids) result[template] = (result[template] || 0) + archive.projects
        return result
      }, {}),
      template_name_counts: archiveStats.reduce((result, archive) => {
        for (const template of archive.templates) result[template] = (result[template] || 0) + archive.projects
        return result
      }, {}),
      migration_issues: migrationIssues,
      last_backup_at: lastBackupAt
    }

    if (!dryRun) {
      writeJsonAtomic(join(dataRoot, 'employees.json'), employeeDocument)
      writeJsonAtomic(previousManifestPath, manifest)
      if (existsSync(monthlyRoot)) {
        const expectedFiles = new Set(periods.map((period) => `${archiveKey(period.year, period.month)}.json`))
        for (const name of readdirSync(monthlyRoot)) {
          if (/^\d{4}-\d{2}\.json$/.test(name) && !expectedFiles.has(name)) {
            rmSync(join(monthlyRoot, name), { force: true })
          }
        }
      }
    }

    console.log(dryRun ? 'JSON 迁移预览完成（未写入文件）' : 'JSON 迁移完成')
    console.log(`数据源：${databasePath}`)
    console.log(`输出目录：${dataRoot}`)
    console.log(`统计：task 项目 ${counts.projects}，原始月度项目 ${counts.legacy_monthly_projects}，月份 ${counts.months}，员工 ${counts.employees}，绩效 ${counts.results}，任务 ${counts.tasks}`)
    console.table(archiveStats)
    if (migrationIssues.length) {
      console.warn(`迁移提示：${migrationIssues.length} 条旧 daily_entries 未自动迁移为周度记录。`)
      console.table(migrationIssues.map((message) => ({ message })))
    }
    if (dryRun) console.log('提示：去掉 --dry-run 可执行实际迁移。')
  } finally {
    db.close()
  }
}

try {
  migrate()
} catch (error) {
  console.error(`迁移失败：${error.message}`)
  process.exitCode = 1
}
