import { createRouter, createWebHashHistory } from 'vue-router'
import HomePage from '../pages/HomePage.vue'
import KalkulatorPage from '../pages/KalkulatorPage.vue'
import ChatPage from '../pages/ChatPage.vue'
import AboutPage from '../pages/AboutPage.vue'
import PanduanPage from '../pages/PanduanPage.vue'
import PanduanDetailPage from '../pages/PanduanDetailPage.vue'
import ContactPage from '../pages/ContactPage.vue'
import DonasiPage from '../pages/DonasiPage.vue'
import RegisterPage from '../pages/RegisterPage.vue'
import LoginPage from '../pages/LoginPage.vue'
import VerifyEmailPage from '../pages/VerifyEmailPage.vue'
import ForgotPasswordPage from '../pages/ForgotPasswordPage.vue'
import ResetPasswordPage from '../pages/ResetPasswordPage.vue'
import { evaluasiPenjagaRute } from '../lib/routeGuard.js'

// Hash History digunakan untuk kompatibilitas penuh static hosting & sub-folder
const routes = [
  { path: '/', name: 'home', component: HomePage, meta: { title: 'Beranda' } },
  { path: '/kalkulator', name: 'kalkulator', component: KalkulatorPage, meta: { title: 'Kalkulator Faraid' } },
  {
    path: '/chat',
    name: 'chat',
    component: ChatPage,
    meta: { title: 'Chat Konsultasi', tanpaFooter: true, tanpaTombolDonasi: true },
  },
  { path: '/tentang', name: 'tentang', component: AboutPage, meta: { title: 'Tentang' } },
  { path: '/panduan', name: 'panduan', component: PanduanPage, meta: { title: 'Panduan Faraid' } },
  {
    path: '/panduan/:id',
    name: 'panduan-detail',
    component: PanduanDetailPage,
    props: true,
    meta: { title: 'Detail Panduan', tanpaTombolDonasi: true },
  },
  { path: '/kontak', name: 'kontak', component: ContactPage, meta: { title: 'Kontak' } },
  {
    path: '/donasi',
    name: 'donasi',
    component: DonasiPage,
    meta: { title: 'Dukung Pengembangan WarisMu', tanpaTombolDonasi: true },
  },
  { path: '/daftar', name: 'daftar', component: RegisterPage, meta: { title: 'Daftar Akun', guestOnly: true } },
  { path: '/masuk', name: 'masuk', component: LoginPage, meta: { title: 'Masuk', guestOnly: true } },
  {
    path: '/verifikasi-email',
    name: 'verifikasi-email',
    component: VerifyEmailPage,
    meta: { title: 'Verifikasi Email' },
  },
  {
    path: '/lupa-password',
    name: 'lupa-password',
    component: ForgotPasswordPage,
    meta: { title: 'Lupa Password', guestOnly: true },
  },
  {
    path: '/reset-password',
    name: 'reset-password',
    component: ResetPasswordPage,
    meta: { title: 'Atur Ulang Password' },
  },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior() {
    return { top: 0, behavior: 'smooth' }
  },
})

router.beforeEach((to) => evaluasiPenjagaRute(to))

router.afterEach((to) => {
  document.title = `${to.meta.title ?? 'WarisMu'} — WarisMu`
})

export default router
