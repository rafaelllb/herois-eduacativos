# [2026-12-29] Criado: converte dados do OpenStreetMap nos mapas do Recife usados pelo jogo — Rafael Brito
# [2026-12-29] Alterado: os mapas Centro/Boa Viagem foram substituídos pela cidade inteira (recife_city.py);
#  este módulo segue como biblioteca de geometria (contornos, retângulos, colisão).
# Uso antigo:  python tools/recife_build.py <pasta_com_os_json_brutos>
#   A pasta deve ter centro.json / boaviagem.json (Overpass "out geom"). Se faltar algum, é baixado.
# Saída: public/recife/<mapa>.json + <mapa>_mask.png (terra=branco, água=preto)
# Dados (c) contribuidores do OpenStreetMap, licença ODbL — a atribuição aparece no menu do jogo.
# Decisões:
#  - Coordenadas em metros, origem no centro da área: x = leste, z = SUL (no three.js, -Z é o norte).
#  - Visual usa o contorno real do prédio; a colisão ('c') coincide com ele: prédio retangular = 1 caixa girada;
#    irregular = uma parede fina por aresta + retângulos internos para o piso do telhado.
#  - 'r' (retângulos aproximados) serve só para posicionar torres/frontões dos cartões-postais.
#  - Alturas reais quando o OSM informa; senão, estimadas por bairro/área (ver height_of).
import json, math, os, random, sys, urllib.parse, urllib.request
from PIL import Image, ImageDraw

LAT0 = -8.064
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 110600
MAPS = {  # sul, oeste, norte, leste
    'centro': (-8.0760, -34.8870, -8.0525, -34.8665),
    'boaviagem': (-8.1300, -34.9060, -8.1120, -34.8880),
}
RES = 2.0  # metros por pixel da máscara
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'recife')


def download(name, path):
    s, w, n, e = MAPS[name]
    b = f'({s},{w},{n},{e})'
    q = (f'[out:json][timeout:120];(way["building"]{b};relation["building"]{b};way["highway"]{b};'
         f'way["natural"~"water|coastline|beach|sand|reef"]{b};relation["natural"="water"]{b};way["waterway"]{b};'
         f'relation["waterway"]{b};way["leisure"~"park|garden"]{b};way["place"="square"]{b};'
         f'way["man_made"~"breakwater|pier|tower|lighthouse"]{b};way["landuse"="grass"]{b};node["natural"="tree"]{b};'
         f'node["historic"]{b};node["tourism"~"attraction|artwork|museum"]{b};way["tourism"]{b};way["historic"]{b};);out geom;')
    req = urllib.request.Request('https://overpass-api.de/api/interpreter', data=urllib.parse.urlencode({'data': q}).encode(),
                                 headers={'User-Agent': 'webline-game-dev/0.1'})
    with urllib.request.urlopen(req, timeout=180) as r, open(path, 'wb') as f:
        f.write(r.read())


def rings_of(el, proj):
    """Anéis externos de um way/relation; costura membros soltos de multipolígonos."""
    if el['type'] == 'way':
        g = [proj(p) for p in el.get('geometry', [])]
        return [g] if len(g) > 2 and dist(g[0], g[-1]) < 0.5 else []
    parts = [[proj(p) for p in m['geometry']] for m in el.get('members', []) if m.get('role') == 'outer' and m.get('geometry')]
    rings = []
    while parts:
        r = parts.pop()
        grown = True
        while grown and dist(r[0], r[-1]) > 0.5:
            grown = False
            for i, s in enumerate(parts):
                if dist(r[-1], s[0]) < 0.5: r = r + s[1:]
                elif dist(r[-1], s[-1]) < 0.5: r = r + s[::-1][1:]
                else: continue
                parts.pop(i); grown = True; break
        if len(r) > 2: rings.append(r)
    return rings


def dist(a, b): return math.hypot(a[0] - b[0], a[1] - b[1])


def area(r):
    return abs(sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r)))) / 2


def inside(x, z, r):
    c = False
    for i in range(len(r)):
        (x1, z1), (x2, z2) = r[i], r[i - 1]
        if (z1 > z) != (z2 > z) and x < (x2 - x1) * (z - z1) / (z2 - z1) + x1: c = not c
    return c


def simplify(r, eps=0.6):
    """Remove vértices quase colineares (reduz triângulos sem mudar a silhueta)."""
    out = list(r)
    i = 0
    while len(out) > 4 and i < len(out):
        a, b, c = out[i - 1], out[i], out[(i + 1) % len(out)]
        L = dist(a, c) or 1e-9
        if abs((c[0] - a[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (c[1] - a[1])) / L < eps: out.pop(i)
        else: i += 1
    return out


def rects_of(ring, max_rects=6, strict=False):
    """Cobre o polígono com poucos retângulos alinhados à direção dominante das paredes."""
    sx = sz = 0.0
    for i in range(len(ring)):
        dx, dz = ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]
        a, L = math.atan2(dz, dx) * 4, math.hypot(dx, dz)
        sx += math.cos(a) * L; sz += math.sin(a) * L
    ang = math.atan2(sz, sx) / 4
    c, s = math.cos(ang), math.sin(ang)
    loc = [(x * c + z * s, -x * s + z * c) for x, z in ring]
    x0, x1 = min(p[0] for p in loc), max(p[0] for p in loc)
    z0, z1 = min(p[1] for p in loc), max(p[1] for p in loc)
    cell = max(1.0, min(4.0, math.sqrt(area(ring)) / 10))
    nx, nz = max(1, round((x1 - x0) / cell)), max(1, round((z1 - z0) / cell))
    cw, ch = (x1 - x0) / nx, (z1 - z0) / nz
    if strict:   # célula só conta se estiver INTEIRA dentro (nunca sobra para fora da parede)
        grid = [[all(inside(x0 + (i + a) * cw, z0 + (j + b) * ch, loc) for a in (.02, .98) for b in (.02, .98)) for i in range(nx)] for j in range(nz)]
    else:
        grid = [[inside(x0 + (i + .5) * cw, z0 + (j + .5) * ch, loc) for i in range(nx)] for j in range(nz)]
    total = sum(map(sum, grid))
    out, covered = [], 0
    while total and covered < total * 0.93 and len(out) < max_rects:
        best = (0, 0, 0, 0, 0)  # área, i0, j0, i1, j1 (maior retângulo de células livres)
        h = [0] * nx
        for j in range(nz):
            h = [h[i] + 1 if grid[j][i] else 0 for i in range(nx)]
            st = []
            for i in range(nx + 1):
                v = h[i] if i < nx else 0
                start = i
                while st and st[-1][1] >= v:
                    start, hv = st.pop()
                    if hv * (i - start) > best[0]: best = (hv * (i - start), start, j - hv + 1, i, j + 1)
                st.append((start, v))
        if not best[0]: break
        _, i0, j0, i1, j1 = best
        for j in range(j0, j1):
            for i in range(i0, i1): grid[j][i] = False
        covered += best[0]
        lx, lz = x0 + (i0 + i1) / 2 * cw, z0 + (j0 + j1) / 2 * ch
        out.append([round(lx * c - lz * s, 2), round(lx * s + lz * c, 2), round((i1 - i0) * cw / 2, 2), round((j1 - j0) * ch / 2, 2), round(ang, 4)])
    return out


def collision_of(ring):
    """[cx, cz, meia-largura, meia-profundidade, ângulo, telhado(1)/parede(0)] que seguem o contorno desenhado."""
    best = None
    for i in range(len(ring)):                               # menor retângulo alinhado a alguma aresta
        dx, dz = ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]
        ang = math.atan2(dz, dx); c, s = math.cos(ang), math.sin(ang)
        us = [x * c + z * s for x, z in ring]; vs = [-x * s + z * c for x, z in ring]
        a = (max(us) - min(us)) * (max(vs) - min(vs))
        if best is None or a < best[0]: best = (a, ang, (min(us) + max(us)) / 2, (min(vs) + max(vs)) / 2, (max(us) - min(us)) / 2, (max(vs) - min(vs)) / 2)
    a, ang, u, v, hu, hv = best
    if area(ring) / max(a, 1e-6) > 0.95:                     # praticamente retangular: uma caixa exata
        c, s = math.cos(ang), math.sin(ang)
        return [[round(u * c - v * s, 2), round(u * s + v * c, 2), round(hu, 2), round(hv, 2), round(ang, 4), 1]]
    out = []
    for i in range(len(ring)):
        (ax, az), (bx, bz) = ring[i - 1], ring[i]
        L = math.hypot(bx - ax, bz - az)
        if L < 0.4: continue
        nx, nz = -(bz - az) / L, (bx - ax) / L
        mx, mz = (ax + bx) / 2, (az + bz) / 2
        if inside(mx + nx * 0.15, mz + nz * 0.15, ring): nx, nz = -nx, -nz      # n aponta para fora
        out.append([round(mx - nx * 0.4, 2), round(mz - nz * 0.4, 2), round(L / 2, 2), 0.4, round(math.atan2(bz - az, bx - ax), 4), 0])
    return out + [r + [1] for r in rects_of(ring, 8, strict=True)]


# Estilos de fachada (espelhados em src/recife/buildings.js)
SOBRADO, MODERNO, IGREJA, ARMAZEM, FORTE, MERCADO, NOBRE, CASA = range(8)
NAMED = {'torre malakoff': 'malakoff', 'mercado de são josé': 'mercado', 'teatro santa isabel': 'teatro', 'teatro de santa isabel': 'teatro',
         'palácio do campo das princesas': 'palacio', 'forte das cinco pontas': 'forte', 'forte do brum': 'brum',
         'basílica de nossa senhora da penha': 'penha', 'paço do frevo': 'frevo', 'sinagoga kahal-zur-israel': 'sinagoga'}


def classify(name, tags, a):
    n = name.lower()
    kind = tags.get('building', '')
    if 'forte' in n and ('historic' in tags or kind): return FORTE
    if 'mercado de são josé' in n: return MERCADO
    if kind in ('church', 'cathedral', 'chapel') or any(k in n for k in ('igreja', 'basílica', 'capela', 'matriz', 'concatedral')): return IGREJA
    if any(k in n for k in ('palácio', 'teatro santa', 'teatro de santa', 'tribunal de justiça', 'liceu', 'gabinete português', 'casa da cultura')): return NOBRE
    if kind == 'warehouse' or 'armazém' in n: return ARMAZEM
    return None


def height_of(name, tags, a, cx, cz, rnd, coast_d):
    try:
        if 'height' in tags: return float(tags['height'].split()[0].replace(',', '.'))
        if 'building:levels' in tags: return float(tags['building:levels']) * 3.1 + 1
    except ValueError: pass
    if name == 'boaviagem':
        if 180 < a < 2200:
            if coast_d < 260: return rnd.uniform(36, 90)          # paredão de torres da orla
            return rnd.uniform(24, 60) if rnd.random() < 0.4 else rnd.uniform(6, 14)
        return rnd.uniform(4, 9)
    old_town = cx > -60                                           # Bairro do Recife (ilha): sobrados baixos
    if a > 1500: return rnd.uniform(8, 14)
    if not old_town and a > 260 and rnd.random() < 0.2: return rnd.uniform(24, 48)   # edifícios de Santo Antônio/Boa Vista
    return rnd.uniform(7, 13) if a > 60 else rnd.uniform(4, 7)


def build(name, raw_dir):
    path = os.path.join(raw_dir, name + '.json')
    if not os.path.exists(path): download(name, path)
    with open(path, encoding='utf-8') as f: els = json.load(f)['elements']
    s, w, n, e = MAPS[name]
    mlat, mlon = (s + n) / 2, (w + e) / 2
    proj = lambda p: (round((p['lon'] - mlon) * KX, 2), round((mlat - p['lat']) * KZ, 2))
    half = math.ceil(max((e - w) * KX, (n - s) * KZ) / 2)
    size = int(2 * half / RES)
    px = lambda p: ((p[0] + half) / RES, (p[1] + half) / RES)
    rnd = random.Random(1537 if name == 'centro' else 1710)

    # ---------- Máscara terra/água ----------
    mask = Image.new('L', (size, size), 255)
    d = ImageDraw.Draw(mask)
    coast, shores = [], []
    for el in els:
        t = el.get('tags', {})
        if t.get('natural') == 'water' or t.get('waterway') in ('riverbank', 'dock'):
            for r in rings_of(el, proj): d.polygon([px(p) for p in r], fill=0); shores.append(r)
        elif t.get('natural') == 'coastline':
            coast.append([proj(p) for p in el['geometry']])
    for line in coast: d.line([px(p) for p in line], fill=128, width=2)
    for line in coast:
        shores.append(line)
        for i in range(1, len(line)):
            (ax, az), (bx, bz) = line[i - 1], line[i]
            L = math.hypot(bx - ax, bz - az)
            if L < 3: continue
            # No OSM a água fica à DIREITA do sentido da linha de costa.
            q = px(((ax + bx) / 2 - (bz - az) / L * 6, (az + bz) / 2 + (bx - ax) / L * 6))
            q = (int(q[0]), int(q[1]))
            if 0 <= q[0] < size and 0 <= q[1] < size and mask.getpixel(q) == 255: ImageDraw.floodfill(mask, q, 0)
    mask = mask.point(lambda v: 255 if v == 255 else 0)
    d = ImageDraw.Draw(mask)

    roads, green, sand, plazas, trees, stone, poi = [], [], [], [], [], [], []
    WIDTH = {'primary': 14, 'secondary': 12, 'tertiary': 10, 'residential': 7, 'unclassified': 7, 'service': 4.5, 'living_street': 6,
             'pedestrian': 7, 'trunk': 16, 'primary_link': 8, 'footway': 2.5, 'cycleway': 2.5, 'path': 2}
    for el in els:
        t = el.get('tags', {})
        if el['type'] == 'node':
            p = proj(el)
            if t.get('natural') == 'tree': trees.append([p[0], p[1]])
            elif t.get('name'): poi.append([t['name'], p[0], p[1]])
            continue
        if 'highway' in t and t['highway'] in WIDTH and t.get('tunnel') is None and el.get('geometry'):
            line = [proj(p) for p in el['geometry']]
            bridge = 1 if t.get('bridge') not in (None, 'no') else 0
            wd = WIDTH[t['highway']]
            roads.append({'p': [v for p in line for v in p], 'w': wd, 'b': bridge, 'k': t['highway'], 'c': 1 if t.get('surface') in ('cobblestone', 'sett', 'paving_stones', 'unhewn_cobblestone') else 0, 'n': t.get('name', '')})
            if bridge: d.line([px(p) for p in line], fill=255, width=max(3, int((wd + 5) / RES)), joint='curve')
        ring = rings_of(el, proj) if ('building' not in t) else []
        for r in ring:
            flat = [round(v, 1) for p in simplify(r) for v in p]
            if t.get('natural') in ('beach', 'sand'): sand.append(flat); d.polygon([px(p) for p in r], fill=255)
            elif t.get('leisure') in ('park', 'garden') or t.get('landuse') == 'grass': green.append(flat)
            elif t.get('place') == 'square': plazas.append(flat)
        if t.get('man_made') in ('breakwater', 'pier') or t.get('natural') == 'reef':
            g = el.get('geometry') or []
            if len(g) > 1:
                line = [proj(p) for p in g]
                stone.append([v for p in line for v in p])
                if t.get('man_made'): d.line([px(p) for p in line], fill=255, width=6, joint='curve')

    # Distância à costa (grade grossa) para decidir a altura das torres da orla.
    pts = [p for line in coast for p in line]
    coast_d = lambda x, z: min((math.hypot(x - a, z - b) for a, b in pts), default=1e9)

    buildings = []
    for el in els:
        t = el.get('tags', {})
        if 'building' not in t: continue
        nm = t.get('name', '')
        for r in rings_of(el, proj):
            if dist(r[0], r[-1]) < 0.5: r = r[:-1]
            if len(r) < 3: continue
            a = area(r)
            cx, cz = sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)
            if a < 14 or abs(cx) > half or abs(cz) > half: continue
            r = simplify(r)
            tag = NAMED.get(nm.lower())
            st = classify(nm, t, a)
            h = height_of(name, t, a, cx, cz, rnd, coast_d(cx, cz) if name == 'boaviagem' else 0)
            if st is None: st = MODERNO if h > 16 else (SOBRADO if name == 'centro' else CASA)
            if st == FORTE: h = 7
            if st == ARMAZEM: h = 9
            if st == MERCADO: h = 9
            if st == NOBRE: h = max(h, 15)
            if st == IGREJA: h = max(h, 13)
            b = {'p': [round(v, 1) for p in r for v in p], 'h': round(h, 1), 's': st, 'r': rects_of(r, 16 if a > 900 else 6), 'c': collision_of(r)}
            if tag: b['t'] = tag
            if nm: b['n'] = nm
            if b['r']: buildings.append(b)

    parks_rnd = random.Random(99)
    for g in green:
        ring = [(g[i], g[i + 1]) for i in range(0, len(g), 2)]
        xs, zs = [p[0] for p in ring], [p[1] for p in ring]
        for _ in range(min(60, int(area(ring) / 140))):
            x, z = parks_rnd.uniform(min(xs), max(xs)), parks_rnd.uniform(min(zs), max(zs))
            if inside(x, z, ring): trees.append([round(x, 1), round(z, 1)])

    os.makedirs(OUT, exist_ok=True)
    mask.save(os.path.join(OUT, name + '_mask.png'), optimize=True)
    data = {'half': half, 'origin': [mlat, mlon], 'buildings': buildings, 'roads': roads, 'green': green, 'sand': sand, 'plazas': plazas,
            'trees': trees, 'stone': stone, 'shores': [[round(v, 1) for p in simplify(l, 0.8) for v in p] for l in shores], 'poi': poi}
    with open(os.path.join(OUT, name + '.json'), 'w', encoding='utf-8') as f: json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    print(name, 'half', half, 'prédios', len(buildings), 'caixas', sum(len(b['c']) for b in buildings), 'ruas', len(roads), 'árvores', len(trees),
          'KB', os.path.getsize(os.path.join(OUT, name + '.json')) // 1024)


if __name__ == '__main__':
    raw = sys.argv[1] if len(sys.argv) > 1 else '.'
    for m in MAPS: build(m, raw)
