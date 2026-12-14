// Gera o token pro navegador enviar o arquivo direto pro Vercel Blob
// (sem passar pelo limite de 4,5 MB das funções). Só com código válido:
// programas/ pede código de locutor; musicas/ pede código de música.
import { handleUpload } from '@vercel/blob/client';
import {
  findLocutorByCode, isAllowedUploadPath, json,
  ALLOWED_CONTENT_TYPES, MAX_UPLOAD_BYTES,
} from './_locutores.js';
import {
  findMusicUser, isMusicUploadPath, loadMusicCodes,
  MUSIC_CONTENT_TYPES, MAX_MUSIC_BYTES,
} from './_musicas.js';
import { loadLocutorMap } from './_store.js';

function readCodigo(clientPayload) {
  try {
    return JSON.parse(clientPayload || '{}').codigo;
  } catch {
    return ''; // payload inválido cai na checagem de código
  }
}

/** Regras do upload conforme a pasta de destino. Lança erro se não puder. */
async function uploadRules(pathname, codigo) {
  if (isMusicUploadPath(pathname)) {
    if (!findMusicUser(loadMusicCodes(), codigo)) throw new Error('Código inválido');
    return { allowedContentTypes: MUSIC_CONTENT_TYPES, maximumSizeInBytes: MAX_MUSIC_BYTES };
  }
  if (!isAllowedUploadPath(pathname)) throw new Error('Caminho inválido');
  if (!findLocutorByCode(await loadLocutorMap(), codigo)) throw new Error('Código inválido');
  return { allowedContentTypes: ALLOWED_CONTENT_TYPES, maximumSizeInBytes: MAX_UPLOAD_BYTES };
}

export async function POST(request) {
  const body = await request.json().catch(() => null);
  if (!body) return json(400, { error: 'Requisição inválida' });

  try {
    const result = await handleUpload({
      request,
      body,
      onBeforeGenerateToken: async (pathname, clientPayload) => ({
        ...(await uploadRules(pathname, readCodigo(clientPayload))),
        addRandomSuffix: true,
      }),
    });
    return json(200, result);
  } catch (err) {
    return json(400, { error: err.message || 'Falha ao preparar envio' });
  }
}
