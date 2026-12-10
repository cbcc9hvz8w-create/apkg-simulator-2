"""Synchronize two empty browser profiles using the same APKG and a shared app-specific sync ID."""
from datetime import datetime, timedelta
import json
import os
from pathlib import Path
from subprocess import PIPE, Popen
import sys
from urllib.request import Request, urlopen

from playwright.sync_api import expect, sync_playwright
from browser_helpers import show_daily_limit, click_study_tool, start_from_library

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
launch = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


def opened(browser, url):
    context = browser.new_context(viewport={'width': 1180, 'height': 820}, has_touch=True)
    page = context.new_page()
    page.goto(url)
    page.locator('#file').set_input_files(ROOT / 'test/fixtures/modern.apkg')
    expect(page.locator('#library-current')).to_be_visible()
    return page


def open_sync_panel(page):
    page.locator('#library-settings' if page.locator('#library').is_visible() else '#study-tools').click()
    page.get_by_role('button', name='学習記録を同期', exact=True).click()


def configure_key(page, key=None):
    open_sync_panel(page)
    panel = page.locator('#progress-sync-panel')
    # Native password inputs have no implicit textbox role on some engines.
    field = panel.get_by_label('同期ID', exact=True)
    if key:
        field.fill(key)
        panel.get_by_role('button', name='同期IDを保存', exact=True).click()
    else:
        panel.get_by_role('button', name='新しい同期IDを作る', exact=True).click()
    expect(page.locator('#progress-sync-status')).to_have_text('同期IDを保存しました。')
    key = field.input_value()
    page.locator('#study-tools-dialog').get_by_role('button', name='閉じる', exact=True).click()
    return key


def sync(page, message):
    if not page.locator('#study-tools-dialog').is_visible():
        page.locator('#library-settings' if page.locator('#library').is_visible() else '#study-tools').click()
    page.get_by_role('button', name='学習記録を同期', exact=True).click()
    expect(page.locator('#progress-sync-status')).to_have_text(message)
    page.locator('#study-tools-dialog').get_by_role('button', name='閉じる', exact=True).click()


def enable_auto(page):
    open_sync_panel(page)
    expect(page.locator('#progress-sync-status')).to_have_text('同期する変更はありません。')
    page.get_by_role('checkbox', name='この端末で自動同期').check()
    page.locator('#study-tools-dialog').get_by_role('button', name='閉じる', exact=True).click()


def writes_state(url, action=None):
    path = url + 'test/sync-writes'
    request = Request(path + ('?' + action if action else ''), method='POST' if action else 'GET')
    with urlopen(request, timeout=2) as response:
        return json.load(response)


def await_writes(page, url, field, count):
    for _ in range(50):
        if writes_state(url)[field] >= count:
            return
        page.wait_for_timeout(100)
    status = page.locator('#progress-sync-status').text_content()
    raise AssertionError(f'Expected {count} {field} writes: {status}')


def grade(page, name, expected_question):
    face = page.frame_locator('#card').locator('body')
    expect(face).to_contain_text(expected_question)
    page.locator('#reveal').click()
    page.locator(f'[data-grade="{name}"]').click()
    expect(page.locator('#reveal')).to_be_visible()


def filter_card(page, text):
    page.locator('#cards-button').click()
    query = page.locator('#card-query')
    query.fill(f'"{text}"')
    query.press('Enter')
    page.get_by_role('button', name='検索結果を演習', exact=True).click()
    expect(page.frame_locator('#card').locator('body')).to_contain_text(text)


def set_options(page, minutes, upper_limit):
    start_from_library(page)
    click_study_tool(page, '演習設定')
    selector = page.locator('#options-preset-choice')
    if not selector.input_value().startswith('preset:'):
        page.get_by_role('button', name='複製', exact=True).click()
        expect(page.locator('#options-preset-status')).to_contain_text('複製しました')
    page.locator('#options-name').fill('端末間で共有する設定')
    page.locator('#interval-again').fill(str(minutes))
    page.locator('#interval-good').fill('3')
    page.locator('#new-review-mix').select_option('review-first')
    page.locator('#interday-mix').select_option('before')
    page.locator('#review-order').select_option('deck-then-due')
    show_daily_limit(page, 'new')
    page.locator('#limit-new').fill(str(upper_limit))
    show_daily_limit(page, 'new', 'today')
    page.locator('#limit-new-today').fill('2')
    page.locator('#apply-parent-limits').check()
    page.locator('#new-ignore-review-limit').uncheck()
    page.locator('#bury-new').check()
    page.get_by_role('button', name='設定を保存', exact=True).click()
    expect(page.locator('#options')).to_be_hidden()
    page.locator('#back-to-library').click()
    expect(page.locator('#library')).to_be_visible()


def expect_options(page, minutes, upper_limit):
    start_from_library(page)
    click_study_tool(page, '演習設定')
    assert page.locator('#options-preset-choice').input_value().startswith('preset:')
    expect(page.locator('#options-name')).to_have_value('端末間で共有する設定')
    expect(page.locator('#interval-again')).to_have_value(str(minutes))
    expect(page.locator('#interval-good')).to_have_value('3')
    expect(page.locator('#new-review-mix')).to_have_value('review-first')
    expect(page.locator('#interday-mix')).to_have_value('before')
    expect(page.locator('#review-order')).to_have_value('deck-then-due')
    expect(page.locator('#limit-new')).to_have_value(str(upper_limit))
    expect(page.locator('#limit-new-today')).to_have_value('2')
    expect(page.locator('#apply-parent-limits')).to_be_checked()
    expect(page.locator('#new-ignore-review-limit')).not_to_be_checked()
    expect(page.locator('#bury-new')).to_be_checked()
    page.locator('#options').get_by_role('button', name='閉じる').click()
    page.locator('#back-to-library').click()
    expect(page.locator('#library')).to_be_visible()


command = ['node', str(ROOT / 'sync/local-preview.mjs'), *sys.argv[2:]]
with Popen(command, stdout=PIPE, text=True, env={**os.environ, 'APKG_SYNC_TEST_GATE': '1'}) as server:
    try:
        url = server.stdout.readline().strip()
        assert url.startswith('http://127.0.0.1:')
        with sync_playwright() as playwright:
            browser = getattr(playwright, engine).launch(**launch)
            source, destination, first_link = [opened(browser, url) for _ in range(3)]
            shared_key = configure_key(source)
            configure_key(destination, shared_key)
            configure_key(first_link, shared_key)
            set_options(source, 90, 7)
            sync(source, 'この端末の学習記録を同期しました。')
            sync(destination, '別の端末の学習記録を反映しました。')
            sync(first_link, '別の端末の学習記録を反映しました。')
            for page in [source, destination, first_link]:
                page.locator('#file').set_input_files(ROOT / 'test/fixtures/mix-legacy.apkg')
                expect(page.locator('#library-current-package')).to_have_text('mix-legacy')
            source.locator('#library-current button[data-deck-options]').first.click()
            selector = source.locator('#options-preset-choice')
            selector.select_option(label='端末間で共有する設定')
            expect(source.locator('#interval-again')).to_have_value('90')
            source.locator('#options').get_by_role('button', name='閉じる', exact=True).click()
            sync(source, 'この端末の学習記録を同期しました。')
            sync(destination, '別の端末の学習記録を反映しました。')
            source.locator('#library-current button[data-deck-options]').first.click()
            source.locator('#interval-again').fill('150')
            source.get_by_role('button', name='設定を保存', exact=True).click()
            expect(source.locator('#options')).to_be_hidden()
            sync(source, 'この端末の学習記録を同期しました。')
            sync(destination, '別の端末の学習記録を反映しました。')
            destination.get_by_role('button', name='modernのデッキオプション', exact=True).click()
            expect(destination.locator('#interval-again')).to_have_value('150')
            sync(first_link, '共有プリセットに別の変更があります。先に、このプリセットをすでに同期したAPKGで同期してください。')
            first_link.get_by_role('button', name='modernのデッキオプション', exact=True).click()
            expect(first_link.locator('#interval-again')).to_have_value('90')
            print(f'{engine}: edits synchronize across two APKGs with shared history; a first sync cannot overwrite an existing preset.')
            source.close()
            destination.close()
            first_link.close()

            first, second, other, guest = [opened(browser, url) for _ in range(4)]
            key = configure_key(first)
            assert key.startswith('apkg-') and len(key) == 69
            configure_key(second, key)
            assert configure_key(other) != key
            start_from_library(first)
            grade(first, 'good', '検証問題 1')
            sync(first, 'この端末の学習記録を同期しました。')
            sync(guest, '同期IDを作るか、もう一方の端末で作った同期IDを保存してください。')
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
            left, right = [opened(browser, url) for _ in range(2)]
            shared = configure_key(left)
            configure_key(right, shared)
            enable_auto(right)
            # A foreground study card must not disappear when a remote copy is found.
            start_from_library(right)
            expect(right.frame_locator('#card').locator('body')).to_contain_text('検証問題 1')

            left.bring_to_front()
            enable_auto(left)
            start_from_library(left)
            # Synchronize deck settings independently of answering any cards.
            source, destination = [opened(browser, url) for _ in range(2)]
            option_key = configure_key(source)
            configure_key(destination, option_key)
            set_options(source, 120, 77)
            sync(source, 'この端末の学習記録を同期しました。')
            sync(destination, '別の端末の学習記録を反映しました。')
            destination.reload()
            expect_options(destination, 120, 77)
            set_options(source, 180, 33)
            set_options(destination, 90, 55)
            sync(source, 'この端末の学習記録を同期しました。')
            sync(destination, '両方の端末に別の変更があります。学習記録を上書きせず、同期を止めました。')
            expect_options(destination, 90, 55)
            print(f'{engine}: deck settings alone synchronized and concurrent edits were preserved.')
            source.close()
            destination.close()
            source, destination = [opened(browser, url) for _ in range(2)]
            edit_key = configure_key(source)
            configure_key(destination, edit_key)
            start_from_library(source)
            source.locator('#study-edit').click()
            source.locator('#card-fields textarea').first.fill('編集して同期する問題')
            source.get_by_role('button', name='カードを保存', exact=True).click()
            expect(source.frame_locator('#card').locator('body')).to_contain_text('編集して同期する問題')
            source.locator('#study-add').click()
            editor = source.locator('#card-edit')
            editor.get_by_role('textbox', name='問題', exact=True).fill('追加して同期する問題')
            editor.get_by_role('textbox', name='解答', exact=True).fill('追加して同期する解答')
            editor.get_by_role('button', name='カードを保存', exact=True).click()
            source.locator('#cards-button').click()
            query = source.locator('#card-query')
            query.fill('"追加して同期する問題"')
            query.press('Enter')
            source.get_by_role('button', name='検索結果を演習', exact=True).click()
            expect(source.frame_locator('#card').locator('body')).to_contain_text('追加して同期する問題')
            source.locator('#reveal').click()
            expect(source.frame_locator('#card').locator('body')).to_contain_text('追加して同期する解答')
            source.locator('[data-grade="good"]').click()
            expect(source.locator('#status')).to_have_text('検索結果にいま出題できるカードはありません。')
            sync(source, 'この端末の学習記録を同期しました。')
            sync(destination, '別の端末の学習記録を反映しました。')
            destination.reload()
            expect(destination.locator('#library button[data-scope=""]')).to_contain_text('4 / 新規 3')
            start_from_library(destination)
            expect(destination.frame_locator('#card').locator('body')).to_contain_text('編集して同期する問題')
            destination.locator('#cards-button').click()
            query = destination.locator('#card-query')
            query.fill('"追加して同期する問題" is:review')
            query.press('Enter')
            expect(destination.locator('#card-results button')).to_contain_text('追加して同期する問題')
            destination.locator('#card-browser').get_by_role('button', name='閉じる', exact=True).click()
            click_study_tool(destination, '学習履歴')
            expect(destination.locator('#history-total')).to_have_text('1回')
            print(f'{engine}: edited and newly added cards, including the new card answer history, synchronized.')
            source.close()
            destination.close()
            phone, tablet = [opened(browser, url) for _ in range(2)]
            merge_key = configure_key(phone)
            configure_key(tablet, merge_key)
            start_from_library(phone)
            grade(phone, 'good', '検証問題 1')
            sync(phone, 'この端末の学習記録を同期しました。')
            sync(tablet, '別の端末の学習記録を反映しました。')
            start_from_library(tablet)
            tablet.locator('#cards-button').click()
            query = tablet.locator('#card-query')
            query.fill('"検証問題 3"')
            query.press('Enter')
            tablet.get_by_role('button', name='検索結果を演習', exact=True).click()
            tablet.locator('#reveal').click()
            tablet.locator('[data-grade="good"]').click()
            expect(tablet.locator('#status')).to_have_text('検索結果にいま出題できるカードはありません。')

            grade(phone, 'good', '検証問題 2')
            sync(phone, 'この端末の学習記録を同期しました。')
            sync(tablet, '両方の端末で解いた別々のカードの学習記録をまとめました。')
            sync(phone, '別の端末の学習記録を反映しました。')
            phone.locator('#study-home').click()
            expect(phone.locator('#library button[data-scope=""]')).to_contain_text('新規 0')
            phone.reload()
            start_from_library(phone)
            phone.locator('#study-tools').click()
            phone.get_by_role('button', name='学習履歴', exact=True).click()
            expect(phone.locator('#history-total')).to_have_text('3回')
            print(f'{engine}: distinct answers made on both devices were combined without losing history.')
            phone.close()
            tablet.close()
            source, destination = [opened(browser, url) for _ in range(2)]
            step_key = configure_key(source)
            configure_key(destination, step_key)
            # Keep the 30-minute step on the same study day, even when this test runs before 4 a.m.
            noon = source.evaluate("new Date().setHours(12, 0, 0, 0)")
            source.clock.set_fixed_time(noon)
            destination.clock.set_fixed_time(noon)
            start_from_library(source)
            click_study_tool(source, '演習設定')
            source.locator('#interval-again').fill('3m 30m')
            source.locator('#interval-good').fill('5d')
            source.get_by_role('button', name='設定を保存', exact=True).click()
            expect(source.locator('#options')).to_be_hidden()
            grade(source, 'good', '検証問題 1')
            sync(source, 'この端末の学習記録を同期しました。')
            sync(destination, '別の端末の学習記録を反映しました。')
            destination.reload()
            start_from_library(destination)
            filter_card(destination, '検証問題 1')
            destination.locator('#reveal').click()
            expect(destination.locator('[data-grade="good"] small')).to_have_text('5日後')
            destination.locator('[data-grade="good"]').click()
            expect(destination.locator('#status')).to_have_text('検索結果にいま出題できるカードはありません。')
            print(f'{engine}: the learning preset and pending step synchronized; the receiving device graduated the same card.')
            source.close()
            destination.close()
            source, destination = [opened(browser, url) for _ in range(2)]
            step_key = configure_key(source)
            configure_key(destination, step_key)
            today = datetime.now().replace(hour=12, minute=0, second=0, microsecond=0)
            later = today + timedelta(days=2)
            source.clock.set_fixed_time(today)
            destination.clock.set_fixed_time(later)
            start_from_library(source)
            click_study_tool(source, '演習設定')
            source.locator('#interval-good').fill('1d')
            source.locator('#interval-relearn').fill('2m 15m')
            source.get_by_role('button', name='設定を保存', exact=True).click()
            expect(source.locator('#options')).to_be_hidden()
            grade(source, 'good', '検証問題 1')
            source.clock.set_fixed_time(later)
            filter_card(source, '検証問題 1')
            source.locator('#reveal').click()
            expect(source.locator('[data-grade="again"] small')).to_have_text('2分後')
            source.locator('[data-grade="again"]').click()
            source.locator('#reveal').click()
            expect(source.locator('[data-grade="good"] small')).to_have_text('15分後')
            source.locator('[data-grade="good"]').click()
            expect(source.locator('#reveal')).to_be_visible()
            sync(source, 'この端末の学習記録を同期しました。')
            sync(destination, '別の端末の学習記録を反映しました。')
            destination.reload()
            start_from_library(destination)
            filter_card(destination, '検証問題 1')
            destination.locator('#reveal').click()
            expect(destination.locator('[data-grade="hard"] small')).to_have_text('15分後')
            expect(destination.locator('[data-grade="good"] small')).to_have_text('1日後')
            destination.locator('[data-grade="good"]').click()
            expect(destination.locator('#status')).to_have_text('検索結果にいま出題できるカードはありません。')
            print(f'{engine}: the next relearning step synchronized and the receiving device returned the card to review.')
            source.close()
            destination.close()
            source, destination = [opened(browser, url) for _ in range(2)]
            suspension_key = configure_key(source)
            configure_key(destination, suspension_key)
            start_from_library(source)
            click_study_tool(source, 'このカードを一時停止')
            expect(source.frame_locator('#card').locator('body')).to_contain_text('検証問題 2')
            sync(source, 'この端末の学習記録を同期しました。')
            sync(destination, '別の端末の学習記録を反映しました。')
            expect(destination.locator('#library button[data-scope=""]')).to_contain_text('新規 2')
            start_from_library(destination)
            expect(destination.frame_locator('#card').locator('body')).to_contain_text('検証問題 2')
            destination.locator('#cards-button').click()
            query = destination.locator('#card-query')
            query.fill('is:suspended')
            query.press('Enter')
            destination.get_by_role('button', name='カードを選択', exact=True).click()
            destination.get_by_role('checkbox', name='検証問題 1を選択', exact=True).check()
            destination.get_by_role('button', name='選んだカードを再開', exact=True).click()
            expect(destination.locator('#card-matches')).to_have_text('0枚')
            destination.locator('#card-browser').get_by_role('button', name='閉じる', exact=True).click()
            sync(destination, 'この端末の学習記録を同期しました。')
            sync(source, '別の端末の学習記録を反映しました。')
            expect(source.frame_locator('#card').locator('body')).to_contain_text('検証問題 1')
            print(f'{engine}: card suspension and resumption synchronized in both directions.')
            source.close()
            destination.close()
            left.bring_to_front()
            writes_state(url, 'start')
            grade(left, 'good', '検証問題 1')
            await_writes(left, url, 'pending', 1)
            # Hold the request at the server while the second answer is saved.
            grade(left, 'good', '検証問題 2')
            writes_state(url, 'release')
            await_writes(left, url, 'completed', 1)
            await_writes(left, url, 'pending', 1)
            writes_state(url, 'release')
            await_writes(left, url, 'completed', 2)
            expect(left.frame_locator('#card').locator('body')).to_contain_text('検証問題 3')

            right.bring_to_front()
            right.reload()
            expect(right.frame_locator('#card').locator('body')).to_contain_text('検証問題 1')
            right.locator('#study-home').click()
            expect(right.locator('#library button[data-scope=""]')).to_contain_text('新規 1')
            start_from_library(right)
            expect(right.frame_locator('#card').locator('body')).to_contain_text('検証問題 3')
            print(f'{engine}: automatic synchronization preserved a second grade during a network write and updated the other device from its library.')
            print(f'{engine}: progress and review history synchronized; conflicts, unauthenticated visits and separate accounts were isolated.')
            browser.close()
    finally:
        server.terminate()
