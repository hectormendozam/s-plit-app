"""Download the prototype's sample food photography. URLs are recorded for attribution."""
from pathlib import Path
from urllib.request import urlopen, Request
from concurrent.futures import ThreadPoolExecutor

images = {
    'tacos': 'photo-1551504734-5ee1c4a1479b',
    'burger': 'photo-1568901346375-23c9450c58cd',
    'salad': 'photo-1512621776951-a57141f2eefd',
    'coffee': 'photo-1461023058943-07fcbe16d735',
    'pizza': 'photo-1579751626657-72bc17010498',
    'dessert': 'photo-1606313564200-e75d5e30476c',
    'drink': 'photo-1544145945-f90425340c7e',
    'bowl': 'photo-1511690743698-d9d85f2fbf38',
}
dest=Path(__file__).resolve().parents[1]/'public'/'images'
dest.mkdir(parents=True,exist_ok=True)
def fetch(pair):
    name,photo=pair
    if (dest/f'{name}.webp').exists():
        return
    url=f'https://images.unsplash.com/{photo}?auto=format&fit=crop&w=720&q=80&fm=webp'
    request=Request(url,headers={'User-Agent':'S-plit prototype asset preparation'})
    with urlopen(request,timeout=40) as response:
        data=response.read()
        if not response.headers.get('Content-Type','').startswith('image/'):
            raise ValueError(f'Not an image: {name}')
    (dest/f'{name}.webp').write_bytes(data)
    print(name,len(data))
with ThreadPoolExecutor(max_workers=4) as pool:
    list(pool.map(fetch,images.items()))
