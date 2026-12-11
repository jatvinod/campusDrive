import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readStudentSheet } from './sheet.js';

const require = createRequire(import.meta.url);
const XLSX = require('xlsx');

function workbook(rows) {
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(book, sheet, 'Students');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
}

test('reads names and numeric phones under common college headings', () => {
  const result = readStudentSheet(workbook([
    ['Placement list'],
    ['Student Name', 'Mobile No.', 'E-mail', 'Dept', 'Year', 'Role Applied', 'Remarks'],
    ['Ananya Rao', 9876543210, 'ananya@college.edu', 'CSE', '4th year', 'Java', 'TPO list'],
    ['', '', '', '', '', '', ''],
    ['Rahul Mehta', '91234 56780', '', 'ECE', 3, 'Python', ''],
  ]));

  assert.equal(result.error, undefined);
  assert.equal(result.students.length, 2);
  assert.deepEqual(result.students[0], {
    fullName: 'Ananya Rao',
    phone: '9876543210',
    email: 'ananya@college.edu',
    branch: 'CSE',
    year: '4th year',
    roleApplied: 'Java',
    note: 'TPO list',
    rowNumber: 3,
  });
  assert.equal(result.students[1].phone, '91234 56780');
  assert.equal(result.students[1].year, '3');
  assert.equal(result.students[1].rowNumber, 5);
});

test('asks for a name column when the sheet has none', () => {
  const result = readStudentSheet(workbook([
    ['Mobile', 'Branch'],
    ['9876543210', 'CSE'],
  ]));
  assert.match(result.error, /Name/);
});

test('rejects a header with no student rows', () => {
  const result = readStudentSheet(workbook([['Name', 'Phone']]));
  assert.match(result.error, /no student rows/);
});
