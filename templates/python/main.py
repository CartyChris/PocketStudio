"""Maze generator + solver. Runs in your browser with Pyodide (CPython compiled to WebAssembly)."""
import random
from collections import deque

from shapes import banner

W, H = 15, 9          # cells
random.seed(7)        # change me for a different maze


def carve(w, h):
    walls = {(x, y): {"N", "S", "E", "W"} for x in range(w) for y in range(h)}
    step = {"N": (0, -1, "S"), "S": (0, 1, "N"), "E": (1, 0, "W"), "W": (-1, 0, "E")}
    stack, seen = [(0, 0)], {(0, 0)}
    while stack:
        x, y = stack[-1]
        options = [(d, (x + dx, y + dy), back) for d, (dx, dy, back) in step.items()
                   if (x + dx, y + dy) in walls and (x + dx, y + dy) not in seen]
        if not options:
            stack.pop()
            continue
        d, nxt, back = random.choice(options)
        walls[(x, y)].discard(d)
        walls[nxt].discard(back)
        seen.add(nxt)
        stack.append(nxt)
    return walls


def solve(walls, start, goal):
    moves = {"N": (0, -1), "S": (0, 1), "E": (1, 0), "W": (-1, 0)}
    prev, q = {start: None}, deque([start])
    while q:
        cur = q.popleft()
        if cur == goal:
            break
        for d, (dx, dy) in moves.items():
            nxt = (cur[0] + dx, cur[1] + dy)
            if d not in walls[cur] and nxt not in prev:
                prev[nxt] = cur
                q.append(nxt)
    path, cur = set(), goal
    while cur is not None:
        path.add(cur)
        cur = prev[cur]
    return path


def draw(walls, path):
    rows = ["+" + "---+" * W]
    for y in range(H):
        mid, bottom = "|", "+"
        for x in range(W):
            mid += (" * " if (x, y) in path else "   ") + ("|" if "E" in walls[(x, y)] else " ")
            bottom += ("---" if "S" in walls[(x, y)] else "   ") + "+"
        rows += [mid, bottom]
    return "\n".join(rows)


walls = carve(W, H)
path = solve(walls, (0, 0), (W - 1, H - 1))
print(banner("Maze"))
print(draw(walls, path))
print(f"\nShortest path: {len(path)} cells out of {W * H}.")
