"""Generate APKG fixtures containing complete, partial and missing Anki histories."""
from contextlib import closing
from datetime import datetime, timedelta, timezone
from importlib.metadata import version
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from time import time

from anki.cards_pb2 import FsrsMemoryState
from anki.collection import Collection
from anki.import_export_pb2 import ExportAnkiPackageOptions
from google.protobuf.json_format import MessageToDict


assert version('anki') == '25.9'
target = Path(sys.argv[1]).resolve()
with TemporaryDirectory() as temp, closing(Collection(str(Path(temp) / 'history.anki2'))) as col:
    col.set_config('fsrs', True)
    col.load_balancer_enabled = False
    col.set_config('rollover', 4)
    deck_id = col.decks.add_normal_deck_with_name('採点履歴の照合').id
    col.decks.select(deck_id)
    regular = col.decks.add_config('通常の履歴')
    regular['lapse']['delays'] = [30]
    regular['new']['delays'] = [3, 30]
    col.decks.update_config(regular)
    col.decks.set_config_id_for_deck_dict(col.decks.get(deck_id), regular['id'])
    cutoff_deck = col.decks.add_normal_deck_with_name('採点履歴の照合::開始日の指定').id
    cutoff = col.decks.add_config('途中からの履歴')
    cutoff.update(ignoreRevlogsBeforeDate=(datetime.now(timezone.utc) - timedelta(days=16)).date().isoformat(),
                  sm2Retention=0.85)
    cutoff['lapse']['delays'] = [30]
    col.decks.update_config(cutoff)
    col.decks.set_config_id_for_deck_dict(col.decks.get(cutoff_deck), cutoff['id'])
    now = int(time())
    # age in days, grade, saved interval, previous interval, ease, kind
    full = [(25, 1, -180, 0, 0, 0), (25, 3, -1800, -180, 0, 0), (25, 3, 3, -1800, 2500, 0),
            (22, 3, 7, 3, 2500, 1), (15, 2, 8, 7, 2350, 1),
            (12, 4, -60, -60, 0, 3), (7, 3, 10, 8, 2350, 1)]
    partial = [(20, 3, 5, 3, 2200, 1), (15, 2, 7, 5, 2050, 1), (8, 4, 10, 7, 2200, 1)]
    reset = [(28, 3, 4, -1800, 2500, 0), (24, 3, 8, 4, 2500, 1), (20, 0, 0, 8, 0, 4),
             (17, 3, 4, -1800, 2500, 0), (13, 3, 7, 4, 2500, 1), (6, 2, 9, 7, 2350, 1)]
    truncated_fsrs = [(13, 3, 4, 3, 680, 1), (9, 3, 7, 4, 650, 1), (2, 4, 11, 7, 620, 1)]
    empty = [(4, 0, 10, 7, 2500, 4), (2, 1, -30, -60, 0, 3)]
    cases = [
        ('完全な履歴', deck_id, full),
        ('途中からの履歴', deck_id, partial),
        ('リセット後の履歴', deck_id, reset),
        ('開始日で区切った履歴', cutoff_deck, full),
        ('途中からのFSRS履歴', deck_id, truncated_fsrs),
        ('復元に使える履歴なし', deck_id, empty),
        ('保存済み記憶状態', deck_id, partial),
    ]
    reference = {'now': now, 'cases': {}}
    for index, (title, deck, entries) in enumerate(cases):
        note = col.new_note(col.models.by_name('Basic'))
        note['Front'], note['Back'] = title, '合成カード'
        col.add_note(note, deck)
        card = note.cards()[0]
        card.type, card.queue, card.due, card.ivl, card.factor, card.reps = 2, 2, col.sched.today, 12, 2400, 6
        if title == '保存済み記憶状態':
            card.memory_state = FsrsMemoryState(stability=16.7, difficulty=6.1)
        col.update_card(card)
        card_id = 1_713_000_000_000 + index
        col.db.execute('update cards set id = ? where id = ?', card_id, card.id)
        # Keep the intra-day chronology of steps in the same learning day.
        for ordinal, (age, rating, interval, previous, factor, kind) in enumerate(entries):
            timestamp = (now - age * 86400) * 1000 + index * 500 + ordinal * 10
            col.db.execute('insert into revlog values (?, ?, 0, ?, ?, ?, ?, 500, ?)',
                           timestamp, card_id, rating, interval, previous, factor, kind)
        states = col._backend.get_scheduling_states(card_id)
        reference['cases'][title] = MessageToDict(states)

    for style in ('modern', 'legacy'):
        col.export_anki_package(
            out_path=str(target / f'fsrs-history-{style}.apkg'),
            options=ExportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True, legacy=style == 'legacy'),
            limit=None,
        )
    (target / 'anki-fsrs-history.json').write_text(json.dumps(reference, ensure_ascii=False, indent=2) + '\n')
