"""Check packaged media discovery, referenced CSS assets, filtering, and image preview."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import struct
from tempfile import TemporaryDirectory
from threading import Thread
import sys
from zipfile import ZipFile
from zlib import compress, crc32

from playwright.sync_api import expect, sync_playwright
from browser_helpers import click_study_tool, start_from_library


ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
launch = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def create_fixture(path):
    def png_chunk(kind, payload):
        return struct.pack('!I', len(payload)) + kind + payload + struct.pack('!I', crc32(kind + payload))

    image = b'\x89PNG\r\n\x1a\n' + png_chunk(b'IHDR', struct.pack('!2I5B', 1, 1, 8, 2, 0, 0, 0))
    image += png_chunk(b'IDAT', compress(b'\x00\xff\x80\x40')) + png_chunk(b'IEND', b'')
    with ZipFile(ROOT / 'test/fixtures/modern-media.apkg') as original, ZipFile(path, 'w') as result:
        for name in original.namelist():
            if name not in ('media', '0'):
                result.writestr(name, original.read(name))
        result.writestr('0', '.example { background-image: url("装飾.png") }.missing { background: url(不足.png) }')
        result.writestr('1', image)
        result.writestr('2', image)
        result.writestr('media', json.dumps({'0': '_exam-colors.css', '1': '装飾.png', '2': '未使用.png'}))


with TemporaryDirectory() as temp, ThreadingHTTPServer(
    ('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist'),
) as server, sync_playwright() as p:
    fixture = Path(temp) / 'media-manager.apkg'
    create_fixture(fixture)
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**launch)
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    for width, height in [(1280, 960), (390, 820)]:
        page = browser.new_page(viewport={'width': width, 'height': height}, has_touch=True)
        page.goto(url)
        page.locator('#file').set_input_files(fixture)
        start_from_library(page)
        click_study_tool(page, '演習設定')
        options = page.locator('#options')
        options.locator('#interval-again').fill('123')
        page.locator('#open-media-manager').click()
        dialog = page.locator('#media-manager')
        expect(dialog).to_be_visible()
        for name, count in [('stored', 3), ('referenced', 3), ('missing', 1), ('unused', 1)]:
            expect(dialog.locator(f'[data-media-count="{name}"]')).to_have_text(str(count))
        search = dialog.locator('#media-manager-query')
        scope = dialog.locator('#media-manager-scope')
        search.fill('ＰＮＧ')
        expect(dialog.locator('#media-manager-list li')).to_have_count(3)
        scope.select_option('used')
        expect(dialog.locator('#media-manager-list li')).to_have_count(1)
        dialog.get_by_role('button', name='装飾.pngを確認').click()
        image = dialog.get_by_role('img', name='装飾.png')
        expect(image).to_be_visible()
        page.wait_for_function("document.querySelector('#media-manager-preview img')?.naturalWidth === 1")
        assert dialog.evaluate('el => el.scrollWidth === el.clientWidth')
        scope.select_option('unused')
        expect(dialog.locator('#media-manager-list li')).to_contain_text('未使用.png')
        scope.select_option('missing')
        expect(dialog.locator('#media-manager-list li')).to_contain_text('不足.png')
        expect(dialog.get_by_role('button', name='不足.pngを確認')).to_have_count(0)
        dialog.get_by_role('button', name='デッキオプションへ戻る').click()
        expect(dialog).to_be_hidden()
        expect(options.locator('#interval-again')).to_have_value('123')
        options.locator('#close-options').click()
        page.locator('#reveal').click()
        expect(page.locator('#grades')).to_be_visible()
        print(f'{engine}/{width}: APKG and CSS references, search, image preview, and return to unsaved options passed.')
        page.close()
    browser.close()
