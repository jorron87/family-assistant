import {readConfig} from './config.mjs';
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { createHash } from "node:crypto";
import { activityCoverage, validateActivityRun } from './activity-coverage.mjs';
import { readJsonArg, slimCompletion, slimReviewQueue, slimResult, slimProfile, slimPhone, buildNext, shoppingOverview } from './cli-lib.mjs';
import { filterShoppingWork } from './shopping-work-batch.mjs';
import { shoppingAgentBatch } from './shopping-agent-jobs.mjs';
import {shoppingProtocol} from './shopping-agent-protocol.mjs';
import {agentManifest,agentContextPages,agentContextSummary} from './shopping-agent-context.mjs';

const base = process.env.FAMILIEN_API ?? "http://127.0.0.1:4318";
const rawArgs = process.argv.slice(2);
const valueOptions=new Set(['--source','--type','--id','--limit','--before']);
const flags = new Set(rawArgs.filter((arg) => /^--[a-z-]+$/.test(arg)));
const [command, ...args] = rawArgs.filter((arg) => !/^--[a-z-]+$/.test(arg)||valueOptions.has(arg));
const json = (arg) => readJsonArg(arg);
const activityConfig = () => readConfig('activity-sources.json');
const outputPath = (path) => { mkdirSync(dirname(path), { recursive: true }); return path; };

const runHelp = () => ({
  usage: 'node src/cli.mjs run FILE',
  reportSaved: false,
  input: 'UTF-8 JSON file (or stdin with FILE=-). Help never saves a report.',
  required: ['scope', 'outcome', 'summary', 'sources'],
  scopes: {alle:'Full source and activity coverage; includes enabled shopping.',kildeendringer:'Actually reviewed source changes; never certifies global source coverage.',familiehandlinger:'Phone submissions and family calendar actions only.',handel:'Shopping only.',lager:'Inventory submissions only.'},
  outcomes: ['ok', 'partial', 'needs_login', 'error', 'continued', 'skipped'],
  incomplete: 'partial, needs_login and error require concrete blockers[] and resumeHint. Unread available work or a large queue is not an external blocker.',
  completion: 'Read completion and activity-queue after actual work. ok needs the completion proof for its scope; continued requires the documented scope-specific checkpoint contract.',
  lifecycle: 'Save while your own lease is active. Verify the returned report id before releasing only your own lease. Help success is not a saved report or completed work.',
  example: {scope:'kildeendringer',outcome:'partial',summary:'Describe actual reviewed changes and saved receipts.',sources:[],blockers:['Describe the actual remaining external blocker.'],resumeHint:'Specify the exact unresolved work and next control condition.'}
});

const sourceItemHelp = () => ({
  usage:'node src/cli.mjs source-item SOURCE EXTERNAL_ID',
  reads:'Previously imported raw source items, not the latest collected payload.',
  current:'Use node src/cli.mjs collected EXTERNAL_ID for the current collector contents.',
  batch:'source-items FILE accepts {source, externalIds:[...]} with at most 500 IDs.',
  example:'node src/cli.mjs source-item spond spond:post:NATIVE_ID'
});

const reviewHelp = () => ({
  usage:'node src/cli.mjs mark-reviewed FILE',
  reviewSaved:false,
  input:'One UTF-8 JSON file containing an object or array. FILE=- reads actual stdin; a JSON argument after - is not stdin. Prefer a file on PowerShell.',
  required:['source','surface','externalId','relevance'],
  relevant:'Import and review the actual source first, including every new document page, profile assessment and required publication receipts. Supply its matching rawId. Do not mark a relevant item irrelevant to avoid this work.',
  missingRaw:'rawId:null for a new relevant source is normal import work, not an external blocker. Read help intake, import the actual read source with its stable externalId, and use the returned item.id.',
  irrelevant:'Use relevance:"irrelevant" and a concrete reviewNote; rawId may be omitted.',
  current:'Read collected EXTERNAL_ID and verify its current token before acknowledging. This command acknowledges a reading; it does not perform that reading.',
  example:{source:'vigilo',surface:'child-example:news',externalId:'vigilo:news:NATIVE_ID',rawId:'ACTUAL_IMPORTED_RAW_ID',relevance:'relevant',reviewNote:'Concrete result of the actual reading and saved receipts.'},
  completion:'Verify the returned receipt. Help saves nothing. Continue available work, save a run report and release only your own lease in finally.'
});

const intakeHelp = () => ({
  usage:'node src/cli.mjs intake FILE',
  rawSaved:false,
  input:'One UTF-8 JSON file. Use the actual source and stable externalId after reading collected contents and every new attachment page. A missing rawId does not mean the source is unavailable.',
  required:['source','externalId','title','body'],
  example:{source:'vigilo',externalId:'vigilo:news:ACTUAL_NATIVE_ID',title:'Actual source title',body:'Actual completely read source text',sourceUrl:'Actual source URL',publishedAt:'Actual source timestamp',memberIds:['CONFIGURED_MEMBER_ID'],findings:[]},
  findings:'Use findings:[] when there is no new actionable finding; preserve an existing equivalent family task instead of duplicating it. A finding requires concrete canonicalKey, members and valid start/end. Never copy example identifiers or invent dates.',
  receipts:'The saved response contains item.id, also in compact CLI output. Keep that rawId, perform profile-review and required original/document/Drive/Calendar work, then mark-reviewed FILE with that rawId and the correct surface. Import alone does not prove reading or completed work.',
  reuse:'For an existing source, use source-item to find its stable rawId and reuse unchanged receipts. Do not create another source ID or publish again merely because the agent has not seen it before.'
});

const leaseHelp = command => ({
  usage:'node src/cli.mjs '+command+(command==='begin-run'?'':' TOKEN'),
  leaseChanged:false,
  operation:command==='begin-run'?'Acquire a lease; read acquired and preserve the returned token privately. Busy grants no ownership.':command==='renew-run'?'Renew only your own still-active lease using its exact token.':'Release only your own still-active lease using its exact token, after saving and verifying the actual run report.',
  safety:'Never read or reuse another invocation\'s token. A raw end-run does not execute an installation-specific report guard. If your invocation started with a deployment lease helper, use that same helper for renewal and finally cleanup.',
  completion:'Help is read-only and is not a lease, report, review or coverage receipt.'
});

const profileReviewHelp = () => ({
  usage:'node src/cli.mjs profile-review RAW_ID FILE',
  profileReviewSaved:false,
  input:'Two arguments: the actual imported rawId, then a UTF-8 JSON file. FILE=- reads actual stdin. A rawId alone is not a review payload.',
  example:{facts:[],note:'Describe the actual assessment of this completely read source against the current household profile.'},
  semantics:'An empty facts array means the actually reviewed source adds no durable profile facts. It is not permission to skip reading or erase existing household choices.',
  lifecycle:'A local argument error is repairable: save the assessment file and repeat with RAW_ID FILE under the same owned lease. Save the real run report and release only your own lease in finally.'
});
const commandHelp = command => command==='runs'?{usage:'node src/cli.mjs runs --limit N [--before CURSOR]',readOnly:true,limit:'Integer from 1 to 30. Returns runs and nextCursor; reuse that opaque cursor for an older page.',note:'Prefer a small page for operations. Unqualified runs retains the legacy complete response. History is not current source coverage.'}:command==='run'?runHelp():command==='source-item'?sourceItemHelp():command==='mark-reviewed'?reviewHelp():command==='intake'?intakeHelp():command==='profile-review'?profileReviewHelp():['begin-run','renew-run','end-run'].includes(command)?leaseHelp(command):null;
function profileReviewInput(args) {
  const usage='Bruk: node src/cli.mjs profile-review RAW_ID FILE. Lagre vurderingen i en UTF-8 JSON-fil; se help profile-review. Rett argumentene og fortsett under samme egen lease.';
  if(args.length!==2||!args[0])throw Error(usage);
  try{return json(args[1]);}catch(error){throw Error(error.message+' '+usage);}
}
function reviewInput(args) {
  if(args.length!==1)throw Error('Bruk: node src/cli.mjs mark-reviewed FILE. Ett UTF-8 JSON-dokument; source/surface/externalId/rawId/relevance ligger i filen. FILE=- krever faktisk stdin. Se help mark-reviewed.');
  try{return json(args[0]);}catch(error){throw Error(error.message+' Bruk en UTF-8 JSON-fil og se node src/cli.mjs help mark-reviewed; - leser bare faktisk stdin.');}
}

function datedFinding(finding) {
  if (!finding || !Number.isFinite(Date.parse(finding.start)) || !Number.isFinite(Date.parse(finding.end)) || Date.parse(finding.end) <= Date.parse(finding.start)) {
    throw new Error("Hvert funn må ha gyldig start og end. Bruk en tydelig merket oppfølgingsdato når hendelsesdatoen er ukjent.");
  }
}

async function request(path, method = "GET", data) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: data === undefined ? {} : { "Content-Type": "application/json", "X-Family-Request":"1" },
    body: data === undefined ? undefined : JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? `HTTP ${response.status}`);
  return result;
}

// The finance agent surface needs the service's local agent key, so a browser on
// the household PC cannot read bank data through the agent port.
const financeKey = () => readFileSync(join(process.env.FAMILIEN_DATA_DIR ?? join(process.env.LOCALAPPDATA ?? homedir(), "Familien", "data"), "finance-agent.token"), "utf8").trim();
async function financeRequest(path, method = "GET", data) {
  const response = await fetch(`${base}/api/finance/agent${path}`, {
    method, headers: { "x-finance-agent": financeKey(), ...(data === undefined ? {} : { "Content-Type": "application/json" }) },
    body: data === undefined ? undefined : JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? `HTTP ${response.status}`);
  return result;
}
const financeQuery = (arg) => { const q = new URLSearchParams(arg ?? ""); return q.size ? "?" + q : ""; };

const asList = (input) => Array.isArray(input) ? input : [input];
const postEach = async (path, input) => {
  const results = [];
  for (const item of asList(input)) results.push(await request(path, "POST", item));
  return Array.isArray(input) ? results : results[0];
};

async function activityState() {
  return activityCoverage(activityConfig(), (await request('/api/activities')).sources);
}

// Utfører én kommando og returnerer det som skal vises. Brukes både direkte og fra `batch`.
async function execute(command, args, flags) {
  const options=new Map(),positionals=[];flags=new Set(flags);
  for(let index=0;index<args.length;index++){
    const arg=args[index];
    if(valueOptions.has(arg)){
      const value=args[++index];if(!value||value.startsWith('--')||options.has(arg))throw Error(arg+' requires one value in command args.');options.set(arg,value);
    }else if(/^--[a-z-]+$/.test(arg))flags.add(arg);
    else positionals.push(arg);
  }
  for(const name of valueOptions)if(flags.has(name)&&!options.has(name))throw Error(name+' requires one value in command args.');
  args=positionals;const option=name=>options.get(name)??null;
  if(flags.has('--help')){const help=commandHelp(command);if(help)return help;}
  let result;
  switch (command) {
    case 'finance-digest': result=await financeRequest('/digest');break;
    case 'finance-transactions': result=await financeRequest('/transactions'+financeQuery(args[0]));break;
    case 'finance-suggestion': result=await financeRequest('/suggestion?id='+encodeURIComponent(args[0]??''));break;
    case 'finance-suggest': result=await financeRequest('/suggestion','POST',json(args[0]));break;
    case 'finance-letter': result=await financeRequest('/letter','POST',json(args[0]));break;
    case 'finance-answer': result=await financeRequest('/answer','POST',json(args[0]));break;
    case 'finance-rule': result=await financeRequest('/rule','POST',json(args[0]));break;
    case 'finance-account': result=await financeRequest('/account','POST',json(args[0]));break;
    case 'finance-plan': result=await financeRequest('/planned','POST',json(args[0]));break;
    case 'finance-payment': result=await financeRequest('/payment','POST',json(args[0]));break;
    case 'finance-done': result=await financeRequest('/done','POST',json(args[0]));break;
    case 'shopping': result=await request('/api/shopping');break;
    case 'shopping-assortment': result=await request('/api/shopping/assortment/status');break;
    case 'shopping-taxonomy': result=await request('/api/shopping/assortment/taxonomy-plan');break;
    case 'shopping-taxonomy-bootstrap': result=await request('/api/shopping/assortment/taxonomy-bootstrap','POST',{});break;
    case 'shopping-taxonomy-category-collect': result=await request('/api/shopping/assortment/taxonomy-category-collect','POST',{});break;
    case 'shopping-taxonomy-watch-link': result=await request('/api/shopping/assortment/taxonomy-watch-link','POST',json(args[0]));break;
    case 'shopping-taxonomy-product': result=await request('/api/shopping/assortment/taxonomy-product?productKey='+encodeURIComponent(args[0]));break;
    case 'shopping-taxonomy-place': result=await request('/api/shopping/assortment/taxonomy-place','POST',json(args[0]));break;
    case 'shopping-taxonomy-oda-unavailable': result=await request('/api/shopping/assortment/oda-unavailable','POST',json(args[0]));break;
    case 'shopping-taxonomy-oda-import': result=await request('/api/shopping/assortment/oda-import','POST',json(args[0]));break;
    case 'shopping-assortment-start': result=await request('/api/shopping/assortment/start','POST',args[0]?json(args[0]):{});break;
    case 'shopping-assortment-validate': result=await request('/api/shopping/assortment/validate','POST',json(args[0]));break;
    case 'shopping-assortment-pause': result=await request('/api/shopping/assortment/pause','POST',{});break;
    case 'shopping-assortment-resume': result=await request('/api/shopping/assortment/resume','POST',{});break;
    case 'shopping-assortment-step': result=await request('/api/shopping/assortment/step','POST',{});break;
    case 'shopping-assortment-import': result=await request('/api/shopping/assortment/import','POST',args[0]?json(args[0]):{});break;
    case 'shopping-assortment-families': result=await request('/api/shopping/assortment/families?'+new URLSearchParams({query:args[0]??'',offset:option('--offset')??'0',limit:option('--limit')??'20',...(option('--fingerprint')?{expectedFingerprint:option('--fingerprint')}:{})}));break;
    case 'shopping-assortment-product': result=await request('/api/shopping/assortment/product?productKey='+encodeURIComponent(args[0]??''));break;
    case 'shopping-assortment-classify': result=await request('/api/shopping/assortment/classify','POST',json(args[0]));break;
    case 'shopping-sesum': result=await request('/api/shopping/sesum/status');break;
    case 'shopping-sesum-refresh': result=await request('/api/shopping/sesum/refresh','POST',{});break;
    case 'shopping-sesum-retry': result=await request('/api/shopping/sesum/retry','POST',json(args[0]));break;
    case 'shopping-sesum-metadata-import': result=await request('/api/shopping/sesum/metadata-import','POST',{});break;
    case 'shopping-sesum-candidate':
    case 'shopping-sesum-candidates': {
      const sourceKey=option('--source')??(command==='shopping-sesum-candidate'?args[0]:null),familyId=command==='shopping-sesum-candidate'?null:args[0];
      if(command==='shopping-sesum-candidate'&&!sourceKey)throw Error('shopping-sesum-candidate requires an exact SOURCEKEY.');
      const query=new URLSearchParams({...familyId?{familyId}:{},...sourceKey?{sourceKey}:{}}),rows=await request('/api/shopping/sesum/candidates'+(query.size?'?'+query:''));
      if(flags.has('--full')||sourceKey){result=rows;break;}
      const items=rows.slice(0,20).map(row=>({sourceKey:row.sourceKey,sourceFingerprint:row.sourceFingerprint,name:row.source?.name,status:row.status,receiptAt:row.price?.observedAt??null,familyCount:row.families?.length??row.familyIds?.length??0,donorCount:row.donors?.length??0}));
      result={items,total:rows.length,shown:items.length,remaining:rows.length-items.length,resumeHint:'Read one source with shopping-sesum-candidates --source SOURCEKEY; --full exports the raw selected research rows.'};break;
    }
    case 'shopping-sesum-placement': result=await request('/api/shopping/sesum/placement'+(args[0]?'?sourceKey='+encodeURIComponent(args[0]):''));break;
    case 'shopping-sesum-offers': result=await request('/api/shopping/sesum/offers'+(args[0]?'?familyId='+encodeURIComponent(args[0]):''));break;
    case 'shopping-sesum-offer-review': result=await request('/api/shopping/sesum/offer-review','POST',json(args[0]));break;
    case 'shopping-sesum-catalog': result=await request('/api/shopping/sesum/catalog'+(args[0]?'?familyId='+encodeURIComponent(args[0]):''));break;
    case 'shopping-sesum-trace': {const q=new URLSearchParams();if(args[0]==='family')q.set('familyId',args[1]??'');else if(args[0]==='product')q.set('productId',args[1]??'');else throw Error('Bruk shopping-sesum-trace family ID eller product ID.');result=await request('/api/shopping/sesum/discovery-trace?'+q);break;}
    case 'shopping-sesum-review': result=await request('/api/shopping/sesum/review','POST',json(args[0]));break;
    case 'shopping-sesum-register': result=await request('/api/shopping/sesum/register','POST',json(args[0]));break;
    case 'shopping-agent-guide': result={instructions:shoppingProtocol(args)};break;
    case 'shopping-agent-context': {
      const dispatcher=args[0]?null:await request('/api/ingestion/dispatcher');
      const assignment=args[0]?json(args[0]):agentManifest(dispatcher.shoppingBatch??{jobs:[]});
      const packet=await request('/api/shopping/agent-context','POST',assignment),contextFile=outputPath('tmp/agent/contexts/'+packet.contextFingerprint+'.json');
      writeFileSync(contextFile,JSON.stringify({assignment,packet}),'utf8');
      result={contextFile,contextFingerprint:packet.contextFingerprint,assignmentChanges:packet.assignmentChanges,activeStagesEmpty:packet.activeStagesEmpty,completionAuthority:packet.completionAuthority,...agentContextSummary(packet,dispatcher?.familyBasisFingerprint,dispatcher?.providedContextFingerprint),next:packet.assignmentChanges.length?'Checkpoint this changed assignment; obtain a new assignment before writes.':'Read every required page with shopping-agent-page FILE SECTION PAGE (zero-based). Decide using sourceIndex/familyIndex; shopping-agent-decide FILE DECISIONS_FILE binds current fingerprints in code.'};break;
    }
    case 'shopping-agent-page': {
      const {packet}=json(args[0]),pages=agentContextPages(packet)[args[1]],page=Number(args[2]??0);
      if(!pages||!Number.isInteger(page)||page<0||page>=pages.length)throw Error('Select an existing zero-based context page.');
      result={section:args[1],page,totalPages:pages.length,...pages[page]};break;
    }
    case 'shopping-agent-decide': {
      const {assignment,packet}=json(args[0]);result=await request('/api/shopping/agent-placement','POST',{assignment,contextFingerprint:packet.contextFingerprint,decisions:json(args[1])});break;
    }
    case 'shopping-jobs': {
      const queue=await request('/api/shopping/queue');
      const automaticMarket=await request('/api/shopping/market-refresh-plan'),marketIds=new Set(automaticMarket.watchIds);
      const agentItems=queue.filter(i=>i.do!=='shopping-oda-refresh').map(i=>i.do==='shopping-market-refresh'?{...i,watchIds:i.watchIds.filter(id=>!marketIds.has(id))}:i).filter(i=>i.do!=='shopping-market-refresh'||i.watchIds.length);
      result={...shoppingAgentBatch(agentItems,{id:option('--id')??args[0]??null}),automaticWork:{type:'shopping-oda-refresh',count:queue.filter(i=>i.do==='shopping-oda-refresh').length,marketWatchIds:[...marketIds]}};break;
    }
    case 'shopping-queue': {
      const queue = await request('/api/shopping/queue');
      const type=option('--type'),id=option('--id');
      result = flags.has('--full') ? filterShoppingWork(queue,{type,id}) : shoppingOverview(queue,{type,id});
      break;
    }
    case 'stock-intake': result=await request('/api/shopping/stock-intake'+(args[0]?'/'+encodeURIComponent(args[0]):''));break;
    case 'stock-review': result=await request('/api/shopping/stock-review','POST',json(args[0]));break;
    case 'stock-export': {
      const response=await fetch(`${base}/api/shopping/stock-image/${encodeURIComponent(args[0])}/${encodeURIComponent(args[1])}`);
      if(!response.ok)throw Error((await response.json()).error);
      writeFileSync(outputPath(args[2]),Buffer.from(await response.arrayBuffer()));result={path:args[2]};break;
    }
    case 'shopping-orders': result=await request('/api/shopping/orders','POST',json(args[0]));break;
    case 'shopping-settings': result=await request('/api/shopping/settings','POST',json(args[0]));break;
    case 'shopping-watch': result=await request('/api/shopping/watch','POST',json(args[0]));break;
    case 'shopping-offer': result=await request('/api/shopping/offer','POST',json(args[0]));break;
    case 'shopping-review': result=await request('/api/shopping/review','POST',json(args[0]));break;
    case 'shopping-nutrition': result=await request('/api/shopping/nutrition','POST',json(args[0]));break;
    case 'shopping-market': result=await request('/api/shopping/market','POST',json(args[0]));break;
    case 'shopping-catalog': result=await request('/api/shopping/catalog');break;
    case 'shopping-catalog-observe': result=await request('/api/shopping/catalog','POST',json(args[0]));break;
    case 'shopping-catalog-review': result=await request('/api/shopping/catalog-review','POST',json(args[0]));break;
    case 'shopping-feed': result=await request('/api/shopping/feed','POST',{storeId:args[0],ack:flags.has('--ack'),evidence:args[1]});break;
    case 'shopping-checklist': result=await request('/api/shopping/checklist');break;
    case 'shopping-library-audit': result=await request('/api/shopping/library-audit');break;
    case 'shopping-library-ack': result=await request('/api/shopping/library-audit-ack','POST',json(args[0]));break;
    case 'shopping-library-candidates': result=await request('/api/shopping/library-candidates'+(args[0]?'?watchId='+encodeURIComponent(args[0]):''));break;
    case 'shopping-family-reopen': result=await request('/api/shopping/library-family-reopen','POST',json(args[0]));break;
    case 'shopping-family-set': result=await request('/api/shopping/library-link','POST',json(args[0]));break;
    case 'shopping-family-candidates': result=await request('/api/shopping/library-candidates'+(args[0]?'?watchId='+encodeURIComponent(args[0]):''));break;
    case 'shopping-library-link': result=await request('/api/shopping/library-link','POST',json(args[0]));break;
    case 'shopping-list-family': result=await request('/api/shopping/library-list-family','POST',json(args[0]));break;
    case 'shopping-library-search': result=await request('/api/shopping/library-search?q='+encodeURIComponent(args[0]??'')+(args[1]?'&limit='+encodeURIComponent(args[1]):''));break;
    case 'shopping-list-route': result=await request('/api/shopping/list','POST',{action:'route',...json(args[0])});break;
    case 'oda-search': result=await request('/api/shopping/oda/search','POST',{query:args[0]});break;
    case 'oda-refresh-plan': result=await request('/api/shopping/oda/refresh-plan'+(args[0]?'?watchId='+encodeURIComponent(args[0]):''));break;
    case 'oda-refresh': result=await request('/api/shopping/oda/refresh','POST',json(args[0]));break;
    case 'shopping-link': result=await request('/api/shopping/link','POST',json(args[0]));break;
    case 'oda-sync': result=await request('/api/shopping/oda/sync','POST',{});break;
    case 'kassal-configure': result=await request('/api/shopping/kassal/configure','POST',json(args[0]));break;
    case 'kassal-search': result=await request('/api/shopping/kassal/search','POST',json(args[0]));break;
    case 'kassal-product': result=await request('/api/shopping/kassal/product','POST',json(args[0]));break;
    case 'kassal-ean': result=await request('/api/shopping/kassal/ean','POST',json(args[0]));break;
    case 'kassal-history': result=await request('/api/shopping/kassal/history','POST',json(args[0]));break;
    case 'kassal-stores': result=await request('/api/shopping/kassal/stores','POST',json(args[0]));break;
    case 'clarifications': result=await request('/api/clarifications/agent');break;
    case 'clarification': result=await request('/api/clarifications/agent/'+encodeURIComponent(args[0]));break;
    case 'clarification-request': result=await request('/api/clarifications/request','POST',json(args[0]));break;
    case 'clarification-close': result=await request('/api/clarifications/close','POST',json(args[0]));break;
    case 'clarification-review': result=await request('/api/clarifications/review','POST',json(args[0]));break;
    case 'next': {
      const [phone, calendarActions, completion, queue, activities, collector, feed, shopping, clarificationState] = await Promise.all([
        request('/api/phone/inbox'), request('/api/calendar-actions'), request('/api/completion'), request('/api/review-queue'), activityState(), request('/api/collector/status'), request('/api/activity-feed'), request('/api/shopping/queue'), request('/api/clarifications/agent')
      ]);
      const sourcesOnly = flags.has('--sources-only');
      result = buildNext({ phone, calendarActions, completion, queue, activities, collector, feed, shopping, clarificationAnswers:clarificationState.work, sourcesOnly });
      if (!sourcesOnly) Object.assign(result, shoppingOverview(shopping, { full: flags.has('--full') }));
      break;
    }
    case 'event': {
      try {result=await request(`/api/events/${args[0]}`);}
      catch(error) {if(!/Ukjent endepunkt/.test(error.message))throw error;result=(await request('/api/state')).events[args[0]];if(!result)throw Error('Ukjent oppføring.');}
      break;
    }
    case 'calendar-actions': result=await request('/api/calendar-actions');break;
    case 'split-homework': result=await request(`/api/events/${args[0]}/split-homework`,'POST',json(args[1]));break;
    case 'merge-events': result=await request('/api/events/merge','POST',json(args[0]));break;
    case 'backup': result=await request('/api/maintenance/backup','POST',{label:args[0]??'manual'});break;
    case 'calendar-action': result=await request(`/api/events/${args[0]}/calendar-action`,'POST',json(args[1]));break;
    case "phone-invite": result=await request('/api/phone/invite','POST');break;
    case "phone-inbox": result=slimPhone(await request('/api/phone/inbox'),{all:flags.has('--all')});break;
    case "phone-review": result=await request(`/api/phone/inbox/${args[0]}/review`,'POST',json(args[1]));break;
    case "phone-revoke": result=await request('/api/phone/devices/revoke','POST');break;
    case "activities": result=await request('/api/activities'); break;
    case "activity-queue": result=await activityState(); break;
    case "activity-intake": result=await request('/api/activities','POST',json(args[0])); break;
    case "activity-source": result=await request('/api/activity-source-status','POST',json(args[0])); break;
    case "activity-plan": result=await request(`/api/activities/${args[0]}/plan`,'POST',json(args[1])); break;
    case "waste-refresh": result = await request('/api/waste/refresh','POST',{force:flags.has('--force')}); break;
    case "status": result = await request("/api/state"); break;
    case "profile": result = slimProfile(await request("/api/profile"), { full: flags.has('--full') }); break;
    case "runs": {
      if(option('--limit')!==null||option('--before')!==null){
        const limit=Number(option('--limit')??5);if(!Number.isInteger(limit)||limit<1||limit>30||args.length)throw Error('Bruk runs --limit N [--before CURSOR], N fra 1 til 30.');
        const q=new URLSearchParams({limit:String(limit)});if(option('--before'))q.set('before',option('--before'));
        result=await request('/api/run-history?'+q);
      }else result=await request('/api/runs');
      break;
    }
    case "collector-status": result = await request("/api/collector/status"); break;
    case 'collected-list': result = await request(`/api/collector/list?source=${encodeURIComponent(args[0])}&surface=${encodeURIComponent(args[1]??'')}`); break;
    case "change-completion": result = await request('/api/change-completion'); break;
    case "dispatch-status": result = await request('/api/ingestion/dispatcher'); break;
    case "dispatch-resume-after-login": result = await request('/api/ingestion/dispatcher/resume-after-login','POST',{}); break;
    case "google-status": result = await request('/api/google/status'); break;
    case "google-configure": result = await request('/api/google/configure','POST',json(args[0])); break;
    case "google-connect": result = await request('/api/google/authorize','POST',{}); break;
    case "publish": result = await request('/api/google/publish','POST',{}); break;
    case "facebook-sweep": result = await request("/api/collector/facebook-sweep", "POST"); break;
    case "collector-refresh": result = await request("/api/collector/refresh", "POST"); break;
    case "collected": result = await request(`/api/collector/item?id=${encodeURIComponent(args[0])}`); break;
    case "resources": result = await request(`/api/resources${args[0]?'?externalId='+encodeURIComponent(args[0]):''}`); break;
    case "resource": result = await request(`/api/resources/item?id=${encodeURIComponent(args[0])}`); break;
    case "resource-fetch": result = await request('/api/resources/fetch','POST',{id:args[0],force:flags.has('--force')}); break;
    case "resource-register": result = await request('/api/resources/register','POST',json(args[0])); break;
    case "resource-follow": result = await request('/api/resources/follow','POST',{id:args[0],urls:json(args[1])}); break;
    case "resource-attach": result = await request('/api/resources/attach','POST',{id:args[0],rawId:args[1]}); break;
    case "resource-export": {
      const response=await fetch(`${base}/api/resources/original?id=${encodeURIComponent(args[0])}`);
      if(!response.ok)throw Error((await response.json()).error);
      writeFileSync(outputPath(args[1]),Buffer.from(await response.arrayBuffer()));result={path:args[1]};break;
    }
    case "resource-render": {
      const response=await fetch(`${base}/api/resources/original?id=${encodeURIComponent(args[0])}`);
      if(!response.ok)throw Error((await response.json()).error);
      const {renderPdfPages}=await import('./resources.mjs');
      result={paths:await renderPdfPages(Buffer.from(await response.arrayBuffer()),args[1],args[2]?json(args[2]):undefined)};break;
    }
    case "activity-feed": result = await request("/api/activity-feed"); break;
    case "activity-candidates": result = await request("/api/activity-feed/candidates", "POST", { ack: flags.has('--ack'), limit: Number(args[0]) || 60,full:flags.has('--full') }); break;
    case "activity-page": result = await request("/api/activity-feed/page", "POST", { id: args[0], ack: flags.has('--ack'), full:flags.has('--full') }); break;
    case "activity-facebook": result = await request('/api/activity-facebook','POST',{id:args[0],ack:flags.has('--ack')}); break;
    case "activity-refresh": result = await request("/api/activity-feed/refresh", "POST", { force: flags.has('--force'),sourceId:args[0] }); break;
    case "usage": result = await request(`/api/usage?days=${Number(args[0]) || 7}`); break;
    case "run-history": result = await request(`/api/run-history${args[0] ? `?before=${encodeURIComponent(args[0])}` : ""}`); break;
    case "raw-item": result = await request(`/api/raw/${args[0]}`); break;
    case "source-item":
      if(args.length!==2||!args.every(value=>value.trim()))throw Error(sourceItemHelp().usage+'. '+sourceItemHelp().current);
      result=await request('/api/source-items','POST',{source:args[0],externalIds:[args[1]]});break;
    case "source-items": result=await request('/api/source-items','POST',json(args[0]));break;
    case "profile-queue": result = await request("/api/profile-queue"); break;
    case "document-status": result = await request(`/api/documents/${args[0]}`); break;
    case "document-check": result = await request(`/api/documents/${createHash("sha256").update(readFileSync(args[0])).digest("hex")}`); break;
    case "document-review": result = await request(`/api/raw/${args[0]}/attachments/${args[1]}/review`, "POST", json(args[2])); break;
    case "profile-fact": result = await request("/api/profile/facts", "POST", json(args[0])); break;
    case "profile-review": result = await request(`/api/raw/${args[0]}/profile-review`, "POST", profileReviewInput(args)); break;
    case "review-queue": result = slimReviewQueue(await request("/api/review-queue"), { full: flags.has('--full') }); break;
    case "completion": result = slimCompletion(await request("/api/completion"), { history: flags.has('--history'), full: flags.has('--full') }); break;
    case "raw": result = (await request("/api/state")).rawItems; break;
    case "events": result = (await request("/api/state")).events; break;
    case "export-card": {
      const response = await fetch(`${base}/api/raw/${args[0]}/card`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const path = outputPath(args[1] ?? `tmp/agent/${args[0]}-card.txt`);
      writeFileSync(path, await response.text());
      result = { path };
      break;
    }
    case "source-status":
    case "source": result = await request("/api/source-status", "POST", json(args[0])); break;
    case "observe-list": {
      // surfaceStatus (valgfritt) lagrer overflatens dekning i samme kall. Serveren validerer fortsatt Vigilo-kravene.
      const { surfaceStatus, ...input } = json(args[0]);
      result = await request("/api/observe-list", "POST", input);
      if (surfaceStatus) {
        const needsReview = result.decisions.filter((entry) => entry.needsReview).length;
        const status = { source: input.source, surface: input.surface, ...surfaceStatus };
        if (needsReview && status.health === "ok") { status.health = "partial"; status.complete = false; result.warning = `${needsReview} elementer trenger gjennomgang; overflaten er lagret som partial.`; }
        result.surfaceStatus = await request("/api/surface-status", "POST", status);
      }
      break;
    }
    case "mark-reviewed": result = await postEach("/api/mark-reviewed", reviewInput(args)); break;
    case "surface": result = await postEach("/api/surface-status", json(args[0])); break;
    case "intake": {
      // markReviewed (liste) og profileReview kan følge med og utføres rett etter at råelementet er lagret.
      const { markReviewed, profileReview, ...input } = json(args[0]);
      for (const finding of input.findings ?? []) datedFinding(finding);
      result = await request("/api/raw", "POST", input);
      const rawId = result.item?.id;
      if (profileReview) result.profileReview = await request(`/api/raw/${rawId}/profile-review`, "POST", profileReview);
      if (markReviewed) result.markReviewed = await postEach("/api/mark-reviewed", asList(markReviewed).map((entry) => ({ source: input.source, externalId: input.externalId, rawId, ...entry })));
      break;
    }
    case "finding": {
      const input = json(args[1]);
      datedFinding(input);
      result = await request(`/api/raw/${args[0]}/findings`, "POST", input);
      break;
    }
    case "drive": result = await request(`/api/raw/${args[0]}/drive`, "POST", { attachmentId: args[1] === "-" ? null : args[1], url: args[2] }); break;
    case "calendar": result = await request(`/api/events/${args[0]}/calendar`, "POST", json(args[1])); break;
    case "run": {
      const input = json(args[0]);
      if (input.outcome !== 'skipped' && !['telefon','familiehandlinger','kildeendringer','handel'].includes(input.scope)) validateActivityRun(await activityState(), input);
      result = await request("/api/runs", "POST", input);
      break;
    }
    case "begin-run": result = await request("/api/run-lock", "POST"); break;
    case "renew-run": result = await request("/api/run-lock", "PUT", { token: args[0] }); break;
    case "end-run": result = await request("/api/run-lock", "DELETE", { token: args[0] }); break;
    case "attach": {
      const rawId = args[0], file = args[1], fileName = args[2] ?? file.split(/[\\/]/).pop();
      const mimeType = fileName.toLowerCase().endsWith(".pdf") ? "application/pdf" : "application/octet-stream";
      const response = await fetch(`${base}/api/raw/${rawId}/attachments`, {
        method: "POST", headers: { "Content-Type": mimeType, "X-File-Name": encodeURIComponent(fileName) }, body: readFileSync(file)
      });
      result = await response.json();
      if (!response.ok) throw new Error(result.error);
      break;
    }
    case "export-attachment": {
      const response = await fetch(`${base}/api/raw/${args[0]}/attachments/${args[1]}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const path = outputPath(args[2]);
      writeFileSync(path, Buffer.from(await response.arrayBuffer()));
      result = { path };
      break;
    }
    default: throw new Error("Bruk: next | change-completion | dispatch-status | dispatch-resume-after-login | resources [EXTERNAL_ID] | resource ID | resource-fetch ID | resource-follow ID JSON_URLS | resource-attach ID RAW_ID | resource-export ID FILE | resource-render ID DIR [JSON_PAGES] | google-status | google-configure FILE | google-connect | publish | activity-facebook ID [--ack] | activity-candidates [--ack] | activity-page ID [--ack] | activity-feed | activity-refresh | collector-status | collected-list SOURCE [SURFACE] | collected EXTERNAL_ID | collector-refresh | facebook-sweep | batch '[{cmd,args,input?}]' | usage [DAGER] | completion [--history|--full] | review-queue [--full] | begin-run | renew-run TOKEN | end-run TOKEN | phone-inbox | calendar-actions | activity-queue | profile | source FILE | observe-list FILE | mark-reviewed FILE | surface FILE | intake FILE | finding RAW_ID FILE | split-homework EVENT_ID FILE | profile-review RAW_ID FILE | profile-fact FILE | document-check FILE | document-review RAW_ID ATTACHMENT_ID FILE | export-card RAW_ID [FILE] | attach RAW_ID FILE [NAME] | drive RAW_ID ATTACHMENT_ID_OR_DASH URL | calendar EVENT_ID FILE | run FILE | source-items FILE | source-item SOURCE ID | raw-item RAW_ID | event EVENT_ID | status | runs | activities | activity-intake FILE | activity-source FILE | activity-plan ID FILE | waste-refresh [--force] | document-status SHA256 | export-attachment RAW_ID ATTACHMENT_ID FILE. FILE kan være fil, - (stdin) eller inline JSON. Legg til --pretty for innrykk.");
  }
  return ['intake', 'finding', 'calendar', 'calendar-action', 'drive', 'attach'].includes(command) ? slimResult(result, { full: flags.has('--full') }) : result;
}

const print = (value) => console.log(flags.has('--pretty') ? JSON.stringify(value, null, 2) : JSON.stringify(value));

// batch: flere kommandoer i ett kall (hver runde til modellen koster hele konteksten på nytt). Kjøres i rekkefølge og stopper ved første feil.
// Eksempel: batch '[{"cmd":"drive","args":["RAW","-","URL"]},{"cmd":"calendar","args":["EVENT"],"input":{...}}]'
async function main() {
  if(command==='help'||flags.has('--help')){const help=commandHelp(command==='help'?args[0]:command);if(help){print(help);return;}}
  if(command==='help'||flags.has('--help')||!command){
    const source=readFileSync(new URL(import.meta.url),'utf8');
    const commands=[...new Set([...source.matchAll(/case\s+["']([a-z][a-z0-9-]*)["']\s*:/g)].map(m=>m[1]).concat(['batch','help']))].sort();
    print({usage:'node src/cli.mjs COMMAND [ARGS] [--pretty]',commands,shoppingCommands:commands.filter(c=>c.startsWith('shopping')),shoppingStart:'Shopping commands are installed. For a dispatched batch use shopping-agent-context, read shopping-agent-page FILE SECTION PAGE, and shopping-agent-guide TYPE for its actual stages. shopping-queue --full shows the entire queue; a batch assignment never proves completion.',examples:['shopping-queue','shopping-jobs','shopping-agent-context','shopping-agent-guide shopping-product-review','shopping-catalog-review FILE','completion']});return;
  }
  if (command === 'batch') {
    const steps = json(args[0]);
    if (!Array.isArray(steps) || !steps.length) throw new Error('batch krever en liste med {cmd, args, input?}.');
    const results = [];
    for (const step of steps) {
      if (!step?.cmd || step.cmd === 'batch') { results.push({ cmd: step?.cmd ?? null, ok: false, error: 'Ugyldig steg.' }); break; }
      const stepArgs = [...(step.args ?? []).map(String)];
      if (step.input !== undefined) stepArgs.push(JSON.stringify(step.input));
      try { results.push({ cmd: step.cmd, ok: true, result: await execute(step.cmd, stepArgs, new Set(step.flags ?? [])) }); }
      catch (error) { results.push({ cmd: step.cmd, ok: false, error: error.message }); break; }
    }
    print({ ok: results.every((entry) => entry.ok), ran: results.length, of: steps.length, results });
    if (!results.every((entry) => entry.ok)) process.exitCode = 1;
    return;
  }
  print(await execute(command, args, flags));
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
