#!/usr/bin/env python3
"""Offline static check. No Supabase connection or data mutation."""
from pathlib import Path
from html.parser import HTMLParser
from collections import Counter
import subprocess, sys
ROOT=Path(__file__).resolve().parent.parent
if (ROOT / 'public' / 'index.html').is_file():
 ROOT=ROOT / 'public'
class References(HTMLParser):
 def __init__(self):super().__init__();self.refs=[];self.ids=[]
 def handle_starttag(self,tag,attrs):
  a=dict(attrs)
  if a.get('id'):self.ids.append(a['id'])
  for name in ('href','src'):
   if a.get(name):self.refs.append(a[name])
def main():
 bad=[];count=0
 for html in ROOT.glob('*.html'):
  parser=References();parser.feed(html.read_text(encoding='utf-8'));ids=Counter(parser.ids)
  for duplicate,n in ids.items():
   if n>1:bad.append(f'{html.name}: duplicate id {duplicate}')
  for ref in parser.refs:
   if ref.startswith(('http:','https:','mailto:','tel:','data:','#','javascript:','//')):continue
   local=ref.split('?',1)[0].split('#',1)[0]
   if not local:continue
   count+=1
   if not (ROOT/local).is_file() and not (ROOT/local).is_dir():bad.append(f'{html.name}: missing {local}')
 js=list((ROOT/'assets/js').glob('*.js'))+[ROOT/'sw.js']
 for script in js:
  r=subprocess.run(['node','--check',str(script)],capture_output=True,text=True)
  if r.returncode:bad.append(f'{script.relative_to(ROOT)}: {r.stderr.strip()}')
 print(f'Checked {len(list(ROOT.glob("*.html")))} HTML pages, {count} local references and {len(js)} JavaScript scripts.')
 if bad:
  print('\n'.join('ERROR '+x for x in bad));return 1
 print('PASS static checks. This does not test database, SQL execution, RLS or UX.')
 return 0
if __name__=='__main__':sys.exit(main())
