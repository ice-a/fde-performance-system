<script setup>
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import api from '../api'
import { getProjectTypeLabel } from '../../shared/app-config.js'
import EmptyState from './EmptyState.vue'
import ErrorBanner from './ErrorBanner.vue'
import LoadingState from './LoadingState.vue'

const props = defineProps({
  employee: { type: Object, required: true }
})

const records = ref([])
const years = ref([])
const selectedYear = ref('')
const loading = ref(false)
const error = ref('')

const visibleYears = computed(() => [...new Set([...years.value, ...(selectedYear.value ? [selectedYear.value] : [])])]
  .filter(Boolean)
  .sort((a, b) => Number(b) - Number(a)))

function normalize(data) {
  if (Array.isArray(data)) return data
  return data?.performance || data?.records || data?.rows || []
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const data = await api.employeePerformance(props.employee.id, selectedYear.value ? { year: selectedYear.value } : {})
    const rows = normalize(data)
    records.value = rows
    const foundYears = rows.map((item) => Number(item.year)).filter(Boolean)
    if (!selectedYear.value) years.value = [...new Set(foundYears)].sort((a, b) => b - a)
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

watch(selectedYear, load)
watch(() => props.employee.id, () => {
  selectedYear.value = ''
  records.value = []
  years.value = []
  load()
}, { immediate: true })

function formatRate(value) {
  return `${(Number(value || 0) * 100).toFixed(1)}%`
}
</script>

<template>
  <section class="employee-performance-panel" aria-label="历史周期绩效">
    <header class="performance-history-head">
      <div>
        <p>PERIOD ARCHIVE</p>
        <h4>{{ employee.name }} · 历史周期绩效</h4>
      </div>
      <label>
        <span>年份</span>
        <select v-model="selectedYear">
          <option value="">全部年份</option>
          <option v-for="year in visibleYears" :key="year" :value="year">{{ year }} 年</option>
        </select>
      </label>
    </header>

    <ErrorBanner :message="error" @retry="load" />
    <LoadingState v-if="loading" />
    <template v-else>
      <div v-if="records.length" class="ledger-table-wrap performance-history-table-wrap">
        <table class="ledger-table performance-history-table">
          <thead>
            <tr><th>年月</th><th>项目</th><th>目标工时</th><th>产出</th><th>标准工时</th><th>跟进</th><th>总计</th><th>超出率</th><th>系数</th><th>备注</th></tr>
          </thead>
          <tbody>
            <tr v-for="record in records" :key="record.id">
              <td class="date-cell">{{ record.year }}.{{ String(record.month).padStart(2, '0') }}</td>
              <td>
                <RouterLink class="table-title" :to="`/projects/${record.project_id}`">{{ record.project_name || `项目 #${record.project_id}` }}</RouterLink>
                <small>{{ getProjectTypeLabel(record.project_type) }}</small>
              </td>
              <td>{{ Number(record.target_hours || 0).toFixed(2) }}</td>
              <td>
                <span class="output-value">{{ Number(record.output_value || 0).toFixed(2) }}</span>
                <small>{{ record.output_unit || '未设单位' }}</small>
              </td>
              <td>
                <strong>{{ Number(record.standard_hours || 0).toFixed(2) }}</strong>
                <small>手工 {{ Number(record.base_standard_hours || 0).toFixed(2) }} · 周度 {{ Number(record.weekly_standard_hours || 0).toFixed(2) }}</small>
              </td>
              <td>{{ Number(record.followup_count || 0) }} 次<small>{{ Number(record.followup_hours || 0).toFixed(2) }} h</small></td>
              <td class="hours-cell">{{ Number(record.total_hours || 0).toFixed(2) }}</td>
              <td :class="{ 'rate-negative': Number(record.excess_rate || 0) < 0 }">{{ formatRate(record.excess_rate) }}</td>
              <td><span class="rule-coefficient">{{ Number(record.coefficient || 0).toFixed(2) }}</span></td>
              <td class="performance-notes">{{ record.notes || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <EmptyState v-else title="暂无周期绩效记录" description="可从成员行新增当期绩效，历史记录将在这里归档。" />
    </template>
  </section>
</template>
