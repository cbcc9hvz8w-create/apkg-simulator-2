"""Check the old study gestures on the real card and the saved text size."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import math
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import start_from_library

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as playwright:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(playwright, engine).launch(**options)
    page = browser.new_page(viewport={'width': 1180, 'height': 820}, has_touch=True)
    page.goto(sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/')
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/exam-layout.apkg')
    start_from_library(page)
    body = page.frame_locator('#card').locator('body')
    expect(body).to_have_attribute('data-apkg-face', 'question')
    layer = page.locator('#card-tap-layer')
    expect(layer).to_be_visible()
    body.evaluate('''body => {
      for (let i = 0; i < 64; i++) {
        const line = body.ownerDocument.createElement('p');
        line.textContent = 'スクロール検証 ' + i;
        body.append(line);
      }
    }''')
    bounds = layer.bounding_box()
    x, y = bounds['x'] + 100, bounds['y'] + 240
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x, y - 145, steps=12)
    page.mouse.up()
    expect(body).to_have_attribute('data-apkg-face', 'question')
    page.wait_for_function("document.querySelector('#card').contentWindow.scrollY > 110")
    page.touchscreen.tap(x, y)
    expect(body).to_have_attribute('data-apkg-face', 'answer')
    expect(body.get_by_text('B 正答')).to_be_visible()

    text = body.locator('.correct_answer').last
    font_size = 'element => parseFloat(element.ownerDocument.defaultView.getComputedStyle(element).fontSize)'
    before = text.evaluate(font_size)
    larger = page.get_by_role('button', name='カードの文字を大きく', exact=True)
    smaller = page.get_by_role('button', name='カードの文字を小さく', exact=True)
    scale = page.locator('#card-text-scale output')
    larger.click()
    expect(scale).to_have_text('1.1')
    assert math.isclose(text.evaluate(font_size), before * 1.1, abs_tol=.05)
    smaller.click()
    expect(scale).to_have_text('1.0')
    assert math.isclose(text.evaluate(font_size), before, abs_tol=.05)
    larger.click()
    page.reload()
    expect(scale).to_have_text('1.1')
    expect(body).to_have_attribute('data-apkg-face', 'question')
    layer.press('Enter')
    expect(body).to_have_attribute('data-apkg-face', 'answer')
    expect(body.get_by_text('B 正答')).to_be_visible()
    page.wait_for_function('''expected => {
      const doc = document.querySelector('#card').contentDocument;
      const text = [...doc.querySelectorAll('.correct_answer')].at(-1);
      return text && Math.abs(parseFloat(doc.defaultView.getComputedStyle(text).fontSize) - expected) < 0.05;
    }''', arg=before * 1.1)
    page.locator('[data-grade="good"]').click()
    expect(body.get_by_text('国試の合成問題 2')).to_be_visible()
    print(f'{engine}: drag scrolled without revealing; touch and keyboard revealed; font size survived reload and grading.')
    browser.close()
