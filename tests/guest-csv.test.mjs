import test from 'node:test';
import assert from 'node:assert/strict';
import {parseGuestSheet,importGuestRows,exportGuestCsv,guestImportPreview} from '../src/guest-csv.js';
test('CSV round trips every guest field, multiline Arabic, phones and formula protection',()=>{
  const guest={name:'أحمد "Ali"',group:'Family',rsvp:'yes',meal:'vegan',email:'ali@example.test',phone:'+201001234567',address:'Cairo\nEgypt',dietary:'Nuts',notes:'=DANGEROUS()'};
  const csv=exportGuestCsv({tables:[],guests:[guest]});assert.ok(csv.includes("'=DANGEROUS()"));
  const sheet=parseGuestSheet(csv),[result]=importGuestRows(sheet);const {id,...fields}=result;assert.deepEqual(fields,guest);assert.match(id,/^[a-f0-9-]{36}$/);
  const preview=guestImportPreview(sheet,'ar',s=>String(s).replaceAll('<','&lt;'));assert.ok(preview.includes('guest-import-confirm'));
});
test('CSV preview accepts manual mapping, rejects malformed files, duplicate mapping, unknown enums and excessive rows',()=>{
  const sheet=parseGuestSheet('Guest full name,Contact\nAli,+20100');assert.equal(sheet.mapping.name,-1);
  const map={...sheet.mapping,name:0,phone:1};assert.equal(importGuestRows(sheet,map)[0].name,'Ali');
  assert.throws(()=>importGuestRows(sheet,{...map,email:1}));
  for(const source of ['Name\n"unterminated','Name\n"Ali"unexpected','Name\nAli,Extra','Name,RSVP\nAli,unknown','Name,Meal\nAli,pizza'])assert.throws(()=>importGuestRows(parseGuestSheet(source)));
  assert.throws(()=>parseGuestSheet('Name\n'+Array(501).fill('Ali').join('\n')));
});
