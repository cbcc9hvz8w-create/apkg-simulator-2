"""Record native Anki 25.09 review queues with different FSRS memory histories."""
from contextlib import closing
from importlib.metadata import version
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from time import time

from anki.collection import Collection, DeckIdLimit
from anki.cards import FSRSMemoryState
from anki.import_export_pb2 import ExportAnkiPackageOptions


assert version('anki') == '25.9'
target = Path(sys.argv[1]).resolve()
with TemporaryDirectory() as work:
    collection_file = Path(work) / 'fsrs-order.anki2'
    with closing(Collection(str(collection_file))) as col:
        col.crt -= 90 * 86400
    with closing(Collection(str(collection_file))) as col:
        col.set_config('fsrs', True)
        deck_id = col.decks.add_normal_deck_with_name('FSRS復習順').id
        col.decks.select(deck_id)
        preset = col.decks.add_config('FSRS復習順検証用')
        preset['newMix'] = 1
        col.decks.update_config(preset)
        col.decks.set_config_id_for_deck_dict(col.decks.get(deck_id), preset['id'])
        today = col.sched.today
        assert today >= 25, today
        now = int(time())
        cases = [
            ('記憶A', 2, 10, 8.0, 4.0, 0.95, 0.154, 18, 2100),
            ('記憶B', 3, 18, 18.0, 8.0, 0.86, 0.154, 18, 2400),
            ('記憶C', 2, 6, 13.0, 2.0, 0.93, 0.5, 19, 2750),
            ('保持率なし', 1, 8, 6.0, 9.0, None, 0.154, 15, 1950),
            ('記憶なし', 2, 5, None, None, None, None, None, 2450),
            ('採点時刻なし', 1, 13, 11.0, 5.0, 0.88, None, None, 2000),
            ('同じ難易度', 4, 9, 10.0, 4.0, 0.90, 0.154, 14, 2250),
        ]
        for index, (title, overdue, interval, stability, difficulty, retention, decay, age, ease) in enumerate(cases):
            note = col.new_note(col.models.by_name('Basic'))
            note['Front'], note['Back'] = title, '合成カード'
            col.add_note(note, deck_id)
            card = note.cards()[0]
            card.type, card.queue, card.due, card.ivl, card.factor = 2, 2, today - overdue, interval, ease
            if stability is not None:
                card.memory_state = FSRSMemoryState(stability=stability, difficulty=difficulty)
            card.desired_retention = retention
            card.decay = decay
            card.last_review_time = now - age * 86400 if age is not None else None
            col.update_card(card)
            col.db.execute('update cards set id = ?, mod = ? where id = ?', 1_711_000_000_000 + index, 1_700_000_000, card.id)

        orders = {}
        for label, value in [('ease-low', 5), ('ease-high', 6), ('recall-low', 7), ('recall-high', 11)]:
            preset['reviewOrder'] = value
            col.decks.update_config(preset)
            queue = col.sched.get_queued_cards(fetch_limit=len(cases)).cards
            orders[label] = [col.get_card(item.card.id).note()['Front'] for item in queue]
            assert len(orders[label]) == len(cases), orders[label]
        for style in ('modern', 'legacy'):
            col.export_anki_package(
                out_path=str(target / f'fsrs-order-{style}.apkg'),
                options=ExportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True, legacy=style == 'legacy'),
                limit=DeckIdLimit(deck_id),
            )
        (target / 'anki-fsrs-order.json').write_text(json.dumps({'now': now, 'orders': orders}, ensure_ascii=False, indent=2) + '\n')
