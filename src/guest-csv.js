const fields={name:100,group:60,rsvp:20,meal:30,email:254,phone:40,address:240,dietary:120,notes:500};
const aliases={name:['name','full name','guest','الاسم','اسم الضيف'],group:['group','household','المجموعة'],rsvp:['rsvp','status','الحضور'],meal:['meal','meal option','الوجبة'],email:['email','email address','البريد'],phone:['phone','telephone','الهاتف'],address:['address','العنوان'],dietary:['dietary','dietary requirements','الحساسية'],notes:['notes','ملاحظات']};
const fail=()=>{throw new Error('INVALID_GUEST_CSV');};
export function parseGuestSheet(text){
  if(typeof text!=='string'||text.length>524288)fail();
  text=text.replace(/^\ufeff/,'');
  const rows=[],row=[];let field='',quoted=false,closed=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;}
    else if(c==='"'){if(field||closed)fail();quoted=true;}
    else if(c===','||c==='\n'||c==='\r'){
      row.push(field);field='';closed=false;
      if(c!==','){rows.push([...row]);row.length=0;if(c==='\r'&&text[i+1]==='\n')i++;}
    }else {if(closed)fail();field+=c;}
  }
  if(quoted)fail();if(field||row.length||closed){row.push(field);rows.push(row);}
  const headers=(rows.shift()||[]).map(s=>s.replace(/^\ufeff/,'').trim());
  if(!headers.length||headers.length>40||headers.some(s=>!s||s.length>100))fail();
  const data=rows.filter(r=>r.some(s=>s.trim()));if(!data.length||data.length>500||data.some(r=>r.length>headers.length))fail();
  const mapping=Object.fromEntries(Object.keys(fields).map(key=>[key,headers.findIndex(s=>aliases[key].includes(s.toLowerCase()))]));
  return {headers,rows:data,mapping};
}
const plain=s=>String(s||'').replace(/^'(?=[\s]*[=+\-@])/,'').trim();
export function importGuestRows(sheet,mapping=sheet.mapping){
  const indexes=Object.keys(fields).map(k=>mapping[k]).filter(n=>n!==-1);
  if(!Number.isInteger(mapping.name)||mapping.name<0||new Set(indexes).size!==indexes.length||indexes.some(n=>!Number.isInteger(n)||n<0||n>=sheet.headers.length)||sheet.rows.length>500)fail();
  const statuses={pending:'pending',invited:'pending',yes:'yes',attending:'yes',no:'no','not attending':'no','بانتظار الرد':'pending','حاضر':'yes','غير حاضر':'no'};
  const meals={none:'none',standard:'standard',vegetarian:'vegetarian',vegan:'vegan',other:'other','بدون':'none','عادية':'standard','نباتي':'vegetarian','نباتي بالكامل':'vegan','أخرى':'other'};
  return sheet.rows.map(row=>{
    const guest={id:crypto.randomUUID()};
    for(const [key,max] of Object.entries(fields)){guest[key]=mapping[key]===-1?'':plain(row[mapping[key]]);if(guest[key].length>max)fail();}
    if(!guest.name)fail();
    guest.rsvp=guest.rsvp?statuses[guest.rsvp.toLowerCase()]:'pending';guest.meal=guest.meal?meals[guest.meal.toLowerCase()]:'none';
    if(!guest.rsvp||!guest.meal)fail();
    return guest;
  });
}
export function exportGuestCsv(plan){
  const seats=new Map(plan.tables.flatMap(t=>t.assignments.map((id,i)=>id?[id,[t.label,i+1]]:null).filter(Boolean)));
  const cell=value=>{const text=String(value??'').replace(/^[\s]*[=+\-@]/,"'$&");return `"${text.replaceAll('"','""')}"`;};
  const keys=Object.keys(fields),rows=[keys.map(k=>k[0].toUpperCase()+k.slice(1)).concat(['Table','Seat']),...plan.guests.map(g=>keys.map(k=>g[k]).concat(seats.get(g.id)||['','']))];
  return '\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n');
}
export function guestImportPreview(sheet,lang,esc){
  const ar=lang==='ar',labels=ar?['الاسم','المجموعة','الحضور','الوجبة','البريد','الهاتف','العنوان','الحساسية','ملاحظات']:Object.keys(fields);
  return `<dialog id="guest-import-dialog" aria-labelledby="guest-import-title"><h2 id="guest-import-title">${ar?'راجع قائمة الضيوف قبل الاستيراد':'Review guest import'}</h2><p>${sheet.rows.length} ${ar?'ضيف. اختار العمود المناسب لكل خانة. البيانات هتتضاف للقائمة الحالية.':'guests. Match each field to a column. Rows will be added to your existing list.'}</p><form id="guest-import-confirm"><div class="form-grid">${Object.keys(fields).map((key,i)=>`<label class="form-field">${labels[i]}<select name="column-${key}"><option value="-1">${ar?'تجاهل':'Ignore'}</option>${sheet.headers.map((name,n)=>`<option value="${n}" ${sheet.mapping[key]===n?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`).join('')}</div><div class="csv-preview"><table><thead><tr>${sheet.headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${sheet.rows.slice(0,5).map(row=>`<tr>${sheet.headers.map((_,i)=>`<td>${esc(row[i]||'')}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="fine-print">${ar?'معاينة لأول ٥ صفوف. الحضور: yes / no / pending. الوجبة: none / standard / vegetarian / vegan / other.':'First 5 rows shown. RSVP: yes / no / pending. Meal: none / standard / vegetarian / vegan / other.'}</p><p class="form-error" role="alert" hidden></p><div class="form-actions"><button class="button" type="submit">${ar?'تأكيد الاستيراد':'Confirm import'}</button><button class="button button-outline" type="button" data-action="guest-import-cancel">${ar?'إلغاء':'Cancel'}</button></div></form></dialog>`;
}
