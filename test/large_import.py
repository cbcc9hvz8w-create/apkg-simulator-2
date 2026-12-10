"""Generate and read a 381 MB APKG with one unused large media entry."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from time import monotonic
from zipfile import ZipFile
import json
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import start_from_library

ROOT = Path(__file__).resolve().parents[1]


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def large_archive(path):
    with ZipFile(ROOT / 'test/fixtures/legacy.apkg') as reference, ZipFile(path, 'x') as output:
        assets = json.loads(reference.read('media'))
        unused_id = str(max(map(int, assets), default=-1) + 1)
        for name in reference.namelist():
            if name != 'media':
                output.writestr(name, reference.read(name))
        assets[unused_id] = 'unused-test-media.bin'
        output.writestr('media', json.dumps(assets))
        one_million = bytes(1_000_000)
        with output.open(unused_id, 'w') as unused:
            for _ in range(381):
                unused.write(one_million)


engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}
with TemporaryDirectory() as tmp, ThreadingHTTPServer(
    ('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')
) as server, sync_playwright() as playwright:
    archive = Path(tmp) / 'large.apkg'
    large_archive(archive)
    archive_size = archive.stat().st_size
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(playwright, engine).launch(**options)
    page = browser.new_page(viewport={'width': 1194, 'height': 834})
    page.goto(f'http://127.0.0.1:{server.server_port}/')
    card = page.frame_locator('#card').locator('body')
    image = card.get_by_role('img', name='Synthetic test image')
    start = monotonic()
    page.locator('#file').set_input_files(archive)
    start_from_library(page)
    expect(image).to_have_js_property('naturalWidth', 1, timeout=90_000)
    elapsed = monotonic() - start
    archive.unlink()
    page.reload()
    expect(image).to_have_js_property('naturalWidth', 1, timeout=30_000)
    page.get_by_role('button', name='答えを表示').click()
    expect(card).to_contain_text('Round trip answer')
    page.locator('[data-grade="good"]').click()
    expect(card).to_contain_text('A [...] and second omission')
    print(f'{engine}: {archive_size:,d} bytes, first image in {elapsed:.2f}s, saved image and study survived file removal.')
    browser.close()
