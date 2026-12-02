<script setup>
defineProps({ message: String })
defineEmits(['retry'])
</script>

<template>
  <div v-if="message" class="error-banner" role="alert">
    <span>!</span>
    <p>{{ message }}</p>
    <button type="button" @click="$emit('retry')">重新载入</button>
  </div>
</template>
