"""Inspection is read-only in the preview. Re-encoding removes embedded tags."""

from .pipeline import batch

run = batch(lambda image, options, limits: image, "-clean", lossless=True)
