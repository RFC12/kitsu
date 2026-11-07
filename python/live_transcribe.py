import os, sys, json, time, warnings
warnings.filterwarnings("ignore")

def _add_cuda_dlls():
    base = os.path.abspath(os.path.join(os.path.dirname(sys.executable), '..', 'Lib', 'site-packages', 'nvidia'))
    for sub in ('cublas', 'cudnn', 'cuda_nvrtc', 'cuda_runtime'):
        p = os.path.join(base, sub, 'bin')
        if os.path.isdir(p):
            try: os.add_dll_directory(p)
            except Exception: pass
            os.environ['PATH'] = p + os.pathsep + os.environ.get('PATH', '')
_add_cuda_dlls()

try: sys.stdout.reconfigure(encoding='utf-8')
except Exception: pass

import numpy as np
import soundcard as sc
from faster_whisper import WhisperModel

# Transcribe EN VIVO lo que suena en el PC (loopback WASAPI, sin drivers).
# Uso: python live_transcribe.py [modelo] [idioma] [ventana_seg]
MODEL = sys.argv[1] if len(sys.argv) > 1 else "small"
LANG = sys.argv[2] if len(sys.argv) > 2 else "es"
WIN = float(sys.argv[3]) if len(sys.argv) > 3 else 7.0
SR = 16000

def load_model():
    for dev, ct in (("cuda", "float16"), ("cpu", "int8")):
        try:
            m = WhisperModel(MODEL, device=dev, compute_type=ct)
            list(m.transcribe(np.zeros(SR, dtype=np.float32), language=LANG)[0])  # fuerza fallo de CUDA aquí si falta algo
            print("INFO:motor " + dev, flush=True)
            return m
        except Exception as e:
            print("INFO:" + dev + " no (" + str(e)[:80] + ")", flush=True)
    return None

model = load_model()
if model is None:
    print("ERR:sin motor"); sys.exit(1)

try:
    spk = sc.default_speaker()
    mic = sc.get_microphone(id=str(spk.name), include_loopback=True)
    print("READY:" + spk.name, flush=True)
    with mic.recorder(samplerate=SR, channels=1) as rec:
        while True:
            data = rec.record(numframes=int(SR * WIN))
            audio = np.asarray(data).flatten().astype(np.float32)
            rms = float(np.sqrt(np.mean(audio ** 2))) if audio.size else 0.0
            if rms < 0.0015:   # silencio: no transcribir
                continue
            segments, info = model.transcribe(audio, language=LANG, vad_filter=True,
                                              vad_parameters=dict(min_silence_duration_ms=400))
            for seg in segments:
                t = seg.text.strip()
                if t:
                    print("SEG:" + json.dumps({"t": t, "ts": round(time.time(), 1)}, ensure_ascii=False), flush=True)
except Exception as e:
    print("ERR:" + str(e)[:160].replace(chr(10), ' '), flush=True)
