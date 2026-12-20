import {readConfig,configPath} from './config.mjs';
import {libraryPriceProvider} from './shopping-library.mjs';
import {sendExplorerBundle} from './library-explorer.mjs';
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createStore, DATA_DIR } from "./store.mjs";
import { refreshWaste } from './waste.mjs';
import {createFinance} from './finance.mjs';
import {launchLuna} from './phone-dispatch.mjs';
import {phoneHandler} from './phone-server.mjs';
import {createOdaCart} from './shopping-oda-cart.mjs';
import {createImageFetcher,createSourceFetcher,flyerPage} from './shopping-source.mjs';
const offerSources=createSourceFetcher(),productImages=createImageFetcher();
import {createPhoneDispatcher} from './phone-dispatch.mjs';
import QRCode from 'qrcode';
import {createHomeAssistant} from './home-assistant.mjs';
import {createDoorbell} from './doorbell.mjs';
import {createSessionMaintenance} from './session-maintenance.mjs';
import {createWeather,fixtureWeather} from './weather.mjs';
import {createUsage} from './usage.mjs';
import {createFeedRunner} from './activity-feed-runner.mjs';
import {createResources,collectorResourceRequests} from './resources.mjs';
import {createIngestionDispatcher} from './ingestion-dispatch.mjs';
import {createGooglePublisher} from './google-publisher.mjs';
import {weeklyLetters} from './weekly-letters.mjs';
import {createOda} from './oda.mjs';
import {createShoppingMaintenance} from './shopping-maintenance.mjs';
import {createKassal} from './kassal.mjs';
import {createAssortmentCollection,supportsSesumCatalogue} from './assortment-collection.mjs';
import {assortmentConfig as validateAssortmentConfig} from './shopping-assortment.mjs';
import {createSesumCollector,sesumSenderAllowed} from './shopping-sesum.mjs';
import {createShoppingCoordinator} from './shopping-coordinator.mjs';
import {clarificationHandler} from './clarification-routes.mjs';
import {createShoppingWorkerScheduler} from './shopping-worker-scheduler.mjs';
import {createShoppingHostActivity} from './shopping-worker-liveness.mjs';
const shoppingWorkerRequests=createShoppingWorkerScheduler();

const root = dirname(dirname(fileURLToPath(import.meta.url)));
let libraryPrices;
try{const config=readConfig('shopping-library.json');if(config.enabled===true&&typeof config.file==='string'){const file=resolve(dirname(configPath('shopping-library.json')),config.file);libraryPrices=libraryPriceProvider(file,{indexFile:join(dirname(file),'shopping-index.json'),horizonDays:config.priceHorizonDays});}}catch(error){if(error.code!=='ENOENT')throw error;}
let sesum,oda,assortmentCollection;
let assortmentConfig=validateAssortmentConfig();try{assortmentConfig=validateAssortmentConfig(readConfig('shopping-assortment.json'));}catch(error){if(error.code!=='ENOENT')throw error;}
const store = createStore(DATA_DIR,{assortmentConfig,assortmentCollectionStatus:()=>assortmentCollection?.status(),sesumResearchMaxPriceAgeHours:()=>{try{return readConfig('shopping-sesum.json').researchMaxPriceAgeHours??null;}catch(error){if(error.code==='ENOENT')return null;throw error;}},sesumResearchTerms:()=>{try{return readConfig('shopping-sesum.json').researchTerms??null;}catch(error){if(error.code==='ENOENT')return null;throw error;}},libraryPrices,sesumCollectionStatus:()=>sesum?.status(),odaConnected:()=>oda?.status().connected===true});
const resources = createResources({dataDir:DATA_DIR,store});
const googlePublisher=createGooglePublisher({store,dataDir:DATA_DIR,config:readConfig('sources.json')});
const homeAssistant=createHomeAssistant({config:process.env.FAMILIEN_HOME_ASSISTANT_CONFIG?JSON.parse(readFileSync(process.env.FAMILIEN_HOME_ASSISTANT_CONFIG,'utf8')):readConfig('home-assistant.json'),dataDir:DATA_DIR});
const doorbell=createDoorbell({config:readConfig('doorbell.json'),dataDir:DATA_DIR,homeAssistant});
if(process.env.FAMILIEN_DOORBELL_EMBEDDED==='1'&&!process.env.FAMILIEN_NO_DISPATCH)doorbell.start().catch(()=>console.error('Ringeklokkens lokale mottaker kunne ikke startes.'));
const usage=createUsage({root,dataDir:DATA_DIR});
const feedRunner=createFeedRunner({store,root});
const weatherConfig=readConfig('weather.json');
const weather=createWeather({config:weatherConfig,dataDir:DATA_DIR});
const phoneDispatcher=createPhoneDispatcher({store,root});
const shoppingHostActivity=createShoppingHostActivity({dataDir:DATA_DIR});
const shoppingCoordinator=createShoppingCoordinator({store,root,dataDir:DATA_DIR,workerActivityPath:shoppingHostActivity.file,endpoint:`http://127.0.0.1:${Number(process.env.FAMILIEN_PORT??4318)}/api/shopping/agent-worker`,shouldYield:()=>process.env.FAMILIEN_NO_DISPATCH||readConfig('agent.json').enabled!==true||readConfig('collector.json').dispatch?.enabled!==true||store.phone.list().some(i=>['queued','processing'].includes(i.status))||store.calendarActions().length>0||store.clarifications.ready().length>0||store.shopping.stockIntake.work().some(i=>!i.retryAt||Date.parse(i.retryAt)<=Date.now())});
const ingestionDispatcher=createIngestionDispatcher({store,resources,root,dataDir:DATA_DIR,shoppingCoordinator,automaticShopping:true,automaticMarketPlan:()=>shoppingMaintenance.marketPlan()});
// Nye visningsfiler serveres fra public/ etter navn (ingen stier fra klienten).
const PUBLIC_FILES=new Map([['kiosk.css','text/css; charset=utf-8'],['kiosk-home.mjs','text/javascript; charset=utf-8'],['event-display.mjs','text/javascript; charset=utf-8'],['weather-widget.mjs','text/javascript; charset=utf-8'],['login-status.mjs','text/javascript; charset=utf-8'],['sun.mjs','text/javascript; charset=utf-8'],['dtf.mjs','text/javascript; charset=utf-8'],['home-tasks.mjs','text/javascript; charset=utf-8'],['celebrate.mjs','text/javascript; charset=utf-8']]);
PUBLIC_FILES.set('doorbell-view.mjs','text/javascript; charset=utf-8');PUBLIC_FILES.set('doorbell.css','text/css; charset=utf-8');
PUBLIC_FILES.set('member-colors.mjs','text/javascript; charset=utf-8');
let wasteRefresh;
let restarting=false;
const inFlight=new Set(),RESTART_BUSY_MS=Number(process.env.FAMILIEN_RESTART_BUSY_MS??3000),RESTART_DRAIN_MS=Number(process.env.FAMILIEN_RESTART_DRAIN_MS??45000);
const hostWork=new Set(),publishHostActivity=()=>shoppingHostActivity.publish({runId:shoppingCoordinator.currentRunId(),activeRequests:inFlight.size+hostWork.size});
function trackHostWork(kind,work){const entry={at:Date.now(),kind};hostWork.add(entry);publishHostActivity();const finish=()=>{hostWork.delete(entry);shoppingHostActivity.slow({kind,startedAt:entry.at});publishHostActivity();};try{const result=work();if(result?.then)return result.finally(finish);finish();return result;}catch(error){finish();throw error;}}
const servers=[];
const clarificationRoutes=clarificationHandler({store,send,json,onQueued:()=>dispatchTick()});
const dispatchTick=()=>{if(!restarting&&!process.env.FAMILIEN_NO_DISPATCH)trackHostWork('dispatcher-poll',()=>{ingestionDispatcher.poll();phoneDispatcher.tick();});};
const host = "127.0.0.1";
const port = Number(process.env.FAMILIEN_PORT ?? 4318);
oda=createOda({dataDir:DATA_DIR,shopping:store.shopping,redirectUrl:`http://127.0.0.1:${port}/api/shopping/oda/callback`});
const shoppingMaintenance=createShoppingMaintenance({store,oda,kassal:{status:()=>kassal.status(),product:input=>kassal.product(input)},enabled:()=>!restarting&&!process.env.FAMILIEN_NO_DISPATCH&&(readConfig('collector.json').dispatch?.enabled===true||assortmentConfig.enabled&&assortmentConfig.reviewedPriceRefreshEnabled===true)});
const odaCart=createOdaCart({oda,shopping:store.shopping});
const kassal=createKassal({dataDir:DATA_DIR});
let sesumConfig={enabled:false};
try{sesumConfig=readConfig('shopping-sesum.json');}catch(error){if(error.code!=='ENOENT')throw error;}
sesum=createSesumCollector({dataDir:DATA_DIR,config:sesumConfig,families:()=>store.shopping.sesumFamilies(),receivePrices:input=>store.shopping.sesumReceivePrices(input),receiveMetadata:input=>store.shopping.sesumReceiveMetadata(input)});
assortmentCollection=createAssortmentCollection({dataDir:DATA_DIR,config:assortmentConfig,kassal,receiveSesum:input=>store.shopping.assortment.receiveSesum(input),receiveKassal:input=>store.shopping.assortment.receiveKassal(input),receiveUnavailable:input=>store.shopping.assortment.receiveSesumAvailability(input),receiveCategories:input=>store.shopping.taxonomy?.receive(input),reuseSesum:input=>store.shopping.assortment.attachSesumCategories(input),categoryIsLeaf:id=>store.shopping.taxonomy?.isLeaf(id)===true});
const sesumStatus=()=>({...sesum.status(),priceIntegration:store.shopping.sesumPriceStatus(),assortmentCollection:assortmentCollection.status()});
PUBLIC_FILES.set('shopping-view.mjs','text/javascript; charset=utf-8');PUBLIC_FILES.set('barcode.mjs','text/javascript; charset=utf-8');
PUBLIC_FILES.set('shopping.css','text/css; charset=utf-8');
PUBLIC_FILES.set('pantry-groups.mjs','text/javascript; charset=utf-8');
PUBLIC_FILES.set('library-explorer.mjs','text/javascript; charset=utf-8');PUBLIC_FILES.set('library-explorer-core.mjs','text/javascript; charset=utf-8');PUBLIC_FILES.set('library-explorer.css','text/css; charset=utf-8');
const sessionMaintenance = createSessionMaintenance({dataDir:DATA_DIR});

function send(res, status, value, type = "application/json; charset=utf-8") {
  const body = Buffer.isBuffer(value) ? value : type.startsWith("application/json") ? Buffer.from(JSON.stringify(value)) : Buffer.from(value);
  res.writeHead(status, { "Content-Type": type, "Content-Length": body.length, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(body);
}

async function body(req, max = 50 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new Error("Forespørselen er for stor.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function json(req) {
  const bytes = await body(req, 6 * 1024 * 1024);
  return JSON.parse(bytes.toString("utf8"));
}

async function handle(req, res) {
  let requestEntry;
  if(!req.url.startsWith('/api/doorbell/events')){requestEntry={at:Date.now(),kind:'http-request'};inFlight.add(requestEntry);publishHostActivity();res.once('close',()=>{inFlight.delete(requestEntry);shoppingHostActivity.slow({kind:requestEntry.kind,startedAt:requestEntry.at});publishHostActivity();});}
  try {
    const path = new URL(req.url, `http://${host}:${port}`).pathname;
    const method = req.method;
    if(requestEntry)requestEntry.kind=method+' '+path.split('/').slice(0,4).join('/');
    if(await clarificationRoutes(req,res))return;
    if(path.startsWith('/api/shopping/assortment/')){
      if(!sesumSenderAllowed(req.headers,{write:method==='POST'}))return send(res,403,{error:'Invalid local assortment sender.'});
      if(method==='POST'&&!String(req.headers['content-type']??'').toLowerCase().startsWith('application/json'))return send(res,403,{error:'Assortment operations require JSON.'});
      if(path==='/api/shopping/assortment/status'&&method==='GET')return send(res,200,{...(store.shopping.taxonomy?{enabled:true,...store.shopping.taxonomy.status()}:store.shopping.assortment.status()),collection:assortmentCollection.status()});
      if(path==='/api/shopping/assortment/taxonomy-plan'&&method==='GET')return send(res,200,store.shopping.taxonomyBootstrapPlan());
      if(path==='/api/shopping/assortment/taxonomy-category-collect'&&method==='POST'){
        const plan=store.shopping.taxonomyBootstrapPlan(),ids=[...new Set(plan.watchLinks.flatMap(l=>l.categoryIds))];
        if(!ids.length)throw Error('Associate actual household categories before collecting their products.');
        return send(res,200,{categories:ids.length,collection:assortmentCollection.bootstrap({leafSelection:true,categoryUrls:ids.map(id=>'https://www.sesum.no/kategori/'+id)})});
      }
      if(path==='/api/shopping/assortment/taxonomy-watch-link'&&method==='POST')return send(res,200,store.shopping.taxonomy.linkWatch(await json(req)));
      if(path==='/api/shopping/assortment/taxonomy-product'&&method==='GET')return send(res,200,store.shopping.taxonomy.dossier(new URL(req.url,'http://localhost').searchParams.get('productKey')));
      if(path==='/api/shopping/assortment/taxonomy-place'&&method==='POST')return send(res,200,store.shopping.taxonomy.place(await json(req)));
      if(path==='/api/shopping/assortment/taxonomy-bootstrap'&&method==='POST'){
        const plan=store.shopping.taxonomyBootstrapPlan(),urls=[...new Set(plan.families.flatMap(f=>f.products.filter(p=>p.source==='sesum').slice(0,2).map(p=>p.sourceUrl)))];
        return send(res,200,{families:plan.familyCount,products:urls.length,collection:assortmentCollection.bootstrap({productUrls:urls})});
      }
      if(path==='/api/shopping/assortment/oda-unavailable'&&method==='POST')return send(res,200,store.shopping.assortment.receiveOdaAvailability(await json(req)));
      if(path==='/api/shopping/assortment/oda-import'&&method==='POST'){
        const result=await oda.readCatalog(await json(req)),products=[...new Map(result.result.flatMap(r=>r.products).map(p=>[p.id,p])).values()];
        const receipt=store.shopping.assortment.receiveOda({products,observedAt:result.observedAt});return send(res,200,{...receipt,page:result.page,observedAt:result.observedAt,queries:result.result.map(r=>({query:r.query,hasMore:r.hasMore,productIds:r.products.map(p=>p.id)}))});
      }
      if(path==='/api/shopping/assortment/families'&&method==='GET'){const q=new URL(req.url,'http://localhost').searchParams;return send(res,200,store.shopping.agentGroupSearch(q.get('query'),{offset:Number(q.get('offset')??0),limit:Number(q.get('limit')??20),expectedFingerprint:q.get('expectedFingerprint')}));}
      if(path==='/api/shopping/assortment/product'&&method==='GET')return send(res,200,store.shopping.assortment.dossier(new URL(req.url,'http://localhost').searchParams.get('productKey')));
      if(path==='/api/shopping/assortment/classify'&&method==='POST')return send(res,200,store.shopping.assortment.classify(await json(req)));
      if(path==='/api/shopping/assortment/start'&&method==='POST')return send(res,200,assortmentCollection.start(await json(req)));
      if(path==='/api/shopping/assortment/validate'&&method==='POST')return send(res,200,assortmentCollection.validate(await json(req)));
      if(path==='/api/shopping/assortment/pause'&&method==='POST')return send(res,200,assortmentCollection.pause());
      if(path==='/api/shopping/assortment/resume'&&method==='POST')return send(res,200,assortmentCollection.resume());
      if(path==='/api/shopping/assortment/step'&&method==='POST')return send(res,200,await assortmentCollection.step());
      if(path==='/api/shopping/assortment/import'&&method==='POST'){
        const input=await json(req),offset=input.offset??0,limit=input.limit??100;if(!Number.isSafeInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>100)throw Error('Use an explicit bounded import page.');
        const rows=sesum.catalog().items,selected=rows.slice(offset,offset+limit);let observed=0;
        observed=store.shopping.assortment.importSesum(selected).observed;
        return send(res,200,{observed,total:rows.length,offset,nextOffset:offset+selected.length<rows.length?offset+selected.length:null,sourceReads:0});
      }
      return send(res,405,{error:'Unknown assortment operation.'});
    }
    if(path.startsWith('/api/shopping/sesum/')){
      const extension=path==='/api/shopping/sesum/work'||path==='/api/shopping/sesum/receive';
      if(!sesumSenderAllowed(req.headers,{extension,write:method==='POST'}))return send(res,403,{error:'Ugyldig Sesum-avsender.'});
      if(method==='POST'&&!String(req.headers['content-type']??'').toLowerCase().startsWith('application/json'))return send(res,403,{error:'Sesum krever JSON.'});
      if(path==='/api/shopping/sesum/work'&&method==='GET'){
        const peek=new URL(req.url,`http://${host}`).searchParams.get('peek')==='1';
        if(assortmentConfig.enabled){if(assortmentConfig.familySource==='sesum'&&!peek&&!supportsSesumCatalogue(req.headers['x-family-collector-version'])&&req.headers['x-family-request']!=='1')return send(res,200,{enabled:false,jobs:[],reason:'collector-update-required',minimumVersion:'1.9.1'});return send(res,200,assortmentCollection.work({peek,priorityProducts:odaCart.shelfPriority()}));}
        if(!peek)await sesum.replayPending();
        return send(res,200,sesum.work({peek}));
      }
      if(path==='/api/shopping/sesum/status'&&method==='GET')return send(res,200,sesumStatus());
      if(path==='/api/shopping/sesum/discovery-trace'&&method==='GET'){const q=new URL(req.url,`http://${host}`).searchParams;return send(res,200,sesum.discoveryTrace({familyId:q.get('familyId'),productId:q.get('productId')}));}
      if(path==='/api/shopping/sesum/candidates'&&method==='GET'){
        const query=new URL(req.url,`http://${host}`).searchParams;
        return send(res,200,store.shopping.sesumCandidates(query.get('familyId')??undefined,query.get('sourceKey')??undefined));
      }
      if(path==='/api/shopping/sesum/placement'&&method==='GET')return send(res,200,store.shopping.sesumPlacement(new URL(req.url,`http://${host}`).searchParams.get('sourceKey')??undefined));
      if(path==='/api/shopping/sesum/offers'&&method==='GET')return send(res,200,store.shopping.sesumOfferCandidates(new URL(req.url,`http://${host}`).searchParams.get('familyId')??undefined));
      if(path==='/api/shopping/sesum/offer-review'&&method==='POST')return send(res,200,store.shopping.sesumOfferReview(await json(req)));
      if(path==='/api/shopping/sesum/catalog'&&method==='GET')return send(res,200,sesum.catalog({familyId:new URL(req.url,`http://${host}`).searchParams.get('familyId')}));
      if(path==='/api/shopping/sesum/receive'&&method==='POST'){const input=await json(req);return send(res,200,await (input.runId?.startsWith('assortment-')?assortmentCollection:sesum).receive(input));}
      if(path==='/api/shopping/sesum/review'&&method==='POST')return send(res,200,store.shopping.sesumPriceReview(await json(req)));
      if(path==='/api/shopping/sesum/register'&&method==='POST')return send(res,200,store.shopping.sesumRegister(await json(req)));
      if(path==='/api/shopping/sesum/refresh'&&method==='POST'){sesum.refresh();return send(res,200,sesumStatus());}
      if(path==='/api/shopping/sesum/retry'&&method==='POST')return send(res,200,sesum.retry(await json(req)));
      if(path==='/api/shopping/sesum/metadata-import'&&method==='POST')return send(res,200,await sesum.replayMetadata());
      return send(res,405,{error:'Ukjent Sesum-operasjon.'});
    }
    if(path==='/shopping-setup'&&method==='GET')return send(res,200,readFileSync(join(root,'public','shopping-setup.html')),'text/html; charset=utf-8');
    if(path==='/api/ingestion/dispatcher/shopping/review-stop'&&method==='POST'){
      if(req.headers['x-family-request']!=='1'||!String(req.headers['content-type']??'').startsWith('application/json')||(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host))return send(res,403,{error:'Explicit local operator review requires JSON and a valid sender.'});
      const input=await json(req),receipt=shoppingCoordinator.reviewStop(input);
      const dispatcher=input.resumeShopping===true?await ingestionDispatcher.requestShopping({retryFailed:true,preferParallel:true}):ingestionDispatcher.status();
      return send(res,200,{receipt,dispatcher});
    }
    if(path==='/api/shopping/agent-worker'&&method==='POST'){
      if(!String(req.headers['content-type']??'').startsWith('application/json'))return send(res,403,{error:'Worker requires JSON.'});
      const input=await json(req);try{
        if(requestEntry)requestEntry.kind='worker/'+String(input.call??'unknown').replace(/[^a-z_]/g,'').slice(0,40)+(input.input?.operation?'/'+String(input.input.operation).replace(/[^a-z-]/g,'').slice(0,40):'');
        // Authenticate immediately and again at execution, so a queued request
        // cannot survive a revoked capability or run after its client leaves.
        const pulse=await shoppingCoordinator.handle(input.workerId,req.headers['x-family-worker'],'heartbeat',{});
        const result=input.call==='heartbeat'?{...pulse,hostPid:process.pid,runId:shoppingCoordinator.currentRunId()}:await shoppingWorkerRequests.run({isConnected:()=>!req.aborted&&!res.destroyed,execute:()=>trackHostWork('execute:'+requestEntry.kind,()=>shoppingCoordinator.handle(input.workerId,req.headers['x-family-worker'],input.call,input.input))});
        return send(res,200,result);
      }catch(error){return send(res,/capability.*revoked/.test(error.message)?403:409,{error:error.message});}
    }
    if(path==='/api/shopping/agent-context'&&method==='POST'){
      if(req.headers['x-family-request']!=='1')return send(res,403,{error:'Ugyldig avsender.'});
      return send(res,200,store.shopping.agentContext(await json(req)));
    }
    if(path==='/api/shopping/agent-placement'&&method==='POST'){
      if(req.headers['x-family-request']!=='1')return send(res,403,{error:'Ugyldig avsender.'});
      return send(res,200,store.shopping.agentPlacement(await json(req)));
    }
    if(path==='/api/shopping/market-refresh-plan'&&method==='GET')return send(res,200,{watchIds:shoppingMaintenance.marketPlan()});
    if(path==='/api/shopping/market-refresh'&&method==='POST'){
      if(req.headers['x-family-request']!=='1')return send(res,403,{error:'Ugyldig avsender.'});
      return send(res,200,await shoppingMaintenance.runMarket((await json(req)).watchIds));
    }
    if(path==='/api/shopping'&&method==='GET')return send(res,200,{...store.shopping.view(),oda:oda.status(),kassal:kassal.status()});
    if(path==='/api/shopping/family'&&method==='GET')return send(res,200,{...store.shopping.familyView(),oda:oda.status()});
    if(path==='/api/shopping/summary'&&method==='GET')return send(res,200,store.shopping.familySummary());
    if(path==='/api/shopping/product-info'&&method==='GET'){const params=new URL(req.url,`http://${host}`).searchParams;return send(res,200,store.shopping.productInfo({key:params.get('key'),watchId:params.get('watchId')}));}
    if(path==='/api/shopping/explore'&&method==='GET'){const bundle=await store.shopping.explorer.bundle();if(bundle.status!=='ready')return send(res,200,{status:bundle.status});return sendExplorerBundle(req,res,bundle);}
    if(path==='/api/shopping/explore-offers'&&method==='GET')return send(res,200,store.shopping.explorer.offers());
    if(path==='/api/shopping/explore-ingredients'&&method==='GET')return send(res,200,await store.shopping.explorer.ingredients(new URL(req.url,`http://${host}`).searchParams.get('q')));
    if(path==='/api/shopping/explore-family'&&method==='GET')return send(res,200,store.shopping.explorer.family(new URL(req.url,`http://${host}`).searchParams.get('id')));
    if(path==='/api/shopping/feed'&&method==='POST')return send(res,200,store.shopping.feed(await json(req)));
    if(path==='/api/shopping/source'&&method==='GET'){const offer=store.shopping.offerSource(new URL(req.url,`http://${host}`).searchParams.get('offerId'));const loaded=await offerSources.load(offer.sourceUrl);return send(res,200,loaded.kind==='pdf'?{kind:'pdf',page:flyerPage(offer.evidence)}:{kind:'page',qr:await QRCode.toDataURL(offer.sourceUrl,{width:360,margin:2})});}
    if(path==='/api/shopping/source/file'&&method==='GET'){const offer=store.shopping.offerSource(new URL(req.url,`http://${host}`).searchParams.get('offerId'));const loaded=await offerSources.load(offer.sourceUrl);if(loaded.kind!=='pdf')return send(res,404,{error:'Kilden er ikke en PDF.'});return send(res,200,loaded.bytes,'application/pdf');}
    if(path==='/api/shopping/checklist'&&method==='GET')return send(res,200,store.shopping.checklist());
    if(path==='/api/shopping/library-audit'&&method==='GET')return send(res,200,store.shopping.libraryAudit());
    if(path==='/api/shopping/library-candidates'&&method==='GET')return send(res,200,store.shopping.libraryLinkCandidates(new URL(req.url,`http://${host}`).searchParams.get('watchId')??undefined));
    if(path==='/api/shopping/library-search'&&method==='GET'){const params=new URL(req.url,`http://${host}`).searchParams;return send(res,200,store.shopping.librarySearch(params.get('q'),params.get('limit')));}
    if(path==='/api/shopping/queue'&&method==='GET')return send(res,200,store.shopping.queue());
    if(path==='/api/shopping/stock-intake'&&method==='GET')return send(res,200,store.shopping.stockIntake.list());
    const stockItem=/^\/api\/shopping\/stock-intake\/([a-f0-9-]{36})$/.exec(path);
    if(stockItem&&method==='GET')return send(res,200,store.shopping.stockIntake.get(stockItem[1]));
    const stockImage=/^\/api\/shopping\/stock-image\/([a-f0-9-]{36})\/([a-f0-9-]{36})$/.exec(path);
    if(stockImage&&method==='GET'){const image=store.shopping.stockIntake.image(stockImage[1],stockImage[2]);return send(res,200,image.bytes,image.attachment.mimeType);}
    if(path==='/api/shopping/catalog'&&method==='GET')return send(res,200,store.shopping.catalogEntries(new URL(req.url,`http://${host}`).searchParams.get('watchId')??undefined));
    if(path==='/api/shopping/image'&&method==='GET'){const url=store.shopping.imageSource(new URL(req.url,`http://${host}`).searchParams.get('id'));const image=url?await productImages.load(url):null;if(!image)return send(res,404,{error:'Fant ikke bildet.'});res.setHeader('Cache-Control','private, max-age=86400');return send(res,200,image.bytes,image.type);}
    if(path==='/api/shopping/oda/live'&&method==='GET')return send(res,200,await odaCart.read(new URL(req.url,`http://${host}`).searchParams.has('force')));
    if(path==='/api/shopping/oda/tools'&&method==='GET')return send(res,200,await oda.tools());
    if(path==='/api/shopping/oda/refresh-plan'&&method==='GET')return send(res,200,store.shopping.odaRefreshPlan({watchId:new URL(req.url,`http://${host}`).searchParams.get('watchId')??undefined}));
    if(path==='/api/shopping/oda/callback'&&method==='GET'){
      await oda.callback(Object.fromEntries(new URL(req.url,`http://${host}`).searchParams));
      return send(res,200,'Oda er tilkoblet. Gå tilbake til Handel og hent ordrehistorikken.','text/plain; charset=utf-8');
    }
    if(path.startsWith('/api/shopping/')&&method==='POST'){
      if(req.headers['x-family-request']!=='1'||(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host))return send(res,403,{error:'Ugyldig avsender.'});
      const stockUpload=/^\/api\/shopping\/stock-intake\/([a-f0-9-]{36})\/files\/(\d)$/.exec(path);
      if(stockUpload)return send(res,200,store.shopping.stockIntake.upload(stockUpload[1],Number(stockUpload[2]),{bytes:await body(req,10*1024*1024),fileName:decodeURIComponent(req.headers['x-file-name']??'lagerbilde')}));
      const input=await json(req);
      if(input&&typeof input==='object'&&input.familyId!==undefined&&input.watchId===undefined)input.watchId=input.familyId; // One concept outward, one stored key.
      if(path==='/api/shopping/stock-intake')return send(res,200,store.shopping.stockIntake.begin(input));
      const stockSubmit=/^\/api\/shopping\/stock-intake\/([a-f0-9-]{36})\/submit$/.exec(path);
      if(stockSubmit){const result=store.shopping.stockIntake.submit(stockSubmit[1]);send(res,200,result);queueMicrotask(dispatchTick);return;}
      if(path==='/api/shopping/stock-review')return send(res,200,store.shopping.stockIntake.review(input));
      if(path==='/api/shopping/stock-scan')return send(res,200,store.shopping.stockScan(input));
      if(path==='/api/shopping/library-link')return send(res,200,store.shopping.libraryLink(input));
      if(path==='/api/shopping/library-family-reopen')return send(res,200,store.shopping.familyReopen(input));
      if(path==='/api/shopping/library-list-family')return send(res,200,store.shopping.listFamily(input));
      if(path==='/api/shopping/library-audit-ack')return send(res,200,store.shopping.libraryAuditAck(input));
      if(path==='/api/shopping/stock-action')return send(res,200,store.shopping.stockIntake.action(input));
      if(path==='/api/shopping/kassal/configure')return send(res,200,kassal.configure(input));
      if(path==='/api/shopping/kassal/search')return send(res,200,await kassal.search(input));
      if(path==='/api/shopping/kassal/stores')return send(res,200,await kassal.stores(input));
      if(path==='/api/shopping/kassal/product')return send(res,200,await kassal.product(input));
      if(path==='/api/shopping/kassal/ean')return send(res,200,await kassal.ean(input));
      if(path==='/api/shopping/kassal/history')return send(res,200,await kassal.history(input));
      if(path==='/api/shopping/orders')return send(res,200,store.shopping.importOrders(input));
      if(path==='/api/shopping/settings')return send(res,200,store.shopping.settings(input));
      if(path==='/api/shopping/oda/refresh')return send(res,200,await oda.refreshPrices(input));
      if(path==='/api/shopping/list')return send(res,200,await odaCart.list(input));
      if(path==='/api/shopping/oda/line')return send(res,200,await odaCart.change(input));
      if(path==='/api/shopping/oda/swap')return send(res,200,await odaCart.swap(input));
      if(path==='/api/shopping/pantry')return send(res,200,store.shopping.pantry(input));
      if(path==='/api/shopping/item')return send(res,200,store.shopping.item(input));
      if(path==='/api/shopping/deal')return send(res,200,store.shopping.dealAction(input));
      if(path==='/api/shopping/bargain')return send(res,200,store.shopping.bargainAction(input));
      if(path==='/api/shopping/unwanted')return send(res,200,store.shopping.unwantedAction(input));
      if(path==='/api/shopping/follow')return send(res,200,store.shopping.followCategory(input));
      if(path==='/api/shopping/link')return send(res,200,store.shopping.link(input));
      if(path==='/api/shopping/watch')return send(res,200,store.shopping.watch(input));
      if(path==='/api/shopping/offer')return send(res,200,store.shopping.offer(input));
      if(path==='/api/shopping/review')return send(res,200,store.shopping.review(input));
      if(path==='/api/shopping/nutrition')return send(res,200,store.shopping.nutrition(input));
      if(path==='/api/shopping/market')return send(res,200,store.shopping.market(input));
      if(path==='/api/shopping/catalog')return send(res,200,store.shopping.catalogObserve(input));
      if(path==='/api/shopping/catalog-review')return send(res,200,store.shopping.catalogReview(input));
      if(path==='/api/shopping/oda/connect')return send(res,200,await oda.authorize());
      if(path==='/api/shopping/oda/sync')return send(res,200,await oda.sync());
      if(path==='/api/shopping/oda/probe'){const result=await oda.probeLimit(input);store.shopping.recordOdaLimit(result);return send(res,200,result);}
      if(path==='/api/shopping/oda/review')return send(res,200,store.shopping.cartReview(await oda.cart()));
      if(path==='/api/shopping/oda/search')return send(res,200,await oda.search(input));
      if(path==='/api/shopping/oda/add')return send(res,200,await oda.addToCart(input));
      if(path==='/api/shopping/oda/cart')return send(res,200,await oda.cart());
    }
    if(path==='/google-setup'&&method==='GET')return send(res,200,readFileSync(join(root,'public','google-setup.html')),'text/html; charset=utf-8');
    if(path==='/api/google/status'&&method==='GET')return send(res,200,googlePublisher.status());
    if(path==='/api/google/callback'&&method==='GET'){
      await googlePublisher.callback(Object.fromEntries(new URL(req.url,`http://${host}`).searchParams));
      return send(res,200,'Google er tilkoblet. Du kan lukke dette vinduet.','text/plain; charset=utf-8');
    }
    if(path.startsWith('/api/google/')&&method==='POST'){
      if(req.headers['x-family-request']!=='1'||(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host))return send(res,403,{error:'Ugyldig avsender.'});
      if(path==='/api/google/configure')return send(res,200,googlePublisher.configure(await json(req)));
      if(path==='/api/google/authorize')return send(res,200,googlePublisher.authorize());
      if(path==='/api/google/publish')return send(res,200,await googlePublisher.publish());
    }
    if(path==='/api/maintenance/backup'&&method==='POST') {
      if(req.headers['x-family-request']!=='1'||(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host))return send(res,403,{error:'Ugyldig avsender.'});
      return send(res,200,store.backupArchive(await json(req)));
    }
    if(path==='/api/maintenance/text-repair'&&method==='POST') {
      if(req.headers['x-family-request']!=='1'||(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host))return send(res,403,{error:'Ugyldig avsender.'});
      return send(res,200,store.repairText(await json(req)));
    }
    if(path==='/api/maintenance/restart'&&method==='POST') {
      if(req.headers['x-family-request']!=='1'||(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host))return send(res,403,{error:'Ugyldig avsender.'});
      // Independent ingestion retains its lease; a child agent needs this parent.
      if(phoneDispatcher.status().running||ingestionDispatcher.status().running||shoppingMaintenance.status().running)return send(res,409,{error:'En agent eller prisoppfriskning startet av tjenesten kjører. Prøv omstart når denne er ferdig.'});
      if(restarting)return send(res,409,{error:'Omstart pågår.'});
      // The listeners close for good once a drain starts, so let slow work finish
      // first. Until then the family keeps a working service.
      const slow=[...inFlight].filter(entry=>Date.now()-entry.at>RESTART_BUSY_MS).length;
      if(slow)return send(res,409,{error:'Tjenesten er opptatt med en lang forespørsel.',busy:slow});
      restarting=true;
      res.setHeader('Connection','close');
      res.once('finish',()=>{
        doorbell.close();homeAssistant.close();
        let remaining=servers.length;
        for(const server of servers)server.close(()=>{if(--remaining===0)process.exit(0);});
        // Keep reaping: a keep-alive client that goes on sending requests over one
        // socket would otherwise hold the drain open while nobody can connect.
        setInterval(()=>{for(const server of servers)server.closeIdleConnections();},100);
        setTimeout(()=>{for(const server of servers)server.closeAllConnections();},RESTART_DRAIN_MS);
        setTimeout(()=>process.exit(0),RESTART_DRAIN_MS+3000);
      });
      return send(res,202,{accepted:true,note:'Avslutter åpne forespørsler og bevarer kjøringslåsen.'});
    }
    if(path==='/api/home-assistant'&&method==='GET')return send(res,200,await homeAssistant.refresh());
    if(path==='/api/doorbell/status'&&method==='GET')return send(res,200,await doorbell.status());
    if(path==='/api/doorbell/events'&&method==='GET')return doorbell.sse(req,res);
    if(path==='/api/doorbell/frame'&&method==='POST'){
      if(req.headers['x-family-request']!=='1'||(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host))return send(res,403,{error:'Ugyldig avsender.'});
      return send(res,200,doorbell.recordFrame(await json(req)));
    }
    if(['/api/home-assistant/command','/api/home-assistant/connect'].includes(path)&&method==='POST') {
      if(req.headers['x-family-request']!=='1'||(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host))return send(res,403,{error:'Ugyldig avsender.'});
      const input=await json(req);return send(res,200,path.endsWith('/connect')?await homeAssistant.connect(input.token):await homeAssistant.command(input));
    }
    if (path.startsWith('/send/finance') || path.startsWith('/send/api/finance')) return send(res,403,{error:'Familieøkonomi åpnes på /okonomi/ på denne PC-en eller på den godkjente mobiladressen.'});
    // Household PC: the finance page is locked behind an adult PIN. The kiosk port refuses it.
    if(path==='/okonomi'&&method==='GET'){res.writeHead(302,{Location:'/okonomi/'});return res.end();}
    const financeAsset={'/okonomi/':['finance.html','text/html; charset=utf-8'],'/okonomi/finance.js':['finance.js','text/javascript; charset=utf-8'],'/okonomi/finance.css':['finance.css','text/css; charset=utf-8']}[path];
    if(financeAsset&&method==='GET'){
      res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
      res.setHeader('Referrer-Policy','no-referrer');
      return send(res,200,readFileSync(join(root,'public',financeAsset[0])),financeAsset[1]);
    }
    if(path.startsWith('/api/finance/agent/'))return finance.agent({path,req,res,send,json});
    if(path==='/api/finance'||path.startsWith('/api/finance/')){
      if(method==='POST'&&(req.headers['x-family-request']!=='1'||(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)))return send(res,403,{error:'Ugyldig avsender.'});
      return finance.desktop({path,req,res,send,json});
    }
    if(path==='/send'||path.startsWith('/send/'))return mobileHandle(req,res);
    if(path==='/phone-setup'&&method==='GET')return send(res,200,readFileSync(join(root,'public','phone-admin.html')),'text/html; charset=utf-8');
    if(path==='/phone-admin.js'&&method==='GET')return send(res,200,readFileSync(join(root,'public','phone-admin.js')),'text/javascript; charset=utf-8');
    if(path==='/api/phone/access'&&method==='GET')return send(res,200,readConfig('phone-access.json'));
    if(path==='/api/phone/invite'&&method==='POST') {
      const invite=store.phone.invite(),access=readConfig('phone-access.json');
      const url=`${access.url}#pair=${invite.code}`;
      return send(res,200,{...invite,url,qr:await QRCode.toDataURL(url,{width:256,margin:2})});
    }
    if(path==='/api/phone/devices/revoke'&&method==='POST')return send(res,200,store.phone.revokeDevices());
    if(path==='/api/phone/inbox'&&method==='GET')return send(res,200,store.phone.list());
    if(path==='/api/phone/message'&&method==='POST'){
      if(req.headers['x-family-request']!=='1'||(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host))return send(res,403,{error:'Ugyldig avsender.'});
      const input=await json(req);
      if(!input.senderMemberId||!String(input.text??'').trim())throw Error('Tekst og avsender kreves.');
      const item=store.phone.begin({...input,fileCount:0},'family-chat',{senderMemberId:input.senderMemberId});
      store.phone.submit(item.id,'family-chat');send(res,200,item);queueMicrotask(dispatchTick);return;
    }
    if(path==='/api/phone/dispatcher'&&method==='GET')return send(res,200,phoneDispatcher.status());
    if(path==='/api/ingestion/dispatcher'&&method==='GET')return send(res,200,{...ingestionDispatcher.status(),shoppingCoordinator:shoppingCoordinator.status(),automaticShopping:shoppingMaintenance.status(),workerHostActivity:shoppingHostActivity.status()});
    if(path==='/api/ingestion/dispatcher/shopping'&&method==='POST'){
      if(req.headers['x-family-request']!=='1'||(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host))return send(res,403,{error:'Ugyldig avsender.'});
      const bytes=await body(req,1024),input=bytes.length?JSON.parse(bytes.toString('utf8')):{};
      return send(res,200,ingestionDispatcher.requestShopping(input));
    }
    if(path==='/api/ingestion/dispatcher/resume-after-login'&&method==='POST'){
      if(req.headers['x-family-request']!=='1'||(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host))return send(res,403,{error:'Ugyldig avsender.'});
      return send(res,200,ingestionDispatcher.resumeAfterLogin());
    }
    if(path==='/api/change-completion'&&method==='GET')return send(res,200,store.changeCompletion());
    if(path==='/api/calendar-actions'&&method==='GET')return send(res,200,store.calendarActions());
    const calendarAction=path.match(/^\/api\/events\/([a-f0-9]{24})\/calendar-action$/);
    if(calendarAction&&method==='POST')return send(res,200,store.calendarAction(calendarAction[1],await json(req)));
    const singleEvent=path.match(/^\/api\/events\/([a-f0-9]{24})$/);
    if(singleEvent&&method==='GET') {const event=store.event(singleEvent[1]);return send(res,event?200:404,event??{error:'Ukjent oppføring.'});}
    const eventHistory=/^\/api\/events\/([a-f0-9]{24})\/history$/.exec(path);
    if(eventHistory&&method==='GET'){const original=store.eventHistory(eventHistory[1]);return send(res,original?200:404,original??{error:'Ukjent oppføring.'});}
    if(path==='/api/events/merge'&&method==='POST')return send(res,200,store.mergeEvents(await json(req)));
    const phoneReview=path.match(/^\/api\/phone\/inbox\/([a-f0-9]{24})\/review$/);
    if(phoneReview&&method==='POST')return send(res,200,store.phone.review(phoneReview[1],await json(req)));
    if (path === '/api/waste/refresh' && method === 'POST') {
      const input = await json(req);
      const config = readConfig('sources.json').waste;
      if (!config?.enabled) throw new Error('Renovasjon er ikke konfigurert.');
      wasteRefresh ??= refreshWaste(store,config,{force:input.force===true}).finally(()=>{wasteRefresh=null;});
      return send(res,200,await wasteRefresh);
    }
    if (path === "/api/session-maintenance" && method === "GET") {
      const lease = store.snapshot().runLease;
      return send(res,200,{...sessionMaintenance.snapshot(),busy:!!lease && Date.parse(lease.expiresAt)>Date.now()});
    }
    if (path === '/api/session-maintenance/history' && method === 'GET') return send(res,200,sessionMaintenance.history());
    if (path === "/api/session-maintenance" && method === "POST") {
      return send(res,200,sessionMaintenance.record(await json(req)));
    }
    if (method === "GET" && path === "/health") return send(res, 200, { ok: true, service: "Familien", time: new Date().toISOString(), dataDir: DATA_DIR, pid: process.pid });
    if (method === "GET" && path === "/") return send(res, 200, readFileSync(join(root, "public", "index.html")), "text/html; charset=utf-8");
    if(method==='GET'&&path==='/clarifications-view.mjs')return send(res,200,readFileSync(join(root,'public','clarifications-view.mjs')),'text/javascript; charset=utf-8');
    if(method==='GET'&&path==='/clarifications.css')return send(res,200,readFileSync(join(root,'public','clarifications.css')),'text/css; charset=utf-8');
    if (method === "GET" && path === "/app.css") return send(res, 200, readFileSync(join(root, "public", "app.css")), "text/css; charset=utf-8");
    if (method === "GET" && path === "/app.js") return send(res, 200, readFileSync(join(root, "public", "app.js")), "text/javascript; charset=utf-8");
    if(method==='GET'&&path==='/home-view.mjs')return send(res,200,readFileSync(join(root,'public','home-view.mjs')),'text/javascript; charset=utf-8');
    if (method === "GET" && path === "/profile-editor.mjs") return send(res,200,readFileSync(join(root,"public","profile-editor.mjs")),"text/javascript; charset=utf-8");
    if (method === "GET" && path === "/profile-editor.css") return send(res,200,readFileSync(join(root,"public","profile-editor.css")),"text/css; charset=utf-8");
    if (method === "GET" && PUBLIC_FILES.has(path.slice(1))) return send(res,200,readFileSync(join(root,"public",path.slice(1))),PUBLIC_FILES.get(path.slice(1)));
    if (path === "/api/collector" && method === "POST") {
      if (req.headers['x-family-request'] !== '1' || !String(req.headers['content-type'] ?? '').startsWith('application/json')) return send(res, 403, { error: 'Ugyldig avsender.' });
      const input=await json(req);
      const previous=new Map(store.collectedItems(input.source).map(item=>[item.externalId,JSON.stringify([item.token,item.detail])]));
      const result=store.collectorIngest(input);
      if(!['health','heartbeat'].includes(input.kind))for(const item of store.collectedItems(input.source))if(previous.get(item.externalId)!==JSON.stringify([item.token,item.detail])||resources.list({externalId:item.externalId}).length)resources.discover(item);
      return send(res, 200, result);
    }
    if(path.startsWith('/api/resources')) {
      const query=new URL(req.url,`http://${host}`).searchParams;
      if(method==='GET' && path==='/api/resources')return send(res,200,resources.list({externalId:query.get('externalId'),status:query.get('status')}));
      if(method==='GET' && path==='/api/resources/item')return send(res,200,resources.read(query.get('id')));
      if(method==='GET' && path==='/api/resources/original')return send(res,200,resources.bytes(query.get('id')),'application/octet-stream');
      if(method==='POST') {
        if(req.headers['x-family-request']!=='1' || (req.headers.origin&&!req.headers.origin.startsWith('chrome-extension://')&&new URL(req.headers.origin).host!==req.headers.host))return send(res,403,{error:'Ugyldig avsender.'});
        const input=JSON.parse((await body(req,30*1024*1024)).toString('utf8'));
        if(path==='/api/resources/fetch')return send(res,200,await resources.retrieve(input.id,{force:input.force===true}));
        if(path==='/api/resources/register')return send(res,200,resources.register(input));
        if(path==='/api/resources/attach')return send(res,200,resources.attach(input.id,input.rawId));
        if(path==='/api/resources/follow')return send(res,200,resources.follow(input.id,input.urls));
        if(path==='/api/resources/receive')return send(res,200,await resources.accept(input.id,Buffer.from(input.base64,'base64'),{mimeType:input.mimeType}));
      }
    }
    if (path === "/api/collector/config" && method === "GET") {
      const config=store.collectorConfig();
      config.want.resources=collectorResourceRequests(resources.list());
      return send(res,200,config);
    }
    if (path === "/api/collector/status" && method === "GET") return send(res, 200, store.collectorStatus());
    if (path === '/api/collector/list' && method === 'GET') {
      const params = new URL(req.url,`http://${host}`).searchParams;
      return send(res,200,store.collectedList(params.get('source'),params.get('surface')));
    }
    if (path === "/api/collector/refresh" && method === "POST") return send(res, 200, store.collectorRefresh());
    if (path === "/api/collector/facebook-sweep" && method === "POST") return send(res, 200, store.collectorFacebookSweep());
    if (path === "/api/collector/item" && method === "GET") {
      const item=store.collectedItem(new URL(req.url, `http://${host}`).searchParams.get('id') ?? '');
      return send(res,200,{...item,resources:resources.discover(item)});
    }
    if (path === "/api/activity-feed" && method === "GET") return send(res, 200, store.activityFeedStatus());
    if(path==='/api/activity-facebook'&&method==='POST'){const input=await json(req);return send(res,200,store.activityFacebook(input.id,{ack:input.ack===true}));}
    if (path === "/api/activity-feed/candidates" && method === "POST") return send(res, 200, store.activityFeedCandidates(await json(req)));
    if (path === "/api/activity-feed/page" && method === "POST") { const input = await json(req); return send(res, 200, store.activityFeedPageText(String(input.id ?? ''), { ack: input.ack === true, full:input.full===true })); }
    if (path === "/api/activity-feed/refresh" && method === "POST") { const input = await json(req); return send(res, 200, await feedRunner.run({ force: input.force === true, sourceId:input.sourceId })); }
    if (method === "GET" && path === "/api/usage") return send(res,200,await usage.summary(Math.min(30,Math.max(1,Number(new URL(req.url,`http://${host}`).searchParams.get('days'))||7))));
    if (method === "GET" && path === "/api/weather") {
      const fixture=new URL(req.url,`http://${host}`).searchParams.get('fixture');
      return send(res,200,['rain','dry','snow'].includes(fixture)?fixtureWeather(fixture,Date.now(),weatherConfig):await weather.get());
    }
    if (method === "GET" && path === "/kiosk.mjs") return send(res, 200, readFileSync(join(root, "public", "kiosk.mjs")), "text/javascript; charset=utf-8");
    if (method === "GET" && path === "/mammoth.browser.js") return send(res,200,readFileSync(join(root,"node_modules","mammoth","mammoth.browser.js")),"text/javascript; charset=utf-8");
    if (method === "GET" && path === "/calendar-data.mjs") return send(res, 200, readFileSync(join(root, "public", "calendar-data.mjs")), "text/javascript; charset=utf-8");
    if (method === "GET" && path === "/document-viewer.mjs") return send(res,200,readFileSync(join(root,"public","document-viewer.mjs")),"text/javascript; charset=utf-8");
    if (method === "GET" && /^\/pdfjs\/(build\/pdf(?:\.worker)?\.mjs|(?:cmaps|standard_fonts|wasm)\/[a-zA-Z0-9_.-]+)$/.test(path)) return send(res,200,readFileSync(join(root,"node_modules","pdfjs-dist",path.slice(7))),path.endsWith(".mjs") ? "text/javascript; charset=utf-8" : path.endsWith(".wasm") ? "application/wasm" : "application/octet-stream");
    if (method === "GET" && path === "/api/state") {
      // ?view=dashboard: bare det stueskjermen trenger (uten gjennomgangslogg, dokumentkvitteringer og kjøringshistorikk, og bare råkort som avtaler viser til). ETag gir 304 uten kropp når ingenting er endret.
      const snapshot = store.snapshot();
      // Dashboard state never carries the private question evidence/history;
      // public questions and answers use the separate family DTO.
      delete snapshot.clarifications;
      snapshot.activities=Object.fromEntries(Object.entries(snapshot.activities??{}).filter(([,item])=>!item.mergedInto));
      snapshot.weeklyLetters = weeklyLetters(snapshot);
      const view = new URL(req.url, `http://${host}`).searchParams.get("view");
      let out = snapshot;
      if (view === "dashboard") {
        const referenced = new Set(Object.values(snapshot.events ?? {}).flatMap((event) => event.sourceRefs ?? []));
        for (const letter of snapshot.weeklyLetters) referenced.add(letter.rawId);
        out = { ...snapshot, reviewLedger: {}, documentReviews: {}, runs: [], rawItems: Object.fromEntries(Object.entries(snapshot.rawItems ?? {}).filter(([id]) => referenced.has(id))) };
      }
      const payload = Buffer.from(JSON.stringify(out));
      const etag = '"' + createHash("sha1").update(payload).digest("hex").slice(0, 20) + '"';
      const headers = { "Cache-Control": "no-store", "ETag": etag, "X-Content-Type-Options": "nosniff" };
      if (req.headers["if-none-match"] === etag) { res.writeHead(304, headers); return res.end(); }
      res.writeHead(200, { ...headers, "Content-Type": "application/json; charset=utf-8", "Content-Length": payload.length });
      return res.end(payload);
    }
    if (method === "GET" && path === "/api/activities") { const snapshot=store.snapshot(); return send(res,200,{items:Object.values(snapshot.activities).filter(item=>!item.mergedInto && (Date.parse(item.end)>Date.now() || ['pending','blocked'].includes(item.plan?.status))),sources:snapshot.activitySourceStatus}); }
    if (method === "POST" && path === "/api/activities") return send(res,200,store.upsertActivity(await json(req)));
    if (method === "POST" && path === "/api/activity-source-status") return send(res,200,store.activitySource(await json(req)));
    const activityHistory=path.match(/^\/api\/activities\/([a-f0-9]{24})\/history$/);
    if(method==='GET' && activityHistory) {
      const item=store.snapshot().activities[activityHistory[1]];
      return send(res,item?200:404,item??{error:'Ukjent aktivitet.'});
    }
    const activityRoute=path.match(/^\/api\/activities\/([a-f0-9]{24})\/(reaction|plan)$/);
    if (method === "POST" && activityRoute) return send(res,200,activityRoute[2]==="reaction"?store.activityReaction(activityRoute[1],await json(req)):store.activityPlan(activityRoute[1],await json(req)));
    if (method === "GET" && path === "/api/profile") return send(res, 200, store.profile());
    if (method === "POST" && path === "/api/profile/edit") return send(res, 200, store.editProfile(await json(req)));
    if (method === "GET" && path === "/api/runs") return send(res, 200, store.snapshot().runs);
    if (method === "GET" && path === "/api/run-history") {const q=new URL(req.url, `http://${host}:${port}`).searchParams;return send(res, 200, store.runHistory(q.get('before'),Number(q.get('limit')??30)));}
    if (method === "GET" && path === "/api/profile-queue") return send(res, 200, store.completionReport().profileReviews);
    if (method === "POST" && path === "/api/profile/facts") return send(res, 200, store.profileFact(await json(req)));
    if (method === "GET" && path === "/api/review-queue") return send(res, 200, store.reviewQueue());
    if (method === "GET" && path === "/api/completion") return send(res, 200, store.completionReport());
    if (method === "PUT" && path === "/api/profile") return send(res, 200, store.updateProfile(await json(req)));
    if (method === "POST" && path === "/api/raw") return send(res, 200, store.upsertRaw(await json(req)));
    if (method === "POST" && path === "/api/source-status") return send(res, 200, store.updateSource(await json(req)));
    if (method === "POST" && path === "/api/observe-list") return send(res, 200, store.observeListing(await json(req)));
    if (method === "POST" && path === "/api/source-items") return send(res,200,store.sourceItems(await json(req)));
    if (method === "POST" && path === "/api/mark-reviewed") return send(res, 200, store.markReviewed(await json(req)));
    if (method === "POST" && path === "/api/surface-status") return send(res, 200, store.updateSurface(await json(req)));
    if (method === "POST" && path === "/api/runs") return send(res, 200, store.recordRun(await json(req)));
    if (method === "POST" && path === "/api/run-lock") return send(res, 200, store.beginRun());
    if (method === "PUT" && path === "/api/run-lock") return send(res, 200, store.renewRun((await json(req)).token));
    if (method === "DELETE" && path === "/api/run-lock") return send(res, 200, store.endRun((await json(req)).token));
    let match = /^\/api\/raw\/([a-f0-9]{24})\/card$/.exec(path);
    const documentMatch = /^\/api\/documents\/([a-f0-9]{64})$/.exec(path);
    if (method === "GET" && documentMatch) return send(res, 200, store.documentStatus(documentMatch[1]));
    const receiptMatch = /^\/api\/raw\/([a-f0-9]{24})\/attachments\/([a-f0-9-]{36})\/review$/.exec(path);
    const taskMatch = /^\/api\/events\/([a-f0-9]{24})\/tasks\/([a-zA-Z0-9:_-]{1,100})$/.exec(path);
    const visibilityMatch = /^\/api\/events\/([a-f0-9]{24})\/visibility$/.exec(path);
    const splitMatch = /^\/api\/events\/([a-f0-9]{24})\/split-homework$/.exec(path);
    if (method === 'POST' && splitMatch) return send(res,200,store.splitHomework(splitMatch[1],await json(req)));
    if (method === 'POST' && visibilityMatch) {const event=store.setEventVisibility(visibilityMatch[1],await json(req));send(res,200,event);queueMicrotask(dispatchTick);return;}
    if (method === "POST" && taskMatch) return send(res,200,store.checkTask(taskMatch[1],taskMatch[2],await json(req)));
    if (method === "POST" && receiptMatch) return send(res, 200, store.reviewDocument(receiptMatch[1], receiptMatch[2], await json(req)));
    if (method === "GET" && match) {
      const item = store.snapshot().rawItems[match[1]];
      if (!item) return send(res, 404, { error: "Ukjent råelement." });
      const lines = [
        `Tittel: ${item.title}`, `Kilde: ${item.source}`, `Kilde-ID: ${item.externalId}`,
        `Publisert: ${item.publishedAt ?? "ukjent"}`, `Sett: ${item.observedAt}`,
        `Gruppe: ${item.groupName ?? "ukjent"}`, `Personer: ${item.memberIds.join(", ")}`,
        `Original: ${item.sourceUrl ?? "ikke tilgjengelig"}`, "", item.body,
        "", "Vedlegg:", ...item.attachments.map((a) => `${a.fileName} (${a.mimeType}, SHA-256 ${a.sha256})`)
      ];
      return send(res, 200, lines.join("\n"), "text/plain; charset=utf-8");
    }
    match = /^\/api\/raw\/([a-f0-9]{24})$/.exec(path);
    if (method === "GET" && match) {
      const raw = store.snapshot().rawItems[match[1]];
      return send(res, raw ? 200 : 404, raw ?? { error:"Ukjent råelement." });
    }
    match = /^\/api\/raw\/([a-f0-9]{24})\/profile-review$/.exec(path);
    if (method === "POST" && match) return send(res, 200, store.reviewProfile(match[1], await json(req)));
    match = /^\/api\/raw\/([a-f0-9]{24})\/findings$/.exec(path);
    if (method === "POST" && match) return send(res, 200, store.upsertFinding(match[1], await json(req)));
    match = /^\/api\/raw\/([a-f0-9]{24})\/attachments$/.exec(path);
    if (method === "POST" && match) return send(res, 200, store.addAttachment(match[1], {
      fileName: decodeURIComponent(String(req.headers["x-file-name"] ?? "vedlegg")),
      mimeType: String(req.headers["content-type"] ?? "application/octet-stream"),
      bytes: await body(req)
    }));
    match = /^\/api\/raw\/([a-f0-9]{24})\/drive$/.exec(path);
    if (method === "POST" && match) {
      const data = await json(req);
      return send(res, 200, store.linkDrive(match[1], data.attachmentId, data.url));
    }
    match = /^\/api\/events\/([a-f0-9]{24})\/calendar$/.exec(path);
    if (method === "POST" && match) return send(res, 200, store.linkCalendar(match[1], await json(req)));
    match = /^\/api\/raw\/([a-f0-9]{24})\/attachments\/([a-f0-9-]{36})$/.exec(path);
    if (method === "GET" && match) {
      const { attachment, bytes } = store.getAttachment(match[1], match[2]);
      // Only passive formats can be displayed on the dashboard's origin.
      const types = {pdf:"application/pdf",png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",webp:"image/webp",gif:"image/gif"};
      const extension = attachment.fileName.toLowerCase().split(".").pop();
      const view = new URL(req.url,`http://${host}`).searchParams.get("view") === "1" && types[extension];
      res.writeHead(200, {
        "Content-Type": view ? types[extension] : attachment.mimeType,
        "Content-Length": bytes.length,
        "Content-Disposition": `${view ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`,
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"
      });
      return res.end(bytes);
    }
    return send(res, 404, { error: "Ukjent endepunkt." });
  } catch (error) {
    const status = error instanceof SyntaxError ? 400 : 422;
    return send(res, status, { error: error.message });
  }
}
const finance=createFinance({dataDir:DATA_DIR,
  launchAgent:({prompt,onExit})=>launchLuna({root,prompt,onExit}),
  shouldYield:()=>restarting||!!process.env.FAMILIEN_NO_DISPATCH||store.phone.list().some(i=>['queued','processing'].includes(i.status))||store.calendarActions().length>0||store.clarifications.ready().length>0,
  applyOdaShare:value=>store.shopping.settings({odaShare:value})});
try{finance.agentToken();}catch{console.error('Kunne ikke opprette økonomiagentens nøkkel.');}
if (!process.env.FAMILIEN_NO_DISPATCH) setInterval(()=>{
  if (!restarting) trackHostWork('finance-sync',()=>finance.tick()).catch(()=>console.error('Kunne ikke lese økonomioppsettet.'));
},60000).unref();
const mobileHandle=phoneHandler({finance,odaCart,productImages,oda,store,root,send,body,json,onQueued:dispatchTick,weather,sessionMaintenance});
setInterval(dispatchTick,5000).unref();
setInterval(()=>{if(!restarting&&!process.env.FAMILIEN_NO_DISPATCH&&assortmentConfig.collectionEnabled&&(assortmentConfig.familySource==='sesum'||readConfig('collector.json').dispatch?.enabled===true))Promise.resolve().then(()=>trackHostWork('assortment-collection',()=>{assortmentCollection.refreshSelected(()=>store.shopping.taxonomyBootstrapPlan().watchLinks.flatMap(l=>l.categoryIds));return assortmentCollection.step();})).catch(()=>{});},5000).unref();
// Aktivitetskilder hentes direkte over HTTP med jevne mellomrom (kildene har egne intervaller i config/activity-feeds.json).
if(!process.env.FAMILIEN_NO_DISPATCH&&!process.env.FAMILIEN_NO_FEED){setInterval(()=>feedRunner.run().catch(()=>{}),20*60000).unref();setTimeout(()=>feedRunner.run().catch(()=>{}),90000).unref();}
if(!process.env.FAMILIEN_NO_DISPATCH){setInterval(()=>{if(!restarting)trackHostWork('resource-maintenance',()=>resources.tick()).catch(()=>{});},15000).unref();}
setInterval(()=>phoneDispatcher.renew(),15*60000).unref();
setInterval(()=>ingestionDispatcher.renew(),15*60000).unref();
if(!process.env.FAMILIEN_NO_DISPATCH)setInterval(()=>{if(!restarting){trackHostWork('automatic-price-maintenance',()=>shoppingMaintenance.tick()).catch(()=>{});trackHostWork('ingestion-dispatch',()=>ingestionDispatcher.tick());}},60000).unref();
setTimeout(dispatchTick,1000).unref();
servers.push(createServer(mobileHandle));
servers.at(-1).listen(port+2,process.env.FAMILIEN_PHONE_HOST??'127.0.0.1',()=>console.log(`Familien mobil: port ${port+2}`));
servers.push(createServer(handle));
doorbell.attach(servers.at(-1));
servers.at(-1).listen(port, host, () => console.log(`Familien: http://${host}:${port}`));
// Family controls are available on the living-room display; ingestion stays private.
servers.push(createServer((req,res) => {
  const kioskStock=new URL(req.url,`http://${host}`).pathname;
  if(/^\/(?:okonomi|api\/finance|send\/finance|send\/api\/finance)(?:\/|$)/.test(kioskStock))return send(res,404,{error:'Ukjent endepunkt.'});
  if(kioskStock.startsWith('/api/clarifications/')&&kioskStock!=='/api/clarifications/answer')return send(res,req.method==='GET'?403:405,{error:'Agentens avklaringsarbeid er bare tilgjengelig på agentporten.'});
  if(req.method==='POST'&&kioskStock==='/api/clarifications/answer')return handle(req,res);
  if(kioskStock.startsWith('/api/shopping/stock-')){
    if(req.method==='POST'&&/^\/api\/shopping\/(?:stock-action|stock-scan|stock-intake(?:\/[a-f0-9-]{36}\/(?:submit|files\/[0-7]))?)$/.test(kioskStock))return handle(req,res);
    return send(res,req.method==='GET'?403:405,{error:'Gjennomgang og bildeoriginaler er bare tilgjengelige på agentporten.'});
  }
  if(/^\/(?:api\/(?:resources|collector|google)(?:[/?]|$)|google-setup|shopping-setup|api\/shopping\/oda\/(?:connect|callback|tools|refresh(?:-plan)?)|api\/shopping\/(?:sesum\/|agent-(?:context|placement|worker)|market-refresh|orders|settings|offer|review|nutrition|catalog|link|feed|library-))/.test(req.url))return send(res,req.method==='GET'?403:405,{error:'Kildeoriginaler og integrasjonsoppsett er bare tilgjengelige lokalt på agentporten.'});
  if (req.method !== "GET" && !(req.method === "POST" && /^(?:\/api\/shopping\/(?:watch|pantry|item|deal|bargain|unwanted|follow|list|oda\/(?:sync|search|add|cart|probe|review|line|swap))|\/api\/home-assistant\/command|\/api\/doorbell\/frame|\/api\/profile\/edit|\/api\/events\/[a-f0-9]{24}\/(?:tasks\/[a-zA-Z0-9:_-]{1,100}|visibility)|\/api\/activities\/[a-f0-9]{24}\/reaction)$/.test(new URL(req.url,`http://${host}`).pathname))) return send(res,405,{error:"Handlingen er bare tilgjengelig lokalt på agentporten."});
  return handle(req,res);
}));
doorbell.attach(servers.at(-1));
servers.at(-1).listen(port+1,host,()=>console.log(`Familien dashboard: http://${host}:${port+1}`));
