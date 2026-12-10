"""Suspend and resume through normal study and card browser controls."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import click_study_tool, start_from_library

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
options = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**options)
    page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True)
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    page.goto(url)
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
    start_from_library(page)
    body = page.frame_locator('#card').locator('body')
    expect(body).to_contain_text('検証問題 1')
    page.locator('#reveal').click()
    page.locator('[data-grade="good"]').click()
    expect(body).to_contain_text('検証問題 2')
    click_study_tool(page, 'このカードを一時停止')
    expect(body).to_contain_text('検証問題 3')
    page.get_by_role('button', name='1つ戻す', exact=True).click()
    expect(body).to_contain_text('検証問題 2')
    click_study_tool(page, 'このカードを一時停止')
    expect(body).to_contain_text('検証問題 3')
    page.reload()
    expect(body).to_contain_text('検証問題 3')

    page.locator('#cards-button').click()
    dialog = page.locator('#card-browser')
    first = dialog.get_by_role('button', name='検証問題 1', exact=True)
    original_schedule = first.locator('.card-result-detail').all_text_contents()
    assert len(original_schedule) == 2 and all(value != '—' for value in original_schedule)
    dialog.get_by_role('button', name='カードを選択', exact=True).click()
    dialog.get_by_role('checkbox', name='検証問題 1を選択', exact=True).check()
    dialog.get_by_role('button', name='選んだカードを一時停止', exact=True).click()
    expect(first).to_contain_text('一時停止')
    assert first.locator('.card-result-detail').all_text_contents() == original_schedule

    query = dialog.locator('#card-query')
    query.fill('is:suspended')
    query.press('Enter')
    expect(dialog.locator('#card-matches')).to_have_text('2枚')
    for number in (1, 2):
        dialog.get_by_role('checkbox', name=f'検証問題 {number}を選択', exact=True).check()
    dialog.get_by_role('button', name='選んだカードを再開', exact=True).click()
    expect(dialog.locator('#card-matches')).to_have_text('0枚')
    query.fill('')
    query.press('Enter')
    expect(first).to_contain_text('復習')
    assert first.locator('.card-result-detail').all_text_contents() == original_schedule
    expect(dialog.get_by_role('button', name='検証問題 2', exact=True)).to_contain_text('新規')
    dialog.get_by_role('button', name='閉じる', exact=True).click()
    expect(body).to_contain_text('検証問題 3')
    click_study_tool(page, '学習履歴')
    expect(page.locator('#history-total')).to_have_text('1回')
    page.locator('#history-dialog').get_by_role('button', name='閉じる', exact=True).click()
    page.locator('#reveal').click()
    page.locator('[data-grade="good"]').click()
    expect(body).to_contain_text('検証問題 2')
    print(f'{engine}: suspend and undo, persisted suspension, search and resume, due dates and history preserved.')
    browser.close()
