<script setup>
import { ref } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { APP_CONFIG, NAV_ITEMS } from '../shared/app-config.js'

const route = useRoute()
const menuOpen = ref(false)

const navItems = NAV_ITEMS
</script>

<template>
  <div class="app-shell">
    <header class="mobile-header">
      <RouterLink to="/" class="brand-mark" @click="menuOpen = false">{{ APP_CONFIG.shortTitle }}</RouterLink>
      <button class="menu-toggle" type="button" :aria-expanded="menuOpen" aria-label="切换导航" @click="menuOpen = !menuOpen">
        <span></span><span></span>
      </button>
    </header>

    <aside class="sidebar" :class="{ open: menuOpen }">
      <RouterLink to="/" class="brand" @click="menuOpen = false">
        <span class="brand-seal">{{ APP_CONFIG.seal }}</span>
        <span>
          <strong>{{ APP_CONFIG.shortTitle }}</strong>
          <small>{{ APP_CONFIG.brandTagline }}</small>
        </span>
      </RouterLink>
      <nav aria-label="主导航">
        <RouterLink
          v-for="item in navItems"
          :key="item.to"
          :to="item.to"
          @click="menuOpen = false"
        >
          <span>{{ item.mark }}</span>{{ item.label }}
        </RouterLink>
      </nav>
      <div class="sidebar-foot">
        <span class="edition">多领域 · 多部门 · 开源工作台</span>
        <p>{{ APP_CONFIG.subtitle }}</p>
      </div>
    </aside>

    <button v-if="menuOpen" class="nav-scrim" aria-label="关闭导航" @click="menuOpen = false"></button>

    <main class="main-stage">
      <header class="page-head">
        <div>
          <p class="eyebrow">绩效项目管理 / {{ route.meta.title }}</p>
          <h1>{{ route.meta.title }}</h1>
        </div>
        <div class="paper-index" aria-hidden="true">P·<span>{{ route.path === '/' ? '01' : '—' }}</span></div>
      </header>
      <RouterView v-slot="{ Component }">
        <Transition name="page" mode="out-in"><component :is="Component" /></Transition>
      </RouterView>
    </main>
  </div>
</template>
