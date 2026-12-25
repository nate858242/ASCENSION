import os,json,time,base64,urllib.request,urllib.parse,pathlib
def get(url,headers={},data=None):
    with urllib.request.urlopen(urllib.request.Request(url,headers=headers,data=data),timeout=30) as r: return json.load(r)
id=os.environ['SOUNDCLOUD_CLIENT_ID'].strip(); secret=os.environ['SOUNDCLOUD_CLIENT_SECRET'].strip()
if not id or not secret: raise SystemExit('Repository secrets missing')
auth=base64.b64encode((id+':'+secret).encode()).decode()
token=get('https://secure.soundcloud.com/oauth/token',{'Authorization':'Basic '+auth,'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json; charset=utf-8'},b'grant_type=client_credentials')['access_token']
def api(url):
    if urllib.parse.urlparse(url).netloc!='api.soundcloud.com': raise ValueError('Unexpected API host')
    return get(url,{'Authorization':'OAuth '+token,'Accept':'application/json'})
u=api('https://api.soundcloud.com/resolve?'+urllib.parse.urlencode({'url':'https://soundcloud.com/theyfwnate'}))
url='https://api.soundcloud.com/users/'+urllib.parse.quote(u['urn'],safe='')+'/tracks?linked_partitioning=true&limit=200'
tracks=[]
while url:
    page=api(url)
    for t in page['collection']:
        tracks.append(dict(title=t['title'],plays=t.get('playback_count'),likes=t.get('likes_count',t.get('favoritings_count')),comments=t.get('comment_count'),reposts=t.get('reposts_count')))
    url=page.get('next_href')
def total(k):
    return sum(t[k] for t in tracks) if all(isinstance(t[k],int) for t in tracks) else None
p=pathlib.Path('stats.json')
old=json.loads(p.read_text()) if p.exists() else {}
d=dict(t=int(time.time()*1000),followers=u.get('followers_count'),tracks=sorted(tracks,key=lambda t:t['plays'] or 0,reverse=True))
for k in ['plays','likes','comments','reposts']: d[k]=total(k)
d['history']=(old.get('history',[])+[dict(t=d['t'],plays=d['plays'])])[-10000:]
p.write_text(json.dumps(d))
