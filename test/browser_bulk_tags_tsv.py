"""Check note-wide tag changes and TSV downloads in the card browser."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import start_from_library


ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
launch = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def search(page, query, count):
    field = page.locator('#card-query')
    field.fill(query)
    field.press('Enter')
    expect(page.locator('#card-matches')).to_have_text(f'{count}枚')


def select_card(page, card_id):
    select = page.locator('#select-study-cards')
    if select.text_content() == 'カードを選択':
        select.click()
    page.locator(f'#card-results input[value="{card_id}"]').check()


def export(page, size):
    with page.expect_download() as event:
        page.locator('#export-cards-tsv').click()
    download = event.value
    assert download.suggested_filename == 'new-order-cards.tsv'
    lines = download.path().read_text(encoding='utf-8-sig').splitlines()
    headers = lines[0].split('\t')
    assert headers[:6] == ['deck', 'noteId', 'cardId', 'noteType', 'cardType', 'tags'], headers
    assert {'field:Front', 'field:Back'} <= set(headers)
    result = [dict(zip(headers, line.split('\t'))) for line in lines[1:]]
    assert len(result) == size
    return result


with ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist')) as server, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(p, engine).launch(**launch)
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True, accept_downloads=True)
    page.goto(url)
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/new-order.apkg')
    start_from_library(page)
    page.locator('#cards-button').click()
    front, back = 1700000001000, 1700000001001
    select_card(page, front)
    page.locator('#add-card-tags').click()
    page.locator('#card-tags-input').fill('国試::確認 Bulk bulk')
    page.locator('#card-tags-input').press('Enter')
    expect(page.locator('#browser-study-status')).to_have_text('1件のノートのタグを追加しました。')
    page.locator('#select-study-cards').click()
    search(page, 'tag:国試', 2)
    rows = export(page, 2)
    assert {int(row['cardId']) for row in rows} == {front, back}
    assert all(row['tags'] == '国試::確認 Bulk' for row in rows)
    assert all(row['field:Front'] == '表 0' and row['field:Back'] == '裏 0' for row in rows)
    assert all(row['noteType'] and row['cardType'] for row in rows)
    select_card(page, back)
    assert int(export(page, 1)[0]['cardId']) == back

    page.reload()
    page.locator('#cards-button').click()
    search(page, 'tag:bulk', 2)
    select_card(page, back)
    page.locator('#remove-card-tags').click()
    page.locator('#card-tags-input').fill('bULK')
    page.locator('#apply-card-tags').click()
    expect(page.locator('#browser-study-status')).to_have_text('1件のノートのタグを削除しました。')
    expect(page.locator('#card-matches')).to_have_text('0枚')
    page.locator('#select-study-cards').click()
    search(page, 'tag:国試', 2)
    assert all(row['tags'] == '国試::確認' for row in export(page, 2))
    print(f'{engine}: tag changes follow both cards in a note and survive reload; TSV exports only selected or matching cards with names and fields.')
    browser.close()
