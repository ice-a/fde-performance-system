<script setup>
import { computed, reactive, watch } from 'vue'
import { DEFAULT_SCORING_POLICY, scoreWorkload } from '../../shared/scoring.js'

const props = defineProps({
  results: { type: Array, default: () => [] },
  savingId: { type: [String, Number], default: null },
  savedId: { type: [String, Number], default: null }
})
const emit = defineEmits(['save'])

const drafts = reactive({})
const expanded = reactive({})

function reset() {
  Object.keys(drafts).forEach((key) => delete drafts[key])
  props.results.forEach((item) => {
    drafts[item.id] = {
      target_hours: Number(item.target_hours) || 0,
      target_output: Number(item.target_output) || 0,
      output_unit: item.output_unit || '',
      output_value: Number(item.output_value) || 0,
      output_seconds: Number(item.output_seconds) || 0,
      output_items: Number(item.output_items) || 0,
      standard_hours: Number(item.standard_hours) || 0,
      base_standard_hours: Number(item.base_standard_hours) || 0,
      weekly_standard_hours: Number(item.weekly_standard_hours) || 0,
      followup_count: Number(item.followup_count) || 0,
      followup_hours: Number(item.followup_hours) || 0,
      notes: item.notes || ''
    }
  })
}

watch(() => props.results, reset, { immediate: true, deep: true })

function metrics(draft = {}) {
  const target = Number(draft.target_hours) || 0
  const base = Number(draft.base_standard_hours) || 0
  const weekly = Number(draft.weekly_standard_hours) || 0
  const followup = Number(draft.followup_hours) || 0
  const standard = base + weekly
  const total = standard + followup
  const rate = target > 0 ? (total - target) / target : 0
  const completion = target > 0 ? (total / target) * 100 : 0
  const coefficient = scoreWorkload(target, standard, followup, DEFAULT_SCORING_POLICY).coefficient
  const status = rate < 0 ? '缺口' : rate >= 0.3 ? '偏高' : '达标'
  return { target, base, weekly, followup, standard, total, rate, completion, coefficient, status }
}

function resultMetrics(item) {
  return metrics(drafts[item.id] || item)
}

const overview = computed(() => {
  const rows = props.results.map(resultMetrics)
  const coefficients = rows.map((row) => row.coefficient)
  return {
    participants: rows.length,
    achieved: rows.filter((row) => row.rate >= 0).length,
    average: coefficients.length ? coefficients.reduce((sum, value) => sum + value, 0) / coefficients.length : 0,
    highest: coefficients.length ? Math.max(...coefficients) : 0,
    lowest: coefficients.length ? Math.min(...coefficients) : 0
  }
})

function toggleEditor(item) {
  expanded[item.id] = !expanded[item.id]
}

function save(item) {
  const draft = drafts[item.id]
  emit('save', item.id, {
    target_hours: Number(draft.target_hours) || 0,
    target_output: Number(draft.target_output) || 0,
    output_unit: draft.output_unit,
    output_value: Number(draft.output_value) || 0,
    output_seconds: Number(draft.output_seconds) || 0,
    output_items: Number(draft.output_items) || 0,
    standard_hours: (Number(draft.base_standard_hours) || 0) + (Number(draft.weekly_standard_hours) || 0),
    followup_count: Number(draft.followup_count) || 0,
    followup_hours: Number(draft.followup_hours) || 0,
    notes: draft.notes
  })
}
</script>

<template>
  <div class="result-ledger performance-ledger">
    <section v-if="results.length" class="performance-overview" aria-label="业务绩效概览">
      <article><span>参与核算</span><strong>{{ overview.participants }}<small> 人</small></strong></article>
      <article><span>达标人数</span><strong>{{ overview.achieved }}<small> 人</small></strong></article>
      <article><span>平均系数</span><strong>{{ overview.average.toFixed(2) }}</strong></article>
      <article><span>最高 / 最低</span><strong>{{ overview.highest.toFixed(2) }}<small> / {{ overview.lowest.toFixed(2) }}</small></strong></article>
    </section>

    <div v-if="results.length" class="performance-card-grid">
      <article v-for="item in results" :key="item.id" class="performance-card">
        <header class="performance-card-head">
          <div class="performance-person">
            <span class="row-number">{{ String(item.employee_id).padStart(2, '0') }}</span>
            <div>
              <h4>{{ item.employee_name || `成员 #${item.employee_id}` }}</h4>
              <p>目标 {{ resultMetrics(item).target.toFixed(1) }} h · 总计 {{ resultMetrics(item).total.toFixed(1) }} h</p>
            </div>
          </div>
          <span class="performance-status" :class="`status-${resultMetrics(item).status}`">{{ resultMetrics(item).status }}</span>
        </header>

        <div class="performance-progress-block">
          <div class="performance-progress-label">
            <span>目标完成进度</span>
            <strong>{{ resultMetrics(item).completion.toFixed(1) }}%</strong>
          </div>
          <progress :value="Math.min(100, resultMetrics(item).completion)" max="100">{{ resultMetrics(item).completion.toFixed(1) }}%</progress>
          <small>以目标投入为 100% 基准{{ resultMetrics(item).rate >= 0 ? `，当前超出 ${(resultMetrics(item).rate * 100).toFixed(1)}%` : `，当前缺口 ${(Math.abs(resultMetrics(item).rate) * 100).toFixed(1)}%` }}</small>
        </div>

        <dl class="performance-facts">
          <div><dt>绩效系数</dt><dd>{{ resultMetrics(item).coefficient.toFixed(2) }}</dd></div>
          <div><dt>目标产出</dt><dd>{{ Number(drafts[item.id]?.target_output || 0).toFixed(2) }}<small v-if="drafts[item.id]?.output_unit"> {{ drafts[item.id].output_unit }}</small></dd></div>
          <div><dt>实际产出</dt><dd>{{ Number(drafts[item.id]?.output_value || 0).toFixed(2) }}<small v-if="drafts[item.id]?.output_unit"> {{ drafts[item.id].output_unit }}</small></dd></div>
        </dl>

        <section class="performance-breakdown" aria-label="投入构成">
          <h5>投入构成</h5>
          <div>
            <span>手工基准<strong>{{ resultMetrics(item).base.toFixed(2) }} h</strong></span>
            <span>周度汇总<strong>{{ resultMetrics(item).weekly.toFixed(2) }} h</strong></span>
            <span>跟进工时<strong>{{ resultMetrics(item).followup.toFixed(2) }} h</strong></span>
          </div>
        </section>

        <div class="performance-card-actions">
          <button class="button button-quiet performance-toggle" type="button" :aria-expanded="Boolean(expanded[item.id])" aria-controls="result-form-{{ item.id }}" @click="toggleEditor(item)">
            {{ expanded[item.id] ? '收起核算' : '编辑核算' }}
          </button>
          <span v-if="savingId === item.id" class="performance-save-state saving" role="status">保存中…</span>
          <span v-else-if="savedId === item.id" class="performance-save-state saved" role="status">已保存</span>
        </div>

        <form v-if="expanded[item.id]" :id="`result-form-${item.id}`" class="performance-card-form" @submit.prevent="save(item)">
          <div class="performance-form-grid">
            <label><span>目标投入</span><input v-model.number="drafts[item.id].target_hours" type="number" min="0" step="0.5" /></label>
            <label><span>目标产出</span><input v-model.number="drafts[item.id].target_output" type="number" min="0" step="0.01" /></label>
            <label><span>产出单位</span><input v-model.trim="drafts[item.id].output_unit" type="text" placeholder="如篇、件、条" /></label>
            <label><span>产出值</span><input v-model.number="drafts[item.id].output_value" type="number" step="0.01" /></label>
            <label><span>产出秒数</span><input v-model.number="drafts[item.id].output_seconds" type="number" min="0" step="1" /></label>
            <label><span>产出条目</span><input v-model.number="drafts[item.id].output_items" type="number" min="0" step="1" /></label>
            <label><span>手工基准投入</span><input v-model.number="drafts[item.id].base_standard_hours" type="number" min="0" step="0.01" /></label>
            <label><span>周期汇总投入</span><output class="derived-field">{{ Number(drafts[item.id]?.weekly_standard_hours || 0).toFixed(2) }} h</output></label>
            <label><span>跟进次数</span><input v-model.number="drafts[item.id].followup_count" type="number" min="0" step="1" /></label>
            <label><span>跟进投入</span><input v-model.number="drafts[item.id].followup_hours" type="number" min="0" step="0.01" /></label>
            <label class="performance-notes"><span>备注</span><input v-model="drafts[item.id].notes" type="text" placeholder="核算说明或异常记录" /></label>
          </div>
          <div class="performance-form-footer">
            <span>标准投入按手工基准与周期汇总自动相加</span>
            <button class="button button-dark" type="submit" :disabled="savingId === item.id">{{ savingId === item.id ? '保存中…' : '保存核算' }}</button>
          </div>
        </form>
      </article>
    </div>

    <p v-if="!results.length" class="inline-empty">本业务暂无成员绩效记录。</p>
  </div>
</template>
