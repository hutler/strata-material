"""Portable material generation and normal-map validation."""

from .api import MaterialResult, describe, generate
from .quality import compare_normals, light_preview

__all__ = ["MaterialResult", "compare_normals", "describe", "generate", "light_preview"]
