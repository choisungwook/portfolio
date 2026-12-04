# /// script
# requires-python = ">=3.12"
# ///
"""imgs/haru-spec의 haru spec과 같은 구성을 손그림 느낌 SVG 3장으로 그린다.

사용: uv run scripts/diagrams/haru_svg.py imgs
PNG 변환은 같은 디렉터리의 render_svg.js가 Gaegu(SIL OFL) 폰트로 한다.
"""

import random
import sys
from pathlib import Path

INK = "#1E1E1E"
CHIP = {"blue": "#BFE1FA", "pink": "#F7C6CC"}
WIDTH, HEIGHT = 1280, 720
rng = random.Random(7)


def jitter(value: float, amount: float = 1.2) -> float:
  """손으로 그린 선처럼 좌표를 조금 흔든다."""
  return value + rng.uniform(-amount, amount)


def head(dy: int = 0) -> str:
  """SVG 시작부와 속 빈 삼각형 화살촉 marker를 만든다. dy는 그림 전체의 세로 이동량이다."""
  marker = (
    "<marker id='tri' viewBox='0 0 12 12' refX='11' refY='6' markerWidth='12' markerHeight='12' "
    "markerUnits='userSpaceOnUse' orient='auto'>"
    f"<path d='M1,1 L11,6 L1,11 Z' fill='#FFFFFF' stroke='{INK}' stroke-width='1.8' stroke-linejoin='round'/></marker>"
  )
  return (
    f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" viewBox="0 0 {WIDTH} {HEIGHT}">'
    f'<defs>{marker}</defs><rect width="{WIDTH}" height="{HEIGHT}" fill="#FFFFFF"/>'
    f'<g font-family="Gaegu" fill="{INK}" transform="translate(0,{dy})">'
  )


def tail() -> str:
  """SVG 끝부분을 닫는다."""
  return "</g></svg>"


def text(cx: float, cy: float, lines: list[str], size: int, anchor: str = "middle") -> str:
  """여러 줄 글자를 (cx, cy) 중심에 세로로 쌓는다."""
  gap = size * 1.05
  top = cy - gap * (len(lines) - 1) / 2
  return "".join(
    f'<text x="{cx}" y="{top + i * gap}" font-size="{size}" text-anchor="{anchor}" dominant-baseline="middle">{line}</text>' for i, line in enumerate(lines)
  )


def box(x: float, y: float, w: float, h: float, lines: list[str]) -> str:
  """한 줄 외곽선의 빈 사각형과 가운데 이름을 그린다."""
  path = f"M{jitter(x)},{jitter(y)} L{jitter(x + w)},{jitter(y)} L{jitter(x + w)},{jitter(y + h)} L{jitter(x)},{jitter(y + h)} Z"
  outline = f'<path d="{path}" fill="#FFFFFF" stroke="{INK}" stroke-width="2.2" stroke-linejoin="round"/>'
  return outline + text(x + w / 2, y + h / 2, lines, 28)


def cylinder(x: float, y: float, w: float, h: float, lines: list[str]) -> str:
  """저장소를 뜻하는 빈 원통과 이름을 그린다."""
  ry = 12
  body = (
    f'<path d="M{x},{y + ry} A{w / 2},{ry} 0 0 1 {x + w},{y + ry} L{x + w},{y + h - ry} '
    f'A{w / 2},{ry} 0 0 1 {x},{y + h - ry} Z" fill="#FFFFFF" stroke="{INK}" stroke-width="2.2"/>'
  )
  rim = f'<path d="M{x},{y + ry} A{w / 2},{ry} 0 0 0 {x + w},{y + ry}" fill="none" stroke="{INK}" stroke-width="2.2"/>'
  return body + rim + text(x + w / 2, y + h / 2 + 8, lines, 28)


def arrow(x1: float, y1: float, x2: float, y2: float, dashed: bool = False) -> str:
  """거의 직선인 화살표를 그린다. dashed는 응답·비동기 이벤트(sync)다."""
  mx, my = jitter((x1 + x2) / 2, 1.5), jitter((y1 + y2) / 2, 1.5)
  dash = ' stroke-dasharray="9 7"' if dashed else ""
  return f'<path d="M{x1},{y1} Q{mx},{my} {x2},{y2}" fill="none" stroke="{INK}" stroke-width="2"{dash} marker-end="url(#tri)"/>'


def step_circle(cx: float, cy: float, step: int) -> str:
  """흰 바탕 검은 원 안에 순서 번호를 그린다."""
  circle = f'<circle cx="{cx}" cy="{cy}" r="14" fill="#FFFFFF" stroke="{INK}" stroke-width="1.8"/>'
  return circle + f'<text x="{cx}" y="{cy + 1}" font-size="20" text-anchor="middle" dominant-baseline="middle">{step}</text>'


def label(x: float, y: float, words: str, step: int, chip: str | None = None) -> str:
  """번호 원 오른쪽에 화살표 라벨을 쓴다. chip이 있으면 라벨 뒤에 옅은 색 칩을 깐다."""
  lx = x + 24
  chip_rect = ""
  if chip:
    width = len(words) * 22 * 0.48 + 18
    chip_rect = f'<rect x="{lx}" y="{y - 16}" width="{width}" height="32" rx="10" fill="{CHIP[chip]}"/>'
  words_svg = f'<text x="{lx + 9}" y="{y + 1}" font-size="22" dominant-baseline="middle">{words}</text>'
  return step_circle(x, y, step) + chip_rect + words_svg


def label_row(cx: float, y: float, words: str, step: int) -> str:
  """가로 화살표 위에 번호, 아래에 라벨을 둔다."""
  words_svg = f'<text x="{cx}" y="{y + 30}" font-size="22" text-anchor="middle" dominant-baseline="middle">{words}</text>'
  return step_circle(cx, y - 32, step) + words_svg


def note(x: float, y: float, words: str, anchor: str = "middle") -> str:
  """도형 아래나 화살표 오른쪽의 작은 메모를 쓴다."""
  return f'<text x="{x}" y="{y}" font-size="21" text-anchor="{anchor}" dominant-baseline="middle">{words}</text>'


def repair_half(ox: int, title: str, top: list[str], bottom: list[str], labels: tuple, chips: tuple) -> str:
  """수리 비교 그림의 한쪽 판을 그린다. ox는 판의 가로 시작점이다."""
  s = f'<text x="{ox + 60}" y="110" font-size="34" font-weight="700">{title}</text>'
  s += box(ox + 70, 320, 160, 70, ["Karpenter"])
  s += box(ox + 400, 190, 180, 84, top)
  s += box(ox + 400, 440, 180, 84, bottom)
  s += arrow(ox + 232, 340, ox + 396, 240) + arrow(ox + 232, 372, ox + 396, 474)
  return s + label(ox + 190, 222, labels[0], 1, chips[0]) + label(ox + 190, 492, labels[1], 2, chips[1])


def repair_before_after() -> str:
  """legacy 수리와 voluntary 수리를 좌우로 비교한다."""
  s = head(45)
  s += repair_half(0, "v1.14 legacy", ["Unhealthy", "node"], ["New node"], ("force delete", "launch"), ("pink", None))
  s += repair_half(640, "v1.15 voluntary", ["New node"], ["Unhealthy", "node"], ("pre-spin", "drain by PDB"), ("blue", "blue"))
  return s + note(490, 556, "PDB 무시, 파드 Pending") + note(1130, 306, "Ready 뒤에 drain 시작") + tail()


def reboot_sequence() -> str:
  """재부팅 수리의 메시지를 시간순 시퀀스로 그린다."""
  xs = {"kp": 230, "node": 610, "ec2": 990}
  s = head()
  for key, name in (("kp", "Karpenter"), ("node", "GPU node"), ("ec2", "EC2 API")):
    s += box(xs[key] - 85, 50, 170, 64, [name])
    s += f'<line x1="{xs[key]}" y1="116" x2="{xs[key]}" y2="680" stroke="{INK}" stroke-width="1.8"/>'
  rows = (
    ("node", "kp", "XID 63", True, None, 180),
    ("kp", "node", "taint + drain", False, "10 min", 290),
    ("kp", "ec2", "reboot API", False, None, 380),
    ("node", "kp", "new boot ID", True, "reboot", 500),
    ("kp", "node", "remove taint", False, None, 600),
  )
  for src, dst, words, dashed, wait, y in rows:
    s += sequence_message(xs, src, dst, words, dashed, wait, y)
  s += note(1060, 290, "최대 5분, PDB 존중", "start")
  return s + note(1060, 500, "20분 안에 Ready", "start") + note(1060, 528, "아니면 교체", "start") + tail()


def sequence_message(xs: dict, src: str, dst: str, words: str, dashed: bool, wait: str | None, y: int) -> str:
  """시퀀스 화살표 하나와 라벨, 앞 화살표와의 기다림 표시를 그린다."""
  x1, x2 = xs[src], xs[dst]
  d = 4 if x2 > x1 else -4
  tx = (x1 + x2) / 2 if abs(x2 - x1) < 500 else (xs["node"] + xs["ec2"]) / 2
  s = arrow(x1 + d, y, x2 - d * 2, y, dashed)
  s += f'<text x="{tx}" y="{y - 20}" font-size="23" text-anchor="middle">{words}</text>'
  if wait:
    s += f'<text x="{(x1 + x2) / 2}" y="{y - 62}" font-size="19" text-anchor="middle">{wait}</text>'
  return s


def dra_prelaunch() -> str:
  """Karpenter가 노드 기동 전에 claim을 평가하는 흐름을 가로로 그린다."""
  s = head(-85)
  s += box(60, 290, 190, 90, ["Pod +", "GPU claim"])
  s += box(400, 300, 170, 70, ["Karpenter"])
  s += cylinder(395, 480, 180, 100, ["Device", "metadata"])
  s += box(730, 300, 170, 70, ["GPU node"])
  s += box(1050, 300, 170, 70, ["Scheduler"])
  s += arrow(252, 335, 396, 335) + label_row(324, 335, "pending", 1)
  s += arrow(485, 372, 485, 476) + label(500, 424, "CEL match", 2)
  s += arrow(572, 335, 726, 335) + label_row(649, 335, "cheapest type", 3)
  s += arrow(902, 335, 1046, 335, dashed=True) + label_row(974, 335, "ResourceSlice", 4)
  return s + note(485, 612, "노드가 없어도 GPU 속성을 앎") + tail()


def main() -> None:
  """인자로 받은 디렉터리에 SVG 3장을 쓴다."""
  out = Path(sys.argv[1])
  out.mkdir(parents=True, exist_ok=True)
  for name, draw in (
    ("01_repair-before-after", repair_before_after),
    ("02_reboot-sequence", reboot_sequence),
    ("03_dra-prelaunch", dra_prelaunch),
  ):
    (out / f"{name}.svg").write_text(draw(), encoding="utf-8")


if __name__ == "__main__":
  main()
