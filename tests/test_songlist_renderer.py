"""송리스트 카드 렌더러(src/songlist_renderer.py) 테스트."""
import colorsys
import io
import os
import struct
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import pytest
from PIL import Image, ImageChops
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN
from pptx.util import Emu, Pt

import songlist_builder
import songlist_renderer as renderer
from songlist_renderer import (
    UnsupportedTemplate,
    layout_titles,
    neon_colors,
    render_songlist_card,
    unwrap_embedded_font,
    wrap_balanced,
)

FAKE_TTF = b"\x00\x01\x00\x00" + bytes(range(256)) * 2


def _eot(font: bytes, flags: int = 0) -> bytes:
    """EOT 머리말(고정부 82바이트 + 이름 등은 생략) 뒤에 글꼴 데이터를 붙인 최소 EOT."""
    rest = b"\0" * 66
    eot_size = 16 + len(rest) + len(font)
    return struct.pack("<IIII", eot_size, len(font), 0x00020001, flags) + rest + font


class TestUnwrapEmbeddedFont:
    def test_plain_eot(self):
        assert unwrap_embedded_font(_eot(FAKE_TTF)) == FAKE_TTF

    def test_xor_encrypted_eot(self):
        encrypted = bytes(b ^ 0x50 for b in FAKE_TTF)
        assert unwrap_embedded_font(_eot(encrypted, flags=0x10000000)) == FAKE_TTF

    def test_raw_font_is_returned_as_is(self):
        assert unwrap_embedded_font(FAKE_TTF) == FAKE_TTF

    def test_mtx_compressed_is_not_supported(self):
        assert unwrap_embedded_font(_eot(FAKE_TTF, flags=0x4)) is None

    def test_garbage(self):
        assert unwrap_embedded_font(b"not a font at all" * 10) is None
        assert unwrap_embedded_font(b"") is None


def _width(text: str) -> float:
    """한글은 2칸, 나머지는 1칸."""
    return sum(2 if "가" <= ch <= "힣" else 1 for ch in text)


class TestWrapBalanced:
    def test_short_title_stays_on_one_line(self):
        assert wrap_balanced("  주님의   선하심 ", _width, 40) == ["주님의 선하심"]

    def test_lines_are_balanced(self):
        # 가장 적은 줄 수(2줄) 중 가장 긴 줄이 가장 짧은 나눔
        assert wrap_balanced("사랑하는 자야 일어나 함께 가자", _width, 20) == ["사랑하는 자야", "일어나 함께 가자"]

    def test_prefers_break_after_comma(self):
        # 고르게만 나누면 '주의 은혜라, Your' / 'Grace Is Enough'
        assert wrap_balanced("주의 은혜라, Your Grace Is Enough", _width, 24) == [
            "주의 은혜라,", "Your Grace Is Enough",
        ]

    def test_comma_break_is_skipped_when_too_unbalanced(self):
        lines = wrap_balanced("주, Way Maker Miracle Worker", _width, 20)
        assert lines[0] != "주,"
        assert all(_width(line) <= 20 for line in lines)

    def test_long_word_without_spaces_splits_evenly(self):
        assert wrap_balanced("가나다라마바사아자차카타파하", _width, 20) == ["가나다라마바사", "아자차카타파하"]

    def test_every_line_fits(self):
        text = "하나님의어린양예수그리스도우리의구원자 (Lamb of God)"
        lines = wrap_balanced(text, _width, 22)
        assert all(_width(line) <= 22 for line in lines)
        assert "".join(lines).replace(" ", "") == text.replace(" ", "")


class TestLayoutTitles:
    @staticmethod
    def width_at(shrink):
        return lambda text: _width(text) * 10 * shrink

    def test_single_title_is_centered(self):
        shrink, placed, line_h = layout_titles(["주님"], self.width_at, 40, 30, 300, 500, 300, 700)
        assert shrink == 1.0 and line_h == 40
        assert placed == [("주님", 480.0)]

    def test_gaps_shrink_before_text(self):
        titles = [f"곡{i}" for i in range(7)]  # 7×40 + 6×30 = 460 > 400
        shrink, placed, line_h = layout_titles(titles, self.width_at, 40, 30, 300, 500, 300, 700)
        assert shrink == 1.0
        tops = [y for _, y in placed]
        assert tops[1] - tops[0] == pytest.approx(60.0)  # 줄 40 + 간격 20
        assert tops[0] >= 300 and tops[-1] + line_h <= 700 + 1e-6

    def test_text_shrinks_when_gaps_are_not_enough(self):
        titles = [f"곡{i}" for i in range(12)]  # 12×40 = 480 > 400
        shrink, placed, line_h = layout_titles(titles, self.width_at, 40, 30, 300, 500, 300, 700)
        assert shrink < 1.0
        assert placed[0][1] >= 300 - 1e-6 and placed[-1][1] + line_h <= 700 + 1e-6

    def test_blank_titles_are_ignored(self):
        assert layout_titles(["", "  "], self.width_at, 40, 30, 300, 500, 300, 700)[1] == []


def test_neon_colors_keep_hue():
    fill, glow = neon_colors((0x99, 0xB8, 0xD2, 255))
    hue = colorsys.rgb_to_hls(0x99 / 255, 0xB8 / 255, 0xD2 / 255)[0]
    for color in (fill, glow):
        assert colorsys.rgb_to_hls(*(c / 255 for c in color[:3]))[0] == pytest.approx(hue, abs=0.01)
        assert color[3] == 255
    assert sum(fill[:3]) > sum((0x99, 0xB8, 0xD2))  # 글자는 더 밝게
    assert colorsys.rgb_to_hls(*(c / 255 for c in glow[:3]))[1] == pytest.approx(0.48, abs=0.01)


# ── 렌더링 ─────────────────────────────────────────────────────────────────────

SLIDE_W, SLIDE_H = 10287000, 12852400  # Canva 1080×1350 내보내기와 같은 크기
DARK = RGBColor(0x24, 0x24, 0x24)
BLUE = RGBColor(0x99, 0xB8, 0xD2)
BG = (230, 236, 242)


def _make_template(path, *, title_alts=True, song_alt="song", extra=None):
    prs = Presentation()
    prs.slide_width, prs.slide_height = Emu(SLIDE_W), Emu(SLIDE_H)
    slide = prs.slides.add_slide(prs.slide_layouts[6])  # 빈 레이아웃
    buf = io.BytesIO()
    Image.new("RGB", (108, 135), BG).save(buf, "PNG")
    buf.seek(0)
    slide.shapes.add_picture(buf, 0, 0, Emu(SLIDE_W), Emu(SLIDE_H))

    def box(text, y, size, color, alt="", rotation=0.0, height=800000):
        shape = slide.shapes.add_textbox(Emu(1000000), Emu(y), Emu(8287000), Emu(height))
        shape.rotation = rotation
        para = shape.text_frame.paragraphs[0]
        para.alignment = PP_ALIGN.CENTER
        run = para.add_run()
        run.text = text
        run.font.size = Pt(size)
        run.font.color.rgb = color
        if alt:
            shape._element.nvSpPr.cNvPr.set("descr", alt)
        return shape

    box("Song", 500000, 120, BLUE, alt=song_alt, rotation=-5.74, height=2500000)
    box("@SONGFORTHISWEEK", 3600000, 30, DARK)
    for i, y in enumerate((5200000, 6600000, 7600000), start=1):
        box(f"예시 제목 {i}", y, 32, DARK, alt=f"곡 {i}" if title_alts else "")
    box("SCC YOUTH A.TEMPO", 10800000, 18, DARK)
    if extra:
        extra(slide)
    prs.save(path)
    return path


def _render(template, titles, tmp_path, name, **kwargs):
    out = tmp_path / f"{name}.png"
    render_songlist_card(str(template), titles, str(out), long_edge_px=400, **kwargs)
    return Image.open(out).convert("RGB")


def _px(emu_y):
    return round(emu_y * 400 / SLIDE_H)


def test_render_draws_titles_in_the_title_area(tmp_path):
    template = _make_template(tmp_path / "t.pptx")
    empty = _render(template, [], tmp_path, "empty")
    card = _render(template, ["주님의 선하심", "Way Maker", "예배합니다"], tmp_path, "card")
    assert card.size == (320, 400)
    changed = ImageChops.difference(card, empty).getbbox()
    assert changed is not None
    # 제목은 @SONGFORTHISWEEK 아래, SCC YOUTH 위에만 그려진다
    assert changed[1] >= _px(3600000 + 800000) and changed[3] <= _px(10800000)
    # 템플릿의 예시 제목은 그리지 않는다
    assert empty.getpixel((160, _px(6600000 + 400000))) == BG


def test_render_fits_many_titles_between_neighbours(tmp_path):
    template = _make_template(tmp_path / "t.pptx")
    empty = _render(template, [], tmp_path, "empty")
    titles = [f"아주 긴 찬양 제목 번호 {i} 입니다" for i in range(9)]
    changed = ImageChops.difference(_render(template, titles, tmp_path, "many"), empty).getbbox()
    assert changed[1] >= _px(3600000 + 800000) and changed[3] <= _px(10800000)


def test_accent_color_and_neon(tmp_path):
    accent = (200, 40, 40)
    region = (40, 0, 280, _px(3000000))

    def reddish(image):
        data = image.crop(region).tobytes()
        return sum(1 for i in range(0, len(data), 3) if data[i] > data[i + 1] + 60 and data[i] > data[i + 2] + 60)

    plain = _render(_make_template(tmp_path / "a.pptx"), [], tmp_path, "plain")
    colored = _render(_make_template(tmp_path / "a.pptx"), [], tmp_path, "colored", accent_rgb=accent)
    assert reddish(plain) == 0 and reddish(colored) > 50

    neon_tpl = _make_template(tmp_path / "n.pptx", song_alt="song neon")
    neon = _render(neon_tpl, [], tmp_path, "neon", accent_rgb=accent)
    glow_only = ImageChops.difference(neon, colored).getbbox()
    assert glow_only is not None  # 빛이 글자 주변까지 번진다


def test_title_slots_without_alt_text(tmp_path):
    # 대체 텍스트가 없으면 같은 서식 글상자가 가장 많은 묶음(예시 제목 3칸)을 제목 칸으로 본다
    template = _make_template(tmp_path / "t.pptx", title_alts=False)
    empty = _render(template, [], tmp_path, "empty")
    changed = ImageChops.difference(_render(template, ["주님의 선하심"], tmp_path, "card"), empty).getbbox()
    assert changed is not None and changed[1] >= _px(4400000) and changed[3] <= _px(10800000)


def test_unsupported_element_raises(tmp_path):
    def add_group(slide):
        group = slide.shapes.add_group_shape()
        group.shapes.add_textbox(0, 0, Emu(100000), Emu(100000)).text_frame.text = "x"

    template = _make_template(tmp_path / "g.pptx", extra=add_group)
    with pytest.raises(UnsupportedTemplate):
        render_songlist_card(str(template), ["a"], str(tmp_path / "out.png"), long_edge_px=200)


def test_builder_uses_renderer_first(tmp_path, monkeypatch):
    def no_fallback(*args, **kwargs):
        raise AssertionError("렌더러가 그릴 수 있으면 LibreOffice를 쓰지 않는다")

    monkeypatch.setattr(songlist_builder, "export_pptx_to_png", no_fallback)
    monkeypatch.setattr(songlist_builder.sys, "platform", "linux")
    out = tmp_path / "card.png"
    week = songlist_builder.build_songlist_card(str(_make_template(tmp_path / "t.pptx")), ["주님"], str(out))
    assert out.exists() and 1 <= week <= 53


def test_builder_falls_back_for_unsupported_template(tmp_path, monkeypatch):
    calls = []

    def unsupported(*args, **kwargs):
        raise UnsupportedTemplate("test")

    def fake_export(pptx_path, png_path, **kwargs):
        calls.append(pptx_path)
        Image.new("RGB", (10, 10)).save(png_path)

    monkeypatch.setattr(songlist_builder, "render_songlist_card", unsupported)
    monkeypatch.setattr(songlist_builder, "export_pptx_to_png", fake_export)
    monkeypatch.setattr(songlist_builder.sys, "platform", "linux")
    out = tmp_path / "card.png"
    songlist_builder.build_songlist_card(str(_make_template(tmp_path / "t.pptx")), ["주님"], str(out))
    assert len(calls) == 1 and out.exists()


def test_missing_font_falls_back(tmp_path, caplog):
    book = renderer._FontBook({})
    font = book.get("No Such Font 12345", 20)
    assert font.getlength("가나다") > 0
