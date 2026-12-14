// Confere o código de quem sobe músicas e devolve o nome.
import { json } from '../_locutores.js';
import { findMusicUser, loadMusicCodes, MAX_MUSICAS_POR_ENVIO, MAX_MUSIC_BYTES } from '../_musicas.js';

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const nome = findMusicUser(loadMusicCodes(), body.codigo);
  if (!nome) return json(401, { error: 'Código não encontrado.' });
  return json(200, { nome, maxMusicas: MAX_MUSICAS_POR_ENVIO, maxBytes: MAX_MUSIC_BYTES });
}
