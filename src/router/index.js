import { createRouter, createWebHashHistory } from 'vue-router'
import TocPage from '@/views/TocPage.vue'
import ScoreViewerPage from '@/views/ScoreViewerPage.vue'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      path: '/',
      name: 'toc',
      component: TocPage,
    },
    {
      path: '/score/:id',
      name: 'score',
      component: ScoreViewerPage,
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: { name: 'toc' },
    },
  ],
})

export default router
