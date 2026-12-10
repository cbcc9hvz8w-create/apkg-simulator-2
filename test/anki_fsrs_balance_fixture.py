"""Record balanced and unbalanced days from Anki 25.09 on the same collection."""
from contextlib import closing
from importlib.metadata import version
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from time import time

from anki.collection import Collection
from anki.cards import FSRSMemoryState
from anki.import_export_pb2 import ExportAnkiPackageOptions


assert version('anki') == '25.9'
target = Path(sys.argv[1]).resolve()
with TemporaryDirectory() as temp:
    path = Path(temp) / 'balance.anki2'
    with closing(Collection(str(path))) as col:
        col.crt -= 90 * 86400
    with closing(Collection(str(path))) as col:
        col.set_config('fsrs', True)
        preset = col.decks.add_config('復習負荷分散の設定')
        preset['desiredRetention'] = 0.92
        preset['easyDaysPercentages'] = [1, 0.5, 1, 0, 1, 0.5, 0]
        preset['rev']['bury'] = True
        col.decks.update_config(preset)
        main = col.decks.add_normal_deck_with_name('分散の演習').id
        sibling = col.decks.add_normal_deck_with_name('共有の予定').id
        separate = col.decks.add_normal_deck_with_name('別のプリセット').id
        other_preset = col.decks.add_config('独立')
        col.decks.update_config(other_preset)
        for deck in (main, sibling, separate):
            col.decks.set_config_id_for_deck_dict(col.decks.get(deck), (other_preset if deck == separate else preset)['id'])
        col.decks.select(main)
        today = col.sched.today
        assert today >= 80, today
        now = int(time())

        def add_card(title, deck, offset, interval, state=False):
            note = col.new_note(col.models.by_name('Basic'))
            note['Front'], note['Back'] = title, '合成カード'
            col.add_note(note, deck)
            card = note.cards()[0]
            card.type, card.queue, card.due, card.ivl, card.factor = 2, 2, today + offset, interval, 2500
            if state:
                card.memory_state = FSRSMemoryState(stability=12.3, difficulty=5.4)
                card.last_review_time = now - (12 * 86400)
                card.desired_retention = 0.92
                card.decay = 0.1542
                card.reps = 4
            col.update_card(card)
            return card

        current = add_card('分散を調べる問題', main, 0, 12, state=True)
        fixed_id = 1_712_000_000_000
        col.db.execute('update cards set id = ? where id = ?', fixed_id, current.id)
        grouped_note = add_card('同じノートの別カード', sibling, 20, 20)
        col.db.execute('update cards set nid = ? where id = ?', current.nid, grouped_note.id)
        for day in range(14, 51):
            for index in range(day % 5):
                add_card(f'共有の予定 {day}.{index}', sibling, day, day)
            for index in range((day + 2) % 4):
                add_card(f'独立した予定 {day}.{index}', separate, day, day)

        def intervals(balance):
            col.load_balancer_enabled = balance
            col.sched.get_queued_cards(fetch_limit=1)
            states = col._backend.get_scheduling_states(fixed_id)
            return {grade: getattr(states, grade).normal.review.scheduled_days for grade in ('hard', 'good', 'easy')}

        unbalanced = intervals(False)
        balanced = intervals(True)
        assert unbalanced != balanced, (unbalanced, balanced)
        for style in ('modern', 'legacy'):
            col.export_anki_package(
                out_path=str(target / f'fsrs-balance-{style}.apkg'),
                options=ExportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True, legacy=style == 'legacy'),
                limit=None,
            )
        reference = {'now': now, 'today': today, 'balanced': balanced, 'unbalanced': unbalanced}
        (target / 'anki-fsrs-balance.json').write_text(json.dumps(reference, ensure_ascii=False, indent=2) + '\n')
