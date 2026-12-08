"""송리스트 카드 PNG 렌더러 — PPTX 템플릿을 Pillow로 직접 그린다.

LibreOffice는 Canva가 PPTX에 넣은 내장 글꼴(EOT)을 읽지 못해 다른 글꼴로 그리고,
글자 네온/글로우도 그리지 못해 Canva에서 만든 디자인과 다르게 나온다.
이 렌더러는 템플릿의 그림·글상자·내장 글꼴을 그대로 읽어 Canva 결과에 맞춰 그린다.

지원하는 요소 (Canva PPTX 내보내기에 나오는 것):
- 그림 채우기 도형(사각형, 사각형 경로의 자유형)과 그림(p:pic) — 늘이기·자르기·회전·반전·투명도
- 단색 채우기 사각형, 슬라이드 단색 배경
- 글상자 — 글꼴(내장 글꼴 → 설치된 글꼴 → 한글 대체 글꼴), 크기, 색, 자간, 줄 간격, 정렬, 회전,
  글로우(a:glow)
그 밖의 요소(그룹·표·차트·그라데이션 등)가 있으면 UnsupportedTemplate을 던진다 — 호출부가
기존 LibreOffice 경로로 넘긴다.

대체 텍스트(Canva: 요소 ⋯ → 대체 텍스트) 규칙:
- "곡 1", "곡 2" … : 곡 제목 칸. 없으면 같은 서식의 회전 없는 글상자가 가장 많은 묶음을 제목 칸으로 본다
  (Canva에서 예시 제목을 넣어 둔 칸들).
- "song" / "list" : 주차 색으로 칠한다 (songlist_builder.get_week_color).
- "neon" / "네온" : Canva 네온 효과 — 글자는 밝게, 주변은 글자 색으로 빛나게. Canva PPTX 내보내기에서
  빠지는 효과를 되살린다. 다른 단어와 함께 써도 된다 (예: "song neon").

곡 제목은 줄 수가 가장 적으면서 줄 길이가 고르게 줄바꿈하고, 제목 칸 영역 가운데에 세로로 배치한다.
곡이 많으면 위·아래 글상자와 겹치지 않게 곡 사이 간격을, 그래도 넘치면 글자 크기를 줄인다.
"""
from __future__ import annotations

import colorsys
import io
import logging
import os
import re
import shutil
import struct
import subprocess
from dataclasses import dataclass, field, replace
from functools import lru_cache
from typing import Callable, Optional

from lxml import etree
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont
from pptx import Presentation
from pptx.opc.constants import RELATIONSHIP_TYPE as RT
from pptx.oxml.ns import qn

logger = logging.getLogger(__name__)

EMU_PER_PT = 12700
DEFAULT_LONG_EDGE_PX = 2000  # 기존 LibreOffice 경로와 같은 출력 크기

_TITLE_ALT_RE = re.compile(r"곡\s*(\d+)")
_ACCENT_ALTS = {"song", "list"}
_NEON_ALTS = {"neon", "네온"}

# Canva 네온 효과 근사값 — 사용자 Canva 결과(1080×1350)를 글자 테두리에서 1px 띠별로 재서 맞췄다.
# 색상(hue)은 그대로, 글자는 밝고 진하게, 빛은 같은 색상의 진한 파랑. 빛은 반경이 두 배씩 커지는
# 번짐 여러 겹의 합이라 거리에 반비례하듯 길게 퍼진다 (CSS 네온과 같은 방식).
NEON_FILL_LIGHTEN = 0.64            # 명도를 흰색 쪽으로 (l + (1-l)·값)
NEON_FILL_SATURATE = 1.5            # 채도 배율
NEON_GLOW_LIGHTNESS = 0.48          # 빛 명도
NEON_GLOW_SATURATE = 1.66           # 빛 채도 배율
NEON_GLOW_SIGMAS = (0.03, 0.06, 0.12, 0.24, 0.48)  # 번짐 반경 (글자 크기 대비 가우시안 표준편차)
NEON_GLOW_GAIN = 0.27               # 겹마다 세기
_GLOW_SIGMA_PER_RADIUS = 0.4  # a:glow rad → 가우시안 표준편차
_GLOW_GAIN = 2.0
_BLUR_MIN_SIGMA = 6.0  # 이보다 몇 배 큰 번짐은 마스크를 그 배수만큼 줄여서 번지게 한다 (속도)

# 곡 제목 배치
_MIN_GAP_RATIO = 0.4       # 곡 사이 간격의 최소값 (줄 높이 대비)
_SHRINK_STEPS = (1.0, 0.94, 0.88, 0.82, 0.76, 0.7, 0.64, 0.58)
_EDGE_MARGIN_RATIO = 0.5   # 제목 영역과 위·아래 글상자 사이 최소 여백 (곡 사이 간격 대비)
_BREAK_AFTER = tuple(",;:·/)]-–—")  # 이 글자로 끝나는 단어 뒤가 자연스러운 줄바꿈 자리
_BREAK_BEFORE = tuple("([")         # 이 글자로 시작하는 단어 앞도
_PUNCT_BREAK_SLACK = 1.25  # 문장부호 자리에서 나누면 가장 긴 줄이 이 배수까지 길어져도 그쪽을 고른다

PNG_COMPRESS_LEVEL = 3  # 기본값 6보다 3배쯤 빠르고 파일은 몇 % 크다


class UnsupportedTemplate(Exception):
    """이 렌더러가 그리지 못하는 요소가 있는 템플릿 — 호출부가 다른 렌더링 경로로 넘긴다."""


# ── 내장 글꼴 ─────────────────────────────────────────────────────────────────

_FONT_MAGICS = (b"\x00\x01\x00\x00", b"OTTO", b"true", b"ttcf")
_EOT_COMPRESSED = 0x4
_EOT_XOR_ENCRYPTED = 0x10000000


def unwrap_embedded_font(data: bytes) -> Optional[bytes]:
    """PPTX 내장 글꼴(.fntdata)에서 TrueType/OpenType 바이트를 꺼낸다. 꺼낼 수 없으면 None.

    PowerPoint·Canva는 글꼴 앞에 EOT(Embedded OpenType) 머리말을 붙여 저장한다.
    MTX로 압축된 EOT는 지원하지 않는다.
    """
    if data[:4] in _FONT_MAGICS:
        return data
    if len(data) < 82:  # EOT 머리말 최소 크기
        return None
    eot_size, font_size, _version, flags = struct.unpack_from("<IIII", data, 0)
    if eot_size > len(data) or not 0 < font_size < eot_size or flags & _EOT_COMPRESSED:
        return None
    font = data[eot_size - font_size:eot_size]  # 글꼴 데이터는 EOT 구조의 맨 끝
    if flags & _EOT_XOR_ENCRYPTED:
        font = bytes(b ^ 0x50 for b in font)
    return font if font[:4] in _FONT_MAGICS else None


def _embedded_fonts(prs) -> dict[str, bytes]:
    """{글꼴 이름: 글꼴 바이트} — presentation.xml의 embeddedFontLst에서 regular만 읽는다."""
    fonts: dict[str, bytes] = {}
    for embedded in prs.part._element.iter(qn("p:embeddedFont")):
        font_el = embedded.find(qn("p:font"))
        regular = embedded.find(qn("p:regular"))
        if font_el is None or regular is None:
            continue
        typeface = font_el.get("typeface") or ""
        try:
            blob = prs.part.related_part(regular.get(qn("r:id"))).blob
        except (KeyError, AttributeError):
            continue
        data = unwrap_embedded_font(blob)
        if typeface and data:
            fonts[typeface] = data
    return fonts


def _theme_fonts(prs) -> dict[str, str]:
    """테마 글꼴 — {"+mn-lt": 본문 영문, "+mn-ea": 본문 한글, "+mj-lt": 제목 영문, "+mj-ea": 제목 한글}."""
    fonts: dict[str, str] = {}
    try:
        root = etree.fromstring(prs.slide_masters[0].part.part_related_by(RT.THEME).blob)
    except Exception:  # 테마가 없거나 깨진 파일 — 대체 글꼴로 그린다
        return fonts
    for prefix, tag in (("+mj", "a:majorFont"), ("+mn", "a:minorFont")):
        section = root.find(f".//{qn('a:fontScheme')}/{qn(tag)}")
        if section is None:
            continue
        latin, ea = section.find(qn("a:latin")), section.find(qn("a:ea"))
        hang = next((f for f in section.findall(qn("a:font")) if f.get("script") == "Hang"), None)
        fonts[f"{prefix}-lt"] = latin.get("typeface", "") if latin is not None else ""
        fonts[f"{prefix}-ea"] = next(
            (el.get("typeface") for el in (ea, hang) if el is not None and el.get("typeface")), ""
        )
    return fonts


@lru_cache(maxsize=64)
def _system_font_path(family: str) -> Optional[str]:
    """fontconfig로 설치된 글꼴 파일을 찾는다. 글꼴 이름이 실제로 일치할 때만 돌려준다."""
    fc_match = shutil.which("fc-match")
    if not fc_match or not family:
        return None
    try:
        out = subprocess.run(
            [fc_match, "-f", "%{family}\t%{file}", family],
            capture_output=True, text=True, timeout=10,
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    names, _, path = out.partition("\t")
    wanted = family.casefold()
    if path and any(name.strip().casefold() == wanted for name in names.split(",")):
        return path
    return None


_FALLBACK_FONT_FILES = (
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc",
    "C:/Windows/Fonts/malgun.ttf",
    "/System/Library/Fonts/AppleSDGothicNeo.ttc",
)


@lru_cache(maxsize=1)
def _fallback_font_path() -> Optional[str]:
    """한글을 그릴 수 있는 대체 글꼴."""
    for path in _FALLBACK_FONT_FILES:
        if os.path.exists(path):
            return path
    fc_match = shutil.which("fc-match")
    if fc_match:
        try:
            out = subprocess.run(
                [fc_match, "-f", "%{file}", ":lang=ko"], capture_output=True, text=True, timeout=10,
            ).stdout.strip()
        except (OSError, subprocess.SubprocessError):
            out = ""
        if out and os.path.exists(out):
            return out
    return None


class _FontBook:
    """글꼴 찾기: 템플릿 내장 글꼴 → 설치된 글꼴 → 한글 대체 글꼴. "+mn-lt" 같은 테마 글꼴은 이름으로 바꿔 찾는다."""

    def __init__(self, embedded: dict[str, bytes], theme: Optional[dict[str, str]] = None):
        self._embedded = embedded
        self._theme = theme or {}
        self._cache: dict[tuple[str, float], ImageFont.FreeTypeFont] = {}
        self._warned: set[str] = set()

    def get(self, typeface: str, size_px: float) -> ImageFont.FreeTypeFont:
        size_px = max(1.0, round(size_px, 2))
        key = (typeface, size_px)
        font = self._cache.get(key)
        if font is None:
            font = self._cache[key] = self._load(typeface, size_px)
        return font

    def _load(self, typeface: str, size_px: float) -> ImageFont.FreeTypeFont:
        if typeface.startswith("+"):
            typeface = self._theme.get(typeface, "")
        data = self._embedded.get(typeface)
        if data is not None:
            return ImageFont.truetype(io.BytesIO(data), size_px)
        path = _system_font_path(typeface)
        if path is None:
            if typeface and typeface not in self._warned:
                self._warned.add(typeface)
                logger.warning("[송리스트 렌더러] 글꼴 %r이 템플릿에도 서버에도 없어 대체 글꼴로 그립니다.", typeface)
            path = _fallback_font_path()
        if path:
            return ImageFont.truetype(path, size_px)
        return ImageFont.load_default(size_px)


# ── 템플릿 읽기 ───────────────────────────────────────────────────────────────

@dataclass
class _Xfrm:
    x: float
    y: float
    w: float
    h: float
    rot: float = 0.0  # 시계 방향 각도 (DrawingML)
    flip_h: bool = False
    flip_v: bool = False

    @property
    def cx(self) -> float:
        return self.x + self.w / 2

    @property
    def cy(self) -> float:
        return self.y + self.h / 2

    @property
    def bottom(self) -> float:
        return self.y + self.h


@dataclass(frozen=True)
class _RunStyle:
    typeface: str
    size_pt: float
    color: tuple[int, int, int, int]
    spacing_pt: float = 0.0
    caps: bool = False
    glow: Optional[tuple[float, tuple[int, int, int, int]]] = None  # (반경 pt, 색)
    neon: bool = False


@dataclass
class _Paragraph:
    lines: list[list[tuple[str, _RunStyle]]]  # a:br로 나뉜 줄 → (글자, 서식) 조각
    align: str = "l"
    line_spacing: Optional[tuple[str, float]] = None  # ("pts", pt) | ("pct", 배수)
    space_before_pt: float = 0.0
    space_after_pt: float = 0.0


@dataclass
class _TextBox:
    paragraphs: list[_Paragraph]
    anchor: str = "t"
    insets_emu: tuple[int, int, int, int] = (91440, 45720, 91440, 45720)  # l, t, r, b
    wrap: bool = True


@dataclass
class _Element:
    kind: str  # "picture" | "fill" | "text"
    xfrm: _Xfrm
    alt: str = ""
    image: Optional[Image.Image] = None
    fill: Optional[tuple[int, int, int, int]] = None
    text: Optional[_TextBox] = None

    @property
    def alt_words(self) -> set[str]:
        return {w.casefold() for w in re.split(r"[\s,]+", self.alt) if w}

    def first_style(self) -> tuple[_RunStyle, _Paragraph]:
        para = self.text.paragraphs[0]
        style = next((s for line in para.lines for t, s in line if t.strip()), para.lines[0][0][1])
        return style, para


def _bool(value: Optional[str]) -> bool:
    return value in ("1", "true")


def _localname(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _xfrm(sp_pr, scale: float) -> _Xfrm:
    xfrm = sp_pr.find(qn("a:xfrm")) if sp_pr is not None else None
    if xfrm is None:
        raise UnsupportedTemplate("위치 정보(a:xfrm)가 없는 도형")
    off, ext = xfrm.find(qn("a:off")), xfrm.find(qn("a:ext"))
    if off is None or ext is None:
        raise UnsupportedTemplate("위치 정보(a:off/a:ext)가 없는 도형")
    return _Xfrm(
        int(off.get("x", "0")) * scale, int(off.get("y", "0")) * scale,
        int(ext.get("cx", "0")) * scale, int(ext.get("cy", "0")) * scale,
        rot=int(xfrm.get("rot", "0")) / 60000,
        flip_h=_bool(xfrm.get("flipH")), flip_v=_bool(xfrm.get("flipV")),
    )


def _srgb(parent) -> tuple[int, int, int, int]:
    """a:solidFill 등 색 요소의 a:srgbClr(+a:alpha)를 RGBA로. 테마 색은 지원하지 않는다."""
    clr = parent.find(qn("a:srgbClr"))
    if clr is None:
        raise UnsupportedTemplate("테마 색(schemeClr 등)은 지원하지 않습니다")
    value = clr.get("val", "000000")
    r, g, b = (int(value[i:i + 2], 16) for i in (0, 2, 4))
    alpha_el = clr.find(qn("a:alpha"))
    alpha = round(255 * int(alpha_el.get("val", "100000")) / 100000) if alpha_el is not None else 255
    return r, g, b, alpha


def _is_rect_geometry(sp_pr) -> bool:
    prst = sp_pr.find(qn("a:prstGeom"))
    if prst is not None:
        return prst.get("prst") == "rect"
    cust = sp_pr.find(qn("a:custGeom"))
    if cust is None:
        return True
    paths = cust.findall(f"{qn('a:pathLst')}/{qn('a:path')}")
    if len(paths) != 1:
        return False
    w, h = int(paths[0].get("w", "0")), int(paths[0].get("h", "0"))
    tol = max(w, h) * 0.001 + 2
    corners = ((0, 0), (w, 0), (w, h), (0, h))
    points = [(int(pt.get("x", "0")), int(pt.get("y", "0"))) for pt in paths[0].iter(qn("a:pt"))]
    return len(points) >= 4 and all(
        any(abs(px - cx) <= tol and abs(py - cy) <= tol for cx, cy in corners) for px, py in points
    )


def _blip_image(part, blip_fill) -> Image.Image:
    """a:blipFill의 그림 — 자르기(srcRect)·투명도(alphaModFix) 적용, 늘이기만 지원."""
    if blip_fill is None or blip_fill.find(qn("a:tile")) is not None:
        raise UnsupportedTemplate("바둑판식이거나 비어 있는 그림 채우기")
    blip = blip_fill.find(qn("a:blip"))
    rid = blip.get(qn("r:embed")) if blip is not None else None
    if not rid:
        raise UnsupportedTemplate("연결된 그림(r:link)")
    image = Image.open(io.BytesIO(part.related_part(rid).blob))
    image.load()
    image = image.convert("RGBA")

    src = blip_fill.find(qn("a:srcRect"))
    if src is not None:
        l, t, r, b = (int(src.get(k, "0")) / 100000 for k in ("l", "t", "r", "b"))
        if min(l, t, r, b) < 0:
            raise UnsupportedTemplate("그림 바깥으로 넓힌 자르기(음수 srcRect)")
        box = (round(image.width * l), round(image.height * t),
               round(image.width * (1 - r)), round(image.height * (1 - b)))
        if box[2] > box[0] and box[3] > box[1]:
            image = image.crop(box)

    stretch_rect = blip_fill.find(f"{qn('a:stretch')}/{qn('a:fillRect')}")
    if stretch_rect is not None and any(int(stretch_rect.get(k, "0")) for k in ("l", "t", "r", "b")):
        raise UnsupportedTemplate("여백을 둔 그림 늘이기(fillRect)")

    amt = blip.find(qn("a:alphaModFix"))
    if amt is not None:
        factor = int(amt.get("amt", "100000")) / 100000
        image.putalpha(image.getchannel("A").point(lambda v: round(v * factor)))
    return image


def _has_cjk(text: str) -> bool:
    return any("\u1100" <= ch <= "\u11ff" or "\u3130" <= ch <= "\u318f" or "\uac00" <= ch <= "\ud7a3"
               or "\u4e00" <= ch <= "\u9fff" or "\u3040" <= ch <= "\u30ff" for ch in text)


def _run_style(r_pr, fallback: _RunStyle, text: str) -> _RunStyle:
    if r_pr is None:
        return fallback
    size_pt = int(r_pr.get("sz")) / 100 if r_pr.get("sz") else fallback.size_pt
    spacing_pt = int(r_pr.get("spc")) / 100 if r_pr.get("spc") else fallback.spacing_pt
    caps = r_pr.get("cap") == "all" if r_pr.get("cap") else fallback.caps

    color = fallback.color
    if r_pr.find(qn("a:noFill")) is not None:
        color = (0, 0, 0, 0)
    elif r_pr.find(qn("a:solidFill")) is not None:
        color = _srgb(r_pr.find(qn("a:solidFill")))
    elif r_pr.find(qn("a:gradFill")) is not None or r_pr.find(qn("a:pattFill")) is not None:
        raise UnsupportedTemplate("그라데이션·무늬 글자 채우기")

    typeface = fallback.typeface
    latin, ea = r_pr.find(qn("a:latin")), r_pr.find(qn("a:ea"))
    if ea is not None and ea.get("typeface") and _has_cjk(text):
        typeface = ea.get("typeface")
    elif latin is not None and latin.get("typeface"):
        typeface = latin.get("typeface")
    elif ea is not None and ea.get("typeface"):
        typeface = ea.get("typeface")
    if text and _has_cjk(text) and typeface in ("", "+mn-lt", "+mj-lt"):
        # 글꼴을 따로 정하지 않은 한글은 테마의 한글(ea) 글꼴로 그린다
        typeface = "+mj-ea" if typeface == "+mj-lt" else "+mn-ea"
    elif text and not typeface:
        typeface = "+mn-lt"

    glow = fallback.glow
    glow_el = r_pr.find(f"{qn('a:effectLst')}/{qn('a:glow')}")
    if glow_el is not None:
        glow = (int(glow_el.get("rad", "0")) / EMU_PER_PT, _srgb(glow_el))
    return _RunStyle(typeface, size_pt, color, spacing_pt, caps, glow, fallback.neon)


def _paragraphs(tx_body) -> list[_Paragraph]:
    default = _RunStyle("", 18.0, (0, 0, 0, 255))
    result: list[_Paragraph] = []
    for p in tx_body.findall(qn("a:p")):
        p_pr = p.find(qn("a:pPr"))
        end_rpr = p.find(qn("a:endParaRPr"))
        para_default = _run_style(end_rpr, default, "") if end_rpr is not None else default
        para = _Paragraph(lines=[[]])
        if p_pr is not None:
            para.align = {"ctr": "ctr", "r": "r"}.get(p_pr.get("algn", "l"), "l")
            pts = p_pr.find(f"{qn('a:lnSpc')}/{qn('a:spcPts')}")
            pct = p_pr.find(f"{qn('a:lnSpc')}/{qn('a:spcPct')}")
            if pts is not None:
                para.line_spacing = ("pts", int(pts.get("val", "0")) / 100)
            elif pct is not None:
                para.line_spacing = ("pct", int(pct.get("val", "100000")) / 100000)
            before = p_pr.find(f"{qn('a:spcBef')}/{qn('a:spcPts')}")
            after = p_pr.find(f"{qn('a:spcAft')}/{qn('a:spcPts')}")
            para.space_before_pt = int(before.get("val", "0")) / 100 if before is not None else 0.0
            para.space_after_pt = int(after.get("val", "0")) / 100 if after is not None else 0.0
        for child in p:
            if child.tag in (qn("a:r"), qn("a:fld")):
                t = child.find(qn("a:t"))
                text = (t.text or "") if t is not None else ""
                style = _run_style(child.find(qn("a:rPr")), para_default, text)
                para.lines[-1].append((text.upper() if style.caps else text, style))
            elif child.tag == qn("a:br"):
                para.lines.append([])
        para.lines = [line or [("", para_default)] for line in para.lines]
        result.append(para)
    return result


def _alt_text(element) -> str:
    c_nv_pr = element.find(f"./*/{qn('p:cNvPr')}")
    return (c_nv_pr.get("descr") or "") if c_nv_pr is not None else ""


def _read_elements(slide, scale: float) -> list[_Element]:
    """슬라이드 도형을 그리는 순서대로 읽는다. 지원하지 않는 요소가 있으면 UnsupportedTemplate."""
    elements: list[_Element] = []
    for child in slide.shapes._spTree.iterchildren():
        tag = child.tag
        if tag in (qn("p:nvGrpSpPr"), qn("p:grpSpPr"), qn("p:extLst")):
            continue
        if tag == qn("p:pic"):
            sp_pr = child.find(qn("p:spPr"))
            if not _is_rect_geometry(sp_pr):
                raise UnsupportedTemplate("사각형이 아닌 그림")
            elements.append(_Element(
                "picture", _xfrm(sp_pr, scale), _alt_text(child),
                image=_blip_image(slide.part, child.find(qn("p:blipFill"))),
            ))
            continue
        if tag != qn("p:sp"):
            raise UnsupportedTemplate(f"지원하지 않는 요소: {_localname(tag)}")

        sp_pr = child.find(qn("p:spPr"))
        alt = _alt_text(child)
        xfrm = _xfrm(sp_pr, scale)
        ln = sp_pr.find(qn("a:ln"))
        if ln is not None and len(ln) and ln.find(qn("a:noFill")) is None:
            raise UnsupportedTemplate("윤곽선이 있는 도형")
        blip_fill, solid_fill = sp_pr.find(qn("a:blipFill")), sp_pr.find(qn("a:solidFill"))
        if blip_fill is not None or solid_fill is not None:
            if not _is_rect_geometry(sp_pr):
                raise UnsupportedTemplate("사각형이 아닌 채우기 도형")
            if blip_fill is not None:
                elements.append(_Element("picture", xfrm, alt, image=_blip_image(slide.part, blip_fill)))
            else:
                elements.append(_Element("fill", xfrm, alt, fill=_srgb(solid_fill)))
        elif sp_pr.find(qn("a:gradFill")) is not None or sp_pr.find(qn("a:pattFill")) is not None:
            raise UnsupportedTemplate("그라데이션·무늬 채우기 도형")

        tx_body = child.find(qn("p:txBody"))
        if tx_body is None or not "".join(t.text or "" for t in tx_body.iter(qn("a:t"))).strip():
            continue
        box = _TextBox(_paragraphs(tx_body))
        body_pr = tx_body.find(qn("a:bodyPr"))
        if body_pr is not None:
            if body_pr.get("vert", "horz") != "horz":
                raise UnsupportedTemplate("세로쓰기 글상자")
            box.anchor = body_pr.get("anchor", "t")
            box.wrap = body_pr.get("wrap", "square") != "none"
            defaults = (91440, 45720, 91440, 45720)
            box.insets_emu = tuple(
                int(body_pr.get(k)) if body_pr.get(k) is not None else d
                for k, d in zip(("lIns", "tIns", "rIns", "bIns"), defaults)
            )
        elements.append(_Element("text", xfrm, alt, text=box))
    return elements


# ── 그리기 ────────────────────────────────────────────────────────────────────

def _text_width(font: ImageFont.FreeTypeFont, text: str, spacing_px: float) -> float:
    return font.getlength(text) + spacing_px * len(text)


def neon_colors(color: tuple[int, int, int, int]) -> tuple[tuple[int, ...], tuple[int, ...]]:
    """Canva 네온 → (글자 색, 빛 색). 색상은 그대로, 글자는 밝고 진하게, 빛은 진하게."""
    h, l, s = colorsys.rgb_to_hls(*(c / 255 for c in color[:3]))
    fill = colorsys.hls_to_rgb(h, l + (1 - l) * NEON_FILL_LIGHTEN, min(1.0, s * NEON_FILL_SATURATE))
    glow = colorsys.hls_to_rgb(h, NEON_GLOW_LIGHTNESS, min(1.0, s * NEON_GLOW_SATURATE))
    to8 = lambda rgb: tuple(round(c * 255) for c in rgb) + (color[3],)
    return to8(fill), to8(glow)


def _blur(mask: Image.Image, sigma: float) -> Image.Image:
    """가우시안 번짐. 반경이 크면 마스크를 줄여서 번지게 한 뒤 다시 키운다 (결과는 거의 같고 훨씬 빠르다)."""
    factor = min(8, int(sigma // _BLUR_MIN_SIGMA))
    if factor < 2:
        return mask.filter(ImageFilter.GaussianBlur(max(sigma, 0.5)))
    w, h = mask.size
    # 배수 크기로 채워야 줄였다 키운 결과가 원래 픽셀 위치와 정확히 맞는다
    padded = Image.new("L", (-(-w // factor) * factor, -(-h // factor) * factor), 0)
    padded.paste(mask, (0, 0))
    small = padded.reduce(factor).filter(ImageFilter.GaussianBlur(sigma / factor))
    return small.resize(padded.size, Image.BILINEAR).crop((0, 0, w, h))


def _glow_layer(mask: Image.Image, sigmas_px: tuple[float, ...], gain: float,
                color: tuple[int, ...]) -> Image.Image:
    """마스크를 sigmas_px 반경들로 흐리게 해 더한 빛 (세기 gain씩, 최대 불투명)."""
    total = Image.new("L", mask.size, 0)
    factor = gain * color[3] / 255
    for sigma in sigmas_px:
        total = ImageChops.add(total, _blur(mask, sigma).point(lambda v: min(255, round(v * factor))))
    layer = Image.new("RGBA", mask.size, tuple(color[:3]) + (0,))
    layer.putalpha(total)
    return layer


def _composite(canvas: Image.Image, layer: Image.Image, x: int, y: int) -> None:
    """layer를 (x, y)에 합성한다 — 캔버스 밖으로 나간 부분은 잘라낸다."""
    left, top = max(0, x), max(0, y)
    right, bottom = min(canvas.width, x + layer.width), min(canvas.height, y + layer.height)
    if right <= left or bottom <= top:
        return
    canvas.alpha_composite(layer.crop((left - x, top - y, right - x, bottom - y)), dest=(left, top))


def _place(canvas: Image.Image, layer: Image.Image, cx: float, cy: float, rot: float) -> None:
    """layer의 중심을 (cx, cy)에 두고 시계 방향으로 rot도 돌려 합성한다."""
    if rot % 360:
        # 미리 곱한 알파(RGBa)로 돌려야 투명한 가장자리에 검은 테두리가 생기지 않는다
        layer = layer.convert("RGBa").rotate(-rot, resample=Image.BICUBIC, expand=True).convert("RGBA")
    _composite(canvas, layer, round(cx - layer.width / 2), round(cy - layer.height / 2))


@dataclass
class _Line:
    pieces: list[tuple[str, _RunStyle]]
    align: str
    top: float     # 레이어 글자 영역 위에서부터 (px)
    height: float
    width: float


class _Painter:
    def __init__(self, fonts: _FontBook, px_per_emu: float):
        self.fonts = fonts
        self.px_per_emu = px_per_emu
        self.px_per_pt = px_per_emu * EMU_PER_PT

    def font(self, style: _RunStyle) -> ImageFont.FreeTypeFont:
        return self.fonts.get(style.typeface, style.size_pt * self.px_per_pt)

    def width(self, text: str, style: _RunStyle) -> float:
        return _text_width(self.font(style), text, style.spacing_pt * self.px_per_pt)

    def metrics(self, pieces) -> tuple[float, float]:
        ascent = descent = 0.0
        for _, style in pieces:
            a, d = self.font(style).getmetrics()
            ascent, descent = max(ascent, a), max(descent, d)
        return ascent, descent

    def line_height(self, pieces, spacing: Optional[tuple[str, float]]) -> float:
        if spacing and spacing[0] == "pts":
            return spacing[1] * self.px_per_pt
        ascent, descent = self.metrics(pieces)
        return (ascent + descent) * (spacing[1] if spacing else 1.0)

    def baseline_offset(self, line: _Line) -> float:
        """줄 위쪽에서 글자 기준선까지 — Canva 결과에 맞춘 규칙.

        줄 높이가 글꼴 높이(ascent+descent)보다 크면 남는 간격을 ascent:descent 비율로 위아래에 나누고,
        작으면 위아래로 반씩 줄인다. (Diphylleia·210 오늘은 글상자 위치를 Canva PNG와 비교해 확인)
        """
        ascent, descent = self.metrics(line.pieces)
        content = ascent + descent
        extra = line.height - content
        if extra > 0 and content > 0:
            return ascent * line.height / content
        return ascent + extra / 2

    def layout(self, box: _TextBox, inner_w: float) -> list[_Line]:
        lines: list[_Line] = []
        y = 0.0
        for para in box.paragraphs:
            y += para.space_before_pt * self.px_per_pt
            for pieces in para.lines:
                for wrapped in self._wrap(pieces, inner_w if box.wrap else None):
                    height = self.line_height(wrapped, para.line_spacing)
                    width = sum(self.width(t, s) for t, s in wrapped)
                    lines.append(_Line(wrapped, para.align, y, height, width))
                    y += height
            y += para.space_after_pt * self.px_per_pt
        return lines

    def _wrap(self, pieces, max_w: Optional[float]):
        """글상자 너비를 넘는 한 가지 서식의 줄만 단어 단위로 나눈다 (Canva 글상자는 보통 넘치지 않는다)."""
        if max_w is None or len({s for _, s in pieces}) != 1:
            return [pieces]
        style = pieces[0][1]
        text = "".join(t for t, _ in pieces)
        if self.width(text, style) <= max_w * 1.02:
            return [pieces]
        lines, current = [], ""
        for word in text.split(" "):
            candidate = f"{current} {word}" if current else word
            if current and self.width(candidate, style) > max_w:
                lines.append([(current, style)])
                current = word
            else:
                current = candidate
        lines.append([(current, style)])
        return lines

    def margin(self, lines: list[_Line]) -> int:
        """글자가 상자를 넘거나 빛이 번질 자리 (빛은 가장 넓은 번짐의 2.5배까지)."""
        styles = [s for line in lines for _, s in line.pieces]
        biggest = max((s.size_pt for s in styles), default=12.0)
        glow = max((s.glow[0] * _GLOW_SIGMA_PER_RADIUS * 2.5 for s in styles if s.glow), default=0.0)
        neon = max((s.size_pt * max(NEON_GLOW_SIGMAS) * 2.5 for s in styles if s.neon), default=0.0)
        return round((biggest * 0.6 + max(glow, neon)) * self.px_per_pt) + 4

    def masks(self, lines: list[_Line], size: tuple[float, float], align_left: float,
              align_width: float, top: float) -> dict[_RunStyle, Image.Image]:
        """줄들을 서식별 글자 마스크(L)로 그린다 — size(w, h) 상자 + 사방 여백 크기, 상자 중심 = 마스크 중심."""
        margin = self.margin(lines)
        layer_size = (max(1, round(size[0] + 2 * margin)), max(1, round(size[1] + 2 * margin)))
        masks: dict[_RunStyle, Image.Image] = {}
        for line in lines:
            baseline = margin + top + line.top + self.baseline_offset(line)
            slack = align_width - line.width
            x = margin + align_left + {"ctr": slack / 2, "r": slack}.get(line.align, 0.0)
            for text, style in line.pieces:
                mask = masks.get(style)
                if mask is None:
                    mask = masks[style] = Image.new("L", layer_size, 0)
                font = self.font(style)
                spacing = style.spacing_pt * self.px_per_pt
                pen = ImageDraw.Draw(mask)
                if spacing:
                    for i, ch in enumerate(text):
                        pen.text((x + font.getlength(text[:i]) + spacing * i, baseline), ch,
                                 font=font, fill=255, anchor="ls")
                else:
                    pen.text((x, baseline), text, font=font, fill=255, anchor="ls")
                x += _text_width(font, text, spacing)
        return masks

    def paint(self, canvas: Image.Image, masks: dict[_RunStyle, Image.Image],
              cx: float, cy: float, rot: float) -> None:
        """마스크를 시계 방향으로 rot도 돌려 중심을 (cx, cy)에 두고, 빛을 먼저·글자 색을 나중에 입힌다."""
        if rot % 360:
            # 번짐은 방향이 없어(가우시안) 한 채널 마스크를 먼저 돌려도 결과가 같고, 색 레이어를 돌리는 것보다 빠르다
            masks = {style: mask.rotate(-rot, resample=Image.BICUBIC, expand=True)
                     for style, mask in masks.items()}
        fills = []
        for style, mask in masks.items():
            x, y = round(cx - mask.width / 2), round(cy - mask.height / 2)
            color = style.color
            if style.neon:
                color, glow_color = neon_colors(color)
                em = style.size_pt * self.px_per_pt
                _composite(canvas, _glow_layer(mask, tuple(f * em for f in NEON_GLOW_SIGMAS),
                                               NEON_GLOW_GAIN, glow_color), x, y)
            if style.glow and style.glow[0] > 0:
                sigma = style.glow[0] * self.px_per_pt * _GLOW_SIGMA_PER_RADIUS
                _composite(canvas, _glow_layer(mask, (sigma,), _GLOW_GAIN, style.glow[1]), x, y)
            if color[3]:
                fills.append((mask, color, x, y))
        for mask, color, x, y in fills:
            solid = Image.new("RGBA", mask.size, tuple(color[:3]) + (0,))
            solid.putalpha(mask if color[3] == 255 else mask.point(lambda v, a=color[3]: round(v * a / 255)))
            _composite(canvas, solid, x, y)


# ── 곡 제목 ───────────────────────────────────────────────────────────────────

def _tokens(words: list[str], width: Callable[[str], float],
            max_width: float) -> list[tuple[str, bool]]:
    """단어 → (조각, 앞에 공백) 목록. max_width보다 긴 단어는 어디서든 나눌 수 있게 글자 하나씩 조각낸다."""
    tokens: list[tuple[str, bool]] = []
    for word in words:
        if width(word) <= max_width:
            tokens.append((word, bool(tokens)))
        else:
            tokens.extend((ch, bool(tokens) and index == 0) for index, ch in enumerate(word))
    return tokens


def wrap_balanced(text: str, width: Callable[[str], float], max_width: float) -> list[str]:
    """가장 적은 줄 수로, 줄 길이가 고르게 나눈다.

    1) 가장 긴 줄이 가장 짧아지는 나눔(M)을 찾고, 2) 가장 긴 줄이 M×_PUNCT_BREAK_SLACK 이하인 나눔 중
    단어 가운데를 덜 자르고 → 쉼표 등 문장부호 자리에서 더 많이 나누고 → 가장 긴 줄이 짧은 것을 고른다.
    ('주의 은혜라, Your Grace Is Enough' → '주의 은혜라,' / 'Your Grace Is Enough')
    max_width보다 긴 단어(띄어쓰기 없는 긴 제목)는 글자 사이에서도 나눈다.
    """
    words = text.split()
    if not words:
        return []
    if width(" ".join(words)) <= max_width:
        return [" ".join(words)]
    tokens = _tokens(words, width, max_width)
    n = len(tokens)
    widths: dict[tuple[int, int], float] = {}

    def line(i: int, j: int) -> str:
        return tokens[i][0] + "".join((" " if space else "") + tok for tok, space in tokens[i + 1:j])

    def line_width(i: int, j: int) -> float:
        if (i, j) not in widths:
            widths[(i, j)] = width(line(i, j))
        return widths[(i, j)]

    def break_kind(j: int) -> str:  # tokens[j - 1]과 tokens[j] 사이에서 나눌 때
        if j >= n:
            return "end"
        if not tokens[j][1]:
            return "inside"
        if tokens[j - 1][0].endswith(_BREAK_AFTER) or tokens[j][0].startswith(_BREAK_BEFORE):
            return "punct"
        return "space"

    def solve(k: int, limit: float, start: tuple, extend: Callable) -> Optional[tuple[tuple, list[str]]]:
        """k줄 나눔 중 비용(튜플, 작을수록 좋음)이 가장 작은 것. 모든 줄은 limit 이하."""
        best: list[list[Optional[tuple]]] = [[None] * (n + 1) for _ in range(k + 1)]
        prev = [[-1] * (n + 1) for _ in range(k + 1)]
        best[0][0] = start
        for m in range(1, k + 1):
            for j in range(m, n - (k - m) + 1):
                for i in range(m - 1, j):
                    if best[m - 1][i] is None or line_width(i, j) > limit:
                        continue
                    cand = extend(best[m - 1][i], i, j)
                    if best[m][j] is None or cand < best[m][j]:
                        best[m][j], prev[m][j] = cand, i
        if best[k][n] is None:
            return None
        cuts, j = [], n
        for m in range(k, 0, -1):
            cuts.append((prev[m][j], j))
            j = prev[m][j]
        return best[k][n], [line(i, j) for i, j in reversed(cuts)]

    def balance(cost: tuple, i: int, j: int) -> tuple:
        return (max(cost[0], line_width(i, j)),)

    def prefer(cost: tuple, i: int, j: int) -> tuple:
        kind = break_kind(j)
        return (cost[0] + (kind == "inside"), cost[1] - (kind == "punct"), max(cost[2], line_width(i, j)))

    for k in range(2, n + 1):
        balanced = solve(k, max_width, (0.0,), balance)
        if balanced is None:
            continue
        limit = min(max_width, balanced[0][0] * _PUNCT_BREAK_SLACK) + 1e-6
        preferred = solve(k, limit, (0, 0, 0.0), prefer)
        return (preferred or balanced)[1]
    return [tok for tok, _ in tokens]


def layout_titles(titles: list[str], width_at: Callable[[float], Callable[[str], float]],
                  line_height: float, gap: float, max_width: float, center_y: float,
                  upper: float, lower: float) -> tuple[float, list[tuple[str, float]], float]:
    """곡 제목 배치 → (글자 배율, [(줄, 줄 위쪽 y)], 줄 높이).

    width_at(배율)은 그 배율의 글자 폭 함수. 제목 칸 영역 가운데(center_y)에 두되 [upper, lower]를
    넘으면 곡 사이 간격(최소 줄 높이의 _MIN_GAP_RATIO배)을, 그래도 넘치면 글자 크기를 줄인다.
    """
    titles = [" ".join(t.split()) for t in titles if t and t.strip()]
    if not titles:
        return 1.0, [], line_height
    available = max(1.0, lower - upper)
    chosen = None
    for shrink in _SHRINK_STEPS:
        width = width_at(shrink)
        blocks = [wrap_balanced(t, width, max_width) for t in titles]
        n_lines = sum(len(b) for b in blocks)
        lh, g = line_height * shrink, gap * shrink
        height = n_lines * lh + (len(blocks) - 1) * g
        if height > available and len(blocks) > 1:
            g = max(0.0, (available - n_lines * lh) / (len(blocks) - 1))
            height = n_lines * lh + (len(blocks) - 1) * g
        chosen = (shrink, blocks, lh, g, height)
        if height <= available + 0.5 and (len(blocks) == 1 or g >= _MIN_GAP_RATIO * lh - 1e-6):
            break
    shrink, blocks, lh, g, height = chosen
    top = center_y - height / 2
    top = max(upper, min(top, lower - height)) if height <= available else upper
    placed: list[tuple[str, float]] = []
    y = top
    for index, block in enumerate(blocks):
        if index:
            y += g
        for text in block:
            placed.append((text, y))
            y += lh
    return shrink, placed, lh


@dataclass
class _TitleArea:
    style: _RunStyle
    align: str
    line_height_px: float
    gap_px: float
    center_x: float
    center_y: float
    max_width: float
    upper: float
    lower: float
    slot_ids: set[int] = field(default_factory=set)


def _find_title_slots(texts: list[_Element]) -> list[_Element]:
    by_alt = []
    for element in texts:
        m = _TITLE_ALT_RE.fullmatch(element.alt.strip())
        if m:
            by_alt.append((int(m.group(1)), element))
    if by_alt:
        return [e for _, e in sorted(by_alt, key=lambda pair: pair[0])]

    groups: dict[tuple, list[_Element]] = {}
    for element in texts:
        if element.xfrm.rot % 360 or element.alt_words & (_ACCENT_ALTS | _NEON_ALTS):
            continue
        style, para = element.first_style()
        key = (style.typeface, style.size_pt, style.color, para.line_spacing)
        groups.setdefault(key, []).append(element)
    candidates = [g for g in groups.values() if len(g) >= 2]
    if not candidates:
        return []
    best = max(candidates, key=lambda g: (len(g), sum(len(e.text.paragraphs) for e in g)))
    return sorted(best, key=lambda e: e.xfrm.y)


def _title_area(elements: list[_Element], painter: _Painter) -> Optional[_TitleArea]:
    texts = [e for e in elements if e.kind == "text"]
    slots = _find_title_slots(texts)
    if not slots:
        return None
    style, para = slots[0].first_style()
    line_height_px = painter.line_height(para.lines[0], para.line_spacing)

    ordered = sorted(slots, key=lambda e: e.xfrm.y)
    gaps = [b.xfrm.y - a.xfrm.bottom for a, b in zip(ordered, ordered[1:])]
    gap_px = max(sum(gaps) / len(gaps), _MIN_GAP_RATIO * line_height_px) if gaps else line_height_px
    region_top = ordered[0].xfrm.y
    region_bottom = max(e.xfrm.bottom for e in ordered)
    left = min(e.xfrm.x for e in ordered)
    right = max(e.xfrm.x + e.xfrm.w for e in ordered)

    # 위·아래 경계: 제목 칸과 가로로 겹치는, 회전 없는 다른 글상자 (없으면 제목 칸 영역까지만)
    slot_ids = {id(e) for e in slots}
    above = [e.xfrm.bottom for e in texts if id(e) not in slot_ids and not e.xfrm.rot % 360
             and e.xfrm.x < right and e.xfrm.x + e.xfrm.w > left and e.xfrm.bottom <= region_top + 1]
    below = [e.xfrm.y for e in texts if id(e) not in slot_ids and not e.xfrm.rot % 360
             and e.xfrm.x < right and e.xfrm.x + e.xfrm.w > left and e.xfrm.y >= region_bottom - 1]
    margin = gap_px * _EDGE_MARGIN_RATIO
    upper = min(max(above) + margin, region_top) if above else region_top
    lower = max(min(below) - margin, region_bottom) if below else region_bottom
    return _TitleArea(
        style=style, align=para.align, line_height_px=line_height_px, gap_px=gap_px,
        center_x=sum(e.xfrm.cx for e in ordered) / len(ordered),
        center_y=(region_top + region_bottom) / 2,
        max_width=max(e.xfrm.w for e in ordered), upper=upper, lower=lower, slot_ids=slot_ids,
    )


def _draw_titles(canvas: Image.Image, painter: _Painter, area: _TitleArea, song_titles: list[str]) -> None:
    style = area.style

    def width_at(shrink: float) -> Callable[[str], float]:
        scaled = replace(style, size_pt=style.size_pt * shrink, spacing_pt=style.spacing_pt * shrink)
        return lambda s: painter.width(s, scaled)

    shrink, placed, line_h = layout_titles(
        song_titles, width_at, area.line_height_px, area.gap_px, area.max_width,
        area.center_y, area.upper, area.lower,
    )
    if not placed:
        return
    scaled = replace(style, size_pt=style.size_pt * shrink, spacing_pt=style.spacing_pt * shrink)
    top = placed[0][1]
    lines = [_Line([(text, scaled)], area.align, y - top, line_h, painter.width(text, scaled))
             for text, y in placed]
    total_h = lines[-1].top + line_h
    width = max(area.max_width, max(line.width for line in lines))
    masks = painter.masks(lines, (width, total_h), 0.0, width, 0.0)
    painter.paint(canvas, masks, area.center_x, top + total_h / 2, 0.0)


# ── 진입점 ────────────────────────────────────────────────────────────────────

def _slide_background(slide) -> tuple[int, int, int, int]:
    for owner in (slide, slide.slide_layout, slide.slide_layout.slide_master):
        bg = owner._element.find(f"{qn('p:cSld')}/{qn('p:bg')}")
        fill = bg.find(f"{qn('p:bgPr')}/{qn('a:solidFill')}") if bg is not None else None
        if fill is not None:
            try:
                return _srgb(fill)
            except UnsupportedTemplate:
                break
    return (255, 255, 255, 255)


def _draw_picture(canvas: Image.Image, element: _Element) -> None:
    xfrm = element.xfrm
    size = (max(1, round(xfrm.w)), max(1, round(xfrm.h)))
    image = element.image.convert("RGBa").resize(size, Image.LANCZOS).convert("RGBA")
    if xfrm.flip_h:
        image = image.transpose(Image.FLIP_LEFT_RIGHT)
    if xfrm.flip_v:
        image = image.transpose(Image.FLIP_TOP_BOTTOM)
    _place(canvas, image, xfrm.cx, xfrm.cy, xfrm.rot)


def _draw_text_box(canvas: Image.Image, painter: _Painter, element: _Element) -> None:
    box, xfrm = element.text, element.xfrm
    l_ins, t_ins, r_ins, b_ins = (v * painter.px_per_emu for v in box.insets_emu)
    inner_w = max(1.0, xfrm.w - l_ins - r_ins)
    lines = painter.layout(box, inner_w)
    if not lines:
        return
    total_h = lines[-1].top + lines[-1].height
    inner_h = xfrm.h - t_ins - b_ins
    offset = {"ctr": (inner_h - total_h) / 2, "b": inner_h - total_h}.get(box.anchor, 0.0)
    masks = painter.masks(lines, (xfrm.w, xfrm.h), l_ins, inner_w, t_ins + offset)
    painter.paint(canvas, masks, xfrm.cx, xfrm.cy, xfrm.rot)


def _apply_alt_effects(elements: list[_Element], accent_rgb: Optional[tuple[int, int, int]]) -> None:
    """대체 텍스트 song/list → 주차 색, neon → 네온 효과."""
    for element in elements:
        if element.kind != "text":
            continue
        words = element.alt_words
        accent = bool(accent_rgb) and bool(words & _ACCENT_ALTS)
        neon = bool(words & _NEON_ALTS)
        if not (accent or neon):
            continue
        for para in element.text.paragraphs:
            for line in para.lines:
                for i, (text, style) in enumerate(line):
                    if accent:
                        style = replace(style, color=tuple(accent_rgb[:3]) + (style.color[3],))
                    if neon:
                        style = replace(style, neon=True)
                    line[i] = (text, style)


def render_songlist_card(template_path: str, song_titles: list[str], output_png_path: str, *,
                         accent_rgb: Optional[tuple[int, int, int]] = None,
                         long_edge_px: int = DEFAULT_LONG_EDGE_PX) -> None:
    """템플릿 첫 슬라이드에 곡 제목을 넣어 PNG로 저장한다.

    accent_rgb: 대체 텍스트가 song/list인 글상자의 색 (주차 색). None이면 템플릿 색 그대로.
    """
    prs = Presentation(template_path)
    if not len(prs.slides):
        raise UnsupportedTemplate("슬라이드가 없습니다")
    slide = prs.slides[0]
    px_per_emu = long_edge_px / max(prs.slide_width, prs.slide_height)
    size = (round(prs.slide_width * px_per_emu), round(prs.slide_height * px_per_emu))

    elements = _read_elements(slide, px_per_emu)
    _apply_alt_effects(elements, accent_rgb)
    painter = _Painter(_FontBook(_embedded_fonts(prs), _theme_fonts(prs)), px_per_emu)
    area = _title_area(elements, painter)
    if area is None:
        raise UnsupportedTemplate("곡 제목 칸을 찾지 못했습니다 (대체 텍스트 '곡 1' 등)")

    canvas = Image.new("RGBA", size, _slide_background(slide))
    titles_drawn = False
    for element in elements:
        if id(element) in area.slot_ids:
            if not titles_drawn:  # 제목은 첫 제목 칸의 순서(z-order)에 한 번만 그린다
                _draw_titles(canvas, painter, area, song_titles)
                titles_drawn = True
        elif element.kind == "picture":
            _draw_picture(canvas, element)
        elif element.kind == "fill":
            layer = Image.new("RGBA", (max(1, round(element.xfrm.w)), max(1, round(element.xfrm.h))),
                              element.fill)
            _place(canvas, layer, element.xfrm.cx, element.xfrm.cy, element.xfrm.rot)
        else:
            _draw_text_box(canvas, painter, element)
    canvas.convert("RGB").save(output_png_path, "PNG", compress_level=PNG_COMPRESS_LEVEL)
