<script setup>
import { computed, reactive, ref, watch } from 'vue'

const props = defineProps({
  entries: { type: Array, default: () => [] },
  employees: { type: Array, default: () => [] },
  batchResetKey: { type: Number, default: 0 },
  batchSaving: { type: Boolean, default: false }
})
const emit = defineEmits(['create', 'update', 'delete', 'batchUpdate'])

const editId = ref(null)
const error = ref('')
const draft = reactive({})
const form = reactive({ employee_id: '', week_start: '', task_name: '', output_value: 0, unit_seconds: 0, notes: '' })
const filters = reactive({ employee_id: '', keyword: '', start_week: '', end_week: '' })
const selectedIds = ref(new Set())
const batchEmployeeId = ref('')
const batchWeekStart = ref('')

const meaningfulEntries = computed(() => props.entries.filter((item) => Number(item.output_value || 0) !== 0 || Number(item.unit_seconds || 0) !== 0 || Number(item.standard_hours || 0) !== 0))
const summary = computed(() => meaningfulEntries.value.reduce((sum, item) => sum + Number(item.standard_hours || 0), 0))
const weeks = computed(() => new Set(meaningfulEntries.value.map((item) => item.week_start).filter(Boolean)).size)
const participants = computed(() => new Set(meaningfulEntries.value.map((item) => item.employee_id).filter(Boolean)).size)

const filteredEntries = computed(() => {
  const keyword = filters.keyword.trim().toLowerCase()
  return meaningfulEntries.value.filter((item) => {
    if (filters.employee_id && String(item.employee_id) !== String(filters.employee_id)) return false
    if (filters.start_week && item.week_start < filters.start_week) return false
    if (filters.end_week && item.week_start > filters.end_week) return false
    if (keyword && !`${item.task_name || ''} ${item.notes || ''}`.toLowerCase().includes(keyword)) return false
    return true
  })
})

const groupedEntries = computed(() => {
  const groups = new Map()
  filteredEntries.value.forEach((item) => {
    const start = item.week_start || '未注明周起始日'
    if (!groups.has(start)) groups.set(start, [])
    groups.get(start).push(item)
  })
  return [...groups.entries()].map(([weekStart, items]) => ({
    weekStart,
    weekEnd: items.find((item) => item.week_end)?.week_end || addDays(weekStart, 6),
    items,
    hours: items.reduce((sum, item) => sum + Number(item.standard_hours || 0), 0)
  })).sort((a, b) => b.weekStart.localeCompare(a.weekStart))
})

const selectedCount = computed(() => selectedIds.value.size)
const allFilteredSelected = computed(() => filteredEntries.value.length > 0 && filteredEntries.value.every((item) => selectedIds.value.has(item.id)))
const groupSelected = (items) => items.length > 0 && items.every((item) => selectedIds.value.has(item.id))

function toggleSelected(id, checked) {
  const next = new Set(selectedIds.value)
  checked ? next.add(id) : next.delete(id)
  selectedIds.value = next
}

function setGroupSelection(items, checked) {
  const next = new Set(selectedIds.value)
  items.forEach((item) => checked ? next.add(item.id) : next.delete(item.id))
  selectedIds.value = next
}

function toggleAllFiltered() {
  const next = new Set(selectedIds.value)
  filteredEntries.value.forEach((item) => allFilteredSelected.value ? next.delete(item.id) : next.add(item.id))
  selectedIds.value = next
}

function clearSelection() {
  selectedIds.value = new Set()
  batchEmployeeId.value = ''
  batchWeekStart.value = ''
}

function applyBatch() {
  if (!selectedCount.value) {
    error.value = '请先选择需要调整的记录'
    return
  }
  const changes = {}
  if (batchEmployeeId.value !== '') changes.employee_id = Number(batchEmployeeId.value)
  if (batchWeekStart.value !== '') changes.week_start = normalizeWeekStart(batchWeekStart.value)
  if (!Object.keys(changes).length) {
    error.value = '请至少选择一项要调整的内容'
    return
  }
  error.value = ''
  emit('batchUpdate', [...selectedIds.value], changes)
}

watch(() => props.batchResetKey, clearSelection)
let entryCount = props.entries.length
watch(() => props.entries, (list) => {
  if (list.length > entryCount) Object.assign(form, { task_name: '', output_value: 0, unit_seconds: 0, notes: '' })
  entryCount = list.length
  if (editId.value && !props.entries.some((item) => item.id === editId.value)) editId.value = null
}, { deep: true })
watch(() => props.employees, (list) => {
  if (!form.employee_id && list.length) form.employee_id = list[0].id || list[0].employee_id
}, { immediate: true })

function employeeName(item) {
  if (item.employee_name || item.name) return item.employee_name || item.name
  const employee = props.employees.find((person) => String(person.id || person.employee_id) === String(item.employee_id))
  return employee?.name || employee?.employee_name || `成员 #${item.employee_id}`
}

function computedHours(output, seconds) {
  return (Number(output || 0) * Number(seconds || 0)) / 3600
}

function parseDate(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}

function formatDate(value) {
  const date = parseDate(value)
  return date ? `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日` : value || '—'
}

function addDays(value, count) {
  const date = parseDate(value)
  if (!date) return ''
  date.setDate(date.getDate() + count)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function mondayOf(date) {
  const value = new Date(date)
  const offset = (value.getDay() + 6) % 7
  value.setDate(value.getDate() - offset)
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
}

function normalizeWeekStart(value) {
  const date = parseDate(value)
  return date ? mondayOf(date) : value
}

function currentWeek() {
  form.week_start = mondayOf(new Date())
}

function resetFilters() {
  Object.assign(filters, { employee_id: '', keyword: '', start_week: '', end_week: '' })
}

function startEdit(item) {
  editId.value = item.id
  error.value = ''
  Object.assign(draft, {
    employee_id: item.employee_id,
    week_start: item.week_start,
    task_name: item.task_name || '',
    output_value: Number(item.output_value) || 0,
    unit_seconds: Number(item.unit_seconds) || 0,
    notes: item.notes || ''
  })
}

function cancelEdit() {
  editId.value = null
  error.value = ''
}

function submitEdit(item) {
  if (!draft.task_name.trim()) {
    error.value = '请填写任务名称'
    return
  }
  emit('update', item.id, {
    employee_id: Number(draft.employee_id),
    week_start: normalizeWeekStart(draft.week_start),
    task_name: draft.task_name.trim(),
    output_value: Number(draft.output_value) || 0,
    unit_seconds: Number(draft.unit_seconds) || 0,
    notes: draft.notes.trim()
  })
  editId.value = null
}

function submitNew() {
  if (!form.employee_id) {
    error.value = '请选择成员'
    return
  }
  if (!form.week_start) {
    error.value = '请选择周起始日'
    return
  }
  if (!form.task_name.trim()) {
    error.value = '请填写任务名称'
    return
  }
  emit('create', {
    employee_id: Number(form.employee_id),
    week_start: normalizeWeekStart(form.week_start),
    task_name: form.task_name.trim(),
    output_value: Number(form.output_value) || 0,
    unit_seconds: Number(form.unit_seconds) || 0,
    notes: form.notes.trim()
  })
  form.week_start = normalizeWeekStart(form.week_start)
  error.value = ''
}
</script>

<template>
  <div class="daily-editor time-ledger weekly-editor">
    <section class="daily-summary" aria-label="周期记录概览">
      <article><span>记录总数</span><strong>{{ meaningfulEntries.length }}<small> 条</small></strong></article>
      <article><span>覆盖周次</span><strong>{{ weeks }}<small> 周</small></strong></article>
      <article><span>参与成员</span><strong>{{ participants }}<small> 人</small></strong></article>
      <article class="daily-summary-total"><span>标准投入合计</span><strong>{{ summary.toFixed(2) }}<small> h</small></strong></article>
    </section>

    <form class="daily-new-form quick-entry" @submit.prevent="submitNew">
      <div class="subsection-head daily-form-head">
        <div><p>QUICK CAPTURE</p><h3>周期快速录入</h3><span>选择周起始日，系统自动生成周一至周日的周期并汇总投入。</span></div>
        <button class="button button-quiet" type="button" @click="currentWeek">本周</button>
      </div>
      <div class="daily-form-grid">
        <label><span>周起始日 <b>*</b></span><input v-model="form.week_start" type="date" required /></label>
        <label><span>自动周期</span><input :value="form.week_start ? `${formatDate(form.week_start)} — ${formatDate(addDays(form.week_start, 6))}` : '—'" readonly /></label>
        <label><span>成员 <b>*</b></span><select v-model="form.employee_id" required><option value="" disabled>选择成员</option><option v-for="employee in employees" :key="employee.id || employee.employee_id" :value="employee.id || employee.employee_id">{{ employee.name || employee.employee_name }}</option></select></label>
        <label class="daily-task-name"><span>任务名称 <b>*</b></span><input v-model.trim="form.task_name" required placeholder="填写本周工作事项" /></label>
        <label><span>产出数量</span><input v-model.number="form.output_value" type="number" min="0" step="0.01" /></label>
        <label><span>单位秒数</span><input v-model.number="form.unit_seconds" type="number" min="0" step="1" /></label>
        <label class="daily-notes"><span>备注</span><input v-model.trim="form.notes" placeholder="可选说明" /></label>
        <div class="daily-derived"><span>折算标准投入</span><strong>{{ computedHours(form.output_value, form.unit_seconds).toFixed(2) }} h</strong></div>
        <button class="button button-dark" type="submit">新增周期记录</button>
      </div>
      <p class="daily-auto-note">周起始日以周一为准，周结束日由系统自动同步为周日。产出数量 × 单位秒数 ÷ 3600 即为标准投入。</p>
      <p v-if="error" class="form-error inline-form-error" role="alert">{{ error }}</p>
    </form>

    <section class="daily-ledger-section" aria-labelledby="weekly-ledger-title">
      <header class="daily-ledger-head">
        <div><p>WEEKLY LEDGER</p><h3 id="weekly-ledger-title">按周工作账本</h3></div>
        <p role="status">筛选结果 <strong>{{ filteredEntries.length }}</strong> / 有效记录 {{ meaningfulEntries.length }} 条</p>
      </header>

      <form class="daily-filters" aria-label="筛选周期记录" @submit.prevent>
        <label><span>成员</span><select v-model="filters.employee_id"><option value="">全部成员</option><option v-for="employee in employees" :key="employee.id || employee.employee_id" :value="employee.id || employee.employee_id">{{ employee.name || employee.employee_name }}</option></select></label>
        <label class="daily-filter-keyword"><span>任务 / 备注关键字</span><input v-model.trim="filters.keyword" type="search" placeholder="输入关键词检索" /></label>
        <label><span>起始周</span><input v-model="filters.start_week" type="date" /></label>
        <label><span>结束周</span><input v-model="filters.end_week" type="date" /></label>
        <button class="button button-quiet" type="button" @click="resetFilters">清除筛选</button>
      </form>

      <div class="daily-selection-bar" role="status" aria-live="polite">
        <label class="daily-check-control"><input type="checkbox" :checked="allFilteredSelected" :disabled="!filteredEntries.length" @change="toggleAllFiltered"><span>全选筛选结果</span></label>
        <strong>已选 {{ selectedCount }} 条</strong>
      </div>

      <form v-if="selectedCount" class="daily-batch-panel" @submit.prevent="applyBatch">
        <div class="daily-batch-title"><span>BATCH ADJUST</span><strong>批量调整所选记录</strong></div>
        <label><span>新成员</span><select v-model="batchEmployeeId"><option value="">不调整成员</option><option v-for="employee in employees" :key="employee.id || employee.employee_id" :value="employee.id || employee.employee_id">{{ employee.name || employee.employee_name }}</option></select></label>
        <label><span>新周起始日</span><input v-model="batchWeekStart" type="date" /></label>
        <div class="daily-batch-actions"><button class="button button-dark" type="submit" :disabled="batchSaving">{{ batchSaving ? '正在调整…' : '应用调整' }}</button><button class="button button-quiet" type="button" @click="clearSelection">取消选择</button></div>
      </form>

      <div v-if="groupedEntries.length" class="daily-groups">
        <article v-for="group in groupedEntries" :key="group.weekStart" class="daily-group">
          <header class="daily-group-head">
            <label class="daily-check-control"><input type="checkbox" :checked="groupSelected(group.items)" @change="setGroupSelection(group.items, $event.target.checked)"><span>整周选择</span></label>
            <div><strong>{{ formatDate(group.weekStart) }} — {{ formatDate(group.weekEnd) }}</strong><small>周期 {{ group.weekStart }} 至 {{ group.weekEnd }}</small></div>
            <dl><div><dt>记录</dt><dd>{{ group.items.length }}</dd></div><div><dt>工时</dt><dd>{{ group.hours.toFixed(2) }} h</dd></div></dl>
          </header>
          <div class="ledger-table-wrap">
            <table class="ledger-table daily-entry-table">
              <thead><tr><th>成员</th><th>任务</th><th>产出</th><th>单位秒数</th><th>标准投入</th><th>备注</th><th>操作</th></tr></thead>
              <tbody>
                <template v-for="item in group.items" :key="item.id">
                  <tr>
                    <td>{{ employeeName(item) }}</td>
                    <td><span class="table-title">{{ item.task_name }}</span></td>
                    <td>{{ item.output_value ?? 0 }}</td><td>{{ item.unit_seconds ?? 0 }}</td><td><strong class="hours-cell">{{ Number(item.standard_hours || 0).toFixed(2) }} h</strong></td><td>{{ item.notes || '—' }}</td>
                    <td class="daily-row-actions"><button class="icon-button" type="button" title="编辑" @click="startEdit(item)">✎</button><button class="icon-button danger" type="button" title="删除" @click="emit('delete', item)">×</button></td>
                  </tr>
                  <tr v-if="editId === item.id" class="daily-edit-row"><td colspan="7"><form class="daily-inline-edit" @submit.prevent="submitEdit(item)"><label><span>成员</span><select v-model="draft.employee_id"><option v-for="employee in employees" :key="employee.id || employee.employee_id" :value="employee.id || employee.employee_id">{{ employee.name || employee.employee_name }}</option></select></label><label><span>周起始日</span><input v-model="draft.week_start" type="date" required /></label><label><span>任务</span><input v-model.trim="draft.task_name" required /></label><label><span>产出</span><input v-model.number="draft.output_value" type="number" step="0.01" /></label><label><span>单位秒数</span><input v-model.number="draft.unit_seconds" type="number" /></label><label><span>备注</span><input v-model.trim="draft.notes" /></label><button class="button button-dark" type="submit">保存</button><button class="button button-quiet" type="button" @click="cancelEdit">取消</button></form></td></tr>
                </template>
              </tbody>
            </table>
          </div>
        </article>
      </div>
      <div v-else class="daily-empty-state"><strong>没有符合条件的周度记录</strong><p>可调整筛选条件，或在上方录入本周任务产出。</p></div>
    </section>
  </div>
</template>
