"""Read Anki preset settings, copy compatible fields and apply them in study."""
from datetime import datetime, timedelta
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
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
    for style in ('modern', 'legacy'):
        page = browser.new_page(viewport={'width': 390, 'height': 820}, has_touch=True)
        page.goto(sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/')
        page.locator('#file').set_input_files(ROOT / 'test/fixtures' / f'options-{style}.apkg')
        start_from_library(page)
        card = page.frame_locator('#card').locator('body')
        expect(card).to_have_text('複数ステップの問題')
        scope = page.locator('#scope')
        choose_study_option(page, scope, label='元設定の検証')
        click_study_tool(page, '演習設定')
        original = page.locator('#anki-preset')
        original.get_by_text('Ankiの元設定').click()
        expect(original).to_contain_text('3分、30分')
        expect(original).to_contain_text('0枚')
        copy = original.get_by_role('button', name='対応する値を入力欄に反映')
        copy.click()
        expect(page.locator('#interval-again')).to_have_value('3m 30m')
        expect(page.locator('#interval-good')).to_have_value('4')
        expect(page.locator('#interval-relearn')).to_have_value('10')
        expect(page.locator('#limit-new')).to_have_value('123')
        expect(page.locator('#limit-review')).to_have_value('9999')
        expect(original.get_by_text('2.5秒', exact=True)).to_be_visible()
        expect(page.locator('#show-answer-timer')).to_be_checked()
        expect(page.locator('#stop-timer-on-answer')).to_be_checked()
        expect(page.locator('#maximum-answer-seconds')).to_have_value('2')
        expect(page.locator('#seconds-to-show-question')).to_have_value('3')
        page.locator('#options').get_by_role('button', name='閉じる').click()

        choose_study_option(page, scope, label='元設定の検証::直前演習')
        expect(card).to_have_text('一段階の問題')
        page.get_by_role('button', name='答えを表示').click()
        expect(page.locator('[data-grade="again"] small')).to_have_text('30分後')
        click_study_tool(page, '演習設定')
        original.get_by_text('Ankiの元設定').click()
        expect(original.get_by_text('17枚', exact=True)).to_be_visible()
        copy.click()
        expect(page.locator('#interval-again')).to_have_value('60')
        expect(page.locator('#interval-good')).to_have_value('6')
        expect(page.locator('#interval-relearn')).to_have_value('60')
        page.locator('#interval-relearn').fill('12m')
        expect(page.locator('#limit-new')).to_have_value('17')
        expect(page.locator('#limit-review')).to_have_value('8000')
        expect(original).to_contain_text('2秒後にリマインダー')
        expect(original.locator('#anki-timer-note')).to_contain_text('解答の自動表示を無効')
        expect(page.locator('#maximum-answer-seconds')).to_have_value('60')
        expect(page.locator('#seconds-to-show-question')).to_have_value('0')
        page.get_by_role('button', name='設定を保存').click()
        expect(page.locator('#options')).to_be_hidden()
        page.reload()
        expect(card).to_have_text('一段階の問題')
        page.get_by_role('button', name='答えを表示').click()
        expect(page.locator('[data-grade="again"] small')).to_have_text('1時間後')
        expect(page.locator('[data-grade="good"] small')).to_have_text('6日後')
        expect(page.locator('[data-grade="easy"] small')).to_have_text('8日後')
        page.locator('#file').set_input_files(ROOT / 'test/fixtures' / f'options-{style}.apkg')
        expect(page.locator('[data-grade="again"]')).to_be_hidden()
        expect(card).to_have_text('一段階の問題')
        page.get_by_role('button', name='答えを表示').click()
        expect(page.locator('[data-grade="good"] small')).to_have_text('6日後')
        expect(page.locator('[data-grade="again"] small')).to_have_text('1時間後')
        page.locator('[data-grade="good"]').click()
        expect(page.locator('#status')).to_have_text('いま出題できるカードはありません。')
        page.clock.set_fixed_time(datetime.now() + timedelta(days=7))
        page.reload()
        expect(card).to_have_text('一段階の問題')
        page.get_by_role('button', name='答えを表示').click()
        expect(page.locator('[data-grade="again"] small')).to_have_text('12分後')
        page.locator('[data-grade="again"]').click()
        expect(page.locator('#counts [data-kind="retry"]')).to_have_attribute('aria-current', 'true')
        saved_attempt = page.evaluate("""() => new Promise((resolve, reject) => {
          const open = indexedDB.open('apkg-simulator-next-v1');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const connection = open.result;
            const transaction = connection.transaction(['settings', 'progress']);
            transaction.onerror = () => reject(transaction.error);
            const active = transaction.objectStore('settings').get('active');
            active.onsuccess = () => {
              const attempt = transaction.objectStore('progress').get(active.result);
              attempt.onsuccess = () => resolve(Object.values(attempt.result.answers)[0]);
            };
            transaction.oncomplete = () => connection.close();
          };
        })""")
        assert saved_attempt['relearning'] and saved_attempt['due'] - saved_attempt['answered'] == 12 * 60_000
        page.reload()
        page.get_by_role('button', name='答えを表示').click()
        expect(page.locator('[data-grade="again"] small')).to_have_text('12分後')
        click_study_tool(page, '演習設定')
        page.locator('#interval-again').fill('4.5h')
        page.locator('#interval-good').fill('4d')
        page.locator('#options-name').fill('未保存の名前')
        page.get_by_role('button', name='間隔を保存', exact=True).click()
        expect(page.locator('#interval-again')).to_have_value('270')
        expect(page.locator('#unit-again')).to_have_value('minute')
        expect(page.locator('#interval-relearn')).to_have_value('12')
        expect(page.locator('#options-name')).to_have_value('未保存の名前')
        page.locator('#options').get_by_role('button', name='閉じる').click()

        # A parent session still uses this subdeck's options for the current card.
        page.get_by_role('button', name='1つ戻す').click()
        choose_study_option(page, scope, label='元設定の検証')
        page.get_by_role('button', name='カードを探す', exact=True).click()
        search = page.locator('#card-query')
        search.fill('"一段階の問題"')
        search.press('Enter')
        page.get_by_role('button', name='検索結果を演習', exact=True).click()
        expect(card).to_have_text('一段階の問題')
        page.get_by_role('button', name='答えを表示').click()
        expect(page.locator('[data-grade="again"] small')).to_have_text('12分後')
        expect(page.locator('[data-grade="good"] small')).to_have_text('4日後')
        page.locator('[data-grade="again"]').click()
        expect(page.locator('#counts [data-kind="retry"]')).to_have_attribute('aria-current', 'true')
        current_due = page.evaluate("""() => new Promise(resolve => {
          const open = indexedDB.open('apkg-simulator-next-v1');
          open.onsuccess = () => {
            const db = open.result;
            const records = db.transaction('reviewHistory').objectStore('reviewHistory').getAll();
            records.onsuccess = () => { resolve(records.result.at(-1)); db.close(); };
          };
        })""")
        assert current_due['due'] - current_due['answered'] == 12 * 60_000
        choose_study_option(page, scope, label='元設定の検証::直前演習')
        click_study_tool(page, '演習設定')
        expect(page.locator('#limit-new')).to_have_value('17')
        assert page.locator('#options-name').input_value() != '未保存の名前'
        print(f'{engine}: {style} Anki preset and saved limits; quick save preserved relearning and did not save the draft name.')
        page.locator('#close-options').click()
        choose_study_option(page, scope, label='元設定の検証')
        click_study_tool(page, '演習設定')
        original.get_by_text('Ankiの元設定').click()
        copy.click()
        page.get_by_role('button', name='設定を保存').click()
        expect(page.locator('#options')).to_be_hidden()
        page.reload()
        expect(card).to_have_text('複数ステップの問題')
        expect(page.locator('#answer-timer')).to_be_visible()
        expect(page.locator('#grades')).to_be_visible(timeout=5000)
        expect(card).to_contain_text('検証用の解答')
        page.locator('[data-grade="good"]').click()
        saved_review = page.evaluate("""() => new Promise(resolve => {
          const open = indexedDB.open('apkg-simulator-next-v1');
          open.onsuccess = () => {
            const db = open.result;
            const records = db.transaction('reviewHistory').objectStore('reviewHistory').getAll();
            records.onsuccess = () => { resolve(records.result.at(-1)); db.close(); };
          };
        })""")
        assert saved_review['answerMs'] == 2000
        print(f'{engine}: {style} Anki timer was restored and opened the answer automatically, with a two-second cap in history.')
        page.close()
    browser.close()
