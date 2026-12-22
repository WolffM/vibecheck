# python-issue-filter

Real bandit 1.9.4 and opengrep 1.26.0 output for the small tree below, which
was written for this fixture (no code from another repo). Kept as source text
here, not as `.py` files, so vibeCheck's own scan does not file it.

```sh
bandit -f json -r .                                       # > bandit.json
opengrep scan --json --config <rules>/python/lang/security .  # > opengrep.json
```

`app/digest.py`:

```python
import hashlib


def digest(data):
    return hashlib.md5(data).hexdigest()
```

`app/fetch.py`:

```python
import os
import subprocess
from urllib.request import urlopen


def fetch(path):
    base = os.environ["SERVICE_URL"]
    assert base, "SERVICE_URL is set"
    return urlopen(base + path).read()


def run(name):
    return subprocess.run(["convert", name, "out.png"], check=True)
```

`app/narrow.py`:

```python
def first(items):
    assert items
    return items[0]
```

`app/shell.py`:

```python
import subprocess


def run(cmd):
    return subprocess.run(cmd, shell=True, check=True)
```

`docs/planning/sweep.py`:

```python
import sqlite3


def count(table):
    db = sqlite3.connect("catalog.db")
    return db.execute("SELECT count(*) FROM %s WHERE kind = 'x'" % table).fetchone()
```

`tests/test_fetch.py`:

```python
SCRATCH = "/tmp/fetch-test"


def test_scratch():
    assert SCRATCH.startswith("/tmp")
```
