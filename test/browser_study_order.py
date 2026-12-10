"""Check the actual card sequence with a subdeck order override."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import click_study_tool, choose_study_option, start_from_library

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**options)
    page = browser.new_page(viewport={'width': 1180, 'height': 820}, has_touch=True)
    # A reproducible shuffle makes a true order check possible.
    page.add_init_script("""(() => {
      const fill = crypto.getRandomValues.bind(crypto);
      crypto.getRandomValues = array => array instanceof Uint32Array && array.length === 1 ? (array[0] = 13, array) : fill(array);
    })()""")
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    page.goto(url)
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
    start_from_library(page)
    scope = page.locator('#scope')
    child = scope.locator('option').filter(has_text='::B')
    child_id = child.get_attribute('value')
    parent = child.inner_text().split('::')[0]
    choose_study_option(page, scope, child_id)
    edit = page.locator('#card-edit')
    for number in range(4, 7):
        page.locator('#study-add').click()
        edit.get_by_role('textbox', name='問題', exact=True).fill(f'検証問題 {number}')
        edit.get_by_role('textbox', name='解答', exact=True).fill(f'検証解答 {number}')
        edit.get_by_role('button', name='カードを保存', exact=True).click()
        expect(edit).to_be_hidden()

    click_study_tool(page, '演習設定')
    expect(page.locator('#order')).to_have_value('original')
    page.locator('#order').select_option('shuffle')
    page.get_by_role('button', name='設定を保存', exact=True).click()
    expect(page.locator('#options')).to_be_hidden()

    body = page.frame_locator('#card').locator('body')
    expect(body).to_contain_text('検証問題 6')
    choose_study_option(page, scope, label=parent)
    page.reload()
    expect(body).to_contain_text('検証問題 1')
    for index, number in enumerate([1, 6, 3, 5, 4, 2]):
        expect(body).to_contain_text(f'検証問題 {number}')
        page.locator('#reveal').click()
        page.locator('[data-grade="good"]').click()
        if index == 2:
            page.get_by_role('button', name='← 一覧', exact=True).click()
            page.get_by_role('button', name='続きから演習', exact=True).click()
    expect(page.locator('#status')).to_have_text('いま出題できるカードはありません。')

    choose_study_option(page, scope, child_id)
    click_study_tool(page, '演習設定')
    expect(page.locator('#order')).to_have_value('shuffle')
    page.locator('#order').select_option('original')
    page.get_by_role('button', name='設定を保存', exact=True).click()
    expect(page.locator('#options')).to_be_hidden()
    click_study_tool(page, '演習設定')
    page.once('dialog', lambda dialog: dialog.accept())
    page.get_by_role('button', name='全カードを新規に戻す').click()
    expect(body).to_contain_text('検証問題 2')
    for number in [2, 4, 5, 6]:
        expect(body).to_contain_text(f'検証問題 {number}')
        page.locator('#reveal').click()
        page.locator('[data-grade="good"]').click()
    expect(page.locator('#status')).to_have_text('いま出題できるカードはありません。')
    print(f'{engine}: a shuffled subdeck stayed shuffled under its parent after reopening; original order could be restored.')
    browser.close()
