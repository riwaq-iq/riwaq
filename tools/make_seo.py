#!/usr/bin/env python3
"""Usage: python tools/make_seo.py https://USERNAME.github.io/REPOSITORY/"""
import sys, pathlib, urllib.parse, xml.sax.saxutils
if len(sys.argv)!=2:
    raise SystemExit('Usage: python tools/make_seo.py https://USERNAME.github.io/REPOSITORY/')
u=urllib.parse.urlparse(sys.argv[1].rstrip('/')+'/')
if u.scheme!='https' or not u.netloc or u.username or u.password or u.query or u.fragment:
    raise SystemExit('Expected a public HTTPS homepage URL, e.g. https://username.github.io/riwaq/')
base=u.geturl()
root=pathlib.Path(__file__).resolve().parent.parent
urls=[base,urllib.parse.urljoin(base,'help.html')]
(root/'sitemap.xml').write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+''.join(f'  <url><loc>{xml.sax.saxutils.escape(url)}</loc></url>\n' for url in urls)+'</urlset>\n',encoding='utf8')
(root/'robots.txt').write_text('User-agent: *\nAllow: /\nSitemap: '+urllib.parse.urljoin(base,'sitemap.xml')+'\n',encoding='utf8')
print('Generated sitemap.xml and robots.txt for',base)
