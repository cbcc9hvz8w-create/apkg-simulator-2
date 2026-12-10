"""Add fixed-width wrappers to the synthetic national-exam APKG."""
from contextlib import closing
from pathlib import Path
import sqlite3
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile


source = Path(__file__).resolve().parent / 'fixtures' / 'exam-layout-wide-table.apkg'
target = Path(sys.argv[1])
assert source.resolve() != target.resolve()
with TemporaryDirectory() as temp, ZipFile(source) as archive:
    collection = Path(temp) / 'collection.anki21'
    collection.write_bytes(subprocess.run(
        ['zstd', '-qd', '-c'], input=archive.read('collection.anki21b'), capture_output=True, check=True,
    ).stdout)
    with closing(sqlite3.connect(collection)) as sql, sql:
        note_id, fields = sql.execute(
            "SELECT id, flds FROM notes WHERE instr(flds, '国試の合成問題 1') > 0"
        ).fetchone()
        for classes, style in (
            ('qb-question-header', 'width:1100px!important; min-width:1100px!important;'),
            ('question-main', 'min-width:1000px; box-sizing:content-box;'),
            ('question-content local-color', 'inline-size:1000px!important;'),
            ('multiple-answer-options', 'min-inline-size:950px!important;'),
            ('desc', 'min-width:1000px!important;'),
            ('basic', 'max-width:76%!important;'),
        ):
            attribute = f'class="{classes}"'
            assert attribute in fields, attribute
            fields = fields.replace(attribute, f'{attribute} style="{style}"', 1)
        sql.execute('UPDATE notes SET flds = ? WHERE id = ?', (fields, note_id))
    updated = subprocess.run(['zstd', '-qc', str(collection)], capture_output=True, check=True).stdout
    with ZipFile(target, 'w', compression=ZIP_DEFLATED) as package:
        for name in archive.namelist():
            package.writestr(name, updated if name == 'collection.anki21b' else archive.read(name))
