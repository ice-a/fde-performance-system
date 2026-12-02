<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import api from '../api'
import { getProjectTypeLabel, getStatusLabel } from '../../shared/app-config.js'
import EChart from '../components/EChart.vue'
import EmptyState from '../components/EmptyState.vue'
import ErrorBanner from '../components/ErrorBanner.vue'
import LoadingState from '../components/LoadingState.vue'

const props = defineProps({
  projectId: { type: [String, Number], required: true }
})

const loading = ref(true)
const error = ref('')
const analysis = ref(null)
const selectedMetricKey = ref('standard_hours')

const project = computed(() => analysis.value?.project || {})
const metricDefinitions = computed(() => Array.isArray(project.value.metric_definitions) && project.value.metric_definitions.length
  ? project.value.metric_definitions
  : [{ key: 'standard_hours', label: '标准工时', unit: 'h', higher_is_better: true }, { key: 'output_value', label: '实际产出', unit: '项', higher_is_better: true }])
const selectedMetric = computed(() => metricDefinitions.value.find((metric) => metric.key === selectedMetricKey.value) || metricDefinitions.value[0])
const metricValue = (item, metric = selectedMetric.value) => {
  if (!metric) return 0
  if (metric.key === 'output_items') return Number(item?.output_items ?? item?.output_value ?? 0)
  if (metric.key === 'coefficient') return Number(item?.coefficient ?? 0)
  return Number(item?.[metric.key] ?? 0)
}
const metricTarget = (item, metric = selectedMetric.value) => {
  if (!metric) return 0
  if (metric.key === 'output_value' || metric.key === 'output_items') return Number(item?.target_output || 0)
  if (metric.key === 'coefficient') return 1
  return Number(item?.target_hours || 0)
}
const summary = computed(() => analysis.value?.summary || {})
const employees = computed(() => (Array.isArray(analysis.value?.employees) ? analysis.value.employees : []).filter((item) => [
  item.target_hours,
  item.target_output,
  item.output_value,
  item.standard_hours,
  item.base_standard_hours,
  item.weekly_standard_hours,
  item.output_items,
  item.followup_hours,
  item.total_hours
].some((value) => Number(value || 0) !== 0)))
const taskDistribution = computed(() => (Array.isArray(analysis.value?.task_distribution) ? analysis.value.task_distribution : []).filter((item) => Number(item.output_seconds || 0) !== 0 || Number(item.standard_hours || 0) !== 0))
const weeklyEntriesTrend = computed(() => (Array.isArray(analysis.value?.weekly_entry_trend) ? analysis.value.weekly_entry_trend : []).filter((item) => Number(item.standard_hours || 0) !== 0 || Number(item.entry_count || 0) !== 0))
const weeklyTrend = computed(() => (Array.isArray(analysis.value?.weekly_trend) ? analysis.value.weekly_trend : []).filter((item) => Number(item.output_seconds || 0) !== 0 || Number(item.standard_hours || 0) !== 0))
const trendRows = computed(() => weeklyEntriesTrend.value.length
  ? weeklyEntriesTrend.value.map((item) => ({
      period_label: item.week_start || item.label || `第 ${item.cycle_index} 周`,
      standard_hours: item.standard_hours,
      entry_count: item.entry_count,
      employee_count: item.employee_count
    }))
  : weeklyTrend.value.map((item) => ({
      period_label: item.label || `第 ${item.cycle_index} 周`,
      standard_hours: item.standard_hours,
      entry_count: item.task_count,
      employee_count: item.employee_count
    })))
const coefficientDistribution = computed(() => (Array.isArray(analysis.value?.coefficient_distribution) ? analysis.value.coefficient_distribution : []).filter((item) => Number(item.count || 0) > 0))
const insights = computed(() => Array.isArray(analysis.value?.insights) ? analysis.value.insights : [])
const hasData = computed(() => employees.value.length > 0 || taskDistribution.value.length > 0 || trendRows.value.length > 0 || coefficientDistribution.value.length > 0)

const palette = ['#a33527', '#20211e', '#9a681e', '#315c47', '#76665a', '#6f7377']
const chartText = { color: '#55564f', fontFamily: 'Source Han Sans SC, Microsoft YaHei, sans-serif' }

function number(value, digits = 1) {
  return Number(value || 0).toFixed(digits)
}

function percent(value) {
  const raw = Number(value || 0)
  return `${(raw <= 1 ? raw * 100 : raw).toFixed(1)}%`
}

function ratioPercent(value) {
  const raw = Number(value || 0)
  return `${(raw <= 1 ? raw * 100 : raw).toFixed(1)}%`
}

function completionPercent(value) {
  return `${(Number(value || 0) * 100).toFixed(1)}%`
}

function employeeName(item) {
  return item?.employee_name || (item?.employee_id ? `成员 #${item.employee_id}` : '未命名成员')
}

function isAtRisk(item) {
  const completion = Number(item?.completion_rate || 0)
  const targetOutput = Number(item?.target_output || 0)
  const output = Number(item?.output_value || 0)
  return completion < 1 || (targetOutput > 0 && output < targetOutput)
}

const targetTotalOption = computed(() => ({
  animationDuration: 450,
  color: [palette[0], palette[1]],
  textStyle: chartText,
  tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (value) => `${number(value)} ${selectedMetric.value?.unit || ''}` },
  legend: { data: [`目标${selectedMetric.value?.label || '工时'}`, `实际${selectedMetric.value?.label || '工时'}`], bottom: 0 },
  grid: { left: 48, right: 20, top: 28, bottom: 58, containLabel: false },
  xAxis: {
    type: 'category',
    data: employees.value.map(employeeName),
    axisLabel: { interval: 0, rotate: employees.value.length > 5 ? 24 : 0, color: '#55564f' },
    axisTick: { alignWithLabel: true }
  },
  yAxis: { type: 'value', name: selectedMetric.value?.unit || '', axisLabel: { color: '#55564f' }, splitLine: { lineStyle: { color: '#e4dccd' } } },
  series: [
    { name: `目标${selectedMetric.value?.label || '工时'}`, type: 'bar', data: employees.value.map((item) => metricTarget(item)), barMaxWidth: 24 },
    { name: `实际${selectedMetric.value?.label || '工时'}`, type: 'bar', data: employees.value.map((item) => metricValue(item)), barMaxWidth: 24 }
  ]
}))

const compositionOption = computed(() => ({
  animationDuration: 450,
  color: [palette[1], palette[2], palette[0]],
  textStyle: chartText,
  tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (value) => `${number(value)} h` },
  legend: { data: ['基础标准', '周度标准', '跟进工时'], bottom: 0 },
  grid: { left: 48, right: 20, top: 28, bottom: 58 },
  xAxis: {
    type: 'category',
    data: employees.value.map(employeeName),
    axisLabel: { interval: 0, rotate: employees.value.length > 5 ? 24 : 0, color: '#55564f' },
    axisTick: { alignWithLabel: true }
  },
  yAxis: { type: 'value', name: '小时', axisLabel: { color: '#55564f' }, splitLine: { lineStyle: { color: '#e4dccd' } } },
  series: [
    { name: '基础标准', type: 'bar', stack: 'hours', data: employees.value.map((item) => Number(item.base_standard_hours || 0)), barMaxWidth: 28 },
    { name: '周度标准', type: 'bar', stack: 'hours', data: employees.value.map((item) => Number(item.weekly_standard_hours || 0)), barMaxWidth: 28 },
    { name: '跟进工时', type: 'bar', stack: 'hours', data: employees.value.map((item) => Number(item.followup_hours || 0)), barMaxWidth: 28 }
  ]
}))

const weeklyOption = computed(() => ({
  animationDuration: 450,
  color: [palette[3]],
  textStyle: chartText,
  tooltip: {
    trigger: 'axis',
    axisPointer: { type: 'line' },
    formatter: (items) => {
      const point = items?.[0]
      if (!point) return ''
      const row = trendRows.value[point.dataIndex] || {}
      return `${row.period_label || '—'}<br/>标准工时：${number(row.standard_hours)} h<br/>记录数：${Number(row.entry_count || 0)}<br/>人数：${Number(row.employee_count || 0)}`
    }
  },
  grid: { left: 50, right: 20, top: 28, bottom: 56, containLabel: false },
  xAxis: { type: 'category', boundaryGap: false, data: trendRows.value.map((item) => item.period_label || '—'), axisLabel: { color: '#55564f' } },
  yAxis: { type: 'value', name: '小时', axisLabel: { color: '#55564f' }, splitLine: { lineStyle: { color: '#e4dccd' } } },
  series: [{ name: '标准工时', type: 'line', smooth: true, symbolSize: 7, lineStyle: { width: 2 }, areaStyle: { opacity: 0.12 }, data: trendRows.value.map((item) => Number(item.standard_hours || 0)) }]
}))

const taskOption = computed(() => ({
  animationDuration: 450,
  color: palette,
  textStyle: chartText,
  tooltip: { trigger: 'item', formatter: '{b}<br/>产出：{c} 秒（{d}%）' },
  legend: { type: 'scroll', orient: 'vertical', right: 0, top: 'center', bottom: 8 },
  series: [{
    name: '任务产出',
    type: 'pie',
    radius: ['38%', '68%'],
    center: ['38%', '48%'],
    avoidLabelOverlap: true,
    itemStyle: { borderColor: '#fbf9f3', borderWidth: 2 },
    label: { formatter: '{b}\n{d}%', color: '#55564f' },
    data: taskDistribution.value.map((item) => ({ name: item.task_name || '未命名任务', value: Number(item.output_seconds || 0) }))
  }]
}))

const coefficientOption = computed(() => ({
  animationDuration: 450,
  color: [palette[2]],
  textStyle: chartText,
  tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
  grid: { left: 48, right: 20, top: 28, bottom: 48 },
  xAxis: { type: 'category', data: coefficientDistribution.value.map((item) => Number(item.coefficient || 0).toFixed(2)), axisLabel: { color: '#55564f' } },
  yAxis: { type: 'value', name: '人数', minInterval: 1, axisLabel: { color: '#55564f' }, splitLine: { lineStyle: { color: '#e4dccd' } } },
  series: [{ name: '人数', type: 'bar', data: coefficientDistribution.value.map((item) => Number(item.count || 0)), barMaxWidth: 42, label: { show: true, position: 'top' } }]
}))

const comparisonSummary = computed(() => {
  if (!employees.value.length) return '暂无成员指标数据。'
  const target = employees.value.reduce((sum, item) => sum + metricTarget(item), 0)
  const actual = employees.value.reduce((sum, item) => sum + metricValue(item), 0)
  const difference = actual - target
  const unit = selectedMetric.value?.unit || ''
  return `${selectedMetric.value?.label || '指标'}目标合计 ${number(target)} ${unit}，实际合计 ${number(actual)} ${unit}，${difference >= 0 ? '超出' : '尚缺'} ${number(Math.abs(difference))} ${unit}；项目总完成率为 ${completionPercent(summary.value.completion_rate)}。`
})

const compositionSummary = computed(() => {
  const standard = Number(summary.value.standard_hours || 0)
  const weekly = Number(summary.value.weekly_standard_hours || 0)
  const followup = Number(summary.value.followup_hours || 0)
  return `标准工时 ${number(standard)} h，其中周度标准 ${number(weekly)} h、跟进 ${number(followup)} h；跟进工时占总工时 ${percent(summary.value.total_hours ? followup / Number(summary.value.total_hours) : 0)}。`
})

const weeklySummary = computed(() => {
  if (!trendRows.value.length) return '暂无周度记录或周周期数据，无法绘制工时趋势。'
  const peak = trendRows.value.reduce((best, item) => Number(item.standard_hours || 0) > Number(best.standard_hours || 0) ? item : best, trendRows.value[0])
  if (weeklyEntriesTrend.value.length) return `覆盖 ${weeklyEntriesTrend.value.length} 个周度周期，峰值 ${peak.period_label || '—'} 为 ${number(peak.standard_hours)} h；共记录 ${Number(summary.value.weekly_entry_count || 0)} 条周度明细。`
  return `按 ${weeklyTrend.value.length} 个周周期分析，峰值周期 ${peak.period_label || '—'} 为 ${number(peak.standard_hours)} h；任务明细已按 task_name 汇总。`
})

const taskSummary = computed(() => {
  if (!taskDistribution.value.length) return '暂无任务产出，无法计算任务集中度。'
  const top = taskDistribution.value.reduce((best, item) => Number(item.share || 0) > Number(best.share || 0) ? item : best, taskDistribution.value[0])
  return `共 ${taskDistribution.value.length} 项任务，最大产出占比为“${top.task_name || '未命名任务'}” ${ratioPercent(top.share)}。`
})

const coefficientSummary = computed(() => {
  if (!coefficientDistribution.value.length) return '暂无绩效系数分布。'
  const highest = coefficientDistribution.value.reduce((best, item) => Number(item.coefficient || 0) > Number(best.coefficient || 0) ? item : best, coefficientDistribution.value[0])
  return `平均系数 ${number(summary.value.average_coefficient, 2)}，最高系数 ${number(summary.value.highest_coefficient, 2)}、最低系数 ${number(summary.value.lowest_coefficient, 2)}；最高系数区间为 ${number(highest.coefficient, 2)}。`
})

async function load() {
  loading.value = true
  error.value = ''
  try {
    analysis.value = await api.projectAnalysis(props.projectId)
  } catch (err) {
    analysis.value = null
    error.value = err.message
  } finally {
    loading.value = false
  }
}

onMounted(load)
watch(() => props.projectId, load)
watch(metricDefinitions, (definitions) => {
  if (!definitions.some((metric) => metric.key === selectedMetricKey.value)) selectedMetricKey.value = definitions[0]?.key || 'standard_hours'
}, { immediate: true })
</script>

<template>
  <div class="project-analysis">
    <ErrorBanner :message="error" @retry="load" />
    <LoadingState v-if="loading" />

    <template v-else-if="analysis && hasData">
      <header class="analysis-heading">
        <div>
          <p>PROJECT ANALYSIS / {{ project.year || '—' }}-{{ String(project.month || '—').padStart(2, '0') }}</p>
          <h3>{{ project.display_title || project.name || '项目分析' }}</h3>
          <span>{{ project.period_start || project.period?.start || '未设期间' }} — {{ project.period_end || project.period?.end || '未设期间' }}</span>
        </div>
        <dl class="analysis-identity">
          <div><dt>项目状态</dt><dd>{{ getStatusLabel(project.status) }}</dd></div>
          <div><dt>项目类型</dt><dd>{{ getProjectTypeLabel(project.project_type) }}</dd></div>
          <div><dt>业务模板</dt><dd>{{ project.template_name || '通用模板' }}</dd></div>
        </dl>
      </header>

      <section class="analysis-overview" aria-label="分析概览">
        <article><span>参与成员</span><strong>{{ Number(summary.employee_count || employees.length) }}</strong></article>
        <article class="analysis-overview-accent"><span>总完成率</span><strong>{{ completionPercent(summary.completion_rate) }}</strong></article>
        <article><span>平均系数</span><strong>{{ number(summary.average_coefficient, 2) }}</strong></article>
        <article><span>风险成员</span><strong>{{ Number(summary.at_risk_count || 0) }}</strong></article>
        <article><span>覆盖周次</span><strong>{{ Number(summary.work_weeks || weeklyEntriesTrend.length) }}</strong></article>
        <article><span>周度记录</span><strong>{{ Number(summary.weekly_entry_count || 0) }}</strong></article>
      </section>

      <section class="analysis-insights paper-section" aria-labelledby="analysis-insights-title">
        <div class="section-heading"><div><p>READING NOTES</p><h3 id="analysis-insights-title">项目洞察</h3></div><span class="analysis-count">{{ insights.length }} 条</span></div>
        <div v-if="insights.length" class="insight-list">
          <article v-for="(insight, index) in insights" :key="`${insight.title}-${index}`" :class="`level-${insight.level || 'info'}`">
            <span>{{ String(index + 1).padStart(2, '0') }}</span>
            <div><strong>{{ insight.title || '分析提示' }}</strong><p>{{ insight.detail || '暂无补充说明。' }}</p></div>
          </article>
        </div>
        <p v-else class="analysis-inline-empty">当前没有额外洞察。</p>
      </section>

      <div class="analysis-chart-grid">
        <section class="paper-section analysis-chart-card">
          <div class="analysis-card-heading"><div><p>TEMPLATE METRIC COMPARISON</p><h4>模板指标目标与实际对比</h4></div><label class="analysis-metric-select"><span>指标</span><select v-model="selectedMetricKey"><option v-for="metric in metricDefinitions" :key="metric.key" :value="metric.key">{{ metric.label }}（{{ metric.unit }}）</option></select></label></div>
          <EChart :option="targetTotalOption" height="310px" label="成员模板指标目标与实际对比柱状图" />
          <p class="analysis-chart-summary">{{ comparisonSummary }}</p>
          <details class="analysis-data-details"><summary>查看模板指标数据表</summary><div class="ledger-table-wrap"><table class="ledger-table analysis-table"><thead><tr><th>人员</th><th>目标{{ selectedMetric.label }}</th><th>实际{{ selectedMetric.label }}</th></tr></thead><tbody><tr v-for="item in employees" :key="item.employee_id"><td>{{ employeeName(item) }}</td><td>{{ number(metricTarget(item)) }} {{ selectedMetric.unit }}</td><td>{{ number(metricValue(item)) }} {{ selectedMetric.unit }}</td></tr></tbody></table></div></details>
        </section>

        <section class="paper-section analysis-chart-card">
          <div class="analysis-card-heading"><div><p>HOURS COMPOSITION</p><h4>工时构成</h4></div><span>基础 / 周度 / 跟进</span></div>
          <EChart :option="compositionOption" height="310px" label="成员投入构成堆叠柱状图" />
          <p class="analysis-chart-summary">{{ compositionSummary }}</p>
          <details class="analysis-data-details"><summary>查看工时构成数据表</summary><div class="ledger-table-wrap"><table class="ledger-table analysis-table"><thead><tr><th>人员</th><th>基础标准</th><th>周度标准</th><th>跟进</th><th>合计</th></tr></thead><tbody><tr v-for="item in employees" :key="item.employee_id"><td>{{ employeeName(item) }}</td><td>{{ number(item.base_standard_hours) }} h</td><td>{{ number(item.weekly_standard_hours) }} h</td><td>{{ number(item.followup_hours) }} h</td><td>{{ number(item.total_hours) }} h</td></tr></tbody></table></div></details>
        </section>

        <section class="paper-section analysis-chart-card">
          <div class="analysis-card-heading"><div><p>WEEKLY TREND</p><h4>周度工时趋势</h4></div><span>周起始日</span></div>
          <div v-if="trendRows.length" class="analysis-chart-body">
            <EChart :option="weeklyOption" height="310px" label="周度标准工时趋势折线图" />
            <p class="analysis-chart-summary">{{ weeklySummary }}</p>
            <details class="analysis-data-details"><summary>查看趋势数据表</summary><div class="ledger-table-wrap"><table class="ledger-table analysis-table"><thead><tr><th>周期</th><th>人数</th><th>任务/记录数</th><th>标准工时</th></tr></thead><tbody><tr v-for="item in trendRows" :key="item.period_label"><td>{{ item.period_label }}</td><td>{{ Number(item.employee_count || 0) }}</td><td>{{ Number(item.entry_count || 0) }}</td><td>{{ number(item.standard_hours) }} h</td></tr></tbody></table></div></details>
          </div>
          <EmptyState v-else title="暂无趋势数据" description="该项目没有可分析的周度记录或有效周周期。" />
        </section>

        <section class="paper-section analysis-chart-card">
          <div class="analysis-card-heading"><div><p>TASK OUTPUT</p><h4>任务产出占比</h4></div><span>按产出秒数</span></div>
          <EChart :option="taskOption" height="310px" label="任务产出秒数占比饼图" />
          <p class="analysis-chart-summary">{{ taskSummary }}</p>
          <details class="analysis-data-details"><summary>查看任务产出数据表</summary><div class="ledger-table-wrap"><table class="ledger-table analysis-table"><thead><tr><th>任务</th><th>产出秒数</th><th>标准工时</th><th>占比</th></tr></thead><tbody><tr v-for="item in taskDistribution" :key="item.task_name"><td>{{ item.task_name }}</td><td>{{ number(item.output_seconds, 0) }} s</td><td>{{ number(item.standard_hours) }} h</td><td>{{ ratioPercent(item.share) }}</td></tr></tbody></table></div></details>
        </section>

        <section class="paper-section analysis-chart-card analysis-chart-wide">
          <div class="analysis-card-heading"><div><p>COEFFICIENT DISTRIBUTION</p><h4>绩效系数分布</h4></div><span>人数</span></div>
          <EChart :option="coefficientOption" height="310px" label="绩效系数区间人数分布柱状图" />
          <p class="analysis-chart-summary">{{ coefficientSummary }}</p>
          <details class="analysis-data-details"><summary>查看系数分布数据表</summary><div class="ledger-table-wrap"><table class="ledger-table analysis-table"><thead><tr><th>系数</th><th>人数</th></tr></thead><tbody><tr v-for="item in coefficientDistribution" :key="item.coefficient"><td>{{ number(item.coefficient, 2) }}</td><td>{{ Number(item.count || 0) }}</td></tr></tbody></table></div></details>
        </section>
      </div>

      <section class="paper-section analysis-ledger">
        <div class="section-heading"><div><p>MEMBER ANALYSIS</p><h3>成员分析</h3></div><span class="analysis-count">{{ employees.length }} 人</span></div>
        <div class="ledger-table-wrap"><table class="ledger-table analysis-employee-table"><thead><tr><th>排名</th><th>人员</th><th>目标工时</th><th>标准工时</th><th>跟进工时</th><th>总计工时</th><th>超出率</th><th>系数</th><th>完成率</th><th>产出</th><th>风险</th></tr></thead><tbody><tr v-for="item in employees" :key="item.employee_id"><td>{{ Number(item.rank || 0) }}</td><td class="analysis-name-cell">{{ employeeName(item) }}</td><td>{{ number(item.target_hours) }} h</td><td>{{ number(item.standard_hours) }} h</td><td>{{ number(item.followup_hours) }} h</td><td class="analysis-hours-cell">{{ number(item.total_hours) }} h</td><td>{{ percent(item.excess_rate) }}</td><td>{{ number(item.coefficient, 2) }}</td><td>{{ completionPercent(item.completion_rate) }}</td><td>{{ number(item.output_value) }} {{ item.output_unit || '' }}</td><td><span :class="['risk-mark', { 'risk-mark-active': isAtRisk(item) }]">{{ isAtRisk(item) ? '需关注' : '正常' }}</span></td></tr></tbody></table></div>
      </section>

      <section class="paper-section analysis-ledger">
        <div class="section-heading"><div><p>TASK ANALYSIS</p><h3>任务分析</h3></div><span class="analysis-count">{{ taskDistribution.length }} 项</span></div>
        <div class="ledger-table-wrap"><table class="ledger-table analysis-task-table"><thead><tr><th>任务</th><th>产出秒数</th><th>标准工时</th><th>产出占比</th></tr></thead><tbody><tr v-for="item in taskDistribution" :key="item.task_name"><td class="analysis-name-cell">{{ item.task_name }}</td><td>{{ number(item.output_seconds, 0) }} s</td><td>{{ number(item.standard_hours) }} h</td><td>{{ ratioPercent(item.share) }}</td></tr></tbody></table></div>
      </section>

      <section class="paper-section analysis-ledger">
        <div class="section-heading"><div><p>WEEKLY ENTRY ANALYSIS</p><h3>周度记录分析</h3></div><span class="analysis-count">{{ weeklyEntriesTrend.length }} 周</span></div>
        <div class="ledger-table-wrap"><table class="ledger-table analysis-daily-table"><thead><tr><th>周起始日</th><th>参与人数</th><th>记录数</th><th>标准工时</th></tr></thead><tbody><tr v-for="item in weeklyEntriesTrend" :key="item.week_start || item.label"><td>{{ item.week_start || item.label || '—' }}</td><td>{{ Number(item.employee_count || 0) }}</td><td>{{ Number(item.entry_count || 0) }}</td><td class="analysis-hours-cell">{{ number(item.standard_hours) }} h</td></tr></tbody></table></div>
      </section>

      <section v-if="weeklyTrend.length" class="paper-section analysis-ledger">
        <div class="section-heading"><div><p>WEEKLY CYCLE ANALYSIS</p><h3>周周期分析</h3></div><span class="analysis-count">{{ weeklyTrend.length }} 周</span></div>
        <div class="ledger-table-wrap"><table class="ledger-table analysis-daily-table"><thead><tr><th>周期</th><th>起止日期</th><th>参与人数</th><th>任务数</th><th>标准工时</th></tr></thead><tbody><tr v-for="item in weeklyTrend" :key="item.cycle_index"><td>{{ item.label }}</td><td>{{ item.start_date || '—' }} — {{ item.end_date || '—' }}</td><td>{{ Number(item.employee_count || 0) }}</td><td>{{ Number(item.task_count || 0) }}</td><td class="analysis-hours-cell">{{ number(item.standard_hours) }} h</td></tr></tbody></table></div>
      </section>
    </template>

    <EmptyState v-else-if="!error" title="暂无项目分析" description="项目核算或周度记录产生后，分析图表会自动汇总。" />
  </div>
</template>

<style scoped>
.project-analysis { display: grid; gap: 22px; min-width: 0; }
.analysis-heading { display: flex; justify-content: space-between; align-items: center; gap: 24px; padding: 25px; color: #f6f0e4; background: #2b2c28; border-left: 4px solid var(--red); }
.analysis-heading p { margin: 0 0 3px; color: #d47868; font-size: 9px; font-weight: 600; letter-spacing: .14em; }
.analysis-heading h3 { margin: 0 0 4px; font: 700 25px/1.3 var(--serif); }
.analysis-heading > div > span { color: #bbb9b0; font-size: 11px; }
.analysis-identity { display: flex; margin: 0; }
.analysis-identity div { min-width: 105px; padding-left: 17px; border-left: 1px solid #4a4b44; }
.analysis-identity dt { color: #96968e; font-size: 9px; }
.analysis-identity dd { margin: 3px 0 0; font: 700 15px var(--serif); }
.analysis-overview { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); background: var(--sheet); border: 1px solid var(--line); box-shadow: var(--shadow); }
.analysis-overview article { min-width: 0; padding: 15px 18px; border-right: 1px solid var(--line); }
.analysis-overview article:last-child { border-right: 0; }
.analysis-overview span { display: block; color: var(--ink-soft); font-size: 9px; font-weight: 600; letter-spacing: .08em; }
.analysis-overview strong { display: block; margin-top: 2px; font: 700 22px/1.3 var(--serif); }
.analysis-overview-accent { color: white; background: var(--red); }
.analysis-overview-accent span { color: rgba(255,255,255,.76); }
.analysis-insights { overflow: hidden; }
.analysis-count { color: var(--ink-soft); font-size: 11px; }
.insight-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.insight-list article { display: grid; grid-template-columns: 34px 1fr; gap: 12px; padding: 18px 22px; border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); }
.insight-list article:nth-child(even) { border-right: 0; }
.insight-list article:nth-last-child(-n+2) { border-bottom: 0; }
.insight-list article > span { color: var(--red); font: 700 18px/1.4 var(--serif); }
.insight-list strong { display: block; font: 700 14px/1.45 var(--serif); }
.insight-list p { margin: 4px 0 0; color: var(--ink-soft); font-size: 11px; line-height: 1.65; }
.insight-list .level-warning { background: var(--amber-wash); }
.insight-list .level-success { background: var(--green-wash); }
.analysis-chart-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 22px; }
.analysis-chart-card { min-width: 0; overflow: hidden; }
.analysis-chart-wide { grid-column: 1 / -1; }
.analysis-card-heading { display: flex; justify-content: space-between; align-items: flex-start; gap: 15px; padding: 20px 22px 0; }
.analysis-card-heading p { margin: 0 0 2px; color: var(--red); font-size: 8px; font-weight: 600; letter-spacing: .16em; }
.analysis-card-heading h4 { margin: 0; font: 700 18px/1.35 var(--serif); }
.analysis-card-heading > span { color: var(--ink-faint); font-size: 10px; white-space: nowrap; }
.analysis-chart-summary { margin: 0; padding: 0 22px 18px; color: var(--ink-soft); font-size: 11px; line-height: 1.7; }
.analysis-metric-select { display: grid; gap: 4px; min-width: 150px; }
.analysis-metric-select span { color: var(--ink-faint); font-size: 9px; font-weight: 600; letter-spacing: .08em; }
.analysis-metric-select select { min-height: 34px; padding: 5px 28px 5px 9px; }
.analysis-data-details { border-top: 1px solid var(--line); }
.analysis-data-details summary { padding: 11px 22px; color: var(--red); cursor: pointer; font-size: 11px; font-weight: 600; }
.analysis-table { min-width: 520px; font-size: 12px; }
.analysis-ledger { min-width: 0; overflow: hidden; }
.analysis-employee-table { min-width: 1120px; }
.analysis-task-table { min-width: 650px; }
.analysis-daily-table { min-width: 560px; }
.analysis-name-cell { font-family: var(--serif); font-weight: 600; }
.analysis-hours-cell { color: var(--red-dark); font-weight: 700; }
.risk-mark { display: inline-block; padding: 2px 7px; color: var(--green); background: var(--green-wash); border: 1px solid #9cb5a4; font-size: 10px; font-weight: 700; }
.risk-mark-active { color: var(--red-dark); background: var(--red-wash); border-color: #d7a99f; }
.analysis-inline-empty { margin: 0; padding: 28px; color: var(--ink-faint); text-align: center; }

@media (max-width: 1100px) {
  .analysis-overview { grid-template-columns: repeat(3, 1fr); }
  .analysis-overview article:nth-child(3) { border-right: 0; }
  .analysis-overview article:nth-child(-n+3) { border-bottom: 1px solid var(--line); }
}

@media (max-width: 800px) {
  .analysis-heading { align-items: flex-start; flex-direction: column; }
  .analysis-identity { width: 100%; }
  .analysis-chart-grid { grid-template-columns: 1fr; }
  .analysis-chart-wide { grid-column: auto; }
  .insight-list { grid-template-columns: 1fr; }
  .insight-list article { border-right: 0; border-bottom: 1px solid var(--line) !important; }
  .insight-list article:last-child { border-bottom: 0 !important; }
}

@media (max-width: 520px) {
  .analysis-heading { padding: 20px; }
  .analysis-identity { display: grid; grid-template-columns: 1fr 1fr; }
  .analysis-identity div { padding: 7px 0 0; border-left: 0; border-top: 1px solid #4a4b44; }
  .analysis-overview { grid-template-columns: repeat(2, 1fr); }
  .analysis-overview article { padding: 13px; }
  .analysis-overview article:nth-child(2n) { border-right: 0; }
  .analysis-overview article:nth-child(3) { border-right: 1px solid var(--line); }
  .analysis-overview article:nth-child(-n+4) { border-bottom: 1px solid var(--line); }
  .analysis-overview strong { font-size: 19px; }
  .analysis-card-heading { padding-inline: 16px; }
  .analysis-chart-summary { padding-inline: 16px; }
}
</style>
