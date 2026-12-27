import { createApp } from 'vue'
import './styles/ui-tokens.css'
import './styles/ui-primitives.css'
import App from './App.vue'
import router from './router'

createApp(App).use(router).mount('#app')
