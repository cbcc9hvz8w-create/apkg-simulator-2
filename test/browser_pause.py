"""Check that pause preserves the current card, answer, and scroll position."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import re
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import start_from_library, click_study_tool

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as playwright:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(playwright, engine).launch(**options)
    context = browser.new_context(viewport={'width': 1180, 'height': 820}, has_touch=True)
    context.add_init_script('''(() => {
      let held = false;
      let nextPoll;
      Object.defineProperty(navigator, 'getGamepads', {value: () => {
        nextPoll?.();
        return [{index: 0, mapping: 'standard', axes: [0, 0],
          buttons: Array.from({length: 16}, (_, index) => ({pressed: held && index === 9, value: 0}))}];
      }});
      window.pressStart = async () => {
        for (const down of [true, false]) {
          held = down;
          await new Promise(resolve => { nextPoll = resolve; });
          nextPoll = undefined;
        }
      };
    })()''')
    page = context.new_page()
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    page.goto(url)
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/exam-layout.apkg')
    start_from_library(page)
    body = page.frame_locator('#card').locator('body')
    nav = page.locator('#study-nav')
    editor = page.locator('#card-browser')
    expect(body.get_by_text('国試の合成問題 1')).to_be_visible()
    nav.get_by_role('button', name='追加', exact=True).click()
    expect(editor.get_by_role('heading', name='カードを追加')).to_be_visible()
    editor.get_by_role('button', name='閉じる').click()
    nav.get_by_role('button', name='編集', exact=True).click()
    expect(editor.get_by_role('heading', name='カードを編集')).to_be_visible()
    expect(editor.get_by_role('textbox', name='Front')).to_have_value(re.compile('国試の合成問題 1'))
    editor.get_by_role('button', name='閉じる').click()

    page.get_by_role('button', name='答えを表示', exact=True).click()
    expect(body).to_have_attribute('data-apkg-face', 'answer')
    scroll_y = "document.querySelector('#card').contentWindow.scrollY"
    page.evaluate("document.querySelector('#card').contentWindow.scrollTo({top: 350, behavior: 'instant'})")
    page.wait_for_function(scroll_y + ' === 350')
    page.reload()
    expect(body.get_by_text('国試の合成問題 1')).to_be_visible()
    expect(body).to_have_attribute('data-apkg-face', 'answer')
    page.wait_for_function(scroll_y + ' === 350')
    expect(page.get_by_role('dialog', name='一時停止', exact=True)).to_be_hidden()

    pause = page.get_by_role('button', name='一時停止', exact=True)
    modal = page.get_by_role('dialog', name='一時停止', exact=True)
    pause.click()
    expect(modal).to_be_visible()
    page.keyboard.press('3')
    expect(body).to_have_attribute('data-apkg-face', 'answer')
    page.reload()
    expect(modal).to_be_visible()
    expect(body).to_have_attribute('data-apkg-face', 'answer')
    page.wait_for_function(scroll_y + ' === 350')
    page.evaluate('pressStart()')
    expect(modal).to_be_hidden()
    expect(body).to_have_attribute('data-apkg-face', 'answer')
    page.evaluate('pressStart()')
    expect(modal).to_be_visible()
    modal.get_by_role('button', name='保存してデッキ一覧へ').click()
    expect(page.locator('#library')).to_be_visible()
    page.close()

    fresh = context.new_page()
    fresh.goto(url)
    fresh.get_by_role('button', name='続きから演習', exact=True).click()
    body = fresh.frame_locator('#card').locator('body')
    expect(body).to_have_attribute('data-apkg-face', 'answer')
    fresh.wait_for_function(scroll_y + ' === 350')
    click_study_tool(fresh, '学習履歴')
    history = fresh.locator('#history-dialog')
    expect(history.locator('#history-total')).to_have_text('0回')
    history.get_by_role('button', name='閉じる').click()
    fresh.locator('[data-grade="good"]').click()
    expect(body.get_by_text('国試の合成問題 2')).to_be_visible()
    fresh.get_by_role('button', name='答えを表示', exact=True).click()
    expect(body).to_have_attribute('data-apkg-face', 'answer')
    another = context.new_page()
    another.goto(url)
    start_from_library(another)
    expect(another.frame_locator('#card').locator('body')).to_contain_text('国試の合成問題 2')
    another.get_by_role('button', name='答えを表示', exact=True).click()
    another.locator('[data-grade="good"]').click()
    expect(another.locator('#status')).to_have_text('いま出題できるカードはありません。')
    fresh.reload()
    expect(fresh.locator('#status')).to_have_text('いま出題できるカードはありません。')
    expect(fresh.locator('#card')).to_be_hidden()
    print(f'{engine}: direct add/edit, reload, modal pause, gamepad START, answer and scroll restoration, and a newer grade from another tab passed.')
    browser.close()
