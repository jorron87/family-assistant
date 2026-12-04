import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';import {join} from 'node:path';import {tmpdir} from 'node:os';import {journalLines} from '../src/journal-lines.mjs';
test('journal records span bounded read chunks and incomplete or oversized records never appear complete',t=>{
 const dir=mkdtempSync(join(tmpdir(),'family-journal-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const file=join(dir,'encrypted.jsonl');
 const rows=['A'.repeat(70001),'B'.repeat(17),'C'.repeat(65536)];writeFileSync(file,rows.join('\n')+'\n');assert.deepEqual([...journalLines(file)],rows);
 writeFileSync(file,'complete\nincomplete');assert.throws(()=>[...journalLines(file,{chunkSize:3})],/Incomplete/);
 writeFileSync(file,'123456789\n');assert.throws(()=>[...journalLines(file,{chunkSize:3,maxLineBytes:8})],/too large/);
 writeFileSync(file,'recovered\n');assert.deepEqual([...journalLines(file,{chunkSize:3})],['recovered']);
});
