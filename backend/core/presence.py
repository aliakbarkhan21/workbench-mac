"""Decide when WorkBench has been left alone long enough to quit."""

STEP = 3
# After the last tab was closed. Leaves time to reload it or open it again.
GRACE = 30
# In every other case: a slow first start, a tab that the browser unloaded to save
# memory, or a job that finished with nobody there to see its result.
LIMIT = 10 * 60
# A closing tab says goodbye just before its connection ends.
FAREWELL = 9


class Presence:
    def __init__(self):
        self.tabs = 0
        self.quiet = 0
        self.leaving = 0

    def seen(self):
        self.quiet = 0

    def goodbye(self):
        self.leaving = FAREWELL

    def idle(self, working=False, reading=False):
        """Call every STEP seconds. Counting calls leaves out time spent asleep."""
        if self.tabs:
            self.leaving = max(0, self.leaving - STEP)
        elif working:
            self.leaving = 0
        self.quiet = 0 if self.tabs or working or reading else self.quiet + 1
        return self.quiet * STEP >= (GRACE if self.leaving else LIMIT)
