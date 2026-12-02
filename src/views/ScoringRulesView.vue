<script setup>
import { computed, onMounted, ref } from 'vue'
import api from '../api'
import { DEFAULT_SCORING_POLICY } from '../../shared/scoring.js'
import EmptyState from '../components/EmptyState.vue'
import ErrorBanner from '../components/ErrorBanner.vue'
import LoadingState from '../components/LoadingState.vue'

const data = ref(null)
const loading = ref(true)
const error = ref('')

const fallbackRules = DEFAULT_SCORING_POLICY.rules

const rules = computed(() => {
  const source = data.value?.rules || data.value?.tiers || data.value
  return Array.isArray(source) ? source : fallbackRules
})

function rateText(value) {
  if (value === undefined || value === null || value === '') return '—'
  const number = Number(value)
  return `${number > 0 ? '+' : ''}${(number * 100).toFixed(0)}%`
}

function thresholdText(rule) {
  const min = rule.min_rate ?? rule.min_excess_rate ?? rule.minimum ?? rule.min
  const max = rule.max_rate ?? rule.max_excess_rate ?? rule.maximum ?? rule.max
  if (min === undefined && max === undefined) return '按实际区间'
  if (max === null || max === undefined) return `≥ ${rateText(min)}`
  if (min === null || min === undefined) return `< ${rateText(max)}`
  return `${rateText(min)} 至 < ${rateText(max)}`
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    data.value = await api.scoringRules({ policy_id: DEFAULT_SCORING_POLICY.id })
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="view-stack rules-view">
    <section class="rules-hero">
      <p class="kicker">SCORING STANDARD / VERSION 1</p>
      <h2>投入偏差决定评分系数</h2>
      <p>以业务目标投入为基准，计算实际总投入相对目标的差额比例，再落入对应分档。周期导入记录的标准投入会自动参与实际总投入计算。</p>
      <code>偏差率 =（实际总投入 − 目标投入）÷ 目标投入</code>
    </section>

    <ErrorBanner :message="error" @retry="load" />
    <LoadingState v-if="loading" />

    <template v-else>
      <section class="paper-section">
        <div class="section-heading"><div><p>COEFFICIENT TIERS</p><h3>评分系数分档表</h3></div><span class="section-counter">0.5 — 1.2</span></div>
        <div class="ledger-table-wrap">
          <table class="ledger-table rules-table">
            <thead><tr><th>系数</th><th>偏差率区间</th><th>档位说明</th><th>判定原则</th></tr></thead>
            <tbody>
              <tr v-for="rule in rules" :key="rule.coefficient ?? rule.value">
                <td><strong class="rule-coefficient">{{ rule.coefficient ?? rule.value ?? '—' }}</strong></td>
                <td>{{ thresholdText(rule) }}</td>
                <td>{{ rule.label || rule.description || rule.name || '按偏差率判定' }}</td>
                <td>{{ rule.explanation || rule.note || '取落入区间对应系数' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="two-column rules-notes-grid">
        <article class="paper-section formula-card">
          <div class="section-heading"><div><p>CALCULATION</p><h3>计算口径</h3></div></div>
          <ol class="calculation-steps">
            <li><span>一</span><p><strong>确定目标投入</strong>读取业务成员在当前业务登记的目标投入；目标投入为零时不计算比例。</p></li>
            <li><span>二</span><p><strong>汇总实际总投入</strong>实际总投入等于基础标准投入、周期记录标准投入与后续投入之和。</p></li>
            <li><span>三</span><p><strong>计算偏差率</strong>用实际总投入减去目标投入，再除以目标投入，保留比例值参与分档。</p></li>
            <li><span>四</span><p><strong>取档计分</strong>区间采用“下限含、上限不含”；恰好达到边界时进入更高一档。</p></li>
          </ol>
        </article>
        <article class="paper-section formula-card">
          <div class="section-heading"><div><p>EXAMPLES</p><h3>计算示例</h3></div></div>
          <dl class="rule-examples">
            <div><dt>目标 100h，实际 180h</dt><dd>超出 80% <strong>1.2</strong></dd></div>
            <div><dt>目标 100h，实际 120h</dt><dd>超出 20% <strong>1.0</strong></dd></div>
            <div><dt>目标 100h，实际 80h</dt><dd>缺口 20% <strong>0.95</strong></dd></div>
            <div><dt>目标 100h，实际 40h</dt><dd>缺口 60% <strong>0.7</strong></dd></div>
          </dl>
        </article>
      </section>
    </template>
  </div>
</template>
