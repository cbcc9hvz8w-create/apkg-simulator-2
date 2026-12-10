"""Create a scheduling fixture with the official Anki 25.09 backend."""
from contextlib import closing
from importlib.metadata import version
from pathlib import Path
from tempfile import TemporaryDirectory
from time import time
import sys

from anki.collection import Collection, DeckIdLimit
from anki.import_export_pb2 import ExportAnkiPackageOptions


if version('anki') != '25.9':
    raise RuntimeError('Use Anki 25.09 (the Python package is named anki==25.9).')

with TemporaryDirectory() as temp, closing(Collection(str(Path(temp) / 'retry.anki2'))) as col:
    deck = col.decks.get_current_id()
    config = col.decks.config_dict_for_deck_id(deck)
    config['new'].update(delays=[30.0], ints=[5, 7, 0], perDay=9999)
    config['lapse']['delays'] = [30.0]
    col.decks.update_config(config)
    now = int(time())
    cases = [
        ('新規カード 3', 0, 0, 3), ('新規カード 1', 0, 0, 1), ('新規カード 2', 0, 0, 2),
        ('期限が来た再出題', 3, 1, now - 60), ('1時間先の習得中カード', 1, 1, now + 3600),
    ]
    for label, card_type, queue, due in cases:
        note = col.new_note(col.models.current())
        note['Front'], note['Back'] = label, '検証用の解答'
        col.add_note(note, deck)
        card = note.cards()[0]
        card.type, card.queue, card.due = card_type, queue, due
        card.left = 1001 if queue == 1 else 0
        col.update_card(card)

    cards = col.sched.get_queued_cards(fetch_limit=10).cards
    labels = [col.get_card(queued.card.id).note()['Front'] for queued in cards]
    assert labels == ['期限が来た再出題', '新規カード 1', '新規カード 2', '新規カード 3'], labels
    new_states = cards[1].states
    assert new_states.again.normal.learning.scheduled_secs == 1800
    # Anki can fuzz multi-day intervals; the actual scheduled interval is chosen by Anki.
    print(f'Anki 25.09 queue: {labels}; new card interval labels: {col.sched.describe_next_states(new_states)}')
    col.export_anki_package(
        out_path=sys.argv[1], options=ExportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True),
        limit=DeckIdLimit(deck),
    )
