<script setup>
defineProps({
  title: { type: String, default: '暂无记录' },
  description: { type: String, default: '' }
})
</script>

<template>
  <div class="empty-state">
    <span aria-hidden="true">∅</span>
    <strong>{{ title }}</strong>
    <p v-if="description">{{ description }}</p>
    <slot />
  </div>
</template>
