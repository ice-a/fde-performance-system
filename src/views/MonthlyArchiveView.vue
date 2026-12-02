<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import api from '../api'
import EmptyState from '../components/EmptyState.vue'
import ErrorBanner from '../components/ErrorBanner.vue'
import LoadingState from '../components/LoadingState.vue'

const archives = ref([])
const selectedYear = ref('')
const selectedMonth = ref('')
const documentData = ref(null)
const loading = ref(true)
const loadingArchive = ref(false)
const error = ref('')
const rawSheetSelections = reactive({})

const years = computed(() => [...new Set(archives.value.map((item) => Number(item.year)).filter(Boolean))].sort((a, b) => b - a))
const availableMonths = computed(() => archives.value.filter((item) => String(item.year) === String(selectedYear.value)))
const selectedArchive = computed(() => archives.value.find((item) => String(item.year) === String(selectedYear.value) && String(item.month) === String(selectedMonth.value)))
const projects = computed(() => Array.isArray(documentData.value?.projects) ? documentData.value.projects : [])
const legacySummary = computed(() => documentData.value?.legacy_monthly_summary || null)
const documentTotals = computed(() => documentData.value?.totals || {})
const schemaVersion = computed(() => Number(documentData.value?.schema_version || 1))
const archivePath = computed(() => `data/monthly/${selectedYear.value}-${String(selectedMonth.value).padStart(2, '0')}.json`)

function sourceFiles(project) {
  const files = project?.source_files || {}
  const source = project?.source || {}
  return {
    summary: source.legacy_summary_file || files.summary_file || project?.source_file || '—',
    detail: source.legacy_detail_file || files.detail_file || '—'
  }
}

function projectDisplayTitle(project) {
  const name = project?.name || project?.task_name || '未命名项目'
  const year = project?.year || project?.period?.year
  const month = project?.month || project?.period?.month
  return year && month ? `${name} · ${year}.${String(month).padStart(2, '0')}` : name
}

function detailContent(project) {
  const content = project?.source?.legacy_detail_content || project?.detail_content
  return content && typeof content === 'object' ? content : null
}

function detailWorkPeriods(project) {
  const periods = detailContent(project)?.work_periods
  return Array.isArray(periods) ? periods : []
}

function detailTaskGroups(project) {
  const groups = detailContent(project)?.task_groups
  return Array.isArray(groups) ? groups.filter((task) => Number(task.output_seconds || 0) !== 0 || Number(task.standard_hours || 0) !== 0) : []
}

function detailTasks(project) {
  return detailTaskGroups(project)
}

function detailWeeklyCycles(project) {
  const cycles = detailContent(project)?.weekly_cycles
  return Array.isArray(cycles) ? cycles.filter((cycle) => Number(cycle.output_seconds || 0) !== 0 || Number(cycle.standard_hours || 0) !== 0) : []
}

function detailTotals(project) {
  const totals = detailContent(project)?.totals
  return Array.isArray(totals) ? totals : []
}

function detailRawSheets(project) {
  const sheets = project?.source?.raw_sheets || project?.raw_sheets || detailContent(project)?.raw_sheets
  return Array.isArray(sheets) ? sheets : []
}

function selectedRawSheet(project) {
  const sheets = detailRawSheets(project)
  const selectedName = rawSheetSelections[project?.id]
  return sheets.find((sheet) => sheet.sheet_name === selectedName) || sheets[0] || null
}

function selectRawSheet(project, event) {
  rawSheetSelections[project.id] = event.target.value
}

function rawSheetRows(project) {
  const rows = selectedRawSheet(project)?.rows
  return Array.isArray(rows) ? rows : []
}

function rawSheetColumnCount(project) {
  return rawSheetRows(project).reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0)
}

function columnLabel(index) {
  let value = index + 1
  let label = ''
  while (value > 0) {
    value -= 1
    label = String.fromCharCode(65 + (value % 26)) + label
    value = Math.floor(value / 26)
  }
  return label
}

function rawCellValue(value) {
  if (value === null || value === undefined || value === '') return ''
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function detailIssueCount(project) {
  const issues = detailContent(project)?.issues
  return Array.isArray(issues) ? issues.length : 0
}

function valueOf(source, keys, fallback = 0) {
  for (const key of keys) {
    if (source?.[key] !== undefined && source?.[key] !== null && source?.[key] !== '') return Number(source[key])
  }
  return fallback
}

function employeeRows(project) {
  const employees = Array.isArray(project?.employees) ? project.employees : []
  return employees.map((employee) => {
    const result = employee.result || employee.performance || {}
    return {
      id: employee.id || employee.employee_id,
      name: employee.name || employee.employee_name || `成员 #${employee.employee_id || '—'}`,
      target: valueOf(employee, ['target_hours', 'target'], valueOf(result, ['target_hours', 'target'])),
      standard: valueOf(result, ['standard_hours', 'standard'], valueOf(employee, ['standard_hours', 'standard'])),
      weekly: valueOf(result, ['weekly_standard_hours', 'weekly_standard'], valueOf(employee, ['weekly_standard_hours', 'weekly_standard'])),
      followup: valueOf(result, ['followup_hours', 'followup'], valueOf(employee, ['followup_hours', 'followup'])),
      total: valueOf(result, ['total_hours', 'total'], valueOf(employee, ['total_hours', 'total'])),
      coefficient: valueOf(result, ['coefficient'], valueOf(employee, ['coefficient']))
    }
  }).filter((employee) => [employee.target, employee.standard, employee.weekly, employee.followup, employee.total].some((value) => Number(value || 0) !== 0))
}

function taskRows(project) {
  const tasks = Array.isArray(project?.tasks) ? project.tasks : []
  const jsonTasks = tasks.map((task) => {
    const weeks = Array.isArray(task.weeks) ? task.weeks : []
    const weekHours = weeks.reduce((sum, week) => sum + (typeof week === 'number' ? week : valueOf(week, ['hours', 'week_hours', 'total_hours'])), 0)
    return {
      id: task.id,
      name: task.task_name || task.name || '未命名任务',
      employee: task.employee_name || task.employee?.name || `成员 #${task.employee_id || '—'}`,
      weeks,
      total: valueOf(task, ['total_hours', 'total'], weekHours)
    }
  }).filter((task) => Number(task.total || 0) !== 0)
  if (jsonTasks.length) return jsonTasks

  return detailTaskGroups(project).map((task, index) => ({
    id: `group-${index}-${task.task_name}`,
    name: task.task_name || '未命名任务',
    employee: (task.employees || []).map((employee) => employee.employee_name).filter(Boolean).join('、') || '—',
    weeks: Array.isArray(task.weeks) ? task.weeks : [],
    total: Number(task.standard_hours || 0)
  }))
}

function weeklyRows(project) {
  const entries = Array.isArray(project?.weekly_entries) ? project.weekly_entries : []
  return entries.map((entry) => ({
    id: entry.id,
    weekStart: entry.week_start || '—',
    weekEnd: entry.week_end || '—',
    employee: entry.employee_name || `成员 #${entry.employee_id || '—'}`,
    task: entry.task_name || '—',
    output: valueOf(entry, ['output_value']),
    seconds: valueOf(entry, ['unit_seconds']),
    hours: valueOf(entry, ['standard_hours'])
  })).filter((entry) => Number(entry.output || 0) !== 0 || Number(entry.seconds || 0) !== 0 || Number(entry.hours || 0) !== 0)
}

function projectTotal(project, key, fallback = 0) {
  return valueOf(project?.totals, [key], fallback)
}

function formatDate(value) {
  if (!value) return '—'
  return String(value).replace('T', ' ').slice(0, 19)
}

async function loadArchive() {
  if (!selectedYear.value || !selectedMonth.value) {
    documentData.value = null
    return
  }
  loadingArchive.value = true
  error.value = ''
  try {
    documentData.value = await api.monthlyArchive(selectedYear.value, selectedMonth.value)
  } catch (err) {
    documentData.value = null
    error.value = err.message
  } finally {
    loadingArchive.value = false
  }
}

function downloadArchive() {
  if (!documentData.value) return
  const content = JSON.stringify(documentData.value, null, 2)
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${selectedYear.value}-${String(selectedMonth.value).padStart(2, '0')}.json`
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

watch([selectedYear, selectedMonth], loadArchive)

onMounted(async () => {
  try {
    const data = await api.monthlyArchives()
    archives.value = Array.isArray(data) ? data : (data?.archives || [])
    if (archives.value.length) {
      const latest = archives.value[0]
      selectedYear.value = String(latest.year)
      selectedMonth.value = String(latest.month)
    }
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="view-stack monthly-archive-view">
    <section class="archive-intro">
      <div>
        <p class="kicker">PERIOD ARCHIVE / JSON</p>
        <h2>周期内容档案</h2>
        <p>按月查阅可读、可持续编辑的 JSON 归档；业务、成员绩效、任务与周期记录均保留完整明细。</p>
      </div>
      <button class="button button-dark" type="button" :disabled="!documentData" @click="downloadArchive">下载完整 JSON</button>
    </section>

    <ErrorBanner :message="error" @retry="loadArchive" />
    <LoadingState v-if="loading" />

    <template v-else>
      <section class="paper-section archive-picker">
        <div class="section-heading"><div><p>PERIOD INDEX</p><h3>选择归档月份</h3></div><span class="section-counter">{{ archives.length }} MONTHS</span></div>
        <div v-if="archives.length" class="archive-filter-row">
          <label><span>年份</span><select v-model="selectedYear"><option v-for="year in years" :key="year" :value="String(year)">{{ year }} 年</option></select></label>
          <label><span>月份</span><select v-model="selectedMonth"><option v-for="item in availableMonths" :key="item.key" :value="String(item.month)">{{ item.month }} 月 · {{ item.project_count }} 个业务</option></select></label>
          <dl v-if="selectedArchive" class="archive-filter-meta">
            <div><dt>业务</dt><dd>{{ selectedArchive.project_count }}</dd></div>
            <div><dt>总投入</dt><dd>{{ Number(selectedArchive.total_hours || 0).toFixed(2) }} h</dd></div>
            <div><dt>Schema</dt><dd>v{{ schemaVersion }}</dd></div>
            <div><dt>周期记录</dt><dd>{{ projects.reduce((sum, project) => sum + weeklyRows(project).length, 0) }}</dd></div>
            <div><dt>生成时间</dt><dd>{{ formatDate(selectedArchive.generated_at) }}</dd></div>
          </dl>
          <div v-if="documentData" class="archive-primary-source">
            <span>主来源</span>
            <strong>{{ archivePath }}</strong>
          </div>
        </div>
        <EmptyState v-else title="暂无月度档案" description="月度项目数据生成后会自动出现在这里。" />
      </section>

      <LoadingState v-if="loadingArchive" />

      <template v-else-if="documentData">
        <section class="ledger-summary-bar archive-summary">
          <div><span>业务总数</span><strong>{{ projects.length }}</strong></div>
          <div><span>成员绩效</span><strong>{{ projects.reduce((sum, project) => sum + employeeRows(project).length, 0) }}</strong></div>
          <div><span>任务总数</span><strong>{{ projects.reduce((sum, project) => sum + taskRows(project).length, 0) }}</strong></div>
          <div><span>周期记录</span><strong>{{ projects.reduce((sum, project) => sum + weeklyRows(project).length, 0) }}</strong></div>
          <div><span>归档总投入</span><strong>{{ Number(documentTotals.total_hours ?? documentTotals.total ?? 0).toFixed(2) }} h</strong></div>
        </section>

        <section v-if="legacySummary" class="paper-section archive-project archive-legacy-summary">
          <header class="section-heading archive-project-head">
            <div><p>LEGACY MONTHLY SUMMARY</p><h3>{{ legacySummary.name }}</h3><span>原始月度汇总 · 报表计算保持此口径</span></div>
            <dl>
              <div><dt>目标投入</dt><dd>{{ Number(legacySummary.totals?.target_hours || 0).toFixed(2) }} h</dd></div>
              <div><dt>总投入</dt><dd>{{ Number(legacySummary.totals?.total_hours || 0).toFixed(2) }} h</dd></div>
            </dl>
          </header>
        </section>

        <section v-for="project in projects" :key="project.id" class="paper-section archive-project">
          <header class="section-heading archive-project-head">
            <div><p>PROJECT ARCHIVE</p><h3>{{ projectDisplayTitle(project) }}</h3><span>{{ project.period_start || project.period?.start || project.year }}-{{ project.period_end || project.period?.end || project.month }} · {{ project.template_name || '通用模板' }} / {{ project.industry || 'general' }}</span></div>
            <dl>
              <div><dt>目标投入</dt><dd>{{ projectTotal(project, 'target_hours', projectTotal(project, 'target')).toFixed(2) }} h</dd></div>
              <div><dt>总投入</dt><dd>{{ projectTotal(project, 'total_hours', projectTotal(project, 'total')).toFixed(2) }} h</dd></div>
              <div><dt>业务模板</dt><dd>{{ project.template_name || '通用模板' }}</dd></div>
            </dl>
          </header>

          <details class="archive-detail archive-detail-content">
            <summary>历史来源与原始 Sheet <span>{{ detailRawSheets(project).length }}</span></summary>
            <div class="archive-source-files">
              <div><span>历史汇总来源</span><strong>{{ sourceFiles(project).summary }}</strong></div>
              <div><span>历史明细来源</span><strong>{{ sourceFiles(project).detail }}</strong></div>
            </div>
            <template v-if="detailContent(project) || detailRawSheets(project).length">
              <div class="archive-detail-stats">
                <div><span>工作期间</span><strong>{{ detailWorkPeriods(project).length }}</strong></div>
                <div><span>明细任务</span><strong>{{ detailTasks(project).length }}</strong></div>
                <div><span>合计记录</span><strong>{{ detailTotals(project).length }}</strong></div>
                <div><span>原始 Sheet</span><strong>{{ detailRawSheets(project).length }}</strong></div>
                <div><span>解析问题</span><strong :class="{ 'archive-issue-count': detailIssueCount(project) > 0 }">{{ detailIssueCount(project) }}</strong></div>
              </div>
              <div v-if="detailWorkPeriods(project).length" class="archive-detail-block">
                <h4>工作期间</h4>
                <div class="ledger-table-wrap"><table class="ledger-table archive-table archive-period-table"><thead><tr><th>期间</th><th>开始日期</th><th>结束日期</th></tr></thead><tbody><tr v-for="(period, index) in detailWorkPeriods(project)" :key="`${period.label}-${index}`"><td class="employee-name-cell">{{ period.label || `期间 ${index + 1}` }}</td><td>{{ period.start_date || '—' }}</td><td>{{ period.end_date || '—' }}</td></tr></tbody></table></div>
              </div>
              <div v-if="detailWeeklyCycles(project).length" class="archive-detail-block">
                <h4>周周期任务</h4>
                <div class="ledger-table-wrap"><table class="ledger-table archive-table archive-period-table"><thead><tr><th>周期</th><th>起止日期</th><th>任务数</th><th>产出秒数</th><th>标准投入</th></tr></thead><tbody><tr v-for="cycle in detailWeeklyCycles(project)" :key="cycle.cycle_index"><td class="employee-name-cell">{{ cycle.label || `第 ${cycle.cycle_index} 周` }}</td><td>{{ cycle.start_date || '—' }} — {{ cycle.end_date || '—' }}</td><td>{{ (cycle.tasks || []).length }}</td><td>{{ Number(cycle.output_seconds || 0).toFixed(0) }} s</td><td class="hours-cell">{{ Number(cycle.standard_hours || 0).toFixed(2) }} h</td></tr></tbody></table></div>
              </div>
              <div v-if="detailTasks(project).length" class="archive-detail-block">
                <h4>明细任务</h4>
                <div class="ledger-table-wrap"><table class="ledger-table archive-table archive-detail-task-table"><thead><tr><th>任务</th><th>成员</th><th>产出秒数</th><th>标准投入</th></tr></thead><tbody><tr v-for="(task, index) in detailTasks(project)" :key="`${task.task_name}-${task.employee_name}-${index}`"><td class="employee-name-cell">{{ task.task_name || '未命名任务' }}</td><td>{{ (task.employees || []).map((employee) => employee.employee_name).filter(Boolean).join('、') || '—' }}</td><td>{{ Number(task.output_seconds || 0).toFixed(0) }} s</td><td class="hours-cell">{{ Number(task.standard_hours || 0).toFixed(2) }} h</td></tr></tbody></table></div>
              </div>
              <div v-if="detailTotals(project).length" class="archive-detail-block">
                <h4>合计统计</h4>
                <div class="ledger-table-wrap"><table class="ledger-table archive-table archive-detail-total-table"><thead><tr><th>成员</th><th>产出</th><th>标准投入</th><th>跟进次数</th><th>跟进投入</th><th>总投入</th></tr></thead><tbody><tr v-for="(total, index) in detailTotals(project)" :key="`${total.employee_name}-${index}`"><td class="employee-name-cell">{{ total.employee_name || '—' }}</td><td>{{ Number(total.output_value || 0).toFixed(2) }}</td><td>{{ Number(total.standard_hours || 0).toFixed(2) }} h</td><td>{{ Number(total.followup_count || 0) }}</td><td>{{ Number(total.followup_hours || 0).toFixed(2) }} h</td><td class="hours-cell">{{ Number(total.total_hours || 0).toFixed(2) }} h</td></tr></tbody></table></div>
              </div>
              <div v-if="detailRawSheets(project).length" class="archive-detail-block archive-raw-sheet-block">
                <h4>原始 Sheet</h4>
                <div class="archive-raw-sheet-toolbar">
                  <label><span>查看工作表</span><select :value="selectedRawSheet(project)?.sheet_name" @change="selectRawSheet(project, $event)"><option v-for="sheet in detailRawSheets(project)" :key="sheet.sheet_name" :value="sheet.sheet_name">{{ sheet.sheet_name }}</option></select></label>
                  <span>{{ rawSheetRows(project).length }} 行 · {{ rawSheetColumnCount(project) }} 列</span>
                </div>
                <div v-if="rawSheetRows(project).length" class="ledger-table-wrap archive-raw-table-wrap">
                  <table class="ledger-table archive-raw-table">
                    <thead><tr><th class="archive-raw-row-index">行</th><th v-for="column in rawSheetColumnCount(project)" :key="column">{{ columnLabel(column - 1) }}</th></tr></thead>
                    <tbody><tr v-for="(row, rowIndex) in rawSheetRows(project)" :key="rowIndex"><th scope="row" class="archive-raw-row-index">{{ rowIndex + 1 }}</th><td v-for="column in rawSheetColumnCount(project)" :key="column">{{ rawCellValue(row?.[column - 1]) }}</td></tr></tbody>
                  </table>
                </div>
                <p v-else class="archive-detail-empty">该工作表没有可显示的数据行。</p>
              </div>
            </template>
            <p v-else class="archive-detail-empty">该项目没有历史明细来源；月度 JSON 中的项目结果仍完整保留。</p>
          </details>

          <details class="archive-detail">
            <summary>成员绩效 <span>{{ employeeRows(project).length }}</span></summary>
            <div class="ledger-table-wrap">
              <table class="ledger-table archive-table">
                <thead><tr><th>成员</th><th>目标投入</th><th>标准投入</th><th>周期汇总</th><th>跟进投入</th><th>总投入</th><th>系数</th></tr></thead>
                <tbody>
                  <tr v-for="employee in employeeRows(project)" :key="employee.id || employee.name">
                    <td class="employee-name-cell">{{ employee.name }}</td><td>{{ employee.target.toFixed(2) }}</td><td>{{ employee.standard.toFixed(2) }}</td><td>{{ employee.weekly.toFixed(2) }}</td><td>{{ employee.followup.toFixed(2) }}</td><td class="hours-cell">{{ employee.total.toFixed(2) }} h</td><td>{{ employee.coefficient.toFixed(3) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </details>

          <details class="archive-detail">
            <summary>任务投入 <span>{{ taskRows(project).length }}</span></summary>
            <div class="ledger-table-wrap">
              <table class="ledger-table archive-table">
                <thead><tr><th>任务</th><th>成员</th><th>周期投入</th><th>合计</th></tr></thead>
                <tbody>
                  <tr v-for="task in taskRows(project)" :key="task.id || task.name">
                    <td class="employee-name-cell">{{ task.name }}</td><td>{{ task.employee }}</td>
                    <td><span v-for="(week, index) in task.weeks" :key="index" class="archive-week-chip">第 {{ index + 1 }} 周 {{ (typeof week === 'number' ? week : Number(week.hours ?? week.week_hours ?? week.total_hours ?? 0)).toFixed(2) }} h</span></td>
                    <td class="hours-cell">{{ task.total.toFixed(2) }} h</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </details>

          <details class="archive-detail">
            <summary>周期记录 <span>{{ weeklyRows(project).length }}</span></summary>
            <div class="ledger-table-wrap">
              <table class="ledger-table archive-table archive-daily-table">
                <thead><tr><th>周起始日</th><th>周结束日</th><th>成员</th><th>任务</th><th>产出</th><th>单位秒数</th><th>标准投入</th></tr></thead>
                <tbody>
                  <tr v-for="entry in weeklyRows(project)" :key="entry.id || `${entry.weekStart}-${entry.employee}-${entry.task}`">
                    <td class="date-cell">{{ entry.weekStart }}</td><td class="date-cell">{{ entry.weekEnd }}</td><td>{{ entry.employee }}</td><td>{{ entry.task }}</td><td>{{ entry.output }}</td><td>{{ entry.seconds }}</td><td class="hours-cell">{{ entry.hours.toFixed(2) }} h</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </details>
        </section>
      </template>
    </template>
  </div>
</template>
