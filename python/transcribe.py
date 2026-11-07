import os, sys, json, warnings
warnings.filterwarnings("ignore")

# Hacer que ctranslate2 encuentre las DLL de CUDA instaladas por pip (nvidia-*).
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

# Transcribe un archivo de CUALQUIER formato (ogg, mp3, m4a, wav, mp4, mkv...).
# Uso: python transcribe.py <archivo> [modelo] [idioma|auto] [device auto|cpu|cuda]
# stdout:  INFO:...  |  SEG:{start,end,text}  |  DONE:{language,text}  |  ERR:...
def transcribe_with(audio, model_size, lang, dev, ct):
    from faster_whisper import WhisperModel
    model = WhisperModel(model_size, device=dev, compute_type=ct)
    segments, info = model.transcribe(audio, language=lang, vad_filter=True,
                                      vad_parameters=dict(min_silence_duration_ms=500))
    print("INFO:idioma " + str(info.language) + " dur " + str(round(info.duration, 1)) + "s", flush=True)
    full = []
    for seg in segments:
        t = seg.text.strip()
        full.append(t)
        print("SEG:" + json.dumps({"start": round(seg.start, 2), "end": round(seg.end, 2), "text": t}, ensure_ascii=False), flush=True)
    print("DONE:" + json.dumps({"language": info.language, "text": " ".join(full)}, ensure_ascii=False), flush=True)

def main():
    if len(sys.argv) < 2:
        print("ERR:falta el archivo"); return
    audio = sys.argv[1]
    model_size = sys.argv[2] if len(sys.argv) > 2 else "small"
    lang = sys.argv[3] if len(sys.argv) > 3 else None
    want = sys.argv[4] if len(sys.argv) > 4 else "auto"
    if lang in (None, "auto", ""):
        lang = None
    plans = []
    if want in ("auto", "cuda"):
        plans.append(("cuda", "float16"))
    plans.append(("cpu", "int8"))
    for dev, ct in plans:
        try:
            print("INFO:motor " + dev, flush=True)
            transcribe_with(audio, model_size, lang, dev, ct)
            return
        except Exception as e:
            print("INFO:" + dev + " fallo (" + str(e)[:140].replace(chr(10), ' ') + ")", flush=True)
    print("ERR:no pude transcribir")

if __name__ == "__main__":
    main()
