// Prueba real del traductor de imágenes: crea una imagen en inglés y la traduce al español conservando el diseño.
'use strict';
const { spawnSync, spawn } = require('child_process'); const fs = require('fs'); const os = require('os'); const path = require('path');
const py = process.argv[2] || path.join(os.homedir(), 'kitsu-tools', 'wvenv', 'Scripts', 'python.exe');
const model = process.argv[3] || 'qwen3-vl:8b-instruct';
const dir = path.join(os.homedir(), 'Pictures', 'Kitsu traducciones'); fs.mkdirSync(dir, { recursive: true });
const src = path.join(dir, 'prueba-kitsu.png'), dst = path.join(dir, 'prueba-kitsu [ES].png');
spawnSync(py, ['-c', `
from PIL import Image, ImageDraw, ImageFont
im = Image.new('RGB', (900, 420), (24, 34, 58)); d = ImageDraw.Draw(im)
f1 = ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf', 54); f2 = ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', 30)
d.rounded_rectangle((40, 40, 860, 380), 28, fill=(255, 138, 61))
d.text((80, 80), 'Welcome to the game!', font=f1, fill=(20, 20, 20))
d.text((80, 180), 'Press START to begin your adventure.', font=f2, fill=(30, 30, 30))
d.text((80, 240), 'Save your progress before closing.', font=f2, fill=(30, 30, 30))
im.save(r'${src}')`], { stdio: 'inherit' });
const t0 = Date.now();
const p = spawn(py, ['-W', 'ignore', path.join(__dirname, '..', 'python', 'translate_doc.py'), src, 'Spanish', dst, model], { env: { ...process.env, KITSU_VISION_MODEL: model, KITSU_NUM_CTX: '8192', KITSU_KEEP_LOADED: '1', KITSU_KEEP_ALIVE: '30m', PYTHONIOENCODING: 'utf-8' } });
p.stdout.on('data', (d) => process.stdout.write('  │ ' + d.toString()));
p.stderr.on('data', (d) => process.stdout.write('  ! ' + d.toString().slice(0, 300)));
p.on('close', (c) => console.log(`TRADUCCIÓN código ${c} · ${((Date.now() - t0) / 1000).toFixed(1)} s · ${fs.existsSync(dst) ? '✔ ' + dst : '✖ sin archivo'}`));
