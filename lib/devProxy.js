// Helper pemetaan objek request HTTP Node/Vite untuk middleware API dev lokal (L-07).
// Memastikan `req.socket.remoteAddress` diteruskan ke handler API agar `ipDariPermintaan()`
// dapat membedakan IP koneksi nyata dari header X-Forwarded-For saat pengujian lokal.
export function buatRequestApiLokal(req, body = {}) {
  const remoteAddress =
    req?.socket?.remoteAddress ||
    req?.connection?.remoteAddress ||
    '127.0.0.1'

  return {
    method: req?.method || 'GET',
    url: req?.url || '/',
    headers: req?.headers || {},
    body,
    socket: { remoteAddress },
  }
}
