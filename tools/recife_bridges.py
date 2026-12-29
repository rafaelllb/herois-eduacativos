# [2026-12-29] Criado: pontes elevadas do Recife (eixo, largura, altura e estilo) a partir do OpenStreetMap — Rafael Brito
# Regras: só ponte sobre água, até 700 m, com as duas cabeceiras em terra (a rampa precisa descer até o chão).
# Viadutos sobre terra continuam no nível da rua: a rampa atravessaria os cruzamentos.
import json, math, os

CARS = ('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'service', 'living_street',
        'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'motorway_link', 'busway')
FOOT = ('footway', 'path', 'pedestrian', 'cycleway')
SIDEWALK = 2.2                                   # o mesmo de roads.js
STYLES = {'Maurício de Nassau': 'nassau', 'Boa Vista': 'boavista', 'Princesa Isabel': 'classic', 'Buarque de Macedo': 'classic',
          'Duarte Coelho': 'classic', 'Ponte Velha': 'classic', 'Limoeiro': 'classic', 'Doze de Setembro': 'classic'}


def length(line):
    return sum(math.dist(a, b) for a, b in zip(line, line[1:]))


def chain(parts):
    """Costura trechos [(linha, ids)] que se encontram nas pontas."""
    parts, done = list(parts), []
    while parts:
        line, ids = parts.pop()
        grown = True
        while grown:
            grown = False
            for i, (o, oid) in enumerate(parts):
                if math.dist(line[-1], o[0]) < 1: line = line + o[1:]
                elif math.dist(line[-1], o[-1]) < 1: line = line + o[::-1][1:]
                elif math.dist(line[0], o[-1]) < 1: line = o + line[1:]
                elif math.dist(line[0], o[0]) < 1: line = o[::-1] + line[1:]
                else: continue
                ids = ids | oid; parts.pop(i); grown = True
                break
        done.append((line, ids))
    return done


def samples(line, step=4):
    for a, b in zip(line, line[1:]):
        n = max(1, int(math.dist(a, b) / step))
        for k in range(n): yield (a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)
    yield line[-1]


def signed_offset(p, line):
    """Distância (com sinal, esquerda/direita) do ponto ao eixo."""
    best = (1e9, 0.0)
    for (ax, az), (bx, bz) in zip(line, line[1:]):
        dx, dz = bx - ax, bz - az
        L = math.hypot(dx, dz)
        if L < 0.1: continue
        t = max(0, min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / (L * L)))
        d = math.hypot(p[0] - ax - dx * t, p[1] - az - dz * t)
        if d < best[0]: best = (d, ((p[0] - ax) * -dz + (p[1] - az) * dx) / L)
    return best


def shift(line, off):
    """Desloca o eixo para o lado (para ficar no meio de duas pistas)."""
    out = []
    for i, p in enumerate(line):
        a, b = line[max(0, i - 1)], line[min(len(line) - 1, i + 1)]
        L = math.dist(a, b) or 1
        out.append((p[0] - (b[1] - a[1]) / L * off, p[1] + (b[0] - a[0]) / L * off))
    return out


def bridges(roads_raw, proj, widths, is_water, out_dir):
    """@returns conjunto de ids dos ways que viraram ponte elevada (grava bridges.json)."""
    groups = {}
    for el in roads_raw:
        t = el.get('tags', {})
        kind = t.get('highway')
        if t.get('bridge') in (None, 'no') or kind not in CARS + FOOT or not el.get('geometry'): continue
        name = t.get('bridge:name') or t.get('name') or ''
        if name.startswith('Viaduto'): continue
        key = (name or f'#{el["id"]}', 'foot' if kind in FOOT else 'car')
        groups.setdefault(key, []).append(([proj(p) for p in el['geometry']], {el['id']}, widths.get(kind, 7)))

    decks = []
    for (name, mode), parts in groups.items():
        width = max(p[2] for p in parts)
        for line, ids in chain([(p[0], p[1]) for p in parts]):
            decks.append({'n': '' if name.startswith('#') else name, 'mode': mode, 'line': line, 'ids': ids, 'w': width})

    # Pistas paralelas (e calçadas de pedestre ao lado) viram um tabuleiro só.
    decks.sort(key=lambda d: (d['mode'] != 'car', -length(d['line'])))
    merged = []
    for d in decks:
        pts = list(samples(d['line']))
        for m in merged:
            offs = [signed_offset(p, m['line']) for p in pts]
            close = [s for dist_, s in offs if dist_ < (m['total'] + d['w']) / 2 + 7]
            if len(close) < 0.8 * len(offs): continue
            off = sum(close) / len(close)
            m['ids'] |= d['ids']
            if d['mode'] == 'car':
                lo, hi = min(-m['total'] / 2, off - d['w'] / 2), max(m['total'] / 2, off + d['w'] / 2)
                m['line'] = shift(m['line'], (lo + hi) / 2); m['total'] = min(34, hi - lo)
            break
        else:
            d['total'] = d['w']
            merged.append(d)

    result, ids = [], set()
    for d in merged:
        line, L = d['line'], length(d['line'])
        if not 18 <= L <= 700: continue
        pts = list(samples(line))
        # A ponta pode cair um pixel dentro do rio (margem da máscara): basta haver terra a até 8 m.
        ashore = lambda q: any(not is_water((q[0] + dx, q[1] + dz)) for dx in (-8, 0, 8) for dz in (-8, 0, 8))
        if sum(is_water(p) for p in pts) < 0.25 * len(pts) or not (ashore(line[0]) and ashore(line[-1])): continue
        car = d['mode'] == 'car'
        half = d['total'] / 2 + (SIDEWALK if car else 0.3)
        style = next((s for k, s in STYLES.items() if k in d['n']), 'modern')
        result.append({'n': d['n'], 's': style, 'car': int(car), 'road': round(d['total'] if car else 0, 1), 'w': round(max(1.8, half), 2),
                       'H': round(min(3.4, max(1.3, L * 0.07)), 2), 'R': round(min(30, L * 0.3), 1),
                       'p': [round(v, 1) for p in line for v in p]})
        ids |= d['ids']
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, 'bridges.json'), 'w', encoding='utf-8') as f: json.dump(result, f, ensure_ascii=False, separators=(',', ':'))
    print('pontes elevadas', len(result), sorted({b['n'] for b in result if b['s'] != 'modern'}))
    return ids
