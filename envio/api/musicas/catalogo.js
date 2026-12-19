// Catálogo atual da playlist de louvores, pra página avisar antes do envio
// quais músicas já estão cadastradas na rádio. A chave do AzuraCast fica só
// aqui no servidor (variáveis AZURACAST_BASE_URL, AZURACAST_API_KEY e
// AZURACAST_STATION do projeto envio-programas); pro navegador vão só
// título e artista. Sem as variáveis, responde indisponível e a página
// segue sem a conferência (o workflow continua barrando duplicada).
import { json } from '../_locutores.js';
import { findMusicUser, loadMusicCodes } from '../_musicas.js';

const PLAYLIST_NAME = 'Louvores 24h';
const CACHE_MS = 5 * 60 * 1000;
let cache = { at: 0, musicas: null };

const normalize = (text) => String(text || '').normalize('NFKD')
  .replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

async function azuraCast(path) {
  const { AZURACAST_BASE_URL: base, AZURACAST_API_KEY: key, AZURACAST_STATION: station } = process.env;
  if (!base || !key || !station) return null;
  const resp = await fetch(`${base.replace(/\/$/, '')}/api/station/${station}${path}`, {
    headers: { 'X-API-Key': key },
    signal: AbortSignal.timeout(20000),
  });
  if (!resp.ok) throw new Error(`AzuraCast respondeu ${resp.status}`);
  return resp.json();
}

async function loadCatalog() {
  if (cache.musicas && Date.now() - cache.at < CACHE_MS) return cache.musicas;
  const [playlists, files] = await Promise.all([
    azuraCast('/playlists'),
    azuraCast('/files'),
  ]);
  if (!playlists || !files) return null;
  const playlist = (Array.isArray(playlists) ? playlists : [])
    .find((p) => normalize(p.name) === normalize(PLAYLIST_NAME));
  const musicas = (Array.isArray(files) ? files : [])
    .filter((f) => f && (f.title || f.artist))
    .filter((f) => !playlist
      || (Array.isArray(f.playlists) && f.playlists.some((p) => p.id === playlist.id)))
    .map((f) => ({ titulo: String(f.title || '').trim(), artista: String(f.artist || '').trim() }))
    .filter((f) => f.titulo);
  cache = { at: Date.now(), musicas };
  return musicas;
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  if (!findMusicUser(loadMusicCodes(), body.codigo)) {
    return json(401, { error: 'Código não encontrado.' });
  }
  try {
    const musicas = await loadCatalog();
    if (!musicas) {
      return json(503, { error: 'Conferência de duplicadas não configurada.', indisponivel: true });
    }
    return json(200, { musicas });
  } catch (err) {
    console.error('Falha ao ler catálogo do AzuraCast:', err.message);
    return json(502, { error: 'Não consegui conferir o catálogo agora.', indisponivel: true });
  }
}
