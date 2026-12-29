# [2026-12-29] Criado: estádios do Recife (contorno real do OSM + orientação do gramado) — Rafael Brito
# O OSM descreve o estádio como um "prédio" maciço; aqui o contorno vira dado próprio e o bloco sai da cidade.
import json, os
from recife_build import rings_of, inside

# angle: direção do eixo longo do gramado (graus, x = leste, z = sul). center None = centro do contorno.
# Arruda: gramado mapeado no OSM. Ilha e Aflitos não têm gramado mapeado: eixo tirado da cobertura/aresta lateral.
CONFIG = {
    'Estádio José do Rego Maciel': {'id': 'arruda', 'angle': 90, 'center': (5222, -1748)},
    'Estádio Adelmar da Costa Carvalho': {'id': 'ilha', 'angle': 65, 'center': None},
    'Estádio Eládio de Barros Carvalho': {'id': 'aflitos', 'angle': 116, 'center': None},
}


def stadiums(pois, proj, out_dir):
    """@returns lista de anéis (contornos) para excluir prédios, ruas internas e quadras; grava stadiums.json."""
    found, rings = [], []
    for el in pois:
        cfg = CONFIG.get(el.get('tags', {}).get('name'))
        if not cfg or el.get('tags', {}).get('leisure') != 'stadium': continue
        ring = max(rings_of(el, proj), key=len)
        xs, zs = [p[0] for p in ring], [p[1] for p in ring]
        cx, cz = cfg['center'] or ((min(xs) + max(xs)) / 2, (min(zs) + max(zs)) / 2)
        found.append({'id': cfg['id'], 'x': round(cx, 1), 'z': round(cz, 1), 'angle': cfg['angle'], 'ring': [round(v, 1) for p in ring for v in p]})
        rings.append(ring)
    missing = {c['id'] for c in CONFIG.values()} - {s['id'] for s in found}
    if missing: print('AVISO: estádios sem contorno no OSM:', missing)
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, 'stadiums.json'), 'w', encoding='utf-8') as f: json.dump(found, f, separators=(',', ':'))
    print('estádios', [s['id'] for s in found])
    return rings


def in_any(x, z, rings):
    return any(inside(x, z, r) for r in rings)
