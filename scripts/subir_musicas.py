#!/usr/bin/env python3
"""
Sobe para a rádio as músicas enviadas pelo link de músicas
(envio/public/musicas.html) e coloca na playlist de louvores.

Fluxo, para cada música: baixa do Vercel Blob -> lê título/artista das tags
(sem tag, usa o nome do arquivo "Artista - Título") -> MP3 é só copiado, os
outros formatos viram MP3 192k -> sobe pro AzuraCast em musicas/louvores/.
No fim, vincula todas à playlist. Nada sai da playlist: música só entra.

Música que já está na biblioteca (mesmo artista e título) não sobe de novo:
só garante que ela está na playlist. Numeral de cópia no fim do título
("Eu Confio Em Ti 2" havendo "Eu Confio Em Ti") também conta como a mesma
música. A página já avisa e exclui antes do envio; aqui é a rede de segurança.

Variáveis de ambiente:
- MUSICAS          : JSON [{"url": "...", "nome": "arquivo original.mp3",
                     "artista": "nome digitado na página"}, ...]
- ENVIADO_POR      : quem enviou (só pro log)
- ARTISTA          : alternativa ao artista de cada item de MUSICAS
                     (obrigatório de um jeito ou de outro)
- PLAYLIST_MUSICAS : nome da playlist (padrão: Louvores 24h)
- AZURACAST_API_KEY, AZURACAST_BASE_URL, AZURACAST_STATION
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import unicodedata
from urllib.parse import urlparse

import publicar_programa as pp

MUSIC_DIR = "musicas/louvores"
DEFAULT_PLAYLIST = "Louvores 24h"
MAX_MUSICAS = 50
MAX_NOME = 200
MAX_SLUG = 120
TRACK_NUMBER_RE = re.compile(r"^\s*\d{1,3}\s*[-._)]\s*")


# ---------------------------------------------------------------- funções puras

def is_music_blob_url(url):
    parsed = urlparse(url or "")
    return pp.is_blob_url(url) and parsed.path.startswith("/musicas/")


def parse_items(raw):
    """Valida o input MUSICAS. @returns lista de {"url", "nome"}"""
    try:
        parsed = json.loads(raw or "")
    except json.JSONDecodeError as exc:
        raise ValueError("MUSICAS não é JSON válido") from exc
    if not isinstance(parsed, list) or not parsed:
        raise ValueError("MUSICAS precisa ser uma lista com pelo menos uma música")
    if len(parsed) > MAX_MUSICAS:
        raise ValueError(f"No máximo {MAX_MUSICAS} músicas por envio")
    items = []
    for item in parsed:
        if not isinstance(item, dict):
            raise ValueError("Item inválido em MUSICAS")
        url = str(item.get("url") or "")
        nome = str(item.get("nome") or "").strip()[:MAX_NOME]
        if not is_music_blob_url(url) or not nome:
            raise ValueError(f"Item inválido em MUSICAS: {nome or url}")
        artista = str(item.get("artista") or "").strip()[:100]
        items.append({"url": url, "nome": nome, "artista": artista})
    return items


def tags_from_filename(nome):
    """"01 - Aline Barros - Ressuscita-me.mp3" -> ("Ressuscita-me", "Aline Barros")."""
    base = os.path.splitext(os.path.basename(nome))[0]
    base = TRACK_NUMBER_RE.sub("", base).replace("_", " ").strip()
    if " - " in base:
        artist, title = base.split(" - ", 1)
        return title.strip(), artist.strip()
    return base, ""


def choose_tags(file_tags, nome, artista_lote=""):
    """Tag do arquivo vale mais; o que faltar vem do nome do arquivo.
    Artista digitado na página sobrescreve o do arquivo pra todo o lote."""
    name_title, name_artist = tags_from_filename(nome)
    title = (file_tags.get("title") or "").strip() or name_title
    artist = (artista_lote or "").strip() or (file_tags.get("artist") or "").strip() or name_artist
    return title, artist


def normalize_text(text):
    """Minúsculas, sem acento, sem pontuação, espaços únicos."""
    decomposed = unicodedata.normalize("NFKD", str(text or ""))
    plain = "".join(c for c in decomposed if not unicodedata.combining(c)).lower()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", plain)).strip()


# Numeral de cópia no fim do título: "Eu Confio Em Ti 2", "... - 02",
# "... (2)", "...Ti2". Só conta se o título sem o numeral tiver pelo menos
# duas palavras ("Salmo 68" não vira "Salmo").
NUMERAL_FINAL_RE = re.compile(r"^(.*?[a-z])\s*(?:-\s*|\(\s*)?(\d{1,2})\)?$")


def title_parts(title):
    full = normalize_text(title)
    match = NUMERAL_FINAL_RE.match(full)
    if match and len(match.group(1).strip().split()) >= 2 and int(match.group(2)) >= 1:
        return full, match.group(1).strip(), True
    return full, full, False


def is_same_song(title_a, artist_a, title_b, artist_b):
    """Mesma música? Artista igual (desconhecido de um lado: vale o título)
    e título igual, contando numeral final como cópia quando existe a
    versão sem numeral ou com outro numeral."""
    norm_a, norm_b = normalize_text(artist_a), normalize_text(artist_b)
    if norm_a and norm_b and norm_a != norm_b:
        return False
    full_a, base_a, numeral_a = title_parts(title_a)
    full_b, base_b, numeral_b = title_parts(title_b)
    if not full_a or not full_b:
        return False
    if full_a == full_b:
        return True
    return base_a == base_b and (numeral_a or numeral_b)


def find_existing(title, artist, files):
    """Arquivo da biblioteca que já é essa música, ou None."""
    for media in files:
        if not media:
            continue
        if is_same_song(title, artist, media.get("title"), media.get("artist")):
            return media
    return None


def target_filename(title, artist):
    slug = pp.slugify(f"{artist} {title}" if artist else title)[:MAX_SLUG].strip("-")
    return f"{slug or 'musica'}.mp3"


def lower_keys(tags):
    return {str(k).lower(): v for k, v in (tags or {}).items()}


# ---------------------------------------------------------------- áudio

def read_tags(path):
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format_tags=title,artist:stream_tags=title,artist",
         "-of", "json", path],
        check=True, capture_output=True, text=True,
    )
    data = json.loads(out.stdout or "{}")
    stream_tags = next((lower_keys(s.get("tags")) for s in data.get("streams", []) if s.get("tags")), {})
    return {**stream_tags, **lower_keys(data.get("format", {}).get("tags"))}


# ---------------------------------------------------------------- AzuraCast

def files_by_path(base_url, api_key, station):
    files = pp.api_request("GET", base_url, api_key, f"/station/{station}/files", timeout=180)
    return {f.get("path"): f for f in files}


def link_to_playlist(base_url, api_key, station, media, playlist_id, tags=None):
    current = [p["id"] for p in media.get("playlists", [])]
    body = {"playlists": current if playlist_id in current else [*current, playlist_id]}
    if tags:
        body.update({"title": tags[0], "artist": tags[1]})
    pp.api_request("PUT", base_url, api_key, f"/station/{station}/file/{media['id']}", json=body)


def prepare(item, tmp, index, artista_lote=""):
    """Baixa e converte. @returns (caminho do mp3, (título, artista))"""
    src = os.path.join(tmp, f"src-{index}")
    mp3 = os.path.join(tmp, f"musica-{index}.mp3")
    pp.download_url(item["url"], src)
    tags = choose_tags(read_tags(src), item["nome"], artista_lote)
    if not tags[0]:
        raise ValueError("sem título")
    pp.prepare_as_is(src, mp3, *tags)
    os.remove(src)
    return mp3, tags


def upload_all(items, base_url, api_key, station, existing, artista_lote=""):
    """Sobe o que ainda não está na biblioteca.
    @returns (enviadas: [(path, tags)], repetidas: [(path, tags)], falhas: [nome])"""
    enviadas, repetidas, falhas = [], [], []
    with tempfile.TemporaryDirectory() as tmp:
        for index, item in enumerate(items):
            try:
                mp3, tags = prepare(item, tmp, index, item.get('artista') or artista_lote)
                filename = target_filename(*tags)
                path = f"{MUSIC_DIR}/{filename}"
                ja = find_existing(tags[0], tags[1], existing.values())
                if ja or path in existing:
                    print(f"Já existia: {tags[1]} - {tags[0]}")
                    repetidas.append(((ja or {}).get("path") or path, tags))
                    continue
                pp.upload_in_chunks(base_url, api_key, station, MUSIC_DIR, filename, mp3)
                # duas iguais no mesmo envio: a 2ª vira repetida
                existing[path] = {"path": path, "title": tags[0], "artist": tags[1]}
                os.remove(mp3)
                print(f"Subiu: {tags[1]} - {tags[0]} ({path})")
                enviadas.append((path, tags))
            except Exception as exc:  # uma música ruim não derruba as outras
                print(f"ERRO em '{item['nome']}': {type(exc).__name__}: {exc}")
                falhas.append(item["nome"])
    return enviadas, repetidas, falhas


def main():
    items = parse_items(os.environ.get("MUSICAS"))
    playlist_name = (os.environ.get("PLAYLIST_MUSICAS") or "").strip() or DEFAULT_PLAYLIST
    print(f"{len(items)} música(s) de {os.environ.get('ENVIADO_POR') or '?'} -> {playlist_name}")
    base_url = pp._env("AZURACAST_BASE_URL").rstrip("/")
    api_key = pp._env("AZURACAST_API_KEY")
    station = pp._env("AZURACAST_STATION")

    playlists = pp.api_request("GET", base_url, api_key, f"/station/{station}/playlists")
    [playlist_id] = pp.find_playlist_ids(playlists, [playlist_name])

    artista_lote = (os.environ.get("ARTISTA") or "").strip()[:100]
    if not artista_lote and not all(item.get("artista") for item in items):
        raise ValueError("Nome do artista é obrigatório (campo da página de envio)")
    existing = files_by_path(base_url, api_key, station)
    enviadas, repetidas, falhas = upload_all(
        items, base_url, api_key, station, dict(existing), artista_lote)

    library = files_by_path(base_url, api_key, station)
    for path, tags in enviadas + repetidas:
        media = library.get(path)
        if not media:
            print(f"ERRO: '{path}' não apareceu no AzuraCast")
            falhas.append(path)
            continue
        link_to_playlist(base_url, api_key, station, media, playlist_id, tags if (path, tags) in enviadas else None)

    print(f"Resumo: {len(enviadas)} nova(s), {len(repetidas)} já existia(m), {len(falhas)} com erro.")
    if falhas:
        print("Com erro: " + "; ".join(falhas))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
