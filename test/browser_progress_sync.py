"""Synchronize two empty browser profiles using the same APKG and account."""
from pathlib import Path
from subprocess import PIPE, Popen
import sys

from playwright.sync_api import expect, sync_playwright
from browser_helpers import start_from_library

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
launch = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


def opened(browser, url, account):
    context = browser.new_context(viewport={'width': 1180, 'height': 820}, has_touch=True)
    if account:
        context.add_cookies([{'name': 'test-account', 'value': account, 'url': url}])
    page = context.new_page()
    page.goto(url)
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
    expect(page.locator('#library-current')).to_be_visible()
    return page


def sync(page, message):
    if not page.locator('#study-tools-dialog').is_visible():
        page.locator('#library-settings' if page.locator('#library').is_visible() else '#study-tools').click()
    page.get_by_role('button', name='学習記録を同期', exact=True).click()
    expect(page.locator('#progress-sync-status')).to_have_text(message)
    page.locator('#study-tools-dialog').get_by_role('button', name='閉じる', exact=True).click()


def grade(page, name, expected_question):
    face = page.frame_locator('#card').locator('body')
    expect(face).to_contain_text(expected_question)
    page.locator('#reveal').click()
    page.locator(f'[data-grade="{name}"]').click()
    expect(page.locator('#reveal')).to_be_visible()


command = ['node', str(ROOT / 'sync/local-preview.mjs'), *sys.argv[2:]]
with Popen(command, stdout=PIPE, text=True) as server:
    try:
        url = server.stdout.readline().strip()
        assert url.startswith('http://127.0.0.1:')
        with sync_playwright() as playwright:
            browser = getattr(playwright, engine).launch(**launch)
            first, second = [opened(browser, url, 'one') for _ in range(2)]
            other = opened(browser, url, 'two')
            guest = opened(browser, url, None)
            start_from_library(first)
            grade(first, 'good', '検証問題 1')
            sync(first, 'この端末の学習記録を同期しました。')
            sync(guest, '同じChatGPTアカウントでサインインしてください。')
            sync(other, '同期する変更はありません。')
            expect(other.locator('#library button[data-scope=""]')).to_contain_text('新規 3')

            sync(second, '別の端末の学習記録を反映しました。')
            expect(second.locator('#library button[data-scope=""]')).to_contain_text('新規 2')
            second.reload()
            start_from_library(second)
            grade(second, 'again', '検証問題 2')
            grade(first, 'good', '検証問題 2')
            sync(second, 'この端末の学習記録を同期しました。')
            sync(first, '両方の端末に別の変更があります。学習記録を上書きせず、同期を止めました。')

            first.locator('#study-tools').click()
            first.get_by_role('button', name='学習履歴', exact=True).click()
            history = first.locator('#history-list li')
            expect(history).to_have_count(2)
            expect(history.first).to_contain_text('正解')
            second.locator('#study-tools').click()
            second.get_by_role('button', name='学習履歴', exact=True).click()
            expect(second.locator('#history-list li').first).to_contain_text('不正解')
            print(f'{engine}: progress and review history synchronized; conflicts, unauthenticated visits and separate accounts were isolated.')
            browser.close()
    finally:
        server.terminate()
