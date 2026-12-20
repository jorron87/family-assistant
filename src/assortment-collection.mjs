import {randomUUID,createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,appendFileSync,writeFileSync,renameSync,statSync,openSync,closeSync,fsyncSync} from 'node:fs';
import {join} from 'node:path';
import {encrypt,decrypt,loadKey} from './crypto.mjs';
import {assortmentConfig} from './shopping-assortment.mjs';
import {productResult,sesumUrl} from './shopping-sesum.mjs';
import {journalLines} from './journal-lines.mjs';

const hash=v=>createHash('sha256').update(v).digest('hex'),unique=a=>[...new Set(a)];
const terminal=job=>job?.status==='complete'||job?.status==='unavailable';
const chains=['KIWI','REMA_1000','COOP_EXTRA','MENY_NO','SPAR_NO','ODA_NO','EUROPRIS_NO','COOP_OBS','COOP_PRIX','COOP_MEGA','JOKER_NO','BUNNPRIS','MATKROKEN'];
// The extension manifest also changes for unrelated collectors. The 1.x
// catalogue protocol is compatible from the first singular-count fix onward.
export function supportsSesumCatalogue(version){
 const match=/^1\.(\d+)\.(\d+)$/.exec(version??'');
 return !!match&&(Number(match[1])>9||Number(match[1])===9&&Number(match[2])>=1);
}
export function sesumCatalogueUrl(value){
 const u=new URL(value);if(u.origin!=='https://www.sesum.no'||u.username||u.password||u.hash||!/^\/kategori(?:\/[1-9]\d*(?:-[^/?#]+)?)?\/?$/.test(u.pathname))throw Error('Invalid Sesum public catalogue URL.');
 for(const [k,v] of u.searchParams)if(!['side','page','visning'].includes(k)||(k==='visning'?v!=='alle':! /^[1-9]\d{0,7}$/.test(v))||u.searchParams.getAll(k).length!==1)throw Error('Filtered/invalid Sesum catalogue URL.');
 if(u.searchParams.has('side')&&u.searchParams.has('page'))throw Error('Conflicting catalogue pagination parameters.');
 u.searchParams.sort();return u.href;
}
export function kassalNextPage(result,page){
 const rows=Array.isArray(result.data)?result.data:result.data?.products;if(!Array.isArray(rows)||rows.length>100)throw Error('Invalid Kassal page rows.');
 const links=result.links??result.data?.links,meta=result.meta??result.data?.meta;
 let next;
 if(links&&Object.hasOwn(links,'next')){
  if(links.next===null)next=null;
  else{const u=new URL(links.next);if(u.origin!=='https://kassal.app'||u.pathname!=='/api/v1/products'||u.username||u.password||u.hash)throw Error('Unexpected Kassal pagination URL.');
   for(const [key,value] of u.searchParams)if(!['page','size','unique','sort'].includes(key)||key==='unique'&&value!=='0'||key==='size'&&value!=='100'||key==='sort'&&value!=='date_asc')throw Error('Kassal pagination changed catalogue scope.');
   next=Number(u.searchParams.get('page'));if(next!==page+1)throw Error('Kassal pagination repeated/skipped a page.');}
 }else if(Number.isSafeInteger(meta?.last_page)&&Number.isSafeInteger(meta?.current_page)&&meta.current_page===page&&meta.last_page>=page)next=page===meta.last_page?null:page+1;
 else throw Error('Kassal has no explicit catalogue pagination/end receipt.');
 if(next!==null&&!rows.length)throw Error('Kassal empty intermediate page.');
 return {next,rows,total:Number.isSafeInteger(meta?.total)?meta.total:null};
}

/** Durable, bounded code-only enumeration; never starts an agent or a cart. */
export function createAssortmentCollection({dataDir,config={},kassal,receiveSesum,receiveKassal,receiveCategories=()=>{},receiveUnavailable=()=>{},reuseSesum=()=>[],categoryIsLeaf=()=>false,now=()=>new Date(),encryptionKey,checkpointBytes=16*1024*1024}={}){
 config=assortmentConfig(config);const file=join(dataDir,'assortment-collection.json.enc'),journal=join(dataDir,'assortment-collection.transactions.enc.jsonl'),dirtyJobs=new Set();let state,key=encryptionKey,busy=false,lastSavedJobIds;
 const clock=()=>new Date(now()).getTime();let loadFailure;
 const stamp=()=>[file,journal].map(p=>{try{const s=statSync(p);return s.size+':'+s.mtimeMs;}catch(e){if(e.code==='ENOENT')return '';throw e;}}).join('|');
 function checkpoint(){
  if(!existsSync(journal)||statSync(journal).size<checkpointBytes)return;
  const temp=file+'.'+randomUUID()+'.tmp',fd=openSync(temp,'wx');
  try{writeFileSync(fd,encrypt(Buffer.from(JSON.stringify(state)),key));fsyncSync(fd);}finally{closeSync(fd);}
  // Snapshot first: replay of the retained old journal is idempotent if the
  // process stops before the rename. Keep the original encrypted records.
  renameSync(temp,file);renameSync(journal,journal+'.checkpoint-'+state.revision+'-'+randomUUID()+'.bak');
 }
 function load(){
  if(!state&&loadFailure?.stamp===stamp())throw loadFailure.error;
  try{
  if(state)return;key??=loadKey(dataDir);state=existsSync(file)?JSON.parse(decrypt(readFileSync(file),key)): {version:1,runId:null,sesum:{jobs:{}},kassal:{page:1,pages:{},complete:false},history:[],revision:0};if(state.version!==1)throw Error('Unknown assortment collection version.');state.revision??=0;
  if(existsSync(journal)){for(const line of journalLines(journal))if(line){const patch=JSON.parse(decrypt(Buffer.from(line,'base64'),key));if(patch.revision<=state.revision)continue;if(patch.revision!==state.revision+1)throw Error('Catalogue collection transaction gap.');if(patch.meta.runId!==state.runId)state.sesum={jobs:{}};const meta={...patch.meta};if(meta.bootstrap&&!Object.hasOwn(meta.bootstrap,'jobIds'))meta.bootstrap={...state.bootstrap,...meta.bootstrap};Object.assign(state,meta);state.kassal=patch.kassal;state.history=patch.history;state.sesum.pauseUntil=patch.pauseUntil;state.sesum.failureStreak=patch.failureStreak??0;Object.assign(state.sesum.jobs,patch.jobs);state.revision=patch.revision;}}
  checkpoint();
  lastSavedJobIds=state.bootstrap?.jobIds;
  if(state.planVersion!==4){
   state.planVersion=4;const changed=[];
   for(const job of Object.values(state.sesum.jobs))if(job.kind==='catalogue'&&job.category!=='index'){
    const u=new URL(catalogueJobUrl(job.url)),singularFix=job.error==='unrecognized_schema'&&job.errors?.includes('catalogue_count_mismatch')&&job.collectorVersion!=='sesum-collector-1.9.1';if(u.href===job.url&&!singularFix)continue;
    (job.retryHistory??=[]).push({at:new Date(clock()).toISOString(),url:job.url,status:job.status,error:job.error??null,reason:'canonical-native-category-v3'});job.url=u.href;
    if(['unrecognized_schema','network_error'].includes(job.error)){job.status='pending';job.retryAt=null;job.deliveredUntil=null;job.attempts=0;}changed.push(job);
   }
   if(state.runId)save(...changed);
  }
  }catch(error){state=undefined;dirtyJobs.clear();loadFailure={stamp:stamp(),error};throw error;}
 }
 function save(...jobs){
  for(const job of jobs)dirtyJobs.add(job.id);
  const {runId,startedAt,paused,validationRemaining,planVersion,bootstrap}=state;
  const compactBootstrap=bootstrap?{...bootstrap,jobIds:bootstrap.jobIds===lastSavedJobIds?undefined:bootstrap.jobIds}:bootstrap;
  const patch={revision:state.revision+1,meta:{runId,startedAt,paused,validationRemaining,planVersion,bootstrap:compactBootstrap},kassal:state.kassal,history:state.history,pauseUntil:state.sesum.pauseUntil??null,failureStreak:state.sesum.failureStreak??0,jobs:Object.fromEntries([...dirtyJobs].map(id=>[id,state.sesum.jobs[id]]))};
  mkdirSync(dataDir,{recursive:true});appendFileSync(journal,encrypt(Buffer.from(JSON.stringify(patch)),key).toString('base64')+'\n');state.revision++;dirtyJobs.clear();lastSavedJobIds=state.bootstrap?.jobIds;checkpoint();
 }
 function catalogueJobUrl(value){const u=new URL(sesumCatalogueUrl(value)),id=u.pathname.match(/^\/kategori\/(\d+)/)?.[1];if(id){if(categoryIsLeaf(id)||u.searchParams.has('side')||u.searchParams.has('page'))u.searchParams.delete('visning');else u.searchParams.set('visning','alle');}u.searchParams.sort();return u.href;}
 function add(kind,url){url=kind==='catalogue'?sesumCatalogueUrl(url):sesumUrl(url,'product');const u=new URL(url),category=u.pathname.match(/^\/kategori\/(\d+)/)?.[1]??'index';if(kind==='catalogue'&&category!=='index'){url=catalogueJobUrl(url);}const identity=kind==='product'?u.pathname.match(/^\/produkt\/(\d+)/)[1]:category+':'+(u.searchParams.get('side')??u.searchParams.get('page')??1),id=hash(kind+identity);if(!state.sesum.jobs[id]){state.sesum.jobs[id]={id,kind,url,...(kind==='catalogue'?{category}:{}),status:'pending',attempts:0};dirtyJobs.add(id);}return state.sesum.jobs[id];}
 function start({validationReads=null}={}){load();if(validationReads!==null&&(!Number.isInteger(validationReads)||validationReads<1||validationReads>8))throw Error('Validation must be bounded to 1–8 source reads.');if(!config.enabled)throw Error('Assortment mode disabled.');if(state.runId&&!status().collectionComplete)throw Error('Existing catalogue sweep is unfinished; resume it instead.');if(state.runId)state.history.push({runId:state.runId,startedAt:state.startedAt,sesumJobs:Object.keys(state.sesum.jobs).length,kassalPages:Object.keys(state.kassal.pages).length});state.runId='assortment-'+randomUUID();state.startedAt=new Date(clock()).toISOString();state.paused=false;state.validationRemaining=validationReads;state.bootstrap=null;state.sesum={jobs:{}};state.kassal={page:1,pages:{},complete:false};add('catalogue','https://www.sesum.no/kategori');save();return status();}
 const paused=()=>!config.enabled||!config.collectionEnabled||!state.runId||state.paused===true||state.validationRemaining===0;
 function bootstrap({productUrls=[],categoryUrls=[],leafSelection=false,coveredCategories=null,fullStartedAt=null}={}){
  load();if(!config.enabled||!Array.isArray(productUrls)||productUrls.length>500||!Array.isArray(categoryUrls)||categoryUrls.length>100)throw Error('Select at most 500 exact known Sesum product URLs.');
  if(state.bootstrap?.status==='collecting')throw Error('Existing selected catalogue collection is unfinished; resume it instead.');
  const urls=unique(productUrls.map(url=>sesumUrl(url,'product')));if(!state.runId)start({validationReads:1});
  const root=add('catalogue','https://www.sesum.no/kategori'),jobs=[root,...urls.map(url=>add('product',url)),...unique(categoryUrls.map(sesumCatalogueUrl)).map(url=>add('catalogue',url))];
  for(const job of jobs)if(job.kind==='catalogue'||job.status==='unavailable'||!job.categoryReceipt)reset(job,'native-category-bootstrap');
  const startedAt=new Date(clock()).toISOString();
  state.bootstrap={leafSelection,mode:categoryUrls.length?'selected-categories':'representatives',jobIds:jobs.map(j=>j.id),startedAt,status:'collecting',...(coveredCategories?{categoryIds:coveredCategories,fullStartedAt:fullStartedAt??startedAt}:{})};state.validationRemaining=null;state.paused=false;finishBootstrap();save(...jobs);return status();
 }
 function pause(){load();state.paused=true;if(state.bootstrap)state.bootstrap.manuallyPaused=true;save();return status();}
 function resume(){load();if(!state.runId)throw Error('Start an explicit catalogue sweep first.');if(state.bootstrap&&state.bootstrap.status!=='collecting')throw Error('Selected catalogue collection has ended; start a new explicit selection.');state.paused=false;state.validationRemaining=null;if(state.bootstrap)delete state.bootstrap.manuallyPaused;save();return status();}
 function validate({validationReads=1,jobIds=[],productRedirects=[]}={}){
  load();if(Date.parse(state.sesum.pauseUntil)>clock())throw Error('Wait for the active Sesum source pause.');if(!state.runId||!Number.isInteger(validationReads)||validationReads<1||validationReads>8||!Array.isArray(jobIds)||jobIds.length>8||jobIds.some(id=>!Object.hasOwn(state.sesum.jobs,id)||terminal(state.sesum.jobs[id])))throw Error('Select a bounded validation budget and explicit unfinished source jobs.');
  const jobs=jobIds.map(id=>state.sesum.jobs[id]),redirects=new Map(),at=clock();
  if(!Array.isArray(productRedirects)||productRedirects.length>jobs.length)throw Error('Unexpected product redirects.');
  for(const {jobId,from,location,httpStatus,observedAt} of productRedirects){
   const job=state.sesum.jobs[jobId];
   if(!jobs.includes(job)||job.kind!=='product'||job.error!=='network_error'||job.url!==from||redirects.has(jobId)||
      Date.parse(job.deliveredUntil)>at||job.pending||job.pendingUnavailable||![301,308].includes(httpStatus)||
      typeof observedAt!=='string'||!Number.isFinite(Date.parse(observedAt))||Date.parse(observedAt)>at||
      typeof location!=='string'||!location.trim())throw Error('Expected an observed permanent redirect for this unfinished product.');
   const to=sesumUrl(new URL(location,from).href,'product');
   if(to===from||new URL(to).pathname.match(/^\/produkt\/(\d+)/)[1]!==new URL(from).pathname.match(/^\/produkt\/(\d+)/)[1])throw Error('Product redirect must retain the native identity.');
   redirects.set(jobId,{from,to,httpStatus,observedAt});
  }
  for(const job of jobs){
   const redirect=redirects.get(job.id);
   (job.retryHistory??=[]).push({at:new Date(at).toISOString(),error:job.error??null,errors:job.errors??[],attempts:job.attempts,...(redirect?{redirect}:{})});
   if(redirect)job.url=redirect.to;
   else job.retryAt=null;
   job.status='pending';job.attempts=0;job.deliveredUntil=null;
  }
  state.validationRemaining=validationReads;state.paused=false;state.sesum.pauseUntil=null;save(...jobs);return status();
 }
 function consumeRead(){if(state.validationRemaining!=null){state.validationRemaining=Math.max(0,state.validationRemaining-1);if(!state.validationRemaining)state.paused=true;}}
 function reset(job,reason){(job.receiptHistory??=[]).push({status:job.status,fetchedAt:job.fetchedAt??null,error:job.error??null,rescanReason:reason,productJobIds:job.kind==='catalogue'?job.productJobIds:undefined,total:job.total});job.status='pending';job.attempts=0;job.retryAt=null;job.deliveredUntil=null;delete job.error;delete job.errors;delete job.reusedObservation;dirtyJobs.add(job.id);}
 function listingMismatches(jobs){const categories=new Map();for(const job of jobs)if(job.kind==='catalogue'&&job.category!=='index'){const row=categories.get(job.category)??{totals:new Set(),products:new Set(),pending:false};if(Number.isSafeInteger(job.total))row.totals.add(job.total);for(const id of job.productJobIds??[])row.products.add(id);if(job.status!=='complete')row.pending=true;categories.set(job.category,row);}return [...categories].filter(([,r])=>!r.pending&&(r.totals.size!==1||!r.totals.has(r.products.size))).map(([category,r])=>({category,observedProducts:r.products.size,reportedTotals:[...r.totals]}));}
 function reconcileListings(){if(state.bootstrap?.status!=='collecting'||state.bootstrap.mode!=='selected-categories')return;const jobs=state.bootstrap.jobIds.map(id=>state.sesum.jobs[id]);const mismatches=listingMismatches(jobs);for(const gap of mismatches){state.bootstrap.reconciliationRounds??={};const round=state.bootstrap.reconciliationRounds[gap.category]??0;if(round>=2)continue;state.bootstrap.reconciliationRounds[gap.category]=round+1;for(const job of jobs)if(job.kind==='catalogue'&&job.category===gap.category)reset(job,'listing-count-reconciliation');}state.bootstrap.countMismatches=listingMismatches(jobs);}
 function finishBootstrap(){reconcileListings();if(state.bootstrap?.status==='collecting'&&state.bootstrap.jobIds.every(id=>terminal(state.sesum.jobs[id]))){const missing=state.bootstrap.jobIds.filter(id=>{const j=state.sesum.jobs[id];return j.status==='unavailable'?false:j.kind==='catalogue'?j.category==='index'&&!j.categoryTreeReceipt:!j.categoryReceipt;});state.bootstrap.status=state.bootstrap.countMismatches?.length?'listing-count-mismatch':missing.length?'category-metadata-missing':'complete';state.bootstrap.missingCategoryReceipts=missing;state.bootstrap.finishedAt=new Date(clock()).toISOString();state.paused=true;}}
 // Slow down only for denials that are still recent and not yet followed by a
 // successful read of the same page; an old, recovered 403 must not throttle
 // every later sweep. The base pace stays gentle on the public source.
 const DENIAL_WINDOW_MS=6*3600000,BASE_SPACING_MS=3000;
 function sourceSpacing(){const at=clock();const denials=Object.values(state.sesum.jobs).filter(j=>{const f=j.lastFailure;return f&&['auth_required','rate_limited'].includes(f.code)&&at-Date.parse(f.observedAt)<=DENIAL_WINDOW_MS&&!(j.status==='complete'&&Date.parse(j.fetchedAt)>=Date.parse(f.observedAt));}).reduce((n,j)=>n+Math.max(1,j.attempts??1),0);return denials?Math.min(30000,6000*2**Math.min(denials-1,3)):BASE_SPACING_MS;}
 // Compare one more product in each selected leaf before working down any
 // single large shelf. Only actual listing edges belonging to this run count.
 function leafProducts(ready){
  const selected=state.bootstrap.jobIds.map(id=>state.sesum.jobs[id]);
  const byCategory=new Map(),ranks=new Map(),readyIds=new Set(ready.map(j=>j.id));
  for(const list of selected){
   if(list.kind!=='catalogue'||list.category==='index'||!list.productJobIds)continue;
   if(!byCategory.has(list.category))byCategory.set(list.category,new Set());
   for(const id of list.productJobIds)byCategory.get(list.category).add(id);
  }
  for(const ids of byCategory.values()){
   let position=0;
   for(const id of ids)if(terminal(state.sesum.jobs[id]))position++;
   for(const id of ids)if(readyIds.has(id)){
    ranks.set(id,Math.min(ranks.get(id)??Infinity,position));
    position++;
   }
  }
  return ready.sort((a,b)=>a.attempts-b.attempts||(ranks.get(a.id)??Infinity)-(ranks.get(b.id)??Infinity));
 }
 function work({peek=false,priorityProducts=[]}={}){
  load();if(paused())return {enabled:false,jobs:[],reason:'assortment-collection-paused'};
  reconcileListings();if(dirtyJobs.size)save();
  const at=clock(),jobs=Object.values(state.sesum.jobs),changed=[];
  for(const job of jobs)if(job.kind==='catalogue'&&!(Date.parse(job.deliveredUntil)>at)){const url=catalogueJobUrl(job.url);if(url!==job.url){(job.retryHistory??=[]).push({at:new Date(at).toISOString(),url:job.url,status:job.status,error:job.error??null,reason:'canonical-native-category-v3'});job.url=url;if(['unrecognized_schema','network_error'].includes(job.error)){job.status='pending';job.attempts=0;job.retryAt=null;}changed.push(job);}}
  if(changed.length)save(...changed);
  if(jobs.some(j=>Date.parse(j.deliveredUntil)>at))return {enabled:true,runId:state.runId,jobs:[],reason:'active-source-batch'};
  if(Date.parse(state.sesum.pauseUntil)>at)return {enabled:true,runId:state.runId,jobs:[],pauseUntil:state.sesum.pauseUntil};
  const bootstrapKeys=state.bootstrap?new Set(state.bootstrap.jobIds):null;
  const ready=jobs.filter(j=>(!bootstrapKeys||bootstrapKeys.has(j.id))&&!terminal(j)&&j.attempts<3&&!(Date.parse(j.retryAt)>at)).sort((a,b)=>a.attempts-b.attempts);
  // Enumerate and consume products together, rather than allowing either a
  // huge listing frontier or a product backlog to starve the other.
  const listings=ready.filter(j=>j.kind==='catalogue'),products=ready.filter(j=>j.kind==='product');
  const budget=Math.min(state.validationRemaining??8,state.sesum.pauseUntil?1:bootstrapKeys?8:4);
  let selected;
  if(state.bootstrap?.leafSelection){
   const front=Math.min(listings.length,Math.max(Math.ceil(budget/2),budget-products.length));
   const ordered=leafProducts(products);
   if(priorityProducts.length){
    // Reorder only work already due in this selection. The last listing
    // locates a shelf, but only a new listing admits products for this sweep.
    const rank=new Map(priorityProducts.map((id,i)=>[hash('product'+id),i]));
    const priority=j=>j.kind==='product'?rank.get(j.id)??Infinity:
      (j.productJobIds??[]).reduce((min,id)=>Math.min(min,rank.get(id)??Infinity),Infinity);
    const compare=(a,b)=>a.attempts-b.attempts||priority(a)-priority(b);
    listings.sort(compare);ordered.sort(compare);
   }
   selected=[...listings.slice(0,front),...ordered.slice(0,budget-front)];
  }else selected=(bootstrapKeys?[...listings,...products]:[...listings.slice(0,2),...products.slice(0,2)]).slice(0,budget);
  if(!peek&&selected.length){for(const j of selected)j.deliveredUntil=new Date(at+180000).toISOString();save(...selected);}
  return {enabled:true,runId:state.runId,jobs:selected.map(({id,kind,url})=>({id,kind,url,familyIds:[],publicCatalogue:true})),limits:{minSpacingMs:sourceSpacing(),cycleCalls:bootstrapKeys?8:4}};
 }
 async function receive(input){
  load();if(busy)throw Error('Assortment collection receipt in progress.');busy=true;
  try{
   if(input.runId!==state.runId||!Object.hasOwn(state.sesum.jobs,input.jobId))throw Error('Unknown assortment source job.');
   const job=state.sesum.jobs[input.jobId];if(terminal(job))return {accepted:true,duplicate:true};
   if(typeof input.fetchedAt!=='string'||!Number.isFinite(Date.parse(input.fetchedAt))||Date.parse(input.fetchedAt)>clock()+60000)throw Error('Invalid source fetch time.');
   const result=input.result;
   job.collectorVersion=typeof input.collectorVersion==='string'?input.collectorVersion.slice(0,100):null;job.collectorBuild=typeof input.collectorBuild==='string'?input.collectorBuild.slice(0,100):null;
   consumeRead();save(job);
   if(job.kind==='product'&&input.status==='error'&&['http_404','http_410'].includes(input.error?.code)){
    job.pendingUnavailable={id:new URL(job.url).pathname.match(/^\/produkt\/(\d+)/)[1],sourceUrl:job.url,statusCode:Number(input.error.code.slice(5)),observedAt:input.fetchedAt};save(job);await receiveUnavailable(job.pendingUnavailable);finishUnavailable(job);return {accepted:true,status:'unavailable'};
   }
   let product,invalidProduct;
   if(job.kind==='product'&&input.status==='ok'&&result?.ok===true&&result.kind===job.kind){
    // A rejected source document must not strand every subsequent job in
    // the batch. Storage/callback errors below still propagate for replay.
    try{product=productResult(result,job,chains,new Date(Math.min(clock(),Date.parse(input.fetchedAt))),{isolateFuturePrices:true});}
    catch(error){invalidProduct=error.message||'Invalid product receipt';}
   }
   if(invalidProduct||input.status!=='ok'||result?.ok!==true||result.kind!==job.kind){
    job.attempts++;
    job.status=job.attempts>=3?'blocked':'partial';
    job.error=invalidProduct?'invalid-product-receipt':input.error?.code??result?.errors?.[0]??'incomplete-source-receipt';
    job.errors=(invalidProduct?[invalidProduct]:result?.errors??[]).slice(0,20).map(s=>String(s).slice(0,500));
    const at=clock(),error=input.error??{},denied=['auth_required','rate_limited'].includes(job.error);
    const httpStatus=Number.isInteger(error.httpStatus)&&error.httpStatus>=400&&error.httpStatus<=599?error.httpStatus:null;
    const header=error.sourceRetryAfterMs;
    const sourceDelay=httpStatus!==null&&Number.isSafeInteger(header)&&header>=0&&Number.isFinite(new Date(at+header).getTime())?header:null;
    const legacyDelay=Number.isFinite(error.retryAfterMs)?Math.min(86400000,Math.max(0,error.retryAfterMs)):0;
    const servicePause=denied||sourceDelay!==null&&httpStatus>=500;
    const streak=servicePause?(state.sesum.failureStreak??0)+1:0;
    // A missing header on a legacy receipt is unknown. In a new receipt the
    // browser records its exact HTTP status and explicitly reports absence.
    const confirmedAuth=job.error==='auth_required'&&[401,403].includes(httpStatus)&&header===null;
    const fallback=confirmedAuth?Math.min(60,10*2**Math.min(streak-1,3))*60000:30*60000;
    const delay=sourceDelay!==null?Math.max(60000,sourceDelay):Math.max(fallback,legacyDelay);
    job.retryAt=new Date(at+delay).toISOString();
    job.deliveredUntil=null;
    job.lastFailure={observedAt:input.fetchedAt,code:job.error,httpStatus,sourceRetryAfterMs:sourceDelay,
     waitBasis:sourceDelay!==null?'source-retry-after':httpStatus!==null?'local-backoff':'legacy-backoff',retryAt:job.retryAt};
    if(servicePause){state.sesum.failureStreak=streak;state.sesum.pauseUntil=new Date(Math.max(Date.parse(state.sesum.pauseUntil)||0,at+delay)).toISOString();}
    save(job);return {accepted:true,status:job.status,retryAt:job.retryAt};
   }
   if(job.kind==='catalogue'){
    if(sesumCatalogueUrl(result.sourceUrl)!==job.url||!Array.isArray(result.productUrls)||!Array.isArray(result.categoryUrls)||!Array.isArray(result.nextUrls)||result.filtersVerified!==true||result.errors?.length)throw Error('Unproven full Sesum catalogue receipt.');
    const products=unique(result.productUrls.map(u=>sesumUrl(u,'product'))),categories=unique(result.categoryUrls.map(sesumCatalogueUrl)),next=unique(result.nextUrls.map(sesumCatalogueUrl));
    if(products.length+categories.length+next.length>10000||!result.endReached&&!next.length)throw Error('Catalogue end is unproven.');
    for(const url of next){if(new URL(url).pathname!==new URL(job.url).pathname||Number(new URL(url).searchParams.get('side')??new URL(url).searchParams.get('page'))<=Number(new URL(job.url).searchParams.get('side')??new URL(job.url).searchParams.get('page')??1))throw Error('Catalogue pagination cycle/scope change.');}
    // Child category edges can legitimately return to ancestors. Native IDs
    // and URL jobs are deduplicated; category links never imply equivalence.
    job.productJobIds=products.map(u=>{const product=add('product',u);if(job.category!=='index'){product.sourceCategories??=[];if(!product.sourceCategories.some(c=>c.id===job.category)){product.sourceCategories.push({id:job.category,name:result.categoryName??null,url:job.url,observedAt:input.fetchedAt});dirtyJobs.add(product.id);}}return product.id;});job.childJobIds=unique([...categories,...next]).filter(u=>u!==job.url).map(u=>add('catalogue',u).id);job.endReached=result.endReached===true;job.total=result.total??null;
    if(state.bootstrap?.status==='collecting'&&state.bootstrap.mode==='selected-categories'&&state.bootstrap.jobIds.includes(job.id)&&job.category!=='index'){
     const nextIds=next.map(u=>{const page=add('catalogue',u);if(!state.bootstrap.jobIds.includes(page.id)&&page.status==='complete')reset(page,'new-selected-page-refresh');return page.id;});state.bootstrap.jobIds=unique([...state.bootstrap.jobIds,...job.productJobIds,...nextIds]);
     job.pendingMemberships={productIds:products.map(u=>new URL(u).pathname.match(/^\/produkt\/(\d+)/)[1]),category:{id:job.category,name:result.categoryName??null,url:job.url},observedAt:input.fetchedAt};save(job);
     await replayMemberships(job);
    }
    if(result.categories?.length){if(job.category==='index'&&result.categories.length!==result.total)throw Error('Incomplete native category tree.');job.pendingCategories={categories:result.categories,completeTree:job.category==='index',fetchedAt:input.fetchedAt,sourceUrl:job.url};save(job);await receiveCategories(job.pendingCategories);delete job.pendingCategories;job.categoryTreeReceipt=true;}
   }else{
    // Save the complete validated source receipt before callback. On failure
    // the same idempotent native observation is replayed, never refetched.
    job.pending={familyIds:[],fetchedAt:input.fetchedAt,products:[{...product,sourceCategories:job.sourceCategories??[]}]};save(job);
    await receiveSesum(job.pending);delete job.pending;
    job.categoryReceipt=Array.isArray(product.categoryPathIds)&&product.categoryPathIds.length>0;
   }
   if(state.sesum.pauseUntil&&Date.parse(input.fetchedAt)>=Date.parse(state.sesum.pauseUntil)){
    state.sesum.pauseUntil=null;state.sesum.failureStreak=0;
   }
   // A successful read resolves an earlier failure; keep it only as history.
   if(job.error){(job.resolvedErrors??=[]).push({code:job.error,lastFailure:job.lastFailure??null,resolvedAt:input.fetchedAt});if(job.resolvedErrors.length>10)job.resolvedErrors.splice(0,job.resolvedErrors.length-10);delete job.error;job.errors=[];}
   job.status='complete';job.deliveredUntil=null;job.fetchedAt=input.fetchedAt;
   finishBootstrap();
   save(job);return {accepted:true,status:'complete'};
  }finally{busy=false;}
 }
 async function replayMemberships(job){
  const receipt=job.pendingMemberships,reused=new Set(await reuseSesum(receipt));
  for(const nativeId of reused){const product=state.sesum.jobs[hash('product'+nativeId)];if(product){product.status='complete';product.categoryReceipt=true;product.categoryObservedAt=receipt.observedAt;product.reusedObservation=true;product.deliveredUntil=null;dirtyJobs.add(product.id);}}
  for(const nativeId of receipt.productIds)if(!reused.has(nativeId)){const product=state.sesum.jobs[hash('product'+nativeId)];if(product?.status==='unavailable'&&Date.parse(receipt.observedAt)>Date.parse(product.unavailableReceipt?.observedAt??''))reset(product,'product-reappeared-in-source-listing');else if(product?.status==='complete'&&!(Date.parse(product.fetchedAt??'')>=Date.parse(state.bootstrap?.startedAt??receipt.observedAt)))reset(product,'price-current-observation-not-reusable');}
  delete job.pendingMemberships;save(job);
 }
 function finishUnavailable(job){job.unavailableReceipt=job.pendingUnavailable;(job.availabilityHistory??=[]).push(job.pendingUnavailable);delete job.pendingUnavailable;job.status='unavailable';job.deliveredUntil=null;job.retryAt=null;job.fetchedAt=job.unavailableReceipt.observedAt;finishBootstrap();save(job);}
 async function step(){
  load();if(busy)return {busy:true};busy=true;
  try{
   for(const job of Object.values(state.sesum.jobs))if(job.pendingUnavailable){await receiveUnavailable(job.pendingUnavailable);finishUnavailable(job);return {replayedUnavailable:true};}
   for(const job of Object.values(state.sesum.jobs))if(job.pendingMemberships){const fetchedAt=job.pendingMemberships.observedAt;await replayMemberships(job);job.fetchedAt=fetchedAt;job.status='complete';job.deliveredUntil=null;finishBootstrap();save(job);return {replayedMemberships:true};}
   for(const job of Object.values(state.sesum.jobs))if(job.pendingCategories){const receipt=job.pendingCategories;await receiveCategories(receipt);delete job.pendingCategories;job.categoryTreeReceipt=true;job.status='complete';job.fetchedAt=receipt.fetchedAt;job.deliveredUntil=null;finishBootstrap();save(job);return {replayedCategories:true};}
   for(const job of Object.values(state.sesum.jobs))if(job.pending){const receipt=job.pending;await receiveSesum(receipt);job.categoryReceipt=receipt.products[0]?.categoryPathIds?.length>0;delete job.pending;job.status='complete';job.fetchedAt=receipt.fetchedAt;job.deliveredUntil=null;finishBootstrap();save(job);return {replayed:true};}
   const cursor=state.kassal;if(config.familySource==='sesum')return status();if(paused()&&!cursor.pending)return {paused:true};if(cursor.complete||!cursor.pending&&Date.parse(cursor.retryAt)>clock())return status();
   if(!kassal?.status().configured)return {blocked:true,reason:'kassal-not-configured'};
   try{
    let result=cursor.pending;if(!result){consumeRead();save();result=await kassal.catalogue({page:cursor.page,size:100});}const parsed=kassalNextPage(result,cursor.page),digest=hash(JSON.stringify(parsed.rows.map(r=>[r.store?.code,r.id])));
    if(parsed.rows.length&&Object.values(cursor.pages).some(r=>r.identityDigest===digest))throw Error('Repeated Kassal catalogue page; no cursor progress.');
    cursor.pending=result;save();await receiveKassal(result);
    cursor.pages[cursor.page]={identityDigest:digest,rows:parsed.rows.length,next:parsed.next,total:parsed.total,fetchedAt:result.fetchedAt};delete cursor.pending;delete cursor.error;delete cursor.retryAt;
    cursor.complete=parsed.next===null;if(parsed.next)cursor.page=parsed.next;save();return {page:cursor.page,complete:cursor.complete,observed:parsed.rows.length};
   }catch(error){cursor.error=String(error.message).slice(0,500);cursor.retryAt=new Date(clock()+30*60000).toISOString();save();return {blocked:true,reason:cursor.error,retryAt:cursor.retryAt};}
  }finally{busy=false;}
 }
 function status(){
  load();const jobs=Object.values(state.sesum.jobs),done=jobs.filter(j=>j.status==='complete'),categories=new Map();
  for(const job of jobs)if(job.kind==='catalogue'&&job.category!=='index'){const record=categories.get(job.category)??{totals:new Set(),products:new Set(),pending:false};if(Number.isSafeInteger(job.total))record.totals.add(job.total);for(const key of job.productJobIds??[])record.products.add(key);if(job.status!=='complete')record.pending=true;categories.set(job.category,record);}
  const countMismatches=[...categories].filter(([,r])=>!r.pending&&(r.totals.size!==1||!r.totals.has(r.products.size))).map(([category,r])=>({category,observedProducts:r.products.size,reportedTotals:[...r.totals]}));
  const latest=done.filter(j=>j.fetchedAt&&j.collectorVersion).sort((a,b)=>Date.parse(a.fetchedAt)-Date.parse(b.fetchedAt)).at(-1),selected=state.bootstrap?.jobIds.map(id=>state.sesum.jobs[id]).filter(Boolean)??[],selectedCategories=selected.filter(j=>j.kind==='catalogue'),selectedProducts=selected.filter(j=>j.kind==='product');
  const unavailable=jobs.filter(j=>j.status==='unavailable'),sesumComplete=!!state.runId&&jobs.length>0&&done.length+unavailable.length===jobs.length&&!jobs.some(j=>j.pending||j.pendingUnavailable)&&!countMismatches.length,kassalComplete=state.kassal.complete===true;
  return {enabled:config.enabled,collectionEnabled:config.collectionEnabled,paused:paused(),bootstrap:state.bootstrap?{...state.bootstrap,jobIds:undefined,jobs:state.bootstrap.jobIds.length,categories:{jobs:selectedCategories.length,complete:selectedCategories.filter(j=>j.status==='complete').length},products:{jobs:selectedProducts.length,complete:selectedProducts.filter(j=>j.status==='complete').length,unavailable:selectedProducts.filter(j=>j.status==='unavailable').length,processed:selectedProducts.filter(terminal).length,reused:selectedProducts.filter(j=>j.reusedObservation).length},retainedOutsideScope:jobs.length-selected.length,issues:selected.filter(j=>j.error&&!terminal(j)).slice(0,10).map(j=>({id:j.id,kind:j.kind,url:j.url,status:j.status,error:j.error,retryAt:j.retryAt??null,lastFailure:j.lastFailure??null,errors:j.errors??[],collectorVersion:j.collectorVersion??null})),unavailable:selected.filter(j=>j.status==='unavailable').map(j=>({id:j.id,url:j.url,receipt:j.unavailableReceipt})),remaining:state.bootstrap.jobIds.filter(id=>!terminal(state.sesum.jobs[id])).length}:null,validationRemaining:state.validationRemaining??null,runId:state.runId,startedAt:state.startedAt??null,busy,sesum:{jobs:jobs.length,complete:done.length,unavailable:unavailable.length,remaining:jobs.length-done.length-unavailable.length,blocked:jobs.filter(j=>j.status==='blocked').length,products:jobs.filter(j=>j.kind==='product').length,completeSweep:sesumComplete,countMismatches,issues:jobs.filter(j=>j.error&&!terminal(j)).slice(0,8).map(j=>({id:j.id,kind:j.kind,url:j.url,status:j.status,error:j.error,retryAt:j.retryAt??null,lastFailure:j.lastFailure??null,errors:j.errors??[],collectorVersion:j.collectorVersion??null,collectorBuild:j.collectorBuild??null})),implementationReceipt:latest?{collectorVersion:latest.collectorVersion,collectorBuild:latest.collectorBuild,kind:latest.kind,fetchedAt:latest.fetchedAt}:null,pauseUntil:state.sesum.pauseUntil??null},kassal:{page:state.kassal.page,pagesRead:Object.keys(state.kassal.pages).length,rowsObserved:Object.values(state.kassal.pages).reduce((n,r)=>n+r.rows,0),completeSweep:kassalComplete,error:state.kassal.error??null,retryAt:state.kassal.retryAt??null},collectionComplete:sesumComplete&&(config.familySource==='sesum'||kassalComplete),coverageNote:'A sweep exhausts the source-delivered public catalogue/API pages. It does not prove every retailer SKU, local stock or semantic review completion.'};
 }
 // Categories the current selection has read since its last full sweep.
 function coveredCategories(selection){return selection.categoryIds??unique(selection.jobIds.map(id=>state.sesum.jobs[id]).filter(j=>j?.kind==='catalogue'&&j.category!=='index').map(j=>j.category));}
 function refreshSelected(getCategoryIds){
  load();
  if(!config.enabled||!config.collectionEnabled||config.reviewedPriceRefreshEnabled!==true)return;
  const selection=state.bootstrap;
  if(!selection?.leafSelection||selection.mode!=='selected-categories'||selection.manuallyPaused)return;
  // A category the household just started following is read at once: added to
  // a running sweep, or read alone without moving the daily full sweep.
  const wanted=unique(getCategoryIds().map(String)).filter(id=>/^[1-9]\d{0,9}$/.test(id)),covered=coveredCategories(selection),missing=wanted.filter(id=>!covered.includes(id)).slice(0,20);
  // Three failed reads exhaust a product's budget. If only such network
  // failures remain, the selection can never finish. Roll its selected
  // listings forward without resetting the blocked jobs or declaring success.
  const at=clock();
  if(selection.status==='collecting'&&!busy&&!paused()&&state.validationRemaining==null&&
     wanted.length&&wanted.length<=100&&!(Date.parse(state.sesum.pauseUntil)>at)&&
     at>=Date.parse(selection.fullStartedAt??selection.startedAt)+86400000){
   const jobs=selection.jobIds.map(id=>state.sesum.jobs[id]),remaining=jobs.filter(j=>!terminal(j));
   if(remaining.length&&remaining.every(j=>j.kind==='product'&&j.status==='blocked'&&j.error==='network_error'&&
      j.attempts>=3&&Date.parse(j.retryAt)<=at&&Date.parse(j.lastFailure?.observedAt)+3600000<=at)&&
      !jobs.some(j=>j.pending||j.pendingMemberships||j.pendingCategories||j.pendingUnavailable||Date.parse(j.deliveredUntil)>at)){
    const listings=[add('catalogue','https://www.sesum.no/kategori'),...wanted.map(id=>add('catalogue','https://www.sesum.no/kategori/'+id))];
    for(const job of listings)reset(job,'daily-selected-refresh-with-network-gaps');
    const startedAt=new Date(at).toISOString();
    Object.assign(selection,{startedAt,fullStartedAt:startedAt,categoryIds:wanted,jobIds:[...listings,...remaining].map(j=>j.id),
      countMismatches:[],reconciliationRounds:{},carriedNetworkGaps:remaining.length});
    save(...listings);return;
   }
  }
  if(missing.length&&selection.status==='collecting'){
   const jobs=missing.map(id=>add('catalogue','https://www.sesum.no/kategori/'+id));
   for(const job of jobs)if(job.status!=='pending')reset(job,'newly-selected-category');
   selection.jobIds=unique([...selection.jobIds,...jobs.map(j=>j.id)]);selection.categoryIds=[...covered,...missing];selection.fullStartedAt??=selection.startedAt;save(...jobs);return;
  }
  // Read the household's selected shelves again once a day, counted from the
  // previous start, with an hour's rest after a sweep. A finished sweep with a
  // listing-count or metadata gap is retried by the next sweep, never frozen.
  if(!selection?.leafSelection||selection.mode!=='selected-categories'||selection.status==='collecting'||!selection.finishedAt||selection.manuallyPaused||Date.parse(state.sesum.pauseUntil)>clock())return;
  const anchor=selection.fullStartedAt??selection.startedAt;
  if(clock()<Math.max(Date.parse(anchor)+86400000,Date.parse(selection.finishedAt)+3600000)){
   if(missing.length)bootstrap({leafSelection:true,categoryUrls:missing.map(id=>'https://www.sesum.no/kategori/'+id),coveredCategories:[...covered,...missing],fullStartedAt:anchor});
   return;
  }
  if(wanted.length)bootstrap({leafSelection:true,categoryUrls:wanted.map(id=>'https://www.sesum.no/kategori/'+id),coveredCategories:wanted});
 }
 return {start,work,receive,step,status,pause,resume,validate,bootstrap,refreshSelected};
}
