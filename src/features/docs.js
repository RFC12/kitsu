// Leer documentos: extrae texto de PDF, Word y Excel para resumirlos en ChatGPT.
const fs = require('fs');
const path = require('path');

const SUPPORTED = new Set(['.pdf', '.docx', '.xlsx', '.xls', '.csv', '.txt', '.md']);

module.exports = function createDocs(ctx) {
  async function extractText(file) {
    const ext = path.extname(file).toLowerCase();
    if (ext === '.txt' || ext === '.md' || ext === '.csv') {
      return fs.readFileSync(file, 'utf8').slice(0, 20000);
    }
    if (ext === '.pdf') {
      const pdf = require('pdf-parse');
      const data = await pdf(fs.readFileSync(file));
      return (data.text || '').slice(0, 20000);
    }
    if (ext === '.docx') {
      const mammoth = require('mammoth');
      const r = await mammoth.extractRawText({ path: file });
      return (r.value || '').slice(0, 20000);
    }
    if (ext === '.xlsx' || ext === '.xls') {
      const XLSX = require('xlsx');
      const wb = XLSX.readFile(file);
      let out = '';
      for (const name of wb.SheetNames) {
        out += `# Hoja: ${name}\n` + XLSX.utils.sheet_to_csv(wb.Sheets[name]).slice(0, 8000) + '\n\n';
        if (out.length > 20000) break;
      }
      return out.slice(0, 20000);
    }
    throw new Error('tipo no soportado');
  }

  return { SUPPORTED, extractText };
};
