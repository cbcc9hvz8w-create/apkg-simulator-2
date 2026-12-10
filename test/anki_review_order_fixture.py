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
    preset['newMix'] = 1
    collection.set_config('fsrs', False)
    row = collection.decks.get(deck_id)
    collection.decks.set_config_id_for_deck_dict(row, preset['id'])
    collection.decks.select(deck_id)
    a2 = collection.decks.add_normal_deck_with_name('復習順の検証::A2').id
    a10 = collection.decks.add_normal_deck_with_name('復習順の検証::A10').id

    cards = [
        ('同順位 A', -3, 8, a2), ('同順位 B', -3, 8, a10), ('同順位 C', -3, 8, a10),
        ('短い間隔', -1, 3, a10), ('長い間隔', -2, 20, a2),
    ]
    for index, (title, due, interval, subdeck) in enumerate(cards):
        note = collection.new_note(collection.models.by_name('Basic'))
        note['Front'], note['Back'] = title, '合成カード'
        collection.add_note(note, subdeck)
        card = note.cards()[0]
        card.type, card.queue, card.due, card.ivl, card.factor = 2, 2, due, interval, [1950, 2500, 1700, 2900, 2200][index]
        card.lapses = [4, 1, 8, 2, 0][index]
        collection.update_card(card)
        collection.db.execute(
            'UPDATE cards SET id = ?, mod = ?, nid = ? WHERE id = ?',
            1_700_000_000_000 + index, 1_600_000_000 + index % 3, 1_700_000_001_000 - index, card.id,
        )
        collection.db.execute(
            'UPDATE notes SET id = ? WHERE id = ?',
            1_700_000_001_000 - index, note.id,
        )

    for title, position in [('後の新規', 2), ('先の新規', 1)]:
        note = collection.new_note(collection.models.by_name('Basic'))
        note['Front'], note['Back'] = title, '合成カード'
        collection.add_note(note, deck_id)
        card = note.cards()[0]
        card.due = position
        collection.update_card(card)

    ties = ['同順位 B', '同順位 A', '同順位 C']
    for order, expected in [
        (0, [*ties, '長い間隔', '短い間隔']),
        (3, ['短い間隔', *ties, '長い間隔']),
        (4, ['長い間隔', *ties, '短い間隔']),
        (8, ['同順位 B', '短い間隔', '同順位 A', '長い間隔', '同順位 C']),
        (1, ['同順位 B', '同順位 C', '同順位 A', '長い間隔', '短い間隔']),
        (2, ['同順位 B', '同順位 C', '短い間隔', '同順位 A', '長い間隔']),
        (5, ['同順位 C', '同順位 A', '長い間隔', '同順位 B', '短い間隔']),
        (6, ['短い間隔', '同順位 B', '長い間隔', '同順位 A', '同順位 C']),
        (7, [*ties, '短い間隔', '長い間隔']),
        (11, ['長い間隔', '短い間隔', *ties]),
        (9, ['長い間隔', '短い間隔', '同順位 C', '同順位 B', '同順位 A']),
        (10, ['同順位 A', '同順位 B', '同順位 C', '短い間隔', '長い間隔']),
    ]:
        preset['reviewOrder'] = order
        collection.decks.update_config(preset)
        actual = [
            collection.get_card(item.card.id).note()['Front']
            for item in collection.sched.get_queued_cards(fetch_limit=7).cards
        ]
        assert actual == [*expected, '先の新規', '後の新規'], (order, actual)
        print(f'Anki 25.09 review order {order}: {actual}')

    preset['reviewOrder'] = 2
    collection.decks.update_config(preset)
    for name, legacy in [('modern', False), ('legacy', True)]:
        collection.export_anki_package(
            out_path=str(target / f'review-order-{name}.apkg'),
            limit=DeckIdLimit(deck_id),
            options=ExportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True, legacy=legacy),
        )
