import { createRouter, createWebHashHistory } from 'vue-router'
import TocPage from '@/views/TocPage.vue'
import ScoreViewerPage from '@/views/ScoreViewerPage.vue'
import GuidePage from '@/views/GuidePage.vue'
import PresenterPage from '@/views/PresenterPage.vue'
import StagePage from '@/views/StagePage.vue'
import {
  isLockedStageWindow,
  markAsStageWindow,
  detectPresenterSupport,
} from '@/presenter/presenterChannel.js'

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
      path: '/presenter/:id',
      name: 'presenter',
      component: PresenterPage,
    },
    {
      path: '/stage',
      name: 'stage',
      component: StagePage,
    },
    {
      path: '/guide',
      name: 'guide',
      component: GuidePage,
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: { name: 'toc' },
    },
  ],
})

// Controlled Stage window is permanently locked to `/stage` and can never enter TOC or console
router.beforeEach((to) => {
  if (to.name === 'stage') {
    markAsStageWindow()
    return true
  }
  if (isLockedStageWindow()) {
    return { name: 'stage', replace: true }
  }
  if (to.name === 'presenter' && !detectPresenterSupport().supported) {
    return {
      name: 'score',
      params: { id: to.params.id },
      query: { mode: 'projection' },
      replace: true,
    }
  }
  return true
})

export default router
