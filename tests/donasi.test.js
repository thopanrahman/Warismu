// ============================================================================
// SUITE PENGUJIAN FITUR DONASI WARISMU — MIDTRANS SANDBOX (UNIT & MOCK API)
// ----------------------------------------------------------------------------
// Memverifikasi seluruh skenario wajib Tahap 2 (DON-01 s.d. DON-15) secara
// terisolasi menggunakan mock DB & mock Midtrans API tanpa transaksi sungguhan.
// ============================================================================
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buatHandlerDonasi } from '../api/donasi/[action].js'
import {
  apakahNominalCocok,
  buatTransaksiSnap,
  hitungSignatureMidtrans,
  petakanStatusMidtrans,
  sanitasiPayloadWebhook,
  tentukanStatusBaru,
  validasiInputDonasi,
  validasiKonfigurasiMidtrans,
  verifikasiSignatureMidtrans,
} from '../lib/midtrans.js'
import {
  arahkanKeCheckoutMidtrans,
  bolehTampilFloatingDonasi,
  ekstrakOrderIdDariLokasi,
  formatRupiah,
  urlSnapScript,
  validasiUrlRedirectMidtrans,
} from '../src/lib/midtransSnap.js'

const AKAR = process.cwd()
const ENV_SANDBOX = {
  MIDTRANS_IS_PRODUCTION: 'false',
  MIDTRANS_SERVER_KEY: 'SB-Mid-server-mock-test-key-only',
  APP_BASE_URL: 'https://warismu-staging.vercel.app',
}

function buatDbDonasiMock() {
  const donations = new Map() // by id
  const events = []
  let seq = 1

  async function query(sql, params = []) {
    const q = sql.replace(/\s+/g, ' ').trim()

    if (q.startsWith('SELECT id, order_id, amount, donor_name, payment_status, snap_token')) {
      const key = params[0]
      for (const row of donations.values()) {
        if (row.idempotency_key === key) return { rows: [{ ...row }] }
      }
      return { rows: [] }
    }

    if (q.startsWith('INSERT INTO donations')) {
      const [order_id, idempotency_key, user_id, donor_name, donor_message, amount, created_ip] = params
      for (const row of donations.values()) {
        if (row.order_id === order_id || row.idempotency_key === idempotency_key) {
          const err = new Error('duplicate key value violates unique constraint')
          err.code = '23505'
          throw err
        }
      }
      const id = `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`
      const now = new Date().toISOString()
      const row = {
        id,
        order_id,
        idempotency_key,
        user_id,
        donor_name,
        donor_message,
        amount,
        payment_status: 'pending',
        payment_type: null,
        transaction_id: null,
        midtrans_transaction_status: null,
        fraud_status: null,
        snap_token: null,
        snap_redirect_url: null,
        last_synced_at: null,
        created_ip,
        created_at: now,
        updated_at: now,
        paid_at: null,
      }
      donations.set(id, row)
      return { rows: [{ id, order_id }] }
    }

    if (q.startsWith('UPDATE donations SET snap_token = $2')) {
      const [id, snap_token, snap_redirect_url] = params
      const row = donations.get(id)
      if (row) {
        row.snap_token = snap_token
        row.snap_redirect_url = snap_redirect_url
        row.updated_at = new Date().toISOString()
      }
      return { rows: [] }
    }

    if (q.startsWith("UPDATE donations SET payment_status = 'failed'")) {
      const row = donations.get(params[0])
      if (row) row.payment_status = 'failed'
      return { rows: [] }
    }

    if (q.startsWith('INSERT INTO donation_events')) {
      const [donation_id, transaction_status, payloadJson] = params
      const event_type = q.includes("'webhook'") ? 'webhook' : q.includes("'status_sync'") ? 'status_sync' : 'create'
      events.push({
        donation_id,
        event_type,
        transaction_status,
        payload: typeof payloadJson === 'string' ? JSON.parse(payloadJson) : payloadJson || {},
      })
      return { rows: [] }
    }

    if (q.startsWith('SELECT id, order_id, amount, payment_status, paid_at FROM donations WHERE order_id = $1')) {
      const oid = params[0]
      for (const row of donations.values()) {
        if (row.order_id === oid) return { rows: [{ ...row }] }
      }
      return { rows: [] }
    }

    if (q.startsWith('SELECT id, order_id, amount, donor_name, payment_status, payment_type')) {
      const oid = params[0]
      for (const row of donations.values()) {
        if (row.order_id === oid) return { rows: [{ ...row }] }
      }
      return { rows: [] }
    }

    if (q.startsWith('UPDATE donations SET payment_status = $2')) {
      const [id, payment_status, payment_type, transaction_id, mtStatus, fraud_status, jadiPaid] = params
      const row = donations.get(id)
      if (row) {
        row.payment_status = payment_status
        if (payment_type) row.payment_type = payment_type
        if (transaction_id) row.transaction_id = transaction_id
        row.midtrans_transaction_status = mtStatus
        if (fraud_status) row.fraud_status = fraud_status
        if (jadiPaid && !row.paid_at) row.paid_at = new Date().toISOString()
        row.last_synced_at = new Date().toISOString()
        row.updated_at = new Date().toISOString()
        return { rows: [{ ...row }] }
      }
      return { rows: [] }
    }

    if (q.startsWith('UPDATE donations SET last_synced_at = now()')) {
      const row = donations.get(params[0])
      if (row) row.last_synced_at = new Date().toISOString()
      return { rows: [] }
    }

    throw new Error(`Query mock tidak dikenali: ${q}`)
  }

  return {
    donations,
    events,
    queryFn: query,
    // Selaras dengan lib/db.js: dalamTransaksi meneruskan fungsi query `q(sql, params)`
    transaksiFn: async (fn) => fn(query),
  }
}

function panggilApi(handler, { method = 'POST', url = '/', headers = {}, body = {}, query = undefined } = {}, aksi) {
  return new Promise((resolve) => {
    const resHeaders = {}
    const res = {
      statusCode: 200,
      setHeader(k, v) {
        resHeaders[k.toLowerCase()] = v
      },
      status(code) {
        this.statusCode = code
        return this
      },
      json(data) {
        resolve({ status: this.statusCode, data, headers: resHeaders })
      },
    }
    handler({ method, url, headers, body, query, socket: { remoteAddress: '203.0.113.10' } }, res, aksi)
  })
}

const rlLolos = async () => ({ boleh: true, sisa: 9 })

// ============================================================================
// DON-01, DON-02, DON-03: Validasi Nominal & Input Tidak Valid
// ============================================================================
test('DON-01..03: Nominal < Rp5.000, > Rp50.000.000, dan input tidak valid ditolak oleh validasi backend', async () => {
  assert.equal(validasiInputDonasi({ amount: 4999 }).code, 'AMOUNT_TOO_LOW')
  assert.equal(validasiInputDonasi({ amount: 0 }).code, 'AMOUNT_TOO_LOW')
  assert.equal(validasiInputDonasi({ amount: -10000 }).code, 'AMOUNT_TOO_LOW')
  assert.equal(validasiInputDonasi({ amount: 50_000_001 }).code, 'AMOUNT_TOO_HIGH')
  assert.equal(validasiInputDonasi({ amount: 10000.5 }).code, 'INVALID_AMOUNT')
  assert.equal(validasiInputDonasi({ amount: 'sepuluh ribu' }).code, 'INVALID_AMOUNT')
  assert.equal(validasiInputDonasi({ amount: true }).code, 'INVALID_AMOUNT')
  assert.equal(validasiInputDonasi({ amount: 10000, donorName: 'A'.repeat(81) }).code, 'DONOR_NAME_TOO_LONG')
  assert.equal(validasiInputDonasi({ amount: 10000, donorMessage: 'B'.repeat(301) }).code, 'MESSAGE_TOO_LONG')
  assert.equal(validasiInputDonasi(null).code, 'INVALID_PAYLOAD')

  const db = buatDbDonasiMock()
  const handler = buatHandlerDonasi({
    queryFn: db.queryFn,
    transaksiFn: db.transaksiFn,
    cekRateLimitFn: rlLolos,
    env: ENV_SANDBOX,
  })

  const rLow = await panggilApi(handler, { url: '/api/donasi/create', body: { amount: 4999 } }, 'create')
  assert.equal(rLow.status, 400)
  assert.equal(rLow.data.code, 'AMOUNT_TOO_LOW')

  const rHigh = await panggilApi(handler, { url: '/api/donasi/create', body: { amount: 50_000_001 } }, 'create')
  assert.equal(rHigh.status, 400)
  assert.equal(rHigh.data.code, 'AMOUNT_TOO_HIGH')
})

// ============================================================================
// DON-04, DON-05, DON-12, DON-13: Create Sandbox (Guest & Login), Duplikat, & Guard Env
// ============================================================================
test('DON-04, DON-05, DON-12, DON-13: Transaksi Sandbox guest & login, idempotensi anti-duplikat, & guard isolasi env', async () => {
  // Guard isolasi lingkungan
  assert.equal(
    validasiKonfigurasiMidtrans({ MIDTRANS_IS_PRODUCTION: 'false', MIDTRANS_SERVER_KEY: 'Mid-server-PROD' }).code,
    'MIDTRANS_ENV_MISMATCH',
  )
  assert.equal(
    validasiKonfigurasiMidtrans({ MIDTRANS_IS_PRODUCTION: 'true', MIDTRANS_SERVER_KEY: 'SB-Mid-server-SANDBOX' }).code,
    'MIDTRANS_ENV_MISMATCH',
  )

  // Mock fetch Snap Sandbox API untuk memastikan endpoint mengarah ke app.sandbox.midtrans.com
  let snapUrlTerekam = ''
  const snapMock = await buatTransaksiSnap(
    { orderId: 'WMU-DON-TEST-123456', amount: 25000, donorName: 'Hamba Allah' },
    {
      env: ENV_SANDBOX,
      fetchFn: async (url) => {
        snapUrlTerekam = String(url)
        return new Response(
          JSON.stringify({ token: 'snap-tok-sandbox-001', redirect_url: 'https://app.sandbox.midtrans.com/snap/v4/redirection/abc' }),
          { status: 201 },
        )
      },
    },
  )
  assert.equal(snapMock.ok, true)
  assert.equal(snapUrlTerekam, 'https://app.sandbox.midtrans.com/snap/v1/transactions')

  const db = buatDbDonasiMock()
  let jumlahPanggilSnap = 0
  const buatSnapStub = async ({ orderId }) => {
    jumlahPanggilSnap += 1
    return {
      ok: true,
      token: `snap-tok-${orderId}`,
      redirectUrl: `https://app.sandbox.midtrans.com/snap/v4/redirection/${orderId}`,
    }
  }

  // DON-12: Pengguna Guest
  const handlerGuest = buatHandlerDonasi({
    queryFn: db.queryFn,
    transaksiFn: db.transaksiFn,
    buatSnapFn: buatSnapStub,
    cekRateLimitFn: rlLolos,
    penggunaFn: () => null,
    env: ENV_SANDBOX,
  })

  const r1 = await panggilApi(
    handlerGuest,
    { url: '/api/donasi/create', body: { amount: 25000, idempotencyKey: 'don_guest_key_0001' } },
    'create',
  )
  assert.equal(r1.status, 201)
  assert.equal(r1.data.donorName, 'Hamba Allah')
  assert.equal(r1.data.paymentStatus, 'pending')
  assert.ok(r1.data.snapToken.startsWith('snap-tok-WMU-DON-'))
  assert.equal(jumlahPanggilSnap, 1)

  // DON-04: Retry dengan idempotencyKey & nominal sama -> reuse snapToken tanpa transaksi ganda
  const rDupSame = await panggilApi(
    handlerGuest,
    { url: '/api/donasi/create', body: { amount: 25000, idempotencyKey: 'don_guest_key_0001' } },
    'create',
  )
  assert.equal(rDupSame.status, 200)
  assert.equal(rDupSame.data.reused, true)
  assert.equal(rDupSame.data.orderId, r1.data.orderId)
  assert.equal(jumlahPanggilSnap, 1)

  // DON-04: IdempotencyKey sama tapi nominal beda -> ditolak 409
  const rDupConflict = await panggilApi(
    handlerGuest,
    { url: '/api/donasi/create', body: { amount: 50000, idempotencyKey: 'don_guest_key_0001' } },
    'create',
  )
  assert.equal(rDupConflict.status, 409)
  assert.equal(rDupConflict.data.code, 'DUPLICATE_REQUEST')

  // DON-13: Pengguna Login
  const handlerLogin = buatHandlerDonasi({
    queryFn: db.queryFn,
    transaksiFn: db.transaksiFn,
    buatSnapFn: buatSnapStub,
    cekRateLimitFn: rlLolos,
    penggunaFn: () => ({ id: '11111111-1111-4111-8111-111111111111', nama: 'Ahmad Fauzan' }),
    env: ENV_SANDBOX,
  })

  const rLogin = await panggilApi(
    handlerLogin,
    {
      url: '/api/donasi/create',
      body: {
        amount: 50000,
        donorName: 'Ahmad Fauzan',
        donorMessage: 'Semoga berkah dan bermanfaat',
        idempotencyKey: 'don_login_key_0002',
      },
    },
    'create',
  )
  assert.equal(rLogin.status, 201)
  const barisLogin = [...db.donations.values()].find((d) => d.order_id === rLogin.data.orderId)
  assert.equal(barisLogin.user_id, '11111111-1111-4111-8111-111111111111')
  assert.equal(barisLogin.donor_name, 'Ahmad Fauzan')
})

// ============================================================================
// DON-06, DON-07, DON-08, DON-09, DON-10, DON-11: Webhook Security, Idempotency & Status
// ============================================================================
test('DON-06..11: Webhook signature, nominal mismatch, idempotensi, anti-downgrade paid, & sanitasi status publik', async () => {
  const db = buatDbDonasiMock()
  const handler = buatHandlerDonasi({
    queryFn: db.queryFn,
    transaksiFn: db.transaksiFn,
    buatSnapFn: async ({ orderId }) => ({ ok: true, token: `secret-snap-${orderId}`, redirectUrl: '' }),
    cekStatusFn: async () => ({ ok: false }),
    cekRateLimitFn: rlLolos,
    penggunaFn: () => null,
    env: ENV_SANDBOX,
  })

  const created = await panggilApi(
    handler,
    {
      url: '/api/donasi/create',
      body: { amount: 25000, donorName: 'Siti Aminah', donorMessage: 'Doa pribadi', idempotencyKey: 'don_wh_test_001' },
    },
    'create',
  )
  const orderId = created.data.orderId

  // DON-06: GET /api/donasi/status TIDAK boleh membocorkan snap_token, created_ip, user_id, atau donor_message
  const stAwal = await panggilApi(
    handler,
    { method: 'GET', url: `/api/donasi/status?order_id=${encodeURIComponent(orderId)}` },
    'status',
  )
  assert.equal(stAwal.status, 200)
  assert.equal(stAwal.data.paymentStatus, 'pending')
  assert.equal('snapToken' in stAwal.data, false)
  assert.equal('snap_token' in stAwal.data, false)
  assert.equal('created_ip' in stAwal.data, false)
  assert.equal('donorMessage' in stAwal.data, false)
  assert.equal('userId' in stAwal.data, false)

  // DON-07: Signature salah ditolak 401
  const rBadSig = await panggilApi(
    handler,
    {
      url: '/api/donasi/webhook',
      body: {
        order_id: orderId,
        status_code: '200',
        gross_amount: '25000.00',
        transaction_status: 'settlement',
        signature_key: 'a'.repeat(128),
      },
    },
    'webhook',
  )
  assert.equal(rBadSig.status, 401)
  assert.equal(rBadSig.data.code, 'INVALID_SIGNATURE')

  // DON-08: Nominal berbeda ditolak 400
  const sigMismatch = hitungSignatureMidtrans(
    { order_id: orderId, status_code: '200', gross_amount: '5000.00' },
    ENV_SANDBOX.MIDTRANS_SERVER_KEY,
  )
  const rMismatch = await panggilApi(
    handler,
    {
      url: '/api/donasi/webhook',
      body: {
        order_id: orderId,
        status_code: '200',
        gross_amount: '5000.00',
        transaction_status: 'settlement',
        signature_key: sigMismatch,
      },
    },
    'webhook',
  )
  assert.equal(rMismatch.status, 400)
  assert.equal(rMismatch.data.code, 'AMOUNT_MISMATCH')

  // Webhook settlement sah -> status berubah menjadi paid
  const sigSah = hitungSignatureMidtrans(
    { order_id: orderId, status_code: '200', gross_amount: '25000.00' },
    ENV_SANDBOX.MIDTRANS_SERVER_KEY,
  )
  const payloadSettlement = {
    order_id: orderId,
    status_code: '200',
    gross_amount: '25000.00',
    transaction_status: 'settlement',
    payment_type: 'qris',
    transaction_id: 'mt-trx-999',
    masked_card: '481111-1114', // harus dibuang saat sanitasi!
    signature_key: sigSah,
  }
  const rPaid1 = await panggilApi(handler, { url: '/api/donasi/webhook', body: payloadSettlement }, 'webhook')
  assert.equal(rPaid1.status, 200)
  assert.equal(rPaid1.data.paymentStatus, 'paid')

  // Verifikasi payload event tersanitasi tanpa masked_card & signature_key
  const evTerakhir = db.events[db.events.length - 1]
  assert.equal('masked_card' in evTerakhir.payload, false)
  assert.equal('signature_key' in evTerakhir.payload, false)

  const paidAtPertama = [...db.donations.values()].find((d) => d.order_id === orderId).paid_at
  assert.ok(paidAtPertama)

  // DON-09: Webhook settlement duplikat -> tetap 200 idempoten, paid_at tidak berubah, jumlah transaksi tetap 1
  const rPaid2 = await panggilApi(handler, { url: '/api/donasi/webhook', body: payloadSettlement }, 'webhook')
  assert.equal(rPaid2.status, 200)
  assert.equal(rPaid2.data.paymentStatus, 'paid')
  assert.equal(db.donations.size, 1)
  assert.equal([...db.donations.values()].find((d) => d.order_id === orderId).paid_at, paidAtPertama)

  // DON-10: Status paid TIDAK dapat diturunkan kembali ke pending / expire / cancel
  for (const stTurun of ['pending', 'expire', 'cancel']) {
    const sigTurun = hitungSignatureMidtrans(
      { order_id: orderId, status_code: '201', gross_amount: '25000.00' },
      ENV_SANDBOX.MIDTRANS_SERVER_KEY,
    )
    const rDowngrade = await panggilApi(
      handler,
      {
        url: '/api/donasi/webhook',
        body: {
          order_id: orderId,
          status_code: '201',
          gross_amount: '25000.00',
          transaction_status: stTurun,
          signature_key: sigTurun,
        },
      },
      'webhook',
    )
    assert.equal(rDowngrade.status, 200)
    assert.equal(rDowngrade.data.paymentStatus, 'paid', `Status paid tidak boleh turun ke ${stTurun}`)
  }

  // DON-11: Pemetaan seluruh status Midtrans
  assert.equal(petakanStatusMidtrans('pending'), 'pending')
  assert.equal(petakanStatusMidtrans('settlement'), 'paid')
  assert.equal(petakanStatusMidtrans('capture', 'accept'), 'paid')
  assert.equal(petakanStatusMidtrans('capture', 'challenge'), 'pending')
  assert.equal(petakanStatusMidtrans('expire'), 'expired')
  assert.equal(petakanStatusMidtrans('deny'), 'failed')
  assert.equal(petakanStatusMidtrans('cancel'), 'failed')
  assert.equal(petakanStatusMidtrans('failure'), 'failed')
  assert.equal(tentukanStatusBaru('paid', 'failed'), 'paid')
  assert.equal(tentukanStatusBaru('expired', 'pending'), 'expired')
  assert.equal(apakahNominalCocok('25000.00', 25000), true)
  assert.equal(apakahNominalCocok('25000.50', 25000), false)
  assert.equal(verifikasiSignatureMidtrans(payloadSettlement, ENV_SANDBOX), true)
  assert.deepEqual(Object.keys(sanitasiPayloadWebhook({ masked_card: '1234', order_id: 'X' })), ['order_id'])
})

// ============================================================================
// DON-14 & DON-15: Frontend Helper, Navigasi, Lazy Snap, & Zero Server Key Leakage
// ============================================================================
test('DON-14 & DON-15: Hash routing order_id, lazy Snap.js Sandbox, navigasi Navbar/Footer, & tanpa Server Key di frontend', () => {
  assert.equal(urlSnapScript(false), 'https://app.sandbox.midtrans.com/snap/snap.js')
  assert.equal(urlSnapScript(true), 'https://app.midtrans.com/snap/snap.js')
  assert.equal(formatRupiah(25000), 'Rp25.000')

  // Ekstraksi order_id dari route.query (sesudah #) maupun window.location.search (sebelum #)
  assert.equal(
    ekstrakOrderIdDariLokasi({ query: { order_id: 'WMU-DON-ABC123-DEF456' } }, { location: { search: '' } }),
    'WMU-DON-ABC123-DEF456',
  )
  assert.equal(
    ekstrakOrderIdDariLokasi({ query: {} }, { location: { search: '?order_id=WMU-DON-XYZ789-001122&status_code=200' } }),
    'WMU-DON-XYZ789-001122',
  )

  // index.html TIDAK boleh memuat snap.js secara statis (harus lazy-load di /donasi)
  const indexHtml = fs.readFileSync(path.join(AKAR, 'index.html'), 'utf8')
  assert.equal(indexHtml.includes('snap.js'), false, 'snap.js wajib lazy-load, bukan statis di index.html')

  // Navbar bebas menu Donasi/Dukung, sedangkan Beranda & Footer menyediakan akses proporsional ke /donasi
  const navbar = fs.readFileSync(path.join(AKAR, 'src/components/Navbar.vue'), 'utf8')
  const footer = fs.readFileSync(path.join(AKAR, 'src/components/Footer.vue'), 'utf8')
  const home = fs.readFileSync(path.join(AKAR, 'src/pages/HomePage.vue'), 'utf8')
  const routerSrc = fs.readFileSync(path.join(AKAR, 'src/router/index.js'), 'utf8')
  assert.equal(navbar.includes('/donasi'), false, 'Navbar tidak boleh menampilkan menu khusus Donasi/Dukung')
  assert.ok(routerSrc.includes("path: '/donasi'"), 'Route /donasi harus tetap aktif')
  assert.ok(
    home.includes('Dukung Pengembangan WarisMu') && home.includes('to="/donasi"') && home.includes('Dukung WarisMu'),
    'HomePage wajib memuat section Dukung Pengembangan WarisMu dengan tombol menuju /donasi',
  )
  assert.ok(
    footer.includes('to="/donasi"') && footer.includes('Dukung Pengembangan WarisMu'),
    'Footer wajib memuat tautan Dukung Pengembangan WarisMu menuju /donasi',
  )
  assert.equal((footer.match(/to="\/donasi"/g) || []).length, 1, 'Footer tidak boleh memiliki tautan /donasi ganda')

  // DON-16: FloatingDonateButton tampil pada halaman yang diizinkan dan sembunyi pada Chat, Detail Panduan, & Donasi
  assert.equal(bolehTampilFloatingDonasi({ path: '/', name: 'home', meta: {} }), true)
  assert.equal(bolehTampilFloatingDonasi({ path: '/kalkulator', name: 'kalkulator', meta: {} }), true)
  assert.equal(bolehTampilFloatingDonasi({ path: '/panduan', name: 'panduan', meta: {} }), true)
  assert.equal(bolehTampilFloatingDonasi({ path: '/tentang', name: 'tentang', meta: {} }), true)
  assert.equal(bolehTampilFloatingDonasi({ path: '/kontak', name: 'kontak', meta: {} }), true)
  assert.equal(bolehTampilFloatingDonasi({ path: '/chat', name: 'chat', meta: { tanpaTombolDonasi: true } }), false)
  assert.equal(bolehTampilFloatingDonasi({ path: '/chat/sesi-123', name: 'chat-session', meta: {} }), false)
  assert.equal(
    bolehTampilFloatingDonasi({
      path: '/panduan/1',
      name: 'panduan-detail',
      meta: { tanpaTombolDonasi: true },
    }),
    false,
  )
  assert.equal(
    bolehTampilFloatingDonasi({
      path: '/nested/child',
      name: 'nested',
      meta: {},
      matched: [{ meta: { tanpaTombolDonasi: true } }, { meta: {} }],
    }),
    false,
  )
  assert.equal(bolehTampilFloatingDonasi({ path: '/donasi', name: 'donasi', meta: { tanpaTombolDonasi: true } }), false)

  const appVue = fs.readFileSync(path.join(AKAR, 'src/App.vue'), 'utf8')
  const floatingVue = fs.readFileSync(path.join(AKAR, 'src/components/FloatingDonateButton.vue'), 'utf8')
  assert.ok(appVue.includes('FloatingDonateButton') && appVue.includes('bolehTampilFloatingDonasi'))
  assert.ok(floatingVue.includes('to="/donasi"') && floatingVue.includes('Dukung WarisMu'))

  // Pastikan MIDTRANS_SERVER_KEY tidak pernah direferensikan di seluruh folder src/
  function cekFolderSrc(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const penuh = path.join(dir, ent.name)
      if (ent.isDirectory()) cekFolderSrc(penuh)
      else if (ent.isFile() && /\.(js|vue|ts|css)$/.test(ent.name)) {
        const isi = fs.readFileSync(penuh, 'utf8')
        assert.equal(isi.includes('MIDTRANS_SERVER_KEY'), false, `Server Key tidak boleh direferensikan di ${penuh}`)
        assert.equal(isi.includes('SB-Mid-server-'), false, `Nilai Server Key tidak boleh ada di ${penuh}`)
      }
    }
  }
  cekFolderSrc(path.join(AKAR, 'src'))
})

// ============================================================================
// DON-17: Migrasi Checkout Utama ke Hosted Snap Redirect (redirectUrl)
// ============================================================================
test('DON-17: Checkout memakai Hosted Snap Redirect (redirectUrl), tanpa window.snap.pay(), aman tanpa redirectUrl, & tahan gagal/klik ganda', async () => {
  const donasiVue = fs.readFileSync(path.join(AKAR, 'src/pages/DonasiPage.vue'), 'utf8')

  // 1. DonasiPage.vue tidak lagi memakai embedded popup snap.pay() atau muatSnapScript()
  assert.equal(donasiVue.includes('snap.pay('), false, 'DonasiPage.vue tidak boleh lagi memanggil snap.pay()')
  assert.equal(donasiVue.includes('muatSnapScript'), false, 'DonasiPage.vue tidak boleh lagi memuat embedded Snap script')
  assert.equal(donasiVue.includes('checkout Sandbox'), false, 'Pesan error tidak boleh menyebut checkout Sandbox')
  assert.ok(
    donasiVue.includes('arahkanKeCheckoutMidtrans') && donasiVue.includes('res.data.redirectUrl'),
    'DonasiPage.vue wajib mengarahkan checkout menggunakan redirectUrl resmi dari backend',
  )
  assert.ok(
    donasiVue.includes('if (sedangMemproses.value) return'),
    'DonasiPage.vue wajib mencegah klik berulang saat transaksi sedang diproses',
  )

  // 2. Validasi URL Hosted Snap Redirect resmi Midtrans ketat sesuai mode aktif (Sandbox vs Production)
  let tujuanNavigasi = ''
  const navMock = (u) => {
    tujuanNavigasi = u
  }

  const rSandbox = arahkanKeCheckoutMidtrans(
    'https://app.sandbox.midtrans.com/snap/v4/redirection/abc-123',
    { navigasiFn: navMock, isProduction: false },
  )
  assert.equal(rSandbox.ok, true)
  assert.equal(tujuanNavigasi, 'https://app.sandbox.midtrans.com/snap/v4/redirection/abc-123')

  // Mode Sandbox WAJIB menolak host Production (app.midtrans.com)
  const rSandboxRejectProd = arahkanKeCheckoutMidtrans(
    'https://app.midtrans.com/snap/v4/redirection/xyz-789',
    { navigasiFn: navMock, isProduction: false },
  )
  assert.equal(rSandboxRejectProd.ok, false)

  const rProd = arahkanKeCheckoutMidtrans(
    'https://app.midtrans.com/snap/v4/redirection/xyz-789',
    { navigasiFn: navMock, isProduction: true },
  )
  assert.equal(rProd.ok, true)
  assert.equal(tujuanNavigasi, 'https://app.midtrans.com/snap/v4/redirection/xyz-789')

  // Mode Production WAJIB menolak host Sandbox (app.sandbox.midtrans.com)
  const rProdRejectSandbox = arahkanKeCheckoutMidtrans(
    'https://app.sandbox.midtrans.com/snap/v4/redirection/abc-123',
    { navigasiFn: navMock, isProduction: true },
  )
  assert.equal(rProdRejectSandbox.ok, false)

  // 3. Respons tanpa redirectUrl atau URL tidak tepercaya ditolak dengan aman tanpa navigasi
  let dipanggilSaatInvalid = false
  const navInvalid = () => {
    dipanggilSaatInvalid = true
  }
  for (const buruk of ['', null, undefined, 'https://evil.example/pay', 'javascript:alert(1)', 'http://app.sandbox.midtrans.com/snap/v4/redirection/a']) {
    assert.equal(validasiUrlRedirectMidtrans(buruk), '')
    const res = arahkanKeCheckoutMidtrans(buruk, { navigasiFn: navInvalid })
    assert.equal(res.ok, false)
    assert.ok(res.error.includes('Tautan halaman pembayaran tidak tersedia'))
  }
  assert.equal(dipanggilSaatInvalid, false)

  // 4. Kegagalan pembuatan transaksi di backend mengembalikan error aman & menandai record failed
  const db = buatDbDonasiMock()
  const handlerGagal = buatHandlerDonasi({
    queryFn: db.queryFn,
    transaksiFn: db.transaksiFn,
    buatSnapFn: async () => ({
      ok: false,
      code: 'MIDTRANS_SNAP_ERROR',
      httpStatus: 502,
      error: 'Gagal membuat sesi pembayaran di Midtrans. Silakan coba beberapa saat lagi.',
    }),
    cekRateLimitFn: rlLolos,
    penggunaFn: () => null,
    env: ENV_SANDBOX,
  })
  const rFail = await panggilApi(
    handlerGagal,
    { url: '/api/donasi/create', body: { amount: 10000, idempotencyKey: 'don_fail_test_01' } },
    'create',
  )
  assert.equal(rFail.status, 502)
  assert.equal(rFail.data.code, 'MIDTRANS_SNAP_ERROR')
  assert.ok(rFail.data.error.includes('Gagal membuat sesi pembayaran'))
})

// ============================================================================
// DON-18: Tagline Sukarela & Tampilan Konfirmasi Pembayaran Berhasil yang Bersih
// ============================================================================
test('DON-18: Halaman /donasi memakai tagline baru dan kartu status menampilkan konfirmasi bersih tanpa teks teknis berulang', () => {
  const donasiVue = fs.readFileSync(path.join(AKAR, 'src/pages/DonasiPage.vue'), 'utf8')
  const statusVue = fs.readFileSync(path.join(AKAR, 'src/components/DonasiStatusCard.vue'), 'utf8')

  assert.ok(
    donasiVue.includes(
      'Dukungan Anda Membantu WarisMu Terus Berkembang · Sepenuhnya Sukarela · Fitur Utama Tetap Gratis',
    ),
  )
  assert.equal(donasiVue.includes('100% Sukarela · Tanpa login wajib'), false)
  assert.equal(donasiVue.includes('data-testid="donasi-sandbox-notice"'), false)
  assert.equal(donasiVue.includes('Mode Simulasi Pembayaran (Midtrans Sandbox)'), false)
  assert.equal(donasiVue.includes('Keamanan Pembayaran'), false)
  assert.equal(donasiVue.includes('Diproses melalui Midtrans Snap'), false)
  assert.ok(donasiVue.includes(':mode-simulasi="modeSimulasiSandbox"'))

  // Kartu status pembayaran berhasil bersih & profesional
  assert.ok(statusVue.includes('Pembayaran Berhasil Diverifikasi'))
  assert.ok(
    statusVue.includes(
      'Terima kasih atas dukungan Anda untuk WarisMu. Transaksi telah berhasil diverifikasi oleh sistem kami.',
    ),
  )
  assert.ok(statusVue.includes('fa-circle-check'))
  assert.equal(statusVue.includes('SIMULASI TERVERIFIKASI'), false)
  assert.equal(statusVue.includes('data-testid="status-sandbox-note"'), false)
  assert.equal(statusVue.includes('Mode Simulasi Midtrans Sandbox'), false)
  assert.equal(statusVue.includes('catatan server backend WarisMu'), false)
  assert.equal(statusVue.includes('notifikasi webhook resmi'), false)
  assert.equal(statusVue.includes('fa-shield-halved'), false)
  assert.equal(statusVue.includes('Tidak ada uang sungguhan yang berpindah'), false)

  // Status transaksi lain dan detail transaksi tetap terjaga
  assert.ok(statusVue.includes('MENUNGGU PEMBAYARAN'))
  assert.ok(statusVue.includes('KEDALUWARSA'))
  assert.ok(statusVue.includes('GAGAL / DIBATALKAN'))
  assert.ok(statusVue.includes('transaksi.orderId'))
  assert.ok(statusVue.includes('formatRupiah(transaksi.amount)'))
})
