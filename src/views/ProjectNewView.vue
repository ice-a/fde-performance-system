<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import api from '../api'
import { DEFAULT_INDUSTRY_TEMPLATE, INDUSTRY_TEMPLATES } from '../../shared/industry-templates.js'
import { DEPARTMENTS, PROJECT_TYPE_OPTIONS } from '../../shared/app-config.js'

const router = useRouter()
const submitting = ref(false)
const error = ref('')
const now = new Date()
const form = reactive({
  name: '',
  project_type: 'monthly',
  department_id: 'general',
  description: '',
  year: now.getFullYear(),
  month: now.getMonth() + 1,
  period_start: '',
  period_end: '',
  template_id: DEFAULT_INDUSTRY_TEMPLATE.id,
  template_name: DEFAULT_INDUSTRY_TEMPLATE.name,
  industry: DEFAULT_INDUSTRY_TEMPLATE.industry,
  scoring_policy_id: DEFAULT_INDUSTRY_TEMPLATE.scoring_policy_id,
  metric_definitions: DEFAULT_INDUSTRY_TEMPLATE.metric_definitions.map((metric) => ({ ...metric })),
  employees: [{ name: '', target_hours: 0, target_output: 0, output_unit: '' }]
})
const batchNames = ref('')
const templates = ref(INDUSTRY_TEMPLATES)
const selectedTemplate = computed(() => templates.value.find((template) => template.id === form.template_id) || templates.value[0] || DEFAULT_INDUSTRY_TEMPLATE)
function selectTemplate(template) {
  form.template_id = template.id
  form.template_name = template.name
  form.industry = template.industry
  form.scoring_policy_id = template.scoring_policy_id
  form.metric_definitions = template.metric_definitions.map((metric) => ({ ...metric }))
}

const projectTypeLabels = Object.fromEntries(PROJECT_TYPE_OPTIONS.map((item) => [item.id, item.label]))
const projectTypeDescriptions = Object.fromEntries(PROJECT_TYPE_OPTIONS.map((item) => [item.id, item.description]))
const memberCount = computed(() => form.employees.filter((item) => item.name.trim()).length)
const outputCount = computed(() => form.employees.filter((item) => Number(item.target_output) > 0 && item.output_unit.trim()).length)
const totalTarget = computed(() => form.employees.reduce((sum, item) => sum + (Number(item.target_hours) || 0), 0))

watch(() => [form.year, form.month], ([year, month]) => {
  if (form.project_type !== 'monthly' || form.name) return
  form.name = `${year} 年 ${month} 月周期绩效`
})

watch(() => form.month, (month) => {
  if (form.project_type !== 'monthly') return
  const year = Number(form.year)
  if (!form.period_start) form.period_start = `${year}-${String(month).padStart(2, '0')}-01`
  if (!form.period_end) {
    const lastDay = new Date(year, month, 0).getDate()
    form.period_end = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
  }
}, { immediate: true })

function applyMonthlyName() {
  form.name = `${Number(form.year)} 年 ${Number(form.month)} 月周期绩效`
}

function addEmployee() {
  form.employees.push({ name: '', target_hours: 0, target_output: 0, output_unit: '' })
}

function removeEmployee(index) {
  if (form.employees.length > 1) form.employees.splice(index, 1)
}

function addBatchEmployees() {
  const names = batchNames.value.split(/[，,、;\n；]+/).map((name) => name.trim()).filter(Boolean)
  if (!names.length) {
    error.value = '请输入至少一位成员姓名'
    return
  }
  const existing = new Set(form.employees.map((item) => item.name.trim()).filter(Boolean))
  for (const name of names) {
    if (!existing.has(name)) {
      form.employees.push({ name, target_hours: 0, target_output: 0, output_unit: '' })
      existing.add(name)
    }
  }
  batchNames.value = ''
  error.value = ''
}

async function loadTemplates() {
  try {
    const data = await api.industryTemplates()
    if (Array.isArray(data) && data.length) templates.value = data
  } catch {
    templates.value = INDUSTRY_TEMPLATES
  }
}

onMounted(loadTemplates)

async function submit() {
  error.value = ''
  if (!form.name.trim()) {
    error.value = '请填写项目名称'
    return
  }
  const employees = form.employees
    .filter((item) => item.name.trim())
    .map((item) => ({
      name: item.name.trim(),
      target_hours: Number(item.target_hours) || 0,
      target_output: Number(item.target_output) || 0,
      output_unit: item.output_unit.trim()
    }))
  if (!employees.length) {
    error.value = '至少添加一位项目成员'
    return
  }
  submitting.value = true
  try {
    const created = await api.createProject({
      name: form.name.trim(),
      project_type: form.project_type,
      department_id: form.department_id,
      description: form.description.trim(),
      year: Number(form.year),
      month: Number(form.month),
      period_start: form.period_start,
      period_end: form.period_end,
      template_id: form.template_id,
      template_name: form.template_name,
      industry: form.industry,
      scoring_policy_id: form.scoring_policy_id,
      metric_definitions: form.metric_definitions,
      employees
    })
    router.push(`/projects/${created.id}`)
  } catch (err) {
    error.value = err.message
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <section class="form-layout">
    <form class="paper-section entry-form" @submit.prevent="submit">
      <div class="section-heading"><div><p>NEW ENTRY</p><h3>项目基本信息</h3></div><span class="form-index">001</span></div>
      <div v-if="error" class="form-error" role="alert">{{ error }}</div>

      <div class="form-grid two">
        <label class="span-two"><span>项目名称 <b>*</b></span><input v-model.trim="form.name" required placeholder="例如：季度交付、客服运营或质量检查" /></label>
        <div class="span-two monthly-name-control"><span>周期项目可按年月自动命名，项目名称仍可手工修改。</span><button class="button button-quiet button-small" type="button" @click="applyMonthlyName">按月自动命名</button></div>
        <fieldset class="span-two project-type-fieldset">
          <legend>项目类型 <b>*</b></legend>
          <div class="project-type-options">
            <label v-for="(label, type) in projectTypeLabels" :key="type" :class="{ selected: form.project_type === type }">
              <input v-model="form.project_type" type="radio" name="project_type" :value="type" />
              <span><strong>{{ label }}</strong><small>{{ projectTypeDescriptions[type] }}</small></span>
            </label>
          </div>
        </fieldset>
        <label class="span-two"><span>项目说明</span><textarea v-model.trim="form.description" rows="3" placeholder="说明项目范围、交付目标与核算口径"></textarea></label>
        <label><span>所属部门 <b>*</b></span><select v-model="form.department_id"><option v-for="item in DEPARTMENTS" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
        <label><span>年度 <b>*</b></span><input v-model.number="form.year" type="number" min="2000" max="2100" required /></label>
        <label><span>月份 <b>*</b></span><select v-model.number="form.month"><option v-for="item in 12" :key="item" :value="item">{{ item }} 月</option></select></label>
        <label><span>期间开始</span><input v-model="form.period_start" type="date" /></label>
        <label><span>期间结束</span><input v-model="form.period_end" type="date" /></label>
      </div>

      <fieldset class="span-two template-gallery-fieldset">
        <legend>业务模板 <b>*</b></legend>
        <p class="template-gallery-intro">模板决定项目图表的指标口径，可按业务场景快速建立通用绩效项目。</p>
        <div class="template-gallery">
          <label v-for="template in templates" :key="template.id" :class="{ selected: form.template_id === template.id }">
            <input v-model="form.template_id" type="radio" name="template_id" :value="template.id" @change="selectTemplate(template)" />
            <span class="template-card-industry">{{ template.industry }}</span>
            <strong>{{ template.name }}</strong>
            <small>{{ template.description }}</small>
            <ul><li v-for="metric in template.metric_definitions" :key="metric.key"><span>{{ metric.label }}</span><em>{{ metric.unit }}</em></li></ul>
            <i v-if="form.template_id === template.id" aria-label="已选择">✓</i>
          </label>
        </div>
        <div class="template-selected-note"><span>当前模板</span><strong>{{ selectedTemplate.name }}</strong><small>{{ selectedTemplate.industry }} · {{ selectedTemplate.metric_definitions.length }} 项指标</small></div>
      </fieldset>

      <div class="subsection-head">
        <div><p>ASSIGNMENT</p><h3>成员与量化目标</h3></div>
        <button class="button button-quiet" type="button" @click="addEmployee">＋ 添加成员</button>
      </div>

      <div class="batch-member-panel">
        <label><span>批量添加成员</span><textarea v-model="batchNames" rows="2" placeholder="输入姓名，以逗号、顿号或换行分隔"></textarea></label>
        <button class="button button-dark" type="button" @click="addBatchEmployees">批量加入</button>
      </div>

      <div class="employee-entry-list">
        <div v-for="(employee, index) in form.employees" :key="index" class="employee-entry-row employee-entry-expanded">
          <span class="row-number">{{ String(index + 1).padStart(2, '0') }}</span>
          <label><span>姓名</span><input v-model.trim="employee.name" placeholder="成员姓名" /></label>
          <label><span>目标投入</span><input v-model.number="employee.target_hours" type="number" min="0" step="0.5" /></label>
          <label><span>目标产出</span><input v-model.number="employee.target_output" type="number" min="0" step="0.01" /></label>
          <label><span>产出单位</span><input v-model.trim="employee.output_unit" placeholder="篇、件、条等" /></label>
          <button class="icon-button" type="button" :aria-label="`移除第 ${index + 1} 位成员`" :disabled="form.employees.length === 1" @click="removeEmployee(index)">×</button>
        </div>
      </div>

      <div class="quant-target-note" role="status">
        <strong>量化目标提示</strong>
        <span>已填 {{ memberCount }} 位成员，目标投入合计 {{ totalTarget.toFixed(1) }} h；{{ outputCount }} 位设置产出数量与单位。</span>
      </div>

      <div class="form-footer">
        <button class="button button-quiet" type="button" @click="router.back()">取消</button>
        <button class="button button-primary" type="submit" :disabled="submitting">{{ submitting ? '正在登记…' : '登记项目' }}</button>
      </div>
    </form>

    <aside class="form-aside">
      <p class="kicker">ENTRY NOTES</p>
      <h3>登记之前</h3>
      <ol>
        <li><span>一</span>周期项目会按年月自动生成名称与期间，仍可手工修改。</li>
        <li><span>二</span>目标投入用于偏差率计算，目标产出用于成员量化成果对照。</li>
        <li><span>三</span>创建后项目为“草稿”状态，可在工作台补充周期记录与绩效。</li>
      </ol>
    </aside>
  </section>
</template>
