<script setup>
import { computed, reactive, watch } from 'vue'

const props = defineProps({
  tasks: { type: Array, default: () => [] },
  employees: { type: Array, default: () => [] }
})
const emit = defineEmits(['save', 'delete', 'create'])

const drafts = reactive({})
const visibleTasks = computed(() => props.tasks.filter((item) => {
  const weeks = Array.isArray(item.weeks) ? item.weeks : []
  const hasQuantity = weeks.some((value) => Number(value || 0) !== 0)
  const hasOutput = Number(item.output_seconds || 0) !== 0 || Number(item.standard_hours || 0) !== 0
  const importedZeroRow = item.notes === '历史数据导入' && !hasQuantity && !hasOutput
  return !importedZeroRow
}))

function reset() {
  Object.keys(drafts).forEach((key) => delete drafts[key])
  props.tasks.forEach((item) => {
    let weeks = item.weeks
    if (!Array.isArray(weeks) && item.weeks_json) {
      try { weeks = JSON.parse(item.weeks_json) } catch { weeks = [] }
    }
    drafts[item.id] = {
      employee_id: item.employee_id,
      task_name: item.task_name || '',
      weeks: Array.from({ length: 5 }, (_, index) => Number(weeks?.[index]) || 0),
      unit_seconds: Number(item.unit_seconds) || 0,
      difficulty: Number(item.difficulty) || 1,
      notes: item.notes || ''
    }
  })
}

watch(() => props.tasks, reset, { immediate: true, deep: true })

const newTask = reactive({
  employee_id: '',
  task_name: '',
  weeks: [0, 0, 0, 0, 0],
  unit_seconds: 0,
  difficulty: 1,
  notes: ''
})

watch(() => props.employees, (list) => {
  if (!newTask.employee_id && list.length) newTask.employee_id = list[0].employee_id ?? list[0].id
}, { immediate: true })

function computedHours(draft) {
  const count = (draft.weeks || []).reduce((sum, value) => sum + (Number(value) || 0), 0)
  return (count * (Number(draft.unit_seconds) || 0) * (Number(draft.difficulty) || 0)) / 3600
}

function submitNew() {
  if (!newTask.employee_id || !newTask.task_name.trim()) return
  emit('create', { ...newTask, employee_id: Number(newTask.employee_id), task_name: newTask.task_name.trim() })
  Object.assign(newTask, { task_name: '', weeks: [0, 0, 0, 0, 0], unit_seconds: 0, difficulty: 1, notes: '' })
}

defineExpose({ computedHours })
</script>

<template>
  <div class="task-editor">
    <form class="task-new-row" @submit.prevent="submitNew">
      <label><span>负责人</span><select v-model="newTask.employee_id"><option value="" disabled>选择人员</option><option v-for="employee in employees" :key="employee.id || employee.employee_id" :value="employee.id || employee.employee_id">{{ employee.name || employee.employee_name }}</option></select></label>
      <label class="task-name-field"><span>任务名称</span><input v-model.trim="newTask.task_name" placeholder="填写任务名称" /></label>
      <label><span>单位工时（秒）</span><input v-model.number="newTask.unit_seconds" type="number" min="0" step="1" /></label>
      <label><span>难度系数</span><input v-model.number="newTask.difficulty" type="number" min="0" step="0.05" /></label>
      <button class="button button-dark" type="submit">添加任务</button>
    </form>

    <div class="task-table-wrap">
      <table class="ledger-table task-table">
        <thead><tr><th>任务 / 人员</th><th>W1</th><th>W2</th><th>W3</th><th>W4</th><th>W5</th><th>标准工时</th><th>操作</th></tr></thead>
        <tbody>
          <tr v-for="item in visibleTasks" :key="item.id">
            <td>
              <input v-model="drafts[item.id].task_name" class="table-input task-title-input" aria-label="任务名称" />
              <small>{{ employees.find((employee) => (employee.id || employee.employee_id) === item.employee_id)?.name || item.employee_name || `成员 #${item.employee_id}` }}</small>
            </td>
            <td v-for="(_, index) in drafts[item.id].weeks" :key="index"><input v-model.number="drafts[item.id].weeks[index]" class="week-input" type="number" min="0" step="0.5" :aria-label="`第 ${index + 1} 周数量`" /></td>
            <td><strong>{{ computedHours(drafts[item.id]).toFixed(2) }} h</strong></td>
            <td class="row-actions"><button type="button" @click="emit('save', item.id, drafts[item.id])">保存</button><button class="danger-link" type="button" @click="emit('delete', item)">删除</button></td>
          </tr>
        </tbody>
      </table>
      <p v-if="!visibleTasks.length" class="inline-empty">暂无有效任务。添加任务并填写工作量后，将在此显示。</p>
    </div>
  </div>
</template>
