<script setup>
import { computed, onMounted, ref } from 'vue'
import api from '../api'
import EmptyState from '../components/EmptyState.vue'
import ErrorBanner from '../components/ErrorBanner.vue'
import LoadingState from '../components/LoadingState.vue'

const projects = ref([])
const projectId = ref('')
const file = ref(null)
const document = ref(null)
const mode = ref('merge')
const preview = ref(null)
const result = ref(null)
const loadingOptions = ref(true)
const loading = ref(false)
const error = ref('')

const selectedProject = computed(() => projects.value.find((item) => String(item.id) === String(projectId.value)))
const rows = computed(() => preview.value?.rows || result.value?.rows || [])
const issues = computed(() => preview.value?.issues || result.value?.issues || [])
const summary = computed(() => preview.value?.summary || result.value?.summary || {})
const hasFile = computed(() => Boolean(file.value && document.value))

async function chooseFile(event) {
  const selected = event.target.files?.[0] || null
  file.value = selected
  document.value = null
  preview.value = null
  result.value = null
  error.value = ''
  if (!selected) return
  if (!selected.name.toLowerCase().endsWith('.json')) {
    error.value = '仅支持 JSON 文件，请下载模板后重新准备数据'
    event.target.value = ''
    file.value = null
    return
  }
  try {
    const parsed = JSON.parse(await selected.text())
    document.value = Array.isArray(parsed)
      ? { weekly_entries: parsed, source_file: selected.name }
      : { ...parsed, source_file: parsed.source_file || selected.name }
  } catch {
    error.value = 'JSON 文件无法解析，请检查文件内容'
    event.target.value = ''
    file.value = null
  }
}

function requireSelection() {
  if (!projectId.value) {
    error.value = '请先选择导入业务'
    return false
  }
  if (!file.value || !document.value) {
    error.value = '请选择有效的 JSON 文件'
    return false
  }
  return true
}

async function loadPreview() {
  if (!requireSelection()) return
  loading.value = true
  error.value = ''
  result.value = null
  try {
    preview.value = await api.importWeeklyPreview({ project_id: projectId.value, document: document.value })
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

async function commitImport() {
  if (!requireSelection()) return
  if (!preview.value) {
    error.value = '请先预览并确认识别结果'
    return
  }
  if (mode.value === 'replace' && !window.confirm(`替换导入会先删除业务“${selectedProject.value?.name || ''}”的全部周期记录，确认继续？`)) return
  loading.value = true
  error.value = ''
  try {
    result.value = await api.importWeeklyCommit({ project_id: projectId.value, mode: mode.value, document: document.value })
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

async function downloadTemplate() {
  if (!projectId.value) {
    error.value = '请先选择业务，以便预填业务成员'
    return
  }
  error.value = ''
  try {
    await api.downloadJsonTemplate(projectId.value)
  } catch (err) {
    error.value = err.message
  }
}

onMounted(async () => {
  try {
    const data = await api.projectOptions()
    projects.value = Array.isArray(data) ? data : data?.projects || []
    if (projects.value.length) projectId.value = String(projects.value[0].id)
  } catch (err) {
    error.value = err.message
  } finally {
    loadingOptions.value = false
  }
})
</script>

<template>
  <div class="view-stack import-daily-view import-weekly-view">
    <section class="import-intro">
      <div>
        <p class="kicker">BATCH ENTRY / JSON ONLY</p>
        <h2>从结构化记录归集周期工作</h2>
        <p>仅接受 JSON 周期记录。预览仅识别数据，确认后才会写入绩效台账。</p>
      </div>
      <button class="button button-dark" type="button" :disabled="loadingOptions" @click="downloadTemplate">下载 JSON 周期模板</button>
    </section>

    <ErrorBanner :message="error" @retry="loadPreview" />

    <section class="paper-section">
      <div class="section-heading"><div><p>STEP 01 / 选择来源</p><h3>业务与文件</h3></div><span class="section-counter">JSON · 10 MB</span></div>
      <div class="import-controls">
        <label><span>导入业务</span><select v-model="projectId" :disabled="loadingOptions"><option value="">请选择业务</option><option v-for="item in projects" :key="item.id" :value="String(item.id)">{{ item.display_title || `${item.year}.${String(item.month).padStart(2, '0')} · ${item.name}` }}</option></select></label>
        <label class="file-control"><span>JSON 文件</span><input type="file" accept=".json,application/json" @change="chooseFile"></label>
        <button class="button button-primary" type="button" :disabled="!hasFile || !projectId || loading" @click="loadPreview">{{ loading && preview === null ? '正在识别…' : '识别并预览' }}</button>
      </div>
    </section>

    <LoadingState v-if="loading && preview === null" />

    <template v-if="preview || result">
      <section class="import-recognition">
        <div class="recognition-mark" aria-hidden="true">✓</div>
        <div><p>{{ result ? 'IMPORT COMPLETE' : 'PREVIEW READY' }}</p><h3>{{ result ? '导入已完成' : '识别完成，请核对数据' }}</h3><span>{{ preview?.filename || result?.filename || file?.name }} · JSON 格式</span></div>
        <dl class="recognition-stats">
          <div><dt>有效行</dt><dd>{{ Number(summary.valid_rows ?? summary.validRows ?? (rows.length || 0)) }}</dd></div>
          <div><dt>跳过行</dt><dd>{{ Number(summary.skipped_rows ?? summary.skippedRows ?? (issues.length || 0)) }}</dd></div>
          <div><dt>标准投入</dt><dd>{{ Number(summary.standard_hours ?? summary.standardHours ?? 0).toFixed(2) }}</dd></div>
        </dl>
      </section>

      <section class="paper-section">
        <div class="section-heading"><div><p>STEP 02 / 写入策略</p><h3>确认导入方式</h3></div><span v-if="result" class="section-counter">已写入 {{ result.imported_count ?? result.importedCount ?? 0 }} 行</span></div>
        <div class="import-mode" role="radiogroup" aria-label="导入方式">
          <label :class="{ selected: mode === 'merge' }"><input v-model="mode" type="radio" value="merge" name="import-mode"><span><strong>合并导入</strong><small>仅替换同来源文件的旧记录，保留手工及其他来源记录</small></span></label>
          <label :class="{ selected: mode === 'replace' }"><input v-model="mode" type="radio" value="replace" name="import-mode"><span><strong>替换导入</strong><small>先清空当前业务全部周期记录，再写入本文件</small></span></label>
        </div>
        <div class="import-confirm"><p>同一文件重复提交会按稳定记录键去重，不会重复累计绩效。</p><button class="button button-primary" type="button" :disabled="loading || !preview" @click="commitImport">{{ loading && preview ? '正在写入…' : `确认${mode === 'merge' ? '合并' : '替换'}导入` }}</button></div>
      </section>

      <section class="paper-section">
        <div class="section-heading"><div><p>STEP 03 / 数据校阅</p><h3>识别明细</h3></div><span class="section-counter">{{ rows.length }} ROWS</span></div>
        <div v-if="rows.length" class="ledger-table-wrap">
          <table class="ledger-table import-preview-table">
            <thead><tr><th>周起始日</th><th>周结束日</th><th>姓名</th><th>任务</th><th>产出量</th><th>单位秒数</th><th>标准投入</th><th>备注</th></tr></thead>
            <tbody>
              <tr v-for="(row, index) in rows" :key="`${row.week_start || row.weekStart}-${row.employee_name || row.employeeName}-${index}`">
                <td>{{ row.week_start || row.weekStart || '—' }}</td><td>{{ row.week_end || row.weekEnd || '—' }}</td><td>{{ row.employee_name || row.employeeName || '—' }}</td><td>{{ row.task_name || row.taskName || '—' }}</td><td>{{ row.output_value ?? row.outputValue ?? '—' }}</td><td>{{ row.unit_seconds ?? row.unitSeconds ?? '—' }}</td><td>{{ Number(row.standard_hours ?? row.standardHours ?? 0).toFixed(2) }}</td><td>{{ row.notes || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <EmptyState v-else title="没有可导入明细" description="请检查文件内容，或根据后端提示修正格式。" />
        <div v-if="issues.length" class="import-issues"><h4>识别问题与跳过行 <span>{{ issues.length }}</span></h4><ul><li v-for="(issue, index) in issues" :key="index"><template v-if="typeof issue === 'string'">{{ issue }}</template><template v-else>{{ issue.message || issue.reason || '该行无法可靠识别，已跳过' }}</template></li></ul></div>
      </section>
    </template>

    <EmptyState v-else-if="!loading && !loadingOptions" title="尚未选择导入文件" description="先选择业务与 JSON 文件，识别结果会显示在这里。" />
  </div>
</template>
