import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, scrypt as derive, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { readFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {catalog} from './catalog.mjs'
const root=path.dirname(fileURLToPath(import.meta.url))
const data=process.env.DATA_DIR || path.join(root,'data')
await mkdir(data,{recursive:true})
const db=new DatabaseSync(path.join(data,'navigator.sqlite'))
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, login TEXT UNIQUE, salt TEXT, hash TEXT);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, uid INTEGER, expires INTEGER);
CREATE TABLE IF NOT EXISTS plans(uid INTEGER, program INTEGER, done TEXT DEFAULT '[]', PRIMARY KEY(uid,program));`)
const scrypt=promisify(derive)
const digest=x=>createHash('sha256').update(x).digest('hex')
const publicDir=path.join(root,'.output/public')
const mime={'.js':'text/javascript','.html':'text/html; charset=utf-8','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.ico':'image/x-icon'}
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})}
async function body(req){
 let bytes=0,parts=[]
 for await(const chunk of req){bytes+=chunk.length;if(bytes>4096)fail(413,'Слишком большой запрос');parts.push(chunk)}
 try{const value=JSON.parse(Buffer.concat(parts).toString());if(value && typeof value==='object' && !Array.isArray(value))return value}catch{}
 fail(400,'Некорректные данные')
}
http.createServer(async(req,res)=>{
 const json=(value,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value))}
 try{
 const url=new URL(req.url,'http://localhost'), route=url.pathname, method=req.method
 if(!route.startsWith('/api/')){
 if(method!=='GET'&&method!=='HEAD')fail(405,'Метод недоступен')
 const file=path.resolve(publicDir,'.'+decodeURIComponent(route==='/'?'/index.html':route))
 if(!file.startsWith(publicDir+path.sep))fail(404,'Страница не найдена')
 let content;try{content=await readFile(file)}catch{fail(404,'Страница не найдена')}
 res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','X-Content-Type-Options':'nosniff'});return res.end(method==='HEAD'?undefined:content)
 }
 if(method!=='GET' && req.headers['content-type']!=='application/json')fail(415,'Требуется JSON')
 const token=(req.headers.cookie||'').match(/(?:^|; )sid=([a-f0-9]{64})(?:;|$)/)?.[1]||''
 const user=db.prepare('SELECT users.id, login FROM sessions JOIN users ON users.id=sessions.uid WHERE token=? AND expires>?').get(digest(token),Date.now())
 const cookie=(value,seconds)=>res.setHeader('Set-Cookie','sid='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+seconds+(process.env.COOKIE_SECURE==='1'?'; Secure':''))
 if(route==='/api/catalog' && method==='GET')return json(catalog)
 if(route==='/api/me' && method==='GET')return json(user?.login||null)
 if(['/api/login','/api/register'].includes(route)&&method==='POST'){
 const {login,password}=await body(req)
 if(typeof login!=='string'||!/^[-\p{L}\d_]{3,40}$/u.test(login)||typeof password!=='string'||password.length<8||password.length>128)fail(400,'Логин от 3 до 40 букв, цифр, дефисов или подчёркиваний. Пароль от 8 до 128 символов.')
 const key=login.toLowerCase()
 let account=db.prepare('SELECT * FROM users WHERE login=?').get(key)
 if(route==='/api/register'){
 const salt=randomBytes(16).toString('hex'), hash=(await scrypt(password,salt,64)).toString('hex')
 const result=db.prepare('INSERT OR IGNORE INTO users(login,salt,hash) VALUES(?,?,?)').run(key,salt,hash)
 if(!result.changes)fail(409,'Логин занят')
 account={id:result.lastInsertRowid}
 }else if(!account||!timingSafeEqual(await scrypt(password,account.salt,64),Buffer.from(account.hash,'hex')))fail(401,'Проверь логин и пароль')
 const next=randomBytes(32).toString('hex')
 db.prepare('DELETE FROM sessions WHERE expires<=? OR token=?').run(Date.now(),digest(token))
 db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(next),account.id,Date.now()+604800000)
 cookie(next,604800);return json(key)
 }
 if(route==='/api/logout'&&method==='POST'){db.prepare('DELETE FROM sessions WHERE token=?').run(digest(token));cookie('',0);return json(true)}
 if(route==='/api/plan'){
 if(!user)fail(401,'Войди, чтобы сохранить план')
 if(method==='POST'||method==='DELETE'){
 const {program,done}=await body(req)
 if(!catalog.some(p=>p.programs.some(x=>x.id===program)))fail(400,'Неизвестная программа')
 if(method==='DELETE')db.prepare('DELETE FROM plans WHERE uid=? AND program=?').run(user.id,program)
 else if(done===undefined)db.prepare('INSERT OR IGNORE INTO plans(uid,program) VALUES(?,?)').run(user.id,program)
 else{
 if(!Array.isArray(done)||done.some(x=>!Number.isInteger(x)||x<0||x>4))fail(400,'Некорректный этап')
 if(!db.prepare('UPDATE plans SET done=? WHERE uid=? AND program=?').run(JSON.stringify([...new Set(done)]),user.id,program).changes)fail(404,'План удалён')
 }
 }else if(method!=='GET')fail(405,'Метод недоступен')
 return json(db.prepare('SELECT program,done FROM plans WHERE uid=? ORDER BY program').all(user.id).map(x=>({...x,done:JSON.parse(x.done)})))
 }
 fail(404,'Не найдено')
 }catch(e){if(!e.status)console.error(e);json({error:e.status?e.message:'Ошибка сервера'},e.status||500)}
}).listen(Number(process.env.PORT||3000),process.env.HOST||'0.0.0.0',function(){console.log('Карьерный навигатор: порт '+this.address().port)})
