import json, glob, os, re, sys
from html.parser import HTMLParser
VOID={'area','base','br','col','embed','hr','img','input','link','meta','source','track','wbr'}
class P(HTMLParser):
    def __init__(s):
        super().__init__(); s.stack=[]; s.err=[]; s.h1=0; s.title=None; s.intitle=False; s.canon=None; s.desc=None; s.ld=[]; s.inld=False; s.links=[]; s.ids=set(); s.text=[]
    def handle_starttag(s,t,a):
        a=dict(a)
        if 'id' in a:
            if a['id'] in s.ids: s.err.append('dup id '+a['id'])
            s.ids.add(a['id'])
        if t=='h1': s.h1+=1
        if t=='title': s.intitle=True; s.title=''
        if t=='link' and a.get('rel')=='canonical': s.canon=a.get('href')
        if t=='meta' and a.get('name')=='description': s.desc=a.get('content')
        if t=='script' and a.get('type')=='application/ld+json': s.inld=True; s.ld.append('')
        if t=='a' and a.get('href'): s.links.append(a['href'])
        if t in ('img',) and 'alt' not in a: s.err.append('img missing alt')
        if t not in VOID: s.stack.append(t)
    def handle_startendtag(s,t,a): pass
    def handle_endtag(s,t):
        if t=='title': s.intitle=False
        if t=='script': s.inld=False
        if t in VOID: return
        if not s.stack: s.err.append('stray </%s>'%t); return
        if s.stack[-1]!=t:
            s.err.append('mismatch </%s> expected </%s>'%(t,s.stack[-1]))
            if t in s.stack:
                while s.stack and s.stack[-1]!=t: s.stack.pop()
                s.stack.pop()
        else: s.stack.pop()
    def handle_data(s,d):
        if s.intitle: s.title+=d
        if s.inld: s.ld[-1]+=d
        s.text.append(d)
ok=True; titles=set(); descs=set()
for f in sorted(glob.glob('**/index.html',recursive=True)):
    p=P(); p.feed(open(f).read()); p.close()
    errs=list(p.err)
    if p.stack: errs.append('unclosed '+str(p.stack))
    if p.h1!=1: errs.append('h1 count %d'%p.h1)
    if not p.canon or not p.canon.startswith('https://reselling.shippityshop.com/'): errs.append('canonical')
    if p.title in titles: errs.append('dup title')
    if p.desc in descs: errs.append('dup desc')
    titles.add(p.title); descs.add(p.desc)
    types=[]
    for j in p.ld:
        try: types.append(json.loads(j).get('@type'))
        except Exception as ex: errs.append('bad jsonld %s'%ex)
    if '© 2026 Shippity Shop LLC.' not in ''.join(p.text): errs.append('footer')
    base=os.path.dirname(f)
    for l in p.links:
        if l.startswith(('http','mailto:','#')):
            if l.startswith('#') and l[1:] not in p.ids: errs.append('bad anchor '+l)
            continue
        tgt=os.path.normpath(os.path.join(base,l.split('#')[0].split('?')[0]))
        if os.path.isdir(tgt): tgt=os.path.join(tgt,'index.html')
        if not os.path.exists(tgt): errs.append('broken link '+l)
        elif '#' in l:
            frag=l.split('#',1)[1]
            if frag and ('id="%s"'%frag) not in open(tgt).read(): errs.append('missing anchor '+l)
    print(f, 'OK' if not errs else errs, '|', p.title, '|', types, '| desc len', len(p.desc or ''))
    ok &= not errs
d=json.load(open('data/auction-houses.json')); print('json ok', len(d['houses']))
from bs4 import BeautifulSoup
soup=BeautifulSoup(open('auction-houses/index.html').read(),'html.parser')
assert len(soup.select('#dir tbody tr'))==len(d['houses']), 'directory table row count mismatch'
assert len(soup.select('#cards .hcard'))==len(d['houses']), 'directory card count mismatch'
md=json.loads(soup.select_one('#map-data').string)
assert len(md)==len(d['houses'])
for h in d['houses']:
    assert isinstance(h.get('lat'),(int,float)) and 41<h['lat']<50 and isinstance(h.get('lng'),(int,float)) and -125<h['lng']<-110, h['name']
    assert h['location_precision'] in ('address','city')
print('directory rows and coordinates ok')
import xml.dom.minidom; xml.dom.minidom.parse('sitemap.xml'); print('sitemap ok')
print('ALL OK' if ok else 'PROBLEMS')
