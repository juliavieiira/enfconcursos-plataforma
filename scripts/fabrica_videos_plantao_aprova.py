#!/usr/bin/env python3
"""
Fábrica Automática de Vídeos Verticais v2.0 (Reels / YouTube Shorts / TikTok)
Plataforma: Plantão Aprova (Enfermagem & SUS — SELECON e FCC)

Melhorias v2.0:
- Logo + "PLANTÃO APROVA" 100% centralizados no topo
- Enunciado e alternativas em fontes bem maiores para leitura fácil no celular
- Gancho imediato ("80% ERRAM ESSA...") antes de anunciar a banca
- Chamada para PAUSAR o vídeo e resolver (máxima retenção no algoritmo)
- Cronômetro + barra de progresso do tempo total do vídeo embaixo (30fps lisos)
"""

import argparse
import asyncio
import json
import math
import struct
import subprocess
import tempfile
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


def build_background() -> Image.Image:
    """Fundo vertical gradiente verde-esmeralda oficial limpo com ECG sutil."""
    grid = Image.new("RGB", (2, 3))
    c_top = (2, 36, 29)      # #02241D
    c_mid = (6, 78, 59)      # #064E3B
    c_bot = (3, 38, 30)      # #03261E
    for x in range(2):
        grid.putpixel((x, 0), c_top)
        grid.putpixel((x, 1), c_mid)
        grid.putpixel((x, 2), c_bot)
    bg = grid.resize((W, H), Image.BILINEAR).convert("RGBA")

    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)

    # Linha sutil de batimento cardíaco (ECG) no topo e base
    for base_y in (92, H - 140):
        pts = [
            (0, base_y), (220, base_y), (245, base_y - 16), (265, base_y + 10),
            (285, base_y - 52), (305, base_y + 34), (325, base_y - 10),
            (350, base_y), (720, base_y), (745, base_y - 16), (765, base_y + 10),
            (785, base_y - 52), (805, base_y + 34), (825, base_y - 10),
            (850, base_y), (W, base_y),
        ]
        od.line(pts, fill=(110, 231, 183, 32), width=3)

    return Image.alpha_composite(bg, overlay).convert("RGB")


def generate_sfx_wav(path: Path, kind: str, duration: float = 5.0, sample_rate: int = 44100):
    """Sintetiza efeitos sonoros limpos em WAV (tic-tac de 5s ou ding de acerto)."""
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


async def synth_tts(text: str, voice: str, out_mp3: Path, rate: str = "+20%"):
    import edge_tts
    comm = edge_tts.Communicate(text=text, voice=voice, rate=rate)
    await comm.save(str(out_mp3))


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


def draw_video_progress_bar(img: Image.Image, current_sec: float, total_sec: float):
    """Desenha cronômetro + barra de progresso total do vídeo na parte inferior (safe zone)."""
    draw = ImageDraw.Draw(img)
    margin_l = 58
    margin_r = 82
    bar_w = W - margin_l - margin_r
    y_top = 1668

    frac = max(0.0, min(1.0, current_sec / max(0.01, total_sec)))
    f_time = load_font(FONT_BOLD, 26)
    f_lbl = load_font(FONT_BOLD, 23)

    # Fundo discreto tipo cápsula escura
    draw_rounded_rect(
        draw,
        (margin_l, y_top, margin_l + bar_w, y_top + 74),
        radius=16,
        fill=(2, 30, 24),
        outline=(22, 92, 74),
        width=2,
    )

    # Label à esquerda + cronômetro 00:12 / 00:34 à direita
    draw.text((margin_l + 22, y_top + 11), "TEMPO DO VÍDEO", font=f_lbl, fill=(167, 243, 208))
    time_txt = f"{fmt_mmss(current_sec)} / {fmt_mmss(total_sec)}"
    tw, _ = measure_text(draw, time_txt, f_time)
    draw.text((margin_l + bar_w - tw - 22, y_top + 9), time_txt, font=f_time, fill=(253, 230, 138))

    # Trilha e barra de preenchimento suave
    track_x0 = margin_l + 22
    track_x1 = margin_l + bar_w - 22
    track_y0 = y_top + 46
    track_y1 = y_top + 60
    draw_rounded_rect(draw, (track_x0, track_y0, track_x1, track_y1), radius=7, fill=(6, 56, 44))
    fill_w = max(14, int((track_x1 - track_x0) * frac))
    draw_rounded_rect(draw, (track_x0, track_y0, track_x0 + fill_w, track_y1), radius=7, fill=(110, 231, 183))


def render_base_frame(
    bg_base: Image.Image,
    logo_img: Image.Image,
    questao: dict,
    badge_topo: str,
    hook_banner: str,
    explicacao_curta: str,
    phase: str,
    timer_remaining: float = 5.0,
    pulse: float = 0.0,
) -> Image.Image:
    """
    Desenha 1 frame 1080x1920 v2.0:
    - Marca centralizada no topo
    - Fontes grandes de alta legibilidade
    - Zonas seguras de Reels / Shorts / TikTok
    """
    img = bg_base.copy()
    draw = ImageDraw.Draw(img)

    margin_l = 54
    margin_r = 78
    card_w = W - margin_l - margin_r  # 948px bem amplo e legível

    # 1. TOPO 100% CENTRALIZADO: Logo + PLANTÃO APROVA (y=118)
    y_top = 118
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
    draw.text((bx, y_top + 56), sub_txt, font=f_sub, fill=(253, 230, 138))

    # 2. FAIXA DE GANCHO / GABARITO (y=226)
    y = 226
    f_badge = load_font(FONT_BOLD, 31)
    draw_rounded_rect(
        draw,
        (margin_l, y, margin_l + card_w, y + 72),
        radius=16,
        fill=(245, 158, 11) if phase != "reveal" else (15, 107, 78),
        outline=(253, 230, 138) if phase != "reveal" else (110, 231, 183),
        width=3,
    )
    banner_txt = hook_banner if phase != "reveal" else f"GABARITO OFICIAL: LETRA {questao['resposta_correta']}!"
    btw, bth = measure_text(draw, banner_txt, f_badge)
    draw.text(
        (margin_l + (card_w - btw) // 2, y + (72 - bth) // 2 - 2),
        banner_txt,
        font=f_badge,
        fill=(24, 24, 27) if phase != "reveal" else (255, 255, 255),
    )

    # 3. CARTÃO PAPEL DE PROVA PREMIUM COM FONTES MAIORES (y=320)
    card_top = 320
    pad_x = 38
    inner_w = card_w - pad_x * 2

    enunciado = questao["enunciado"].strip()
    if enunciado and enunciado[-1] not in ".?!:":
        enunciado += ":"

    # Fontes bem maiores para leitura sem esforço no celular!
    en_size = 44 if len(enunciado) <= 135 else (40 if len(enunciado) <= 185 else 35)
    f_meta = load_font(FONT_BOLD, 24)
    f_enun = load_font(FONT_BOLD, en_size)
    en_lines = wrap_lines(draw, enunciado, f_enun, inner_w)

    alts = questao.get("alternativas", [])
    max_alt_len = max((len(a["texto"]) for a in alts), default=20)
    alt_size = 40 if max_alt_len <= 24 else (34 if max_alt_len <= 44 else 28)
    f_alt = load_font(FONT_BOLD, alt_size)
    f_letter = load_font(FONT_BOLD, 32)

    alt_layouts = []
    total_alts_h = 0
    for a in alts:
        lines = wrap_lines(draw, a["texto"].strip(), f_alt, inner_w - 130)
        box_h = max(84, len(lines) * (alt_size + 10) + 32)
        alt_layouts.append((a, lines, box_h))
        total_alts_h += box_h + 16

    en_block_h = len(en_lines) * (en_size + 14)
    card_h = 26 + 48 + 24 + en_block_h + 26 + total_alts_h + 16
    card_bottom = min(card_top + card_h, 1385)

    # Sombra do cartão
    draw_rounded_rect(
        draw,
        (margin_l + 6, card_top + 10, margin_l + card_w + 6, card_bottom + 10),
        radius=26,
        fill=(1, 22, 17),
    )
    # Fundo Papel de Prova (#FFFDF9)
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
    draw_rounded_rect(draw, (margin_l + pad_x, cy, margin_l + pad_x + inner_w, cy + 48), radius=10, fill=(239, 234, 224))
    draw.text((margin_l + pad_x + 18, cy + 11), badge_topo, font=f_meta, fill=(6, 78, 59))
    cy += 72

    for line in en_lines:
        draw.text((margin_l + pad_x, cy), line, font=f_enun, fill=(24, 33, 30))
        cy += en_size + 14

    cy += 20

    gab = questao["resposta_correta"]
    for a, lines, box_h in alt_layouts:
        is_correct = (a["id"] == gab)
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
        else:
            fill_box = (255, 255, 255)
            outline_box = (218, 210, 194)
            width_box = 3
            letter_bg = (238, 233, 222)
            letter_fg = (6, 78, 59)
            txt_fg = (24, 33, 30)

        draw_rounded_rect(draw, (x0, y0, x1, y1), radius=14, fill=fill_box, outline=outline_box, width=width_box)

        l_sz = 56
        lx0 = x0 + 16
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

        cy += box_h + 16

    # 4. ÁREA INTERATIVA INFERIOR (acima da barra de tempo do vídeo em y=1668)
    action_y = card_bottom + 24

    if phase == "question":
        # Destaque explícito para PAUSAR o vídeo e resolver!
        f_cta1 = load_font(FONT_BOLD, 33)
        f_cta2 = load_font(FONT_REG, 25)
        draw_rounded_rect(
            draw,
            (margin_l, action_y, margin_l + card_w, action_y + 118),
            radius=20,
            fill=(4, 52, 43),
            outline=(253, 230, 138),
            width=3,
        )
        t1 = "PAUSA O VÍDEO E RESOLVE!"
        t2 = "Comenta sua letra antes da resposta aparecer"
        tw1, _ = measure_text(draw, t1, f_cta1)
        tw2, _ = measure_text(draw, t2, f_cta2)
        draw.text((margin_l + (card_w - tw1) // 2, action_y + 20), t1, font=f_cta1, fill=(253, 230, 138))
        draw.text((margin_l + (card_w - tw2) // 2, action_y + 68), t2, font=f_cta2, fill=(244, 241, 234))

    elif phase == "countdown":
        sec_num = max(1, math.ceil(timer_remaining))
        frac = max(0.0, min(1.0, timer_remaining / 5.0))

        draw_rounded_rect(
            draw,
            (margin_l, action_y, margin_l + card_w, action_y + 186),
            radius=22,
            fill=(4, 46, 38),
            outline=(245, 158, 11),
            width=3,
        )

        cx_c = margin_l + 88
        cy_c = action_y + 93
        r_c = 58 + int(4 * abs(math.sin(pulse * math.pi * 2)))
        draw.ellipse((cx_c - r_c, cy_c - r_c, cx_c + r_c, cy_c + r_c), fill=(245, 158, 11), outline=(254, 243, 199), width=4)
        f_num = load_font(FONT_BOLD, 66)
        nw, nh = measure_text(draw, str(sec_num), f_num)
        draw.text((cx_c - nw // 2, cy_c - nh // 2 - 4), str(sec_num), font=f_num, fill=(24, 24, 27))

        tx = margin_l + 174
        f_cd_title = load_font(FONT_BOLD, 33)
        f_cd_sub = load_font(FONT_REG, 25)
        draw.text((tx, action_y + 26), "PAUSA OU COMENTA AGORA!", font=f_cd_title, fill=(253, 230, 138))
        draw.text((tx, action_y + 70), "O gabarito aparece quando zerar...", font=f_cd_sub, fill=(226, 242, 236))

        bar_x0 = tx
        bar_x1 = margin_l + card_w - 34
        bar_y0 = action_y + 122
        bar_y1 = action_y + 152
        draw_rounded_rect(draw, (bar_x0, bar_y0, bar_x1, bar_y1), radius=15, fill=(2, 30, 24))
        fill_w = max(30, int((bar_x1 - bar_x0) * frac))
        draw_rounded_rect(draw, (bar_x0, bar_y0, bar_x0 + fill_w, bar_y1), radius=15, fill=(245, 158, 11))

    elif phase == "reveal":
        f_exp_title = load_font(FONT_BOLD, 29)
        f_exp_body = load_font(FONT_BOLD, 29)
        exp_lines = wrap_lines(draw, explicacao_curta, f_exp_body, card_w - 64)
        exp_h = 66 + len(exp_lines) * 38 + 20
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
            ey += 38

        cta_y = action_y + exp_h + 14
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
    questao: dict,
    out_mp4: Path,
    out_txt: Path,
    voice_key: str = "masculina",
    badge_topo: str = "BANCA FCC • PREFEITURA SP • ENFERMAGEM & TÉC.",
    hook_banner: str = "80% ERRAM ESSA DA BANCA FCC!",
    fala_gancho: str = "",
    fala_explicacao: str = "",
    texto_explicacao: str = "",
    titulo_video: str = "",
):
    voice = VOZES.get(voice_key, VOZES["masculina"])
    alts = questao["alternativas"]
    gab = questao["resposta_correta"]
    gab_texto = next((a["texto"] for a in alts if a["id"] == gab), "")

    # Gancho imediato (0–2s: "80% erram essa!" ANTES da banca!) + chamada de PAUSA!
    if not fala_gancho:
        fala_gancho = f"Oitenta por cento erram essa questão da banca {questao.get('banca', 'FCC')}!"

    enun_limpo = questao["enunciado"].strip()
    texto_parte1 = f"{fala_gancho} {enun_limpo}? Pausa o vídeo, resolve e comenta sua letra em cinco segundos!"

    if not fala_explicacao:
        fala_explicacao = f"Tempo! Gabarito letra {gab}, {gab_texto}!"
    texto_parte2 = f"{fala_explicacao} Acertou? Comenta aqui e treine grátis no link da bio!"

    if not texto_explicacao:
        texto_explicacao = f"Alternativa {gab}: {gab_texto}. Treine questões reais comentadas no Plantão Aprova."

    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        p1_mp3 = tmp_dir / "part1.mp3"
        p2_mp3 = tmp_dir / "part2.mp3"
        tictac_wav = tmp_dir / "tictac.wav"
        ding_wav = tmp_dir / "ding.wav"
        full_audio = tmp_dir / "audio_final.m4a"

        asyncio.run(synth_tts(texto_parte1, voice, p1_mp3, rate="+22%"))
        asyncio.run(synth_tts(texto_parte2, voice, p2_mp3, rate="+20%"))

        d1 = get_audio_duration(p1_mp3)
        d_count = 5.0
        d2 = get_audio_duration(p2_mp3)
        print(f"Tempos: pergunta={d1:.1f}s | timer={d_count:.1f}s | gabarito={d2:.1f}s")

        generate_sfx_wav(tictac_wav, "tictac", duration=d_count)
        generate_sfx_wav(ding_wav, "ding", duration=1.2)

        t_start_count = d1
        t_start_reveal = d1 + d_count
        total_dur = t_start_reveal + d2 + 0.45

        ms_count = int(t_start_count * 1000)
        ms_reveal = int(t_start_reveal * 1000)
        ms_part2 = int((t_start_reveal + 0.16) * 1000)

        filter_complex = (
            f"[0:a]aresample=44100,aformat=channel_layouts=stereo[a0];"
            f"[1:a]aresample=44100,aformat=channel_layouts=stereo,adelay={ms_count}|{ms_count}[a1];"
            f"[2:a]aresample=44100,aformat=channel_layouts=stereo,volume=0.85,adelay={ms_reveal}|{ms_reveal}[a2];"
            f"[3:a]aresample=44100,aformat=channel_layouts=stereo,adelay={ms_part2}|{ms_part2}[a3];"
            f"[a0][a1][a2][a3]amix=inputs=4:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.95[aout]"
        )

        subprocess.run(
            [
                "ffmpeg", "-y", "-loglevel", "error",
                "-i", str(p1_mp3),
                "-i", str(tictac_wav),
                "-i", str(ding_wav),
                "-i", str(p2_mp3),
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

        base_q = render_base_frame(
            bg_base, logo_img, questao, badge_topo, hook_banner, texto_explicacao, phase="question"
        )
        base_rev = render_base_frame(
            bg_base, logo_img, questao, badge_topo, hook_banner, texto_explicacao, phase="reveal"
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
        f_count_start = int(t_start_count * FPS)
        f_reveal_start = int(t_start_reveal * FPS)

        try:
            for f_idx in range(total_frames):
                now_sec = f_idx / FPS
                if f_idx < f_count_start:
                    fr = base_q.copy()
                elif f_idx < f_reveal_start:
                    elapsed_cd = (f_idx - f_count_start) / FPS
                    rem = max(0.0, d_count - elapsed_cd)
                    fr = render_base_frame(
                        bg_base, logo_img, questao, badge_topo, hook_banner, texto_explicacao,
                        phase="countdown", timer_remaining=rem, pulse=elapsed_cd,
                    )
                else:
                    fr = base_rev.copy()

                # Desenha o cronômetro + barra de progresso total do vídeo em TODOS os frames!
                draw_video_progress_bar(fr, now_sec, total_dur)
                proc.stdin.write(fr.tobytes())

            proc.stdin.close()
            ret = proc.wait()
            if ret != 0:
                raise RuntimeError(f"FFmpeg falhou com código {ret}")
        finally:
            if proc.stdin and not proc.stdin.closed:
                proc.stdin.close()

    titulo = titulo_video or f"80% ERRAM ESSA na banca {questao.get('banca', 'FCC')}! 🚨 Você acerta? #shorts"
    legenda = f"""TÍTULO SUGERIDO (YouTube Shorts):
{titulo}

DESCRIÇÃO / LEGENDA (Instagram Reels, TikTok e YouTube Shorts):
80% erram essa questão da banca {questao.get('banca', 'FCC')} (Concurso Prefeitura de SP — Enfermeiro e Técnico em Enfermagem)! 🩺🎯

⏸️ PAUSA o vídeo, resolve e comenta sua letra antes do gabarito aparecer! 👇

🔥 Estude SÓ o que cai na sua banca!
Teste 5 questões comentadas GRÁTIS todo dia pelo celular no link da bio — Plantão Aprova!

#concursoenfermagem #tecnicodeenfermagem #bancafcc #enfermagemconcursos #prefeiturasp #enfermeiro #urgenciaeemergencia #plantaoaprova

TAGS EXTRAS (YouTube Shorts):
plantao aprova, banca fcc enfermagem, concurso prefeitura sp enfermagem, tecnico de enfermagem fcc, questoes comentadas enfermagem, ecg dor toracica enfermagem, {YOUTUBE_CODE}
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

    print(f"OK! Vídeo v2 gerado: {out_mp4} ({total_dur:.1f}s) | Legenda: {out_txt}")
    return total_dur


def main():
    parser = argparse.ArgumentParser(description="Fábrica Automática de Vídeos v2.0 — Plantão Aprova")
    parser.add_argument("--banca", default="FCC", choices=["FCC", "SELECON"])
    parser.add_argument("--id", dest="qid", required=True, help="ID da questão (ex: FCC_ENF0002)")
    parser.add_argument("--voz", default="masculina", choices=["masculina", "feminina"])
    parser.add_argument("--badge", default="BANCA FCC • PREFEITURA SP • ENFERMAGEM & TÉC.")
    parser.add_argument("--hook", default="80% ERRAM ESSA NA BANCA FCC!")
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
    out_mp4 = out_dir / f"PlantaoAprova_{alvo['id']}.mp4"
    out_txt = out_dir / f"PlantaoAprova_{alvo['id']}_LEGENDA.txt"

    gerar_video(
        questao=alvo,
        out_mp4=out_mp4,
        out_txt=out_txt,
        voice_key=args.voz,
        badge_topo=args.badge,
        hook_banner=args.hook,
        fala_gancho=args.fala_gancho,
        fala_explicacao=args.fala_explicacao,
        texto_explicacao=args.texto_explicacao,
        titulo_video=args.titulo,
    )


if __name__ == "__main__":
    main()
