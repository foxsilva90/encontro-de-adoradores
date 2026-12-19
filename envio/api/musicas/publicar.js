// Depois dos uploads, dispara o workflow que sobe as músicas pro AzuraCast
// e coloca na playlist de louvores. Variáveis: CODIGOS_MUSICAS,
// GITHUB_DISPATCH_TOKEN, GITHUB_REPO
import { json } from '../_locutores.js';
import { findMusicUser, loadMusicCodes, parseArtista, parseMusicItems } from '../_musicas.js';

const WORKFLOW_FILE = 'subir-musicas.yml';
const WORKFLOW_REF = 'main';

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const nome = findMusicUser(loadMusicCodes(), body.codigo);
  if (!nome) return json(401, { error: 'Código não encontrado.' });
  const parsed = parseMusicItems(body.musicas);
  if (parsed.error) return json(400, { error: parsed.error });
  const artista = parseArtista(body.artista);
  if (artista.error) return json(400, { error: artista.error });

  const repo = process.env.GITHUB_REPO;
  const token = process.env.GITHUB_DISPATCH_TOKEN;
  if (!repo || !token) {
    console.error('GITHUB_REPO/GITHUB_DISPATCH_TOKEN não configurados');
    return json(503, { error: 'Serviço não configurado.' });
  }

  const resp = await fetch(
    `https://api.github.com/repos/${repo}/actions/workflows/${WORKFLOW_FILE}/dispatches`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ref: WORKFLOW_REF,
        inputs: {
          // Artista vai dentro da lista: o workflow atual só aceita musicas/enviado_por.
          musicas: JSON.stringify(parsed.musicas.map((m) => ({ ...m, artista: artista.artista }))),
          enviado_por: nome,
        },
      }),
    },
  );
  if (!resp.ok) {
    console.error('GitHub recusou o disparo:', resp.status, await resp.text().catch(() => ''));
    return json(502, { error: 'Os arquivos chegaram, mas não consegui iniciar a publicação. Tente de novo.' });
  }
  return json(200, { ok: true, total: parsed.musicas.length });
}
