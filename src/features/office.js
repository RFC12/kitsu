// Genera archivos de oficina terminados: Word (con normas APA), Excel y PowerPoint.
const fs = require('fs');
const path = require('path');

module.exports = function createOffice(ctx) {
  function outPath(name) {
    const dir = ctx.docsDir();
    fs.mkdirSync(dir, { recursive: true });
    let p = path.join(dir, name), i = 1;
    const b = name.replace(/\.[^.]+$/, ''), ext = path.extname(name);
    while (fs.existsSync(p)) p = path.join(dir, `${b} (${i++})${ext}`);
    return p;
  }

  // ---------- WORD (.docx) con formato APA ----------
  async function word({ title, author = '', institution = '', topic = '', body = '', font = 'Times New Roman', apa = true }) {
    const d = require('docx');
    const { Document, Packer, Paragraph, TextRun, AlignmentType, convertInchesToTwip } = d;
    const size = 24; // 12 pt (half-points)
    const dbl = { line: 480, lineRule: 'auto' }; // doble espacio

    const paras = [];
    if (apa) {
      // portada APA sencilla
      for (let i = 0; i < 4; i++) paras.push(new Paragraph({ text: '', spacing: dbl }));
      paras.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: dbl, children: [new TextRun({ text: title || topic, bold: true })] }));
      paras.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: dbl, children: [new TextRun({ text: author || '' })] }));
      if (institution) paras.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: dbl, children: [new TextRun({ text: institution })] }));
      paras.push(new Paragraph({ text: '', pageBreakBefore: false, spacing: dbl }));
      paras.push(new Paragraph({ pageBreakBefore: true, alignment: AlignmentType.CENTER, spacing: dbl, children: [new TextRun({ text: title || topic, bold: true })] }));
    }

    // cuerpo: convierte texto con "## subtítulo" y una sección Referencias
    const lines = String(body).split('\n');
    let inRefs = false;
    for (let raw of lines) {
      const line = raw.replace(/\s+$/,'');
      if (!line.trim()) continue;
      if (/^#{1,6}\s+/.test(line)) {
        const t = line.replace(/^#{1,6}\s+/, '');
        inRefs = /referencias|bibliograf/i.test(t);
        paras.push(new Paragraph({ alignment: inRefs ? AlignmentType.CENTER : AlignmentType.LEFT, spacing: { ...dbl, before: 120 }, children: [new TextRun({ text: t, bold: true })] }));
        continue;
      }
      if (/^referencias$/i.test(line.trim())) { inRefs = true; paras.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: dbl, children: [new TextRun({ text: 'Referencias', bold: true })] })); continue; }
      if (inRefs) {
        paras.push(new Paragraph({ spacing: dbl, indent: { left: convertInchesToTwip(0.5), hanging: convertInchesToTwip(0.5) }, children: [new TextRun(line)] }));
      } else {
        paras.push(new Paragraph({ spacing: dbl, indent: { firstLine: convertInchesToTwip(0.5) }, alignment: AlignmentType.JUSTIFIED, children: [new TextRun(line)] }));
      }
    }

    const doc = new Document({
      styles: { default: { document: { run: { font, size }, paragraph: { spacing: dbl } } } },
      sections: [{
        properties: { page: { margin: { top: convertInchesToTwip(1), bottom: convertInchesToTwip(1), left: convertInchesToTwip(1), right: convertInchesToTwip(1) } } },
        children: paras
      }]
    });
    const buf = await Packer.toBuffer(doc);
    const p = outPath((title || topic || 'Documento').slice(0, 40).replace(/[\\/:*?"<>|]/g, '') + '.docx');
    fs.writeFileSync(p, buf);
    return p;
  }

  // ---------- EXCEL (.xlsx) ----------
  function excel({ title = 'Datos', sheets = [] }) {
    const XLSX = require('xlsx');
    const wb = XLSX.utils.book_new();
    (sheets.length ? sheets : [{ name: 'Hoja1', rows: [[]] }]).forEach((s, i) => {
      const ws = XLSX.utils.aoa_to_sheet(Array.isArray(s.rows) ? s.rows : [[]]);
      XLSX.utils.book_append_sheet(wb, ws, (s.name || ('Hoja' + (i + 1))).slice(0, 28));
    });
    const p = outPath(title.slice(0, 40).replace(/[\\/:*?"<>|]/g, '') + '.xlsx');
    XLSX.writeFile(wb, p);
    return p;
  }

  // ---------- POWERPOINT (.pptx) ----------
  async function ppt({ title = 'Presentación', slides = [] }) {
    const Pptx = require('pptxgenjs');
    const pptx = new Pptx();
    pptx.defineLayout({ name: 'W', width: 10, height: 5.63 });
    pptx.layout = 'W';
    // portada
    const cover = pptx.addSlide();
    cover.background = { color: 'FFF6EC' };
    cover.addText(title, { x: 0.6, y: 2.1, w: 8.8, h: 1.4, fontSize: 36, bold: true, color: 'E0661D', align: 'center' });
    (slides || []).forEach((s) => {
      const sl = pptx.addSlide();
      sl.addText(String(s.title || ''), { x: 0.5, y: 0.35, w: 9, h: 0.9, fontSize: 26, bold: true, color: 'E0661D' });
      const bullets = (s.bullets || []).map((b) => ({ text: String(b), options: { bullet: true, fontSize: 18, color: '3A2A22', breakLine: true } }));
      if (bullets.length) sl.addText(bullets, { x: 0.8, y: 1.4, w: 8.4, h: 3.8 });
    });
    const p = outPath(title.slice(0, 40).replace(/[\\/:*?"<>|]/g, '') + '.pptx');
    await pptx.writeFile({ fileName: p });
    return p;
  }

  return { word, excel, ppt };
};
