"""Generate review cards with independently controlled due dates and intervals."""
from contextlib import closing
from importlib.metadata import version
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from anki.collection import Collection, DeckIdLimit
from anki.import_export_pb2 import ExportAnkiPackageOptions


assert version('anki') == '25.9'
target = Path(sys.argv[1]).resolve()
with TemporaryDirectory() as work, closing(Collection(str(Path(work) / 'review.anki2'))) as collection:
    deck_id = collection.decks.add_normal_deck_with_name('復習順の検証').id
    preset = collection.decks.add_config('復習順の検証')
    row = collection.decks.get(deck_id)
    collection.decks.set_config_id_for_deck_dict(row, preset['id'])
    collection.decks.select(deck_id)

    for title, due, interval in [('短い間隔', -1, 3), ('中間の間隔', -3, 8), ('長い間隔', -2, 20)]:
        note = collection.new_note(collection.models.by_name('Basic'))
        note['Front'], note['Back'] = title, '合成カード'
        collection.add_note(note, deck_id)
        card = note.cards()[0]
        card.type, card.queue, card.due, card.ivl, card.factor = 2, 2, due, interval, 2500
        collection.update_card(card)

    for order, expected in [
        (0, ['中間の間隔', '長い間隔', '短い間隔']),
        (3, ['短い間隔', '中間の間隔', '長い間隔']),
        (4, ['長い間隔', '中間の間隔', '短い間隔']),
    ]:
        preset['reviewOrder'] = order
        collection.decks.update_config(preset)
        actual = [
            collection.get_card(item.card.id).note()['Front']
            for item in collection.sched.get_queued_cards(fetch_limit=3).cards
        ]
        assert actual == expected, (order, actual)
        print(f'Anki 25.09 review order {order}: {actual}')

    for name, legacy in [('modern', False), ('legacy', True)]:
        collection.export_anki_package(
            out_path=str(target / f'review-order-{name}.apkg'),
            limit=DeckIdLimit(deck_id),
            options=ExportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True, legacy=legacy),
        )
