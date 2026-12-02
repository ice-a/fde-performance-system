<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as echarts from 'echarts/core'
import { BarChart, LineChart, PieChart } from 'echarts/charts'
import { AriaComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'

echarts.use([BarChart, LineChart, PieChart, GridComponent, TooltipComponent, LegendComponent, AriaComponent, CanvasRenderer])

const props = defineProps({
  option: { type: Object, required: true },
  height: { type: String, default: '320px' },
  label: { type: String, default: '数据图表' }
})

const chartElement = ref(null)
let chart = null
let resizeObserver = null

function renderChart() {
  if (!chartElement.value) return
  if (!chart) chart = echarts.init(chartElement.value, undefined, { renderer: 'canvas' })
  chart.setOption(props.option, true)
}

function resizeChart() {
  chart?.resize()
}

onMounted(async () => {
  await nextTick()
  renderChart()
  resizeObserver = new ResizeObserver(resizeChart)
  resizeObserver.observe(chartElement.value)
})

watch(() => props.option, renderChart, { deep: true })

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  chart?.dispose()
  chart = null
})
</script>

<template>
  <div ref="chartElement" class="echart" :style="{ height }" role="img" :aria-label="label"></div>
</template>

<style scoped>
.echart {
  width: 100%;
  min-height: 240px;
}
</style>
