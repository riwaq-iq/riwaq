"""Riwaq v55 static verification; does not connect to or modify Supabase.
Run from project root: python tools/verify_v55.py
"""
from pathlib import Path
import re
import shutil
import subprocess
import sys
from html.parser import HTMLParser

ROOT = Path(__file__).resolve().parent.parent

class Analyzer(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.ids = []
        self.refs = []

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        if fields.get('id'):
            self.ids.append(fields['id'])
        for key in ('src', 'href'):
            if fields.get(key) and tag in ('script', 'link', 'img'):
                self.refs.append(fields[key])

    handle_startendtag = handle_starttag

errors = []
files = list(ROOT.glob('*.html'))
refs_count = 0
for file in files:
    analyzer = Analyzer()
    analyzer.feed(file.read_text(encoding='utf8'))
    seen = set()
    for value in analyzer.ids:
        if value in seen:
            errors.append(f'{file.name}: duplicate HTML id: {value}')
        seen.add(value)
    for url in analyzer.refs:
        if url.startswith(('http:', 'https:', '//', '#', 'data:')):
            continue
        target = (file.parent / url.split('#')[0].split('?')[0])
        if not target.is_file():
            errors.append(f'{file.name}: missing referenced file {url}')
        refs_count += 1

scripts = list((ROOT / 'assets' / 'js').rglob('*.js')) + [ROOT / 'sw.js']
if shutil.which('node'):
    for script in scripts:
        result = subprocess.run(['node', '--check', str(script)], capture_output=True, text=True)
        if result.returncode:
            errors.append(f'{script.relative_to(ROOT)}: syntax check failed: {result.stderr[:300]}')
else:
    print('Node.js not found: JavaScript syntax test skipped')

print(f'HTML: {len(files)} | JS: {len(scripts)} | local references: {refs_count}')
if errors:
    print('\n'.join(errors))
    sys.exit(1)
print('PASS: static syntax / IDs / references only. Functional + RLS tests remain required.')
