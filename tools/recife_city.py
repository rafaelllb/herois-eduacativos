# [2026-12-29] Criado: gera o Recife INTEIRO em blocos de 500 m a partir do OpenStreetMap — Rafael Brito
# Uso:  python tools/recife_city.py <pasta_dos_brutos>     (baixa o que faltar; reexecutar é barato)
# Saída: public/recife/city/index.json, land.png (máscara grossa da cidade), t/<i>_<j>.json + .png por bloco.
# Dados (c) contribuidores do OpenStreetMap, licença ODbL — a atribuição aparece no menu do jogo.
# Requer: Pillow, numpy, scipy.
# Decisões:
#  - Coordenadas em metros, origem no centro do município: x = leste, z = SUL (no three.js, -Z é o norte).
#  - Prédios/ruas: só dentro do município. Água/costa: retângulo inteiro (senão rios e mar ficam cortados).
#  - Geometria de colisão e helpers vêm de recife_build.py (mesmo formato de prédio).
#
# TODO [ESTIGMERGIA]: RELEVO (segunda etapa, decisão do Rafael Brito em 2026-12-29)
# - Hoje o chão é plano (y = 0): os morros da Zona Norte e Oeste aparecem achatados.
# - Falta: baixar um MDE (SRTM 30 m ou o MDT do PE3D, 1 m), gerar um heightmap por bloco aqui e, no jogo,
#   (1) deslocar a malha do chão, (2) somar a cota na base dos prédios/árvores/carros,
#   (3) trocar o teste `p.y < R` de player.js por `p.y < alturaDoChao(x, z) + R`,
#   (4) usar a mesma altura em aim.js, camera.js e traffic/cães.
# - Sugestão: expor world.heightAt(x, z) (hoje constante 0) e fazer todos consultarem essa função.
import json, math, os, random, sys, time, urllib.parse, urllib.request
from PIL import Image, ImageDraw
import numpy as np
from scipy import ndimage
from recife_bridges import bridges
from recife_stadiums import stadiums, in_any
from recife_urban import urban, FETCH as URBAN_QUERY
from recife_build import (rings_of, dist, area, inside, simplify, rects_of, collision_of, classify, NAMED,
                          SOBRADO, MODERNO, IGREJA, ARMAZEM, FORTE, MERCADO, NOBRE, CASA)

BBOX = (-8.160, -35.022, -7.925, -34.855)        # sul, oeste, norte, leste
TILE = 500                                        # m
RES = 2.0                                         # m por pixel da máscara dos blocos
COARSE = 16.0                                     # m por pixel da máscara da cidade
MLAT, MLON = (BBOX[0] + BBOX[2]) / 2, (BBOX[1] + BBOX[3]) / 2
KX, KZ = 111320 * math.cos(math.radians(MLAT)), 110600
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'recife', 'city')
WIDTH = {'motorway': 18, 'trunk': 16, 'primary': 14, 'secondary': 12, 'tertiary': 10, 'residential': 7, 'unclassified': 7,
         'service': 4.5, 'living_street': 6, 'pedestrian': 7, 'trunk_link': 8, 'primary_link': 8, 'secondary_link': 8,
         'footway': 2.5, 'cycleway': 2.5, 'path': 2}
# Bairros com muitos edifícios altos (usado só quando o OSM não informa a altura).
VERTICAL = {'Boa Viagem', 'Pina', 'Graças', 'Espinheiro', 'Aflitos', 'Jaqueira', 'Parnamirim', 'Casa Forte', 'Madalena',
            'Torre', 'Rosarinho', 'Tamarineira', 'Derby', 'Boa Vista', 'Santana', 'Encruzilhada', 'Santo Antônio'}
MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter',
           'https://maps.mail.ru/osm/tools/overpass/api/interpreter']


def proj(p):
    return (round((p['lon'] - MLON) * KX, 2), round((MLAT - p['lat']) * KZ, 2))


def fetch(raw, name, body, out='out geom;'):
    """Baixa uma camada com repetição e espelhos; o arquivo só é gravado se o JSON vier completo."""
    path = os.path.join(raw, name + '.json')
    if not os.path.exists(path):
        q = f'[out:json][timeout:600][maxsize:1073741824];area["name"="Recife"]["admin_level"="8"]->.a;({body});{out}'
        for attempt in range(9):
            try:
                req = urllib.request.Request(MIRRORS[attempt % len(MIRRORS)], data=urllib.parse.urlencode({'data': q}).encode(),
                                             headers={'User-Agent': 'map-client/1.0'})
                with urllib.request.urlopen(req, timeout=900) as r:
                    data = r.read()
                doc = json.loads(data)
                if 'runtime error' in doc.get('remark', ''): raise RuntimeError(doc['remark'])
                with open(path, 'wb') as f: f.write(data)
                print('baixado', name, len(data) // 1024, 'KB', flush=True)
                break
            except Exception as err:      # servidor público: 429/504 são rotina
                print('falha', name, err, flush=True)
                time.sleep(20 + attempt * 15)
        else:
            raise SystemExit(f'não foi possível baixar {name}')
    with open(path, encoding='utf-8') as f: return json.load(f)['elements']


def height_of(tags, a, bairro, coast_d, rnd):
    try:
        if 'height' in tags: return float(tags['height'].split()[0].replace(',', '.'))
        if 'building:levels' in tags: return float(tags['building:levels']) * 3.1 + 1
    except ValueError: pass
    if 180 < a < 2200 and bairro in ('Boa Viagem', 'Pina') and coast_d < 260: return rnd.uniform(36, 90)   # paredão da orla
    if bairro == 'Recife': return rnd.uniform(7, 13) if a > 60 else rnd.uniform(4, 7)                        # sobrados
    if a > 1500: return rnd.uniform(8, 14)
    if 180 < a and bairro in VERTICAL and rnd.random() < 0.25: return rnd.uniform(24, 60)
    return rnd.uniform(4, 8) if a < 220 else rnd.uniform(6, 11)


class Tiles(dict):
    def at(self, i, j):
        t = self.get((i, j))
        if t is None:
            t = self[(i, j)] = {'buildings': [], 'roads': [], 'green': [], 'sand': [], 'plazas': [], 'trees': [], 'stone': [], 'shores': [], 'wood': [], 'flower': [], 'play': [], 'courts': [], 'items': []}
        return t

    def spread(self, kind, pts, value, pad=8):
        """Coloca o item em todos os blocos que a sua envolvente toca (o canvas recorta o excesso)."""
        xs, zs = [p[0] for p in pts], [p[1] for p in pts]
        for i in range(math.floor((min(xs) - pad) / TILE), math.floor((max(xs) + pad) / TILE) + 1):
            for j in range(math.floor((min(zs) - pad) / TILE), math.floor((max(zs) + pad) / TILE) + 1):
                self.at(i, j)[kind].append(value)


# [2026-12-29] Criado: praças e parques fiéis ao mapa (gramado, mata, quadras, parquinhos e mobiliário) — Rafael Brito
GREEN_QUERY = ('nwr["leisure"~"^(park|garden|playground|pitch|fitness_station|bandstand|common|recreation_ground)$"](area.a);'
               'nwr["place"="square"](area.a);way["landuse"~"^(grass|village_green|recreation_ground|flowerbed|meadow|forest)$"](area.a);'
               'way["natural"~"^(wood|scrub|grassland)$"](area.a);'
               'nwr["amenity"~"^(bench|fountain|waste_basket|shelter)$"](area.a);nwr["historic"~"^(monument|memorial)$"](area.a);'
               'nwr["tourism"="artwork"](area.a);nwr["man_made"="gazebo"](area.a);nwr["playground"](area.a);node["highway"="street_lamp"](area.a);')


def ground_kind(t):
    leisure, use, nat = t.get('leisure'), t.get('landuse'), t.get('natural')
    if leisure in ('playground',): return 'play'
    if leisure == 'pitch': return 'courts'
    if use == 'flowerbed': return 'flower'
    if use == 'forest' or nat in ('wood', 'scrub'): return 'wood'
    if leisure in ('park', 'garden', 'common', 'recreation_ground') or use in ('grass', 'village_green', 'recreation_ground', 'meadow') or nat == 'grassland': return 'green'
    if t.get('place') == 'square': return 'plazas'
    return None


def item_kind(t):
    if t.get('amenity') in ('bench', 'fountain', 'waste_basket', 'shelter'): return {'waste_basket': 'bin'}.get(t['amenity'], t['amenity'])
    if t.get('leisure') == 'bandstand' or t.get('man_made') == 'gazebo': return 'bandstand'
    if t.get('leisure') == 'fitness_station': return 'fitness'
    if t.get('historic') in ('monument', 'memorial'): return t['historic']
    if t.get('tourism') == 'artwork': return 'artwork'
    if t.get('highway') == 'street_lamp': return 'lamp'
    return None


def oriented(ring):
    """Retângulo que segue a aresta mais longa: centro, largura (maior), profundidade, ângulo."""
    ax, az, bx, bz = max(((*ring[i - 1], *ring[i]) for i in range(len(ring))), key=lambda e: math.hypot(e[2] - e[0], e[3] - e[1]))
    ang = math.atan2(bz - az, bx - ax); c, s = math.cos(ang), math.sin(ang)
    us = [x * c + z * s for x, z in ring]; vs = [-x * s + z * c for x, z in ring]
    u, v, w, d = (min(us) + max(us)) / 2, (min(vs) + max(vs)) / 2, max(us) - min(us), max(vs) - min(vs)
    if d > w: w, d, ang = d, w, ang + math.pi / 2
    return [round(u * c - v * s, 1), round(u * s + v * c, 1), round(w, 1), round(d, 1), round(ang, 3)]


def write_green(tiles, elements):
    areas = {}
    for el in elements:
        t = el.get('tags', {})
        ground, item = ground_kind(t), item_kind(t)
        if el['type'] == 'node':
            pts, rings = [proj(el)], []
        else:
            rings = rings_of(el, proj)
            geom = el.get('geometry') or [p for m in el.get('members', []) for p in m.get('geometry', [])]
            pts = [proj(p) for p in geom]
        if not pts: continue
        cx, cz = (min(p[0] for p in pts) + max(p[0] for p in pts)) / 2, (min(p[1] for p in pts) + max(p[1] for p in pts)) / 2
        if item:
            i, j = math.floor(cx / TILE), math.floor(cz / TILE)
            size = max(max(p[0] for p in pts) - min(p[0] for p in pts), max(p[1] for p in pts) - min(p[1] for p in pts)) / 2
            ang = math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]) if len(pts) > 1 else 0
            tiles.at(i, j)['items'].append([item, round(cx, 1), round(cz, 1), round(ang, 3), round(size, 1)])
            continue
        if not ground: continue
        for r in rings:
            r = r[:-1] if dist(r[0], r[-1]) < 0.5 else r
            if len(r) < 3: continue
            if ground == 'courts':
                box = oriented(r)
                if box[2] < 4 or box[3] < 3: continue
                tiles.at(math.floor(box[0] / TILE), math.floor(box[1] / TILE))['courts'].append(box + [t.get('sport', '')])
                continue
            s = simplify(r + [r[0]], 0.8) if len(r) > 6 else r
            tiles.spread(ground, s, flat(s))
            areas.setdefault(ground, []).append((r, 1 if t.get('leisure') in ('park', 'garden') else 0))
    return areas


def plant_trees(tiles, areas):
    """Árvores: as mapeadas mandam; só completa onde o OSM quase não tem nenhuma (mata sempre é densa)."""
    prnd = random.Random(99)
    known = [p for t in tiles.values() for p in t['trees']]
    grid = {}
    for x, z in known: grid.setdefault((int(x // 100), int(z // 100)), []).append((x, z))
    for kind, step, cap in (('green', 160, 110), ('wood', 45, 500)):
        for r, _ in areas.get(kind, []):
            xs, zs = [p[0] for p in r], [p[1] for p in r]
            want = min(cap, int(area(r) / step))
            if kind == 'green':
                mapped = sum(1 for i in range(int(min(xs) // 100), int(max(xs) // 100) + 1) for j in range(int(min(zs) // 100), int(max(zs) // 100) + 1)
                             for x, z in grid.get((i, j), ()) if inside(x, z, r))
                want = max(0, want - mapped * 2)
            for _ in range(want):
                x, z = prnd.uniform(min(xs), max(xs)), prnd.uniform(min(zs), max(zs))
                if inside(x, z, r): tiles.at(math.floor(x / TILE), math.floor(z / TILE))['trees'].append([round(x, 1), round(z, 1)])


def flat(pts, nd=1):
    return [round(v, nd) for p in pts for v in p]


def chunks_of(line, step=350):
    """Quebra linhas longas (costa, avenidas) para não replicá-las inteiras em dezenas de blocos."""
    part, acc = [line[0]], 0
    for p in line[1:]:
        acc += dist(part[-1], p); part.append(p)
        if acc >= step:
            yield part
            part, acc = [p], 0
    if len(part) > 1: yield part


def flood_sea(mask, coast, px):
    """
    [2026-12-29] Criado: decide terra/mar por VOTO em cada região separada pela linha de costa — Rafael Brito
    No OSM a água fica à direita do sentido da linha: cada segmento vota "mar" à direita e "terra" à esquerda.
    Região vira mar só se os votos de mar vencerem, então sementes erradas em quinas não contaminam nada.
    """
    W, H = mask.size
    wall = Image.new('L', (W, H), 0)
    wd = ImageDraw.Draw(wall)
    for line in coast: wd.line([px(p) for p in line], fill=255, width=3)
    labels, n = ndimage.label(np.asarray(wall) == 0)
    votes = np.zeros(n + 1)
    for line in coast:
        for (ax, az), (bx, bz) in zip(line, line[1:]):
            L = math.hypot(bx - ax, bz - az)
            if L < 3: continue
            nx, nz = -(bz - az) / L * 7, (bx - ax) / L * 7
            for sign in (1, -1):
                x, y = px(((ax + bx) / 2 + nx * sign, (az + bz) / 2 + nz * sign))
                if 0 <= x < W and 0 <= y < H: votes[labels[int(y), int(x)]] += sign * L
    votes[0] = 0
    sea = votes[labels] > 0
    data = np.array(mask)
    data[sea] = 0
    mask.paste(Image.fromarray(data))


def write_places(elements, roads_raw, bairros):
    """
    [2026-12-29] Criado: praças, parques, shoppings, estádios e principais avenidas para placas, HUD e mapa — Rafael Brito
    """
    found = {}
    for el in elements:
        t = el.get('tags', {})
        name = t.get('name')
        kind = ('shopping' if t.get('shop') == 'mall' else 'estadio' if t.get('leisure') == 'stadium' else
                'praca' if t.get('place') == 'square' or (name or '').startswith('Praça') else
                'parque' if t.get('leisure') == 'park' else None)
        if not name or not kind: continue
        if name.isupper() or name.startswith(('DA ', 'Rua ')) or 'Academia' in name or (kind == 'parque' and ('Shopping' in name or 'Shooping' in name)): continue
        geom = el.get('geometry') or [p for m in el.get('members', []) for p in m.get('geometry', [])]
        if not geom and 'lat' in el: geom = [el]
        if not geom: continue
        pts = [proj(p) for p in geom]
        xs, zs = [p[0] for p in pts], [p[1] for p in pts]
        r = max(max(xs) - min(xs), max(zs) - min(zs)) / 2
        ring = pts[:-1] if len(pts) > 3 and dist(pts[0], pts[-1]) < 0.5 else pts
        item = {'t': kind, 'n': name, 'x': round((min(xs) + max(xs)) / 2), 'z': round((min(zs) + max(zs)) / 2),
                'r': round(r), 'a': round(area(ring)) if len(ring) > 2 else 0}
        key = (kind, name)
        if key not in found or item['r'] > found[key]['r']: found[key] = item

    major, avenues = [], {}
    for el in roads_raw:
        t = el.get('tags', {})
        kind = t.get('highway')
        if kind not in ('motorway', 'trunk', 'primary', 'secondary', 'tertiary') or not el.get('geometry'): continue
        line = [proj(p) for p in el['geometry']]
        s = simplify(line, 4) if len(line) > 4 else line
        rank = 2 if kind in ('motorway', 'trunk', 'primary') else 1 if kind == 'secondary' else 0
        major.append({'r': rank, 'n': t.get('name', ''), 'p': [round(v) for p in s for v in p]})
        name = t.get('name', '')
        if rank and name.startswith(('Avenida', 'Rodovia')): avenues.setdefault(name, []).append(line)
    # Placas de avenida: uma a cada ~350 m ao longo de cada nome.
    plates = []
    for name, lines in avenues.items():
        mine = []
        for line in lines:
            for (ax, az), (bx, bz) in zip(line, line[1:]):
                L = math.hypot(bx - ax, bz - az)
                if L < 4: continue
                mx, mz = (ax + bx) / 2, (az + bz) / 2
                if any(math.hypot(mx - x, mz - z) < 350 for x, z in mine): continue
                mine.append((mx, mz))
                plates.append({'n': name, 'x': round(mx - (bz - az) / L * 10, 1), 'z': round(mz + (bx - ax) / L * 10, 1),
                               'a': round(math.atan2(bx - ax, bz - az), 3)})
    with open(os.path.join(OUT, 'places.json'), 'w', encoding='utf-8') as f:
        json.dump({'places': list(found.values()), 'plates': plates, 'bairros': len(bairros)}, f, ensure_ascii=False, separators=(',', ':'))
    with open(os.path.join(OUT, 'major.json'), 'w', encoding='utf-8') as f:
        json.dump(major, f, ensure_ascii=False, separators=(',', ':'))
    kinds = [p['t'] for p in found.values()]
    print('locais', {k: kinds.count(k) for k in sorted(set(kinds))}, 'avenidas', len(avenues), 'placas', len(plates))


def build(raw):
    os.makedirs(raw, exist_ok=True)
    b = '({},{},{},{})'.format(*BBOX)
    water = fetch(raw, 'water', f'way["natural"~"^(water|coastline|beach|sand|reef)$"]{b};relation["natural"="water"]{b};'
                                f'way["waterway"~"^(riverbank|dock)$"]{b};relation["waterway"="riverbank"]{b};')
    roads_raw = fetch(raw, 'roads', 'way["highway"](area.a);')
    land_use = fetch(raw, 'landuse', 'way["leisure"~"^(park|garden)$"](area.a);way["place"="square"](area.a);'
                                     'way["landuse"="grass"](area.a);way["man_made"~"^(breakwater|pier)$"](area.a);node["natural"="tree"](area.a);')
    hoods = fetch(raw, 'bairros', 'relation["boundary"="administrative"]["admin_level"="10"](area.a);', 'out tags center;')
    blds = fetch(raw, 'buildings', 'way["building"](area.a);relation["building"](area.a);')

    green = fetch(raw, 'green', GREEN_QUERY)
    structures = fetch(raw, 'structures', URBAN_QUERY)
    pois = fetch(raw, 'pois', 'nwr["shop"="mall"](area.a);nwr["leisure"="stadium"](area.a);')
    bairros = [[h['tags']['name'], *proj(h['center'])] for h in hoods if h.get('center') and h.get('tags', {}).get('name')]
    hood_of = lambda x, z: min(bairros, key=lambda q: (q[1] - x) ** 2 + (q[2] - z) ** 2)[0] if bairros else ''

    hw, hh = (BBOX[3] - BBOX[1]) * KX / 2, (BBOX[2] - BBOX[0]) * KZ / 2
    half = math.ceil(max(hw, hh) / TILE) * TILE

    # ---------- Máscara terra/água da cidade (2 m/px) ----------
    W, H = int(2 * hw / RES), int(2 * hh / RES)
    px = lambda p: ((p[0] + hw) / RES, (p[1] + hh) / RES)
    mask = Image.new('L', (W, H), 255)
    d = ImageDraw.Draw(mask)
    coast, shores = [], []
    for el in water:
        t = el.get('tags', {})
        if t.get('natural') == 'water' or t.get('waterway') in ('riverbank', 'dock'):
            for r in rings_of(el, proj): d.polygon([px(p) for p in r], fill=0); shores.append(r)
        elif t.get('natural') == 'coastline' and el.get('geometry'):
            coast.append([proj(p) for p in el['geometry']])
    flood_sea(mask, coast, px)
    shores += coast
    # [2026-12-29] Removido: flood fill a partir de sementes por segmento — uma única semente do lado errado
    # (quina da costa) alagava todo o sul do Recife.
    d = ImageDraw.Draw(mask)

    tiles = Tiles()
    is_water = lambda p: mask.getpixel((min(W - 1, max(0, int(px(p)[0]))), min(H - 1, max(0, int(px(p)[1]))))) < 128
    elevated = bridges(roads_raw, proj, WIDTH, is_water, OUT)
    arenas = stadiums(pois, proj, OUT)                       # contornos: nada de prédio, rua ou quadra lá dentro
    # [2026-12-29] Criado: shoppings próprios, cercas, muros, meio-fios e estacionamentos — Rafael Brito
    os.makedirs(OUT, exist_ok=True)
    malls = urban(structures, green, roads_raw, proj, WIDTH, is_water, OUT)
    for el in roads_raw:
        t = el.get('tags', {})
        kind = t.get('highway')
        if kind not in WIDTH or t.get('tunnel') is not None or not el.get('geometry'): continue
        line = [proj(p) for p in el['geometry']]
        if all(in_any(x, z, arenas) for x, z in line): continue
        bridge = 1 if t.get('bridge') not in (None, 'no') else 0
        wd = WIDTH[kind]
        cobble = 1 if t.get('surface') in ('cobblestone', 'sett', 'paving_stones', 'unhewn_cobblestone') else 0
        high = 1 if el['id'] in elevated else 0
        if bridge and not high: d.line([px(p) for p in line], fill=255, width=max(3, int((wd + 5) / RES)), joint='curve')
        for part in chunks_of(line):
            tiles.spread('roads', part, {'p': flat(part), 'w': wd, 'b': bridge, 'k': kind, 'c': cobble, 'e': high, 'n': t.get('name', '')}, pad=wd)

    for el in water + land_use:
        t = el.get('tags', {})
        if el['type'] == 'node':
            if t.get('natural') == 'tree':
                x, z = proj(el); tiles.at(math.floor(x / TILE), math.floor(z / TILE))['trees'].append([x, z])
            continue
        if t.get('man_made') in ('breakwater', 'pier') or t.get('natural') == 'reef':
            g = el.get('geometry') or []
            if len(g) > 1:
                line = [proj(p) for p in g]
                if t.get('man_made'): d.line([px(p) for p in line], fill=255, width=6, joint='curve')
                for part in chunks_of(line): tiles.spread('stone', part, flat(part))
            continue
        for r in rings_of(el, proj):
            s = simplify(r)
            if t.get('natural') in ('beach', 'sand'): tiles.spread('sand', s, flat(s)); d.polygon([px(p) for p in r], fill=255)
    areas = write_green(tiles, green)
    for line in shores:
        for part in chunks_of(simplify(line, 0.8) if len(line) > 4 else line): tiles.spread('shores', part, flat(part), pad=0)

    # ---------- Prédios ----------
    # Grade da linha de costa para medir distância sem varrer todos os pontos por prédio.
    cg = {}
    for line in coast:
        for p in line: cg.setdefault((int(p[0] // 300), int(p[1] // 300)), []).append(p)

    def coast_d(x, z):
        i, j = int(x // 300), int(z // 300)
        return min((math.hypot(x - a, z - c) for di in (-1, 0, 1) for dj in (-1, 0, 1) for a, c in cg.get((i + di, j + dj), ())), default=1e9)

    rnd = random.Random(1537)
    count = 0
    for el in blds:
        t = el.get('tags', {})
        nm = t.get('name', '')
        for r in rings_of(el, proj):
            if dist(r[0], r[-1]) < 0.5: r = r[:-1]
            if len(r) < 3: continue
            a = area(r)
            if a < 14: continue
            r = simplify(r)
            cx, cz = sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)
            if t.get('building') == 'stadium' or in_any(cx, cz, arenas): continue
            bairro = hood_of(cx, cz)
            st = classify(nm, t, a)
            h = height_of(t, a, bairro, coast_d(cx, cz) if bairro in ('Boa Viagem', 'Pina') else 1e9, rnd)
            if in_any(cx, cz, malls): continue              # depois do sorteio: os vizinhos mantêm a mesma altura
            if st is None: st = MODERNO if h > 16 else (SOBRADO if bairro in ('Recife', 'Santo Antônio', 'São José', 'Boa Vista') else CASA)
            if st == FORTE: h = 7
            if st in (ARMAZEM, MERCADO): h = 9
            if st == NOBRE: h = max(h, 15)
            if st == IGREJA: h = max(h, 13)
            rc = rects_of(r, 16 if a > 900 else 6)
            if not rc: continue
            item = {'p': flat(r), 'h': round(h, 1), 's': st, 'r': rc, 'c': collision_of(r)}
            tag = NAMED.get(nm.lower())
            if tag: item['t'] = tag
            tiles.at(math.floor(cx / TILE), math.floor(cz / TILE))['buildings'].append(item)
            count += 1

    # ---------- Árvores de parque ----------
    plant_trees(tiles, areas)
    for tile in tiles.values():
        for kind in ('trees', 'courts'): tile[kind] = [q for q in tile[kind] if not in_any(q[0], q[1], arenas)]

    os.makedirs(OUT, exist_ok=True)
    write_places(green + pois, roads_raw, bairros)

    os.makedirs(OUT, exist_ok=True)
    # ---------- Gravação ----------
    os.makedirs(os.path.join(OUT, 't'), exist_ok=True)
    mask.resize((int(2 * hw / COARSE), int(2 * hh / COARSE)), Image.BILINEAR).point(lambda v: 255 if v > 127 else 0).save(
        os.path.join(OUT, 'land.png'), optimize=True)
    n = int(TILE / RES)
    keys, skyline = [], []
    for (i, j), tile in sorted(tiles.items()):
        x0, z0 = i * TILE, j * TILE
        if x0 + TILE <= -hw or x0 >= hw or z0 + TILE <= -hh or z0 >= hh: continue
        left, top = int((x0 + hw) / RES), int((z0 + hh) / RES)
        sub = mask.crop((left, top, left + n, top + n))
        # Fora do retângulo o recorte vem preto (água); replica a borda como terra para não abrir um "mar" falso no interior.
        if left < 0 or top < 0 or left + n > W or top + n > H:
            sub = Image.new('L', (n, n), 255)
            sub.paste(mask.crop((max(0, left), max(0, top), min(W, left + n), min(H, top + n))), (max(0, -left), max(0, -top)))
        sub.save(os.path.join(OUT, 't', f'{i}_{j}.png'), optimize=True)
        with open(os.path.join(OUT, 't', f'{i}_{j}.json'), 'w', encoding='utf-8') as f:
            json.dump(tile, f, ensure_ascii=False, separators=(',', ':'))
        keys.append([i, j])
        big = sorted(tile['buildings'], key=lambda q: -(q['h'] * q['r'][0][2] * q['r'][0][3]))[:28]
        skyline.append([[round(q['r'][0][0]), round(q['r'][0][1]), round(q['r'][0][2] * 2), round(q['r'][0][3] * 2), round(q['h']),
                         round(q['r'][0][4], 2)] for q in big])
    index = {'tile': TILE, 'half': half, 'hw': round(hw, 1), 'hh': round(hh, 1), 'origin': [MLAT, MLON], 'tiles': keys, 'skyline': skyline,
             'bairros': [[q[0], round(q[1]), round(q[2])] for q in bairros]}
    with open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8') as f: json.dump(index, f, ensure_ascii=False, separators=(',', ':'))
    size = sum(os.path.getsize(os.path.join(OUT, 't', f)) for f in os.listdir(os.path.join(OUT, 't')))
    print('blocos', len(keys), 'prédios', count, 'bairros', len(bairros), 'MB', size // 1048576, 'half', half)


if __name__ == '__main__':
    build(sys.argv[1] if len(sys.argv) > 1 else '.')
