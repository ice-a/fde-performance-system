<script setup>
defineProps({
  label: String,
  value: [String, Number],
  note: String,
  index: { type: String, default: '01' },
  accent: { type: String, default: false }
})
</script>

<template>
  <article class="metric-card" :class="{ accent }">
    <span class="metric-index">{{ index }}</span>
    <p>{{ label }}</p>
    <strong>{{ value }}</strong>
    <small v-if="note">{{ note }}</small>
    <slot />
  </article>
</template>
