// Helper murni frontend untuk pembersihan token dari URL (L-02) dan fetch JSON ber-timeout (L-01).
// Dipisahkan agar dapat diuji secara runtime di Node.js tanpa bergantung pada bundler Vue SFC.

export function buatLokasiTanpaToken(route) {
  const query = route?.query
  if (!query || !Object.prototype.hasOwnProperty.call(query, 'token')) {
    return null
  }
  const querySisa = { ...query }
  delete querySisa.token
  return {
    path: route.path || '/',
    query: querySisa,
  }
}

export function bersihkanTokenDariRoute(route, router) {
  const lokasi = buatLokasiTanpaToken(route)
  if (!lokasi || !router || typeof router.replace !== 'function') return false
  Promise.resolve(router.replace(lokasi)).catch(() => {})
  return true
}

export async function fetchJsonDenganTimeout(url, body, { timeoutMs = 10_000, credentials } = {}) {
  const kendali = new AbortController()
  const batas = setTimeout(() => kendali.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method: 'POST',
      ...(credentials ? { credentials } : {}),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
      signal: kendali.signal,
    })
    const data = await res.json().catch(() => ({}))
    return {
      ok: res.ok,
      status: res.status,
      data,
      isTimeout: false,
      isNetworkError: false,
    }
  } catch (err) {
    const isTimeout = err?.name === 'AbortError'
    return {
      ok: false,
      status: 0,
      data: {},
      isTimeout,
      isNetworkError: !isTimeout,
    }
  } finally {
    clearTimeout(batas)
  }
}
