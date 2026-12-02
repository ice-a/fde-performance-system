<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import api from '../api'
import { DEPARTMENTS, PROJECT_TYPE_OPTIONS } from '../../shared/app-config.js'
import StatusBadge from '../components/StatusBadge.vue'
import EmptyState from '../components/EmptyState.vue'
import LoadingState from '../components/LoadingState.vue'
import ErrorBanner from '../components/ErrorBanner.vue'

const projects = ref([])
const projectOptions = ref([])
const loading = ref(true)
const error = ref('')
const notice = ref('')
const filters = reactive({ year: '', month: '', status: '', department_id: '', projectId: '' })
const currentPage = ref(1)
const pageSize = ref(48)
const totalPages = computed(() => Math.max(1, Math.ceil(projects.value.length / pageSize.value)))
const pagedProjects = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return projects.value.slice(start, start + pageSize.value)
})
const years = computed(() => [...new Set(projectOptions.value.map((item) => item.year))].sort((a, b) => b - a))
const typeLabels = Object.fromEntries(PROJECT_TYPE_OPTIONS.map((item) => [item.id, item.label]))
const departmentNames = Object.fromEntries(DEPARTMENTS.map((item) => [item.id, item.name]))
const summary = computed(() => ({
  projects: projects.value.length,
  people: projects.value.reduce((sum, item) => sum + Number(item.employee_count || 0), 0),
  target: projects.value.reduce((sum, item) => sum + Number(item.target_hours || 0), 0),
  total: projects.value.reduce((sum, item) => sum + Number(item.total_hours || 0), 0),
  coefficient: projects.value.length
    ? projects.value.reduce((sum, item) => sum + Number(item.average_coefficient || 0), 0) / projects.value.length
    : 0
}))

async function loadOptions() {
  try {
    projectOptions.value = await api.projectOptions()
  } catch (err) {
    error.value = err.message
  }
}

async function load(resetPage = true) {
  if (resetPage) currentPage.value = 1
  loading.value = true
  error.value = ''
  try {
    const data = await api.projects({
      year: filters.year,
      month: filters.month,
      status: filters.status,
      department_id: filters.department_id,
      id: filters.projectId
    })
    projects.value = Array.isArray(data) ? data : data?.projects || []
    if (currentPage.value > totalPages.value) currentPage.value = totalPages.value
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

async function removeProject(project) {
  if (!window.confirm(`确认删除“${project.display_title || project.name}”？相关绩效、任务和周期记录将一并移除。`)) return
  try {
    await api.deleteProject(project.id)
    notice.value = '业务记录已删除'
    await load(false)
    window.setTimeout(() => { notice.value = '' }, 2500)
  } catch (err) {
    error.value = err.message
  }
}

function resetFilters() {
  Object.assign(filters, { year: '', month: '', status: '', department_id: '', projectId: '' })
  load()
}

watch(pageSize, () => {
  currentPage.value = 1
})

onMounted(async () => {
  await loadOptions()
  await load()
})
</script>

<template>
  <section class="view-stack">
    <div class="page-actions">
      <p>当前筛选共 <strong>{{ projects.length }}</strong> 份业务记录</p>
      <RouterLink to="/projects/new" class="button button-primary">＋ 新建业务</RouterLink>
    </div>

    <form class="filter-strip" @submit.prevent="load()">
      <label><span>年度</span><select v-model="filters.year"><option value="">全部</option><option v-for="item in years" :key="item" :value="item">{{ item }}</option></select></label>
      <label><span>月份</span><select v-model="filters.month"><option value="">全部</option><option v-for="item in 12" :key="item" :value="item">{{ item }} 月</option></select></label>
      <label><span>状态</span><select v-model="filters.status"><option value="">全部</option><option value="draft">草稿</option><option value="processing">处理中</option><option value="completed">已完成</option></select></label>
      <label><span>部门</span><select v-model="filters.department_id"><option value="">全部部门</option><option v-for="item in DEPARTMENTS" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
      <label class="search-field"><span>业务选择</span><select v-model="filters.projectId"><option value="">全部业务</option><option v-for="option in projectOptions" :key="option.id" :value="option.id">{{ option.display_title || `${option.year}.${String(option.month).padStart(2, '0')} · ${option.name}` }}</option></select></label>
      <button class="button button-dark" type="submit">筛选</button>
      <button class="button button-quiet" type="button" @click="resetFilters">重置</button>
    </form>

    <ErrorBanner :message="error" @retry="load" />
    <LoadingState v-if="loading" />
    <p v-else-if="notice" class="toast-message" role="status">{{ notice }}</p>

    <section v-if="!loading && projects.length" aria-label="业务统计摘要" class="ledger-summary-bar">
      <div><span>业务</span><strong>{{ summary.projects }}</strong></div>
      <div><span>参与成员</span><strong>{{ summary.people }}</strong></div>
      <div><span>目标投入</span><strong>{{ summary.target.toFixed(1) }} h</strong></div>
      <div><span>总投入</span><strong>{{ summary.total.toFixed(1) }} h</strong></div>
      <div><span>平均系数</span><strong>{{ summary.coefficient.toFixed(2) }}</strong></div>
    </section>

    <section v-if="!loading && projects.length" class="project-card-grid" aria-label="业务台账">
      <article v-for="item in pagedProjects" :key="item.id" class="project-ledger-card">
        <header class="project-card-head">
          <div class="project-card-index">{{ String(item.id).padStart(4, '0') }}</div>
          <span class="project-type-mark" :class="`type-${item.project_type || 'monthly'}`">{{ typeLabels[item.project_type || 'monthly'] }}</span>
          <span class="project-template-mark">{{ item.template_name || '通用模板' }}</span>
          <span class="project-template-mark">{{ departmentNames[item.department_id || 'general'] || '通用部门' }}</span>
          <StatusBadge :status="item.status" />
        </header>
        <div class="project-card-title">
          <p>{{ item.year }} 年 {{ item.month }} 月 · {{ item.period_start || '未设期间' }}—{{ item.period_end || '未设期间' }}</p>
          <RouterLink :to="`/projects/${item.id}`">{{ item.display_title || item.name }}</RouterLink>
        </div>
        <p v-if="item.description" class="project-card-description">{{ item.description }}</p>
        <dl class="project-card-metrics">
          <div><dt>项目成员</dt><dd>{{ item.employee_count ?? 0 }} <small>人</small></dd></div>
          <div><dt>目标投入</dt><dd>{{ Number(item.target_hours || 0).toFixed(1) }} <small>h</small></dd></div>
          <div><dt>总投入</dt><dd>{{ Number(item.total_hours || 0).toFixed(1) }} <small>h</small></dd></div>
          <div><dt>绩效系数</dt><dd>{{ Number(item.average_coefficient || 0).toFixed(2) }}</dd></div>
        </dl>
        <footer class="project-card-actions">
          <RouterLink :to="`/projects/${item.id}`" class="button button-dark">进入工作台 <span aria-hidden="true">→</span></RouterLink>
          <button class="button button-quiet danger-action" type="button" :aria-label="`删除业务 ${item.display_title || item.name}`" @click="removeProject(item)">删除</button>
        </footer>
      </article>
    </section>

    <nav v-if="!loading && projects.length" class="project-pagination" aria-label="业务列表分页">
      <button class="button button-quiet" type="button" :disabled="currentPage <= 1" @click="currentPage -= 1">上一页</button>
      <span>第 <strong>{{ currentPage }}</strong> / {{ totalPages }} 页 · 每页 {{ pageSize }} 项</span>
      <label><span>每页</span><select v-model.number="pageSize"><option :value="24">24</option><option :value="48">48</option><option :value="96">96</option></select></label>
      <button class="button button-dark" type="button" :disabled="currentPage >= totalPages" @click="currentPage += 1">下一页</button>
    </nav>

    <EmptyState v-else-if="!loading" title="未找到业务" description="调整筛选条件，或登记一份新的业务台账。">
      <RouterLink to="/projects/new" class="text-link">新建业务 →</RouterLink>
    </EmptyState>
  </section>
</template>
