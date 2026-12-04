import test from 'node:test';import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';import {promisify} from 'node:util';import {createServer} from 'node:http';

test('bounded run reads request only a selected archive page and reject invalid limits before I/O',async()=>{
 const requests=[],page={runs:[{id:'synthetic-latest'}],nextCursor:'opaque-older.enc'};
 const server=createServer((req,res)=>{requests.push({method:req.method,url:req.url});res.setHeader('Content-Type','application/json');res.end(JSON.stringify(page));});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const cli=promisify(execFile),env={...process.env,FAMILIEN_API:'http://127.0.0.1:'+server.address().port};
 try{
  const read=async(...args)=>JSON.parse((await cli(process.execPath,['src/cli.mjs','runs',...args],{env,windowsHide:true})).stdout);
  assert.equal((await read('--help')).readOnly,true);
  assert.equal(requests.length,0,'help is offline');
  assert.deepEqual(await read('--limit','2'),page);
  assert.deepEqual(await read('--limit','2','--before','opaque-older.enc'),page);
  assert.deepEqual(requests,[{method:'GET',url:'/api/run-history?limit=2'},{method:'GET',url:'/api/run-history?limit=2&before=opaque-older.enc'}]);
  for(const value of ['0','31','1.5','NaN'])await assert.rejects(read('--limit',value),e=>/fra 1 til 30/.test(e.stderr));
  await assert.rejects(read('--limit'),e=>/requires one value/.test(e.stderr));
  assert.equal(requests.length,2,'invalid limits must not fetch or write history');
 }finally{await new Promise(resolve=>server.close(resolve));}
});
