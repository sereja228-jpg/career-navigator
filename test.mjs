import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
test('Каталог, аккаунт, сохранение плана, изоляция пользователей и выход',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'career-'))
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'0',DATA_DIR:dir},stdio:['ignore','pipe','inherit']})
 try{
 const [output]=await once(child.stdout,'data')
 const base='http://127.0.0.1:'+String(output).match(/порт (\d+)/)[1]
 let cookie=''
 async function request(route,method='GET',body){
 return fetch(base+'/api/'+route,{method,headers:{cookie,'Content-Type':'application/json'},body:body&&JSON.stringify(body)})
 }
 assert.equal((await fetch(base)).status,200)
 const rows=await (await request('catalog')).json(),program=rows[0].programs[0].id
 assert.equal((await request('plan')).status,401)
 const credentials={login:'student',password:'test-password'}
 const account=await request('register','POST',credentials)
 assert.equal(account.status,200);cookie=account.headers.get('set-cookie').split(';')[0]
 assert.equal((await request('plan','POST',{program})).status,200)
 assert.deepEqual(await (await request('plan','POST',{program,done:[1]})).json(),[{program,done:[1]}])
 await request('logout','POST')
 assert.equal((await request('plan')).status,401)
 const other=await request('register','POST',{...credentials,login:'other'})
 cookie=other.headers.get('set-cookie').split(';')[0]
 assert.deepEqual(await (await request('plan')).json(),[])
 const again=await request('login','POST',credentials)
 cookie=again.headers.get('set-cookie').split(';')[0]
 assert.deepEqual(await (await request('plan')).json(),[{program,done:[1]}])
 assert.deepEqual(await (await request('plan','DELETE',{program})).json(),[])
 }finally{const ended=once(child,'exit');child.kill();await ended;await rm(dir,{recursive:true,force:true})}
})
