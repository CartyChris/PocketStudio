def banner(text: str) -> str:
    """A small boxed title. Modules next to main.py import normally."""
    line = "═" * (len(text) + 2)
    return f"╔{line}╗\n║ {text} ║\n╚{line}╝"
