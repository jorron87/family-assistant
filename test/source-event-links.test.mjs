import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join,resolve,sep} from 'node:path';import {createHash} from 'node:crypto';import {createStore} from '../src/store.mjs';
function fixture(fn){const dir=mkdtempSync(join(tmpdir(),'family-source-events-'));try{fn(createStore(dir));}finally{assert.ok(resolve(dir).startsWith(resolve(tmpdir())+sep));rmSync(dir,{recursive:true,force:true});}}
const rawInput={source:'facebook',externalId:'facebook:post:1234567890123456',title:'Synthetic invitation',body:'Actually archived synthetic content',sourceUrl:'https://www.facebook.com/groups/example/posts/1234567890123456/',memberIds:['child1']};
const finding={canonicalKey:'synthetic:shared-event',title:'Synthetic visit',start:'2026-12-08T17:00:00+01:00',end:'2026-12-08T19:00:00+01:00',members:['child1'],details:'Read full event before editing.'};
test('native source lookup exposes existing canonical events and metadata without treating them as newly read',()=>fixture(store=>{
 const r=store.upsertRaw({...rawInput,findings:[finding]}).item,e=Object.values(store.snapshot().events)[0];
 store.upsertRaw({...rawInput,externalId:'facebook:post:9999999999999999',findings:[{...finding,canonicalKey:'unrelated:same-title'}]});
 const before=store.snapshot(),row=store.sourceItems({source:'facebook',externalIds:[rawInput.externalId]})[0];
 assert.equal(row.raws[0].id,r.id);assert.deepEqual(row.raws[0].memberIds,['child1']);assert.equal(row.raws[0].sourceUrl,rawInput.sourceUrl);
 assert.equal(row.events.length,1);assert.equal(row.events[0].id,e.id);assert.equal(row.events[0].canonicalKey,finding.canonicalKey);assert.equal(row.events[0].calendar,null);assert.equal(row.events[0].detailsRead,false);assert.deepEqual(row.events[0].read,{command:'event',args:[e.id]});assert.equal(row.reading.contentRead,false);
 row.events[0].members.push('not-a-family-choice');row.raws[0].memberIds.push('not-a-source-review');
 assert.deepEqual(store.snapshot(),before,'lookup and edits to its returned metadata must not change review, calendar or family choices');
 assert.deepEqual(store.sourceItems({source:'facebook',externalIds:['facebook:post:0000000000000000']})[0].events,[]);
}));
test('a merged source points only to the retained event, while the alias stays recoverable',()=>fixture(store=>{
 const r=store.upsertRaw({...rawInput,findings:[finding,{...finding,canonicalKey:'synthetic:duplicate'}]}).item;
 const [a,b]=Object.values(store.snapshot().events);store.linkCalendar(a.id,{calendarId:'synthetic',eventId:'kept-google-id',eventUrl:'https://www.google.com/calendar/event?eid=synthetic',fingerprint:a.fingerprint});
 const records=[store.event(a.id),store.event(b.id)],sha=e=>createHash('sha256').update(JSON.stringify(e)).digest('hex');
 store.mergeEvents({targetId:a.id,eventIds:[b.id],googleEventId:'kept-google-id',expectedEvents:Object.fromEntries(records.map(e=>[e.id,sha(e)]))});
 const row=store.sourceItems({source:'facebook',externalIds:[rawInput.externalId]})[0];assert.equal(row.raws[0].id,r.id);assert.equal(row.events.length,1);assert.equal(row.events[0].id,a.id);assert.equal(row.events[0].calendar.eventId,'kept-google-id');assert.equal(store.eventHistory(b.id).mergedInto,a.id);
}));
