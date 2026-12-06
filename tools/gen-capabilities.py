#!/usr/bin/env python3
"""Generates capabilities.json. The `objects` section is derived from src/settings.ts so the format pane and the
capabilities always match (every slice name in the model becomes a property of its object)."""
import json, re, os
from collections import OrderedDict as O
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = open(os.path.join(root, "src/settings.ts"), encoding="utf-8").read()

# enum item constants:  const X = items([["a","A"], ...]);
enums = {}
for m in re.finditer(r"(?:export\s+)?const (\w+)\s*=\s*items\(\[(.*?)\]\);", src, re.S):
    enums[m.group(1)] = re.findall(r'\["([^"]+)",\s*"([^"]+)"\]', m.group(2))
def inline_items(s):
    return re.findall(r'\["([^"]+)",\s*"([^"]+)"\]', s)

B = {"type": {"bool": True}}; N = {"type": {"numeric": True}}; T = {"type": {"text": True}}
F = {"type": {"fill": {"solid": {"color": True}}}}; FF = {"type": {"formatting": {"fontFamily": True}}}
def E(pairs): return {"type": {"enumeration": [O(value=v, displayName=d) for v, d in pairs]}}

objects = O()
for cm in re.finditer(r"class (\w+) extends SimpleCard \{(.*?)\n\}\n", src, re.S):
    body = cm.group(2)
    nm = re.search(r'^\s*name = "(\w+)";', body, re.M)
    dn = re.search(r'^\s*displayName = "([^"]+)";', body, re.M)
    if not nm: continue
    props = O()
    for line in body.split("\n"):
        line = line.strip()
        if line.startswith(("name =", "displayName =", "slices", "topLevelSlice")): continue
        m = re.match(r"\w+ = (num|toggle|color|fxColor|text)\(\"(\w+)\"", line)
        if m:
            props[m.group(2)] = {"num": N, "toggle": B, "color": F, "fxColor": F, "text": T}[m.group(1)]; continue
        m = re.match(r"\w+ = dropdown\(\"(\w+)\",\s*\"[^\"]*\",\s*(.+)", line)
        if m:
            rest = m.group(2)
            if rest.startswith("items(["):
                pairs = inline_items(rest)
            else:
                pairs = enums[re.match(r"(\w+)", rest).group(1)]
            props[m.group(1)] = E(pairs); continue
        m = re.match(r"\w+ = fontStyle\(\"(\w+)\"", line)
        if m:
            props[m.group(1) + "Bold"] = B; props[m.group(1) + "Italic"] = B; continue
        m = re.match(r"\w+ = new formattingSettings\.FontPicker\(\{ name: \"(\w+)\"", line)
        if m:
            props[m.group(1)] = FF; continue
    objects[nm.group(1)] = O(displayName=dn.group(1), properties=props)

def role(name, display, desc):
    return O(name=name, displayName=display, kind="GroupingOrMeasure", description=desc)
ROLES = [
    ("category", "Category (banker, branch, region...)", "Optional. One bullet per value. Several fields are joined (Region / Branch). Leave empty for a single bullet."),
    ("actual", "Actual", "Required. The measure (or column) drawn as the bar."),
    ("target", "Target", "Optional. Drawn as the marker. Enables % of target, the default bands and the conditional bar colours."),
    ("range1", "Range 1 (lowest band)", "Optional. Upper limit of the first qualitative band (for example poor). Default: 50% of target."),
    ("range2", "Range 2", "Optional. Upper limit of the second band (for example fair). Default: 75% of target."),
    ("range3", "Range 3 (highest band)", "Optional. Upper limit of the third band (for example good). Default: 100% of target."),
    ("comparative", "Comparative / forecast", "Optional. A second marker, for example the forecast or last year's value."),
    ("tooltips", "Tooltips", "Optional. Extra fields shown in the hover tooltip."),
]
roles = [role(*r) for r in ROLES]
sel = [O(**{"for": {"in": r[0]}}) for r in ROLES]
caps = O(
    privileges=[],
    dataRoles=roles,
    dataViewMappings=[O(conditions=[O(actual={"max": 1}, target={"max": 1}, range1={"max": 1}, range2={"max": 1}, range3={"max": 1}, comparative={"max": 1}, category={"max": 4})], table=O(rows=O(select=sel, dataReductionAlgorithm={"window": {"count": 30000}})))],
    objects=objects,
    tooltips=O(supportedTypes=O(default=True, canvas=True), roles=["tooltips"]),
    sorting=O(default=O()),
    supportsHighlight=False,
    supportsEmptyDataView=True,
    supportsKeyboardFocus=True,
    supportsMultiVisualSelection=True,
)
json.dump(caps, open(os.path.join(root, "capabilities.json"), "w"), indent=2, ensure_ascii=False)
open(os.path.join(root, "capabilities.json"), "a").write("\n")
print("capabilities.json written:", len(objects), "objects,", sum(len(o["properties"]) for o in objects.values()), "properties")
