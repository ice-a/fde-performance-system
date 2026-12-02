import { createRouter, createWebHistory } from 'vue-router'
import { APP_CONFIG } from '../shared/app-config.js'
import DashboardView from './views/DashboardView.vue'
import ProjectsView from './views/ProjectsView.vue'
import ProjectNewView from './views/ProjectNewView.vue'
import ProjectWorkbenchView from './views/ProjectWorkbenchView.vue'
import ReportsView from './views/ReportsView.vue'
import WeeklyLedgerView from './views/WeeklyLedgerView.vue'
import WeeklyImportView from './views/WeeklyImportView.vue'
import EmployeesView from './views/EmployeesView.vue'
import ScoringRulesView from './views/ScoringRulesView.vue'
import MonthlyArchiveView from './views/MonthlyArchiveView.vue'
import StorageView from './views/StorageView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'dashboard', component: DashboardView, meta: { title: '工作总览' } },
    { path: '/projects', name: 'projects', component: ProjectsView, meta: { title: '业务台账' } },
    { path: '/projects/new', name: 'project-new', component: ProjectNewView, meta: { title: '新建业务' } },
    { path: '/projects/:id', name: 'project-detail', component: ProjectWorkbenchView, meta: { title: '业务工作台' } },
    { path: '/weekly', name: 'weekly-ledger', component: WeeklyLedgerView, meta: { title: '周期记录' } },
    { path: '/daily', redirect: '/weekly' },
    { path: '/imports/weekly', name: 'weekly-import', component: WeeklyImportView, meta: { title: '批量导入' } },
    { path: '/imports/daily', redirect: '/imports/weekly' },
    { path: '/reports', name: 'reports', component: ReportsView, meta: { title: '汇总报表' } },
    { path: '/employees', name: 'employees', component: EmployeesView, meta: { title: '成员档案' } },
    { path: '/rules', name: 'scoring-rules', component: ScoringRulesView, meta: { title: '评分策略' } },
    { path: '/archive', name: 'monthly-archive', component: MonthlyArchiveView, meta: { title: '周期档案' } },
    { path: '/storage', name: 'storage', component: StorageView, meta: { title: '存储管理' } },
    { path: '/:pathMatch(.*)*', redirect: '/' }
  ],
  scrollBehavior: () => ({ top: 0 })
})

router.afterEach((to) => {
  document.title = `${to.meta.title || '业务台账'} · ${APP_CONFIG.title}`
})

export default router
