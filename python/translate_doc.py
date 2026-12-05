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
import sys, os, re, io, json, zipfile, urllib.request, time

try: sys.stdout.reconfigure(encoding='utf-8')
except Exception: pass

OLLAMA = 'http://127.0.0.1:11434'
MODEL = 'qwen2.5:7b'
TARGET = 'English'
# Lotes grandes = menos peticiones (la mayor parte del tiempo es generar texto; cada petición añade espera)
BATCH_ITEMS = int(os.environ.get('KITSU_TL_BATCH') or 32)
BATCH_CHARS = int(os.environ.get('KITSU_TL_CHARS') or 3200)
# Documentos largos: contexto de 4k → el modelo cabe entero en GPUs de 8 GB (medido: 59 tok/s frente a 38 con 8k)
LONG_CTX = int(os.environ.get('KITSU_TL_LONG_CTX') or 4096)
TL_CTX = 0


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
        'options': {'temperature': 0.1, 'num_ctx': TL_CTX or int(os.environ.get('KITSU_NUM_CTX') or 4096), 'num_predict': int(n_chars * 0.7) + 400},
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
    user = ('Translate these ' + str(n) + ' items into ' + TARGET + '. They are consecutive pieces of the SAME document or image '
            '(lines of a label, sign, menu or screen in reading order): use them as context so each line is translated coherently, '
            'but translate each item separately and keep its approximate length. Keep medicine names, doses, codes and numbers exactly. '
            'Return JSON {"t": [...]} with exactly ' + str(n) + ' strings, same order.\n\n' + json.dumps(items, ensure_ascii=False))
    try:
        arr = json.loads(_chat(user, schema, sum(len(x) for x in items))).get('t')
        if isinstance(arr, list) and len(arr) == n and all(isinstance(x, str) for x in arr):
            return [a if a.strip() else o for a, o in zip(arr, items)]
    except Exception:
        pass
    return [_one(x) for x in items]          # respaldo: uno por uno


_HAS_LETTER = re.compile(r'[^\W\d_]', re.UNICODE)
_cache = {}
_PROG = {}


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
    global TL_CTX
    if total > 150 and not TL_CTX:                     # Word/PowerPoint/Excel largos: también en modo rápido
        TL_CTX = LONG_CTX
        out('INFO', 'Documento largo: modo rápido (la IA entera en la GPU)')
    G = _PROG if _PROG.get('total') else None          # progreso global (PDF por partes)
    out('PROG', {'done': G['done'] if G else 0, 'total': G['total'] if G else total, 'label': label, 'eta': int((time.time() - G['t0']) / max(1, G['done']) * (G['total'] - G['done'])) if G and G['done'] else 0})
    i = 0
    t0 = time.time()
    while i < total:
        batch, chars = [], 0
        if re.search(r'<r\d+>', todo[i]):               # formato mixto: va solo
            batch = [todo[i]]; i += 1
        else:
            while i < total and len(batch) < BATCH_ITEMS and not re.search(r'<r\d+>', todo[i]) and (not batch or chars + len(todo[i]) <= BATCH_CHARS):
                batch.append(todo[i]); chars += len(todo[i]); i += 1
        for src, dst in zip(batch, _batch(batch)):
            _cache[src] = dst
        if G:
            G['done'] += len(batch)
            el = time.time() - G['t0']
            out('PROG', {'done': G['done'], 'total': G['total'], 'label': label, 'eta': int(el / max(1, G['done']) * (G['total'] - G['done'])), 'pages': G.get('pages', '')})
        else:
            el = time.time() - t0
            out('PROG', {'done': i, 'total': total, 'label': label, 'eta': int(el / max(1, i) * (total - i)) if i else 0})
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

_WORD = [dict(parts=r'^word/(document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$', p=W + 'p', r=W + 'r', t=W + 't', rpr=W + 'rPr'),
         dict(parts=r'^word/(charts/chart\d+|diagrams/data\d+|diagrams/drawing\d+)\.xml$', p=A + 'p', r=A + 'r', t=A + 't', rpr=A + 'rPr')]   # gráficos y SmartArt
_PPT = [dict(parts=r'^ppt/(slides/slide\d+|notesSlides/notesSlide\d+|charts/chart\d+|diagrams/data\d+|diagrams/drawing\d+)\.xml$', p=A + 'p', r=A + 'r', t=A + 't', rpr=A + 'rPr')]
_XL = [dict(parts=r'^xl/sharedStrings\.xml$', p=S + 'si', r=S + 'r', t=S + 't', rpr=S + 'rPr'),          # cadenas compartidas
       dict(parts=r'^xl/worksheets/sheet\d+\.xml$', p=S + 'is', r=S + 'r', t=S + 't', rpr=S + 'rPr'),    # texto en linea
       dict(parts=r'^xl/(drawings/drawing\d+|charts/chart\d+)\.xml$', p=A + 'p', r=A + 'r', t=A + 't', rpr=A + 'rPr'),      # cuadros de texto y títulos de gráficos
       dict(parts=r'^xl/(comments\d+|comments/comment\d+)\.xml$', p=S + 'text', r=S + 'r', t=S + 't', rpr=S + 'rPr')]      # comentarios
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
        if spec['p'] in (S + 'si', S + 'is', S + 'text'):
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
    # rótulos de categorías/series que muestran los gráficos (caché de texto del gráfico)
    C = '{http://schemas.openxmlformats.org/drawingml/2006/chart}'
    for n in [i.filename for i in zin.infolist() if re.search(r'/charts/chart\d+\.xml$', i.filename)]:
        root = trees.get(n)
        if root is None:
            root = etree.fromstring(zin.read(n))
        found = [Para([[v]]) for v in root.iter(C + 'v') if v.getparent() is not None and v.getparent().tag == C + 'pt'
                 and v.getparent().getparent() is not None and v.getparent().getparent().tag == C + 'strCache' and re.search(r'[^\W\d_]', v.text or '')]
        if found:
            trees[n] = root; paras += found
    # nombres de las hojas de Excel (y las fórmulas que los usan)
    sheet_nodes = []
    if ext in ('.xlsx', '.xlsm') and 'xl/workbook.xml' in zin.namelist():
        wb = etree.fromstring(zin.read('xl/workbook.xml'))
        sheet_nodes = [sh for sh in wb.iter(S + 'sheet') if re.search(r'[^\W\d_]', sh.get('name') or '')]
        if sheet_nodes:
            trees['xl/workbook.xml'] = wb
    names = list(trees)
    out('INFO', '%d bloques de texto en %d partes%s' % (len(paras), len(names), (' · %d hojas' % len(sheet_nodes)) if sheet_nodes else ''))
    tr = translate_all([p.source() for p in paras] + [sh.get('name') for sh in sheet_nodes])
    for p, t in zip(paras, tr):
        p.apply(t)
    renames = {}
    used = set()
    for sh, t in zip(sheet_nodes, tr[len(paras):]):
        old = sh.get('name'); new = re.sub(r'[\[\]:*?/\\]', ' ', re.sub(r'</?r\d*>', '', t)).strip()[:31] or old
        base, k = new, 2
        while new.lower() in used:
            new = (base[:28] + ' ' + str(k)); k += 1
        used.add(new.lower())
        if new != old:
            renames[old] = new; sh.set('name', new)

    def fix_refs(txt):
        for old, new in renames.items():
            q_new = "'" + new.replace("'", "''") + "'!"
            txt = txt.replace("'" + old.replace("'", "''") + "'!", q_new)
            if re.match(r'^[A-Za-z_][\w.]*$', old):
                txt = re.sub(r"(?<![\w'.])" + re.escape(old) + r'!', q_new.replace('\\', '\\\\'), txt)
        return txt
    if renames:
        out('INFO', 'Hojas renombradas: ' + ', '.join('%s → %s' % kv for kv in list(renames.items())[:6]))
        for n in list(trees) + [i.filename for i in zin.infolist() if re.match(r'^xl/(worksheets/sheet\d+|charts/chart\d+|pivotCache/pivotCacheDefinition\d+)\.xml$', i.filename)]:
            root = trees.get(n)
            if root is None:
                root = etree.fromstring(zin.read(n))
            hit = False
            for el in root.iter():
                if el.tag in (S + 'f', S + 'definedName', C + 'f') or el.tag.endswith('}worksheetSource'):
                    if el.text and '!' in el.text:
                        nt = fix_refs(el.text)
                        if nt != el.text: el.text = nt; hit = True
                    if el.get('sheet') in renames:
                        el.set('sheet', renames[el.get('sheet')]); hit = True
            if hit: trees[n] = root
    # imágenes dentro del documento con texto (capturas, rótulos, diagramas): se traducen en su sitio
    media = {}
    if os.environ.get('KITSU_TL_IMAGES', '1') != '0':
        imgs = [i for i in zin.infolist() if re.match(r'^(word|ppt|xl)/media/[^/]+\.(png|jpe?g)$', i.filename, re.I) and i.file_size >= 20000]
        for k, item in enumerate(imgs[:40]):
            try:
                import tempfile
                from PIL import Image
                d = tempfile.mkdtemp(prefix='kitsu-tl-')
                ext_i = os.path.splitext(item.filename)[1].lower()
                a, b = os.path.join(d, 'in' + ext_i), os.path.join(d, 'out' + ext_i)
                open(a, 'wb').write(zin.read(item.filename))
                with Image.open(a) as im:
                    if im.width < 160 or im.height < 60:
                        continue
                out('INFO', 'Imagen %d/%d del documento: buscando texto…' % (k + 1, len(imgs[:40])))
                do_image(a, b)
                media[item.filename] = open(b, 'rb').read()
            except Exception as e:
                if 'No encontre texto' not in str(e):
                    out('INFO', 'imagen %s sin traducir: %s' % (os.path.basename(item.filename), str(e)[:80]))
    with zipfile.ZipFile(dst, 'w') as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename in trees:
                data = etree.tostring(trees[item.filename], xml_declaration=True, encoding='UTF-8', standalone=True)
            elif item.filename in media:
                data = media[item.filename]
            zout.writestr(item, data, compress_type=item.compress_type)
    zin.close()
    return len(paras) + len(sheet_nodes) + len(media)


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


def merge_same_line(lines):
    """Une los trozos que el OCR separa en un mismo renglón (fotos con perspectiva o espacios grandes)."""
    rows = []
    for l in sorted(lines, key=lambda l: (l[1] + l[3]) / 2):
        h = l[3] - l[1]; cy = (l[1] + l[3]) / 2
        for r in rows:
            rh = sum(x[3] - x[1] for x in r) / len(r); rcy = sum((x[1] + x[3]) / 2 for x in r) / len(r)
            if abs(cy - rcy) < 0.45 * max(h, rh) and 0.6 <= h / max(rh, 1) <= 1.65:
                r.append(l); break
        else:
            rows.append([l])
    out = []
    for r in rows:
        r.sort(key=lambda l: l[0])
        cur = list(r[0])
        for l in r[1:]:
            h = max(l[3] - l[1], cur[3] - cur[1])
            if l[0] - cur[2] <= 3.2 * h:
                cur = [cur[0], min(cur[1], l[1]), max(cur[2], l[2]), max(cur[3], l[3]), (cur[4] + ' ' + l[4]).strip()]
            else:
                out.append(tuple(cur)); cur = list(l)
        out.append(tuple(cur))
    return out


def _is_photo(png_bytes):
    """Foto real (muchos colores, luz y textura) frente a captura de pantalla o documento (pocos colores planos)."""
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(png_bytes)).convert('RGB'); im.thumbnail((240, 240))
        px = list(im.getdata()); q = set((r >> 3, g >> 3, b >> 3) for r, g, b in px)
        return len(q) / max(1, len(px)) > 0.045      # foto ≈ 0.08 · captura de pantalla ≈ 0.016
    except Exception:
        return False


def _windows_lines(png_bytes, w, h):
    scale = 1.0; data = png_bytes
    if max(w, h) < 2000:
        from PIL import Image
        scale = 2.0 if max(w, h) < 1400 else 1.5
        im = Image.open(io.BytesIO(png_bytes)).convert('RGB').resize((int(w * scale), int(h * scale)), Image.LANCZOS)
        b = io.BytesIO(); im.save(b, 'PNG'); data = b.getvalue()
    lines = ocr_lines(data)
    return merge_same_line([(l[0] / scale, l[1] / scale, l[2] / scale, l[3] / scale, l[4]) for l in lines])


def align_with_ocr(vlm, ocr):
    """Cada línea del modelo de visión toma la altura/posición vertical exacta de la línea de Windows que dice lo mismo;
    las que no coinciden se corrigen con el desplazamiento medio observado."""
    import difflib
    if not ocr:
        return vlm
    norm = lambda t: re.sub(r'[^a-z0-9]', '', t.lower())
    pairs = []
    for vi, v in enumerate(vlm):
        vh = max(4, v[3] - v[1]); a = norm(v[4])
        for oi, o in enumerate(ocr):
            dy = ((o[1] + o[3]) / 2) - ((v[1] + v[3]) / 2)
            if abs(dy) > 1.3 * vh:
                continue
            bb = norm(o[4])
            if not a or not bb:
                continue
            sc = difflib.SequenceMatcher(None, a, bb).ratio()
            if bb in a or a in bb:
                sc = max(sc, 0.5 + 0.5 * min(len(a), len(bb)) / max(len(a), len(bb)))
            if sc >= 0.45:
                pairs.append((sc - 0.45 * abs(dy) / vh, vi, oi, dy))
    pairs.sort(reverse=True)
    match, usedo = {}, set()
    for score, vi, oi, dy in pairs:                   # emparejado uno a uno, de la mejor pareja a la peor
        if vi in match or oi in usedo:
            continue
        match[vi] = (oi, dy); usedo.add(oi)
    shifts = [m[1] for m in match.values()]
    out_l = []
    for vi, v in enumerate(vlm):
        if vi in match:
            o = ocr[match[vi][0]]
            out_l.append((min(v[0], o[0]), o[1], max(v[2], o[2]), o[3], v[4], True))
        else:
            out_l.append((v[0], v[1], v[2], v[3], v[4], False))
    if not shifts:
        return vlm
    shifts.sort(); dy = shifts[len(shifts) // 2]
    res = [(l[0], l[1], l[2], l[3], l[4]) if l[5] else (l[0], l[1] + dy, l[2], l[3] + dy, l[4]) for l in out_l]
    out('INFO', 'Posiciones afinadas con el OCR de Windows (%d de %d líneas, desplazamiento %+.0f px)' % (len(shifts), len(vlm), dy))
    return res


def read_lines(png_bytes, w, h, allow_vlm=True):
    """Fotos → modelo de visión (lee bien texto curvo, con perspectiva o poca luz).
    Capturas y documentos → OCR de Windows (rápido y exacto; amplía la imagen si la letra es pequeña). Cada uno respalda al otro."""
    if allow_vlm and os.environ.get('KITSU_VISION_MODEL') and _is_photo(png_bytes):
        try:
            out('INFO', 'Es una foto: leo el texto con el modelo de visión (más preciso en fotos)...')
            v = vlm_lines(png_bytes, w, h)
            if v:
                try:
                    return align_with_ocr(v, _windows_lines(png_bytes, w, h))   # texto del modelo + posición exacta de Windows
                except Exception as e:
                    out('INFO', 'sin alinear con el OCR de Windows: %s' % str(e)[:60])
                    return v
        except Exception as e:
            out('INFO', 'El modelo de visión no pudo (%s); uso el OCR de Windows' % str(e)[:60])
    try:
        scale = 1.0
        data = png_bytes
        if max(w, h) < 2000:                          # la letra pequeña se lee mucho mejor ampliada
            from PIL import Image
            scale = 2.0 if max(w, h) < 1400 else 1.5
            im = Image.open(io.BytesIO(png_bytes)).convert('RGB')
            im = im.resize((int(w * scale), int(h * scale)), Image.LANCZOS)
            b = io.BytesIO(); im.save(b, 'PNG'); data = b.getvalue()
        lines = ocr_lines(data)
        if scale != 1.0:
            lines = [(l[0] / scale, l[1] / scale, l[2] / scale, l[3] / scale, l[4]) for l in lines]
        lines = merge_same_line(lines)
        if lines:
            return lines
        if allow_vlm: out('INFO', 'El OCR de Windows no vio texto; lo leo con el modelo de visión...')
    except Exception as e:
        out('INFO', 'OCR de Windows no disponible (%s); lo leo con el modelo de visión...' % str(e)[:60])
    if not allow_vlm:
        return []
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


def _boxblur(a, r):
    """Desenfoque de caja rápido (imagen integral). a: HxW o HxWxC float."""
    import numpy as np
    r = int(max(1, r))
    pad = [(r + 1, r), (r + 1, r)] + ([(0, 0)] if a.ndim == 3 else [])
    c = np.pad(a, pad, mode='edge').cumsum(0).cumsum(1)
    H, W = a.shape[:2]
    k = 2 * r + 1
    return (c[k:k + H, k:k + W] - c[:H, k:k + W] - c[k:k + H, :W] + c[:H, :W]) / float(k * k)


def _inpaint(arr, mask):
    """Rellena los píxeles de 'mask' con el fondo que los rodea (conserva sombras, degradados y textura suave)."""
    import numpy as np
    out = arr.astype('float32').copy()
    keep = (~mask).astype('float32')
    todo = mask.copy()
    for r in (2, 4, 8, 16, 32, 64):
        if not todo.any():
            break
        num = _boxblur(out * keep[..., None], r)
        den = _boxblur(keep, r)
        ok = todo & (den > 0.08)
        fill = num / np.maximum(den, 1e-6)[..., None]
        out[ok] = fill[ok]
        keep[ok] = 1.0; todo &= ~ok
    # suaviza un poco solo dentro de la zona borrada para que no se note el parche
    soft = _boxblur(out, 1)
    out[mask] = soft[mask]
    return out


def _otsu(vals):
    import numpy as np
    hist, _ = np.histogram(vals, bins=64, range=(0, 256))
    tot = vals.size; sum_all = (hist * np.arange(64)).sum(); wb = 0; sb = 0; best = (0, 32)
    for t in range(64):
        wb += hist[t]
        if wb == 0 or wb == tot:
            continue
        sb += t * hist[t]; mb = sb / wb; mf = (sum_all - sb) / (tot - wb)
        v = wb * (tot - wb) * (mb - mf) ** 2
        if v > best[0]:
            best = (v, t)
    return (best[1] + 0.5) * 4


def _line_info(arr, box):
    """Letra y fondo por contraste dentro de la propia caja (Otsu); caja ajustada a la tinta real; máscara para borrar."""
    import numpy as np
    H, Wd = arr.shape[:2]
    x0, y0, x1, y1 = [int(round(v)) for v in box]
    x0, y0, x1, y1 = max(0, x0), max(0, y0), min(Wd, x1), min(H, y1)
    if x1 - x0 < 3 or y1 - y0 < 3:
        return None
    inner = arr[y0:y1, x0:x1, :3].astype('float32')
    lum = inner @ np.array([0.299, 0.587, 0.114], dtype='float32')
    thr = _otsu(lum)
    dark = lum < thr
    ink_dark = dark.mean() < 0.5                                # la letra es el tono minoritario
    ink = dark if ink_dark else ~dark
    if ink.mean() < 0.01:
        return None
    il = lum[ink]; cut = np.percentile(il, 25) if ink_dark else np.percentile(il, 75)
    core = inner[ink][(il <= cut) if ink_dark else (il >= cut)]      # el núcleo de la letra, sin el antialias
    fg = np.median(core if len(core) else inner[ink], axis=0); bg = np.median(inner[~ink], axis=0)
    if abs(float(fg @ [0.299, 0.587, 0.114]) - float(bg @ [0.299, 0.587, 0.114])) < 28:
        return None                                              # sin contraste: no es texto legible
    # Caja ajustada: filas y columnas con tinta de verdad
    rows = np.where(ink.mean(1) > 0.04)[0]; cols = np.where(ink.mean(0) > 0.02)[0]
    if len(rows) and len(cols):
        tight = (x0 + int(cols[0]), y0 + int(rows[0]), x0 + int(cols[-1]) + 1, y0 + int(rows[-1]) + 1)
    else:
        tight = (x0, y0, x1, y1)
    h = max(4, tight[3] - tight[1]); pad = max(3, int(h * 0.45))
    X0, Y0, X1, Y1 = max(0, tight[0] - pad), max(0, tight[1] - pad), min(Wd, tight[2] + pad), min(H, tight[3] + pad)
    reg = arr[Y0:Y1, X0:X1, :3].astype('float32')
    rl = reg @ np.array([0.299, 0.587, 0.114], dtype='float32')
    m = (rl < thr) if ink_dark else (rl >= thr)
    m &= np.abs(reg - bg).sum(axis=2) > 40
    ratio = float(ink[rows[0]:rows[-1] + 1].mean()) if len(rows) else 0
    return {'rect': (X0, Y0, X1, Y1), 'ink': m, 'bg': tuple(int(v) for v in bg), 'fg': tuple(int(v) for v in fg), 'bold': ratio > 0.31, 'tight': tight}


def _font_for(bold, size):
    from PIL import ImageFont
    base = _font_path()
    if not base:
        return ImageFont.load_default()
    if bold:
        b = re.sub(r'segoeui\.ttf$', 'segoeuib.ttf', base, flags=re.I)
        b = re.sub(r'arial\.ttf$', 'arialbd.ttf', b, flags=re.I)
        if os.path.exists(b):
            base = b
    try:
        return ImageFont.truetype(base, max(6, int(size)))
    except Exception:
        return ImageFont.truetype(_font_path(), max(6, int(size)))


def _draw_fitted(img, text, box, fg, bold, max_right, src=''):
    """Escribe 'text' ocupando la altura de la línea original; si es más largo, lo estrecha (hasta 60 %) antes de encoger."""
    from PIL import Image, ImageDraw
    x0, y0, x1, y1 = box
    h = max(6, y1 - y0); bw = max(8, x1 - x0)
    room = max(bw, min(max_right - x0, bw * 1.15))
    size = h * 1.08
    import unicodedata
    plain = ''.join(c for c in unicodedata.normalize('NFD', text) if unicodedata.category(c) != 'Mn')   # los acentos no cuentan para la altura
    # Tamaño calculado con la MISMA referencia que el texto original: mayúsculas (H) y, si las tenía, letras que bajan (g)
    sp = ''.join(c for c in unicodedata.normalize('NFD', src or text) if unicodedata.category(c) != 'Mn')
    ref = ('H' if any(c.isupper() or c.isdigit() for c in sp) else 'x') + ('g' if re.search(r'[gjpqy]', sp) else '')
    for _ in range(40):
        font = _font_for(bold, size)
        rl_, rt_, rr_, rb_ = font.getbbox(ref)
        if rb_ - rt_ <= h * 1.0 or size <= 7:
            break
        size *= 0.97
    pl, pt, pr, pb = font.getbbox(plain)
    pt = min(pt, rt_)
    l, t, r, bt = font.getbbox(text)
    tw, th = r - l, bt - t
    scale = min(1.0, room / max(tw, 1))
    while scale < 0.6 and size > 7:                   # demasiado largo incluso estrechado: entonces sí, más pequeño
        size *= 0.92; font = _font_for(bold, size)
        l, t, r, bt = font.getbbox(text); tw, th = r - l, bt - t
        scale = min(1.0, room / max(tw, 1))
    layer = Image.new('RGBA', (tw + 4, th + 4), (0, 0, 0, 0))
    ImageDraw.Draw(layer).text((2 - l, 2 - t), text, font=font, fill=tuple(fg) + (255,))
    if scale < 0.999:
        layer = layer.resize((max(1, int((tw + 4) * scale)), th + 4), Image.LANCZOS)
    oy = int(round(y0 - (rt_ - t) - 2))   # alinea la parte alta de las letras con la línea original
    img.paste(layer, (int(round(x0)) - 2, oy), layer)


def _match_case(src, tr):
    letters = [c for c in src if c.isalpha()]
    if letters and sum(c.isupper() for c in letters) / len(letters) > 0.8:
        return tr.upper()
    return tr


def snap_lines(arr, lines):
    """Recoloca cada caja (sobre todo las del modelo de visión, algo imprecisas) en el renglón de tinta real más cercano."""
    import numpy as np
    H, Wd = arr.shape[:2]
    lum_all = arr[..., :3].astype('float32') @ np.array([0.299, 0.587, 0.114], dtype='float32')
    out = []
    for l in lines:
        x0, y0, x1, y1, t = l
        h = max(6.0, y1 - y0)
        X0, X1 = max(0, int(x0)), min(Wd, int(x1))
        W0, W1 = max(0, int(y0 - 0.5 * h)), min(H, int(y1 + 0.5 * h))
        if X1 - X0 < 4 or W1 - W0 < 6:
            out.append(l); continue
        win = lum_all[W0:W1, X0:X1]
        thr = _otsu(win)
        dark = win < thr
        ink = dark if dark.mean() < 0.5 else ~dark
        prof = ink.mean(1)
        on = prof > max(0.06, float(prof.max()) * 0.25)
        bands, start = [], None
        for i, v in enumerate(list(on) + [False]):
            if v and start is None:
                start = i
            elif not v and start is not None:
                if i - start >= max(3, h * 0.3):
                    bands.append((start, i))
                start = None
        if not bands:
            out.append(l); continue
        cy = (y0 + y1) / 2 - W0
        oy0, oy1 = y0 - W0, y1 - W0
        def overlap(b):
            return max(0.0, min(b[1], oy1) - max(b[0], oy0)) / max(1.0, b[1] - b[0])
        cands = [b for b in bands if overlap(b) >= 0.4 and 0.45 * h <= (b[1] - b[0]) <= 1.4 * h]
        if not cands:
            out.append(l); continue
        bs = max(cands, key=lambda b: overlap(b) - abs((b[0] + b[1]) / 2 - cy) / h)
        if abs((bs[0] + bs[1]) / 2 - cy) > h * 0.5:
            out.append(l); continue
        out.append((x0, W0 + bs[0], x1, W0 + bs[1], t))
    return out


def paint_translation(img, blocks, translations):
    """Borra solo las letras originales (rellenando con el fondo real) y escribe la traducción con la misma altura, grosor y color."""
    import numpy as np
    from PIL import Image, ImageDraw
    arr = np.array(img.convert('RGB'))
    Wd, H = img.size
    plans = []
    mask = np.zeros(arr.shape[:2], dtype=bool)
    protect = np.zeros(arr.shape[:2], dtype=bool)
    for b, tr in zip(blocks, translations):           # las líneas que no cambian no se pueden manchar
        if not tr.strip() or tr.strip() == b['text'].strip():
            for l in b['lines']:
                x0, y0, x1, y1 = [int(round(v)) for v in l[:4]]
                protect[max(0, y0):max(0, y1), max(0, x0):max(0, x1)] = True
    for b, tr in zip(blocks, translations):
        if not tr.strip() or tr.strip() == b['text'].strip():
            continue                                  # no cambió: no se toca la imagen
        infos = [_line_info(arr, l[:4]) for l in b['lines']]
        for info in infos:
            if not info:
                continue
            X0, Y0, X1, Y1 = info['rect']
            m = info['ink']
            grow = _boxblur(m.astype('float32'), max(2, int((Y1 - Y0) * 0.06))) > 0.015      # dilata la tinta (bordes suavizados)
            mask[Y0:Y1, X0:X1] |= grow
        plans.append((b, _match_case(b['text'], tr.strip()), infos))
    if not plans:
        return 0
    mask &= ~protect
    clean = _inpaint(arr.astype('float32'), mask)                # 1) borrar el texto original
    img.paste(Image.fromarray(np.clip(clean, 0, 255).astype('uint8')))
    draw = ImageDraw.Draw(img)
    for b, tr, infos in plans:                                   # 2) escribir la traducción
        ls = b['lines']
        good = [i for i in infos if i]
        fg = good[0]['fg'] if good else (0, 0, 0)
        bold = sum(1 for i in good if i['bold']) > len(good) / 2
        right_limit = Wd - 4
        if len(ls) == 1:
            _draw_fitted(img, tr, (good[0]['tight'] if good else ls[0][:4]), fg, bold, right_limit, b['text'])
            continue
        # Párrafo: reparte el texto traducido en las mismas líneas (igual número y posición)
        words = tr.split()
        widths = [max(1, l[2] - l[0]) for l in ls]
        total = float(sum(widths)); out_lines, i = [], 0
        for k, w in enumerate(widths):
            n = len(words) - i if k == len(widths) - 1 else int(round(len(words) * w / total))
            out_lines.append(' '.join(words[i:i + max(0, n)])); i += max(0, n)
        for l, t, inf in zip(ls, out_lines, infos):
            if t.strip():
                _draw_fitted(img, t, (inf['tight'] if inf else l[:4]), fg, bold, right_limit, l[4])
    return len(plans)


def _label_like(lines):
    """Fotos de etiquetas, carteles, menús, interfaces: líneas cortas → mejor traducir línea por línea."""
    if not lines:
        return False
    words = [len(l[4].split()) for l in lines]
    return sum(words) / len(words) <= 6


def do_image(src, dst):
    from PIL import Image
    img = Image.open(src)
    fmt = (img.format or 'PNG').upper()
    work = img.convert('RGB')
    buf = io.BytesIO(); work.save(buf, 'PNG')
    out('INFO', 'Leyendo el texto de la imagen (OCR)...')
    lines = read_lines(buf.getvalue(), work.width, work.height)
    try:
        import numpy as np
        lines = snap_lines(np.array(work), lines)
    except Exception as e:
        out('INFO', 'ajuste fino omitido: %s' % str(e)[:60])
    if _label_like(lines):
        out('INFO', 'Etiqueta o cartel: traduzco línea por línea para que cada texto quede en su sitio')
        blocks = [{'lines': [l], 'text': l[4], 'box': tuple(l[:4])} for l in sorted(lines, key=lambda l: (round(l[1] / 8), l[0]))]
    else:
        blocks = group_lines(lines)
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


def _paint_pdf_pages(doc, by_page):
    import fitz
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


def _save_pdf(doc, dst, final=False):
    tmp = dst + '.kitsu-tmp.pdf'
    if final:
        try: doc.subset_fonts()
        except Exception: pass
    doc.save(tmp, garbage=3 if final else 1, deflate=True)
    try:
        os.replace(tmp, dst)
        return True
    except Exception:                                   # el lector tiene el archivo abierto: se reintenta en el siguiente trozo
        try: os.remove(tmp)
        except Exception: pass
        return False


def do_pdf(src, dst):
    import fitz
    doc = fitz.open(src)
    if doc.needs_pass:
        raise RuntimeError('El PDF tiene contrasena; quitasela primero')
    jobs = []                                           # (pagina, tipo, datos)
    text_pages = sum(1 for pg in doc if pg.get_text('text').strip())
    allow_vlm = text_pages < len(doc) * 0.3            # visión solo si el PDF es casi todo escaneado (no en ilustraciones de libros)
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
                for b in group_lines(read_lines(pix.tobytes('png'), pix.width, pix.height, allow_vlm=allow_vlm)):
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
    n = len(doc)
    out('INFO', '%d bloques de texto en %d paginas' % (len(jobs), n))
    # Por partes: traduce un trozo de páginas, lo pinta y guarda el PDF → puedes ir leyendo mientras sigue
    chunk = 8 if n <= 40 else 15
    uniq = set(j[2]['text'].strip() for j in jobs if _HAS_LETTER.search(j[2]['text']))
    global TL_CTX
    if len(uniq) > 150:                                 # documento largo: compensa recargar el modelo una vez en modo rápido
        TL_CTX = LONG_CTX
        out('INFO', 'Documento largo: modo rápido (la IA entera en la GPU)')
    _PROG.update({'done': 0, 'total': len(uniq), 't0': time.time()})
    for start in range(0, n, chunk):
        end = min(n, start + chunk)
        part = [j for j in jobs if start <= j[0] < end]
        if not part:
            continue
        _PROG['pages'] = '%d-%d' % (start + 1, end)
        tr = translate_all([j[2]['text'] for j in part], 'Páginas %d-%d de %d' % (start + 1, end, n))
        by_page = {}
        for (pno, kind, info), t in zip(part, tr):
            if t.strip() != info['text'].strip():
                by_page.setdefault(pno, []).append((kind, info, t))
        _paint_pdf_pages(doc, by_page)
        if end < n and _save_pdf(doc, dst):
            out('PART', {'pages': end, 'total': n, 'out': dst})
    _PROG.clear()
    _save_pdf(doc, dst, final=True)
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
    fence, code = False, set()
    for i, l in enumerate(lines):          # bloques de código de Markdown: no se traducen
        if re.match(r'^\s*(```|~~~)', l): fence = not fence; code.add(i)
        elif fence or re.match(r'^(    |\t)\S', l) and src.lower().endswith(('.md', '.markdown')): code.add(i)
    idx = [i for i, l in enumerate(lines) if l.strip() and not skip.match(l) and i not in code]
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


# ----------------------------------------------------------------------------
#  HTML / EPUB / OpenDocument (ODT, ODS, ODP): contenido mixto (texto + etiquetas en línea)
#  Cada bloque se traduce entero (contexto), conservando negritas/enlaces/estilos con <rN>.
# ----------------------------------------------------------------------------
class Slot:
    __slots__ = ('el', 'attr')
    def __init__(self, el, attr): self.el, self.attr = el, attr
    def get(self): return (self.el.text if self.attr == 'text' else self.el.tail) or ''
    def set(self, v):
        if self.attr == 'text': self.el.text = v
        else: self.el.tail = v


class MixedPara(Para):
    """Como Para, pero los 'nodos' son huecos de texto (elem.text / elem.tail) de XML/HTML con contenido mixto."""
    def __init__(self, groups):
        self.groups = groups
        self.texts = [''.join(sl.get() for sl in g) for g in groups]

    def apply(self, translated):
        live = [i for i, tx in enumerate(self.texts) if tx.strip()]
        parts = None
        if len(live) > 1 and tags_ok(self.source(), translated):
            parts = {}
            for m in _TAG.finditer(translated):
                k = int(m.group(1)) - 1
                parts[k] = parts.get(k, '') + m.group(2)
        if parts is None:
            plain = re.sub(r'</?r\d*>?', '', translated)
            first = max(live, key=lambda i: len(self.texts[i])) if live else 0
            parts = dict((i, '') for i in range(len(self.groups)))
            parts[first] = plain
        for i, g in enumerate(self.groups):
            if i not in parts or not g:
                continue
            orig = self.texts[i]
            lead = orig[:len(orig) - len(orig.lstrip())]; tail = orig[len(orig.rstrip()):]   # conserva espacios entre etiquetas
            g[0].set(lead + parts[i].strip() + tail if parts[i].strip() else parts[i])
            for extra in g[1:]:
                extra.set('')


def _local(tag):
    return tag.split('}')[-1].lower() if isinstance(tag, str) else ''


def _mixed_blocks(root, is_block, skip, inline_key):
    """Recorre el árbol: cada elemento-bloque sin bloques dentro (o con texto propio) es un párrafo."""
    paras = []

    def collect(blk):
        slots = []   # (clave de formato, Slot)

        def walk(el, key):
            if el.text:
                slots.append((key, Slot(el, 'text')))
            for ch in el:
                if not isinstance(ch.tag, str):     # comentario / instrucción
                    if ch.tail: slots.append((key, Slot(ch, 'tail')))
                    continue
                lt = _local(ch.tag)
                if lt in skip:
                    pass
                elif is_block(ch):
                    collect(ch)                     # bloque anidado: párrafo aparte
                else:
                    walk(ch, inline_key(ch))
                if ch.tail:
                    slots.append((key, Slot(ch, 'tail')))
        walk(blk, '')
        groups, last = [], None
        for key, sl in slots:
            if groups and key == last: groups[-1].append(sl)
            else: groups.append([sl]); last = key
        mp = MixedPara(groups)
        if re.search(r'[^\W\d_]', ''.join(mp.texts)):
            paras.append(mp)

    def visit(el):
        for ch in el:
            if not isinstance(ch.tag, str) or _local(ch.tag) in skip:
                continue
            if is_block(ch):
                collect(ch)
            else:
                visit(ch)
    visit(root)
    return paras


_HTML_BLOCK = set('p h1 h2 h3 h4 h5 h6 li dt dd td th caption figcaption blockquote pre title button label legend summary option div section article aside header footer nav main address'.split())
_HTML_SKIP = set('script style code kbd samp var svg math noscript template'.split())


class AttrPara(Para):
    def __init__(self, el, attr):
        self.el, self.attr = el, attr
        self.groups = [[None]]; self.texts = [el.get(attr) or '']
    def source(self): return self.texts[0]
    def apply(self, translated): self.el.set(self.attr, re.sub(r'</?r\d*>', '', translated).strip())


def _html_paras(root):
    def is_block(el):
        lt = _local(el.tag)
        if lt == 'div' or lt in ('section', 'article', 'aside', 'header', 'footer', 'nav', 'main'):
            # un div solo cuenta como bloque si tiene texto propio (si no, se baja a sus hijos)
            return bool((el.text or '').strip()) or any((c.tail or '').strip() for c in el)
        return lt in _HTML_BLOCK
    paras = _mixed_blocks(root, is_block, _HTML_SKIP, lambda ch: _local(ch.tag) + '|' + (ch.get('class') or '') + '|' + (ch.get('href') or '')[:40])
    for el in root.iter():
        if not isinstance(el.tag, str):
            continue
        for a in ('alt', 'title', 'placeholder', 'aria-label'):
            if re.search(r'[^\W\d_]{2}', el.get(a) or ''):
                paras.append(AttrPara(el, a))
        if _local(el.tag) == 'meta' and (el.get('name') or '').lower() in ('description', 'keywords') and el.get('content'):
            paras.append(AttrPara(el, 'content'))
        if _local(el.tag) == 'input' and (el.get('type') or '').lower() in ('submit', 'button') and el.get('value'):
            paras.append(AttrPara(el, 'value'))
    return paras


def _html_lang(root):
    for el in root.iter():
        if isinstance(el.tag, str) and _local(el.tag) == 'html':
            el.set('lang', (TARGET_CODE or 'es')); break


TARGET_CODE = ''


def do_html(src, dst):
    from lxml import etree, html as lhtml
    raw = open(src, 'rb').read()
    xhtml = raw.lstrip()[:200].lower().startswith(b'<?xml') or src.lower().endswith('.xhtml')
    if xhtml:
        root = etree.fromstring(raw, etree.XMLParser(recover=True, resolve_entities=False))
    else:
        root = lhtml.document_fromstring(raw)
    paras = _html_paras(root)
    out('INFO', '%d bloques de texto en la página' % len(paras))
    tr = translate_all([p.source() for p in paras])
    for p, t in zip(paras, tr): p.apply(t)
    _html_lang(root)
    if xhtml:
        data = etree.tostring(root, xml_declaration=True, encoding='UTF-8')
    else:
        doctype = root.getroottree().docinfo.doctype or '<!DOCTYPE html>'
        data = lhtml.tostring(root, encoding='UTF-8', doctype=doctype)
    open(dst, 'wb').write(data)
    return len(paras)


def do_epub(src, dst):
    from lxml import etree
    zin = zipfile.ZipFile(src)
    docs = {}
    allp = []
    for it in zin.infolist():
        if re.search(r'\.(x?html?|ncx)$', it.filename, re.I) or it.filename.endswith('.opf'):
            try:
                root = etree.fromstring(zin.read(it.filename), etree.XMLParser(recover=True, resolve_entities=False))
            except Exception:
                continue
            if it.filename.endswith('.opf'):
                DC = '{http://purl.org/dc/elements/1.1/}'
                ps = [MixedPara([[Slot(el, 'text')]]) for el in root.iter(DC + 'title', DC + 'description', DC + 'subject') if (el.text or '').strip()]
                for el in root.iter(DC + 'language'): el.text = TARGET_CODE or el.text
            elif it.filename.lower().endswith('.ncx'):
                ps = [MixedPara([[Slot(el, 'text')]]) for el in root.iter('{http://www.daisy.org/z3986/2005/ncx/}text') if (el.text or '').strip()]
            else:
                ps = _html_paras(root)
            if ps or it.filename.endswith('.opf'):
                docs[it.filename] = root; allp += ps
    out('INFO', '%d bloques de texto en %d capítulos/archivos del libro' % (len(allp), len(docs)))
    tr = translate_all([p.source() for p in allp])
    for p, t in zip(allp, tr): p.apply(t)
    with zipfile.ZipFile(dst, 'w') as zout:
        for it in zin.infolist():
            data = zin.read(it.filename)
            if it.filename in docs:
                data = etree.tostring(docs[it.filename], xml_declaration=True, encoding='UTF-8')
            zout.writestr(it, data, compress_type=zipfile.ZIP_STORED if it.filename == 'mimetype' else it.compress_type)
    return len(allp)


def do_odf(src, dst):
    from lxml import etree
    T = '{urn:oasis:names:tc:opendocument:xmlns:text:1.0}'
    zin = zipfile.ZipFile(src)
    trees, allp = {}, []
    BLOCK = {'p', 'h'}
    for n in ('content.xml', 'styles.xml', 'meta.xml'):
        if n not in zin.namelist():
            continue
        root = etree.fromstring(zin.read(n))
        if n == 'meta.xml':
            DC = '{http://purl.org/dc/elements/1.1/}'
            ps = [MixedPara([[Slot(el, 'text')]]) for el in root.iter(DC + 'title', DC + 'description', DC + 'subject') if (el.text or '').strip()]
        else:
            ps = _mixed_blocks(root, lambda el: el.tag in (T + 'p', T + 'h'), {'tracked-changes', 'bookmark', 'bookmark-start', 'bookmark-end', 'soft-page-break', 'sequence-decls', 'variable-decls', 'user-field-decls'},
                               lambda ch: _local(ch.tag) + '|' + (ch.get(T + 'style-name') or '') + '|' + (ch.get('{http://www.w3.org/1999/xlink}href') or '')[:40])
        if ps:
            trees[n] = root; allp += ps
    out('INFO', '%d bloques de texto' % len(allp))
    tr = translate_all([p.source() for p in allp])
    for p, t in zip(allp, tr): p.apply(t)
    with zipfile.ZipFile(dst, 'w') as zout:
        for it in zin.infolist():
            data = zin.read(it.filename)
            if it.filename in trees:
                data = etree.tostring(trees[it.filename], xml_declaration=True, encoding='UTF-8')
            zout.writestr(it, data, compress_type=zipfile.ZIP_STORED if it.filename == 'mimetype' else it.compress_type)
    return len(allp)


_SKIPVAL = re.compile(r'^\s*([-+]?[\d.,%$€£\s:/]+|https?://\S+|[\w.+-]+@[\w-]+\.[\w.]+|[A-Za-z]:\\\S*|/\S+|#[0-9a-fA-F]{3,8}|true|false|null|[A-Z0-9_]{2,}|[a-z0-9]+([_.-][a-z0-9]+)+|[a-z]+[A-Z]\w*)\s*$')


def _worth(v):
    return isinstance(v, str) and re.search(r'[^\W\d_]{2}', v) and not _SKIPVAL.match(v)


def do_csv(src, dst):
    import csv
    raw = open(src, 'rb').read()
    enc = 'utf-8-sig' if raw.startswith(b'\xef\xbb\xbf') else 'utf-8'
    try: txt = raw.decode(enc)
    except UnicodeDecodeError: enc = 'cp1252'; txt = raw.decode(enc)
    try: dialect = csv.Sniffer().sniff(txt[:5000], delimiters=',;\t|')
    except Exception: dialect = csv.excel
    rows = list(csv.reader(io.StringIO(txt), dialect))
    cells = [(i, j) for i, r in enumerate(rows) for j, v in enumerate(r) if _worth(v)]
    out('INFO', '%d celdas con texto' % len(cells))
    tr = translate_all([rows[i][j] for i, j in cells])
    for (i, j), t in zip(cells, tr): rows[i][j] = re.sub(r'</?r\d*>', '', t)
    buf = io.StringIO(); csv.writer(buf, dialect, lineterminator='\r\n' if '\r\n' in txt[:2000] else '\n').writerows(rows)
    open(dst, 'wb').write(buf.getvalue().encode(enc))
    return len(cells)


def do_json(src, dst):
    import json
    raw = open(src, 'rb').read().decode('utf-8-sig')
    data = json.loads(raw)
    refs = []

    def walk(o, key=None):
        if isinstance(o, dict):
            for k, v in o.items():
                if isinstance(v, str):
                    if _worth(v) and not re.search(r'(^|_)(id|key|url|uri|path|file|icon|color|type|code|slug|email|href|src|class|lang|locale)$', str(k), re.I): refs.append((o, k))
                else: walk(v, k)
        elif isinstance(o, list):
            for i, v in enumerate(o):
                if isinstance(v, str):
                    if _worth(v): refs.append((o, i))
                else: walk(v, key)
    walk(data)
    out('INFO', '%d textos en el JSON (las claves no se tocan)' % len(refs))
    tr = translate_all([c[k] for c, k in refs])
    for (c, k), t in zip(refs, tr):
        orig = c[k]; t = re.sub(r'</?r\d*>', '', t)
        # conserva marcadores de plantillas: {name}, {{x}}, %s, %d, :count, $1
        ph = re.findall(r'\{\{?\s*\w+\s*\}?\}|%\(?\w*\)?[sdif]|:\w+|\$\d', orig)
        if all(x in t for x in ph): c[k] = t
    indent = 2
    m = re.search(r'\n( +|\t)"', raw)
    if m: indent = m.group(1) if m.group(1) == '\t' else len(m.group(1))
    open(dst, 'w', encoding='utf-8').write(json.dumps(data, ensure_ascii=False, indent=indent) + ('\n' if raw.endswith('\n') else ''))
    return len(refs)


IMG = ('.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tif', '.tiff', '.gif')
TXT = ('.txt', '.md', '.markdown', '.srt', '.vtt', '.log', '.rst', '.adoc')


def main():
    global MODEL, TARGET
    if len(sys.argv) < 4:
        out('ERR', 'uso: translate_doc.py <entrada> <idioma> <salida> [modelo]'); return 2
    src, TARGET, dst = sys.argv[1], sys.argv[2], sys.argv[3]
    global TARGET_CODE
    TARGET_CODE = {'english': 'en', 'spanish': 'es', 'español': 'es', 'portuguese': 'pt', 'french': 'fr', 'german': 'de', 'italian': 'it', 'japanese': 'ja', 'chinese': 'zh', 'korean': 'ko', 'russian': 'ru'}.get(TARGET.strip().lower().split(' ')[0], '')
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
        elif ext in ('.html', '.htm', '.xhtml'): n = do_html(src, dst)
        elif ext == '.epub': n = do_epub(src, dst)
        elif ext in ('.odt', '.ods', '.odp', '.odg'): n = do_odf(src, dst)
        elif ext in ('.csv', '.tsv'): n = do_csv(src, dst)
        elif ext == '.json': n = do_json(src, dst)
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
