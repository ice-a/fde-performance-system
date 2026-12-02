<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import api from '../api'
import EmptyState from '../components/EmptyState.vue'
import ErrorBanner from '../components/ErrorBanner.vue'
import LoadingState from '../components/LoadingState.vue'

const rows = ref([])
const projects = ref([])
const employees = ref([])
const loading = ref(true)
const error = ref('')
const filters = reactive({ project_id: '', employee_id: '', q: '', week_start: '', week_end: '' })

const filteredProjects = computed(() => projects.value)
const totalHours = computed(() => rows.value.reduce((sum, row) => sum + Number(row.standard_hours || 0), 0))
const weekCount = computed(() => new Set(rows.value.map((row) => row.week_start).filter(Boolean)).size)

function normalizeRows(data) {
  if (Array.isArray(data)) return data
  return data?.rows || data?.entries || data?.weekly_entries || []
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    rows.value = normalizeRows(await api.globalWeekly({ ...filters }))
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

function resetFilters() {
  Object.assign(filters, { project_id: '', employee_id: '', q: '', week_start: '', week_end: '' })
  load()
}

onMounted(async () => {
  try {
    const [projectData, employeeData] = await Promise.all([api.projectOptions(), api.employees()])
    projects.value = Array.isArray(projectData) ? projectData : projectData?.projects || []
    employees.value = Array.isArray(employeeData) ? employeeData : employeeData?.employees || []
  } catch (err) {
    error.value = err.message
  }
  await load()
})
</script>

<template>
  <div class="view-stack global-ledger-view">
    <section class="ledger-summary-bar daily-summary-bar">
      <div><span>当前记录</span><strong>{{ rows.length }}</strong></div>
      <div><span>覆盖周次</span><strong>{{ weekCount }}</strong></div>
      <div><span>标准投入合计</span><strong>{{ totalHours.toFixed(2) }}</strong></div>
      <div><span>涉及业务</span><strong>{{ new Set(rows.map((row) => row.project_id)).size }}</strong></div>
      <div><span>涉及成员</span><strong>{{ new Set(rows.map((row) => row.employee_id)).size }}</strong></div>
    </section>

    <section class="paper-section">
      <div class="section-heading"><div><p>FILTER / ARCHIVE</p><h3>周期台账筛选</h3></div></div>
      <div class="filter-strip global-daily-filters">
        <label><span>业务</span><select v-model="filters.project_id" @change="load"><option value="">全部业务</option><option v-for="item in filteredProjects" :key="item.id" :value="String(item.id)">{{ item.display_title || `${item.year}.${String(item.month).padStart(2, '0')} · ${item.name}` }}</option></select></label>
        <label><span>成员</span><select v-model="filters.employee_id" @change="load"><option value="">全部成员</option><option v-for="item in employees" :key="item.id" :value="String(item.id)">{{ item.name }}</option></select></label>
        <label class="search-field"><span>关键字</span><input v-model.trim="filters.q" type="search" placeholder="任务、备注或姓名" @keyup.enter="load" @search="load"></label>
        <label><span>起始周</span><input v-model="filters.week_start" type="date" @change="load" /></label>
        <label><span>结束周</span><input v-model="filters.week_end" type="date" @change="load" /></label>
        <button class="button button-dark" type="button" @click="load">查询</button>
        <button class="button button-quiet" type="button" @click="resetFilters">重置</button>
      </div>
    </section>

    <ErrorBanner :message="error" @retry="load" />
    <LoadingState v-if="loading" />

    <section v-else class="paper-section table-paper">
      <div class="section-heading">
        <div><p>WEEKLY LEDGER / ALL BUSINESSES</p><h3>周期工作明细</h3></div>
        <span class="section-counter">{{ rows.length }} RECORDS</span>
      </div>
      <div v-if="rows.length" class="ledger-table-wrap">
        <table class="ledger-table global-daily-table">
          <thead><tr><th>周起始日</th><th>周结束日</th><th>业务</th><th>成员</th><th>任务</th><th>产出量</th><th>单位秒数</th><th>标准投入</th></tr></thead>
          <tbody>
            <tr v-for="row in rows" :key="row.id">
              <td class="date-cell">{{ row.week_start || '—' }}</td>
              <td class="date-cell">{{ row.week_end || '—' }}</td>
              <td><RouterLink class="table-title" :to="`/projects/${row.project_id}`">{{ row.project_name || '进入项目' }}</RouterLink></td>
              <td>{{ row.employee_name || '—' }}</td>
              <td><span class="table-title">{{ row.task_name || '—' }}</span><small v-if="row.notes">{{ row.notes }}</small></td>
              <td>{{ row.output_value ?? '—' }}</td><td>{{ row.unit_seconds ?? '—' }}</td>
              <td><strong class="hours-cell">{{ Number(row.standard_hours ?? 0).toFixed(2) }}</strong></td>
            </tr>
          </tbody>
        </table>
      </div>
      <EmptyState v-else title="没有符合条件的周期记录" description="调整业务、成员、周期或关键字后重新查询。" />
    </section>
  </div>
</template>
