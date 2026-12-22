import json

from fixture import GROVE


def check_height_api(api, url, path):
    endpoint = url + "/world"
    original = api.get(endpoint)
    assert original.ok, original.text()
    headers = {"Origin": url, "If-Match": original.headers["etag"]}
    rows = GROVE["terrain"]
    heights = [[0] * (len(rows[0]) + 1) for _ in range(len(rows) + 1)]
    heights[0][0], heights[6][3], heights[-1][-1] = -6, 1.23, 12
    world = dict(GROVE, heights=heights)
    saved = api.put(endpoint, data=world, headers=headers)
    assert saved.ok, saved.text()
    stored = path.read_bytes()
    fresh = api.get(endpoint)
    assert fresh.json() == json.loads(stored) == world
    assert fresh.headers["etag"] == saved.headers["etag"] != headers["If-Match"]
    assert api.put(endpoint, data=original.json(), headers=headers).status == 409
    headers["If-Match"] = fresh.headers["etag"]
    assert api.put(endpoint, data=dict(world, heights=heights[:-1]), headers=headers).status == 400
    x, z = next((row.index("w"), z) for z, row in enumerate(rows) if "w" in row)
    heights[z][x] = 0.25
    rejected = api.put(endpoint, data=world, headers=headers)
    assert rejected.status == 400 and f"{x}, {z}" in rejected.text()
    assert path.read_bytes() == stored
    assert api.put(endpoint, data=original.json(), headers=headers).ok
    assert json.loads(path.read_bytes()) == original.json()
    print("Editor retained precise corner heights across revisions and rejected stale and invalid writes.")
