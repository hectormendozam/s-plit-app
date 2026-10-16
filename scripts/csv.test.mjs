import test from 'node:test';
import assert from 'node:assert/strict';
import {csvCell} from '../src/app/csv.ts';
test('CSV export keeps spreadsheet formulas inert, including whitespace-prefixed input',()=>{
  for(const input of ['=1+1','+SUM(1,2)','@SUM(1,2)','-1+1','  =HYPERLINK("https://example.invalid")','\t=1+1','\r\n+1'])assert.ok(csvCell(input).startsWith('"\''));
  assert.equal(csvCell('Mesa "A", Mariana'),'"Mesa ""A"", Mariana"');assert.equal(csvCell(185),'"185"');
});
