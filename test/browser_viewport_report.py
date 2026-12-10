"""Verify the page surface and the diagnostic after viewport changes."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from itertools import groupby
import json
from pathlib import Path
import sys
from threading import Thread

from PIL import Image
from playwright.sync_api import expect, sync_playwright

from browser_helpers import start_from_library

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
launch = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as playwright:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(playwright, engine).launch(**launch)
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    page = browser.new_page(viewport={'width': 1280, 'height': 960}, has_touch=True)
    page.goto(url)
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
    expect(page.locator('#library-current')).to_be_visible()
    start_from_library(page)
    expect(page.frame_locator('#card').locator('body')).to_contain_text('検証問題 1')
    page.get_by_role('button', name='答えを表示').tap()
    expect(page.frame_locator('#card').locator('body')).to_have_attribute('data-apkg-face', 'answer')
    page.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))))')
    page.locator('#study-home').tap()
    expect(page.locator('#library')).to_be_visible()
    for width in [1280, 960, 1280, 390]:
        page.set_viewport_size({'width': width, 'height': 960})
        shot = Image.open(BytesIO(page.screenshot())).convert('RGB')
        assert shot.size == (width, 960), shot.size
        for x in (0, width - 1):
            assert shot.getpixel((x, 800)) == (244, 245, 247), (width, x, shot.getpixel((x, 800)))
    page.locator('#library-settings').tap()
    page.get_by_role('button', name='表示診断', exact=True).tap()
    output = page.locator('#viewport-report-text')
    expect(output).to_be_visible()
    lines = [json.loads(line) for line in output.input_value().splitlines()]
    widths = [width for width, _ in groupby(line['window'][0] for line in lines)]
    assert widths[-3:] == [960, 1280, 390], lines
    assert lines[-1]['body'] == [390, 390], lines[-1]
    assert lines[-1]['card'] is None and lines[-1]['grades'] is None, lines[-1]
    answer = next(line for line in lines if line['card'] and line['card'].get('face') == 'answer')
    assert answer['card']['viewport'][0] == answer['card']['bounds'][2]
    assert answer['card']['scrollWidth'] == answer['card']['viewport'][0]
    assert answer['grades'] and abs(2 * answer['grades'][0] + answer['grades'][2] - answer['window'][0]) <= 1
    assert '検証問題' not in output.input_value()
    print(f'{engine}: library background reaches both edges after resize; report contains viewport metrics only.')
