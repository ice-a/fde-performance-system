<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import api from '../api'
import { DEPARTMENTS, PROJECT_TYPE_OPTIONS, STATUS_OPTIONS } from '../../shared/app-config.js'
import StatusBadge from '../components/StatusBadge.vue'
import ResultEditor from '../components/ResultEditor.vue'
import TaskEditor from '../components/TaskEditor.vue'
import WeeklyEntries from '../components/WeeklyEntries.vue'
import EChart from '../components/EChart.vue'
import ProjectAnalysisView from './ProjectAnalysisView.vue'
import LoadingState from '../components/LoadingState.vue'
import ErrorBanner from '../components/ErrorBanner.vue'

const route = useRoute()
const project = ref(null)
const employees = ref([])
const tasks = ref([])
const results = ref([])
const weeklyEntries = ref([])
const loading = ref(true)
const error = ref('')
const notice = ref('')
const activeTab = ref('performance')
const savingId = ref(null)
const savedId = ref(null)
const batchResetKey = ref(0)
const batchSaving = ref(false)
let savedIdTimer = null

const totals = computed(() => {
  return results.value.reduce((sum, item) => ({
    target: sum.target + (Number(item.target_hours) || 0),
    standard: sum.standard + (Number(item.standard_hours) || 0),
    weekly: sum.weekly + (Number(item.weekly_standard_hours) || 0),
    followup: sum.followup + (Number(item.followup_hours) || 0),
    total: sum.total + (Number(item.total_hours) || 0)
  }), { target: 0, standard: 0, weekly: 0, followup: 0, total: 0 })
})

const effectiveTaskCount = computed(() => tasks.value.filter((item) => {
  const weeks = Array.isArray(item.weeks) ? item.weeks : []
  const hasQuantity = weeks.some((value) => Number(value || 0) !== 0)
  const hasOutput = Number(item.output_seconds || 0) !== 0 || Number(item.standard_hours || 0) !== 0
  return !(item.notes === '历史数据导入' && !hasQuantity && !hasOutput)
}).length)
const effectiveWeeklyCount = computed(() => weeklyEntries.value.filter((item) => Number(item.output_value || 0) !== 0 || Number(item.unit_seconds || 0) !== 0 || Number(item.standard_hours || 0) !== 0).length)

const performanceChartOption = computed(() => ({
  animationDuration: 450,
  color: ['#a33527', '#20211e', '#9a681e'],
  tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
  legend: { data: ['目标投入', '标准投入', '总投入'], bottom: 0 },
  grid: { left: 44, right: 20, top: 28, bottom: 54 },
  xAxis: { type: 'category', data: results.value.map((item) => item.employee_name || `成员 #${item.employee_id}`), axisLabel: { interval: 0, rotate: results.value.length > 5 ? 24 : 0 } },
  yAxis: { type: 'value', name: '小时', splitLine: { lineStyle: { color: '#e4dccd' } } },
  series: [
    { name: '目标投入', type: 'bar', data: results.value.map((item) => Number(item.target_hours || 0)), barMaxWidth: 24 },
    { name: '标准投入', type: 'bar', data: results.value.map((item) => Number(item.standard_hours || 0)), barMaxWidth: 24 },
    { name: '总投入', type: 'line', data: results.value.map((item) => Number(item.total_hours || 0)), symbolSize: 7, lineStyle: { width: 2 } }
  ]
}))

async function load() {
  loading.value = true
  error.value = ''
  try {
    const detail = await api.project(route.params.id)
    project.value = detail.project
    document.title = `${detail.project.display_title || detail.project.name || '业务工作台'} · 业务工作台`
    employees.value = detail.employees || []
    tasks.value = detail.tasks || []
    const [resultData, weeklyData] = await Promise.all([
      api.results(route.params.id),
      api.weekly(route.params.id)
    ])
    results.value = resultData?.results || (Array.isArray(resultData) ? resultData : [])
    weeklyEntries.value = Array.isArray(weeklyData) ? weeklyData : weeklyData?.weekly || weeklyData?.weekly_entries || []
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

function showNotice(message) {
  notice.value = message
  window.setTimeout(() => { notice.value = '' }, 2500)
}

async function changeStatus(event) {
  const status = event.target.value
  try {
    await api.updateStatus(project.value.id, status)
    project.value.status = status
    showNotice('项目状态已更新')
  } catch (err) {
    error.value = err.message
    event.target.value = project.value.status
  }
}

async function saveResult(id, body) {
  savingId.value = id
  savedId.value = null
  try {
    const updated = await api.updateResult(id, body)
    const index = results.value.findIndex((item) => item.id === id)
    if (index >= 0) results.value[index] = { ...results.value[index], ...(updated || body) }
    savedId.value = id
    window.clearTimeout(savedIdTimer)
    savedIdTimer = window.setTimeout(() => { savedId.value = null }, 2500)
    showNotice('绩效核算已保存')
  } catch (err) {
    error.value = err.message
  } finally {
    savingId.value = null
  }
}

async function saveTask(id, body) {
  try {
    await api.updateTask(id, body)
    showNotice('任务投入已保存')
    await load()
  } catch (err) {
    error.value = err.message
  }
}

async function createTask(body) {
  try {
    await api.createTask(project.value.id, body)
    showNotice('任务已添加')
    await load()
  } catch (err) {
    error.value = err.message
  }
}

async function removeTask(task) {
  if (!window.confirm(`确认删除任务“${task.task_name}”？`)) return
  try {
    await api.deleteTask(task.id)
    showNotice('任务已删除')
    await load()
  } catch (err) {
    error.value = err.message
  }
}

async function createWeekly(body) {
  try {
    await api.createWeekly(project.value.id, body)
    showNotice('周期记录已新增')
    await load()
  } catch (err) {
    error.value = err.message
  }
}

async function saveWeekly(id, body) {
  try {
    await api.updateWeekly(id, body)
    showNotice('周期记录已保存')
    await load()
  } catch (err) {
    error.value = err.message
  }
}

async function removeWeekly(entry) {
  if (!window.confirm(`确认删除“${entry.task_name}”的周度记录？`)) return
  try {
    await api.deleteWeekly(entry.id)
    showNotice('周期记录已删除')
    await load()
  } catch (err) {
    error.value = err.message
  }
}

async function batchUpdateWeekly(ids, changes) {
  batchSaving.value = true
  error.value = ''
  try {
    const result = await api.updateWeeklyBatch({ ids, ...changes })
    const updatedCount = Number(result?.updated_count ?? result?.updatedCount ?? ids.length)
    batchResetKey.value += 1
    showNotice(`已批量调整 ${updatedCount} 条周期记录`)
    await load()
  } catch (err) {
    error.value = err.message
  } finally {
    batchSaving.value = false
  }
}

async function download(kind) {
  try {
    if (kind === 'summary') await api.summaryJson(project.value.id)
    else await api.projectJson(project.value.id)
  } catch (err) {
    error.value = err.message
  }
}

onMounted(load)
</script>

<template>
  <section class="view-stack">
    <ErrorBanner :message="error" @retry="load" />
    <LoadingState v-if="loading" />
    <template v-else-if="project">
      <header class="workbench-head paper-section">
        <div class="workbench-title">
          <p>{{ project.year }} 年 {{ project.month }} 月 · PROJECT LEDGER</p>
          <h2>{{ project.display_title || project.name }}</h2>
          <span>{{ project.period_start || '未设期间' }} — {{ project.period_end || '未设期间' }} · {{ project.template_name || '通用模板' }} / {{ DEPARTMENTS.find((item) => item.id === project.department_id)?.name || '通用部门' }}</span>
        </div>
        <div class="workbench-controls">
          <label><span>项目状态</span><select :value="project.status" @change="changeStatus"><option v-for="item in STATUS_OPTIONS" :key="item.id" :value="item.id">{{ item.label }}</option></select></label>
          <StatusBadge :status="project.status" />
          <div class="download-actions">
            <button class="button button-quiet" type="button" @click="download('monthly')">下载周期 JSON</button>
            <button class="button button-dark" type="button" @click="download('summary')">下载汇总 JSON</button>
          </div>
        </div>
      </header>

      <section class="metrics-grid compact-metrics" aria-label="项目概览">
        <article><span>参与成员</span><strong>{{ employees.length }}</strong></article>
        <article><span>目标投入</span><strong>{{ totals.target.toFixed(1) }} h</strong></article>
        <article><span>标准投入</span><strong>{{ totals.standard.toFixed(1) }} h</strong></article>
        <article><span>周期汇总</span><strong>{{ totals.weekly.toFixed(1) }} h</strong></article>
        <article><span>跟进投入</span><strong>{{ totals.followup.toFixed(1) }} h</strong></article>
        <article class="accent"><span>总投入</span><strong>{{ totals.total.toFixed(1) }} h</strong></article>
      </section>

      <nav class="workbench-tabs" aria-label="处理内容">
        <button type="button" :class="{ active: activeTab === 'performance' }" @click="activeTab = 'performance'">
          <span>绩效核算 <small>{{ results.length }}</small></span><em>周期核算与系数</em>
        </button>
        <button type="button" :class="{ active: activeTab === 'analysis' }" @click="activeTab = 'analysis'">
          <span>项目分析</span><em>图表、洞察与明细</em>
        </button>
        <button type="button" :class="{ active: activeTab === 'weekly' }" @click="activeTab = 'weekly'">
          <span>周期记录 <small>{{ effectiveWeeklyCount }}</small></span><em>按周留痕并自动汇总</em>
        </button>
        <button type="button" :class="{ active: activeTab === 'tasks' }" @click="activeTab = 'tasks'">
          <span>任务投入 <small>{{ effectiveTaskCount }}</small></span><em>任务量与周期投入</em>
        </button>
      </nav>

      <section v-if="activeTab === 'performance' && results.length" class="paper-section chart-panel" aria-labelledby="performance-chart-title">
        <div class="section-heading"><div><p>PERFORMANCE COMPARISON</p><h3 id="performance-chart-title">成员绩效投入对比</h3></div><span class="chart-summary">目标 {{ totals.target.toFixed(1) }} h · 总计 {{ totals.total.toFixed(1) }} h</span></div>
        <EChart :option="performanceChartOption" height="340px" label="成员目标投入、标准投入与总投入对比图" />
        <details class="chart-data-table"><summary>查看图表数据表</summary><div class="ledger-table-wrap"><table class="ledger-table"><thead><tr><th>成员</th><th>目标投入</th><th>标准投入</th><th>总投入</th><th>系数</th></tr></thead><tbody><tr v-for="item in results" :key="item.id"><td>{{ item.employee_name }}</td><td>{{ Number(item.target_hours || 0).toFixed(1) }}</td><td>{{ Number(item.standard_hours || 0).toFixed(1) }}</td><td>{{ Number(item.total_hours || 0).toFixed(1) }}</td><td>{{ Number(item.coefficient || 0).toFixed(2) }}</td></tr></tbody></table></div></details>
      </section>

      <ProjectAnalysisView v-if="activeTab === 'analysis'" :project-id="project.id" />

      <section v-else class="paper-section workbench-paper">
        <div class="section-heading"><div><p>{{ activeTab === 'performance' ? 'PERFORMANCE' : activeTab === 'weekly' ? 'WEEKLY LEDGER' : 'TASK LEDGER' }}</p><h3>{{ activeTab === 'performance' ? '成员绩效结果' : activeTab === 'weekly' ? '周期工作记录' : '任务与周期投入' }}</h3></div><span v-if="notice" class="save-notice" role="status">{{ notice }}</span></div>
        <ResultEditor v-if="activeTab === 'performance'" :results="results" :saving-id="savingId" :saved-id="savedId" @save="saveResult" />
        <WeeklyEntries v-else-if="activeTab === 'weekly'" :entries="weeklyEntries" :employees="employees" :batch-reset-key="batchResetKey" :batch-saving="batchSaving" @create="createWeekly" @update="saveWeekly" @delete="removeWeekly" @batch-update="batchUpdateWeekly" />
        <TaskEditor v-else :tasks="tasks" :employees="employees" @save="saveTask" @create="createTask" @delete="removeTask" />
      </section>
    </template>
  </section>
</template>
