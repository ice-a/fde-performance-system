<script setup>
import { computed, onMounted, ref } from 'vue'
import api from '../api'
import EmptyState from '../components/EmptyState.vue'
import ErrorBanner from '../components/ErrorBanner.vue'
import LoadingState from '../components/LoadingState.vue'

const status = ref(null)
const validation = ref(null)
const loading = ref(true)
const validating = ref(false)
const backingUp = ref(false)
const error = ref('')
const notice = ref('')

const counts = computed(() => status.value?.counts || {})
const fileCount = computed(() => {
  const files = status.value?.files
  if (Array.isArray(files)) return files.length
  if (Number.isFinite(Number(files))) return Number(files)
  return 0
})

const countItems = computed(() => [
  { label: '业务', value: counts.value.projects ?? 0 },
  { label: '月份', value: counts.value.months ?? 0 },
  { label: '成员', value: counts.value.employees ?? 0 },
  { label: '绩效结果', value: counts.value.results ?? 0 },
  { label: '任务', value: counts.value.tasks ?? 0 },
  { label: '周期记录', value: counts.value.weekly_entries ?? 0 }
])

const issues = computed(() => validation.value?.issues || [])
const warnings = computed(() => validation.value?.warnings || [])

async function loadStatus() {
  loading.value = true
  error.value = ''
  try {
    status.value = await api.storageStatus()
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

async function validateStore() {
  validating.value = true
  error.value = ''
  notice.value = ''
  try {
    validation.value = await api.validateStorage()
    notice.value = validation.value?.valid ? '校验完成，JSON 数据结构有效' : '校验完成，请处理发现的问题'
  } catch (err) {
    error.value = err.message
  } finally {
    validating.value = false
  }
}

async function backupStore() {
  backingUp.value = true
  error.value = ''
  notice.value = ''
  try {
    const result = await api.backupStorage()
    notice.value = `备份已创建：${result?.path || result?.backup_id || '备份目录'}`
    await loadStatus()
  } catch (err) {
    error.value = err.message
  } finally {
    backingUp.value = false
  }
}

onMounted(loadStatus)
</script>

<template>
  <div class="view-stack storage-view">
    <section class="storage-intro">
      <div>
        <p class="kicker">STORAGE CONTROL / JSON FIRST</p>
        <h2>JSON 存储管理</h2>
        <p>JSON 文件是唯一运行时数据源。定期校验结构并创建快照，保障周期绩效档案完整可追溯。</p>
      </div>
      <div class="storage-actions">
        <button class="button button-quiet" type="button" :disabled="validating" @click="validateStore">
          {{ validating ? '正在校验…' : '校验存储' }}
        </button>
        <button class="button button-primary" type="button" :disabled="backingUp" @click="backupStore">
          {{ backingUp ? '正在备份…' : '立即备份' }}
        </button>
      </div>
    </section>

    <ErrorBanner :message="error" @retry="loadStatus" />
    <p v-if="notice" class="storage-notice" role="status">{{ notice }}</p>
    <LoadingState v-if="loading" />

    <template v-else-if="status">
      <section class="storage-mode-card">
        <div class="storage-mode-mark" aria-hidden="true">JSON</div>
        <div>
          <span>当前运行模式</span>
          <strong>{{ status.mode?.toUpperCase() || 'JSON' }}</strong>
          <small>Schema v{{ status.schema_version ?? '—' }}</small>
        </div>
        <dl>
          <div><dt>存储根目录</dt><dd>{{ status.root || 'data/' }}</dd></div>
          <div><dt>健康状态</dt><dd :class="status.healthy ? 'storage-healthy' : 'storage-unhealthy'">{{ status.healthy ? '正常' : '需检查' }}</dd></div>
          <div><dt>最近备份</dt><dd>{{ status.last_backup_at || '尚未备份' }}</dd></div>
        </dl>
      </section>

      <section class="paper-section">
        <div class="section-heading">
          <div><p>STORE INVENTORY</p><h3>数据资产统计</h3></div>
          <span class="section-counter">{{ fileCount }} FILES</span>
        </div>
        <div class="storage-count-grid">
          <article v-for="item in countItems" :key="item.label">
            <span>{{ item.label }}</span>
            <strong>{{ Number(item.value || 0).toLocaleString() }}</strong>
          </article>
        </div>
      </section>

      <section class="paper-section storage-validation">
        <div class="section-heading">
          <div><p>STRUCTURE CHECK</p><h3>数据完整性</h3></div>
          <button class="button button-small button-quiet" type="button" :disabled="validating" @click="validateStore">重新校验</button>
        </div>
        <div v-if="validation" class="storage-validation-body">
          <div class="storage-validation-state" :class="validation.valid ? 'storage-healthy' : 'storage-unhealthy'">
            <strong>{{ validation.valid ? '结构有效' : '发现错误' }}</strong>
            <span>{{ issues.length }} 个问题 · {{ warnings.length }} 个警告</span>
          </div>
          <div v-if="issues.length" class="storage-message-list">
            <h4>问题</h4>
            <ul><li v-for="(item, index) in issues" :key="index">{{ typeof item === 'string' ? item : item.message || item.reason || JSON.stringify(item) }}</li></ul>
          </div>
          <div v-if="warnings.length" class="storage-message-list storage-warnings">
            <h4>警告</h4>
            <ul><li v-for="(item, index) in warnings" :key="index">{{ typeof item === 'string' ? item : item.message || item.reason || JSON.stringify(item) }}</li></ul>
          </div>
          <p v-if="!issues.length && !warnings.length" class="storage-all-clear">未发现结构问题或警告。</p>
        </div>
        <EmptyState v-else title="尚未执行存储校验" description="点击“校验存储”检查 JSON 文件结构与数据一致性。" />
      </section>
    </template>
  </div>
</template>
