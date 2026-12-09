// Pembaca SSE (Server-Sent Events) inkremental untuk /api/chat dan helper tampilan aman teks chat.

function parseBlokSse(blok) {
  let namaEvent = 'message'
  const barisData = []

  for (const baris of blok.split(/\r?\n/)) {
    if (!baris || baris.startsWith(':')) continue
    if (baris.startsWith('event:')) {
      namaEvent = baris.slice(6).trim() || 'message'
    } else if (baris.startsWith('data:')) {
      barisData.push(baris.slice(5).trimStart())
    }
  }

  if (!barisData.length) return null
  const mentah = barisData.join('\n')
  try {
    return { event: namaEvent, data: JSON.parse(mentah) }
  } catch {
    return { event: namaEvent, data: { teks: mentah } }
  }
}

// Membaca respons SSE chunk-by-chunk secara nyata dari response.body (ReadableStream).
export async function bacaStreamChat(response, handlers = {}) {
  const { onStatus, onHasil, onDelta, onDone, onError } = handlers
  const status = {
    selesai: false,
    error: null,
    jumlahDelta: 0,
  }

  const prosesBlok = (blok) => {
    const parsed = parseBlokSse(blok)
    if (!parsed) return
    const { event, data } = parsed
    if (event === 'status') {
      onStatus?.(data)
    } else if (event === 'hasil') {
      onHasil?.(data)
    } else if (event === 'delta') {
      status.jumlahDelta += 1
      onDelta?.(data)
    } else if (event === 'done') {
      status.selesai = true
      onDone?.(data)
    } else if (event === 'error') {
      status.error = data
      onError?.(data)
    }
  }

  if (!response?.body || typeof response.body.getReader !== 'function') {
    const seluruh = await response.text()
    for (const blok of seluruh.split(/\r?\n\r?\n/)) {
      if (blok.trim()) prosesBlok(blok)
    }
    return status
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let penyangga = ''

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      penyangga += decoder.decode(value, { stream: true })

      const potongan = penyangga.split(/\r?\n\r?\n/)
      penyangga = potongan.pop() ?? ''
      for (const blok of potongan) {
        if (blok.trim()) prosesBlok(blok)
      }
    }

    penyangga += decoder.decode()
    if (penyangga.trim()) {
      for (const blok of penyangga.split(/\r?\n\r?\n/)) {
        if (blok.trim()) prosesBlok(blok)
      }
    }
  } finally {
    try {
      reader.releaseLock()
    } catch {
      // abaikan bila reader sudah dilepas
    }
  }

  return status
}

// Memecah pola **teks tebal** menjadi segmen aman tanpa v-html (mencegah XSS).
export function pecahSegmenTeks(teks) {
  const isi = String(teks ?? '')
  if (!isi) return []
  const hasil = []
  const pola = /\*\*([^*\n]+)\*\*/g
  let terakhir = 0
  let cocok

  while ((cocok = pola.exec(isi)) !== null) {
    if (cocok.index > terakhir) {
      hasil.push({ teks: isi.slice(terakhir, cocok.index), tebal: false })
    }
    hasil.push({ teks: cocok[1], tebal: true })
    terakhir = pola.lastIndex
  }

  if (terakhir < isi.length) {
    hasil.push({ teks: isi.slice(terakhir), tebal: false })
  }
  return hasil
}
