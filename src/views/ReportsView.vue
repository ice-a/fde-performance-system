<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import api from '../api'
import EChart from '../components/EChart.vue'
import EmptyState from '../components/EmptyState.vue'
import LoadingState from '../components/LoadingState.vue'
import ErrorBanner from '../components/ErrorBanner.vue'

const mode = ref('monthly')
const loading = ref(false)
const error = ref('')
const report = ref(null)
const projects = ref([])
const now = new Date()
const filters = reactive({ year: now.getFullYear(), month: now.getMonth() + 1 })

const rows = computed(() => report.value?.employees || report.value?.projects || [])
const totals = computed(() => report.value?.totals || {})
const templateDistribution = computed(() => {
  const source = projects.value.filter((project) => !filters.year || Number(project.year) === Number(filters.year)).filter((project) => mode.value !== 'monthly' || !filters.month || Number(project.month) === Number(filters.month))
  const counts = new Map()
  source.forEach((project) => {
    const key = project.template_name || project.template_id || '通用模板'
    counts.set(key, (counts.get(key) || 0) + 1)
  })
  return [...counts.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
})
const templateChartOption = computed(() => ({
  animationDuration: 450,
  color: ['#a33527', '#20211e', '#9a681e', '#315c47'],
  tooltip: { trigger: 'item', formatter: '{b}<br/>业务：{c} 个（{d}%）' },
  legend: { type: 'scroll', orient: 'vertical', right: 0, top: 'center', bottom: 8 },
  series: [{ name: '模板分布', type: 'pie', radius: ['42%', '70%'], center: ['38%', '48%'], itemStyle: { borderColor: '#fbf9f3', borderWidth: 2 }, label: { formatter: '{b}\n{d}%' }, data: templateDistribution.value }]
}))
const reportChartOption = computed(() => {
  const source = rows.value.slice(0, 12)
  return {
    animationDuration: 450,
    color: ['#a33527', '#20211e', '#9a681e'],
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (value) => `${Number(value || 0).toFixed(1)} h` },
    legend: { data: ['标准投入', '总投入'], bottom: 0 },
    grid: { left: 46, right: 20, top: 28, bottom: 70 },
    xAxis: { type: 'category', data: source.map((row) => row.employee_name || row.name || `成员 #${row.employee_id}`), axisLabel: { interval: 0, rotate: source.value.length > 5 ? 24 : 0 } },
    yAxis: { type: 'value', name: '小时', splitLine: { lineStyle: { color: '#e4dccd' } } },
    series: [
      { name: '标准投入', type: 'bar', data: source.map((row) => Number(row.standard_hours || 0)), barMaxWidth: 28 },
      { name: '总投入', type: 'bar', data: source.map((row) => Number(row.total_hours || 0)), barMaxWidth: 28 }
    ]
  }
})

async function load() {
  loading.value = true
  error.value = ''
  try {
    const projectData = await api.projects({ year: filters.year, month: mode.value === 'monthly' ? filters.month : '' })
    projects.value = Array.isArray(projectData) ? projectData : projectData?.projects || []
    report.value = mode.value === 'monthly'
      ? await api.monthlyReport({ year: filters.year, month: filters.month })
      : await api.annualReport({ year: filters.year })
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

function switchMode(next) {
  mode.value = next
  load()
}

onMounted(load)
</script>

<template>
  <section class="view-stack">
    <div class="report-switch" role="tablist" aria-label="报表周期">
      <button type="button" role="tab" :aria-selected="mode === 'monthly'" :class="{ active: mode === 'monthly' }" @click="switchMode('monthly')">月度汇总</button>
      <button type="button" role="tab" :aria-selected="mode === 'annual'" :class="{ active: mode === 'annual' }" @click="switchMode('annual')">年度汇总</button>
    </div>

    <form class="filter-strip report-filters" @submit.prevent="load">
      <label><span>年度</span><input v-model.number="filters.year" type="number" min="2000" max="2100" /></label>
      <label v-if="mode === 'monthly'"><span>月份</span><select v-model.number="filters.month"><option v-for="item in 12" :key="item" :value="item">{{ item }} 月</option></select></label>
      <button class="button button-dark" type="submit">生成报表</button>
    </form>

    <ErrorBanner :message="error" @retry="load" />
    <LoadingState v-if="loading" />

    <template v-else>
      <section class="report-summary">
        <div><p>{{ mode === 'monthly' ? 'MONTHLY REPORT' : 'ANNUAL REPORT' }}</p><h2>{{ filters.year }}<span v-if="mode === 'monthly'">.{{ String(filters.month).padStart(2, '0') }}</span></h2></div>
        <dl>
          <div><dt>业务</dt><dd>{{ totals.project_count ?? report?.projects?.length ?? 0 }}</dd></div>
          <div><dt>成员</dt><dd>{{ totals.employee_count ?? rows.length }}</dd></div>
          <div><dt>总投入</dt><dd>{{ Number(totals.total_hours || 0).toFixed(1) }} h</dd></div>
          <div><dt>平均系数</dt><dd>{{ Number(totals.average_coefficient || totals.weighted_coefficient || 0).toFixed(2) }}</dd></div>
        </dl>
      </section>

      <section v-if="rows.length" class="paper-section chart-panel" aria-labelledby="report-chart-title">
        <div class="section-heading"><div><p>WORKLOAD COMPARISON</p><h3 id="report-chart-title">成员投入对比</h3></div><span class="chart-summary">总计 {{ Number(totals.total_hours || 0).toFixed(1) }} h</span></div>
        <EChart :option="reportChartOption" height="340px" label="成员标准投入与总投入对比图" />
        <p class="chart-readable-summary">图表按成员对比标准投入与总投入；完整数值同时保留在下方台账表格中。</p>
      </section>

      <section class="paper-section chart-panel" aria-labelledby="report-template-title">
        <div class="section-heading"><div><p>TEMPLATE MIX</p><h3 id="report-template-title">报表模板分布</h3></div><span class="chart-summary">{{ templateDistribution.length }} 个模板</span></div>
        <EmptyState v-if="!templateDistribution.length" title="暂无模板分布" description="本期项目包含行业模板后，分布图会自动显示。" />
        <template v-else>
          <EChart :option="templateChartOption" height="320px" label="本期项目行业模板分布饼图" />
          <details class="chart-data-table"><summary>查看模板分布数据表</summary><div class="ledger-table-wrap"><table class="ledger-table"><thead><tr><th>模板</th><th>项目数</th></tr></thead><tbody><tr v-for="item in templateDistribution" :key="item.name"><td>{{ item.name }}</td><td>{{ item.value }}</td></tr></tbody></table></div></details>
        </template>
      </section>

      <section class="paper-section table-paper">
        <div v-if="rows.length" class="ledger-table-wrap">
          <table class="ledger-table report-table">
            <thead v-if="mode === 'monthly'"><tr><th>成员</th><th>业务</th><th>月数</th><th>目标投入</th><th>标准投入</th><th>跟进</th><th>总投入</th><th>平均系数</th></tr></thead>
            <thead v-else><tr><th>成员</th><th>参与月数</th><th>业务数</th><th>目标投入</th><th>标准投入</th><th>总投入</th><th>平均系数</th><th>跟进数</th><th>跟进投入</th></tr></thead>
            <tbody>
              <tr v-for="(row, index) in rows" :key="row.employee_id || index">
                <td class="table-title">{{ row.employee_name || row.name || `成员 #${row.employee_id}` }}</td>
                <template v-if="mode === 'monthly'">
                  <td>{{ row.project_count ?? row.projects ?? '—' }}</td><td>{{ row.month_count ?? 1 }}</td><td>{{ Number(row.target_hours || 0).toFixed(1) }}</td><td>{{ Number(row.standard_hours || 0).toFixed(1) }}</td><td>{{ Number(row.followup_count || 0) }}</td><td>{{ Number(row.total_hours || 0).toFixed(1) }}</td><td><strong>{{ Number(row.average_coefficient || row.coefficient || 0).toFixed(2) }}</strong></td>
                </template>
                <template v-else>
                  <td>{{ row.month_count || 0 }}</td><td>{{ row.project_count || 0 }}</td><td>{{ Number(row.target_hours || 0).toFixed(1) }}</td><td>{{ Number(row.standard_hours || 0).toFixed(1) }}</td><td>{{ Number(row.total_hours || 0).toFixed(1) }}</td><td><strong>{{ Number(row.average_coefficient || 0).toFixed(2) }}</strong></td><td>{{ Number(row.followup_count || 0) }}</td><td>{{ Number(row.followup_hours || 0).toFixed(1) }}</td>
                </template>
              </tr>
            </tbody>
          </table>
        </div>
        <EmptyState v-else title="本期暂无完成业务" description="当月完成业务后，汇总数据会自动归入报表。" />
      </section>
    </template>
  </section>
</template>
