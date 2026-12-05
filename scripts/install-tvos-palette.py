#!/usr/bin/env python3
"""Install only the optional palette bridge into an already generated tvOS project."""
from pathlib import Path
import json

root = Path(__file__).resolve().parent.parent
rn = root / "node_modules/react-native/package.json"
assert json.loads(rn.read_text())["version"] == "0.74.2-0"
native = root / "ios/OrionTV"
delegate = native / "AppDelegate.mm"
source = delegate.read_text()
anchor = '#import "OrionDirectProbe.h"'
include = '#import "OrionArtworkPalette.h"'
assert source.count(anchor) == 1
if include not in source:
    source = source.replace(anchor, anchor + "\n" + include, 1)
assert source.count(include) == 1
(native / "OrionArtworkPalette.h").write_text((root / "scripts/orion-artwork-palette.h").read_text())
delegate.write_text(source)
print("TVOS_ARTWORK_PALETTE=APPLIED")
