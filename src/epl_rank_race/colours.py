"""Colour helpers: WCAG contrast, used to check club colours on the dark page."""

from __future__ import annotations

import colorsys


def hex_to_rgb(h: str) -> tuple[float, float, float]:
    h = h.lstrip("#")
    return tuple(int(h[i : i + 2], 16) / 255 for i in (0, 2, 4))  # type: ignore[return-value]


def rgb_to_hex(rgb) -> str:
    return "#" + "".join(f"{round(max(0, min(1, c)) * 255):02X}" for c in rgb)


def luminance(h: str) -> float:
    def lin(c):
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = (lin(c) for c in hex_to_rgb(h))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a: str, b: str) -> float:
    la, lb = sorted([luminance(a), luminance(b)], reverse=True)
    return (la + 0.05) / (lb + 0.05)


def lighten_until(h: str, bg: str, target: float, step: float = 0.01) -> str:
    """Raise HLS lightness of ``h`` until its contrast with ``bg`` reaches ``target``."""
    hue, light, sat = colorsys.rgb_to_hls(*hex_to_rgb(h))
    out = h
    while contrast(out, bg) < target and light < 1:
        light = min(1.0, light + step)
        out = rgb_to_hex(colorsys.hls_to_rgb(hue, light, sat))
    return out


def ink_for(h: str) -> str:
    """Text colour (near-black or white) with the better contrast on ``h``."""
    dark, light = "#0E1420", "#FFFFFF"
    return dark if contrast(h, dark) >= contrast(h, light) else light
