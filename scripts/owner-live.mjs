import {parseEnv} from 'node:util';
import {readFileSync,existsSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
const stop=m=>{console.error(m);process.exit(1)};
if(process.argv[2]!=='--manual-paid')stop('Manual launch only. No server started.');
const files=['.env','D:/nop-trainer-phase46/.env'].filter(existsSync).map(p=>parseEnv(readFileSync(p,'utf8')));
const cfg=files.find(x=>x.CHAT_API_KEY && x.CHAT_API_KEY!=='training-mock' && /^https:\/\/(?:api\.)?routerai\.ru\/(?:api\/)?v1\/?$/.test(x.CHAT_BASE_URL||''));
if(!cfg)stop('RouterAI settings missing. Check CHAT_BASE_URL and CHAT_API_KEY locally.');
const db=process.env.TRAINING_DATABASE_URL||files.map(x=>x.TRAINING_DATABASE_URL).find(x=>x?.endsWith('/pilot_l1_test'));
if(!db)stop('Set TRAINING_DATABASE_URL for pilot_l1_test in this terminal.');
const u=new URL(db);
if(!['postgresql:','postgres:'].includes(u.protocol)||!['localhost','127.0.0.1'].includes(u.hostname)||u.port!=='5434'||u.pathname!=='/pilot_l1_test')stop('Wrong training database.');
const code=randomBytes(6).toString('hex');
const env={...process.env,TRAINING_MODE:'1',TRAINING_LLM_MODE:'live',TRAINING_LIVE_APPROVED:'1',NOP_MOCK_MATRIX:'0',NOP_OWNER_TRAINING:'manual-paid',
TRAINING_COOKIE_NAME:'nop_private_session',TRAINING_DB_NAME:'pilot_l1_test',DATABASE_URL:db,DIRECT_URL:db,
TRAINING_STORAGE_DIR:resolve('.training-run/private'),COURSE_ACCESS_CODES:'private:'+code,STUDENT_IDENTITY:'nickname',COOKIE_SECURE:'0',
LLM_PROVIDER:'chat',CHAT_API_KEY:cfg.CHAT_API_KEY,CHAT_BASE_URL:cfg.CHAT_BASE_URL,CHAT_JSON_MODE:'json_object',CHAT_STREAM_USAGE:'true',
ROLE_MODEL:'openai/gpt-4o-mini',GRADER_MODEL:'openai/gpt-4.1',LLM_MAX_RETRIES:'0',NODE_ENV:'production'};
const root='http://127.0.0.1:3112';
const child=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3112'],{env,stdio:'inherit'});
child.once('exit',n=>process.exit(n??1));
process.on('SIGINT',()=>child.kill());
for(let i=0;i<40;i++){
 await wait(500);
 const h=await fetch(root+'/api/training/health',{signal:AbortSignal.timeout(1500),redirect:'error'}).then(r=>r.json()).catch(()=>null);
 if(h?.ok&&h.manualPaid===true&&h.training===true&&h.mock===false&&h.firstOnly===true&&h.database==='pilot_l1_test'){
   console.log('RouterAI · PAID · NO LOCAL QUOTA · Ctrl+C to stop. Login code:',code,root+'/training');
   if(process.platform==='win32')spawn('explorer.exe',[root+'/training']);
   break;
 }
 if(i===39){child.kill();stop('Health failed. No fallback.');}
}
