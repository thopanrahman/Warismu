import { createApp } from 'vue'
import '@fortawesome/fontawesome-free/css/all.min.css'
import './styles/main.css'
import router from './router'
import App from './App.vue'
import { muatSesiAwal } from './lib/akun.js'

// Pulihkan accessToken di memori dari cookie HttpOnly (bila pengguna memiliki sesi aktif)
muatSesiAwal().catch(() => {})

createApp(App).use(router).mount('#app')
