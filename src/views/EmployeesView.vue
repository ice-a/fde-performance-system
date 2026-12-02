<script setup>
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import api from '../api'
import { DEPARTMENTS } from '../../shared/app-config.js'
import EmptyState from '../components/EmptyState.vue'
import ErrorBanner from '../components/ErrorBanner.vue'
import LoadingState from '../components/LoadingState.vue'
import EmployeeEditModal from '../components/EmployeeEditModal.vue'
import EmployeePerformanceModal from '../components/EmployeePerformanceModal.vue'
import EmployeePerformanceHistory from '../components/EmployeePerformanceHistory.vue'

const employees = ref([])
const loading = ref(true)
const error = ref('')
const notice = ref('')
const query = ref('')
const status = ref('all')
const departmentId = ref('')
const expandedEmployeeId = ref(null)
const historyVersion = ref(0)
const editEmployee = ref(null)
const editOpen = ref(false)
const editSaving = ref(false)
const editError = ref('')
const performanceEmployee = ref(null)
const performanceOpen = ref(false)
const performanceSaving = ref(false)
const exportingId = ref(null)

const filteredEmployees = computed(() => employees.value.filter((item) => {
  const matchesQuery = !query.value || String(item.name || '').includes(query.value)
  const matchesStatus = status.value === 'all' || (status.value === 'active' ? Number(item.active) === 1 : Number(item.active) !== 1)
  const matchesDepartment = !departmentId.value || item.department_id === departmentId.value
  return matchesQuery && matchesStatus && matchesDepartment
}))
const summary = computed(() => ({
  total: employees.value.length,
  active: employees.value.filter((item) => Number(item.active) === 1).length,
  inactive: employees.value.filter((item) => Number(item.active) !== 1).length,
  hours: employees.value.reduce((sum, item) => sum + Number(item.total_hours || 0), 0),
  projects: employees.value.reduce((sum, item) => sum + Number(item.project_count ?? item.projects_count ?? 0), 0)
}))

function normalize(data) {
  if (Array.isArray(data)) return data
  return data?.employees || data?.rows || []
}

function showNotice(message) {
  notice.value = message
  window.setTimeout(() => { notice.value = '' }, 3500)
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    employees.value = normalize(await api.employees())
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

function openEdit(person) {
  editEmployee.value = person
  editError.value = ''
  editOpen.value = true
}

async function saveEmployee(body) {
  if (!editEmployee.value) return
  editSaving.value = true
  editError.value = ''
  try {
    await api.updateEmployee(editEmployee.value.id, body)
    const name = editEmployee.value.name
    editOpen.value = false
    await load()
    showNotice(`“${body.name}”的成员档案已更新${name !== body.name ? `（原名：${name}）` : ''}`)
  } catch (err) {
    editError.value = err.message
  } finally {
    editSaving.value = false
  }
}

function openPerformance(person) {
  performanceEmployee.value = person
  performanceOpen.value = true
}

async function performanceSaved({ employee }) {
  performanceOpen.value = false
  await load()
  showNotice(`已为“${employee.name}”保存周期绩效`)
  expandedEmployeeId.value = employee.id
  historyVersion.value += 1
}

function toggleHistory(person) {
  expandedEmployeeId.value = expandedEmployeeId.value === person.id ? null : person.id
}

async function exportPerformance(person) {
  exportingId.value = person.id
  error.value = ''
  try {
    await api.employeeJson(person.id)
    showNotice(`“${person.name}”的周期绩效 JSON 已导出`)
  } catch (err) {
    error.value = err.message
  } finally {
    exportingId.value = null
  }
}

onMounted(load)
</script>

<template>
  <div class="view-stack employee-directory-view">
    <section class="ledger-summary-bar employee-summary-bar" aria-label="成员档案汇总">
      <div><span>成员总数</span><strong>{{ summary.total }}</strong></div>
      <div><span>在职成员</span><strong>{{ summary.active }}</strong></div>
      <div><span>离职成员</span><strong>{{ summary.inactive }}</strong></div>
      <div><span>项目参与人次</span><strong>{{ summary.projects }}</strong></div>
      <div><span>累计总工时</span><strong>{{ summary.hours.toFixed(2) }}</strong></div>
    </section>

    <section class="paper-section">
      <div class="section-heading"><div><p>PEOPLE / DIRECTORY</p><h3>成员档案检索</h3></div></div>
      <div class="filter-strip">
        <label class="search-field"><span>姓名</span><input v-model.trim="query" type="search" placeholder="输入成员姓名"></label>
        <label><span>状态</span><select v-model="status"><option value="all">全部状态</option><option value="active">在职</option><option value="inactive">离职</option></select></label>
        <label><span>部门</span><select v-model="departmentId"><option value="">全部部门</option><option v-for="item in DEPARTMENTS" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
      </div>
    </section>

    <div v-if="notice" class="employee-feedback success" role="status" aria-live="polite"><span aria-hidden="true">✓</span>{{ notice }}</div>
    <ErrorBanner :message="error" @retry="load" />
    <LoadingState v-if="loading" />

    <section v-else class="paper-section table-paper employee-profile-paper">
      <div class="section-heading"><div><p>EMPLOYEE PROFILES</p><h3>成员绩效档案</h3></div><span class="section-counter">{{ filteredEmployees.length }} PEOPLE</span></div>
      <div v-if="filteredEmployees.length" class="ledger-table-wrap">
        <table class="ledger-table employee-table">
          <thead><tr><th>人员</th><th>状态</th><th>项目数</th><th>总工时</th><th>平均系数</th><th>最近项目</th><th>操作</th></tr></thead>
          <tbody>
            <template v-for="person in filteredEmployees" :key="person.id">
              <tr>
                <td><span class="employee-name-cell">{{ person.name }}</span><small>#{{ String(person.id).padStart(3, '0') }} · {{ DEPARTMENTS.find((item) => item.id === person.department_id)?.name || '通用部门' }}</small></td>
                <td>
                  <span class="status-badge" :class="Number(person.active) === 1 ? 'status-processing' : 'status-draft'">
                    <i aria-hidden="true"></i>{{ Number(person.active) === 1 ? '在职' : '离职' }}
                  </span>
                  <small v-if="Number(person.active) !== 1" class="retention-hint">历史绩效保留</small>
                </td>
                <td>{{ person.project_count ?? person.projects_count ?? 0 }}</td>
                <td><strong class="hours-cell">{{ Number(person.total_hours || 0).toFixed(2) }}</strong></td>
                <td>{{ Number(person.average_coefficient || 0).toFixed(3) }}</td>
                <td>
                  <RouterLink v-if="person.last_project_id" class="table-title" :to="`/projects/${person.last_project_id}`">{{ person.last_project || '查看项目' }}</RouterLink>
                  <span v-else-if="person.last_project" class="table-title">{{ person.last_project }}</span>
                  <span v-else>—</span>
                </td>
                <td>
                  <div class="employee-row-actions">
                    <button type="button" @click="openEdit(person)">编辑档案</button>
                    <button type="button" @click="openPerformance(person)">新增周期绩效</button>
                    <button type="button" :aria-expanded="expandedEmployeeId === person.id" @click="toggleHistory(person)">绩效记录</button>
                    <button type="button" :disabled="exportingId === person.id" @click="exportPerformance(person)">{{ exportingId === person.id ? '导出中…' : '导出 JSON' }}</button>
                  </div>
                </td>
              </tr>
              <tr v-if="expandedEmployeeId === person.id" class="employee-history-row">
                <td colspan="7">
                  <EmployeePerformanceHistory :key="`${person.id}-${historyVersion}`" :employee="person" />
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
      <EmptyState v-else title="没有符合条件的成员" description="调整姓名、部门或在职状态后重试。" />
    </section>

    <EmployeeEditModal
      :open="editOpen"
      :employee="editEmployee"
      :saving="editSaving"
      :error="editError"
      @close="editOpen = false"
      @submit="saveEmployee"
    />
    <EmployeePerformanceModal
      :open="performanceOpen"
      :employee="performanceEmployee"
      :saving="performanceSaving"
      @close="performanceOpen = false"
      @saved="performanceSaved"
    />
  </div>
</template>
