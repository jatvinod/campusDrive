import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const XLSX = require('xlsx');

const ALIASES = {
  fullName: ['name', 'fullname', 'studentname', 'candidatename', 'student', 'candidate', 'nameofstudent', 'nameofcandidate', 'nameofthestudent'],
  phone: ['phone', 'mobile', 'mobileno', 'mobilenumber', 'phonenumber', 'phoneno', 'contact', 'contactno', 'contactnumber', 'whatsapp', 'whatsappnumber', 'cell', 'cellno'],
  email: ['email', 'emailid', 'mail', 'emailaddress', 'emailid'],
  branch: ['branch', 'department', 'dept', 'stream', 'course', 'branchname'],
  year: ['year', 'batch', 'semester', 'sem', 'yearofstudy', 'class', 'currentyear'],
  roleApplied: ['role', 'position', 'profile', 'job', 'appliedfor', 'roleapplied', 'opening', 'skill'],
  note: ['note', 'notes', 'remarks', 'remark', 'comment', 'comments'],
};

function norm(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function fieldFor(header) {
  const key = norm(header);
  if (!key) return null;
  for (const [field, aliases] of Object.entries(ALIASES)) {
    if (aliases.includes(key)) return field;
  }
  if (key.includes('email') || key === 'mail' || key.includes('emailid')) return 'email';
  if (key.includes('phone') || key.includes('mobile') || key.includes('whatsapp') || key.includes('contact')) return 'phone';
  if (key.includes('branch') || key.includes('department') || key === 'dept') return 'branch';
  if (key.includes('remark') || key.includes('comment') || key === 'note' || key === 'notes') return 'note';
  if (key.includes('role') || key.includes('position') || key.includes('appliedfor')) return 'roleApplied';
  if (key === 'year' || key.includes('semester') || key.includes('batch') || key.endsWith('year')) return 'year';
  if (key.includes('name')) return 'fullName';
  return null;
}

function textValue(value) {
  if (value == null) return '';
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (Number.isInteger(value)) return String(value);
    const rounded = Math.round(value);
    if (Math.abs(value - rounded) < 1e-6) return String(rounded);
    return String(value);
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${value.getFullYear()}-${month}-${day}`;
  }
  return String(value).replace(/\s+/g, ' ').trim();
}

function phoneText(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(Math.round(value));
  const text = textValue(value);
  const compact = text.replace(/\s/g, '');
  if (/^\d+(\.\d+)?e\+\d+$/i.test(compact)) {
    const number = Number(compact);
    if (Number.isFinite(number)) return String(Math.round(number));
  }
  return text;
}

function mapHeader(row) {
  const mapped = [];
  const used = new Set();
  row.forEach((cell, index) => {
    const field = fieldFor(cell);
    if (!field || used.has(field)) return;
    used.add(field);
    mapped.push({ index, field });
  });
  return mapped;
}

function findHeader(rows) {
  let best = null;
  const limit = Math.min(rows.length, 15);
  for (let index = 0; index < limit; index += 1) {
    const mapped = mapHeader(rows[index] || []);
    const fields = new Set(mapped.map((column) => column.field));
    if (!fields.has('fullName')) continue;
    const score = fields.size + (fields.has('phone') ? 2 : 0);
    if (!best || score > best.score) best = { index, mapped, score };
  }
  return best;
}

function recordFrom(cells, mapped, rowNumber) {
  const input = { fullName: '', phone: '', email: '', branch: '', year: '', roleApplied: '', note: '', rowNumber };
  let any = false;
  for (const column of mapped) {
    const value = column.field === 'phone' ? phoneText(cells[column.index]) : textValue(cells[column.index]);
    if (value) any = true;
    if (!input[column.field]) input[column.field] = value;
  }
  return any ? input : null;
}

export function readStudentSheet(buffer) {
  let workbook;
  try {
    workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  } catch {
    return { error: 'Could not read that file. Save it as .xlsx and try again.' };
  }
  if (!workbook.SheetNames.length) return { error: 'The file has no sheets' };

  let chosen = null;
  for (const name of workbook.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, raw: true, defval: '', blankrows: true });
    const header = findHeader(rows);
    if (!header) continue;
    if (!chosen || header.score > chosen.header.score) chosen = { rows, header };
  }
  if (!chosen) {
    return { error: 'Could not find a Name column. Use a header row with Name and Phone.' };
  }

  const students = [];
  for (let index = chosen.header.index + 1; index < chosen.rows.length; index += 1) {
    const record = recordFrom(chosen.rows[index] || [], chosen.header.mapped, index + 1);
    if (record) students.push(record);
  }
  if (students.length > 2000) return { error: 'Upload up to 2000 students at a time' };
  if (students.length === 0) return { error: 'The sheet has column names but no student rows' };
  return { students };
}

export function templateWorkbook() {
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Name', 'Phone', 'Email', 'Branch', 'Year', 'Role', 'Note'],
  ]);
  sheet['!cols'] = [
    { wch: 24 }, { wch: 16 }, { wch: 28 }, { wch: 16 }, { wch: 14 }, { wch: 16 }, { wch: 24 },
  ];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Students');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
}
