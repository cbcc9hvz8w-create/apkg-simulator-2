"""Save a subdeck's options and study it together with sibling decks."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import start_from_library, click_study_tool, choose_study_option, show_daily_limit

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
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
    start_from_library(page)
    body = page.frame_locator('#card').locator('body')
    expect(body).to_contain_text('検証問題 1')
    pick = page.locator('#scope')
    child = pick.locator('option').filter(has_text='::B')
    choose_study_option(page, pick, child.get_attribute('value'))
    expect(body).to_contain_text('検証問題 2')
    page.get_by_role('button', name='カードを探す').click()
    page.get_by_role('button', name='カードを追加').click()
    page.get_by_role('textbox', name='問題', exact=True).fill('サブデッキの追加問題')
    page.get_by_role('textbox', name='解答', exact=True).fill('追加問題の解答')
    page.get_by_role('button', name='カードを保存').click()
    expect(page.locator('#deck-card-totals')).to_have_text('2 / 新規 2')

    click_study_tool(page, '演習設定')
    expect(page.locator('#options-deck')).to_contain_text('::B')
    page.locator('#interval-again').fill('60')
    page.locator('#interval-good').fill('2')
    show_daily_limit(page, 'new')
    page.get_by_role('textbox', name='新規カードの上限', exact=True).fill('1')
    page.get_by_role('button', name='設定を保存').click()
    expect(page.locator('#options')).to_be_hidden()
    page.reload()
    expect(body).to_contain_text('検証問題 2')
    click_study_tool(page, '演習設定')
    expect(page.locator('#interval-again')).to_have_value('60')
    expect(page.locator('#interval-good')).to_have_value('2')
    page.locator('#options').get_by_role('button', name='閉じる').click()

    choose_study_option(page, pick, '')
    expect(body).to_contain_text('検証問題 1')
    reveal = page.get_by_role('button', name='答えを表示')
    again = page.locator('[data-grade="again"]')
    good = page.locator('[data-grade="good"]')
    reveal.click()
    expect(again).to_contain_text('30分後')
    expect(good).to_contain_text('5日後')
    good.click()
    expect(body).to_contain_text('検証問題 2')
    reveal.click()
    expect(again).to_contain_text('1時間後')
    expect(good).to_contain_text('2日後')
    again.click()
    expect(body).to_contain_text('検証問題 3')
    reveal.click()
    expect(again).to_contain_text('30分後')
    good.click()
    expect(body).to_contain_text('検証問題 2')
    reveal.click()
    good.click()
    expect(page.locator('#status')).to_have_text('今日の上限に達しました。')
    attempts = page.evaluate('''() => new Promise((resolve, reject) => {
      const request = indexedDB.open('apkg-simulator-next-v1');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const history = db.transaction('reviewHistory').objectStore('reviewHistory').getAll();
        history.onsuccess = () => { resolve(history.result); db.close(); };
        history.onerror = () => { reject(history.error); db.close(); };
      };
    })''')
    missed, = [review for review in attempts if review['grade'] == 'again']
    assert missed['due'] - missed['answered'] == 3600000, missed

    choose_study_option(page, pick, child.get_attribute('value'))
    expect(page.locator('#deck-card-totals')).to_have_text('2 / 新規 1')
    click_study_tool(page, '演習設定')
    child_id = child.get_attribute('value')
    parent_name = child.inner_text().split('::')[0]
    rename = page.get_by_role('dialog', name='デッキ名を変更', exact=True)
    page.get_by_role('button', name='デッキ名を変更', exact=True).click()
    rename.get_by_role('textbox', name='新しい名前').fill('A')
    rename.get_by_role('button', name='名前を保存').click()
    expect(rename.get_by_role('status')).to_have_text('同じ階層にその名前のデッキがあります。')
    rename.get_by_role('textbox', name='新しい名前').fill('追試')
    rename.get_by_role('button', name='名前を保存').click()
    expect(rename).to_be_hidden()
    expect(page.locator('#options-deck')).to_have_text(f'{parent_name}::追試')
    expect(page.locator('#interval-again')).to_have_value('60')
    page.locator('#options').get_by_role('button', name='閉じる').click()
    choose_study_option(page, pick, label=parent_name)
    click_study_tool(page, '演習設定')
    page.get_by_role('button', name='デッキ名を変更', exact=True).click()
    rename.get_by_role('textbox', name='新しい名前').fill('直前対策')
    rename.get_by_role('button', name='名前を保存').click()
    expect(rename).to_be_hidden()
    expect(page.locator('#options-deck')).to_have_text('直前対策')
    page.locator('#options').get_by_role('button', name='閉じる').click()
    page.get_by_role('button', name='← 一覧', exact=True).click()
    page.reload()
    page.get_by_role('button', name='続きから演習').click()
    expect(pick.locator(f'option[value="{child_id}"]')).to_have_text('直前対策::追試')
    choose_study_option(page, pick, child_id)
    expect(page.locator('#deck-card-totals')).to_have_text('2 / 新規 1')
    click_study_tool(page, '演習設定')
    expect(page.locator('#interval-again')).to_have_value('60')
    expect(page.locator('#interval-good')).to_have_value('2')
    page.get_by_role('button', name='上のデッキの設定に戻す').click()
    expect(body).to_contain_text('サブデッキの追加問題')
    reveal.click()
    expect(again).to_contain_text('30分後')
    expect(good).to_contain_text('5日後')
    print(f'{engine}: subdeck options, parent/child renames, duplicate rejection and existing grades all worked.')
    browser.close()
