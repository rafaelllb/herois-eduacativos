# [2026-12-29] Criado: shoppings, cercas, muros, meio-fios e estacionamentos do OpenStreetMap — Rafael Brito
# Fidelidade: contorno e posição vêm do mapa. Altura usa o OSM quando informada; cores, número de pavimentos
# ausente e desenho da fachada são SUPOSIÇÕES (tabela MALLS). Cerca que não está mapeada não é inventada.
# Saída: public/recife/city/urban.json (cidade inteira; carregado uma vez pelo jogo).
import json, math, os
from shapely.geometry import Polygon
from shapely.ops import unary_union
from recife_build import rings_of, inside, simplify, area, rects_of, collision_of, dist

FETCH = ('way["barrier"~"^(fence|wall|hedge|retaining_wall|guard_rail|bollard)$"](area.a);node["barrier"="gate"](area.a);'
         'nwr["amenity"="parking"](area.a);node["entrance"](area.a);nwr["shop"="mall"](area.a);'
         'way["building"~"^(retail|mall|commercial)$"]["name"](area.a);way["building:part"](area.a);')

# Nome no OSM -> (rótulo do letreiro, pavimentos se o OSM não informar, cor da parede, cor de destaque)
MALLS = {
    'Shopping Recife': ('SHOPPING RECIFE', 3, '#e9e2d3', '#0f6f86'),
    'Shopping RioMar': ('RIOMAR', 4, '#dfe6ea', '#1c4f8f'),
    'Shopping Tacaruna': ('TACARUNA', 3, '#efd9bc', '#b4552f'),
    'Shopping Boa Vista': ('SHOPPING BOA VISTA', 4, '#ece6da', '#1f5fa8'),
    'Shopping Plaza': ('PLAZA', 4, '#e6ddcc', '#2f6f5a'),
    'Shopping Parnamirim': ('PARNAMIRIM', 3, '#e8e2d6', '#8a3a6a'),
}
FLOOR = 5.0                      # m por pavimento de shopping


def _geom(el, proj):
    return [proj(p) for p in el.get('geometry') or [q for m in el.get('members', []) for q in m.get('geometry', [])]]


class Roads:
    """Grade de trechos de rua para abrir vãos em cercas e meio-fios."""
    def __init__(self, roads, proj, widths):
        self.cells = {}
        for el in roads:
            kind = el.get('tags', {}).get('highway')
            if kind not in widths or not el.get('geometry'): continue
            line = [proj(p) for p in el['geometry']]
            for a, b in zip(line, line[1:]):
                seg = (a, b, widths[kind] / 2)
                for i in range(int((min(a[0], b[0]) - 12) // 40), int((max(a[0], b[0]) + 12) // 40) + 1):
                    for j in range(int((min(a[1], b[1]) - 12) // 40), int((max(a[1], b[1]) + 12) // 40) + 1):
                        self.cells.setdefault((i, j), []).append(seg)

    def on(self, x, z, margin):
        for (ax, az), (bx, bz), half in self.cells.get((int(x // 40), int(z // 40)), ()):
            dx, dz = bx - ax, bz - az
            t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz or 1)))
            if math.hypot(x - ax - dx * t, z - az - dz * t) < half + margin: return True
        return False


def _pieces(line, step=3.0):
    """Quebra a linha em trechos curtos: (meio_x, meio_z, comprimento, ângulo)."""
    for (ax, az), (bx, bz) in zip(line, line[1:]):
        L = math.hypot(bx - ax, bz - az)
        if L < 0.3: continue
        n = max(1, math.ceil(L / step))
        for k in range(n):
            t = (k + 0.5) / n
            yield ax + (bx - ax) * t, az + (bz - az) * t, L / n, math.atan2(bz - az, bx - ax)


def _piece(x, z, L, a):
    return [round(x, 1), round(z, 1), round(L, 2), round(a, 3)]


def mall_list(elements, proj):
    """Shoppings com contorno próprio. @returns lista para urban.json (e anéis a retirar dos prédios comuns)."""
    out, seen = [], set()
    for el in elements:
        t = el.get('tags', {})
        cfg = MALLS.get(t.get('name'))
        if not cfg or t.get('shop') != 'mall' or el['type'] == 'node' or (el['type'], el['id']) in seen: continue
        seen.add((el['type'], el['id']))
        label, levels, wall, accent = cfg
        for ring in rings_of(el, proj):
            if dist(ring[0], ring[-1]) < 0.5: ring = ring[:-1]
            if len(ring) < 3 or area(ring) < 900: continue
            ring = simplify(ring)
            try: h = float(t['height']) if 'height' in t else float(t.get('building:levels', levels)) * FLOOR + 3
            except ValueError: h = levels * FLOOR + 3
            h = max(h, 2 * FLOOR)
            out.append({'n': label, 'h': round(h, 1), 'wall': wall, 'accent': accent, 'p': [round(v, 1) for p in ring for v in p],
                        'ring': ring, 'c': collision_of(ring), 'r': rects_of(ring, 14, strict=True), 'doors': []})
    return out


def carve(malls, deck_rings):
    """
    [2026-12-29] Criado: recorta do shopping os edifícios-garagem que o contorno do OSM engloba — Rafael Brito
    Sem isso as garagens ficavam escondidas dentro do bloco e o conjunto parecia um volume único e plano.
    Define contorno final, pátios internos (holes), colisão e o volume elevado (cinema/casa de máquinas: suposição).
    """
    for m in malls:
        whole = Polygon(m['ring']).buffer(0)
        cut = [Polygon(r).buffer(1.0, join_style=2) for r in deck_rings if Polygon(r).buffer(0).intersects(whole)]
        shape = whole.difference(unary_union(cut)) if cut else whole
        parts = sorted(getattr(shape, 'geoms', [shape]), key=lambda g: -g.area)
        shape = parts[0].simplify(0.6)
        ring = list(shape.exterior.coords)[:-1]
        holes = [list(i.coords)[:-1] for i in shape.interiors]
        rects = [r for r in rects_of(ring, 16, strict=True)
                 if shape.buffer(1.5).covers(Polygon(_corners(r)))]                 # nada de teto sobre os vãos
        walls = [c for c in collision_of(ring) if not c[5]]
        for hole in holes: walls += [c for c in collision_of(hole) if not c[5]]
        m.update(ring=ring, p=[round(v, 1) for p in ring for v in p], holes=[[round(v, 1) for p in h for v in p] for h in holes],
                 r=rects, c=walls + [r + [1] for r in rects])
        m['doors'] = [d for d in m['doors'] if shape.exterior.distance(Polygon(_corners([d[0], d[1], 1, 1, 0])).centroid) < 4]
        if rects:
            cx, cz, hx, hz, a = max(rects, key=lambda r: r[2] * r[3])
            m['block'] = [cx, cz, round(hx * 0.45, 1), round(hz * 0.6, 1), a, 6.0]


def _corners(r):
    cx, cz, hx, hz, a = r[:5]
    c, s = math.cos(a), math.sin(a)
    return [(cx + x * c - z * s, cz + x * s + z * c) for x, z in ((-hx, -hz), (hx, -hz), (hx, hz), (-hx, hz))]


def urban(structures, green, roads_raw, proj, widths, is_water, out_dir):
    """Grava urban.json. @returns anéis cujos prédios comuns devem sair (shoppings e edifícios-garagem)."""
    roads = Roads(roads_raw, proj, widths)
    gates = [proj(e) for e in structures if e['type'] == 'node' and e.get('tags', {}).get('barrier') == 'gate']
    ggrid = {}
    for x, z in gates: ggrid.setdefault((int(x // 20), int(z // 20)), []).append((x, z))
    near_gate = lambda x, z, r: any(math.hypot(x - a, z - b) < r for i in (-1, 0, 1) for j in (-1, 0, 1)
                                    for a, b in ggrid.get((int(x // 20) + i, int(z // 20) + j), ()))

    malls = mall_list(structures, proj)
    # Portas: entradas mapeadas sobre o contorno; sem elas, o meio das duas maiores paredes.
    entrances = [proj(e) for e in structures if e['type'] == 'node' and 'entrance' in e.get('tags', {})]
    for m in malls:
        ring = m['ring']
        edges = sorted(((ring[i - 1], ring[i]) for i in range(len(ring))), key=lambda e: -dist(*e))
        for a, b in edges:
            L = dist(a, b)
            if L < 6: continue
            ux, uz = (b[0] - a[0]) / L, (b[1] - a[1]) / L
            mx, mz = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
            nx, nz = -uz, ux
            if inside(mx + nx * 0.3, mz + nz * 0.3, ring): nx, nz = -nx, -nz          # normal para fora
            mapped = [(x, z) for x, z in entrances
                      if -1 < (x - a[0]) * ux + (z - a[1]) * uz < L + 1 and abs((x - a[0]) * nz - (z - a[1]) * nx) < 60
                      and abs((x - a[0]) * nx + (z - a[1]) * nz) < 3]
            for x, z in mapped or ([(mx, mz)] if len(m['doors']) < 2 else []):
                if any(math.hypot(x - d[0], z - d[1]) < 25 for d in m['doors']) or len(m['doors']) >= 6: continue
                m['doors'].append([round(x, 1), round(z, 1), round(math.atan2(nx, nz), 3), round(min(L, 60), 1)])

    decks, deck_rings, lots = [], [], []
    for el in structures:
        t = el.get('tags', {})
        if t.get('amenity') != 'parking' or el['type'] == 'node': continue
        for ring in rings_of(el, proj):
            if dist(ring[0], ring[-1]) < 0.5: ring = ring[:-1]
            if len(ring) < 3 or area(ring) < 250: continue
            ring = simplify(ring)
            flat = [round(v, 1) for p in ring for v in p]
            if t.get('parking') == 'multi-storey' or t.get('building') == 'parking':   # edifício-garagem: lajes abertas
                try: levels = int(float(t.get('building:levels', 4)))
                except ValueError: levels = 4
                decks.append({'p': flat, 'levels': max(2, min(8, levels)), 'r': rects_of(ring, 10, strict=True)})
                deck_rings.append(ring)
            elif 'height' in t and not t.get('building'):              # estacionamento com altura mapeada = garagem
                decks.append({'p': flat, 'levels': max(2, min(8, round(float(t['height']) / 3))), 'r': rects_of(ring, 10, strict=True)})
                deck_rings.append(ring)
            elif t.get('parking') != 'underground' and not t.get('building'):
                cx, cz = sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)
                if any(min(dist((cx, cz), q) for q in m['ring']) < 220 for m in malls):   # só os dos shoppings
                    lots.append({'p': flat, 'ring': ring})
    carve(malls, deck_rings)
    # Vagas: fileiras alinhadas à maior aresta, com corredor; ocupação fixa e determinística.
    cars = []
    for lot in lots:
        ring = lot.pop('ring')
        a, b = max(((ring[i - 1], ring[i]) for i in range(len(ring))), key=lambda e: dist(*e))
        ang = math.atan2(b[1] - a[1], b[0] - a[0]); c, s = math.cos(ang), math.sin(ang)
        us = [x * c + z * s for x, z in ring]; vs = [-x * s + z * c for x, z in ring]
        v, row, n = min(vs) + 3, 0, 0
        while v < max(vs) - 2 and n < 260:
            u = min(us) + 2
            while u < max(us) - 1.5 and n < 260:
                x, z = u * c - v * s, u * s + v * c
                hx, hz = -s * 2.2, c * 2.2
                if inside(x + hx, z + hz, ring) and inside(x - hx, z - hz, ring) and not roads.on(x, z, 1.0) and not is_water((x, z)):
                    seed = (int(x * 7) * 31 + int(z * 7) * 17) % 100
                    if seed < 55: cars.append([round(x, 1), round(z, 1), round(ang + math.pi / 2, 3), seed]); n += 1
                u += 2.8
            row += 1
            v += 5.2 if row % 2 else 11.0                # par de fileiras + corredor

    barriers = {'wall': [], 'fence': [], 'hedge': []}
    posts = []
    kinds = {'wall': 'wall', 'retaining_wall': 'wall', 'fence': 'fence', 'guard_rail': 'fence', 'bollard': 'fence', 'hedge': 'hedge'}
    sources = [(el, kinds.get(el.get('tags', {}).get('barrier'))) for el in structures if el['type'] == 'way']
    # Parques e praças marcados no mapa como cercados (ex.: Parque da Jaqueira) cercam o próprio contorno.
    sources += [(el, kinds.get(el.get('tags', {}).get('barrier'))) for el in green if el['type'] != 'node'
                and el.get('tags', {}).get('leisure') in ('park', 'garden')]
    done = set()
    for el, kind in sources:
        if not kind or (el['type'], el['id']) in done: continue
        done.add((el['type'], el['id']))
        lines = rings_of(el, proj) if el['type'] == 'relation' else [_geom(el, proj)]
        for line in lines:
            if len(line) < 2: continue
            for x, z, L, a in _pieces(line):
                if roads.on(x, z, 0.3) or near_gate(x, z, 2.2) or is_water((x, z)): continue
                barriers[kind].append(_piece(x, z, L, a))
    everything = [p for v in barriers.values() for p in v]
    for x, z in gates:                                   # pilares só nos portões que ficam numa cerca ou muro
        hit = next((p for p in everything if abs(p[0] - x) < 5 and abs(p[1] - z) < 5), None)
        if hit:
            c, s = math.cos(hit[3]), math.sin(hit[3])
            posts += [[round(x + c * k, 1), round(z + s * k, 1)] for k in (-2.2, 2.2)]

    curbs = []                                           # meio-fio elevado no contorno de praças, parques e jardins
    for el in green:
        t = el.get('tags', {})
        if el['type'] == 'node' or not (t.get('place') == 'square' or t.get('leisure') in ('park', 'garden')): continue
        if t.get('barrier'): continue
        for ring in rings_of(el, proj):
            if not 150 < area(ring) < 150000: continue
            for x, z, L, a in _pieces(ring + [ring[0]] if dist(ring[0], ring[-1]) > 0.5 else ring):
                if roads.on(x, z, 0.3) or is_water((x, z)): continue
                curbs.append(_piece(x, z, L, a))

    for m in malls: m.pop('ring')
    data = {'malls': malls, 'decks': decks, 'lots': lots, 'cars': cars, 'curbs': curbs, 'posts': posts, **barriers}
    with open(os.path.join(out_dir, 'urban.json'), 'w', encoding='utf-8') as f: json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    print('shoppings', [(m['n'], m['h'], len(m['doors'])) for m in malls], '\nedifícios-garagem', len(decks), 'pátios', len(lots),
          'carros', len(cars), 'muro', len(barriers['wall']), 'cerca', len(barriers['fence']), 'sebe', len(barriers['hedge']), 'meio-fio', len(curbs))
    mall_rings = [[(m['p'][i], m['p'][i + 1]) for i in range(0, len(m['p']), 2)] for m in malls]
    return mall_rings + deck_rings
