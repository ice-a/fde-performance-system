<script setup>
import { reactive, ref, watch } from 'vue'
import api from '../api'
import { PROJECT_TYPE_OPTIONS, STATUS_OPTIONS } from '../../shared/app-config.js'
import BaseModal from './BaseModal.vue'

const props = defineProps({
  open: { type: Boolean, default: false },
  employee: { type: Object, default: null },
  saving: { type: Boolean, default: false }
})

const emit = defineEmits(['close', 'saved'])
const now = new Date()
const form = reactive({
  year: now.getFullYear(),
  month: now.getMonth() + 1,
  name: '',
  project_type: 'monthly',
  target_hours: 0,
  target_output: 0,
  output_unit: '',
  output_value: 0,
  standard_hours: 0,
  followup_count: 0,
  followup_hours: 0,
  notes: '',
  status: 'completed'
})

const error = ref('')
const submitting = ref(false)
const createdProject = ref(null)
const resultId = ref(null)
const resultSaved = ref(false)

function reset(employee) {
  const current = new Date()
  form.year = current.getFullYear()
  form.month = current.getMonth() + 1
  form.name = employee ? `${current.getFullYear()} 年 ${current.getMonth() + 1} 月周期绩效` : ''
  form.project_type = 'monthly'
  form.target_hours = 0
  form.target_output = 0
  form.output_unit = ''
  form.output_value = 0
  form.standard_hours = 0
  form.followup_count = 0
  form.followup_hours = 0
  form.notes = ''
  form.status = 'completed'
  error.value = ''
  createdProject.value = null
  resultId.value = null
  resultSaved.value = false
}

watch(() => [props.open, props.employee], ([open, employee]) => {
  if (open) reset(employee)
}, { immediate: true })

function projectCreatedMessage() {
  return createdProject.value
    ? `项目“${createdProject.value.name}”（#${createdProject.value.id}）已创建，但后续操作未完成。`
    : ''
}

async function locateResult() {
  const detail = await api.project(createdProject.value.id)
  const member = (detail?.employees || []).find((item) => Number(item.employee_id) === Number(props.employee.id))
  if (!member?.result?.id) throw new Error('项目已创建，但未找到该人员的绩效记录')
  resultId.value = member.result.id
}

async function submit() {
  if (!props.employee || !form.name.trim() || submitting.value) return
  error.value = ''
  submitting.value = true
  try {
    if (!createdProject.value) {
      const created = await api.createProject({
        name: form.name.trim(),
        project_type: form.project_type,
        department_id: props.employee.department_id || 'general',
        year: Number(form.year),
        month: Number(form.month),
        employees: [{
          name: props.employee.name,
          target_hours: Number(form.target_hours) || 0,
          target_output: Number(form.target_output) || 0,
          output_unit: form.output_unit.trim()
        }]
      })
      createdProject.value = created
    }

    if (!resultId.value) await locateResult()

    if (!resultSaved.value) {
      await api.updateResult(resultId.value, {
        target_hours: Number(form.target_hours) || 0,
        target_output: Number(form.target_output) || 0,
        output_unit: form.output_unit.trim(),
        output_value: Number(form.output_value) || 0,
        standard_hours: Number(form.standard_hours) || 0,
        followup_count: Number(form.followup_count) || 0,
        followup_hours: Number(form.followup_hours) || 0,
        notes: form.notes.trim()
      })
      resultSaved.value = true
    }

    if (form.status !== 'draft') {
      await api.updateStatus(createdProject.value.id, form.status)
    } else {
      await api.updateStatus(createdProject.value.id, 'draft')
    }

    emit('saved', { project: createdProject.value, employee: props.employee })
  } catch (err) {
    const prefix = projectCreatedMessage()
    error.value = `${prefix}${prefix ? ' ' : ''}${err.message}`
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <BaseModal :open="open" title="新增周期绩效" :busy="submitting || saving" @close="emit('close')">
    <form id="employee-performance-form" class="modal-form performance-entry-form" @submit.prevent="submit">
      <div v-if="error" class="modal-error" role="alert">
        <strong>操作未全部完成</strong>
        <span>{{ error }}</span>
        <small v-if="createdProject">重试将沿用已创建的项目，不会重复建项。</small>
      </div>
      <p class="modal-context">正在为 <strong>{{ employee?.name }}</strong> 登记周期绩效</p>

      <div class="modal-form-grid">
        <label><span>年度 <b>*</b></span><input v-model.number="form.year" type="number" min="2000" max="2100" required autofocus></label>
        <label><span>月份 <b>*</b></span><select v-model.number="form.month"><option v-for="item in 12" :key="item" :value="item">{{ item }} 月</option></select></label>
        <label class="span-two"><span>项目名称 <b>*</b></span><input v-model.trim="form.name" required maxlength="120" placeholder="例如：客户交付、生产运营或质量检查"></label>
        <label class="span-two"><span>项目类型 <b>*</b></span><select v-model="form.project_type"><option v-for="item in PROJECT_TYPE_OPTIONS" :key="item.id" :value="item.id">{{ item.label }}</option></select></label>
        <label><span>目标投入</span><input v-model.number="form.target_hours" type="number" min="0" step="0.5"></label>
        <label><span>目标产出</span><input v-model.number="form.target_output" type="number" min="0" step="0.01"></label>
        <label><span>产出单位</span><input v-model.trim="form.output_unit" maxlength="30" placeholder="如篇、件、条"></label>
        <label><span>产出量</span><input v-model.number="form.output_value" type="number" min="0" step="0.01"></label>
        <label><span>标准投入</span><input v-model.number="form.standard_hours" type="number" min="0" step="0.01"></label>
        <label><span>跟进次数</span><input v-model.number="form.followup_count" type="number" min="0" step="1"></label>
        <label><span>跟进投入</span><input v-model.number="form.followup_hours" type="number" min="0" step="0.01"></label>
        <label class="span-two"><span>备注</span><textarea v-model.trim="form.notes" rows="3" maxlength="500" placeholder="填写核算说明或异常记录"></textarea></label>
        <label class="span-two"><span>项目状态 <b>*</b></span><select v-model="form.status"><option v-for="item in STATUS_OPTIONS" :key="item.id" :value="item.id">{{ item.label }}</option></select></label>
      </div>
    </form>

    <template #footer>
      <button class="button button-quiet" type="button" :disabled="submitting || saving" @click="emit('close')">取消</button>
      <button class="button button-primary" type="submit" form="employee-performance-form" :disabled="submitting || saving || !form.name.trim()">
        {{ submitting || saving ? '正在保存…' : createdProject ? '继续保存绩效' : '创建并保存' }}
      </button>
    </template>
  </BaseModal>
</template>
