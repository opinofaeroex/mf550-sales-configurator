"""Component names of the Mist-Fit 550 for the selection labels.

Sources (both from the Mist-Fit 550 assembly app, opinofaeroex/mf550-assembly — the names it shows when a part is
clicked or listed; nothing is invented here):
  * public/assets/unit/assembly.json — part names from the STEP solid names and BOM labels, per GLB node (n2, n64 …);
    STEP instance suffixes are removed ("Clip Nut (6)" -> "Clip Nut", "Hex Flange Bolt (5)-1" -> "Hex Flange Bolt");
  * public/assets/unit/hardware.json — the purchasing names of the hardware and modules. An item whose nodes are all
    the same part renames that part ("NPTA12_locknut" -> "Locknut (NPTA12)"); an item over several different parts
    is their module ("Stage Filter 1 (mechanical filter module)"), shown under the part name.

The HEPA option's element and housing (catalog ASSETS hepa-*: n52, n53, n64, n65) are labelled by the app with the
selected grade; their module name is left out here (see README: engineering confirmation).

    python3 -I pipeline/component_names.py <assembly.json> <hardware.json> data/components/mf550.json
"""
import json, re, sys

asm_path, hw_path, out = sys.argv[1], sys.argv[2], sys.argv[3]
d = json.load(open(asm_path))
hw = json.load(open(hw_path))
HEPA_NODES = {'n52', 'n53', 'n64', 'n65'}

def clean(s):
    s = re.sub(r'-\d+$', '', s.strip())
    s = re.sub(r'\s*\(\d+\)$', '', s)
    return s.strip()

by_node = {row['nodes'][0]: row for row in d['bom'] if row['kind'] == 'part' and len(row['nodes']) == 1}
parts = {}
for p in d['partsList']:
    for n in p['nodes']:
        row = by_node.get(n)
        parts[n] = clean((row and (row.get('label') or row.get('partNumber'))) or p['name'])

names = {n: {'name': v} for n, v in parts.items()}
renamed, grouped = 0, 0
items = hw['items'] if isinstance(hw['items'], list) else list(hw['items'].values())
for it in items:
    nodes = [n for n in it.get('nodes', []) if n in parts]
    if not nodes:
        continue
    if len({parts[n] for n in nodes}) == 1:            # one kind of part: its purchasing name
        for n in nodes:
            names[n]['name'] = it['name']; renamed += 1
    else:                                               # a module of several parts
        for n in nodes:
            if n in HEPA_NODES:
                continue
            names[n]['group'] = it['name']; grouped += 1

json.dump({
    'source': 'opinofaeroex/mf550-assembly: public/assets/unit/assembly.json (STEP solid names, BOM labels) and '
              'public/assets/unit/hardware.json (purchasing names)',
    'model': d['meta']['product'],
    'count': len(names),
    'names': names,
}, open(out, 'w'), indent=1)
print(len(names), 'nodes;', renamed, 'renamed from hardware;', grouped, 'in modules;',
      len({v['name'] for v in names.values()}), 'distinct names')
print(sorted({v['name'] for v in names.values()}))
