import { createApp } from 'vue'
import App from './App.vue'
import { router } from './lib/router.js'
import './style.css'
import './campus.css'
createApp(App).use(router).mount('#app')
