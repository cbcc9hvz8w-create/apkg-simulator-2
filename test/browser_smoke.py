"""Exercise the built browser entry point with Anki-generated APKG files."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


engine = sys.argv[1]
options = {"executable_path": "/usr/bin/chromium", "args": ["--no-sandbox"]} if engine == "chromium" else {}
with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as playwright:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(playwright, engine).launch(**options)
    page = browser.new_context(viewport={'width': 1180, 'height': 820}).new_page()
    page.on('pageerror', lambda error: print(error, flush=True))
    page.goto(f'http://127.0.0.1:{server.server_port}/')
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
    card = page.frame_locator('#card').locator('body')
    expect(card).to_contain_text('検証問題 1')
    expect(card).not_to_contain_text('検証解答')
    stale = page.context.new_page()
    stale.goto(f'http://127.0.0.1:{server.server_port}/')
    expect(stale.frame_locator('#card').locator('body')).to_contain_text('検証問題 1')
    stale.get_by_role('button', name='答えを表示').click()
    page.get_by_role('button', name='答えを表示').click()
    expect(card).to_contain_text('検証解答')
    page.locator('[data-grade="again"]').click()
    expect(card).to_contain_text('検証問題 2')
    stale.locator('[data-grade="easy"]').click()
    expect(stale.get_by_role('status')).to_contain_text('別の画面で演習が進みました')
    stale.close()
    page.reload()
    expect(card).to_contain_text('検証問題 2')

    for expected in ('検証問題 3', '検証問題 1'):
        page.get_by_role('button', name='答えを表示').click()
        page.locator('[data-grade="good"]').click()
        expect(card).to_contain_text(expected)
    page.get_by_role('button', name='答えを表示').click()
    page.locator('[data-grade="good"]').click()
    expect(page.get_by_role('status')).to_have_text('いま出題できるカードはありません。')

    page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern-media.apkg')
    expect(page.locator('#title')).to_have_text('modern-media.apkg')
    expect(page.locator('#card')).to_be_visible()
    expect(card.get_by_text('同梱CSS')).to_have_css('color', 'rgb(24, 81, 163)')
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/legacy.apkg')
    image = card.get_by_role('img', name='Synthetic test image')
    expect(image).to_be_visible()
    assert image.evaluate('(image) => image.naturalWidth') > 0
    page.get_by_role('button', name='答えを表示').click()
    page.locator('[data-grade="good"]').click()
    expect(card).to_contain_text('A [...] and second omission')
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
    expect(page.get_by_role('status')).to_have_text('いま出題できるカードはありません。')
    print(f'{engine}: official APKG import, answer, grading, early retry, resume, and re-import passed.')
    browser.close()
