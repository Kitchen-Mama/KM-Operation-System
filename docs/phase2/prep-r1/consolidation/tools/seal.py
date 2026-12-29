"""python -I tools/seal.py  -> writes MANIFEST.json (LF bytes) for this directory plus the room-b task data."""
import hashlib, json, pathlib, re, sys

here = pathlib.Path(__file__).resolve().parent.parent
repo = here.parents[3]
files = sorted(p for p in here.rglob('*') if p.is_file() and p.name != 'MANIFEST.json')
files.append(repo / 'docs/system-handbook/web/data/phase2-room-b.js')
bad = re.compile(rb'[A-Za-z]:[\\/][^/\s]|/c/Users|(api[_-]?key|secret|password|token)\s*[:=]|PRIVATE KEY|[\w.]+@[\w]+\.(com|net)', re.I)
rows, hits = [], []
for p in files:
    if p.is_symlink():
        sys.exit('SYMLINK ' + p.name)
    b = p.read_bytes().replace(b'\r\n', b'\n')
    if p.name != 'seal.py':
        hits += [(p.name, m.group(0)[:24]) for m in bad.finditer(b)]
    rows.append({'path': p.relative_to(repo).as_posix(), 'bytes': len(b), 'sha256': hashlib.sha256(b).hexdigest()})
if hits:
    sys.exit('SCAN ' + repr(hits))
out = json.dumps({'package': 'p2-db-prep-r1', 'status': 'READY_FOR_OWNER_CODEX_REVIEW', 'newline': 'LF',
                  'base': 'f99e251db414b1808746f37a2820ad33722b4d6d', 'count': len(rows), 'members': rows},
                 ensure_ascii=False, indent=2) + '\n'
(here / 'MANIFEST.json').write_bytes(out.encode())
print(len(rows), 'files, scan clean, manifest', hashlib.sha256(out.encode()).hexdigest())
