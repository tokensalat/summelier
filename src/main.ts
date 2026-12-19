import { createApp } from 'vue'
import { createPinia } from 'pinia'
import 'katex/dist/katex.min.css'
import './style.css'
import App from './App.vue'

createApp(App).use(createPinia()).mount('#app')

// iOS keeps the layout viewport full-height when the keyboard opens and pans instead:
// follow the visual viewport so the page shrinks to the space above the keyboard.
const vv = window.visualViewport
if (vv) {
  const fit = () => {
    document.documentElement.style.setProperty('--vh', `${vv.height}px`)
    window.scrollTo(0, 0)
  }
  vv.addEventListener('resize', fit)
  fit()
}
