# -*- coding: utf-8 -*-
"""
Kitsu - Traductor de documentos (local y privado, con Ollama).

Traduce SIN alterar el original: el resultado es el mismo archivo, con el mismo
formato, pero con el texto en el idioma pedido.

  .docx .pptx .xlsx  -> se edita solo el texto dentro del XML del archivo
                         (imagenes, estilos, tablas, formulas y graficos quedan intactos)
  .pdf               -> el texto se sustituye en su mismo sitio (y OCR si es escaneado)
  .png .jpg .webp... -> OCR de Windows + se repinta el texto traducido encima
  .txt .md .srt .vtt -> linea a linea

Uso: python translate_doc.py <entrada> <idioma_destino> <salida> [modelo]
Salida (stdout): INFO:..., PROG:{"done":n,"total":m}, DONE:{"out":...}, ERR:...
"""
import sys, os, re, io, json, zipfile, urllib.request

try: sys.stdout.reconfigure(encoding='utf-8')
except Exception: pass

OLLAMA = 'http://127.0.0.1:11434'
MODEL = 'qwen2.5:7b'
TARGET = 'English'


def out(tag, payload=''):
    if not isinstance(payload, str):
        payload = json.dumps(payload, ensure_ascii=False)
    print(tag + ':' + payload, flush=True)


# ----------------------------------------------------------------------------
#  Motor de traduccion (Ollama)
# ----------------------------------------------------------------------------
def _post(path, body, timeout=240):
    req = urllib.request.Request(OLLAMA + path, data=json.dumps(body).encode('utf-8'),
                                 headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode('utf-8'))


SYS = ('You are a professional document translator. Translate every item into {target}. '
       'Rules: keep the meaning and tone; keep numbers, dates, proper names, brand names, URLs, e-mails, '
       'code and file paths unchanged; keep tags such as <r1>...</r1> exactly as they are, wrapping the '
       'equivalent translated words; never add notes, explanations or quotes; if an item is already in '
       '{target}, return it unchanged. Output exactly one translation per input item, in the same order.')


def _chat(user, schema=None, n_chars=400):
    body = {
        'model': MODEL, 'stream': False, 'keep_alive': os.environ.get('KITSU_KEEP_ALIVE', '3m'), 'think': False,
        'messages': [{'role': 'system', 'content': SYS.format(target=TARGET)},
                     {'role': 'user', 'content': user}],
        'options': {'temperature': 0.1, 'num_ctx': int(os.environ.get('KITSU_NUM_CTX') or 4096), 'num_predict': int(n_chars * 1.3) + 300},
    }
    if schema is not None:
        body['format'] = schema
    j = _post('/api/chat', body)
    if j.get('error'):
        raise RuntimeError(str(j['error']))
    txt = (j.get('message') or {}).get('content') or ''
    return re.sub(r'<think>[\s\S]*?</think>', '', txt).strip()


def _one(text):
    try:
        r = _chat('Translate into ' + TARGET + '. Reply with the translation only.\n\n' + text, None, len(text))
        r = r.strip()
        if len(r) >= 2 and r[0] == r[-1] and r[0] in '"\u201c' and text[:1] not in '"\u201c':
            r = r[1:-1]
        return r or text
    except Exception:
        return text


_TAG = re.compile(r'<r(\d+)>([\s\S]*?)</r\1>')


def tags_ok(src, dst):
    """True si la traduccion conserva exactamente las mismas etiquetas <rN> y nada queda fuera."""
    want = sorted(m.group(1) for m in _TAG.finditer(src))
    got = sorted(m.group(1) for m in _TAG.finditer(dst))
    return want == got and len(_TAG.sub('', dst).strip()) < 3


def _tagged(text):
    """Parrafo con formato mixto: se traduce solo, validando las etiquetas; si falla, texto plano."""
    user = ('Translate into ' + TARGET + '. The text is split into formatting segments marked <r1>...</r1>, <r2>...</r2>, etc. '
            'Keep EVERY tag pair exactly once, in a natural order for ' + TARGET + ', each one wrapping the translation of the '
            'words it wraps in the original. All text must stay inside tags. Reply with the tagged translation only.\n'
            'Example (to English): <r1>El informe </r1><r2>muy importante</r2><r3> llega hoy.</r3>\n'
            '-> <r1>The </r1><r2>very important</r2><r1> report</r1> is wrong; correct is: '
            '<r1>The report, </r1><r2>very important</r2><r3>, arrives today.</r3>\n\nText:\n' + text)
    for _ in range(2):
        try:
            r = _chat(user, None, len(text)).strip()
            r = re.sub(r'^```\w*|```$', '', r).strip()
            if tags_ok(text, r):
                return r
        except Exception:
            pass
    return _one(re.sub(r'</?r\d+>', '', text))


def _batch(items):
    n = len(items)
    if n == 1:
        return [_tagged(items[0]) if '<r1>' in items[0] or '<r2>' in items[0] else _one(items[0])]
    schema = {'type': 'object', 'required': ['t'],
              'properties': {'t': {'type': 'array', 'items': {'type': 'string'}, 'minItems': n, 'maxItems': n}}}
    user = ('Translate these ' + str(n) + ' items into ' + TARGET + '. Return JSON {"t": [...]} with exactly '
            + str(n) + ' strings, same order.\n\n' + json.dumps(items, ensure_ascii=False))
    try:
        arr = json.loads(_chat(user, schema, sum(len(x) for x in items))).get('t')
        if isinstance(arr, list) and len(arr) == n and all(isinstance(x, str) for x in arr):
            return [a if a.strip() else o for a, o in zip(arr, items)]
    except Exception:
        pass
    return [_one(x) for x in items]          # respaldo: uno por uno


_HAS_LETTER = re.compile(r'[^\W\d_]', re.UNICODE)
_cache = {}


def translate_all(texts, label='Traduciendo'):
    """Traduce una lista de textos conservando espacios iniciales/finales. Con cache y por lotes."""
    core = []
    for t in texts:
        s = t.strip()
        core.append(s if (s and _HAS_LETTER.search(s)) else None)
    todo = []
    for s in core:
        if s is not None and s not in _cache and s not in todo:
            todo.append(s)
    total = len(todo)
    out('PROG', {'done': 0, 'total': total, 'label': label})
    i = 0
    while i < total:
        batch, chars = [], 0
        if re.search(r'<r\d+>', todo[i]):               # formato mixto: va solo
            batch = [todo[i]]; i += 1
        else:
            while i < total and len(batch) < 12 and not re.search(r'<r\d+>', todo[i]) and (not batch or chars + len(todo[i]) <= 1400):
                batch.append(todo[i]); chars += len(todo[i]); i += 1
        for src, dst in zip(batch, _batch(batch)):
            _cache[src] = dst
        out('PROG', {'done': i, 'total': total, 'label': label})
    res = []
    for t, s in zip(texts, core):
        if s is None:
            res.append(t)
        else:
            lead = t[:len(t) - len(t.lstrip())]
            tail = t[len(t.rstrip()):]
            res.append(lead + _cache.get(s, s) + tail)
    return res


def unload_model():
    if os.environ.get('KITSU_KEEP_LOADED') == '1':
        return   # es el modelo principal de Kitsu: se queda cargado para responder al instante
    try: _post('/api/generate', {'model': MODEL, 'keep_alive': 0}, timeout=15)
    except Exception: pass


# ----------------------------------------------------------------------------
#  Word / PowerPoint / Excel  (se edita el XML dentro del .zip; nada mas cambia)
# ----------------------------------------------------------------------------
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'
S = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
XML_SPACE = '{http://www.w3.org/XML/1998/namespace}space'

_WORD = [dict(parts=r'^word/(document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$', p=W + 'p', r=W + 'r', t=W + 't', rpr=W + 'rPr')]
_PPT = [dict(parts=r'^ppt/(slides/slide\d+|notesSlides/notesSlide\d+)\.xml$', p=A + 'p', r=A + 'r', t=A + 't', rpr=A + 'rPr')]
_XL = [dict(parts=r'^xl/sharedStrings\.xml$', p=S + 'si', r=S + 'r', t=S + 't', rpr=S + 'rPr'),          # cadenas compartidas
       dict(parts=r'^xl/worksheets/sheet\d+\.xml$', p=S + 'is', r=S + 'r', t=S + 't', rpr=S + 'rPr'),    # texto en linea
       dict(parts=r'^xl/drawings/drawing\d+\.xml$', p=A + 'p', r=A + 'r', t=A + 't', rpr=A + 'rPr')]      # cuadros de texto
OOXML = {'.docx': _WORD, '.docm': _WORD, '.pptx': _PPT, '.pptm': _PPT, '.xlsx': _XL, '.xlsm': _XL}


class Para:
    """Un parrafo = lista de grupos de 'runs' con el mismo formato; cada grupo es una lista de nodos <t>."""
    def __init__(self, groups):
        self.groups = groups
        self.texts = [''.join((t.text or '') for t in g) for g in groups]

    def source(self):
        live = [(i, tx) for i, tx in enumerate(self.texts) if tx.strip()]
        if len(live) <= 1:
            return ''.join(self.texts)
        s = ''                                    # varios formatos -> se marcan con etiquetas <rN>
        for i, tx in enumerate(self.texts):
            if tx == '':
                continue
            s += '<r%d>%s</r%d>' % (i + 1, tx, i + 1)
        return s

    def apply(self, translated):
        live = [i for i, tx in enumerate(self.texts) if tx.strip()]
        parts = None
        if len(live) > 1 and tags_ok(self.source(), translated):
            parts = {}
            for m in _TAG.finditer(translated):       # una etiqueta repetida se concatena
                k = int(m.group(1)) - 1
                parts[k] = parts.get(k, '') + m.group(2)
        if parts is None:                          # respaldo: todo el texto con el formato dominante
            plain = re.sub(r'</?r\d*>?', '', translated)
            first = max(live, key=lambda i: len(self.texts[i])) if live else 0
            parts = dict((i, '') for i in range(len(self.groups)))
            parts[first] = plain
        for i, g in enumerate(self.groups):
            if i not in parts or not g:
                continue
            g[0].text = parts[i]
            g[0].set(XML_SPACE, 'preserve')
            for extra in g[1:]:
                extra.text = ''


def _paragraphs(root, spec, etree):
    paras = []
    for p in root.iter(spec['p']):
        runs = []                                   # (clave de formato, nodo <t>)
        if spec['p'] in (S + 'si', S + 'is'):
            for ch in p:
                if ch.tag == spec['t']:
                    runs.append(('', ch))
                elif ch.tag == spec['r']:
                    rpr = ch.find(spec['rpr'])
                    key = etree.tostring(rpr) if rpr is not None else b''
                    for t in ch.findall(spec['t']):
                        runs.append((key, t))
        else:
            for r in p.iter(spec['r']):
                anc = r.getparent()
                while anc is not None and anc.tag != spec['p']:
                    anc = anc.getparent()
                if anc is not p:
                    continue                        # pertenece a un parrafo anidado (cuadro de texto)
                rpr = r.find(spec['rpr'])
                key = etree.tostring(rpr) if rpr is not None else b''
                for t in r.findall(spec['t']):
                    runs.append((key, t))
        if not runs:
            continue
        groups, last = [], None
        for key, t in runs:
            if groups and key == last:
                groups[-1].append(t)
            else:
                groups.append([t]); last = key
        pa = Para(groups)
        if ''.join(pa.texts).strip():
            paras.append(pa)
    return paras


def do_ooxml(src, dst, ext):
    from lxml import etree
    zin = zipfile.ZipFile(src)
    trees, paras = {}, []
    for spec in OOXML[ext]:
        for n in [i.filename for i in zin.infolist() if re.match(spec['parts'], i.filename)]:
            root = etree.fromstring(zin.read(n))
            found = _paragraphs(root, spec, etree)
            if found:
                trees[n] = root
                paras += found
    names = list(trees)
    out('INFO', '%d bloques de texto en %d partes' % (len(paras), len(names)))
    tr = translate_all([p.source() for p in paras])
    for p, t in zip(paras, tr):
        p.apply(t)
    with zipfile.ZipFile(dst, 'w') as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename in trees:
                data = etree.tostring(trees[item.filename], xml_declaration=True, encoding='UTF-8', standalone=True)
            zout.writestr(item, data, compress_type=item.compress_type)
    zin.close()
    return len(paras)


# ----------------------------------------------------------------------------
#  OCR de Windows (para imagenes, capturas y PDF escaneados)
# ----------------------------------------------------------------------------
def ocr_lines(png_bytes):
    """Devuelve [(x0, y0, x1, y1, texto)] en pixeles."""
    import asyncio
    from winsdk.windows.media.ocr import OcrEngine
    from winsdk.windows.graphics.imaging import BitmapDecoder
    from winsdk.windows.storage.streams import InMemoryRandomAccessStream, DataWriter

    async def run():
        stream = InMemoryRandomAccessStream()
        w = DataWriter(stream)
        w.write_bytes(png_bytes)
        await w.store_async()
        stream.seek(0)
        dec = await BitmapDecoder.create_async(stream)
        bmp = await dec.get_software_bitmap_async()
        eng = OcrEngine.try_create_from_user_profile_languages()
        if eng is None:
            raise RuntimeError('Windows no tiene ningun idioma de OCR instalado')
        res = await eng.recognize_async(bmp)
        lines = []
        for ln in res.lines:
            ws = list(ln.words)
            if not ws:
                continue
            x0 = min(w_.bounding_rect.x for w_ in ws); y0 = min(w_.bounding_rect.y for w_ in ws)
            x1 = max(w_.bounding_rect.x + w_.bounding_rect.width for w_ in ws)
            y1 = max(w_.bounding_rect.y + w_.bounding_rect.height for w_ in ws)
            if ln.text.strip():
                lines.append((float(x0), float(y0), float(x1), float(y1), ln.text.strip()))
        return lines
    return asyncio.run(run())


def vlm_lines(png_bytes, w, h):
    """OCR con el modelo de visión (qwen3-vl, qwen2.5vl…): devuelve [(x0, y0, x1, y1, texto)] en píxeles.
    Respaldo cuando Windows no tiene el idioma de OCR (japonés, coreano, ruso…) o no encuentra texto."""
    import base64
    vm = os.environ.get('KITSU_VISION_MODEL') or MODEL
    schema = {'type': 'object', 'properties': {'lines': {'type': 'array', 'items': {'type': 'object', 'properties': {
        'text': {'type': 'string'}, 'bbox_2d': {'type': 'array', 'items': {'type': 'number'}, 'minItems': 4, 'maxItems': 4}}, 'required': ['text', 'bbox_2d']}}}, 'required': ['lines']}
    body = {'model': vm, 'stream': False, 'keep_alive': os.environ.get('KITSU_KEEP_ALIVE', '5m'), 'think': False, 'format': schema,
            'messages': [{'role': 'user', 'images': [base64.b64encode(png_bytes).decode()],
                          'content': 'Read ALL text lines in this image, exactly as written (do not translate). For each line give its text and bbox_2d = [x1, y1, x2, y2] in coordinates normalized 0-1000 relative to the image width and height. JSON only.'}],
            'options': {'temperature': 0, 'num_ctx': int(os.environ.get('KITSU_NUM_CTX') or 8192), 'num_predict': 4096}}
    j = _post('/api/chat', body, timeout=600)
    if j.get('error'):
        raise RuntimeError(str(j['error']))
    data = json.loads((j.get('message') or {}).get('content') or '{}')
    res = []
    for ln in data.get('lines', []):
        t = str(ln.get('text', '')).strip(); b = ln.get('bbox_2d') or []
        if not t or len(b) != 4:
            continue
        x0, y0, x1, y1 = [float(v) for v in b]
        if max(x0, y0, x1, y1) <= 1000:   # normalizado 0-1000 → píxeles
            x0, x1 = x0 * w / 1000.0, x1 * w / 1000.0; y0, y1 = y0 * h / 1000.0, y1 * h / 1000.0
        if x1 > x0 and y1 > y0:
            res.append((x0, y0, x1, y1, t))
    return res


def read_lines(png_bytes, w, h):
    """Windows OCR primero (rápido y exacto); si falla o no ve nada, el modelo de visión."""
    try:
        lines = ocr_lines(png_bytes)
        if lines:
            return lines
        out('INFO', 'El OCR de Windows no vio texto; lo leo con el modelo de visión...')
    except Exception as e:
        out('INFO', 'OCR de Windows no disponible (%s); lo leo con el modelo de visión...' % str(e)[:60])
    try:
        return vlm_lines(png_bytes, w, h)
    except Exception as e:
        out('INFO', 'El modelo de visión no pudo leerla: %s' % str(e)[:80])
        return []


def group_lines(lines):
    """Une lineas consecutivas del mismo parrafo. Devuelve [{'lines': [...], 'text': str}]."""
    lines = sorted(lines, key=lambda l: (l[1], l[0]))
    blocks = []
    for ln in lines:
        x0, y0, x1, y1, tx = ln
        h = y1 - y0
        best = None
        for b in blocks:
            px0, py0, px1, py1, _ = b['lines'][-1]
            ph = py1 - py0
            same_size = 0.72 <= (h / ph if ph else 1) <= 1.38
            gap = y0 - py1
            close = -0.3 * ph <= gap <= 0.75 * ph
            bx0 = min(l[0] for l in b['lines']); bx1 = max(l[2] for l in b['lines'])
            aligned = abs(x0 - bx0) <= 1.2 * ph or abs((x0 + x1) / 2 - (bx0 + bx1) / 2) <= 1.2 * ph
            overlap = min(x1, bx1) - max(x0, bx0) > 0.3 * min(x1 - x0, bx1 - bx0)
            if same_size and close and aligned and overlap:
                best = b
        if best is None:
            blocks.append({'lines': [ln]})
        else:
            best['lines'].append(ln)
    for b in blocks:
        parts = []
        for l in b['lines']:
            t = l[4]
            if parts and parts[-1].endswith('-') and len(parts[-1]) > 2:
                parts[-1] = parts[-1][:-1] + t
            else:
                parts.append(t)
        b['text'] = ' '.join(parts)
        b['box'] = (min(l[0] for l in b['lines']), min(l[1] for l in b['lines']),
                    max(l[2] for l in b['lines']), max(l[3] for l in b['lines']))
    return blocks


def _font_path():
    fonts = os.path.join(os.environ.get('WINDIR', r'C:\Windows'), 'Fonts')
    t = TARGET.lower()
    order = ['segoeui.ttf', 'arial.ttf']
    if re.search(r'chin|mandar|中文', t): order = ['msyh.ttc', 'simsun.ttc'] + order
    elif re.search(r'japan|japon|日本', t): order = ['YuGothM.ttc', 'msgothic.ttc', 'meiryo.ttc'] + order
    elif re.search(r'korea|corean|한국', t): order = ['malgun.ttf'] + order
    elif re.search(r'arab|árabe|hebre|persa|farsi|urdu', t): order = ['segoeui.ttf', 'arial.ttf', 'tahoma.ttf']
    elif re.search(r'hindi|thai|tailand', t): order = ['Nirmala.ttf', 'LeelawUI.ttf'] + order
    for f in order:
        p = os.path.join(fonts, f)
        if os.path.exists(p):
            return p
    return None


def _colors(arr, box):
    """Color de fondo (mediana del borde) y de tinta (lo mas distinto del fondo) de una caja."""
    import numpy as np
    H, Wd = arr.shape[:2]
    x0, y0, x1, y1 = [int(round(v)) for v in box]
    x0 = max(0, x0 - 2); y0 = max(0, y0 - 2); x1 = min(Wd, x1 + 2); y1 = min(H, y1 + 2)
    reg = arr[y0:y1, x0:x1, :3].astype('int32')
    if reg.size == 0:
        return (255, 255, 255), (0, 0, 0)
    ring = np.concatenate([reg[:2].reshape(-1, 3), reg[-2:].reshape(-1, 3), reg[:, :2].reshape(-1, 3), reg[:, -2:].reshape(-1, 3)])
    bg = np.median(ring, axis=0)
    flat = reg.reshape(-1, 3)
    dist = np.abs(flat - bg).sum(axis=1)
    thr = max(60, float(np.percentile(dist, 85)))
    ink = flat[dist >= thr]
    fg = np.median(ink, axis=0) if len(ink) else (np.array([0, 0, 0]) if bg.mean() > 128 else np.array([255, 255, 255]))
    return tuple(int(v) for v in bg), tuple(int(v) for v in fg)


def _wrap(draw, text, font, max_w):
    words, lines, cur = text.split(), [], ''
    for w in words:
        cand = (cur + ' ' + w).strip()
        if cur and draw.textlength(cand, font=font) > max_w:
            lines.append(cur); cur = w
        else:
            cur = cand
    if cur:
        lines.append(cur)
    return lines or ['']


def paint_translation(img, blocks, translations):
    """Borra el texto original de cada bloque y escribe la traduccion en su mismo sitio y color."""
    import numpy as np
    from PIL import ImageDraw, ImageFont
    arr = np.array(img.convert('RGB'))
    draw = ImageDraw.Draw(img)
    fpath = _font_path()
    Wd, H = img.size
    plans = []
    for b, tr in zip(blocks, translations):
        if tr.strip() == b['text'].strip():
            continue                                  # no cambio: no se toca la imagen
        cols = [_colors(arr, l[:4]) for l in b['lines']]
        plans.append((b, tr, cols))
    for b, tr, cols in plans:                         # 1) tapar el texto original
        for l, (bg, fg) in zip(b['lines'], cols):
            draw.rectangle([l[0] - 2, l[1] - 2, l[2] + 2, l[3] + 2], fill=bg)
    for b, tr, cols in plans:                         # 2) escribir la traduccion
        ls = b['lines']
        x0, y0, x1, y1 = b['box']
        hs = sorted(l[3] - l[1] for l in ls)
        lh = hs[len(hs) // 2]
        pitch = (ls[-1][1] - ls[0][1]) / (len(ls) - 1) if len(ls) > 1 else lh * 1.3
        centered = len(ls) > 1 and max(abs(l[0] - x0) for l in ls) > lh * 0.8 and \
            max(abs((l[0] + l[2]) / 2 - (x0 + x1) / 2) for l in ls) < lh
        max_w = max(x1 - x0, 20)
        if len(ls) == 1:                              # una sola linea: puede crecer algo a la derecha
            max_w = min(max_w * 1.25, Wd - x0 - 4)
        size = max(8, int(round(lh * 1.05)))
        fg = cols[0][1]
        while True:
            font = ImageFont.truetype(fpath, size) if fpath else ImageFont.load_default()
            wrapped = _wrap(draw, tr, font, max_w)
            step = max(pitch * size / max(lh * 1.05, 1), size * 1.15) if len(ls) > 1 else size * 1.2
            step = min(step, pitch) if len(ls) > 1 and len(wrapped) <= len(ls) else size * 1.18
            fits_w = all(draw.textlength(w_, font=font) <= max_w + 1 for w_ in wrapped)
            fits_h = len(wrapped) * step <= max((y1 - y0) + lh * 0.45, lh * 1.3)
            if (fits_w and fits_h) or size <= 8:
                break
            size -= 1
        asc = font.getbbox('Ag')
        y = y0 - asc[1] + max(0, (lh - (asc[3] - asc[1])) / 2) if len(wrapped) == 1 else y0 - asc[1] * 0.5
        for w_ in wrapped:
            wl = draw.textlength(w_, font=font)
            x = x0 + ((x1 - x0) - wl) / 2 if centered else x0
            draw.text((x, y), w_, fill=fg, font=font)
            y += step
    return len(plans)


def do_image(src, dst):
    from PIL import Image
    img = Image.open(src)
    fmt = (img.format or 'PNG').upper()
    work = img.convert('RGB')
    buf = io.BytesIO(); work.save(buf, 'PNG')
    out('INFO', 'Leyendo el texto de la imagen (OCR)...')
    blocks = group_lines(read_lines(buf.getvalue(), work.width, work.height))
    if not blocks:
        raise RuntimeError('No encontre texto legible en la imagen')
    out('INFO', '%d bloques de texto' % len(blocks))
    tr = translate_all([b['text'] for b in blocks])
    n = paint_translation(work, blocks, tr)
    ext = os.path.splitext(dst)[1].lower()
    if ext in ('.jpg', '.jpeg'):
        work.save(dst, 'JPEG', quality=95)
    elif ext == '.webp':
        work.save(dst, 'WEBP', quality=95)
    elif ext == '.bmp':
        work.save(dst, 'BMP')
    else:
        work.save(dst, 'PNG')
    return n


# ----------------------------------------------------------------------------
#  PDF
# ----------------------------------------------------------------------------
def _esc(s):
    return s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def do_pdf(src, dst):
    import fitz
    doc = fitz.open(src)
    if doc.needs_pass:
        raise RuntimeError('El PDF tiene contrasena; quitasela primero')
    jobs = []                                           # (pagina, tipo, datos)
    for pno in range(len(doc)):
        page = doc[pno]
        d = page.get_text('dict', flags=fitz.TEXTFLAGS_DICT & ~fitz.TEXT_PRESERVE_IMAGES)
        found = False
        for blk in d.get('blocks', []):
            if blk.get('type') != 0:
                continue
            spans = [s for l in blk['lines'] for s in l['spans'] if s['text'].strip()]
            if not spans:
                continue
            parts = []
            for l in blk['lines']:
                t = ''.join(s['text'] for s in l['spans']).strip()
                if not t:
                    continue
                if parts and parts[-1].endswith('-') and len(parts[-1]) > 2 and t[:1].islower():
                    parts[-1] = parts[-1][:-1] + t
                else:
                    parts.append(t)
            text = ' '.join(parts)
            if not text.strip():
                continue
            big = max(spans, key=lambda s: len(s['text']))
            lrects = [fitz.Rect(l['bbox']) for l in blk['lines'] if ''.join(s['text'] for s in l['spans']).strip()]
            rect = fitz.Rect(blk['bbox'])
            cx = (rect.x0 + rect.x1) / 2
            centered = len(lrects) > 1 and max(abs(r.x0 - rect.x0) for r in lrects) > big['size'] * 0.8 and \
                max(abs((r.x0 + r.x1) / 2 - cx) for r in lrects) < big['size']
            jobs.append((pno, 'text', dict(text=text, rect=rect, lrects=lrects, size=big['size'], color=big['color'],
                                           bold=bool(big['flags'] & 16), italic=bool(big['flags'] & 2),
                                           serif=bool(big['flags'] & 4), mono=bool(big['flags'] & 8), centered=centered)))
            found = True
        if not found and page.get_images():             # pagina escaneada -> OCR
            zoom = 2.0
            pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
            try:
                from PIL import Image
                import numpy as np
                pil = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
                arr = np.array(pil)
                for b in group_lines(read_lines(pix.tobytes('png'), pix.width, pix.height)):
                    cols = [_colors(arr, l[:4]) for l in b['lines']]
                    x0, y0, x1, y1 = [v / zoom for v in b['box']]
                    hs = sorted((l[3] - l[1]) / zoom for l in b['lines'])
                    jobs.append((pno, 'ocr', dict(text=b['text'], rect=fitz.Rect(x0, y0, x1, y1),
                                                  lrects=[fitz.Rect(*[v / zoom for v in l[:4]]) for l in b['lines']],
                                                  cols=cols, size=hs[len(hs) // 2] * 0.92)))
            except Exception as e:
                out('INFO', 'OCR pag %d: %s' % (pno + 1, str(e)[:80]))
    if not jobs:
        raise RuntimeError('No encontre texto en el PDF')
    out('INFO', '%d bloques de texto en %d paginas' % (len(jobs), len(doc)))
    tr = translate_all([j[2]['text'] for j in jobs])
    by_page = {}
    for (pno, kind, info), t in zip(jobs, tr):
        if t.strip() != info['text'].strip():
            by_page.setdefault(pno, []).append((kind, info, t))
    for pno, items in by_page.items():
        page = doc[pno]
        for kind, info, t in items:                      # 1) quitar/tapar el texto original
            if kind == 'text':
                for r in info['lrects']:
                    page.add_redact_annot(r + (0, 0.6, 0, -0.6), fill=False)
        if any(k == 'text' for k, _, _ in items):
            page.apply_redactions(images=fitz.PDF_REDACT_IMAGE_NONE, graphics=fitz.PDF_REDACT_LINE_ART_NONE)
        for kind, info, t in items:
            if kind == 'ocr':
                for r, (bg, fg) in zip(info['lrects'], info['cols']):
                    page.draw_rect(r + (-1, -1, 1, 1), color=None, fill=[c / 255 for c in bg], overlay=True)
        for kind, info, t in items:                      # 2) escribir la traduccion en el mismo sitio
            if kind == 'text':
                c = info['color']
                color = '#%06x' % c
                fam = 'monospace' if info['mono'] else ('serif' if info['serif'] else 'sans-serif')
            else:
                color = '#%02x%02x%02x' % info['cols'][0][1]
                fam = 'sans-serif'
            css = ('* {font-family: %s; font-size: %.2fpt; color: %s; line-height: 1.12; margin: 0; padding: 0;%s%s%s}'
                   % (fam, info['size'], color,
                      ' font-weight: bold;' if info.get('bold') else '',
                      ' font-style: italic;' if info.get('italic') else '',
                      ' text-align: center;' if info.get('centered') else ''))
            r = fitz.Rect(info['rect'])
            r.y0 -= 1; r.y1 += max(2, info['size'] * 0.35)
            if len(info['lrects']) == 1:                 # una linea: deja crecer a la derecha hasta el margen
                r.x1 = min(page.rect.x1 - 12, max(r.x1, r.x0 + (r.x1 - r.x0) * 1.35))
            r.x1 += 1.5
            try:
                page.insert_htmlbox(r, '<p>' + _esc(t) + '</p>', css=css, scale_low=0)
            except Exception as e:
                out('INFO', 'pag %d: %s' % (pno + 1, str(e)[:80]))
    try: doc.subset_fonts()
    except Exception: pass
    doc.save(dst, garbage=3, deflate=True)
    doc.close()
    return len(jobs)


# ----------------------------------------------------------------------------
#  Texto plano / subtitulos
# ----------------------------------------------------------------------------
def do_text(src, dst):
    raw = open(src, 'rb').read()
    enc = 'utf-8'
    for e in ('utf-8-sig', 'utf-8', 'cp1252'):
        try:
            raw.decode(e); enc = e; break
        except Exception:
            continue
    lines = raw.decode(enc).split('\n')
    skip = re.compile(r'^\s*(\d+|\d{1,2}:\d{2}[:.,\d]*\s*-->.*|WEBVTT.*|NOTE.*|```.*|[-=*_#>\s|:]+)\s*$')
    idx = [i for i, l in enumerate(lines) if l.strip() and not skip.match(l)]
    srcs = []
    for i in idx:
        m = re.match(r'^(\s*(?:[#>]+\s+|[-*+]\s+|\d+[.)]\s+)?)(.*?)(\r?)$', lines[i])
        srcs.append((i, m.group(1), m.group(2), m.group(3)))
    tr = translate_all([s[2] for s in srcs])
    for (i, pre, _, cr), t in zip(srcs, tr):
        lines[i] = pre + t + cr
    with open(dst, 'wb') as f:
        f.write('\n'.join(lines).encode('utf-8-sig' if enc == 'utf-8-sig' else 'utf-8'))
    return len(srcs)


IMG = ('.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tif', '.tiff', '.gif')
TXT = ('.txt', '.md', '.srt', '.vtt', '.log')


def main():
    global MODEL, TARGET
    if len(sys.argv) < 4:
        out('ERR', 'uso: translate_doc.py <entrada> <idioma> <salida> [modelo]'); return 2
    src, TARGET, dst = sys.argv[1], sys.argv[2], sys.argv[3]
    if len(sys.argv) > 4 and sys.argv[4]:
        MODEL = sys.argv[4]
    ext = os.path.splitext(src)[1].lower()
    try:
        if not os.path.isfile(src):
            raise RuntimeError('No existe el archivo')
        out('INFO', 'Traduciendo a ' + TARGET + ' con ' + MODEL)
        if ext in OOXML: n = do_ooxml(src, dst, ext)
        elif ext == '.pdf': n = do_pdf(src, dst)
        elif ext in IMG: n = do_image(src, dst)
        elif ext in TXT: n = do_text(src, dst)
        elif ext in ('.doc', '.xls', '.ppt'):
            raise RuntimeError('Formato antiguo (%s): abrelo y guardalo como %sx para traducirlo' % (ext, ext))
        else:
            raise RuntimeError('Formato no soportado: ' + ext)
        out('DONE', {'out': dst, 'segments': n})
        return 0
    except Exception as e:
        msg = str(e)
        if 'refused' in msg.lower() or '10061' in msg or 'urlopen' in msg.lower():
            msg = 'No pude conectar con Ollama (la IA local). Abrelo e intenta de nuevo.'
        out('ERR', msg[:300])
        return 1
    finally:
        unload_model()


if __name__ == '__main__':
    sys.exit(main())
