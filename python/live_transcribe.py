import os, sys, json, time, warnings, threading, queue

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

import numpy as np
import soundcard as sc
warnings.filterwarnings("ignore")
try:
    from soundcard.mediafoundation import SoundcardRuntimeWarning
    warnings.simplefilter("ignore", SoundcardRuntimeWarning)
except Exception: pass
from faster_whisper import WhisperModel

# Transcribe EN VIVO el audio del PC (loopback WASAPI) en STREAMING:
#  - muestra texto PROVISIONAL mientras habla (PARTIAL) y lo CONFIRMA al hacer pausa (SEG).
#  - sigue solo el dispositivo que suene; detecta idioma solo (auto).
# Uso: python live_transcribe.py [modelo] [idioma|auto] [maxwin_seg]
MODEL  = sys.argv[1] if len(sys.argv) > 1 else "small"
LANG   = sys.argv[2] if len(sys.argv) > 2 else "auto"
MAXWIN = float(sys.argv[3]) if len(sys.argv) > 3 else 6.0
LANG_ARG = None if LANG in ("auto", "", "detect", None) else LANG

SR            = 16000
BLOCK         = 0.5     # seg por bloque de captura (más fino = más "vivo")
SIL_RMS       = 0.0020
SIL_HOLD      = 0.5     # seg de silencio para CONFIRMAR la frase
MIN_SPEECH    = 0.5
LEAD          = 0.3     # arrastre para no cortar palabras
PARTIAL_EVERY = 0.6     # cada cuánto re-transcribe el búfer para el texto provisional
REPROBE       = 6.0     # tras este silencio, busca otra salida con audio

def load_model():
    for dev, ct in (("cuda", "float16"), ("cpu", "int8")):
        try:
            m = WhisperModel(MODEL, device=dev, compute_type=ct)
            list(m.transcribe(np.zeros(SR, dtype=np.float32), language=LANG_ARG, beam_size=1)[0])
            print("INFO:motor " + dev, flush=True)
            return m
        except Exception as e:
            print("INFO:" + dev + " no (" + str(e)[:80] + ")", flush=True)
    return None

model = load_model()
if model is None:
    print("ERR:sin motor"); sys.exit(1)

def rms_of(a):
    return float(np.sqrt(np.mean(a ** 2))) if a.size else 0.0

# Idioma: si es "auto", lo detectamos y, tras 2 coincidencias, lo FIJAMOS (más rápido y estable).
DETECTED = {"lang": LANG_ARG, "votes": {}}

def transcribe_text(audio):
    try:
        segs, info = model.transcribe(
            audio, language=DETECTED["lang"], beam_size=1,
            vad_filter=True, condition_on_previous_text=False,
            vad_parameters=dict(min_silence_duration_ms=300))
        out = [s.text.strip() for s in segs if s.text.strip()]
        return " ".join(out), getattr(info, "language", "")
    except Exception as e:
        print("INFO:err " + str(e)[:80].replace(chr(10), ' '), flush=True)
        return "", ""

def vote_lang(lang):
    if LANG_ARG is not None or DETECTED["lang"] is not None or not lang:
        return
    DETECTED["votes"][lang] = DETECTED["votes"].get(lang, 0) + 1
    if DETECTED["votes"][lang] >= 2:
        DETECTED["lang"] = lang
        print("INFO:idioma fijado " + lang, flush=True)

def probe_best(seconds=0.7):
    best, best_lvl = None, SIL_RMS
    try: spks = sc.all_speakers()
    except Exception: spks = []
    for s in spks:
        try:
            mic = sc.get_microphone(id=str(s.name), include_loopback=True)
            with mic.recorder(samplerate=SR, channels=1) as rec:
                a = np.asarray(rec.record(numframes=int(SR * seconds))).flatten().astype(np.float32)
            lvl = rms_of(a)
            if lvl > best_lvl:
                best, best_lvl = s.name, lvl
        except Exception:
            pass
    return best

audio_q = queue.Queue()
stop = threading.Event()

def capture():
    try:
        name = sc.default_speaker().name
        print("READY:" + name, flush=True)
    except Exception as e:
        print("ERR:" + str(e)[:140].replace(chr(10), ' '), flush=True); stop.set(); return
    while not stop.is_set():
        try:
            mic = sc.get_microphone(id=str(name), include_loopback=True)
            silent = 0.0
            with mic.recorder(samplerate=SR, channels=1) as rec:
                while not stop.is_set():
                    a = np.asarray(rec.record(numframes=int(SR * BLOCK))).flatten().astype(np.float32)
                    audio_q.put(a)
                    if rms_of(a) < SIL_RMS:
                        silent += BLOCK
                        if silent >= REPROBE:
                            alt = probe_best()
                            silent = 0.0
                            if alt and alt != name:
                                name = alt
                                print("INFO:cambio a " + name, flush=True)
                                break
                    else:
                        silent = 0.0
        except Exception as e:
            print("INFO:cap " + str(e)[:80].replace(chr(10), ' '), flush=True)
            time.sleep(0.5)

threading.Thread(target=capture, daemon=True).start()

buf = []
speech_len = 0.0
sil_run = 0.0
_tail = None
last_partial = 0.0
last_partial_txt = ""

def current_audio():
    parts = ([_tail] if _tail is not None else []) + buf
    return np.concatenate(parts) if parts else np.zeros(0, dtype=np.float32)

def emit_partial():
    global last_partial, last_partial_txt
    audio = current_audio()
    if audio.size < int(SR * 1.0):   # al menos 1s para evitar frases basura cortas
        return
    txt, _ = transcribe_text(audio)
    last_partial = time.time()
    if txt and len(txt) >= 4 and txt != last_partial_txt:
        last_partial_txt = txt
        print("PARTIAL:" + json.dumps({"t": txt}, ensure_ascii=False), flush=True)

def flush():
    global buf, speech_len, sil_run, _tail, last_partial_txt
    if speech_len < MIN_SPEECH:
        buf = []; speech_len = 0.0; sil_run = 0.0; return
    audio = current_audio()
    _tail = audio[-int(SR * LEAD):].copy() if audio.size > int(SR * LEAD) else None
    buf = []; speech_len = 0.0; sil_run = 0.0
    txt, lang = transcribe_text(audio)
    last_partial_txt = ""
    if txt:
        vote_lang(lang)
        print("SEG:" + json.dumps({"t": txt, "ts": round(time.time(), 1), "lang": lang}, ensure_ascii=False), flush=True)

try:
    while not stop.is_set():
        try:
            blk = audio_q.get(timeout=1.0)
        except queue.Empty:
            if buf and speech_len >= MIN_SPEECH:
                flush()
            continue
        if rms_of(blk) >= SIL_RMS:
            buf.append(blk); speech_len += BLOCK; sil_run = 0.0
            if speech_len >= MAXWIN:
                flush()
            elif time.time() - last_partial >= PARTIAL_EVERY:
                emit_partial()
        elif buf:
            buf.append(blk); sil_run += BLOCK
            if sil_run >= SIL_HOLD:
                flush()
except KeyboardInterrupt:
    pass
finally:
    stop.set()
