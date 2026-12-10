"""Replace a stored image, organize an unused file, and restore both without rewriting APKG."""
from functools import partial
from hashlib import sha256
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


def png(width, height):
    def chunk(kind, value):
        return struct.pack('!I', len(value)) + kind + value + struct.pack('!I', crc32(kind + value))

    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('!2I5B', width, height, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', compress((b'\x00' + b'\x20\xb0\x60' * width) * height)) + chunk(b'IEND', b''))


def open_manager(page):
    click_study_tool(page, '演習設定')
    page.locator('#open-media-manager').click()
    dialog = page.locator('#media-manager')
    expect(dialog.locator('[data-media-count="stored"]')).to_have_text('3')
    return dialog


def close_manager(page):
    page.locator('#back-from-media-manager').click()
    page.locator('#close-options').click()


def current_image_width(page, width=None):
    return page.wait_for_function("""expected => {
      const frame = document.querySelector('#card');
      const image = frame.contentDocument?.querySelector('img');
      if (frame.hidden || frame.hasAttribute('data-preparing') || !image?.naturalWidth) return false;
      return expected === null || expected === image.naturalWidth ? image.naturalWidth : false;
    }""", arg=width).json_value()


with TemporaryDirectory() as temp, ThreadingHTTPServer(
    ('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist'),
) as server, sync_playwright() as p:
    fixture = Path(temp) / 'media-edits.apkg'
    with ZipFile(ROOT / 'test/fixtures/legacy.apkg') as original, ZipFile(fixture, 'w') as result:
        for name in original.namelist():
            if name != 'media':
                result.writestr(name, original.read(name))
        manifest = json.loads(original.read('media'))
        result.writestr('2', png(4, 2))
        result.writestr('media', json.dumps({**manifest, '2': '未使用.png'}))
    replacement = Path(temp) / 'replacement.png'
    replacement.write_bytes(png(3, 2))
    original_hash = sha256(fixture.read_bytes()).digest()
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**launch)
    page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True)
    page.goto(sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/')
    page.locator('#file').set_input_files(fixture)
    start_from_library(page)
    original_width = current_image_width(page)
    assert original_width and original_width != 3

    dialog = open_manager(page)
    expect(dialog.locator('[data-media-count="unused"]')).to_have_text('1')
    with page.expect_file_chooser() as chooser:
        dialog.get_by_role('button', name='roundtrip.pngを置換', exact=True).click()
    chooser.value.set_files(replacement)
    expect(dialog.locator('#media-change-status')).to_have_text('「roundtrip.png」を置換しました。')
    dialog.get_by_role('button', name='roundtrip.pngを確認', exact=True).click()
    page.wait_for_function("document.querySelector('#media-manager-preview img')?.naturalWidth === 3")

    dialog.locator('#prepare-media-organize').click()
    dialog.locator('#cancel-media-organize').click()
    expect(dialog.locator('[data-media-count="unused"]')).to_have_text('1')
    dialog.locator('#prepare-media-organize').click()
    dialog.locator('#apply-media-organize').click()
    expect(dialog.locator('#media-change-status')).to_have_text('1件を整理しました。')
    expect(dialog.locator('#media-manager-list')).not_to_contain_text('未使用.png')
    expect(dialog.locator('#media-manager-list')).to_contain_text('roundtrip.wav')
    close_manager(page)
    current_image_width(page, 3)
    page.reload()
    current_image_width(page, 3)

    dialog = open_manager(page)
    expect(dialog.locator('[data-media-count="unused"]')).to_have_text('0')
    dialog.locator('#media-manager-scope').select_option('hidden')
    expect(dialog.locator('#media-manager-list li')).to_contain_text('未使用.png')
    dialog.get_by_role('button', name='未使用.pngを元の一覧に戻す', exact=True).click()
    expect(dialog.locator('[data-media-count="unused"]')).to_have_text('1')
    dialog.locator('#media-manager-scope').select_option('')
    dialog.get_by_role('button', name='roundtrip.pngを元の画像に戻す', exact=True).click()
    expect(dialog.locator('#media-change-status')).to_have_text('「roundtrip.png」を元に戻しました。')
    close_manager(page)
    current_image_width(page, original_width)
    page.reload()
    current_image_width(page, original_width)
    assert sha256(fixture.read_bytes()).digest() == original_hash
    print(f'{engine}: replacement bytes in study view, reload, hidden unused files, two distinct restores, and the original APKG verified.')
    browser.close()
