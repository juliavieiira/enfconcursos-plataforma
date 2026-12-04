#!/usr/bin/env python3
"""
Fábrica Automática de Vídeos Verticais v3.0 (Reels / YouTube Shorts / TikTok)
Plataforma: Plantão Aprova (Enfermagem & SUS — SELECON e FCC)

Melhorias v3.0:
- Visual limpo e sofisticado no topo (sem barra amarela berrante): "BANCA FCC • ENFERMAGEM"
- Logo + "PLANTÃO APROVA" 100% centralizados no topo
- Sempre 4 alternativas (A, B, C, D) mantendo tamanho grande e nítido das opções
- Texto do enunciado ainda MAIOR (até 52px Bold em enunciados curtos)
- Sublinhado + marca-texto SINCRONIZADO EM TEMPO REAL com a voz (WordBoundary)
- Gancho imediato ("80% erram essa!"), chamada de PAUSA e cronômetro do vídeo embaixo
"""

import argparse
import asyncio
import json
import math
import re
import struct
import subprocess
import tempfile
import unicodedata
import wave
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT_DIR = Path(__file__).resolve().parent.parent
LOGO_PATH = ROOT_DIR / "site-enfermagem" / "public" / "logo-icone.png"
BANK_FCC = ROOT_DIR / "02_BANCO_DE_QUESTOES" / "questoes_fcc_enfermagem.json"
BANK_SELECON = ROOT_DIR / "02_BANCO_DE_QUESTOES" / "questoes_selecon_enfermagem.json"
HIST_PATH = ROOT_DIR / "scripts" / "historico_videos_gerados.json"

FONT_BOLD = "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"
FONT_REG = "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"

W, H = 1080, 1920
FPS = 30
YOUTUBE_CODE = "7391846205"

VOZES = {
    "masculina": "pt-BR-AntonioNeural",
    "feminina": "pt-BR-FranciscaNeural",
}


def load_font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def measure_text(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont):
    bbox = draw.textbbox((0, 0), text, font=font)
    return bbox[2] - bbox[0], bbox[3] - bbox[1]


def wrap_lines(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont, max_width: int):
    words = text.split()
    lines = []
    current = ""
    for w in words:
        test = f"{current} {w}".strip()
        tw, _ = measure_text(draw, test, font)
        if tw <= max_width:
            current = test
        else:
            if current:
                lines.append(current)
            current = w
    if current:
        lines.append(current)
    return lines


def draw_rounded_rect(draw, xy, radius, fill=None, outline=None, width=1):
    draw.rounded_rectangle(xy, radius=radius, fill=fill, outline=outline, width=width)


def normalize_token(s: str) -> str:
    s = unicodedata.normalize("NFD", s.lower())
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9]", "", s)


def limitar_para_4_alternativas(questao: dict) -> dict:
    """Garante exatamente 4 alternativas (A, B, C, D) preservando sempre o gabarito correto."""
    q = dict(questao)
    alts = [dict(a) for a in questao.get("alternativas", [])]
    if len(alts) <= 4:
        return q

    gab = questao["resposta_correta"]
    correta = next((a for a in alts if a["id"] == gab), None)
    erradas = [a for a in alts if a["id"] != gab]

    # Mantém a correta + 3 distratores na ordem original (removendo a última incorreta ou a mais longa)
    # Remove o distrator mais longo entre os incorretos para deixar a tela ainda mais limpa
    errada_remover = max(erradas, key=lambda x: len(x.get("texto", "")))
    mantidas = [a for a in alts if a is not errada_remover][:4]
    if correta and correta not in mantidas:
        mantidas[-1] = correta

    letras = ["A", "B", "C", "D"]
    novo_gab = "A"
    novas_alts = []
    for idx, item in enumerate(mantidas):
        nova_letra = letras[idx]
        if item["id"] == gab:
            novo_gab = nova_letra
        novas_alts.append({"id": nova_letra, "texto": item["texto"]})

    q["alternativas"] = novas_alts
    q["resposta_correta"] = novo_gab
    return q


def build_background() -> Image.Image:
    """Fundo vertical gradiente verde-esmeralda oficial limpo com ECG sutil."""
    grid = Image.new("RGB", (2, 3))
    c_top = (2, 34, 27)      # #02221B
    c_mid = (6, 78, 59)      # #064E3B
    c_bot = (3, 38, 30)      # #03261E
    for x in range(2):
        grid.putpixel((x, 0), c_top)
        grid.putpixel((x, 1), c_mid)
        grid.putpixel((x, 2), c_bot)
    bg = grid.resize((W, H), Image.BILINEAR).convert("RGBA")

    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)

    for base_y in (92, H - 140):
        pts = [
            (0, base_y), (220, base_y), (245, base_y - 16), (265, base_y + 10),
            (285, base_y - 52), (305, base_y + 34), (325, base_y - 10),
            (350, base_y), (720, base_y), (745, base_y - 16), (765, base_y + 10),
            (785, base_y - 52), (805, base_y + 34), (825, base_y - 10),
            (850, base_y), (W, base_y),
        ]
        od.line(pts, fill=(110, 231, 183, 30), width=3)

    return Image.alpha_composite(bg, overlay).convert("RGB")


def generate_sfx_wav(path: Path, kind: str, duration: float = 5.0, sample_rate: int = 44100):
    total_samples = int(duration * sample_rate)
    samples = [0.0] * total_samples

    if kind == "tictac":
        for sec in range(int(duration)):
            for offset, freq, amp in [(0.0, 980.0, 0.42), (0.5, 740.0, 0.16)]:
                start = int((sec + offset) * sample_rate)
                blip_len = int(0.055 * sample_rate)
                for i in range(blip_len):
                    idx = start + i
                    if idx >= total_samples:
                        break
                    t = i / sample_rate
                    env = math.exp(-t * 58.0)
                    samples[idx] += math.sin(2.0 * math.pi * freq * t) * env * amp
    elif kind == "ding":
        freqs = [(1046.5, 0.30), (1318.5, 0.24), (1568.0, 0.18)]
        for i in range(total_samples):
            t = i / sample_rate
            attack = min(1.0, t / 0.012)
            decay = math.exp(-t * 4.2)
            val = sum(math.sin(2.0 * math.pi * f * t) * a for f, a in freqs)
            samples[i] = val * attack * decay

    with wave.open(str(path), "w") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        raw = bytearray()
        for s in samples:
            clamped = max(-0.95, min(0.95, s))
            raw.extend(struct.pack("<h", int(clamped * 32767)))
        wf.writeframes(bytes(raw))


async def synth_tts_with_boundaries(text: str, voice: str, out_mp3: Path, rate: str = "+20%"):
    """Sintetiza áudio MP3 e retorna lista de timestamps exatos de cada palavra (WordBoundary)."""
    import edge_tts
    comm = edge_tts.Communicate(text=text, voice=voice, rate=rate, boundary="WordBoundary")
    boundaries = []
    with open(out_mp3, "wb") as f:
        async for chunk in comm.stream():
            if chunk["type"] == "audio":
                f.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                start_s = chunk["offset"] / 1e7
                dur_s = chunk["duration"] / 1e7
                boundaries.append({
                    "start": start_s,
                    "end": start_s + dur_s,
                    "text": chunk["text"],
                    "norm": normalize_token(chunk["text"]),
                })
    return boundaries


def get_audio_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1", str(path),
        ],
        text=True,
    ).strip()
    return float(out)


def fmt_mmss(sec: float) -> str:
    s = max(0, int(sec))
    return f"{s // 60:02d}:{s % 60:02d}"


def build_word_timings(display_words: list, boundaries: list, audio_dur: float) -> list:
    """
    Alinha cada palavra exibida na tela com o intervalo (start, end) vindo do WordBoundary.
    Se alguma palavra for subdividida ou tiver pontuação/sigla, faz interpolação suave garantida.
    """
    n = len(display_words)
    if n == 0:
        return []
    if not boundaries:
        step = audio_dur / n
        return [(i * step, (i + 1) * step) for i in range(n)]

    timings = [None] * n
    b_idx = 0
    nb = len(boundaries)

    for i, dw in enumerate(display_words):
        dn = normalize_token(dw)
        matched = False
        # Procura correspondência nos próximos 4 tokens do boundary
        for look in range(b_idx, min(nb, b_idx + 5)):
            bn = boundaries[look]["norm"]
            if bn and dn and (bn == dn or bn in dn or dn in bn):
                timings[i] = (boundaries[look]["start"], boundaries[look]["end"])
                b_idx = look + 1
                matched = True
                break
        if not matched and b_idx < nb:
            timings[i] = (boundaries[b_idx]["start"], boundaries[b_idx]["end"])
            b_idx += 1

    # Preenche quaisquer lacunas interpolando entre vizinhos
    for i in range(n):
        if timings[i] is None:
            prev_end = timings[i - 1][1] if i > 0 and timings[i - 1] else 0.0
            timings[i] = (prev_end, min(audio_dur, prev_end + 0.25))

    return timings


def draw_video_progress_bar(img: Image.Image, current_sec: float, total_sec: float):
    """Cronômetro + barra de progresso total do vídeo na parte inferior (safe zone)."""
    draw = ImageDraw.Draw(img)
    margin_l = 58
    margin_r = 82
    bar_w = W - margin_l - margin_r
    y_top = 1668

    frac = max(0.0, min(1.0, current_sec / max(0.01, total_sec)))
    f_time = load_font(FONT_BOLD, 26)
    f_lbl = load_font(FONT_BOLD, 23)

    draw_rounded_rect(
        draw,
        (margin_l, y_top, margin_l + bar_w, y_top + 74),
        radius=16,
        fill=(2, 28, 22),
        outline=(22, 92, 74),
        width=2,
    )

    draw.text((margin_l + 22, y_top + 11), "TEMPO DO VÍDEO", font=f_lbl, fill=(167, 243, 208))
    time_txt = f"{fmt_mmss(current_sec)} / {fmt_mmss(total_sec)}"
    tw, _ = measure_text(draw, time_txt, f_time)
    draw.text((margin_l + bar_w - tw - 22, y_top + 9), time_txt, font=f_time, fill=(253, 230, 138))

    track_x0 = margin_l + 22
    track_x1 = margin_l + bar_w - 22
    track_y0 = y_top + 46
    track_y1 = y_top + 60
    draw_rounded_rect(draw, (track_x0, track_y0, track_x1, track_y1), radius=7, fill=(6, 56, 44))
    fill_w = max(14, int((track_x1 - track_x0) * frac))
    draw_rounded_rect(draw, (track_x0, track_y0, track_x0 + fill_w, track_y1), radius=7, fill=(110, 231, 183))


def prepare_layout_metrics(questao: dict):
    """Pré-calcula quebra de linhas e posições exatas de cada palavra do enunciado."""
    tmp_img = Image.new("RGB", (W, H))
    draw = ImageDraw.Draw(tmp_img)

    margin_l = 54
    margin_r = 78
    card_w = W - margin_l - margin_r  # 948px
    pad_x = 40
    inner_w = card_w - pad_x * 2      # 868px

    enunciado = questao["enunciado"].strip()
    if enunciado and enunciado[-1] not in ".?!:":
        enunciado += ":"

    # Fontes BEM maiores para textos curtos (aproveitando que agora são só 4 alternativas!)
    if len(enunciado) <= 105:
        en_size = 52
    elif len(enunciado) <= 145:
        en_size = 48
    elif len(enunciado) <= 190:
        en_size = 44
    else:
        en_size = 39

    f_enun = load_font(FONT_BOLD, en_size)
    en_lines = wrap_lines(draw, enunciado, f_enun, inner_w)
    line_h = en_size + 16

    # Mapeia cada palavra individual com sua posição (line_idx, x_offset, width, text)
    word_boxes = []
    space_w, _ = measure_text(draw, " ", f_enun)
    for l_idx, line in enumerate(en_lines):
        cur_x = 0
        for w_tok in line.split():
            ww, wh = measure_text(draw, w_tok, f_enun)
            word_boxes.append({
                "line_idx": l_idx,
                "x": cur_x,
                "w": ww,
                "h": wh,
                "text": w_tok,
            })
            cur_x += ww + space_w

    alts = questao.get("alternativas", [])
    max_alt_len = max((len(a["texto"]) for a in alts), default=20)
    # Mantém o tamanho grande das alternativas que o usuário aprovou
    alt_size = 40 if max_alt_len <= 24 else (35 if max_alt_len <= 44 else 29)
    f_alt = load_font(FONT_BOLD, alt_size)

    alt_layouts = []
    total_alts_h = 0
    for a in alts:
        lines = wrap_lines(draw, a["texto"].strip(), f_alt, inner_w - 132)
        box_h = max(86, len(lines) * (alt_size + 10) + 32)
        alt_layouts.append((a, lines, box_h))
        total_alts_h += box_h + 18

    en_block_h = len(en_lines) * line_h
    card_top = 318
    card_h = 26 + 46 + 26 + en_block_h + 28 + total_alts_h + 16
    card_bottom = min(card_top + card_h, 1385)

    return {
        "margin_l": margin_l,
        "margin_r": margin_r,
        "card_w": card_w,
        "pad_x": pad_x,
        "inner_w": inner_w,
        "card_top": card_top,
        "card_bottom": card_bottom,
        "en_size": en_size,
        "line_h": line_h,
        "en_lines": en_lines,
        "word_boxes": word_boxes,
        "alt_size": alt_size,
        "alt_layouts": alt_layouts,
    }


def render_frame_v3(
    bg_base: Image.Image,
    logo_img: Image.Image,
    questao: dict,
    metrics: dict,
    header_banca: str,
    badge_card: str,
    explicacao_curta: str,
    phase: str,
    active_word_idx: int = -1,
    active_alt_idx: int = -1,
    timer_remaining: float = 5.0,
    pulse: float = 0.0,
) -> Image.Image:
    """Renderiza frame v3.1 com topo editorial limpo, 4 alternativas, sublinhado ao vivo e destaque por alternativa."""
    img = bg_base.copy()
    draw = ImageDraw.Draw(img)

    margin_l = metrics["margin_l"]
    card_w = metrics["card_w"]
    pad_x = metrics["pad_x"]
    inner_w = metrics["inner_w"]
    card_top = metrics["card_top"]
    card_bottom = metrics["card_bottom"]

    # 1. TOPO 100% CENTRALIZADO: Logo + PLANTÃO APROVA (y=114)
    y_top = 114
    logo_sz = 82
    f_brand = load_font(FONT_BOLD, 48)
    f_sub = load_font(FONT_BOLD, 23)

    pw1, _ = measure_text(draw, "PLANTÃO ", f_brand)
    pw2, _ = measure_text(draw, "APROVA", f_brand)
    sub_txt = "ESTUDE SÓ O QUE CAI NA SUA BANCA"
    sw, _ = measure_text(draw, sub_txt, f_sub)
    text_block_w = max(pw1 + pw2, sw)
    gap_logo = 20
    total_brand_w = logo_sz + gap_logo + text_block_w
    start_x = (W - total_brand_w) // 2

    img.paste(logo_img, (start_x, y_top))
    draw_rounded_rect(
        draw,
        (start_x, y_top, start_x + logo_sz, y_top + logo_sz),
        radius=16,
        outline=(253, 230, 138),
        width=3,
    )

    bx = start_x + logo_sz + gap_logo
    draw.text((bx, y_top + 2), "PLANTÃO", font=f_brand, fill=(255, 255, 255))
    draw.text((bx + pw1, y_top + 2), "APROVA", font=f_brand, fill=(110, 231, 183))
    draw.text((bx, y_top + 56), sub_txt, font=f_sub, fill=(226, 242, 236))

    # 2. CABEÇALHO ELEGANTE DA BANCA (y=222)
    y_hdr = 222
    f_hdr = load_font(FONT_BOLD, 36)
    if phase == "reveal":
        hdr_bg = (15, 107, 78)
        hdr_border = (110, 231, 183)
        hdr_txt = f"GABARITO OFICIAL • LETRA {questao['resposta_correta']}"
        hdr_fg = (255, 255, 255)
    else:
        hdr_bg = (3, 45, 36)
        hdr_border = (110, 231, 183)
        hdr_txt = header_banca
        hdr_fg = (255, 255, 255)

    draw_rounded_rect(
        draw,
        (margin_l, y_hdr, margin_l + card_w, y_hdr + 74),
        radius=18,
        fill=hdr_bg,
        outline=hdr_border,
        width=2,
    )
    draw_rounded_rect(draw, (margin_l + 18, y_hdr + 22, margin_l + 26, y_hdr + 52), radius=4, fill=(253, 230, 138))
    draw_rounded_rect(draw, (margin_l + card_w - 26, y_hdr + 22, margin_l + card_w - 18, y_hdr + 52), radius=4, fill=(253, 230, 138))

    htw, hth = measure_text(draw, hdr_txt, f_hdr)
    draw.text(
        (margin_l + (card_w - htw) // 2, y_hdr + (74 - hth) // 2 - 2),
        hdr_txt,
        font=f_hdr,
        fill=hdr_fg,
    )

    # 3. CARTÃO PAPEL DE PROVA PREMIUM
    draw_rounded_rect(
        draw,
        (margin_l + 6, card_top + 10, margin_l + card_w + 6, card_bottom + 10),
        radius=26,
        fill=(1, 22, 17),
    )
    draw_rounded_rect(
        draw,
        (margin_l, card_top, margin_l + card_w, card_bottom),
        radius=26,
        fill=(255, 253, 249),
        outline=(223, 216, 202),
        width=3,
    )
    draw_rounded_rect(
        draw,
        (margin_l + 24, card_top, margin_l + card_w - 24, card_top + 8),
        radius=4,
        fill=(6, 78, 59),
    )

    cy = card_top + 26
    f_meta = load_font(FONT_BOLD, 24)
    draw_rounded_rect(draw, (margin_l + pad_x, cy, margin_l + pad_x + inner_w, cy + 46), radius=10, fill=(239, 234, 224))
    draw.text((margin_l + pad_x + 18, cy + 10), badge_card, font=f_meta, fill=(6, 78, 59))
    cy += 72

    # ENUNCIADO COM SUBLINHADO + MARCA-TEXTO AO VIVO
    en_size = metrics["en_size"]
    line_h = metrics["line_h"]
    f_enun = load_font(FONT_BOLD, en_size)
    en_start_y = cy

    if 0 <= active_word_idx < len(metrics["word_boxes"]):
        wb = metrics["word_boxes"][active_word_idx]
        wx0 = margin_l + pad_x + wb["x"]
        wy0 = en_start_y + wb["line_idx"] * line_h
        wx1 = wx0 + wb["w"]
        wy1 = wy0 + en_size + 4

        draw_rounded_rect(draw, (wx0 - 7, wy0 - 3, wx1 + 7, wy1 + 4), radius=8, fill=(253, 236, 178))
        draw_rounded_rect(draw, (wx0 - 4, wy1 + 1, wx1 + 4, wy1 + 7), radius=3, fill=(6, 78, 59))

    for idx_w, wb in enumerate(metrics["word_boxes"]):
        wx = margin_l + pad_x + wb["x"]
        wy = en_start_y + wb["line_idx"] * line_h
        color_txt = (4, 52, 43) if idx_w == active_word_idx else (24, 33, 30)
        draw.text((wx, wy), wb["text"], font=f_enun, fill=color_txt)

    cy = en_start_y + len(metrics["en_lines"]) * line_h + 24

    # 4 ALTERNATIVAS (A, B, C, D) COM DESTAQUE SINCRONIZADO NA LEITURA
    alt_size = metrics["alt_size"]
    f_alt = load_font(FONT_BOLD, alt_size)
    f_letter = load_font(FONT_BOLD, 32)
    gab = questao["resposta_correta"]

    for alt_i, (a, lines, box_h) in enumerate(metrics["alt_layouts"]):
        is_correct = (a["id"] == gab)
        is_reading_this = (phase == "question" and alt_i == active_alt_idx)
        x0 = margin_l + pad_x
        x1 = margin_l + card_w - pad_x
        y0 = cy
        y1 = cy + box_h

        if phase == "reveal" and is_correct:
            fill_box = (15, 107, 78)
            outline_box = (253, 230, 138)
            width_box = 4
            letter_bg = (253, 230, 138)
            letter_fg = (3, 43, 35)
            txt_fg = (255, 255, 255)
        elif phase == "reveal" and not is_correct:
            fill_box = (244, 241, 234)
            outline_box = (224, 218, 206)
            width_box = 2
            letter_bg = (226, 221, 211)
            letter_fg = (135, 145, 140)
            txt_fg = (140, 148, 144)
        elif is_reading_this:
            # Destaque autoral Papel de Prova (marca-texto areia-dourado + letra verde-floresta!)
            fill_box = (252, 245, 224)
            outline_box = (212, 167, 79)
            width_box = 4
            letter_bg = (6, 78, 59)
            letter_fg = (255, 255, 255)
            txt_fg = (4, 52, 43)
        else:
            fill_box = (255, 255, 255)
            outline_box = (218, 210, 194)
            width_box = 3
            letter_bg = (238, 233, 222)
            letter_fg = (6, 78, 59)
            txt_fg = (24, 33, 30)

        draw_rounded_rect(draw, (x0, y0, x1, y1), radius=14, fill=fill_box, outline=outline_box, width=width_box)

        # Barra lateral esquerda verde-floresta quando estiver lendo essa alternativa!
        if is_reading_this:
            draw_rounded_rect(draw, (x0, y0 + 6, x0 + 8, y1 - 6), radius=4, fill=(6, 78, 59))

        l_sz = 56
        lx0 = x0 + 18
        ly0 = y0 + (box_h - l_sz) // 2
        draw_rounded_rect(draw, (lx0, ly0, lx0 + l_sz, ly0 + l_sz), radius=12, fill=letter_bg)
        lw, lh = measure_text(draw, a["id"], f_letter)
        draw.text((lx0 + (l_sz - lw) // 2, ly0 + (l_sz - lh) // 2 - 2), a["id"], font=f_letter, fill=letter_fg)

        text_total_h = len(lines) * (alt_size + 8) - 8
        ty = y0 + (box_h - text_total_h) // 2 - 2
        for l_txt in lines:
            draw.text((lx0 + l_sz + 22, ty), l_txt, font=f_alt, fill=txt_fg)
            ty += alt_size + 8

        if phase == "reveal" and is_correct:
            f_ok = load_font(FONT_BOLD, 26)
            ok_txt = "CORRETA"
            okw, okh = measure_text(draw, ok_txt, f_ok)
            draw_rounded_rect(
                draw,
                (x1 - okw - 38, y0 + (box_h - 42) // 2, x1 - 14, y0 + (box_h + 42) // 2),
                radius=10,
                fill=(253, 230, 138),
            )
            draw.text((x1 - okw - 26, y0 + (box_h - okh) // 2 - 2), ok_txt, font=f_ok, fill=(3, 43, 35))

        cy += box_h + 18

    # 4. ÁREA INTERATIVA INFERIOR (acima da barra do tempo total em y=1668)
    action_y = card_bottom + 26

    if phase == "question":
        f_cta1 = load_font(FONT_BOLD, 34)
        f_cta2 = load_font(FONT_REG, 26)
        draw_rounded_rect(
            draw,
            (margin_l, action_y, margin_l + card_w, action_y + 122),
            radius=20,
            fill=(3, 45, 36),
            outline=(110, 231, 183),
            width=2,
        )
        t1 = "PAUSA O VÍDEO E RESOLVE!"
        t2 = "Comenta A, B, C ou D antes da resposta aparecer"
        tw1, _ = measure_text(draw, t1, f_cta1)
        tw2, _ = measure_text(draw, t2, f_cta2)
        draw.text((margin_l + (card_w - tw1) // 2, action_y + 20), t1, font=f_cta1, fill=(253, 230, 138))
        draw.text((margin_l + (card_w - tw2) // 2, action_y + 70), t2, font=f_cta2, fill=(244, 241, 234))

    elif phase == "countdown":
        sec_num = max(1, math.ceil(timer_remaining))
        frac = max(0.0, min(1.0, timer_remaining / 5.0))

        draw_rounded_rect(
            draw,
            (margin_l, action_y, margin_l + card_w, action_y + 186),
            radius=22,
            fill=(3, 45, 36),
            outline=(217, 178, 102),
            width=3,
        )

        cx_c = margin_l + 88
        cy_c = action_y + 93
        r_c = 58 + int(4 * abs(math.sin(pulse * math.pi * 2)))
        draw.ellipse((cx_c - r_c, cy_c - r_c, cx_c + r_c, cy_c + r_c), fill=(253, 230, 138), outline=(255, 253, 249), width=4)
        f_num = load_font(FONT_BOLD, 66)
        nw, nh = measure_text(draw, str(sec_num), f_num)
        draw.text((cx_c - nw // 2, cy_c - nh // 2 - 4), str(sec_num), font=f_num, fill=(3, 43, 35))

        tx = margin_l + 174
        f_cd_title = load_font(FONT_BOLD, 33)
        f_cd_sub = load_font(FONT_REG, 25)
        draw.text((tx, action_y + 26), "PAUSA OU COMENTA AGORA!", font=f_cd_title, fill=(253, 230, 138))
        draw.text((tx, action_y + 70), "O gabarito aparece quando zerar...", font=f_cd_sub, fill=(226, 242, 236))

        bar_x0 = tx
        bar_x1 = margin_l + card_w - 34
        bar_y0 = action_y + 122
        bar_y1 = action_y + 152
        draw_rounded_rect(draw, (bar_x0, bar_y0, bar_x1, bar_y1), radius=15, fill=(2, 28, 22))
        fill_w = max(30, int((bar_x1 - bar_x0) * frac))
        draw_rounded_rect(draw, (bar_x0, bar_y0, bar_x0 + fill_w, bar_y1), radius=15, fill=(253, 230, 138))

    elif phase == "reveal":
        f_exp_title = load_font(FONT_BOLD, 29)
        f_exp_body = load_font(FONT_BOLD, 30)
        exp_lines = wrap_lines(draw, explicacao_curta, f_exp_body, card_w - 64)
        exp_h = 66 + len(exp_lines) * 40 + 22
        draw_rounded_rect(
            draw,
            (margin_l, action_y, margin_l + card_w, action_y + exp_h),
            radius=20,
            fill=(252, 245, 228),
            outline=(217, 178, 102),
            width=3,
        )
        draw.text((margin_l + 32, action_y + 18), "POR QUE ESSA É A CERTA:", font=f_exp_title, fill=(6, 78, 59))
        ey = action_y + 58
        for el in exp_lines:
            draw.text((margin_l + 32, ey), el, font=f_exp_body, fill=(24, 33, 30))
            ey += 40

        cta_y = action_y + exp_h + 16
        if cta_y + 66 <= 1656:
            draw_rounded_rect(
                draw,
                (margin_l, cta_y, margin_l + card_w, cta_y + 66),
                radius=16,
                fill=(6, 78, 59),
                outline=(110, 231, 183),
                width=2,
            )
            f_cta_end = load_font(FONT_BOLD, 27)
            cta_txt = "5 QUESTÕES GRÁTIS/DIA • LINK NA BIO"
            cw, ch = measure_text(draw, cta_txt, f_cta_end)
            draw.text((margin_l + (card_w - cw) // 2, cta_y + (66 - ch) // 2 - 2), cta_txt, font=f_cta_end, fill=(253, 230, 138))

    return img


def gerar_video(
    questao_raw: dict,
    out_mp4: Path,
    out_txt: Path,
    voice_key: str = "masculina",
    header_banca: str = "BANCA FCC • ENFERMAGEM",
    badge_card: str = "PREFEITURA SP • ENFERMEIRO & TÉC. ENFERMAGEM",
    fala_gancho: str = "",
    fala_explicacao: str = "",
    texto_explicacao: str = "",
    titulo_video: str = "",
):
    questao = limitar_para_4_alternativas(questao_raw)
    voice = VOZES.get(voice_key, VOZES["masculina"])
    alts = questao["alternativas"]
    gab = questao["resposta_correta"]
    gab_texto = next((a["texto"] for a in alts if a["id"] == gab), "")

    if not fala_gancho:
        fala_gancho = f"Oitenta por cento erram essa na banca {questao.get('banca', 'FCC')}!"

    enun_fala = questao["enunciado"].strip()
    if enun_fala and enun_fala[-1] not in ".?!:":
        enun_fala += ":"

    fala_pausa = "Pausa o vídeo, resolve e comenta sua letra em cinco segundos!"

    if not fala_explicacao:
        fala_explicacao = f"Tempo! Gabarito letra {gab}, {gab_texto}!"
    texto_revelacao = f"{fala_explicacao} Acertou? Comenta e treine grátis no link da bio!"

    if not texto_explicacao:
        texto_explicacao = f"Alternativa {gab}: {gab_texto}. Treine questões reais comentadas no Plantão Aprova."

    metrics = prepare_layout_metrics(questao)
    display_words = [wb["text"] for wb in metrics["word_boxes"]]

    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        gancho_mp3 = tmp_dir / "gancho.mp3"
        enun_mp3 = tmp_dir / "enun.mp3"
        pausa_mp3 = tmp_dir / "pausa.mp3"
        rev_mp3 = tmp_dir / "rev.mp3"
        tictac_wav = tmp_dir / "tictac.wav"
        ding_wav = tmp_dir / "ding.wav"
        full_audio = tmp_dir / "audio_final.m4a"

        # 1. Sintetiza gancho, enunciado (com WordBoundary), CADA alternativa em tom de pergunta, pausa e revelação!
        asyncio.run(synth_tts_with_boundaries(fala_gancho, voice, gancho_mp3, rate="+22%"))
        enun_boundaries = asyncio.run(synth_tts_with_boundaries(enun_fala, voice, enun_mp3, rate="+18%"))

        alt_mp3s = []
        alt_durs = []
        for idx_a, a in enumerate(alts):
            txt_a = a["texto"].strip().rstrip(".")
            prefixo = f"Ou letra {a['id']}," if idx_a == len(alts) - 1 else f"Letra {a['id']},"
            fala_a = f"{prefixo} {txt_a}?"
            mp3_a = tmp_dir / f"alt_{idx_a}.mp3"
            asyncio.run(synth_tts_with_boundaries(fala_a, voice, mp3_a, rate="+18%"))
            alt_mp3s.append(mp3_a)
            alt_durs.append(get_audio_duration(mp3_a))

        asyncio.run(synth_tts_with_boundaries(fala_pausa, voice, pausa_mp3, rate="+22%"))
        asyncio.run(synth_tts_with_boundaries(texto_revelacao, voice, rev_mp3, rate="+20%"))

        d_gancho = get_audio_duration(gancho_mp3)
        d_enun = get_audio_duration(enun_mp3)
        d_pausa = get_audio_duration(pausa_mp3)
        d_count = 5.0
        d_rev = get_audio_duration(rev_mp3)

        word_timings = build_word_timings(display_words, enun_boundaries, d_enun)

        t_enun_start = d_gancho + 0.12
        t_cur = t_enun_start + d_enun + 0.12

        # Janelas de tempo exatas para cada alternativa A, B, C, D
        alt_windows = []
        for d_a in alt_durs:
            alt_windows.append((t_cur, t_cur + d_a))
            t_cur += d_a + 0.08

        t_alts_end = t_cur
        t_pausa_start = t_alts_end + 0.06
        t_count_start = t_pausa_start + d_pausa + 0.08
        t_reveal_start = t_count_start + d_count
        total_dur = t_reveal_start + d_rev + 0.50

        print(
            f"Tempos v3.1: gancho={d_gancho:.1f}s | enun={d_enun:.1f}s | alts={sum(alt_durs):.1f}s | "
            f"pausa={d_pausa:.1f}s | timer=5.0s | rev={d_rev:.1f}s | TOTAL={total_dur:.1f}s"
        )

        generate_sfx_wav(tictac_wav, "tictac", duration=d_count)
        generate_sfx_wav(ding_wav, "ding", duration=1.2)

        # Monta inputs dinâmicos do FFmpeg para mixar tudo perfeitamente sincronizado
        ffmpeg_inputs = ["-i", str(gancho_mp3), "-i", str(enun_mp3)]
        delays_ms = [0, int(t_enun_start * 1000)]
        vols = [1.0, 1.0]

        for mp3_a, (as_t, _) in zip(alt_mp3s, alt_windows):
            ffmpeg_inputs.extend(["-i", str(mp3_a)])
            delays_ms.append(int(as_t * 1000))
            vols.append(1.0)

        ffmpeg_inputs.extend([
            "-i", str(pausa_mp3),
            "-i", str(tictac_wav),
            "-i", str(ding_wav),
            "-i", str(rev_mp3),
        ])
        delays_ms.extend([
            int(t_pausa_start * 1000),
            int(t_count_start * 1000),
            int(t_reveal_start * 1000),
            int((t_reveal_start + 0.16) * 1000),
        ])
        vols.extend([1.0, 1.0, 0.85, 1.0])

        n_inputs = len(delays_ms)
        fc_parts = []
        mix_labels = []
        for idx_i, (d_ms, vol) in enumerate(zip(delays_ms, vols)):
            vol_str = f",volume={vol}" if vol != 1.0 else ""
            delay_str = f",adelay={d_ms}|{d_ms}" if d_ms > 0 else ""
            fc_parts.append(f"[{idx_i}:a]aresample=44100,aformat=channel_layouts=stereo{vol_str}{delay_str}[a{idx_i}]")
            mix_labels.append(f"[a{idx_i}]")

        filter_complex = ";".join(fc_parts) + f";{''.join(mix_labels)}amix=inputs={n_inputs}:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.95[aout]"

        subprocess.run(
            [
                "ffmpeg", "-y", "-loglevel", "error",
                *ffmpeg_inputs,
                "-filter_complex", filter_complex,
                "-map", "[aout]",
                "-t", f"{total_dur:.2f}",
                "-c:a", "aac", "-b:a", "192k",
                str(full_audio),
            ],
            check=True,
        )

        bg_base = build_background()
        logo_img = Image.open(LOGO_PATH).convert("RGB").resize((82, 82), Image.LANCZOS)

        base_q_clean = render_frame_v3(
            bg_base, logo_img, questao, metrics, header_banca, badge_card, texto_explicacao,
            phase="question", active_word_idx=-1, active_alt_idx=-1,
        )
        word_frames = [
            render_frame_v3(
                bg_base, logo_img, questao, metrics, header_banca, badge_card, texto_explicacao,
                phase="question", active_word_idx=w_i, active_alt_idx=-1,
            )
            for w_i in range(len(display_words))
        ]
        alt_frames = [
            render_frame_v3(
                bg_base, logo_img, questao, metrics, header_banca, badge_card, texto_explicacao,
                phase="question", active_word_idx=-1, active_alt_idx=a_i,
            )
            for a_i in range(len(alts))
        ]
        base_rev = render_frame_v3(
            bg_base, logo_img, questao, metrics, header_banca, badge_card, texto_explicacao,
            phase="reveal", active_word_idx=-1, active_alt_idx=-1,
        )

        out_mp4.parent.mkdir(parents=True, exist_ok=True)
        ffmpeg_cmd = [
            "ffmpeg", "-y", "-loglevel", "error",
            "-f", "rawvideo", "-vcodec", "rawvideo",
            "-s", f"{W}x{H}", "-pix_fmt", "rgb24", "-r", str(FPS),
            "-i", "-",
            "-i", str(full_audio),
            "-c:v", "libx264", "-preset", "medium", "-crf", "20",
            "-pix_fmt", "yuv420p", "-movflags", "+faststart",
            "-c:a", "copy",
            "-shortest",
            str(out_mp4),
        ]

        proc = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE)
        total_frames = int(total_dur * FPS)

        try:
            for f_idx in range(total_frames):
                now_sec = f_idx / FPS

                if now_sec < t_enun_start:
                    fr = base_q_clean.copy()
                elif now_sec < t_enun_start + d_enun + 0.08:
                    rel_t = now_sec - t_enun_start
                    active_idx = -1
                    for w_i, (ws, we) in enumerate(word_timings):
                        if ws <= rel_t <= we + 0.08:
                            active_idx = w_i
                            break
                    if active_idx == -1:
                        for w_i, (ws, we) in enumerate(word_timings):
                            if ws <= rel_t:
                                active_idx = w_i
                    fr = word_frames[active_idx].copy() if 0 <= active_idx < len(word_frames) else base_q_clean.copy()
                elif now_sec < t_alts_end:
                    active_alt = -1
                    for a_i, (as_t, ae_t) in enumerate(alt_windows):
                        if as_t <= now_sec <= ae_t + 0.06:
                            active_alt = a_i
                            break
                    fr = alt_frames[active_alt].copy() if 0 <= active_alt < len(alt_frames) else base_q_clean.copy()
                elif now_sec < t_count_start:
                    fr = base_q_clean.copy()
                elif now_sec < t_reveal_start:
                    elapsed_cd = now_sec - t_count_start
                    rem = max(0.0, d_count - elapsed_cd)
                    fr = render_frame_v3(
                        bg_base, logo_img, questao, metrics, header_banca, badge_card, texto_explicacao,
                        phase="countdown", active_word_idx=-1, active_alt_idx=-1, timer_remaining=rem, pulse=elapsed_cd,
                    )
                else:
                    fr = base_rev.copy()

                draw_video_progress_bar(fr, now_sec, total_dur)
                proc.stdin.write(fr.tobytes())

            proc.stdin.close()
            ret = proc.wait()
            if ret != 0:
                raise RuntimeError(f"FFmpeg falhou com código {ret}")
        finally:
            if proc.stdin and not proc.stdin.closed:
                proc.stdin.close()

    titulo = titulo_video or f"80% ERRAM ESSA na banca {questao.get('banca', 'FCC')}! 🚨 Enfermagem #shorts"
    legenda = f"""TÍTULO SUGERIDO (YouTube Shorts):
{titulo}

DESCRIÇÃO / LEGENDA (Instagram Reels, TikTok e YouTube Shorts):
80% erram essa pegadinha clássica da banca {questao.get('banca', 'FCC')} (Concurso Prefeitura de SP — Enfermeiro e Técnico em Enfermagem)! 🩺🎯

⏸️ PAUSA o vídeo, resolve e comenta A, B, C ou D antes do gabarito aparecer! 👇

🔥 Estude SÓ o que cai na sua banca!
Teste 5 questões comentadas GRÁTIS todo dia pelo celular no link da bio — Plantão Aprova!

#concursoenfermagem #tecnicodeenfermagem #bancafcc #enfermagemconcursos #prefeiturasp #enfermeiro #insulina #plantaoaprova

TAGS EXTRAS (YouTube Shorts):
plantao aprova, banca fcc enfermagem, concurso prefeitura sp enfermagem, tecnico de enfermagem fcc, insulina regular nph concurso, questoes comentadas enfermagem, {YOUTUBE_CODE}
"""
    out_txt.write_text(legenda, encoding="utf-8")

    hist = []
    if HIST_PATH.exists():
        try:
            hist = json.loads(HIST_PATH.read_text(encoding="utf-8"))
        except Exception:
            hist = []
    if questao["id"] not in hist:
        hist.append(questao["id"])
        HIST_PATH.write_text(json.dumps(hist, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"OK! Vídeo v3 gerado: {out_mp4} ({total_dur:.1f}s) | Legenda: {out_txt}")
    return total_dur


def main():
    parser = argparse.ArgumentParser(description="Fábrica Automática de Vídeos v3.0 — Plantão Aprova")
    parser.add_argument("--banca", default="FCC", choices=["FCC", "SELECON"])
    parser.add_argument("--id", dest="qid", required=True)
    parser.add_argument("--voz", default="masculina", choices=["masculina", "feminina"])
    parser.add_argument("--header", default="BANCA FCC • ENFERMAGEM")
    parser.add_argument("--badge", default="PREFEITURA SP • ENFERMEIRO & TÉC. ENFERMAGEM")
    parser.add_argument("--fala-gancho", default="")
    parser.add_argument("--fala-explicacao", default="")
    parser.add_argument("--texto-explicacao", default="")
    parser.add_argument("--titulo", default="")
    parser.add_argument("--out-dir", default=str(ROOT_DIR / "scratch" / "videos"))
    args = parser.parse_args()

    bank_file = BANK_FCC if args.banca == "FCC" else BANK_SELECON
    questoes = json.loads(bank_file.read_text(encoding="utf-8"))

    alvo = next((q for q in questoes if q.get("id") == args.qid), None)
    if not alvo:
        raise SystemExit(f"Questão {args.qid} não encontrada em {bank_file}")

    out_dir = Path(args.out_dir)
    out_mp4 = out_dir / f"PlantaoAprova_{alvo['id']}_v3.mp4"
    out_txt = out_dir / f"PlantaoAprova_{alvo['id']}_v3_LEGENDA.txt"

    gerar_video(
        questao_raw=alvo,
        out_mp4=out_mp4,
        out_txt=out_txt,
        voice_key=args.voz,
        header_banca=args.header,
        badge_card=args.badge,
        fala_gancho=args.fala_gancho,
        fala_explicacao=args.fala_explicacao,
        texto_explicacao=args.texto_explicacao,
        titulo_video=args.titulo,
    )


if __name__ == "__main__":
    main()
