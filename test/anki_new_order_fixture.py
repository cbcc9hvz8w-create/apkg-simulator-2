"""Capture Anki 25.09 new order for every gather and sort combination."""
from contextlib import closing
from importlib.metadata import version
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from anki.collection import Collection, DeckIdLimit
from anki.import_export_pb2 import ExportAnkiPackageOptions


assert version('anki') == '25.9'
target = Path(sys.argv[1])
target.mkdir(parents=True, exist_ok=True)
with TemporaryDirectory() as work, closing(Collection(str(Path(work) / 'new.anki2'))) as col:
    root = col.decks.add_normal_deck_with_name('新規順の検証').id
    a = col.decks.add_normal_deck_with_name('新規順の検証::A').id
    b = col.decks.add_normal_deck_with_name('新規順の検証::B').id
    preset = col.decks.add_config('新規順の検証')
    preset['new']['perDay'] = 4
    col.decks.set_config_id_for_deck_dict(col.decks.get(root), preset['id'])
    col.decks.select(root)
    notetype = col.models.by_name('Basic (and reversed card)')
    for index, (deck, positions) in enumerate([(b, [12, 2]), (a, [9, 1]), (a, [6, 5]), (b, [3, 10])]):
        note = col.new_note(notetype)
        note['Front'] = f'表 {index}'
        note['Back'] = f'裏 {index}'
        col.add_note(note, deck)
        note_id = 1_700_000_000_000 + index
        col.db.execute('UPDATE notes SET id = ? WHERE id = ?', note_id, note.id)
        for card in note.cards():
            card_id = 1_700_000_001_000 + index * 2 + card.ord
            col.db.execute(
                'UPDATE cards SET id = ?, nid = ?, due = ? WHERE id = ?',
                card_id, note_id, positions[card.ord], card.id,
            )
    result = []
    for gather in range(6):
        for order in range(5):
            preset.update(newGatherPriority=gather, newSortOrder=order)
            col.decks.update_config(preset)
            queue = col.sched.get_queued_cards(fetch_limit=10).cards
            result.append({'gather': gather, 'order': order, 'cards': [item.card.id for item in queue]})
    assert all(len(case['cards']) == 4 for case in result)
    assert len({tuple(case['cards']) for case in result}) > 10
    if len(sys.argv) > 2:
        col.export_anki_package(
            out_path=str(target / 'new-order.apkg'), limit=DeckIdLimit(root),
            options=ExportAnkiPackageOptions(with_scheduling=True, with_deck_configs=True),
        )
    evidence = {'day': col.sched.today, 'cases': result}
    (target / 'anki-new-order.json').write_text(json.dumps(evidence, indent=2) + '\n')
