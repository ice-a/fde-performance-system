<script setup>
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import api from '../api'
import MetricCard from '../components/MetricCard.vue'
import EChart from '../components/EChart.vue'
import StatusBadge from '../components/StatusBadge.vue'
import EmptyState from '../components/EmptyState.vue'
import LoadingState from '../components/LoadingState.vue'
import ErrorBanner from '../components/ErrorBanner.vue'

const projects = ref([])
const monthly = ref(null)
const trend = ref(null)
const loading = ref(true)
const error = ref('')

const now = new Date()
const year = now.getFullYear()
const month = now.getMonth() + 1

const currentProjects = computed(() => projects.value.filter((item) => item.year === year && item.month === month))
const completed = computed(() => currentProjects.value.filter((item) => item.status === 'completed').length)
const pending = computed(() => currentProjects.value.filter((item) => item.status !== 'completed').length)
const totals = computed(() => monthly.value?.totals || {})
const recent = computed(() => projects.value.slice(0, 6))
const trendMonths = computed(() => trend.value?.months || [])
const templateDistribution = computed(() => {
  const counts = new Map()
  projects.value.forEach((project) => {
    const key = project.template_name || project.template_id || '通用模板'
    counts.set(key, (counts.get(key) || 0) + 1)
  })
  return [...counts.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
})
const templateChartOption = computed(() => ({
  animationDuration: 450,
  color: ['#a33527', '#20211e', '#9a681e', '#315c47', '#76665a'],
  tooltip: { trigger: 'item', formatter: '{b}<br/>业务：{c} 个（{d}%）' },
  legend: { type: 'scroll', orient: 'vertical', right: 0, top: 'center', bottom: 8 },
  series: [{ name: '模板分布', type: 'pie', radius: ['42%', '70%'], center: ['38%', '48%'], itemStyle: { borderColor: '#fbf9f3', borderWidth: 2 }, label: { formatter: '{b}\n{d}%' }, data: templateDistribution.value }]
}))
const trendChartOption = computed(() => ({
  animationDuration: 450,
  color: ['#a33527', '#20211e'],
  tooltip: { trigger: 'axis', valueFormatter: (value) => `${Number(value || 0).toFixed(1)} h` },
  legend: { data: ['目标投入', '实际总投入'], bottom: 0 },
  grid: { left: 48, right: 22, top: 28, bottom: 54 },
  xAxis: { type: 'category', boundaryGap: false, data: trendMonths.value.map((item) => `${item.month} 月`) },
  yAxis: { type: 'value', name: '小时', splitLine: { lineStyle: { color: '#e4dccd' } } },
  series: [
    { name: '目标投入', type: 'line', data: trendMonths.value.map((item) => Number(item.target_hours || 0)), symbolSize: 7, lineStyle: { width: 2 }, areaStyle: { opacity: .08 } },
    { name: '实际总投入', type: 'line', data: trendMonths.value.map((item) => Number(item.total_hours || 0)), symbolSize: 7, lineStyle: { width: 2, type: 'dashed' } }
  ]
}))

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [projectData, reportData, trendData] = await Promise.all([
      api.projects(),
      api.monthlyReport({ year, month }),
      api.trendReport({ year })
    ])
    projects.value = Array.isArray(projectData) ? projectData : projectData?.projects || []
    monthly.value = reportData
    trend.value = trendData
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <section class="view-stack">
    <ErrorBanner :message="error" @retry="load" />
    <LoadingState v-if="loading" />

    <template v-else>
      <section class="hero-ledger">
        <div class="hero-copy">
          <p class="kicker">CURRENT LEDGER · {{ year }}.{{ String(month).padStart(2, '0') }}</p>
          <h2>本月工作，<br><em>逐项可核。</em></h2>
          <p>从业务立项、成员认领到投入核算，在同一册台账内完成。每一项数字都保留清晰的来处。</p>
          <RouterLink to="/projects/new" class="button button-primary">登记本月业务 <span>→</span></RouterLink>
        </div>
        <div class="hero-ledger-lines" aria-hidden="true">
          <div><span>01</span><b></b><small>PROJECT</small></div>
          <div><span>02</span><b></b><small>PERFORMANCE</small></div>
          <div><span>03</span><b></b><small>REPORT</small></div>
        </div>
      </section>

      <section class="metrics-grid" aria-label="本月概览">
        <MetricCard index="01" label="本月业务" :value="currentProjects.length" :note="`${year} 年 ${month} 月`" />
        <MetricCard index="02" label="已完成" :value="completed" note="状态：已完成" accent />
        <MetricCard index="03" label="待处理" :value="pending" note="草稿及处理中" />
        <MetricCard index="04" label="总计投入" :value="Number(totals.total_hours || 0).toFixed(1)" note="小时" />
      </section>

      <section class="paper-section chart-panel" aria-labelledby="annual-trend-title">
        <div class="section-heading"><div><p>ANNUAL TREND · {{ year }}</p><h3 id="annual-trend-title">年度目标与实际趋势</h3></div><span class="chart-summary">仅统计已完成项目</span></div>
        <EmptyState v-if="!trendMonths.length" title="暂无年度趋势" description="完成本年业务后，十二个月的目标与实际投入会在这里形成对照。" />
        <template v-else>
          <EChart :option="trendChartOption" height="340px" label="年度各月目标投入与实际总投入趋势图" />
          <details class="chart-data-table"><summary>查看图表数据表</summary><div class="ledger-table-wrap"><table class="ledger-table"><thead><tr><th>月份</th><th>目标投入</th><th>标准投入</th><th>实际总投入</th><th>平均系数</th><th>业务数</th></tr></thead><tbody><tr v-for="item in trendMonths" :key="item.month"><td>{{ item.month }} 月</td><td>{{ Number(item.target_hours || 0).toFixed(1) }}</td><td>{{ Number(item.standard_hours || 0).toFixed(1) }}</td><td>{{ Number(item.total_hours || 0).toFixed(1) }}</td><td>{{ Number(item.average_coefficient || 0).toFixed(2) }}</td><td>{{ item.project_count || 0 }}</td></tr></tbody></table></div></details>
        </template>
      </section>

      <section class="paper-section chart-panel" aria-labelledby="template-distribution-title">
        <div class="section-heading"><div><p>TEMPLATE MIX</p><h3 id="template-distribution-title">项目模板分布</h3></div><span class="chart-summary">{{ templateDistribution.length }} 个模板</span></div>
        <EmptyState v-if="!templateDistribution.length" title="暂无模板分布" description="创建带行业模板的项目后，这里会自动形成分布图。" />
        <template v-else>
          <EChart :option="templateChartOption" height="320px" label="项目行业模板分布饼图" />
          <details class="chart-data-table"><summary>查看模板分布数据表</summary><div class="ledger-table-wrap"><table class="ledger-table"><thead><tr><th>模板</th><th>项目数</th></tr></thead><tbody><tr v-for="item in templateDistribution" :key="item.name"><td>{{ item.name }}</td><td>{{ item.value }}</td></tr></tbody></table></div></details>
        </template>
      </section>

      <div class="two-column dashboard-grid">
        <section class="paper-section">
          <div class="section-heading">
            <div><p>RECENT ENTRIES</p><h3>近期业务</h3></div>
            <RouterLink to="/projects">查看全部</RouterLink>
          </div>
          <EmptyState v-if="!recent.length" title="尚无业务记录" description="从新建业务开始建立本月台账。">
            <RouterLink to="/projects/new" class="text-link">登记业务 →</RouterLink>
          </EmptyState>
          <div v-else class="project-list compact">
            <RouterLink v-for="item in recent" :key="item.id" :to="`/projects/${item.id}`" class="project-row">
              <div class="project-identity"><span>{{ item.template_name || '业务模板' }}</span><strong>{{ item.display_title || item.name }}</strong></div>
              <StatusBadge :status="item.status" />
              <span class="row-arrow">↗</span>
            </RouterLink>
          </div>
        </section>

        <section class="paper-section summary-panel">
          <div class="section-heading"><div><p>MONTHLY TOTALS</p><h3>本月汇总</h3></div></div>
          <dl class="summary-list">
            <div><dt>业务数</dt><dd>{{ totals.project_count ?? currentProjects.length }}</dd></div>
            <div><dt>参与成员</dt><dd>{{ totals.employee_count ?? 0 }}</dd></div>
            <div><dt>目标投入</dt><dd>{{ Number(totals.target_hours || 0).toFixed(1) }} h</dd></div>
            <div><dt>标准投入</dt><dd>{{ Number(totals.standard_hours || 0).toFixed(1) }} h</dd></div>
            <div><dt>跟进投入</dt><dd>{{ Number(totals.followup_hours || 0).toFixed(1) }} h</dd></div>
            <div class="summary-total"><dt>总投入</dt><dd>{{ Number(totals.total_hours || 0).toFixed(1) }} h</dd></div>
          </dl>
          <RouterLink to="/reports" class="button button-ghost">查阅完整报表</RouterLink>
        </section>
      </div>
    </template>
  </section>
</template>
