"""Skip cards without scoring, undo, bring them back, and exercise day rollover."""
from datetime import datetime
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from zoneinfo import ZoneInfo
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import start_from_library, click_study_tool, choose_study_option

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as playwright:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(playwright, engine).launch(**options)
    page = browser.new_page(viewport={'width': 1180, 'height': 820}, timezone_id='Asia/Tokyo', has_touch=True)
    page.clock.install(time=datetime(2026, 12, 10, 3, 57, tzinfo=ZoneInfo('Asia/Tokyo')))
    page.add_init_script('''(() => {
      let held = false;
      let nextPoll;
      Object.defineProperty(navigator, 'getGamepads', {value: () => {
        nextPoll?.();
        return [{ index: 0, mapping: 'standard', axes: [0, 0],
          buttons: Array.from({length: 16}, (_, index) => ({pressed: index === 8 && held, value: 0})),
        }];
      }});
      window.pressSelect = async () => {
        for (const down of [true, false]) {
          held = down;
          await new Promise(resolve => { nextPoll = resolve; });
          nextPoll = undefined;
        }
      };
    })()''')
    page.goto(sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/')
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
    start_from_library(page)
    body = page.frame_locator('#card').locator('body')
    status = page.locator('#status')
    hide = page.get_by_role('button', name='今日だけ非表示', exact=True)
    restore = page.get_by_role('button', name='非表示カードを表示', exact=True)
    undo = page.get_by_role('button', name='1つ戻す', exact=True)
    expect(body).to_contain_text('検証問題 1')
    hide.click()
    expect(body).to_contain_text('検証問題 2')
    expect(restore).to_have_text('非表示カードを表示（1枚）')
    page.reload()
    expect(body).to_contain_text('検証問題 2')
    undo.click()
    expect(body).to_contain_text('検証問題 1')
    expect(restore).to_be_hidden()

    page.evaluate('pressSelect()')
    expect(body).to_contain_text('検証問題 2')
    scope = page.locator('#scope')
    child = scope.locator('option').filter(has_text='::B')
    choose_study_option(page, scope, child.get_attribute('value'))
    expect(body).to_contain_text('検証問題 2')
    expect(restore).to_be_hidden()
    hide.click()
    expect(status).to_have_text('今日だけ非表示にしたカードを出し直せます。')
    restore.click()
    expect(body).to_contain_text('検証問題 2')
    choose_study_option(page, scope, '')
    expect(body).to_contain_text('検証問題 2')
    expect(restore).to_have_text('非表示カードを表示（1枚）')

    hide.click()
    expect(body).to_contain_text('検証問題 3')
    hide.click()
    expect(restore).to_have_text('非表示カードを表示（3枚）')
    click_study_tool(page, '学習履歴')
    history = page.locator('#history-dialog')
    expect(history.locator('#history-total')).to_have_text('0回')
    history.get_by_role('button', name='閉じる').click()
    page.evaluate('pressSelect()')
    expect(body).to_contain_text('検証問題 1')
    expect(restore).to_be_hidden()
    for i in range(1, 4):
        expect(body).to_contain_text(f'検証問題 {i}')
        hide.click()
    expect(restore).to_have_text('非表示カードを表示（3枚）')
    page.clock.fast_forward(181000)
    expect(body).to_contain_text('検証問題 1')
    expect(restore).to_be_hidden()
    expect(undo).to_be_hidden()
    print(f'{engine}: hide without a grade, undo, scoped restore, SELECT, and automatic 04:00 rollover passed.')
    browser.close()
