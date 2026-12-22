import json
import os
from pathlib import Path
import subprocess
import sys


def cargo(*args):
    return subprocess.check_output([os.environ.get("CARGO", "cargo"), *args], text=True)


target = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] else next(
    line.split()[1] for line in subprocess.check_output(["rustc", "-vV"], text=True).splitlines()
    if line.startswith("host:")
)
metadata = json.loads(cargo("metadata", "--locked", "--format-version=1", "--filter-platform", target))
linked = set(cargo("tree", "--locked", "--target", target, "-e", "normal",
                   "--prefix", "none", "--format", "{p}").splitlines())
for package in metadata["packages"]:
    key = f"{package['name']} v{package['version']}"
    if not package["source"] or key not in linked:
        continue
    root = Path(package["manifest_path"]).parent
    documents = sorted(p for p in root.iterdir() if p.is_file() and
                       p.name.upper().startswith(("LICENSE", "NOTICE", "COPYING", "UNLICENSE")))
    if not documents or not package["license"]:
        sys.exit(f"Missing license for {key}")
    print(key, package["license"], sep=" — ")
    for document in documents:
        print(document.name, document.read_text().strip(), "", sep="\n")
