#!/usr/bin/env python3
"""Build the published verse-analysis data: copy data from a husban-verse_analysis-data checkout
into tadabbur/ (committed; the app reads it at tadabbur/index.json).

Usage:
    python3 -I tools/build_tadabbur_preview.py /path/to/husban-verse_analysis-data

Only ayahs that have modules appear in index.json's "ready" set; the reader shows a
"full analysis" button only for those. Rebuild and commit after every data change.
"""
import json
import pathlib
import shutil
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'tadabbur'


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    src = pathlib.Path(sys.argv[1]).resolve()
    manifest = read_json(src / 'manifest.json')
    research_index = read_json(src / 'data' / 'index' / 'research.json')

    if OUT.exists():
        assert OUT.name == 'tadabbur', OUT
        shutil.rmtree(OUT)
    (OUT / 'surahs').mkdir(parents=True)
    (OUT / 'research').mkdir(parents=True)

    ready = {}
    for surah in manifest['surahs']:
        shutil.copy(src / surah['path'], OUT / 'surahs' / f"{surah['id']:03}.json")
        for ayah in read_json(src / surah['path'])['ayahs']:
            if ayah.get('modules'):
                ready[ayah['id']] = {'status': ayah.get('status'), 'modules': len(ayah['modules'])}

    research = {}
    for rid, meta in research_index.items():
        shutil.copy(src / meta['path'], OUT / 'research' / f'{rid}.json')
        research[rid] = {'question_bn': meta.get('question_bn', ''), 'path': f'research/{rid}.json'}

    index = {
        'status': 'editorial_draft',
        'source_version': manifest.get('dataset_version'),
        'ready': ready,
        'research': research,
    }
    (OUT / 'index.json').write_text(json.dumps(index, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'built {len(ready)} ayahs, {len(research)} research records -> {OUT}')


if __name__ == '__main__':
    main()
