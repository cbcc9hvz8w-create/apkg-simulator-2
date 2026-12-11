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
    page.add_init_script("""Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async text => { window.copiedReport = text; } }
    });
    document.addEventListener('submit', event => {
      if (event.target.matches('#study-tools-dialog form[method="dialog"], #options form[method="dialog"]')) {
        event.preventDefault();
      }
    }, true)""")
    page.goto(url)
    filename = '国試検証用の長いデッキ名' * 8 + '.apkg'
    page.locator('#file').set_input_files({
        'name': filename, 'mimeType': 'application/zip', 'buffer': (ROOT / 'test/fixtures/modern.apkg').read_bytes(),
    })
    expect(page.locator('#library-current')).to_be_visible()
    start_from_library(page)
    expect(page.frame_locator('#card').locator('body')).to_contain_text('検証問題 1')
    page.get_by_role('button', name='答えを表示').tap()
    expect(page.frame_locator('#card').locator('body')).to_have_attribute('data-apkg-face', 'answer')
    page.locator('#study-tools').tap()
    tools = page.locator('#study-tools-dialog')
    tools.get_by_role('button', name='閉じる', exact=True).tap()
    expect(tools).to_be_hidden()
    page.locator('#study-tools').tap()
    tools.get_by_role('button', name='演習設定', exact=True).tap()
    expect(page.locator('#options')).to_be_visible()
    page.locator('#close-options').press('Enter')
    expect(page.locator('#options')).to_be_hidden()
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
    for width, columns in [(1280, 2), (390, 1)]:
        page.set_viewport_size({'width': width, 'height': 600})
        page.locator('#library-settings').tap()
        dialog = page.locator('#study-tools-dialog')
        expect(dialog.get_by_role('heading', name='対象のデッキ')).to_be_visible()
        expect(dialog.get_by_role('heading', name='デッキと演習')).to_be_visible()
        expect(dialog.get_by_role('heading', name='データの保存・移行')).to_be_visible()
        expect(dialog.get_by_role('heading', name='アプリと表示')).to_be_visible()
        expect(dialog.locator('#title')).to_have_text(filename)
        assert dialog.locator('.settings-grid').evaluate(
            "el => getComputedStyle(el).gridTemplateColumns.split(' ').length") == columns
        assert dialog.evaluate('el => el.scrollWidth === el.clientWidth')
        if width == 1280:
            dialog.get_by_role('button', name='演習設定', exact=True).tap()
            expect(page.locator('#options')).to_be_visible()
            page.locator('#close-options').tap()
            expect(page.locator('#options')).to_be_hidden()
    page.get_by_role('button', name='表示診断', exact=True).tap()
    copy = dialog.get_by_role('button', name='コピー', exact=True)
    expect(copy).to_be_in_viewport(ratio=1)
    output = page.locator('#viewport-report-text')
    expect(output).to_be_visible()
    lines = [json.loads(line) for line in output.input_value().splitlines()]
    widths = [width for width, _ in groupby(line['window'][0] for line in lines)]
    assert [960, 1280, 390] == widths[widths.index(960):][:3], lines
    assert lines[-1]['body'] == [390, 390], lines[-1]
    assert lines[-1]['card'] is None and lines[-1]['grades'] is None, lines[-1]
    assert all(line['version'].startswith('v') for line in lines)
    assert lines[-1]['settings'][2] <= 390 and lines[-1]['orientation'] == '縦向き', lines[-1]
    answer = next(line for line in lines if line['card'] and line['card'].get('face') == 'answer')
    assert answer['card']['viewport'][0] == answer['card']['bounds'][2]
    assert answer['card']['scrollWidth'] == answer['card']['viewport'][0]
    assert answer['grades'] and abs(2 * answer['grades'][0] + answer['grades'][2] - answer['window'][0]) <= 1
    assert '検証問題' not in output.input_value()
    assert filename not in output.input_value()
    copy.tap()
    expect(dialog.locator('#viewport-report-status')).to_have_text('画面サイズの記録をコピーしました。')
    assert page.evaluate('window.copiedReport') == output.input_value()
    dialog.get_by_role('button', name='閉じる', exact=True).tap()
    expect(dialog).to_be_hidden()

    page.set_viewport_size({'width': 960, 'height': 440})
    page.locator('#library-settings').tap()
    content = dialog.locator('.settings-content')
    expect(dialog).to_be_in_viewport(ratio=1)
    assert content.evaluate('el => el.scrollHeight > el.clientHeight && el.scrollTop === 0')
    close = dialog.get_by_role('button', name='閉じる', exact=True)
    close_position = close.bounding_box()
    box = content.bounding_box()
    x = round(box['x'] + box['width'] / 2)
    y = round(box['y'] + box['height'] - 45)
    if engine == 'chromium':
        session = page.context.new_cdp_session(page)
        session.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
        for step in range(1, 9):
            session.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y - step * 22}]})
        session.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    else:
        page.mouse.move(x, y)
        page.mouse.wheel(0, 260)
    page.wait_for_function("document.querySelector('.settings-content').scrollTop > 0")
    expect(close).to_be_in_viewport(ratio=1)
    assert close.bounding_box() == close_position
    page.get_by_role('button', name='表示診断', exact=True).tap()
    expect(copy).to_be_in_viewport(ratio=1)
    close.tap()
    expect(dialog).to_be_hidden()
    print(f'{engine}: viewport edges, settings scroll, fixed close button, and direct report copying passed.')
