#!/usr/bin/env python3
"""Display material class of every Mist-Fit 550 part, for the configurator's material system (js/scene/Materials.js).

    python3 -I pipeline/material_classes.py data/components/mf550.json data/components/materials.json

Input: the verified part names (data/components/mf550.json, from the assembly app). A class only says how a part is
DRAWN (powder-coated sheet metal, galvanised steel, aluminium, zinc-plated fastener, rubber, plastic, filter media); it
changes no geometry and no position. The colour of every part stays the colour of its CAD body; the class sets
roughness, metalness and a fine procedural surface (see Materials.js). Parts that match no rule keep class "keep"
(their CAD material, only made physically based).
"""
import json, re, sys

names = json.load(open(sys.argv[1]))['names']
RULES = [  # (class, regex on the verified part name) — first match wins
    ('rubber', r'Gasket|O-ring'),
    ('plastic', r'knob|Actuator Button|Connector hood|Connector Insert|cable gland|L-connector|Sealing nut'),
    ('galv', r'bolt bracket|Bellmouth Support Track|Spring Nut Angle'),
    ('zinc', r'bolt|screw|Screw|nut|Nut|washer|Washer|Locknut'),
    ('alu', r'Rivet|rivet|Impeller Blade|Impeller Shroud|Impeller Back Plate|bellmouth'),
    ('mesh', r'Mesh Filter Media|Perforated Filter Baffle'),
    ('alu', r'Filter Frame Half|Filter Retaining Bar'),
    ('gauge', r'Pressure gauge'),
    ('label', r'Data tag'),
    ('motor', r'Drive Motor'),
    ('media', r'Pleated Filter Element'),
    ('powder', r'Unit Body|Back Panel|Access Door|Gauge box cover|Gauge Box Enclosure|Gauge Mounting Panel|Filter clamp \(packed|Door Frame'),
    ('galv', r'Filter Base|Track Mount Leg|Filter Element Track|Spring Nut Angle|Impeller Bracket Support|Motor mounting bracket|Bellmouth mounting plate|Impeller guard|Pleated Filter Housing Half'),
]
out, counts = {}, {}
for node, v in names.items():
    cls = next((c for c, rx in RULES if re.search(rx, v['name'])), 'keep')
    out[node] = cls; counts[cls] = counts.get(cls, 0) + 1
json.dump({'source': 'pipeline/material_classes.py from data/components/mf550.json (verified part names)',
           'counts': counts, 'classes': out}, open(sys.argv[2], 'w'), indent=1)
print(counts)
print('keep:', sorted({names[n]['name'] for n, c in out.items() if c == 'keep'}))
