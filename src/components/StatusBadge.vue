<script setup>
import { getStatusLabel } from '../../shared/app-config.js'

defineProps({
  status: { type: String, default: 'draft' }
})
</script>

<template>
  <span class="status-badge" :class="`status-${status}`">
    <i aria-hidden="true"></i>{{ getStatusLabel(status) }}
  </span>
</template>
