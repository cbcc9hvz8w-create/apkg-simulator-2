"""Edit, export, and reopen an APKG using Anki 25.09."""
from contextlib import closing
from datetime import datetime, timedelta
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from threading import Thread
import sys

from anki import buildinfo
from anki.collection import Collection
from anki.import_export_pb2 import (
    ExportAnkiPackageOptions, ExportLimit, ImportAnkiPackageOptions, ImportAnkiPackageRequest,
)
from playwright.sync_api import expect, sync_playwright
from browser_helpers import click_study_tool, start_from_library

ROOT = Path(__file__).resolve().parents[1]
engine = sys.argv[1]
launch = {'executable_path': '/usr/bin/chromium', 'args': ['--no-sandbox']} if engine == 'chromium' else {}


class QuietServer(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def load(collection, source):
    collection.import_anki_package(ImportAnkiPackageRequest(
        package_path=str(source),
        options=ImportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True),
    ))


def snapshot(collection):
    return (
        {guid: (note_id, model, fields, tags) for guid, note_id, model, fields, tags
         in collection.db.all('SELECT guid,id,mid,flds,tags FROM notes')},
        collection.db.all('SELECT id,nid,ord,type,queue,due,ivl,factor,reps,lapses,left FROM cards ORDER BY id'),
        collection.db.all('SELECT * FROM revlog ORDER BY id'),
        {path.name: sha256(path.read_bytes()).hexdigest() for path in Path(collection.media.dir()).iterdir()},
    )


def save_apkg(page, source, output, *, schedule=False, settings=False):
    page.locator('#library-settings').click()
    page.locator('#apkg-export-tools summary').click()
    page.locator('#include-apkg-schedule').set_checked(schedule)
    page.locator('#include-apkg-settings').set_checked(settings)
    page.locator('#prepare-apkg-export').click()
    expect(page.locator('#apkg-export-status')).to_have_text('APKGを保存できます。', timeout=20000)
    with page.expect_download() as event:
        page.locator('#download-apkg-export').click()
    assert event.value.suggested_filename == f'{source.stem} - 書き出し.apkg'
    event.value.save_as(output)
    page.locator('#study-tools-dialog').get_by_role('button', name='閉じる', exact=True).click()


assert buildinfo.version == '25.09', buildinfo.version
with TemporaryDirectory() as temp, ThreadingHTTPServer(
    ('127.0.0.1', 0), partial(QuietServer, directory=ROOT / 'dist'),
) as server, sync_playwright() as playwright:
    directory = Path(temp)
    legacy = ROOT / 'test/fixtures/legacy.apkg'
    modern = directory / 'modern.apkg'
    replacement = directory / 'replacement.png'
    # A valid, deliberately changed one-pixel PNG.
    replacement.write_bytes(bytes.fromhex(
        '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de'
        '0000000c49444154789c63606060000000040001f61738550000000049454e44ae426082'
    ))
    with closing(Collection(str(directory / 'seed.anki2'))) as seed:
        load(seed, legacy)
        seed.export_anki_package(
            out_path=str(modern),
            options=ExportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True, with_media=True, legacy=False),
            limit=ExportLimit(deck_id=seed.decks.id('APKG round trip', create=False)),
        )
    Thread(target=server.serve_forever, daemon=True).start()
    browser = getattr(playwright, engine).launch(**launch)
    url = sys.argv[2] if len(sys.argv) > 2 else f'http://127.0.0.1:{server.server_port}/'
    for source in (legacy, modern):
        original = sha256(source.read_bytes()).digest()
        page = browser.new_page(viewport={'width': 1280, 'height': 960}, has_touch=True, accept_downloads=True,
                                timezone_id='Asia/Tokyo',
                                ignore_https_errors=engine == 'chromium')
        page.set_default_timeout(10000)
        page.goto(url)
        page.locator('#file').set_input_files(source)
        start_from_library(page)
        page.locator('#study-edit').click()
        expect(page.locator('#card-fields textarea').first).to_have_value(re.compile('Round trip question'))
        changed_front = '書き出し確認 <img src="roundtrip.png">'
        page.locator('#card-fields textarea').first.fill(changed_front)
        page.get_by_role('button', name='カードを保存', exact=True).click()
        expect(page.locator('#card-browser')).to_be_hidden()
        expect(page.frame_locator('#card').locator('body')).to_contain_text('書き出し確認')
        page.locator('#cards-button').click()
        page.locator('#select-study-cards').click()
        page.locator('#card-results input[type="checkbox"]').first.check()
        page.locator('#add-card-tags').click()
        page.locator('#card-tags-input').fill('書き出し確認')
        page.locator('#apply-card-tags').click()
        expect(page.locator('#card-results')).to_contain_text('書き出し確認')
        page.locator('#card-browser').get_by_role('button', name='閉じる', exact=True).click()
        page.locator('#study-add').click()
        front, back = '新規追加 <問題>', '新規追加の解答'
        added_editor = page.locator('#card-edit')
        added_editor.get_by_role('textbox', name='問題', exact=True).fill(front)
        added_editor.get_by_role('textbox', name='解答', exact=True).fill(back)
        added_editor.get_by_role('button', name='カードを保存', exact=True).click()
        expect(page.locator('#card-browser')).to_be_hidden()
        click_study_tool(page, '演習設定')
        page.locator('#open-media-manager').click()
        with page.expect_file_chooser() as chooser:
            page.get_by_role('button', name='roundtrip.pngを置換', exact=True).click()
        chooser.value.set_files(replacement)
        expect(page.locator('#media-change-status')).to_have_text('「roundtrip.png」を置換しました。')
        page.locator('#back-from-media-manager').click()
        page.locator('#close-options').click()
        page.locator('#back-to-library').click()
        page.locator('#library').get_by_role('button', name=re.compile('のデッキオプション$')).click()
        page.locator('#rename-deck').click()
        page.locator('#rename-deck-name').fill('書き出したデッキ')
        page.get_by_role('button', name='名前を保存', exact=True).click()
        expect(page.locator('#rename-deck-dialog')).to_be_hidden()
        page.locator('#close-options').click()
        output = directory / f'{source.stem}-exported.apkg'
        save_apkg(page, source, output)
        assert sha256(source.read_bytes()).digest() == original
        with closing(Collection(str(directory / f'{source.stem}-before.anki2'))) as before, closing(
            Collection(str(directory / f'{source.stem}-after.anki2'))
        ) as after:
            load(before, source)
            load(after, output)
            notes, cards, log, media = snapshot(before)
            exported_notes, exported_cards, exported_log, exported_media = snapshot(after)
            assert notes.keys() < exported_notes.keys()
            added_guid, = exported_notes.keys() - notes.keys()
            added_id, added_model, fields, tags = exported_notes[added_guid]
            assert fields == '新規追加 &lt;問題&gt;\x1f' + back
            assert not tags
            assert after.models.get(added_model)['name'] == 'APKG Simulator 基本'
            assert after.models.get(added_model)['tmpls'][0]['qfmt'] == '{{Front}}'
            for guid, (note_id, model, fields, tags) in notes.items():
                expected_fields = (changed_front + '\x1f' + fields.split('\x1f')[1]
                                   if fields.startswith('Round trip question') else fields)
                expected_tags = set(tags.split()) | ({'書き出し確認'} if expected_fields != fields else set())
                assert exported_notes[guid][:3] == (note_id, model, expected_fields)
                assert set(exported_notes[guid][3].split()) == expected_tags
            added, = [card for card in exported_cards if card[1] == added_id]
            assert added[2:5] == [0, 0, 0], added
            assert cards == [card for card in exported_cards if card != added] and log == exported_log
            assert media.keys() == exported_media.keys()
            assert media['roundtrip.wav'] == exported_media['roundtrip.wav']
            assert exported_media['roundtrip.png'] == sha256(replacement.read_bytes()).hexdigest()
            for name in ('new', 'lapse', 'rev'):
                before_id = before.decks.id('APKG round trip', create=False)
                after_id = after.decks.id('書き出したデッキ', create=False)
                assert before.decks.config_dict_for_deck_id(before_id)[name] == after.decks.config_dict_for_deck_id(after_id)[name]
            assert after.get_card(added[0]).did == after_id
            rendered = after.get_card(added[0]).render_output()
            assert '新規追加 &lt;問題&gt;' in rendered.question_text and back in rendered.answer_text
            load(after, output)
            assert snapshot(after) == (exported_notes, exported_cards, exported_log, exported_media)

        now = datetime.now().astimezone().replace(hour=12, minute=0, second=0, microsecond=0)
        page.clock.set_fixed_time(now)
        start_from_library(page)
        expect(page.locator('#study-tools')).to_be_visible()
        click_study_tool(page, '演習設定')
        page.locator('#interval-again').fill('30m')
        page.locator('#interval-good').fill('5d')
        page.locator('#interval-relearn').fill('3m 45m')
        page.locator('#new-review-mix').select_option('new-first')
        page.locator('#show-answer-timer').check()
        page.locator('#maximum-answer-seconds').fill('25')
        page.locator('#limit-new-tab-preset').click()
        page.locator('#limit-new-preset').fill('0')
        page.locator('#limit-new-preset').press('Tab')
        expect(page.locator('#daily-limit-status')).to_have_text('保存済み')
        page.get_by_role('button', name='設定を保存', exact=True).click()
        expect(page.locator('#options')).to_be_hidden()
        rendered_card = page.frame_locator('#card').locator('body')
        expect(rendered_card).to_contain_text('書き出し確認')
        page.locator('#reveal').click()
        again = page.locator('[data-grade="again"]')
        expect(again.locator('small')).to_have_text('30分後')
        again.click()
        for index in range(1, 4):
            page.clock.set_fixed_time(now + timedelta(seconds=index * 10))
            page.locator('#reveal').click()
            good = page.locator('[data-grade="good"]')
            if '新規追加' in rendered_card.inner_text():
                expect(good.locator('small')).to_have_text('5日後')
                good.click()
                break
            good.click()
        else:
            raise AssertionError('Newly added card was absent during study')
        page.locator('#back-to-library').click()
        schedule_output = directory / f'{source.stem}-exported-with-schedule.apkg'
        save_apkg(page, source, schedule_output, schedule=True)
        with closing(Collection(str(directory / f'{source.stem}-scheduled.anki2'))) as scheduled:
            load(scheduled, schedule_output)
            first_id = scheduled.db.scalar("SELECT c.id FROM cards c JOIN notes n ON n.id=c.nid WHERE n.flds LIKE '書き出し確認%'")
            first = scheduled.get_card(first_id)
            assert (first.type, first.queue, first.due, first.reps) == (1, 1, int(now.timestamp()) + 1800, 1)
            assert scheduled.db.first('SELECT ease,ivl,lastIvl,type FROM revlog WHERE cid=?', first_id) == [1, -1800, 0, 0]
            added = scheduled.get_card(added_id)
            assert (added.type, added.queue, added.ivl, added.due, added.reps) == (2, 2, 5, scheduled.sched.today + 5, 1)
            assert scheduled.db.first('SELECT ease,ivl,lastIvl,type FROM revlog WHERE cid=?', added_id) == [3, 5, 0, 0]
            before_repeat = snapshot(scheduled)
            load(scheduled, schedule_output)
            assert snapshot(scheduled) == before_repeat
        assert sha256(source.read_bytes()).digest() == original
        settings_output = directory / f'{source.stem}-exported-with-settings.apkg'
        save_apkg(page, source, settings_output, schedule=True, settings=True)
        with closing(Collection(str(directory / f'{source.stem}-with-settings.anki2'))) as configured:
            load(configured, settings_output)
            configured_id = configured.decks.id('書き出したデッキ', create=False)
            config = configured.decks.config_dict_for_deck_id(configured_id)
            assert config['new']['delays'] == [30], config
            assert config['new']['ints'][0] == 5, config
            assert config['lapse']['delays'] == [3, 45], config
            assert config['new']['perDay'] == 9999, config
            assert config['newMix'] == 2 and config['timer'] == 1 and config['maxTaken'] == 25, config
        page.close()
        print(f'{engine}: {source.stem} APKG contents, optional schedule, history, and settings verified in Anki {buildinfo.version}.')
