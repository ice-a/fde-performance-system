import { existsSync, readdirSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import XLSX from 'xlsx'

const scriptDir = dirname(fileURLToPath(import.meta.url))
export const SOURCE_ROOT = resolve(scriptDir, '../../..')

function text(value) {
  return value === null || value === undefined ? '' : String(value).trim()
}

function number(value, fallback = 0) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}

function normalizedPath(filePath) {
  return filePath.replace(/\\/g, '/')
}

function canonicalTaskName(value) {
  return text(value).replace(/\s+/g, ' ').replace(/[（(]\d+[）)]$/, '').trim()
}

function trimRow(row) {
  const values = Array.isArray(row) ? [...row] : []
  while (values.length && values[values.length - 1] === null) values.pop()
  return values
}

function workbookSheets(workbook) {
  return workbook.SheetNames.map((sheetName) => ({
    sheetName,
    rows: XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
      header: 1,
      raw: true,
      defval: null,
      blankrows: true
    }).map(trimRow)
  }))
}

function headerIndexes(row) {
  return row.map((cell, index) => ({ value: text(cell), index }))
}

function findHeader(row, predicate) {
  return headerIndexes(row).find((entry) => entry.value && predicate(entry.value))?.index ?? -1
}

function weekHeaderIndexes(row) {
  return ['第一周', '第二周', '第三周', '第四周', '第五周']
    .map((label) => findHeader(row, (value) => value.includes(label)))
}

function isSpecialRow(value) {
  return ['汇总', '合计', '总计', '全部汇总', '/', '备注'].includes(text(value))
}

function parseTotals(sheets, issues) {
  const totals = new Map()
  for (const sheet of sheets) {
    const headerIndex = sheet.rows.findIndex((row) => {
      const headers = row.map(text)
      return headers.some((value) => value.includes('姓名')) && (
        headers.some((value) => value.includes('需求跟进数量')) ||
        headers.some((value) => value.includes('总计'))
      )
    })
    if (headerIndex < 0) continue
    const headers = sheet.rows[headerIndex].map(text)
    const outputIndex = headers.findIndex((value) => value.includes('产出量'))
    const standardIndex = headers.findIndex((value) => value.includes('产出标准工时'))
    const followupCountIndex = headers.findIndex((value) => value.includes('需求跟进数量'))
    const followupHoursIndex = headers.findIndex((value) => value.includes('需求跟进附加工时'))
    const totalHoursIndex = headers.findIndex((value) => value === '总计' || value.includes('总计工时'))
    const nameIndex = headers.findIndex((value) => value.includes('姓名'))

    for (const row of sheet.rows.slice(headerIndex + 1)) {
      const name = text(row[nameIndex])
      if (!name || isSpecialRow(name)) break
      if (name.startsWith('/') || name.startsWith('备注')) break
      if (totals.has(name)) continue
      const total = {
        employee_name: name,
        output_value: outputIndex >= 0 ? number(row[outputIndex]) : 0,
        standard_hours: standardIndex >= 0 ? number(row[standardIndex]) : 0,
        followup_count: followupCountIndex >= 0 ? number(row[followupCountIndex]) : 0,
        followup_hours: followupHoursIndex >= 0 ? number(row[followupHoursIndex]) : 0,
        total_hours: totalHoursIndex >= 0 ? number(row[totalHoursIndex]) : 0
      }
      if (Object.entries(total).some(([key, value]) => key !== 'employee_name' && Number(value) !== 0)) {
        totals.set(name, total)
      }
    }
  }
  if (!totals.size) issues.push({ sheet_name: '', message: '未识别到可用的员工合计统计' })
  return [...totals.values()]
}

function parseWeeklySummaries(sheets) {
  const summaries = new Map()
  for (const sheet of sheets) {
    const candidates = []
    sheet.rows.forEach((row, index) => {
      const weeks = weekHeaderIndexes(row)
      if (!weeks.every((weekIndex) => weekIndex >= 0) || text(row[0]) !== '月度周数') return
      const targetIndex = findHeader(row, (value) => value.includes('工作目标'))
      const totalDaysIndex = findHeader(row, (value) => value === '共计' || value === '合计')
      candidates.push({ index, weeks, targetIndex, totalDaysIndex })
    })
    for (const candidate of candidates) {
      const { index: headerIndex, weeks, targetIndex, totalDaysIndex } = candidate
      for (const dataRow of sheet.rows.slice(headerIndex + 1)) {
        const name = text(dataRow[0])
        if (!name || isSpecialRow(name) || name === '当前任务') break
        if (text(dataRow[1]).includes('周')) break
        const values = weeks.map((weekIndex) => number(dataRow[weekIndex]))
        if (!values.some(Boolean) && targetIndex < 0) break
        const totalDays = totalDaysIndex >= 0 ? number(dataRow[totalDaysIndex]) : values.reduce((sum, value) => sum + value, 0)
        if (!summaries.has(name)) {
          summaries.set(name, {
            employee_name: name,
            weeks: values,
            total_days: totalDays,
            target_hours: targetIndex >= 0 ? number(dataRow[targetIndex]) : 0
          })
        }
      }
      if (summaries.size) break
    }
    if (summaries.size) break
  }
  return [...summaries.values()]
}

function precedingTaskName(rows, headerIndex) {
  for (let cursor = headerIndex - 1; cursor >= 0; cursor -= 1) {
    const candidate = text(rows[cursor][0])
    if (!candidate) continue
    if (candidate === '当前任务' || candidate === '月度周数' || candidate === '汇总' || candidate === '合计') continue
    return candidate
  }
  return ''
}

function parseModernTasks(sheets) {
  const tasks = []
  for (const sheet of sheets) {
    for (let headerIndex = 0; headerIndex < sheet.rows.length; headerIndex += 1) {
      const row = sheet.rows[headerIndex]
      const weeks = weekHeaderIndexes(row)
      if (!weeks.every((index) => index >= 0) || text(row[0]) !== '月度周数') continue
      const taskName = canonicalTaskName(precedingTaskName(sheet.rows, headerIndex))
      if (!taskName) continue
      const unitIndex = findHeader(row, (value) => value.includes('需要') || value.includes('均速') || value.includes('花费时间'))
      if (unitIndex < 0) continue
      const standardIndex = findHeader(row, (value) => value.includes('标准工时') || value === '工时')
      for (const dataRow of sheet.rows.slice(headerIndex + 1)) {
        const name = text(dataRow[0])
        if (!name || isSpecialRow(name)) break
        const values = weeks.map((index) => number(dataRow[index]))
        const unitSeconds = unitIndex >= 0 ? number(dataRow[unitIndex]) : 0
        if (!values.some(Boolean) && !unitSeconds) break
        const computedSeconds = values.reduce((sum, value) => sum + value, 0) * unitSeconds
        const outputSeconds = computedSeconds
        const standardHours = standardIndex >= 0 && number(dataRow[standardIndex]) > 0
          ? number(dataRow[standardIndex])
          : outputSeconds / 3600
        if (!values.some(Boolean) && outputSeconds === 0 && standardHours === 0) continue
        tasks.push({
          task_name: taskName,
          employee_name: name,
          weeks: values,
          unit_seconds: unitSeconds,
          output_seconds: outputSeconds,
          standard_hours: standardHours
        })
      }
    }
  }
  return tasks
}

function parseLegacyTasks(sheets) {
  const tasks = []
  for (const sheet of sheets) {
    const headerIndex = sheet.rows.findIndex((row) => {
      const headers = row.map(text)
      return headers.some((value) => value.includes('任务名称')) &&
        headers.some((value) => value.includes('姓名')) &&
        headers.some((value) => value.includes('产出量单位')) &&
        headers.some((value) => value.includes('产出标准工时') || value.includes('难度系数') || value.includes('产出量*单位工时'))
    })
    if (headerIndex < 0) continue
    const headers = sheet.rows[headerIndex].map(text)
    const taskIndex = headers.findIndex((value) => value.includes('任务名称'))
    const employeeIndex = headers.findIndex((value) => value.includes('姓名'))
    const unitIndex = headers.findIndex((value) => value.includes('产出量单位'))
    const unitSecondsIndex = headers.findIndex((value) => value.includes('单位工时') && !value.includes('产出量*'))
    const standardIndex = headers.findIndex((value) => value.includes('产出标准工时'))
    const computedStandardIndex = headers.findIndex((value) => value.includes('产出量*单位工时'))
    const computedHoursIndex = headers.findIndex((value) => value === '产出量*单位工时*难度系数/3600' || value.includes('难度系数/3600'))
    const outputValueIndex = headers.findIndex((value) => value.includes('产出量') && !value.includes('单位'))
    let taskName = ''
    for (const row of sheet.rows.slice(headerIndex + 1)) {
      const rowTaskName = text(row[taskIndex])
      if (rowTaskName && !isSpecialRow(rowTaskName)) taskName = canonicalTaskName(rowTaskName)
      const employeeName = text(row[employeeIndex])
      if (!employeeName || isSpecialRow(employeeName) || employeeName.startsWith('/')) continue
      if (!/^[\u4e00-\u9fa5·]{2,8}$/.test(employeeName)) continue
      if (!taskName) continue
      const outputValue = outputValueIndex >= 0 ? number(row[outputValueIndex]) : 0
      const unitSeconds = unitSecondsIndex >= 0 ? number(row[unitSecondsIndex]) : 0
      let standardHours = standardIndex >= 0
        ? number(row[standardIndex])
        : computedHoursIndex >= 0
          ? number(row[computedHoursIndex])
          : computedStandardIndex >= 0 ? number(row[computedStandardIndex]) : 0
      let computedSeconds = 0
      if (computedStandardIndex >= 0 && standardIndex < 0) {
        const candidate = number(row[computedStandardIndex])
        const nextValue = number(row[computedStandardIndex + 1])
        if (candidate > 10000 && nextValue > 0 && nextValue < candidate) {
          computedSeconds = candidate
          standardHours = nextValue
        }
      }
      if (!outputValue && !unitSeconds && !standardHours) continue
      if (!Number.isFinite(outputValue) || outputValue < 0 || !Number.isFinite(unitSeconds) || unitSeconds < 0) continue
      const outputSeconds = computedSeconds > 0 ? computedSeconds : standardHours > 0 ? standardHours * 3600 : outputValue * unitSeconds
      if (!outputSeconds && !standardHours) continue
      tasks.push({
        task_name: taskName,
        employee_name: employeeName,
        weeks: [0, 0, 0, 0, 0],
        unit_seconds: unitSeconds,
        output_seconds: outputSeconds,
        standard_hours: standardHours
      })
    }
  }
  return tasks
}

function buildTaskGroups(tasks) {
  const groups = new Map()
  for (const task of tasks) {
    const group = groups.get(task.task_name) || {
      task_name: task.task_name,
      employees: [],
      weeks: [0, 0, 0, 0, 0],
      unit_seconds: [],
      output_seconds: 0,
      standard_hours: 0
    }
    task.weeks.forEach((value, index) => { group.weeks[index] += Number(value || 0) })
    group.employees.push({
      employee_name: task.employee_name,
      weeks: task.weeks,
      unit_seconds: task.unit_seconds,
      output_seconds: task.output_seconds,
      standard_hours: task.standard_hours
    })
    group.output_seconds += task.output_seconds
    group.standard_hours += task.standard_hours
    if (task.unit_seconds > 0 && !group.unit_seconds.includes(task.unit_seconds)) group.unit_seconds.push(task.unit_seconds)
    groups.set(task.task_name, group)
  }
  return [...groups.values()].filter((group) => group.output_seconds > 0 || group.standard_hours > 0)
}

function buildWeeklyCycles(tasks, periods) {
  const cycles = periods.map((period, index) => ({
    cycle_index: index + 1,
    label: period.label,
    start_date: period.start_date,
    end_date: period.end_date,
    tasks: [],
    output_seconds: 0,
    standard_hours: 0
  }))
  for (const task of tasks) {
    task.weeks.forEach((quantity, weekIndex) => {
      const count = Number(quantity || 0)
      if (count <= 0) return
      const cycle = cycles[weekIndex]
      if (!cycle) return
      const outputSeconds = count * task.unit_seconds
      const standardHours = outputSeconds / 3600
      let group = cycle.tasks.find((item) => item.task_name === task.task_name)
      if (!group) {
        group = { task_name: task.task_name, employees: [], output_seconds: 0, standard_hours: 0 }
        cycle.tasks.push(group)
      }
      group.employees.push({
        employee_name: task.employee_name,
        quantity: count,
        unit_seconds: task.unit_seconds,
        output_seconds: outputSeconds,
        standard_hours: standardHours
      })
      group.output_seconds += outputSeconds
      group.standard_hours += standardHours
      cycle.output_seconds += outputSeconds
      cycle.standard_hours += standardHours
    })
  }
  return cycles.filter((cycle) => cycle.tasks.length > 0 || cycle.output_seconds > 0 || cycle.standard_hours > 0)
}

function isoDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString().slice(0, 10)
}

function parseDateParts(label, fallbackYear, fallbackMonth) {
  const matches = [...label.matchAll(/(\d{1,2})[./-](\d{1,2})/g)]
  if (!matches.length) return []
  return matches.slice(0, 2).map((match) => {
    const month = Number(match[1])
    const day = Number(match[2])
    let year = fallbackYear
    if (month < fallbackMonth && fallbackMonth === 12) year += 1
    return { year, month, day }
  })
}

function parseWorkPeriods(sheets, year, month) {
  const periods = new Map()
  for (const sheet of sheets) {
    for (const row of sheet.rows) {
      for (const value of row) {
        const label = text(value)
        if (!label || !/[-—~～]/.test(label)) continue
        const parts = parseDateParts(label, year, month)
        if (parts.length < 2) continue
        const start = isoDate(parts[0].year, parts[0].month, parts[0].day)
        const end = isoDate(parts[1].year, parts[1].month, parts[1].day)
        if (!start || !end) continue
        periods.set(label, { label, start_date: start, end_date: end })
      }
    }
  }
  return [...periods.values()]
}

export function parseDetailFile(filePath, options = {}) {
  const sourceFile = options.sourceFile || normalizedPath(relative(SOURCE_ROOT, filePath))
  const result = {
    schema_version: 2,
    source_file: normalizedPath(sourceFile),
    sheet_names: [],
    work_periods: [],
    weekly_employee_summary: [],
    weekly_cycles: [],
    tasks: [],
    task_groups: [],
    totals: [],
    raw_sheets: [],
    issues: []
  }

  if (!existsSync(filePath)) {
    result.issues.push({ sheet_name: '', message: 'Detail 文件不存在或无法访问' })
    return result
  }

  let sheets = []
  try {
    const workbook = XLSX.readFile(filePath, { cellDates: false, cellFormula: true })
    sheets = workbookSheets(workbook)
  } catch (error) {
    result.issues.push({ sheet_name: '', message: `无法读取 Detail 工作簿：${error.message}` })
    return result
  }

  result.sheet_names = sheets.map((sheet) => sheet.sheetName)
  result.raw_sheets = sheets.map((sheet) => ({ sheet_name: sheet.sheetName, rows: sheet.rows }))
  result.work_periods = parseWorkPeriods(sheets, Number(options.year), Number(options.month))
  result.weekly_employee_summary = parseWeeklySummaries(sheets)
  result.tasks = parseModernTasks(sheets)
  if (!result.tasks.length) result.tasks = parseLegacyTasks(sheets)
  result.task_groups = buildTaskGroups(result.tasks)
  result.weekly_cycles = buildWeeklyCycles(result.tasks, result.work_periods)
  result.totals = parseTotals(sheets, result.issues)

  if (!result.weekly_employee_summary.length) {
    result.issues.push({ sheet_name: '', message: '未识别到可用的月度周数汇总' })
  }
  if (!result.tasks.length) {
    result.issues.push({ sheet_name: '', message: '未识别到可用的任务明细' })
  }
  return result
}

export function findDetailFile(summaryFile) {
  const absoluteSummary = resolve(SOURCE_ROOT, summaryFile)
  const directory = dirname(absoluteSummary)
  if (!existsSync(directory)) return null
  const base = basename(absoluteSummary, '.xlsx')
  const direct = join(directory, `${base}_detail.xlsx`)
  if (existsSync(direct)) return direct
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.xlsx')) return false
      const lower = entry.name.toLowerCase()
      return lower.includes('detail') || entry.name.includes('附加')
    })
    .map((entry) => join(directory, entry.name))
    .sort()[0] || null
}

export function relativeSourcePath(filePath) {
  return normalizedPath(relative(SOURCE_ROOT, filePath))
}
