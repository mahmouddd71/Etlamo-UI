import { loadRuntime } from '../server/runtime.mjs';
import { openDatabase } from '../server/database.mjs';
import { deliverMail } from '../server/mail.mjs';

const runtime=loadRuntime();
if(runtime.mailMode!=='resend')throw new Error('Mail delivery is disabled. Configure WEDDO_MAIL_MODE=resend and the verified sender first.');
const db=openDatabase(runtime.dbPath);
try{console.log(JSON.stringify(await deliverMail(db,{apiKey:process.env.RESEND_API_KEY,from:process.env.WEDDO_MAIL_FROM})));}
finally{db.close();}
