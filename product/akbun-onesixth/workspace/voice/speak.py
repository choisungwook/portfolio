"""Records the narration of lines.json into src/voice, on a Mac with Apple silicon."""

import json
import subprocess
import sys
import tempfile
from pathlib import Path

import mlx.core as mx
import numpy as np
import soundfile as sf
from mlx_audio.tts.utils import load_model

HERE = Path(__file__).parent
OUT = HERE.parent / "src" / "voice"
TRIM = "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05"
MASTER = f"highpass=f=60,{TRIM},areverse,{TRIM},areverse,loudnorm=I=-20:TP=-3:LRA=11,afade=t=in:d=0.02,apad=pad_dur=0.1"


def record(model: object, voice: str, line: dict) -> np.ndarray:
  """Speaks one line. The voice is the same words every time; only the mood changes."""
  mx.random.seed(line["seed"])
  parts = model.generate_voice_design(text=line["text"], instruct=f"{voice} {line['mood']}", language="English", max_tokens=300)
  return np.concatenate([np.array(part.audio) for part in parts])


def save(sound: np.ndarray, rate: int, path: Path) -> None:
  """Trims the silence, evens the loudness and writes a small mono MP3."""
  with tempfile.NamedTemporaryFile(suffix=".wav") as raw:
    sf.write(raw.name, sound, rate)
    options = ["-af", MASTER, "-ac", "1", "-ar", "24000", "-c:a", "libmp3lame", "-b:a", "64k", "-map_metadata", "-1"]
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", raw.name, *options, str(path)], check=True)


def main(wanted: list[str]) -> None:
  """Records the lines that are named, or all of them."""
  script = json.loads((HERE / "lines.json").read_text())
  model = load_model(script["model"])
  OUT.mkdir(exist_ok=True)
  for name, line in script["lines"].items():
    if not wanted or name in wanted:
      save(record(model, script["voice"], line), model.sample_rate, OUT / f"{name}.mp3")
      print(name)


if __name__ == "__main__":
  main(sys.argv[1:])
