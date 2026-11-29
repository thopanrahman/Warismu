// POST /api/auth/register — Mendelegasikan ke router terpadu api/auth/[action].js
import handlerUtama from './[action].js'

export default async function handler(req, res) {
  return handlerUtama(req, res, 'register')
}
