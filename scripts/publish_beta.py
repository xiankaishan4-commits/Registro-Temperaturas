"""Publish the authorized cleaning Beta; never replace stable releases or signing material."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
import urllib.request

REPO = 'xiankaishan4-commits/Registro-Temperaturas'

def gh(*args):
    return subprocess.check_output(['gh', *args], text=True)

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def main():
    version = os.environ['APP_VERSION']
    code = os.environ['APP_VERSION_CODE']
    source = os.environ['GITHUB_SHA']
    assert os.environ['GITHUB_REPOSITORY'] == REPO
    assert os.environ['GITHUB_REF'] == 'refs/heads/feature/registro-limpieza-local'
    assert re.fullmatch(r'\d+\.\d+\.\d+-beta\.[1-9]\d*', version)
    assert re.fullmatch(r'\d+', code) and re.fullmatch(r'[0-9a-f]{40}', source)
    tag = 'v' + version
    name = 'Registro_Temperaturas_' + tag + '_Firmado.apk'
    apk = Path(os.environ['RUNNER_TEMP']) / name
    assert apk.is_file() and apk.stat().st_size > 0
    expected = sha(apk)
    latest_before = json.loads(gh('api', f'repos/{REPO}/releases/latest'))['id']
    releases = [r for page in json.loads(gh('api', '--paginate', '--slurp', f'repos/{REPO}/releases?per_page=100')) for r in page]
    existing = [r for r in releases if r['tag_name'] == tag]
    assert len(existing) <= 1
    # A published version is immutable: a rerun may verify it, but never replace it.
    if existing:
        release = existing[0]
        assert release['target_commitish'] == source and release['prerelease']
        assets = {a['name']: a for a in release['assets']}
        assert name in assets and assets[name]['digest'] == 'sha256:' + expected
        assert 'SHA256SUMS' in assets
    else:
        stable = [r for r in releases if not r['draft'] and not r['prerelease'] and re.fullmatch(r'v\d+\.\d+\.\d+', r['tag_name'])]
        assert all(tuple(map(int, r['tag_name'][1:].split('.'))) < tuple(map(int, version.split('-')[0].split('.'))) for r in stable), 'A newer release already exists'
        refs = json.loads(gh('api', f'repos/{REPO}/git/matching-refs/tags/{tag}'))
        exact = [r for r in refs if r['ref'] == 'refs/tags/' + tag]
        assert not exact or (len(exact) == 1 and exact[0]['object']['type'] == 'commit' and exact[0]['object']['sha'] == source)
        notes = f"""# Temperaturas {tag} · Canal Beta

Actualización opcional de Temperaturas para Android 10 o posterior. Reemplaza la aplicación instalada 1.7.0 al confirmar «Actualizar». El canal oficial sigue sin cambios. No actualiza la aplicación independiente Temperaturas BETA (beta-tiendas).

1. Guarda una copia ZIP completa fuera de la aplicación antes de instalar. No desinstales ni borres los datos. No es posible volver directamente a una versión con código inferior.
2. En 1.7.0 elige Ajustes → Beta → Buscar actualizaciones → Descargar APK. Abre el archivo y confirma «Actualizar». La tienda inicial usa los equipos, registros, fotos y datos de limpieza existentes. Comprueba el historial sin importar otra copia.
3. En esta versión podrás descargar las siguientes actualizaciones en Ajustes → Buscar actualizaciones → Descargar e instalar. Permite la instalación desde Temperaturas si Android lo solicita y confirma la actualización. Se comprueban archivo, paquete, versión y firma.
4. Identificador com.shanfoodsgroup.temperaturas, código {code}. Las tiendas y las fotos permanecen en el dispositivo.

- En Ajustes puedes añadir equipos sin un cupo fijo por tienda. Cada equipo mantiene sus propios límites. La capacidad práctica depende del teléfono y del espacio libre.
- A partir de 41 equipos, busca por nombre o ubicación en Ajustes. Las listas de equipos y los controles pendientes se muestran por páginas, sin ocultar el resto.
- Los avisos ya no se interrumpen al superar 1.000 equipos. Se admiten copias con más de 10.000 equipos, manteniendo las comprobaciones del archivo y de los registros.
- En Hoy, cada fila muestra una imagen, una indicación breve y la hora límite. Toca la imagen o el nombre para ver el método, el producto o anotar una incidencia. La casilla de la derecha guarda el trabajo. Activa «Solo pendientes» para ocultar lo terminado.
- Cada tarea de limpieza lleva una ilustración en Hoy, Periódicas, Historial y Plan. Las 31 tareas de la plantilla se reconocen automáticamente, también si ya estaban activadas.
- En Plan puedes elegir entre 36 imágenes al añadir o modificar una tarea. Se incluyen en el APK y funcionan sin conexión. Las fotos reales de limpieza se guardan por separado.
- Configura las empresas, las tiendas y el personal en Ajustes. En Limpieza → Plan puedes activar 31 tareas editables. Comprueba los productos, los turnos y las fechas con el plan vigente de tu tienda.
- Los controles se guardan al marcar la tarea. Admite fotos, incidencias, acciones correctivas y verificación diaria. Los avisos de limpieza son opcionales por tienda activa.
- Exportar permite seleccionar tienda, fechas, tipo de informe, fotos y destino. Las copias completas de BETA incluyen todas las tiendas.
- Firma SHA-256 CA948872880E588B54F63077AC25BDDCC13CE8C5126CBC38AF27DC26B30129CA.
- Commit {source} · [Compilación y pruebas](https://github.com/{REPO}/actions/runs/{os.environ['GITHUB_RUN_ID']}).

La cámara, las notificaciones y el envío a otras aplicaciones requieren una prueba en el teléfono de destino.
"""
        notes_file = apk.parent / 'release-notes.md'
        notes_file.write_text(notes, encoding='utf-8')
        sums = apk.parent / 'SHA256SUMS'
        sums.write_text(f'{expected}  {name}\n', encoding='utf-8')
        gh('release', 'create', tag, str(apk), str(sums), '--repo', REPO, '--target', source,
           '--title', 'Temperaturas · Canal Beta ' + tag, '--notes-file', str(notes_file), '--prerelease', '--latest=false', '--draft')
        # The list can briefly lag behind draft creation. Only repeat reads.
        for delay in (0, 2, 4, 8, 12, 16, 20):
            if delay:
                time.sleep(delay)
            pages = json.loads(gh('api', '--paginate', '--slurp', f'repos/{REPO}/releases?per_page=100'))
            matches = [r for page in pages for r in page if r['tag_name'] == tag]
            if not matches:
                continue
            release, = matches
            assert release['target_commitish'] == source and release['prerelease'] and release['draft']
            if {name, 'SHA256SUMS'}.issubset(a['name'] for a in release['assets']):
                break
        else:
            raise RuntimeError('No se pudo verificar el borrador y sus dos archivos. No se ha publicado.')
    # Download draft assets and compare bytes before publishing.
    with tempfile.TemporaryDirectory() as directory:
        gh('release', 'download', tag, '--repo', REPO, '--dir', directory)
        assert sha(Path(directory) / name) == expected
        assert (Path(directory) / 'SHA256SUMS').read_text() == f'{expected}  {name}\n'
    if release['draft']:
        gh('release', 'edit', tag, '--repo', REPO, '--draft=false', '--prerelease', '--latest=false')
    # No authentication: verify what phone users can actually download.
    with urllib.request.urlopen(f'https://api.github.com/repos/{REPO}/releases/tags/{tag}', timeout=30) as response:
        public = json.load(response)
    assert public['tag_name'] == tag and not public['draft'] and public['prerelease']
    url = f'https://github.com/{REPO}/releases/download/{tag}/{name}'
    assert any(a['browser_download_url'] == url and a['state'] == 'uploaded' and a['digest'] == 'sha256:' + expected for a in public['assets'])
    with urllib.request.urlopen(url, timeout=60) as response:
        assert hashlib.sha256(response.read()).hexdigest() == expected
    assert json.loads(gh('api', f'repos/{REPO}/releases/latest'))['id'] == latest_before, 'Stable latest Release changed'
    print('Public Beta Release:', public['html_url'])
    print('Verified public APK:', url)
    print('APK SHA-256:', expected)
    with open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf-8') as summary:
        summary.write(f"Version: {version} ({code})\n\nRelease: {public['html_url']}\n\nAPK: {url}\n\nSHA-256: `{expected}`\n")

if __name__ == '__main__':
    main()
