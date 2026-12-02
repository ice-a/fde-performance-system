import { existsSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import XLSX from 'xlsx'
import { coefficientForRate } from '../../shared/scoring.js'
import { closeDatabase, getDb, initDatabase, transaction } from './sqlite.js'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const dataRoot = resolve(scriptDir, '../../..')
const dryRun = process.argv.includes('--dry-run')
const reset = process.argv.includes('--reset')

function text(value) {
  return value === null || value === undefined ? '' : String(value).trim()
}

function number(value, fallback = 0) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}

function workbookRows(filePath) {
  const workbook = XLSX.readFile(filePath, { cellDates: false, cellFormula: true })
  return workbook.SheetNames.map((sheetName) => ({
    sheetName,
    rows: XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
      header: 1,
      raw: true,
      defval: null,
      blankrows: false
    })
  }))
}

function findHeaderIndex(rows, required) {
  return rows.findIndex((row) => row.some((cell) => text(cell).includes(required)))
}

function parseSummary(filePath) {
  const sheets = workbookRows(filePath)
  for (const sheet of sheets) {
    const headerIndex = sheet.rows.findIndex((row) => (
      row.some((cell) => text(cell).includes('姓名')) &&
      row.some((cell) => text(cell).includes('工作目标'))
    ))
    if (headerIndex < 0) continue

    const headers = sheet.rows[headerIndex].map(text)
    const indexOf = (predicate) => headers.findIndex(predicate)
    const nameIndex = indexOf((value) => value.includes('姓名'))
    const targetIndex = indexOf((value) => value.includes('工作目标'))
    const outputIndexes = headers.map((value, index) => value.includes('产出量') ? index : -1).filter((index) => index >= 0)
    const standardIndex = indexOf((value) => value.includes('完成情况'))
    const excessIndex = indexOf((value) => value.includes('超出'))
    const coefficientIndex = indexOf((value) => value.includes('评分系数'))
    if (nameIndex < 0 || targetIndex < 0 || standardIndex < 0) continue

    const results = []
    for (const row of sheet.rows.slice(headerIndex + 1)) {
      const name = text(row[nameIndex])
      if (!name || name === '姓名' || name === '合计' || name === '汇总') break
      if (name.startsWith('/') || name.startsWith('备注')) break

      const primaryOutputIndex = outputIndexes[0] ?? -1
      const outputValue = primaryOutputIndex >= 0 ? number(row[primaryOutputIndex]) : 0
      const outputHeader = primaryOutputIndex >= 0 ? headers[primaryOutputIndex] : ''
      const outputSeconds = outputHeader.includes('秒') ? outputValue : 0
      const outputItems = outputHeader.includes('秒')
        ? outputIndexes.slice(1).reduce((sum, index) => sum + number(row[index]), 0)
        : outputIndexes.slice(1).reduce((sum, index) => sum + number(row[index]), outputValue)

      results.push({
        name,
        target_hours: number(row[targetIndex]),
        output_value: outputValue,
        output_seconds: outputSeconds,
        output_items: outputItems,
        standard_hours: number(row[standardIndex]),
        followup_count: 0,
        followup_hours: 0,
        total_hours: 0,
        excess_rate: excessIndex >= 0 ? number(row[excessIndex]) : 0,
        coefficient: coefficientIndex >= 0 ? number(row[coefficientIndex], 1) : 1
      })
      if (results.length >= 100) break
    }
    if (results.length) return { results, sheetName: sheet.sheetName }
  }
  return null
}

function parseDetail(filePath, employeeNames) {
  if (!filePath || !existsSync(filePath)) return { totals: new Map(), tasks: [] }
  const sheets = workbookRows(filePath)
  const totals = new Map()
  const tasks = []

  for (const sheet of sheets) {
    const rows = sheet.rows
    const totalHeaderIndex = rows.findIndex((row) => (
      row.some((cell) => text(cell).includes('姓名')) &&
      row.some((cell) => text(cell).includes('需求跟进数量'))
    ))
    if (totalHeaderIndex >= 0) {
      const headers = rows[totalHeaderIndex].map(text)
      const nameIndex = headers.findIndex((value) => value.includes('姓名'))
      const followupCountIndex = headers.findIndex((value) => value.includes('需求跟进数量'))
      const followupHoursIndex = headers.findIndex((value) => value.includes('需求跟进附加工时'))
      const totalHoursIndex = headers.findIndex((value) => value.includes('总计'))
      const outputIndex = headers.findIndex((value) => value.includes('产出量'))
      const standardIndex = headers.findIndex((value) => value.includes('产出标准工时'))

      for (const row of rows.slice(totalHeaderIndex + 1)) {
        const name = text(row[nameIndex])
        if (!employeeNames.has(name)) break
        totals.set(name, {
          followup_count: followupCountIndex >= 0 ? number(row[followupCountIndex]) : 0,
          followup_hours: followupHoursIndex >= 0 ? number(row[followupHoursIndex]) : 0,
          total_hours: totalHoursIndex >= 0 ? number(row[totalHoursIndex]) : 0,
          output_value: outputIndex >= 0 ? number(row[outputIndex]) : 0,
          standard_hours: standardIndex >= 0 ? number(row[standardIndex]) : 0
        })
      }
    }

    for (let headerIndex = 0; headerIndex < rows.length; headerIndex += 1) {
      const headers = rows[headerIndex].map(text)
      const unitIndex = headers.findIndex((value) => value.includes('一份需要的时长'))
      if (unitIndex < 0 || !headers.includes('月度周数')) continue

      let taskName = ''
      for (let cursor = headerIndex - 1; cursor >= 0; cursor -= 1) {
        const candidate = text(rows[cursor][0])
        if (!candidate) continue
        if (candidate === '当前任务' || candidate === '月度周数' || candidate === '汇总') continue
        taskName = candidate
        break
      }
      if (!taskName) continue

      const weekIndexes = ['第一周', '第二周', '第三周', '第四周', '第五周']
        .map((label) => headers.findIndex((value) => value.includes(label)))
      const totalIndex = headers.findIndex((value) => value === '汇总')
      let matchedEmployees = 0
      for (const row of rows.slice(headerIndex + 1)) {
        const name = text(row[0])
        if (!employeeNames.has(name)) {
          if (matchedEmployees > 0) break
          continue
        }
        const weeks = weekIndexes.map((index) => index >= 0 ? number(row[index]) : 0)
        const unitSeconds = number(row[unitIndex])
        const outputSeconds = totalIndex >= 0 ? number(row[totalIndex]) : weeks.reduce((sum, value) => sum + value, 0) * unitSeconds
        tasks.push({
          employee_name: name,
          task_name: taskName,
          weeks,
          unit_seconds: unitSeconds,
          difficulty: 1,
          output_seconds: outputSeconds,
          standard_hours: outputSeconds / 3600
        })
        matchedEmployees += 1
        if (matchedEmployees >= employeeNames.size) break
      }
    }
  }
  return { totals, tasks }
}

function yearMonthDirectories() {
  const directories = []
  for (const entry of readdirSync(dataRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue

    const directMatch = entry.name.match(/^(20\d{2})[._-](\d{1,2})$/)
    if (directMatch) {
      const year = Number(directMatch[1])
      const month = Number(directMatch[2])
      if (month >= 1 && month <= 12) directories.push({ year, month, path: join(dataRoot, entry.name) })
      continue
    }

    const yearMatch = entry.name.match(/^(20\d{2})$/)
    if (!yearMatch) continue
    const year = Number(yearMatch[1])
    for (const monthEntry of readdirSync(join(dataRoot, entry.name), { withFileTypes: true })) {
      if (!monthEntry.isDirectory()) continue
      const monthMatch = monthEntry.name.match(/^(20\d{2})(?:[._-]?(\d{1,2}))?$/)
      if (!monthMatch) continue
      const month = Number(monthMatch[2] || monthMatch[1].slice(4))
      if (month < 1 || month > 12) continue
      directories.push({ year, month, path: join(dataRoot, entry.name, monthEntry.name) })
    }
  }
  return directories.sort((a, b) => a.year - b.year || a.month - b.month)
}

function candidateSummaryFiles(directory) {
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.xlsx'))
    .map((entry) => entry.name)
    .filter((name) => {
      const lower = name.toLowerCase()
      return !lower.includes('detail') && !name.includes('附加') && !lower.endsWith('.tmp.xlsx')
    })
    .sort()
    .map((name) => join(directory, name))
}

function detailFileFor(summaryFile) {
  const dir = dirname(summaryFile)
  const base = basenameWithoutExtension(summaryFile)
  const direct = join(dir, `${base}_detail.xlsx`)
  if (existsSync(direct)) return direct
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.xlsx') && entry.name.toLowerCase().includes('detail'))
    .map((entry) => join(dir, entry.name))
    .sort()[0] || null
}

function basenameWithoutExtension(filePath) {
  const name = filePath.split(/[\\/]/).pop()
  return name.replace(/\.xlsx$/i, '')
}

function employeeId(db, name) {
  db.prepare('INSERT INTO employees (name, active) VALUES (?, 1) ON CONFLICT(name) DO NOTHING').run(name)
  return Number(db.prepare('SELECT id FROM employees WHERE name = ?').get(name).id)
}

function importProject(db, project, results, tasks) {
  const now = new Date().toISOString()
  const existing = db.prepare('SELECT id FROM projects WHERE source_file = ?').get(project.source_file)
  let projectId
  if (existing) {
    projectId = Number(existing.id)
    db.prepare(`
      UPDATE projects SET name = ?, year = ?, month = ?, period_start = ?, period_end = ?,
        status = 'completed', updated_at = ? WHERE id = ?
    `).run(project.name, project.year, project.month, project.period_start, project.period_end, now, projectId)
  } else {
    const inserted = db.prepare(`
      INSERT INTO projects (name, year, month, period_start, period_end, status, source_file, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'completed', ?, ?, ?)
    `).run(project.name, project.year, project.month, project.period_start, project.period_end, project.source_file, now, now)
    projectId = Number(inserted.lastInsertRowid)
  }

  for (const result of results) {
    const employeeIdValue = employeeId(db, result.name)
    db.prepare(`
      INSERT INTO project_employees (project_id, employee_id, target_hours) VALUES (?, ?, ?)
      ON CONFLICT(project_id, employee_id) DO UPDATE SET target_hours = excluded.target_hours
    `).run(projectId, employeeIdValue, result.target_hours)

    const sourceTotalHours = result.total_hours || (result.standard_hours + result.followup_hours)
    const dailyHours = db.prepare(`
      SELECT COALESCE(SUM(standard_hours), 0) AS hours
      FROM daily_entries
      WHERE project_id = ? AND employee_id = ?
    `).get(projectId, employeeIdValue).hours
    const totalHours = sourceTotalHours + dailyHours
    const standardHours = result.standard_hours + dailyHours
    const excessRate = result.target_hours > 0 ? (totalHours - result.target_hours) / result.target_hours : result.excess_rate
    const coefficient = dailyHours > 0 ? coefficientForRate(excessRate) : (result.coefficient || coefficientForRate(excessRate))
    db.prepare(`
      INSERT INTO performance_results (
        project_id, employee_id, target_hours, output_value, output_seconds, output_items,
        standard_hours, base_standard_hours, daily_standard_hours,
        followup_count, followup_hours, total_hours, excess_rate, coefficient, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '历史数据导入')
      ON CONFLICT(project_id, employee_id) DO UPDATE SET
        target_hours = excluded.target_hours,
        output_value = excluded.output_value,
        output_seconds = excluded.output_seconds,
        output_items = excluded.output_items,
        standard_hours = excluded.standard_hours,
        base_standard_hours = excluded.base_standard_hours,
        daily_standard_hours = excluded.daily_standard_hours,
        followup_count = excluded.followup_count,
        followup_hours = excluded.followup_hours,
        total_hours = excluded.total_hours,
        excess_rate = excluded.excess_rate,
        coefficient = excluded.coefficient
    `).run(
      projectId,
      employeeIdValue,
      result.target_hours,
      result.output_value,
      result.output_seconds,
      result.output_items,
      standardHours,
      result.standard_hours,
      dailyHours,
      result.followup_count,
      result.followup_hours,
      totalHours,
      excessRate,
      coefficient
    )
  }

  db.prepare("DELETE FROM task_entries WHERE project_id = ? AND notes = '历史数据导入'").run(projectId)
  const seen = new Set()
  for (const task of tasks) {
    const employeeIdValue = employeeId(db, task.employee_name)
    let taskName = task.task_name
    const key = `${employeeIdValue}:${taskName}`
    if (seen.has(key)) taskName = `${taskName}（2）`
    seen.add(`${employeeIdValue}:${taskName}`)
    db.prepare(`
      INSERT INTO task_entries (
        project_id, employee_id, task_name, weeks_json, unit_seconds, difficulty,
        output_seconds, standard_hours, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '历史数据导入', ?, ?)
    `).run(
      projectId,
      employeeIdValue,
      taskName,
      JSON.stringify(task.weeks),
      task.unit_seconds,
      task.difficulty,
      task.output_seconds,
      task.standard_hours,
      now,
      now
    )
  }
  return projectId
}

function main() {
  const directories = yearMonthDirectories()
  const yearStats = new Map()
  let imported = 0
  let skipped = 0
  const skippedFiles = []

  if (!dryRun) {
    initDatabase()
    const db = getDb()
    if (reset) transaction((database) => {
      database.exec('DELETE FROM projects')
      database.exec('DELETE FROM project_employees')
      database.exec('DELETE FROM performance_results')
      database.exec('DELETE FROM task_entries')
    })
  }

  for (const directory of directories) {
    for (const summaryFile of candidateSummaryFiles(directory.path)) {
      let parsed
      try {
        parsed = parseSummary(summaryFile)
      } catch (error) {
        parsed = null
      }
      if (!parsed) {
        skipped += 1
        skippedFiles.push(relative(dataRoot, summaryFile))
        continue
      }

      const employeeNames = new Set(parsed.results.map((result) => result.name))
      const detail = parseDetail(detailFileFor(summaryFile), employeeNames)
      for (const result of parsed.results) {
        const extra = detail.totals.get(result.name)
        if (extra) {
          result.followup_count = extra.followup_count
          result.followup_hours = extra.followup_hours
          result.total_hours = extra.total_hours
          if (extra.standard_hours) result.standard_hours = extra.standard_hours
        }
      }

      const project = {
        name: `${directory.year}年${directory.month}月历史绩效项目`,
        year: directory.year,
        month: directory.month,
        period_start: null,
        period_end: null,
        source_file: relative(dataRoot, summaryFile).replace(/\\/g, '/')
      }
      if (!dryRun) {
        const db = getDb()
        transaction((database) => importProject(database, project, parsed.results, detail.tasks))
      }
      imported += 1
      const key = directory.year
      const stat = yearStats.get(key) || { imported: 0, skipped: 0 }
      stat.imported += 1
      yearStats.set(key, stat)
      console.log(`导入 ${project.source_file}：${parsed.results.length} 人，${detail.tasks.length} 条任务`)
      break
    }
  }

  console.log('\n导入完成')
  for (const [year, stat] of [...yearStats.entries()].sort((a, b) => a[0] - b[0])) {
    console.log(`${year} 年：成功 ${stat.imported}，跳过 ${stat.skipped}`)
  }
  console.log(`总计：成功 ${imported}，跳过 ${skipped}${dryRun ? '（dry-run，未写入数据库）' : ''}`)
  if (skippedFiles.length) console.log(`跳过文件：\n${skippedFiles.map((file) => `  - ${file}`).join('\n')}`)
}

try {
  main()
} finally {
  if (!dryRun) closeDatabase()
}
