class BadInput(Exception):
    """An actionable file error safe to show for non-secret operations."""


class SafeError(BadInput):
    """A fixed sentence without user input. Tools that handle secrets may show it."""
