<script setup>
import { reactive, watch } from 'vue'
import BaseModal from './BaseModal.vue'
import { DEPARTMENTS } from '../../shared/app-config.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  employee: { type: Object, default: null },
  saving: { type: Boolean, default: false },
  error: { type: String, default: '' }
})

const emit = defineEmits(['close', 'submit'])
const form = reactive({ name: '', department_id: 'general', active: 1 })

watch(() => props.employee, (employee) => {
  if (!employee) return
  form.name = employee.name || ''
  form.department_id = employee.department_id || 'general'
  form.active = Number(employee.active) === 1 ? 1 : 0
}, { immediate: true })

function submit() {
  if (!form.name.trim()) return
  emit('submit', { name: form.name.trim(), department_id: form.department_id, active: form.active })
}
</script>

<template>
  <BaseModal :open="open" title="编辑人员档案" :busy="saving" @close="emit('close')">
    <form id="employee-edit-form" class="modal-form" @submit.prevent="submit">
      <div v-if="error" class="modal-error" role="alert">{{ error }}</div>
      <label>
        <span>姓名 <b>*</b></span>
        <input v-model.trim="form.name" required maxlength="80" autofocus placeholder="请输入成员姓名">
        <small>姓名在同一部门内唯一；同名成员可分属不同部门。</small>
      </label>

      <label>
        <span>所属部门 <b>*</b></span>
        <select v-model="form.department_id">
          <option v-for="item in DEPARTMENTS" :key="item.id" :value="item.id">{{ item.name }}</option>
        </select>
      </label>

      <fieldset class="employee-state-fieldset">
        <legend>在职状态 <b>*</b></legend>
        <label class="state-option" :class="{ selected: form.active === 1 }">
          <input v-model.number="form.active" type="radio" name="employee-active" :value="1">
          <span><strong>在职</strong><small>继续参与新业务与绩效登记</small></span>
        </label>
        <label class="state-option" :class="{ selected: form.active === 0 }">
          <input v-model.number="form.active" type="radio" name="employee-active" :value="0">
          <span><strong>离职</strong><small>保留业务、绩效、任务和周期记录</small></span>
        </label>
      </fieldset>
      <p class="state-retention-note">离职仅改变成员状态，历史绩效与业务记录不会删除。</p>
    </form>

    <template #footer>
      <button class="button button-quiet" type="button" :disabled="saving" @click="emit('close')">取消</button>
      <button class="button button-primary" type="submit" form="employee-edit-form" :disabled="saving || !form.name.trim()">
        {{ saving ? '正在保存…' : '保存档案' }}
      </button>
    </template>
  </BaseModal>
</template>
