import { createApp } from 'vue'
import { createPinia } from 'pinia'
import 'katex/dist/katex.min.css'
import './style.css'
import App from './App.vue'

createApp(App).use(createPinia()).mount('#app')
