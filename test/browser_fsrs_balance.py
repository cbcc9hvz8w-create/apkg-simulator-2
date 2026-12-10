"""Check displayed and saved FSRS load-balanced dates and device settings."""
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import subprocess
import sys

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / 'test/fixtures/fsrs-balance-modern.apkg'
REFERENCE = json.loads((FIXTURE.parent / 'anki-fsrs-balance.json').read_text())
engine = sys.argv[1]
launch = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}
server = subprocess.Popen(['node', str(ROOT / 'sync/local-preview.mjs')], cwd=ROOT, stdout=subprocess.PIPE,
                          text=True) if len(sys.argv) == 2 else None
url = server.stdout.readline().strip() if server else sys.argv[2]
jst = timezone(timedelta(hours=9))
now = datetime.fromtimestamp(REFERENCE['now'], jst)


def opened(browser):
    page = browser.new_page(viewport={'width': 780, 'height': 920}, timezone_id='Asia/Tokyo', has_touch=True)
    page.clock.set_fixed_time(now)
    page.goto(url)
    page.locator('#file').set_input_files(FIXTURE)
    expect(page.locator('#library-current')).to_be_visible()
    return page


def open_options(page):
    page.get_by_role('button', name='分散の演習のデッキオプション', exact=True).click()
    dialog = page.locator('#options')
    expect(dialog).to_be_visible()
    return dialog


def open_sync(page):
    page.locator('#library-settings').click()
    page.get_by_role('button', name='学習記録を同期', exact=True).click()
    return page.locator('#progress-sync-panel')


def close_sync(page):
    page.locator('#study-tools-dialog').get_by_role('button', name='閉じる', exact=True).click()


def sync(page, message):
    open_sync(page)
    expect(page.locator('#progress-sync-status')).to_have_text(message, timeout=20000)
    close_sync(page)


def start_and_reveal(page, expected):
    page.locator('#library button[data-scope]').filter(has_text='分散の演習').click()
    expect(page.frame_locator('#card').locator('body')).to_have_text('分散を調べる問題')
    page.locator('#reveal').click()
    for grade, interval in expected.items():
        expect(page.locator(f'[data-grade="{grade}"] small')).to_have_text(f'{interval}日後')


def save(dialog):
    dialog.get_by_role('button', name='設定を保存', exact=True).click()
    expect(dialog).to_be_hidden()


def attempts(page):
    return page.evaluate("""() => new Promise(resolve => {
      const open = indexedDB.open('apkg-simulator-next-v1');
      open.onsuccess = () => {
        const db = open.result;
        const read = db.transaction('progress').objectStore('progress').getAll();
        read.onsuccess = () => { resolve(read.result.flatMap(row => Object.values(row.answers ?? {}))); db.close(); };
      };
    })""")


try:
    with sync_playwright() as p:
        browser = getattr(p, engine).launch(**launch)
        sender, receiver = opened(browser), opened(browser)
        dialog = open_options(sender)
        dialog.locator('#options-fsrs').check()
        dialog.locator('#bury-review').check()
        dialog.locator('#anki-preset summary').click()
        expect(dialog.locator('#anki-preset')).to_contain_text('木曜 最小限')
        expect(dialog.locator('#options-fsrs-load-balance')).not_to_be_checked()
        save(dialog)
        start_and_reveal(sender, REFERENCE['unbalanced'])
        sender.get_by_role('button', name='← 一覧', exact=True).click()
        dialog = open_options(sender)
        dialog.locator('#options-fsrs-load-balance').check()
        save(dialog)
        sender.reload()
        start_and_reveal(sender, REFERENCE['balanced'])
        sender.locator('[data-grade="good"]').click()
        expect(sender.locator('#status')).to_have_text('いま出題できるカードはありません。')
        saved = attempts(sender)
        cutoff = now.replace(hour=4, minute=0, second=0, microsecond=0)
        if cutoff > now:
            cutoff -= timedelta(days=1)
        due = cutoff + timedelta(days=REFERENCE['balanced']['good'])
        assert len(saved) == 1 and saved[0]['due'] == int(due.timestamp() * 1000), saved
        sender.get_by_role('button', name='← 一覧', exact=True).click()

        panel = open_sync(sender)
        panel.get_by_role('button', name='新しい同期IDを作る', exact=True).click()
        expect(panel.locator('#progress-sync-status')).to_have_text('同期IDを保存しました。')
        key = panel.get_by_label('同期ID', exact=True).input_value()
        close_sync(sender)
        panel = open_sync(receiver)
        panel.get_by_label('同期ID', exact=True).fill(key)
        panel.get_by_role('button', name='同期IDを保存', exact=True).click()
        expect(panel.locator('#progress-sync-status')).to_have_text('同期IDを保存しました。')
        close_sync(receiver)
        sync(sender, 'この端末の学習記録を同期しました。')
        sync(receiver, '別の端末の学習記録を反映しました。')
        assert attempts(receiver) == saved
        expect(open_options(receiver).locator('#options-fsrs-load-balance')).to_be_checked()
        print(f'{engine}: Anki balanced and unbalanced intervals, stored date and device synchronization matched.')
        browser.close()
finally:
    if server:
        server.terminate()
