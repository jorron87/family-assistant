import {createHash,randomUUID} from 'node:crypto';
import {scopeCoverageCurrent,effectiveScopeVariants} from './shopping-family-scope.mjs';
import {countedPackage} from './sesum-counted-package.mjs';
import {validateNutrition,purchaseNutrition} from './shopping-nutrition.mjs';
import {calibrateMarket} from './shopping-market.mjs';
import {createMarketCatalog} from './shopping-catalog.mjs';
import {createStockIntake} from './shopping-stock.mjs';
import {createLibraryExplorer,familyDetail} from './library-explorer.mjs';
import {buildAgentContext,bindPlacementDecisions,agentFamilyBasis} from './shopping-agent-context.mjs';
import {withinPriceHorizon} from './shopping-library.mjs';
import {odaProductIdFromUrl} from './oda-product-identity.mjs';
import {createSesumPrices,sesumDonorFingerprint} from './sesum-prices.mjs';
import {createSesumDiscovery} from './sesum-discovery.mjs';
import {createSesumCatalogue} from './sesum-catalogue.mjs';
import {createShoppingAssortment} from './shopping-assortment.mjs';
import {searchAssortmentFamilies} from './assortment-family-search.mjs';
import {subcategoryPrices} from './shopping-subcategories.mjs';
import {currentPriceReceipt,RECENT_PRICE_MS} from './price-freshness.mjs';
import {buildBargains,bargainHideKeys,fitsFamily,hiddenBargain,normalName} from './shopping-bargains.mjs';
import {cartAmounts,cartOptions} from './cart-comparison.mjs';
import {createSesumTaxonomy} from './sesum-taxonomy.mjs';
import {sesumCollectionCompletion} from './sesum-completion.mjs';
import {createResearchScope,groupPlacementWork,placementProof,placementDelta,familyBasisIndex} from './sesum-research-scope.mjs';
import {sesumCatalogueFingerprint} from './sesum-catalogue.mjs';
import {campaignFingerprint,offerTermsFingerprint,validateCampaignOffer} from './sesum-campaigns.mjs';
import {productTextHash} from './product-library.mjs';
import {odaPriceRefreshPlan,checkedOdaPrice,createOdaPriceOverlay,mergeOdaPriceReceipt} from './oda-price-refresh.mjs';
import {annualNeed,chainName,commonPacks,dealScore,packsFor,dealTier,defaultShelfLifeMonths,estimateStock,packBreakdown,planQuantities,shelfLifeMonths,shelfWithDate} from './shopping-planning.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex').slice(0,24);
const priceContextExclusions=Symbol('shopping-price-exclusions');
const catalogKey=p=>p.productKey??`kassal:${p.store}:${p.id}`;
const round=n=>Math.round((n+Number.EPSILON)*100)/100;
const text=(v,max=500)=>String(v??'').trim().slice(0,max);
const required=(v,label)=>{const s=text(v);if(!s)throw Error(`${label} mangler.`);return s;};
const safeId=(v,label)=>{const s=required(v,label);if(!/^[a-zA-Z0-9:_-]{1,200}$/.test(s)||['__proto__','constructor','prototype'].includes(s))throw Error(`Ugyldig ${label}.`);return s;};
const positive=(v,label,zero=false)=>{const n=Number(v);if(!Number.isFinite(n)||n<0||(!zero&&n===0))throw Error(`Ugyldig ${label}.`);return n;};
export const shoppingDay=(at=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Oslo',year:'numeric',month:'2-digit',day:'2-digit'}).format(at);
const day=value=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(value??'')||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)throw Error('Ugyldig dato.');return value;};
const url=value=>{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)throw Error('Kildelenken må bruke HTTPS.');return u.href;};
const isSesumSource=value=>{try{return /(^|\.)sesum\.no$/i.test(new URL(value).hostname.toLowerCase().replace(/\.$/,''));}catch{return false;}};
export function shoppingMoney(value) {
  if(typeof value==='number'&&Number.isFinite(value))return value;
  const s=String(value??'').replace(/[\s\u00a0\u202f]/g,'').replace(/kr$/i,'').replace(/−/g,'-').replace(',','.');
  if(!/^-?\d+(?:\.\d+)?$/.test(s))throw Error('Ukjent prisformat.');return Number(s);
}
export function packSize(name) {
  const found=[...String(name).matchAll(/(?:^|[\s,])(\d+(?:[.,]\d+)?)\s*(kg|g|ml|dl|l|stk)\b/gi)].at(-1);
  if(!found)return null;
  const n=Number(found[1].replace(',','.')),unit=found[2].toLowerCase();
  return {amount:n*({g:.001,ml:.001,dl:.1}[unit]??1),unit:['kg','g'].includes(unit)?'kg':['ml','dl','l'].includes(unit)?'l':'stk'};
}
// A package size in the product name that a review contradicts is almost always
// a typing mistake. Multipacks and approximate weights are left to the reviewer.
const NAMED_PACK_UNCLEAR=/\d\s*[x×]\s*\d|\d\s*-?\s*pk\b|\bca\.?\s*\d|cirka|\b(?:pr|per)\.?\s*kg\b/i;
export function namedPackConflict(name,packAmount,unit) {
  if(NAMED_PACK_UNCLEAR.test(name??'')||!(packAmount>0))return null;
  const named=packSize(name);
  return named&&named.unit===unit&&Math.abs(named.amount-packAmount)/named.amount>.05?named.amount:null;
}
const normalized=value=>String(value??'').normalize('NFC').toLocaleLowerCase('nb-NO').replace(/[^\p{L}\p{N}%]+/gu,' ').trim();
const LINK_REQUIREMENTS=new Set(['frozen','organic','lactoseFree','glutenFree']);
const categories=new Set(['Hus og hjem','Hygiene og skjønnhet','Bakeri og konditori','Meieri, ost og egg','Baby og barn','Frukt og grønt','Bakeingredienser','Middager og tilbehør','Kylling og kjøtt','Pålegg','Drikke','Fisk og sjømat','Frokostblandinger og müsli','Sjokolade, snacks og godteri','Iskrem, dessert og kjeks','Blomster og planter','Bursdag og fest']);

// UI capture is a fallback import, with the original text retained privately.
// A name fingerprint is explicitly distinct from an Oda native product ID.
export function parseOdaOrderText(input) {
  const raw=text(input.text,500000),id=safeId(input.orderNumber,'Ordrenummer');
  const sourceUrl=new URL(url(input.sourceUrl));if(sourceUrl.hostname!=='oda.com'||sourceUrl.pathname!==`/no/account/orders/${id}/`)throw Error('Ordrelenken stemmer ikke med Oda-ordren.');
  if(!raw.includes(`Bestilling ${id}`)||!raw.includes('Levert'))throw Error('Ordren må være levert og ha riktig ordrenummer.');
  const start=raw.indexOf('Bestilte varer\n'),end=raw.indexOf('\nBonus\n',start);
  if(start<0||end<0)throw Error('Fant ikke hele varelisten og oppsummeringen.');
  const lines=raw.slice(start+15,end).split('\n').map(s=>s.trim()).filter(Boolean);
  const products=[];let category=null,block=[];
  for(let i=0;i<lines.length;i++) {
    if(categories.has(lines[i])&&!block.length){category=lines[i];continue;}
    if(/^MVA \d+%$/.test(lines[i])) {
      if(!category||block.length<2||i+1>=lines.length)throw Error('Ufullstendig varelinje.');
      const quantity=shoppingMoney(block.at(-1)),name=block[0],amount=shoppingMoney(lines[++i]);
      if(!quantity||quantity*amount<0)throw Error('Ugyldig antall eller beløp i varelinjen.');
      const weight=block.join(' ').match(/Vektvare\s+([\d.]+)\s+kg/);
      const pack=weight?{amount:Number(weight[1])/Math.abs(quantity),unit:'kg'}:packSize(name);
      products.push({productKey:`oda-ui:${hash(name.toLocaleLowerCase('nb-NO'))}`,name,category,quantity,total:amount,pack,promotion:block.slice(1,-1).join(' '),discount:0});block=[];
    }else block.push(lines[i]);
  }
  if(block.length||!products.length)throw Error('Varelisten kunne ikke leses fullstendig.');
  const summary=raw.slice(end).split('\n').map(s=>s.trim()).filter(Boolean);
  let discounts=0,unallocatedDiscount=0;
  for(let i=0;i<summary.length;i++)if(/^[−-]\d[\d\s.,]*\s*kr$/.test(summary[i])) {
    const amount=-shoppingMoney(summary[i]),label=summary[i-1].split(':').at(-1).trim().toLocaleLowerCase('nb-NO');
    discounts+=amount;
    const allocation=input.discountAllocations?.find(x=>x.label===summary[i-1]);
    if(allocation&&(!allocation.evidence||!Array.isArray(allocation.productNames)||!allocation.productNames.length||allocation.productNames.some(name=>!products.some(p=>p.name===name))))throw Error('Rabattfordeling mangler konkret belegg eller kjent vare.');
    let matched=products.filter(p=>p.quantity>0&&(allocation?allocation.productNames.includes(p.name):p.name.toLocaleLowerCase('nb-NO').includes(label)));
    const percent=summary[i-1].match(/^(-\d+%)/)?.[1];
    if(percent&&matched.some(p=>p.promotion.includes(percent)))matched=matched.filter(p=>p.promotion.includes(percent));
    const total=matched.reduce((s,p)=>s+p.total,0);
    if(!total)unallocatedDiscount+=amount;
    else for(const p of matched)p.discount+=amount*p.total/total;
  }
  const totalIndex=summary.indexOf('Total inkl. MVA');
  if(totalIndex<0)throw Error('Ordretotal mangler.');
  const grossAmount=shoppingMoney(summary[totalIndex+1]);
  const fees=['Levering','Leveringsemballasje','Pant'].reduce((s,label)=>{const i=summary.indexOf(label);return s+(i>=0?shoppingMoney(summary[i+1]):0);},0);
  const productAmount=products.reduce((s,p)=>s+p.total,0)-discounts;
  if(Math.abs(productAmount+fees-grossAmount)>.1)throw Error(`Varelinjer, rabatter og gebyrer stemmer ikke med ordretotalen (${id}: ${round(productAmount+fees)} mot ${grossAmount}).`);
  return {orderNumber:id,deliveryDate:day(input.deliveryDate),currency:'NOK',grossAmount,productAmount:round(productAmount),fees:round(fees),discounts:round(discounts),unallocatedDiscount:round(unallocatedDiscount),sourceUrl:url(input.sourceUrl),source:'oda-ui',originalText:raw,products:products.map(p=>({...p,netTotal:round(p.total-p.discount),baselineEligible:unallocatedDiscount<.01}))};
}
export function normalizeOdaOrder(input) {
  if(input.currency!=='NOK')throw Error('Bare NOK støttes.');
  if(!Array.isArray(input.products)||!input.products.length)throw Error('Ordren mangler varelinjer.');
  const products=input.products.map(line=>{
    const p=line.product;if(!Number.isSafeInteger(p?.id)||p.id<1)throw Error('Oda-produktet mangler native ID.');
    const quantity=shoppingMoney(line.quantity),total=shoppingMoney(line.totalGrossAmount);
    if(!quantity||quantity*total<0)throw Error('Ugyldig ordrelinje.');
    return {productKey:`oda:${p.id}`,odaProductId:p.id,name:required(p.name,'Varenavn'),category:text(line.category)||'Uklassifisert',quantity,total,netTotal:total,pack:packSize(p.description),baselineEligible:input.linePricesVerified===true};
  });
  // MCP documents products as excluding order-level discounts and fees.
  // Do not call these historical net prices without reconciliation evidence.
  return {orderNumber:safeId(input.orderNumber,'Ordrenummer'),deliveryDate:day(input.deliveryDate),currency:'NOK',grossAmount:positive(input.grossAmount,'ordretotal',true),productAmount:round(products.reduce((s,p)=>s+p.total,0)),fees:null,discounts:null,unallocatedDiscount:null,source:'oda-mcp',products};
}

const NAME_NOISE=new Set(['g','kg','ml','cl','dl','l','stk','pk','pakke','pakning','x','av','med','og','i','original','classic']);
/** True when two names describe one product line and differ at most in brand words and pack size. */
export function sameProductLine(a,b,brand='') {
  const brandWords=new Set(normalized(brand).split(' '));
  const words=value=>normalized(value).split(' ').filter(w=>w&&!/\d/.test(w)&&!NAME_NOISE.has(w)&&!brandWords.has(w));
  const left=words(a),right=words(b),match=(x,y)=>x===y||x.length>=4&&y.length>=4&&(x.endsWith(y)||y.endsWith(x));
  return left.length>0&&right.length>0&&left.every(x=>right.some(y=>match(x,y)))&&right.every(y=>left.some(x=>match(x,y)));
}

/** Barcode when known, otherwise brand, name and pack. "x|" rows have nothing that proves a match. */
export const productIdentity=row=>{const ean=String(row.ean??'').replace(/^0+/,'');return ean?'e'+ean:(row.brand?'n|'+normalized(row.brand):'x|')+'|'+normalized(row.name)+'|'+row.packAmount;};
export const duplicateKey=(a,b)=>[a,b].sort().join('||');
/** Rows a machine cannot settle: same line and pack, but no shared identity to prove it. */
export function duplicatePairs(rows) {
  const byId=new Map();
  for(const row of rows){
    if(row.offer||row.odaProductId||!(row.packAmount>0))continue;
    const id=productIdentity(row),seen=byId.get(id)??{id,name:row.name,brand:row.brand??null,ean:row.ean??null,packAmount:row.packAmount,stores:[],sourceUrl:row.sourceUrl??null};
    if(!seen.stores.includes(row.storeName))seen.stores.push(row.storeName);
    byId.set(id,seen);
  }
  const list=[...byId.values()],pairs=[];
  for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
    const a=list[i],b=list[j];
    if(a.brand&&b.brand&&normalized(a.brand)!==normalized(b.brand))continue;
    if(Math.abs(a.packAmount-b.packAmount)>a.packAmount*.01)continue;
    if(sameProductLine(a.name,b.name,a.brand??b.brand??''))pairs.push({key:duplicateKey(a.id,b.id),a,b});
  }
  return pairs;
}

/** One row per physical product: the cheapest of the family's own stores, the rest as "also at". */
export function collapseSameProduct(rows,aliases={}) {
  const groups=new Map(),out=[];
  for(const row of rows){
    const id=productIdentity(row),key=aliases[id]??(id.startsWith('x|')?null:id);
    if(row.offer||row.odaProductId||!key){out.push({...row,alsoAt:[]});continue;}
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
  }
  for(const list of groups.values()){
    list.sort((a,b)=>a.unitPrice-b.unitPrice);
    const chosen=list.find(x=>x.own)??list[0];
    out.push({...chosen,alsoAt:list.filter(x=>x!==chosen).map(x=>({storeName:x.storeName,unitPrice:x.unitPrice,own:x.own}))});
  }
  return out;
}

export function shoppingStore(state,{save,now=()=>new Date(),files,libraryPrices,sesumCollectionStatus,sesumResearchTerms=()=>null,sesumResearchMaxPriceAgeHours=()=>null,odaConnected=()=>false,assortmentConfig={},assortmentCollectionStatus=()=>null,assortmentRepository=null}={}) {
  state.shopping??={orders:{},watches:{},offers:{},reviews:{},cartReceipts:{},settings:{monitoringEnabled:false,historyFrom:null,stores:[],storageNote:'',stockUpDays:60}};
  const s=state.shopping;
  s.nutrition??={};
  s.marketCatalog??={};
  s.dealDecisions??={};
  s.bargainHides??={};
  // Variants the household never wants for a family ("Ikke for oss"). This is a
  // household preference: it removes the variant from the family's suggestions,
  // category comparisons and current prices, and never changes a catalogue
  // review, equivalence or another family.
  s.familyUnwanted??={};
  for(const [key,hide] of Object.entries(s.bargainHides)){
    const at=key.indexOf('|name:');if(hide?.kind!=='mismatch'||at<0)continue;
    const watchId=key.slice(0,at),name=key.slice(at+6);
    if(s.watches?.[watchId]&&name){s.familyUnwanted[watchId]??={};s.familyUnwanted[watchId]['name:'+name]??={id:'name:'+name,label:name,brand:null,keys:[],names:[name],ean:null,source:'bargain',at:hide.at??null};}
    delete s.bargainHides[key];
  }
  s.purchases??=[];
  s.priceHistory??={};
  s.priceHistoryBasis??={};
  s.priceHistoryArchive??={};
  s.productLinks??={};
  s.feedReviewed??={};
  s.feedRead??={};
  s.shoppingList??=[];
  s.odaLimits??={};
  s.odaChoices??={};
  s.odaPriceReceipts??={};s.odaRefreshAttempts??={};
  s.libraryAcks??={};s.listFamilies??={};s.sameProducts??={};s.sameProductDecisions??={};
  // One concept: a followed family holds the household's numbers and its variants.
  if(s.familySchema!==1){
    s.familyMigration??={at:now().toISOString(),before:{}};
    for(const w of Object.values(s.watches)){
      if(!('libraryLinks' in w)&&!('libraryDecision' in w))continue;
      s.familyMigration.before[w.id]={libraryLinks:w.libraryLinks??[],libraryDecision:w.libraryDecision??null};
      w.variants=w.libraryLinks??[];
      if(w.libraryDecision)w.family={kind:w.libraryDecision.status==='none'?'own':'library',evidence:w.libraryDecision.evidence,at:w.libraryDecision.at};
      delete w.libraryLinks;delete w.libraryDecision;
    }
    s.familySchema=1;
  }
  s.scanLog??=[];
  const catalog=createMarketCatalog(s.marketCatalog,{save,now});
  s.sesumPrices??={};
  s.sesumDiscovery??={};
  s.sesumFamilyReviews??={};
  s.sesumPlacementReviews??={};
  s.sesumPlacementTargets??={};
  s.sesumCatalogue??={};s.sesumCatalogueReviews??={};
  s.sesumOfferReviews??={};
  s.assortment??={};
  // Each synchronous shopping read shares one snapshot. Never keep this
  // context between calls: receipts, fingerprints and retry deadlines can change.
  let readContext=null;
  function inReadContext(read){
    if(readContext)return read();
    readContext=new Map();try{return read();}finally{readContext=null;}
  }
  function readValue(key,read,args=[]){
    if(!readContext)return read();
    const prior=readContext.get(key);
    if(prior&&prior.args.length===args.length&&args.every((arg,i)=>Object.is(arg,prior.args[i])))return prior.value;
    const value=read();readContext.set(key,{args,value});return value;
  }
  const odaOverlay=createOdaPriceOverlay({receipts:()=>s.odaPriceReceipts,entries:()=>catalog.entries(),now});
  const baseLibraryReader=()=>readValue('base-library-reader',()=>odaOverlay(libraryPrices?.reader?.()??null));
  let sesumPrices;
  const sesumCatalogue=createSesumCatalogue(s.sesumCatalogue,{save,now,horizonDays:()=>libraryPrices?.horizonDays??libraryPrices?.reader?.()?.horizonDays??183,knownOwnReceipts:source=>Object.values(s.sesumPrices.products??{}).filter(row=>row.source.id===source.id).map(row=>({source:row.source,price:row.receipt}))});
  const discovery=createSesumDiscovery(s.sesumDiscovery,{save,now,reader:baseLibraryReader,source:key=>{const row=sesumPrices?.sourceRecord(key);return row&&sesumCatalogue.current(row.source)?row:null;}});
  const reviewedReader=()=>readValue('reviewed-library-reader',()=>discovery.overlay(baseLibraryReader()));
  sesumPrices=createSesumPrices(s.sesumPrices,{save,now,reader:reviewedReader,nativeEntries:()=>catalog.entries(),sourceCurrent:source=>sesumCatalogue.current(source),laterReceipt:sourceKey=>{
    // The whole-assortment sweep keeps the newest actual receipt per chain row.
    const [,store,id]=String(sourceKey).split(':'),row=(assortmentRepository?.state??s.assortment)?.products?.['sesum:CATALOGUE:'+id],receipt=row?.prices?.find(p=>p.store===store);
    return receipt?{name:row.metadata?.name??null,receipt}:null;
  }});
  const orders=()=>Object.values(s.orders);
  const freshPrice=(time,at=now().getTime())=>currentPriceReceipt(time,at);
  // A new actual read (a primary campaign proof, an Oda read) must be recent;
  // the three-week window is for how long a seen price stays current.
  const recentRead=(time,at=now().getTime())=>{const age=at-Date.parse(time);return Number.isFinite(age)&&age>=0&&age<=RECENT_PRICE_MS;};
  const variablePack=name=>/(?:^|\s)ca\.?\s*\d|cirka|omtrent|vektvare|\b(?:pr|per)\.?\s*kg\b/i.test(name??'');
  const assortmentState=assortmentRepository?.state??s.assortment;
  const assortment=createShoppingAssortment(assortmentState,{save,persist:assortmentRepository?.save,now,config:assortmentConfig,reader:()=>sesumPrices.overlay(reviewedReader())});
  const libReader=()=>readValue('library-reader',()=>assortment.overlay(sesumPrices.overlay(reviewedReader())));
  const taxonomy=assortment.config.enabled&&assortment.config.familySource==='sesum'?createSesumTaxonomy(assortmentState,{save,persist:assortmentRepository?.save,now,rows:()=>Object.values(assortmentState.products??{}),baseReader:libReader,priceHorizonDays:assortment.config.priceHorizonDays,watchFamilies:sesumFamilies,odaScope:()=>assortment.config.odaScope==='all-current'?null:new Set(catalog.entries().filter(e=>e.status==='approved'&&e.store==='ODA_NO'&&s.watches[e.watchId]?.enabled!==false).map(e=>odaProductIdFromUrl(e.sourceUrl)).filter(Boolean))}):null;
  // Library groups lend products only to chains the family actually shops in;
  // short-dated and wholesale web shops stay out of everyday comparisons.
  const linkChains=()=>new Set(['ODA_NO',...s.settings.stores.filter(x=>x.chainCode&&!/nettbutikk/i.test(x.name)).map(x=>x.chainCode)]);
  const linkStates=(w,reader)=>(w.variants??[]).map(link=>{const group=reader?.group(link.groupId)??null;return {...link,group,state:!reader?'unavailable':!group?'missing':group.fingerprint!==link.groupFingerprint?'changed':group.unit!==w.unit?'unit':'ok'};});
  function linkedMembers(w,reader,{allChains=false,includeParked=false,ignoreScopedExclusions=false,excludedSet=null}={}) {
    const found=new Map(),chains=linkChains(),excluded=ignoreScopedExclusions?new Set():excludedSet??sesumScopedExclusions(w,reader);
    for(const link of linkStates(w,reader)){
      if(link.state!=='ok')continue;
      for(const m of reader.members(link.groupId,{all:includeParked})){
        if(m.status!=='approved'||!m.reviewCurrent||!allChains&&!chains.has(m.product.store)||found.has(m.productKey)||scopedProductHeld(excluded,m.product,m.productKey)||[m.productKey,m.product.nativeIdentity?.key,m.product.donorProductKey].some(key=>key&&link.excludeProductKeys?.includes(key)))continue;
        if(link.brands?.length&&!link.brands.some(b=>normalized(m.product.brand).includes(normalized(b))))continue;
        if((link.requires??[]).some(key=>m.product.attributes?.[key]!==true))continue;
        found.set(m.productKey,m);
      }
    }
    return found;
  }
  const nativeReviewHeld=e=>e.status==='pending'&&e.reviewHold?.fingerprint===e.fingerprint;
  const nativeHoldsMember=(p,productKey,watchId,entries)=>{
    const identity=p.nativeIdentity??p,key=p.nativeIdentity?.key??p.donorProductKey??productKey;
    const samePack=(a,b)=>Number.isFinite(a)&&a>0&&Number.isFinite(b)&&b>0&&Math.abs(a-b)<=1e-6*Math.max(a,b);
    return entries.some(e=>e.watchId===watchId&&key===catalogKey(e)&&(e.status==='excluded'||nativeReviewHeld(e)||identity.textHash!==productTextHash(e)||e.status==='approved'&&(!samePack(e.packAmount,identity.pack)||e.unit!==identity.unit)||identity.rawPack&&(identity.rawPack.weight!==e.weight||String(identity.rawPack.weightUnit??'').trim()!==String(e.weightUnit??'').trim())));
  };
  function currentPrices(...args){return inReadContext(()=>currentPricesInContext(...args));}
  function currentPricesInContext() {
    const at=now().getTime(),today=shoppingDay(now()),entries=catalog.entries(),native=new Map(),library=sesumPrices.provide(entries,libraryPrices?.(entries)??{status:'disabled',quotes:[]});
    const key=p=>`${p.watchId}|${catalogKey(p)}`;
    // Catalogue metadata decisions supersede a historical calibration, even
    // when the newest decision/receipt is pending, excluded or price unknown.
    for(const w of Object.values(s.watches))if(w.marketCalibration?.status==='ready')for(const p of w.marketCalibration.products??[])native.set(key({...p,watchId:w.id}),{...p,watchId:w.id,lastChecked:p.lastChecked,price:p.currentUnitPrice*p.packAmount,unitPrice:p.currentUnitPrice,approved:!w.catalogManaged});
    for(const e of entries){const k=key(e),old=native.get(k),newer=old&&Date.parse(old.lastChecked)>Date.parse(e.lastChecked??0),variable=variablePack(e.name);native.set(k,{...e,approved:e.status==='approved'&&e.unit===s.watches[e.watchId]?.unit,packAmount:variable?null:e.packAmount,price:variable?null:newer?old.price:e.currentPrice,unitPrice:variable?null:newer?old.unitPrice:e.currentPrice/e.packAmount,lastChecked:newer?old.lastChecked:e.lastChecked});}
    for(const p of library.quotes){
      const k=key(p),e=native.get(k);if(!e||!p.receiptAt||Date.parse(p.receiptAt)<Date.parse(e.lastChecked??0))continue;
      const packAmount=p.canonicalPackAmount??null;
      const unitPrice=p.grossPackPrice!=null&&packAmount>0?p.grossPackPrice/packAmount:p.directUnitVerified&&p.unit===e.unit?p.grossUnitPrice:null;
      const conflict=Date.parse(p.receiptAt)===Date.parse(e.lastChecked)&&e.unitPrice>0&&unitPrice>0&&Math.abs(e.unitPrice-unitPrice)>1e-8;
      const valid=p.fresh&&!p.reasons.length&&!conflict;
      native.set(k,{...e,packAmount,price:valid&&packAmount>0?p.grossPackPrice??unitPrice*packAmount:null,unitPrice:valid?unitPrice:null,lastChecked:p.receiptAt,priceSource:'library',priceSourceUrl:p.sourceUrl??e.priceSourceUrl??e.sourceUrl});
    }
    // An explicit, reviewed group link adds its other products. Any native row
    // for the same product wins, so a family exclusion always holds.
    const reader=libReader(),exclusionsByFamily=new Map();
    const hasScopedExclusions=Object.values(s.sesumFamilyReviews).some(rows=>Object.values(rows).some(row=>row.status==='excluded'||row.holdExcluded===true));
    const approvedByKey=reader&&hasScopedExclusions?new Map(sesumPrices.approvedSources().map(source=>[source.sourceKey,source])):null;
    const exclusionsFor=w=>{if(!exclusionsByFamily.has(w.id))exclusionsByFamily.set(w.id,sesumScopedExclusions(w,reader,approvedByKey));return exclusionsByFamily.get(w.id);};
    if(reader)for(const w of Object.values(s.watches)){
      if(w.enabled===false)continue;
      for(const m of linkedMembers(w,reader,{excludedSet:exclusionsFor(w)}).values()){
        const p=m.product,k=key({watchId:w.id,store:p.store,id:p.id,productKey:m.productKey});
        if(nativeHoldsMember(p,m.productKey,w.id,entries))continue;
        if(!m.eligible||native.has(k)&&native.get(k).status!=='pending')continue; // An approved family member needs no second review.
        const packAmount=p.pack>0?p.pack:null;
        native.set(k,{watchId:w.id,store:p.store,id:p.id,productKey:m.productKey,name:p.name,ean:p.ean,brand:p.brand,sourceUrl:p.sourceUrl,status:'approved',approved:true,unit:w.unit,packAmount,price:packAmount?m.price.grossPackPrice??m.unitPrice*packAmount:null,unitPrice:m.unitPrice,lastChecked:m.price.receiptAt,priceSource:'library',priceSourceUrl:m.price.sourceUrl??p.sourceUrl,origin:'library',groupId:m.groupId,image:p.image??null});
      }
    }
    // A live Oda read belongs to the same reviewed native identity. It updates
    // price/availability only; it never imports a search hit as an equivalent.
    for(const entry of entries){
      const receipt=s.odaPriceReceipts[entry.key],k=key(entry),p=native.get(k);
      if(!p||entry.store!=='ODA_NO'||entry.status!=='approved'||!receipt||receipt.fingerprint!==entry.fingerprint||receipt.odaProductId!==odaProductIdFromUrl(entry.sourceUrl)||!Number.isFinite(receipt.packAmount)||receipt.packAmount<=0||Math.abs(receipt.packAmount-entry.packAmount)>1e-6*Math.max(receipt.packAmount,entry.packAmount)||receipt.unit!==entry.unit||!Number.isFinite(Date.parse(receipt.observedAt))||Date.parse(receipt.observedAt)<Date.parse(p.lastChecked??0)||typeof receipt.available!=='boolean'||!(receipt.price>0&&Number.isFinite(receipt.price)))continue;
      const sameTime=Date.parse(receipt.observedAt)===Date.parse(p.lastChecked),conflict=receipt.conflicting||sameTime&&(p.unitPrice>0&&Math.abs(p.unitPrice-receipt.price/entry.packAmount)>1e-8||reader?.quote(catalogKey(entry))?.price.reasons.includes('conflicting-latest-prices'));
      native.set(k,{...p,packAmount:entry.packAmount,price:receipt.available&&!conflict?receipt.price:null,unitPrice:receipt.available&&!conflict?receipt.price/entry.packAmount:null,lastChecked:receipt.observedAt,priceSource:'oda-mcp',priceSourceUrl:receipt.sourceUrl,odaAvailable:receipt.available});
    }
    for(const p of native.values()){
      const w=s.watches[p.watchId];if(!w)continue;
      if(scopedProductHeld(exclusionsFor(w),reader?.product(catalogKey(p))??p,catalogKey(p)))Object.assign(p,{approved:false,status:'excluded',price:null,unitPrice:null});
    }
    const quotes=[],campaigns=Object.values(s.offers).some(o=>o.sesumCampaign)?sesumCampaignContexts():new Map();
    for(const p of native.values())if(p.approved&&(!variablePack(p.name)||p.priceSource==='library')&&p.unitPrice>0&&Number.isFinite(p.unitPrice)&&freshPrice(p.lastChecked,at)){
      const store=s.settings.stores.find(x=>x.chainCode===p.store);
      quotes.push({...p,storeId:store?.id??null,storeName:p.store==='ODA_NO'?'Oda':store?.name.replace(/\s*[–-]\s*Kassal.*$/,'')??chainName(p.store),chainCode:p.store,productSourceUrl:p.sourceUrl??null,sourceUrl:p.priceSourceUrl??p.sourceUrl??null,kind:'catalog'});
    }
    for(const o of Object.values(s.offers)){
      const store=s.settings.stores.find(x=>x.id===o.storeId),w=s.watches[o.watchId];
      if(!store||!w||o.unit!==w.unit||!o.comparable||o.validFrom>today||o.validTo<today||o.bestBefore&&o.bestBefore<today||!freshPrice(o.observedAt,at)||o.memberOnly&&!store.memberEligible||campaignOfferState(o,campaigns))continue;
      quotes.push({...o,offerId:o.id,storeName:store.name,chainCode:store.chainCode??null,unitPrice:o.price/o.packAmount,lastChecked:o.observedAt,kind:'offer'});
    }
    return Object.defineProperty({entries:[...native.values()],reviewedNative:entries,quotes,libraryStatus:library.status,reader,campaigns,excluded:new Set([...native.values()].filter(e=>e.status==='excluded').map(key))},priceContextExclusions,{value:exclusionsFor});
  }
  let unwantedCache=null;
  const plainEan=ean=>ean?String(ean).replace(/\D/g,'').replace(/^0+/,''):'';
  function unwantedMatch(watchId) {
    unwantedCache??=new Map();
    if(!unwantedCache.has(watchId)){
      const list=Object.values(s.familyUnwanted[watchId]??{});
      const keys=new Set(list.flatMap(e=>e.keys??[])),names=new Set(list.flatMap(e=>e.names??[])),eans=new Set(list.map(e=>plainEan(e.ean)).filter(Boolean));
      unwantedCache.set(watchId,list.length?({key,name,ean})=>(key!=null&&keys.has(key))||(name!=null&&names.has(normalName(name)))||(!!ean&&eans.has(plainEan(ean))):null);
    }
    return unwantedCache.get(watchId);
  }
  const quotesFor=(w,prices=currentPrices())=>prices.quotes.filter(p=>p.watchId===w.id&&p.unit===w.unit&&!unwantedMatch(w.id)?.({key:catalogKey(p),name:p.name,ean:p.ean})).sort((a,b)=>a.unitPrice-b.unitPrice||String(a.storeName).localeCompare(String(b.storeName)));
  function comparisonReference(w,a,candidate,prices=currentPrices()) {return referenceDetail(w,a,candidate,prices)?.price??null;}
  // The lowest of the usual market price, what the household paid and fresh
  // alternatives, with the basis that set it so a page can say "usually".
  function referenceDetail(w,a,candidate,prices=currentPrices()) {
    const paid=needRows(w,a).filter(p=>p.baselineAmount>0).map(p=>p.baselineTotal/p.baselineAmount);
    const history=w.marketCalibration?.status==='ready'?w.marketCalibration.referencePrice:w.priceGuide?.referencePrice;
    const alternatives=quotesFor(w,prices).filter(p=>{
      if(candidate.kind==='offer'&&p.kind==='offer'&&p.offerId===candidate.offerId)return false;
      if(candidate.kind!=='offer'&&p.kind==='catalog'&&p.store===candidate.store&&String(p.id)===String(candidate.id))return false;
      // A campaign's own chain price is no independent savings baseline. A
      // genuinely cheaper same-chain variant still caps a dearer campaign.
      if(candidate.chainCode&&p.chainCode===candidate.chainCode)return p.unitPrice<candidate.unitPrice;
      return true;
    });
    const ceiling=freshPrice(w.referenceCeiling?.checkedAt)?w.referenceCeiling.price:null;
    const values=[[history,'usual'],...paid.map(x=>[x,'paid']),[ceiling,'alternative'],...alternatives.map(p=>[p.unitPrice,'alternative',p.storeName])].filter(([x])=>Number.isFinite(x)&&x>0);
    if(!values.length)return null;
    const [price,basis,storeName=null]=values.reduce((low,row)=>row[0]<low[0]?row:low);
    return {price,basis,storeName};
  }
  const update=fn=>{const result=fn();save();return structuredClone(result);};
  const needRows=(w,a)=>a.products.filter(p=>w.productKeys.includes(p.productKey)&&p.unit===w.unit);
  const boughtElsewhere=(w,a)=>s.purchases.filter(p=>p.watchId===w.id&&p.unit===w.unit&&p.at.slice(0,10)>=a.from&&p.at.slice(0,10)<=a.to).reduce((n,p)=>n+p.packs*p.packAmount,0);
  const needOf=(w,a)=>annualNeed(w,needRows(w,a),a.days,s.settings.odaShare??1,{elsewhere:boughtElsewhere(w,a),at:now().getTime()});
  const rateOf=need=>need.amount==null?null:need.amount/12;
  const stockIntake=createStockIntake(s,{save,now,files,watches:()=>s.watches,currentStock:w=>estimateStock(w,rateOf(needOf(w,analysis())),now().getTime()),apply:(w,amount)=>{w.stockAmount=amount;w.stockCheckedAt=now().toISOString();w.stockPacks=null;}});
  const addCounted=(w,size,count)=>{const key=String(Math.round(size*1000)/1000);w.stockPacks[key]=(w.stockPacks[key]??0)+count;};
  // A delivered order refills counted stock; uncounted stock stays unknown.
  function receiveOrder(order,a) {
    for(const w of Object.values(s.watches)){
      if(w.stockAmount==null||!w.stockCheckedAt||order.deliveryDate<w.stockCheckedAt.slice(0,10))continue;
      const added=order.products.filter(p=>w.productKeys.includes(p.productKey)&&p.pack?.unit===w.unit).reduce((sum,p)=>sum+p.quantity*p.pack.amount,0);
      if(added<=0)continue;
      const stock=estimateStock(w,rateOf(needOf(w,a)),now().getTime());
      w.stockAmount=round(stock.amount+added);w.stockCheckedAt=now().toISOString();
      if(w.stockPacks)for(const p of order.products)if(w.productKeys.includes(p.productKey)&&p.pack?.unit===w.unit)addCounted(w,p.pack.amount,p.quantity);
    }
  }
  function importOrders(input) {
    if(!Array.isArray(input.orders)||!input.orders.length||input.orders.length>1000)throw Error('Oppgi 1–1000 ordre.');
    const entries=input.orders.map(o=>o.text?parseOdaOrderText(o):normalizeOdaOrder(o));
    return update(()=>{const fresh=entries.filter(order=>!s.orders[order.orderNumber]);for(const order of entries)s.orders[order.orderNumber]={...order,importedAt:now().toISOString()};if(fresh.length){const a=analysis();for(const order of fresh)receiveOrder(order,a);}return {imported:entries.length,total:orders().length};});
  }
  function settings(input) {
    const next={...s.settings};
    if(input.historyFrom!==undefined)next.historyFrom=day(input.historyFrom);
    if(input.monitoringEnabled!==undefined){if(typeof input.monitoringEnabled!=='boolean')throw Error('Ugyldig overvåkningsvalg.');next.monitoringEnabled=input.monitoringEnabled;}
    if(input.odaShare!==undefined){const share=input.odaShare===null?1:Number(input.odaShare);if(!Number.isFinite(share)||share<.1||share>1)throw Error('Oda-andelen må være mellom 0,1 og 1.');next.odaShare=share;}
    if(input.storageNote!==undefined)next.storageNote=text(input.storageNote,1500);
    if(input.stockUpDays!==undefined)next.stockUpDays=Math.min(365,positive(input.stockUpDays,'lagerhorisont'));
    if(input.stores!==undefined){if(!Array.isArray(input.stores)||input.stores.length>50)throw Error('Ugyldig butikkliste.');next.stores=input.stores.map(x=>({id:safeId(x.id,'Butikk-ID'),name:required(x.name,'Butikk'),url:url(x.url),minSavings:positive(x.minSavings??50,'minste besparelse',true),memberEligible:x.memberEligible===true,pricesIncludeVat:x.pricesIncludeVat!==false,chainCode:x.chainCode==null?null:safeId(x.chainCode,'Kjedekode'),facebookGroup:x.facebookGroup==null?null:safeId(x.facebookGroup,'Facebook-gruppe')}));if(new Set(next.stores.map(x=>x.id)).size!==next.stores.length)throw Error('Butikk-ID må være unik.');}
    return update(()=>s.settings=next);
  }
  function watch(input) {
    const id=input.id===undefined?randomUUID():safeId(input.id,'overvåknings-ID');
    const next={id,name:required(input.name,'Varenavn'),enabled:input.enabled!==false,productKeys:[...new Set(input.productKeys??[])],unit:input.unit,storage:input.storage,maxPacks:positive(input.maxPacks??100,'maks antall'),monthlyUsage:input.monthlyUsage==null?null:positive(input.monthlyUsage,'samlet månedsforbruk'),minDiscountPct:positive(input.minDiscountPct??0,'minste rabatt',true),targetPrice:input.targetPrice==null?null:positive(input.targetPrice,'målpris'),stockAmount:input.stockAmount==null?null:positive(input.stockAmount,'lagerbeholdning',true),stockCheckedAt:input.stockAmount==null?null:now().toISOString(),note:text(input.note,1000)};
    next.purchaseAmount=input.purchaseAmount==null?null:positive(input.purchaseAmount,'planlagt innkjøpsmengde');
    next.excellentPrice=input.excellentPrice==null?null:positive(input.excellentPrice,'svært bra pris');
    if(next.excellentPrice!==null&&(next.targetPrice===null||next.excellentPrice>next.targetPrice))throw Error('Svært bra pris må være lik eller lavere enn målprisen.');
    next.priceGuide=null;
    next.marketCalibration=s.watches[id]?.marketCalibration??null;
    next.catalogManaged=s.watches[id]?.catalogManaged===true;
    if(input.priceGuide!=null){const g=input.priceGuide;next.priceGuide={referencePrice:g.referencePrice==null?null:positive(g.referencePrice,'prisguidens referanse'),checkedAt:g.checkedAt,evidence:required(g.evidence,'prisguidens grunnlag')};if(!Number.isFinite(Date.parse(g.checkedAt))||Date.parse(g.checkedAt)>now().getTime()+60000)throw Error('Ugyldig kontrolltid for prisguide.');}
    next.referenceCeiling=null;
    if(input.referenceCeiling!=null){const r=input.referenceCeiling;next.referenceCeiling={price:positive(r.price,'aktuell alternativpris'),checkedAt:r.checkedAt,sourceUrl:url(r.sourceUrl),evidence:required(r.evidence,'alternativprisens kildebelegg')};if(!Number.isFinite(Date.parse(r.checkedAt))||Date.parse(r.checkedAt)>now().getTime()+60000)throw Error('Ugyldig kontrolltid for alternativpris.');}
    next.shelfLifeMonths=input.shelfLifeMonths==null?null:positive(input.shelfLifeMonths,'holdbarhet');
    if(next.shelfLifeMonths!==null&&next.shelfLifeMonths>24)throw Error('Ugyldig holdbarhet.');
    next.manualLimits=(input.manualLimits??s.watches[id]?.manualLimits)===true;
    next.stockPacks=s.watches[id]?.stockPacks??null;
    if(s.watches[id]?.stockEvidence&&s.watches[id].stockAmount===next.stockAmount)next.stockEvidence=s.watches[id].stockEvidence;
    next.variants=s.watches[id]?.variants??[];
    if(s.watches[id]?.followedCategory)next.followedCategory=s.watches[id].followedCategory;
    next.family=s.watches[id]?.family??null;
    if(next.purchaseAmount!==null&&next.monthlyUsage!==null)throw Error('Planlagt mengde kan ikke kombineres med månedsforbruk.');
    if(!['kg','l','stk'].includes(next.unit)||!['frozen','pantry','chilled','other'].includes(next.storage)||!Number.isInteger(next.maxPacks)||next.minDiscountPct>100||next.productKeys.some(k=>typeof k!=='string'||k.length>200))throw Error('Ugyldig overvåkning.');
    if(s.watches[id]?.stockAmount===next.stockAmount&&input.stockConfirmed!==true)next.stockCheckedAt=s.watches[id].stockCheckedAt;
    return update(()=>s.watches[id]=next);
  }
  function buildOffer(input,{campaignReview=false}={}) {
    const watch=s.watches[input.watchId];if(!watch)throw Error('Ukjent overvåkning.');
    const store=s.settings.stores.find(x=>x.id===input.storeId);if(!store)throw Error('Butikken er ikke valgt.');
    const entry={id:hash(`${required(input.storeId,'Butikk')}\0${required(input.externalId,'Tilbuds-ID')}`),externalId:input.externalId,storeId:input.storeId,watchId:watch.id,name:required(input.name,'Varenavn'),price:positive(input.price,'tilbudspris'),packAmount:positive(input.packAmount,'pakningsmengde'),unit:input.unit,validFrom:day(input.validFrom),validTo:day(input.validTo),observedAt:input.observedAt??now().toISOString(),sourceUrl:url(input.sourceUrl),evidence:required(input.evidence,'Kildebelegg'),conditions:text(input.conditions,1000),memberOnly:input.memberOnly===true,bestBefore:input.bestBefore==null?null:day(input.bestBefore),maxPacks:input.maxPacks==null?null:positive(input.maxPacks,'maks kundeantall'),bundlePacks:positive(input.bundlePacks??1,'antall i pakketilbud'),comparable:input.comparable===true,comparisonNote:required(input.comparisonNote,'Sammenligningsgrunnlag')};
    if(entry.unit!==watch.unit||entry.validTo<entry.validFrom||!Number.isFinite(Date.parse(entry.observedAt))||Date.parse(entry.observedAt)>now().getTime()+60000||!Number.isInteger(entry.bundlePacks)||(entry.maxPacks!==null&&!Number.isInteger(entry.maxPacks)))throw Error('Ugyldig tilbudsperiode, mengde eller observasjon.');
    entry.quotedPriceIncludesVat=input.priceIncludesVat??store.pricesIncludeVat??true;
    if(typeof entry.quotedPriceIncludesVat!=='boolean')throw Error('Momsgrunnlag må oppgis som true eller false.');
    if(!entry.quotedPriceIncludesVat){const rate=positive(input.vatRate,'momssats');if(rate>1)throw Error('Oppgi momssats som andel, for eksempel 0.15.');entry.priceBeforeVat=entry.price;entry.vatRate=rate;entry.price=round(entry.price*(1+rate));}
    entry.priceIncludesVat=true;
    if(!campaignReview&&isSesumSource(entry.sourceUrl))throw Error('Sesum alene bekrefter ikke tilbudsvilkår; bruk shopping-sesum-offer-review med primærbelegg.');
    const previous=s.offers[entry.id];
    if(previous?.sesumCampaign){
      entry.sesumCampaign=structuredClone(previous.sesumCampaign);
      if(input.observedAt==null)entry.observedAt=previous.observedAt;
      if(previous.campaignFreshProof)entry.campaignFreshProof=structuredClone(previous.campaignFreshProof);
      if(!campaignReview&&input.observedAt&&Date.parse(entry.observedAt)>Date.parse(previous.observedAt)&&offerTermsFingerprint(entry,store.chainCode)===offerTermsFingerprint(previous,store.chainCode)){
        const receipt=input.sourceReceipt;
        if(!receipt||typeof receipt.evidence!=='string'||receipt.evidence.trim().length<10||receipt.evidence.length>6000||url(receipt.url)!==entry.sourceUrl||isSesumSource(receipt.url)||!recentRead(receipt.observedAt)||Date.parse(entry.observedAt)>Date.parse(receipt.observedAt))throw Error('Ny prisferskhet for Sesum-tilbudet krever sourceReceipt fra faktisk primærlesing.');
        entry.campaignFreshProof={offerTermsFingerprint:offerTermsFingerprint(entry,store.chainCode),sourceUrl:entry.sourceUrl,observedAt:new Date(receipt.observedAt).toISOString(),evidence:receipt.evidence.trim()};
      }
    }
    return entry;
  }
  function offer(input) {const entry=buildOffer(input);return update(()=>s.offers[entry.id]=entry);}
  function review(input) {
    if(!s.settings.stores.some(x=>x.id===input.storeId)||!['ok','blocked'].includes(input.status))throw Error('Ugyldig butikkontroll.');
    const familySetFingerprint=sesumPlacementFamilies().familySetFingerprint;
    if(input.familySetFingerprint!==undefined&&input.familySetFingerprint!==familySetFingerprint)throw Error('Varefamilienes krav er endret; les gjeldende shopping-checklist før butikkontrollen kvitteres.');
    const entry={storeId:input.storeId,status:input.status,checkedAt:now().toISOString(),evidence:required(input.evidence,'Kontrollbelegg'),sourceUrl:url(input.sourceUrl),nextCheck:day(input.nextCheck),familySetFingerprint};
    if(entry.nextCheck<=shoppingDay(now()))throw Error('Neste kontroll må være i fremtiden.');
    return update(()=>s.reviews[entry.storeId]=entry);
  }
  // A source reading only covers the family criteria that were actually current
  // then. Prices and household quantities are not part of that semantic basis.
  function flyerReviewState(store,familySetFingerprint,today=shoppingDay(now())) {
    const review=s.reviews[store.id]??null;
    const requiresRescan=!store.facebookGroup&&review?.familySetFingerprint!==familySetFingerprint;
    const blocked=review?.status==='blocked',dateDue=!review||review.nextCheck<=today;
    return {review,requiresRescan,due:dateDue||requiresRescan&&!blocked,status:store.facebookGroup?review?.status??'unchecked':blocked?'blocked':!review||requiresRescan||dateDue?'unchecked':review.status};
  }
  function analysis() {
    const today=shoppingDay(now()),from=s.settings.historyFrom??`${Number(today.slice(0,4))-1}${today.slice(4)}`;
    const selected=orders().filter(o=>o.deliveryDate>=from&&o.deliveryDate<=today);
    const byProduct=new Map(),byCategory=new Map();
    for(const order of selected)for(const p of order.products){
      const row=byProduct.get(p.productKey)??{productKey:p.productKey,odaProductId:p.odaProductId??null,name:p.name,category:p.category,spent:0,quantity:0,orderIds:new Set(),orderAmounts:{},baselineTotal:0,baselineAmount:0,purchasedAmount:0,unit:p.pack?.unit??null};
      row.spent+=p.netTotal;row.quantity+=p.quantity;row.orderIds.add(order.orderNumber);
      // Amounts bought are known even when the line price cannot be a savings baseline.
      if(p.pack)row.purchasedAmount+=p.quantity*p.pack.amount;
      if(p.baselineEligible&&p.pack){row.baselineTotal+=p.netTotal;row.baselineAmount+=p.quantity*p.pack.amount;row.orderAmounts[order.orderNumber]=(row.orderAmounts[order.orderNumber]??0)+p.quantity*p.pack.amount;}
      byProduct.set(p.productKey,row);byCategory.set(p.category,(byCategory.get(p.category)??0)+p.netTotal);
    }
    const products=[...byProduct.values()].map(p=>({...p,spent:round(p.spent),quantity:round(p.quantity),orders:p.orderIds.size,orderIds:undefined,baselineUnitPrice:p.baselineAmount>0?round(p.baselineTotal/p.baselineAmount):null})).sort((a,b)=>b.spent-a.spent);
    return {from,to:today,days:Math.max(1,(Date.parse(today)-Date.parse(from))/86400000+1),orderCount:selected.length,orderTotal:round(selected.reduce((n,o)=>n+o.grossAmount,0)),productTotal:round(selected.reduce((n,o)=>n+o.productAmount,0)),unallocatedDiscount:round(selected.reduce((n,o)=>n+(o.unallocatedDiscount??0),0)),categories:[...byCategory].map(([name,amount])=>({name,amount:round(amount)})).sort((a,b)=>b.amount-a.amount),products,orders:selected.map(({orderNumber,deliveryDate,grossAmount,sourceUrl,source,fees,discounts})=>({orderNumber,deliveryDate,grossAmount,sourceUrl,source,fees,discounts}))};
  }
  const offerFingerprint=o=>o.sesumCampaign?offerTermsFingerprint(o,o.sesumCampaign.sourceKey.split(':')[1])+'|'+o.sesumCampaign.campaignFingerprint:`${o.price}|${o.packAmount}|${o.validTo}`;
  function deals(a=analysis()) {
    const at=now().getTime(),today=shoppingDay(now()),horizon=shoppingDay(new Date(at+7*86400000)),result=[],covered=[],held=[],prices=currentPrices();
    const approvedWatches=new Set(catalog.entries().filter(p=>p.status==='approved').map(p=>p.watchId));
    const fresh=time=>freshPrice(time,at);
    for(const o of Object.values(s.offers)) {
      const w=s.watches[o.watchId],store=s.settings.stores.find(x=>x.id===o.storeId);
      if(!w||w.enabled===false||!store||!o.comparable||o.validFrom>horizon||o.validTo<today||o.bestBefore&&o.bestBefore<today||!fresh(o.observedAt))continue;
      const decision=s.dealDecisions[o.id];
      if(decision&&decision.fingerprint===offerFingerprint(o))continue;
      const hold=reason=>held.push({offerId:o.id,watchId:w.id,watchName:w.name,storeName:store.name,name:o.name,reason});
      const campaignHold=campaignOfferState(o,prices.campaigns);if(campaignHold){hold(campaignHold);continue;}
      if(o.memberOnly&&!store.memberEligible){hold('member');continue;}
      if(w.marketCalibration?.status==='needs-review'){hold('needs-review');continue;}
      if(w.catalogManaged&&!approvedWatches.has(w.id)){hold('needs-review');continue;}
      const rows=a.products.filter(p=>w.productKeys.includes(p.productKey)&&p.unit===w.unit&&p.baselineAmount>0);
      const amount=rows.reduce((n,p)=>n+p.baselineAmount,0);
      const market=w.marketCalibration?.status==='ready'?w.marketCalibration:null;
      // One stale SKU must not hide a group; a wholly stale group is reported.
      if(market&&!quotesFor(w,prices).some(p=>p.kind==='catalog')){hold('stale-prices');continue;}
      const ceiling=w.referenceCeiling;
      if(ceiling&&!fresh(ceiling.checkedAt)){hold('stale-prices');continue;}
      const paidReference=amount>0?Math.min(...rows.map(p=>p.baselineTotal/p.baselineAmount)):null;
      // Compare a campaign with other chains, so its own current price does not
      // erase the saving. Without a reviewed chain mapping, use all alternatives.
      const globalReference=comparisonReference(w,a,{kind:'offer',offerId:o.id,chainCode:store.chainCode,unitPrice:o.price/o.packAmount},prices);
      const reference=globalReference??paidReference??w.targetPrice;if(!reference)continue;
      const alternative=!!ceiling&&(paidReference===null||ceiling.price<paidReference);
      const unitPrice=o.price/o.packAmount,discountPct=(reference-unitPrice)/reference*100;
      if(discountPct<w.minDiscountPct||(w.targetPrice!==null&&unitPrice>w.targetPrice))continue;
      const referenceType=market?'market':alternative||globalReference!==null&&amount===0?'alternative':amount>0?'paid':'target';
      const need=needOf(w,a),stock=estimateStock(w,rateOf(need),at),shelfMonths=shelfWithDate(shelfLifeMonths(w),o.bestBefore,at);
      const tier=discountPct<8&&referenceType!=='target'?'small':dealTier({unitPrice,excellentPrice:w.excellentPrice,discountPct,referenceType});
      const hasSaving=amount>0||alternative||!!market||globalReference!==null;
      if(hasSaving&&reference<=unitPrice)continue;
      const plan=planQuantities({tier,need,shelfMonths,stock,offer:o,caps:[w.maxPacks,o.maxPacks],unitSaving:Math.max(0,reference-unitPrice)});
      const history=historyValues(w);
      const deal={...o,watchName:w.name,storeName:store.name,unitPrice:round(unitPrice),referencePrice:round(reference),referenceType,referenceSourceUrl:market?'https://kassal.app/api':alternative?ceiling.sourceUrl:null,discountPct:round(discountPct),tier,storage:w.storage,quantityBasis:need.basis,annualAmount:need.amount===null?null:round(need.amount),shelfMonths,fullMonths:plan.fullMonths,stock,checkStock:!stock.known||stock.needsCheck,lowestSeen:history.length>=30&&unitPrice<=Math.min(...history)};
      if(plan.covered){covered.push({...deal,saving:null,packs:0,options:[]});continue;}
      if(!plan.recommended||(hasSaving&&plan.recommended.saving<=0))continue;
      const options=plan.options.map(x=>({...x,saving:hasSaving?x.saving:null}));
      result.push({...deal,bulk:plan.recommended.months>1,packs:plan.recommended.packs,recommendedKey:plan.recommended.key,saving:hasSaving?plan.recommended.saving:null,options});
    }
    const best=new Map();for(const o of result){const key=o.storeId+':'+o.watchId,previous=best.get(key);if(!previous||(o.saving??0)>(previous.saving??0)||((o.saving??0)===(previous.saving??0)&&o.unitPrice<previous.unitPrice))best.set(key,o);}
    const candidates=[...best.values()];
    const totals=new Map();for(const o of candidates)totals.set(o.storeId,(totals.get(o.storeId)??0)+(o.saving??0));
    const worthTrip=o=>o.referenceType==='target'||totals.get(o.storeId)>=s.settings.stores.find(x=>x.id===o.storeId).minSavings;
    const opportunities=candidates.filter(worthTrip).sort((x,y)=>dealScore(y)-dealScore(x));
    return {opportunities,belowTrip:candidates.filter(o=>!worthTrip(o)).sort((x,y)=>dealScore(y)-dealScore(x)),covered,held,prices};
  }
  // A row just observed without any price stays reviewable; only a receipt that
  // is known to be old parks it, and a newer receipt brings it back.
  const priceTooOld=entry=>entry.lastChecked!=null&&!withinPriceHorizon(entry.lastChecked,now().getTime(),libraryPrices?.horizonDays);
  function odaRefreshPlan(...args){return inReadContext(()=>odaRefreshPlanInContext(...args));}
  function odaRefreshPlanInContext(input={}) {
    if(input.automatic===true&&!s.settings.monitoringEnabled)return [];
    return odaPriceRefreshPlan({entries:catalog.entries().filter(e=>!variablePack(e.name)),watches:Object.values(s.watches),prices:currentPrices().entries,attempts:s.odaRefreshAttempts,at:now().getTime(),force:input.force===true,ignoreRetry:input.ignoreRetry===true,watchId:input.watchId??null,horizonDays:libraryPrices?.horizonDays??183});
  }
  function odaRefreshReceive({plan,receipts,observedAt,searchComplete,searchError=null}) {
    const current=odaRefreshPlan({force:true,watchId:plan.watchId}).find(p=>p.watchId===plan.watchId);
    if(!current||current.fingerprint!==plan.fingerprint)throw Error('Oda-produktgrunnlaget er endret. Les oppfriskningsplanen på nytt.');
    if(!Array.isArray(receipts)||receipts.length>1000||receipts.some(r=>!recentRead(r.observedAt)||Date.parse(r.observedAt)>now().getTime()+60000)||typeof searchComplete!=='boolean'||observedAt!==null&&(!recentRead(observedAt)||Date.parse(observedAt)>now().getTime()+60000)||observedAt===null&&!searchError||searchError!==null&&typeof searchError!=='string')throw Error('Ugyldig faktisk Oda-prislesing.');
    const results=current.products.map(expected=>{
      const matches=receipts.filter(r=>r.product?.id===expected.odaProductId).sort((a,b)=>Date.parse(b.observedAt)-Date.parse(a.observedAt));
      const latest=matches.filter(r=>Date.parse(r.observedAt)===Date.parse(matches[0]?.observedAt)),checked=latest.map(r=>checkedOdaPrice(expected,r.product));
      const signature=r=>JSON.stringify([r.ok,r.reason??null,r.price??null,r.available??null,r.unitPrice??null]);
      if(checked.length>1&&checked.some(r=>signature(r)!==signature(checked[0])))return {id:expected.id,odaProductId:expected.odaProductId,ok:false,reason:'conflicting-exact-product-receipts'};
      return {id:expected.id,odaProductId:expected.odaProductId,observedAt:matches[0]?.observedAt??null,...(checked[0]??checkedOdaPrice(expected,null))};
    });
    return update(()=>{
      for(const result of results)if(result.ok){
        const expected=current.products.find(p=>p.id===result.id),entry=catalog.entries(plan.watchId).find(p=>p.store==='ODA_NO'&&p.id===result.id);
        const previous=s.odaPriceReceipts[entry.key],old=previous?.fingerprint===expected.fingerprint&&previous.odaProductId===expected.odaProductId&&previous.unit===expected.unit&&Number.isFinite(previous.packAmount)&&Math.abs(previous.packAmount-expected.packAmount)<=1e-6*Math.max(previous.packAmount,expected.packAmount)?previous:null;
        const incoming={fingerprint:expected.fingerprint,odaProductId:expected.odaProductId,packAmount:expected.packAmount,unit:expected.unit,...result};
        if(Date.parse(entry.lastChecked)===Date.parse(result.observedAt)&&entry.currentPrice>0&&Math.abs(entry.currentPrice-result.price)>1e-8)incoming.conflicting=true;
        const merged=mergeOdaPriceReceipt(old,incoming);s.odaPriceReceipts[entry.key]=merged.receipt;
        Object.assign(result,{available:merged.receipt.available,price:merged.receipt.price,observedAt:merged.receipt.observedAt,stored:merged.status==='stored',status:merged.status});
        if(merged.receipt.conflicting)Object.assign(result,{ok:false,stored:false,reason:'conflicting-latest-prices'});
        if(result.stored)catalog.observe({watchId:plan.watchId,products:[{id:entry.id,store:'ODA_NO',name:entry.name,currentPrice:result.available?result.price:null,lastChecked:result.observedAt}]});
      }
      if(taxonomy){
        const groups=new Map();
        for(const result of results.filter(r=>r.ok&&r.stored)){
          const receipt=receipts.find(r=>r.product.id===result.odaProductId&&r.observedAt===result.observedAt);
          if(receipt&&odaProductIdFromUrl(receipt.product.url)===result.odaProductId){
            if(!groups.has(receipt.observedAt))groups.set(receipt.observedAt,new Map());
            groups.get(receipt.observedAt).set(result.odaProductId,receipt.product);
          }
        }
        for(const [time,products] of groups)assortment.receiveOda({products:[...products.values()],observedAt:time});
      }
      const unresolved=results.filter(r=>!r.ok||!r.available);
      const prior=s.odaRefreshAttempts[plan.watchId],superseded=results.every(r=>r.status==='superseded'||r.status==='duplicate');
      s.odaRefreshAttempts[plan.watchId]={fingerprint:plan.fingerprint,attemptedAt:now().toISOString(),observedAt,searchComplete,searchError:searchError?.slice(0,500)??null,results:results.map(({id,odaProductId,ok,available,reason})=>({id,odaProductId,ok,available,reason})),retryAt:unresolved.length?(superseded&&prior?.fingerprint===plan.fingerprint&&prior.retryAt?prior.retryAt:new Date(now().getTime()+6*3600000).toISOString()):null};
      return {watchId:plan.watchId,refreshed:results.filter(r=>r.stored).length,unresolved,searchComplete,searchError,retryAt:s.odaRefreshAttempts[plan.watchId].retryAt};
    });
  }
  const odaRefreshWork=()=>!odaConnected()?[]:odaRefreshPlan().map(p=>({do:'shopping-oda-refresh',watchId:p.watchId,watchName:p.name,fingerprint:p.fingerprint,products:p.products.map(x=>({id:x.id,odaProductId:x.odaProductId})),reason:'refresh-known-oda-prices'}));
  const listRouteWork=()=>s.shoppingList.filter(e=>!e.checkedAt&&e.routing==='pending');
  function unlinkedOrderLines() {
    const linked=new Set(Object.values(s.watches).flatMap(w=>w.productKeys)),found=new Map(),reader=libReader();
    for(const order of orders())if(order.source==='oda-mcp')for(const p of order.products)if(!linked.has(p.productKey)&&!s.productLinks[p.productKey]){const key=reader?.byOdaId(p.odaProductId),groups=key?reader.groupsOf(key).filter(m=>m.s==='approved'&&m.r).map(m=>m.groupId):[],watchIds=Object.values(s.watches).filter(w=>(w.variants??[]).some(l=>groups.includes(l.groupId))).map(w=>w.id);found.set(p.productKey,{do:'shopping-order-link',productKey:p.productKey,name:p.name,unit:p.pack?.unit??null,libraryGroups:groups,linkedWatchIds:watchIds});}
    return [...found.values()];
  }
  // Seller posts in community buying groups are collected like other Facebook
  // sources, but they stay out of family activities and only feed offer review.
  const feedPosts=storeId=>Object.values(state.collector?.items??{}).filter(item=>item.shoppingStoreId===storeId&&item.kind==='post');
  const feedUnread=storeId=>{const seen=s.feedReviewed[storeId]??{},cutoff=now().getTime()-21*86400000;return feedPosts(storeId).filter(item=>seen[item.externalId]!==item.token&&(!item.postedAt||Date.parse(item.postedAt)>=cutoff));};
  const feedFingerprint=storeId=>hash(JSON.stringify(feedUnread(storeId).map(({externalId,token})=>[externalId,token]).sort()));
  function feedWork() {
    return s.settings.stores.filter(x=>x.facebookGroup).flatMap(x=>{const unread=feedUnread(x.id).length;return unread?[{do:'shopping-feed-review',storeId:x.id,name:x.name,unread}]:[];});
  }
  function feed(input) {
    const store=s.settings.stores.find(x=>x.id===input.storeId&&x.facebookGroup);if(!store)throw Error('Ukjent gruppekilde.');
    const items=feedUnread(store.id);
    if(input.ack!==true)return update(()=>{s.feedRead[store.id]=Object.fromEntries(items.map(item=>[item.externalId,item.token]));return items.map(({externalId,url,author,text:body,postedAt,attachments,comments,token})=>({externalId,url,author,text:body,postedAt,attachments,comments,token}));});
    const evidence=required(input.evidence,'Kontrollbelegg');
    if(!s.feedRead[store.id])throw Error('Les shopping-feed før gjennomgangen kvitteres.');
    return update(()=>{const seen=s.feedReviewed[store.id]??={},read=s.feedRead[store.id],reviewed=items.filter(item=>read[item.externalId]===item.token);for(const item of reviewed)seen[item.externalId]=item.token;const remaining=feedUnread(store.id).length;if(!remaining)s.reviews[store.id]={storeId:store.id,status:'ok',checkedAt:now().toISOString(),evidence,sourceUrl:store.url,nextCheck:shoppingDay(new Date(now().getTime()+86400000))};delete s.feedRead[store.id];return {reviewed:reviewed.length,remaining};});
  }
  function marketRefreshDue(today) {
    const approved=new Set(catalog.entries().filter(p=>p.status==='approved').map(p=>p.watchId));
    const calibrated=Object.values(s.watches).filter(w=>w.enabled!==false&&(w.marketCalibration?.checkedAt||w.catalogManaged&&approved.has(w.id)));
    if(!calibrated.length)return [];
    const due=calibrated.filter(w=>!w.marketCalibration?.checkedAt||w.marketCalibration.status==='needs-review'||shoppingDay(new Date(w.marketCalibration.checkedAt))!==today);
    return due.length?[{do:'shopping-market-refresh',groups:due.length,watchIds:due.map(w=>w.id).sort(),lastCheckedAt:due.map(w=>w.marketCalibration?.checkedAt).filter(Boolean).sort()[0]??null}]:[];
  }
  function marketRefreshPlan(){return inReadContext(()=>marketRefreshDue(shoppingDay(now())).flatMap(row=>row.watchIds).filter(id=>{const rows=catalog.entries(id);return rows.some(e=>e.status==='approved')&&!rows.some(e=>e.status==='pending');}));}
  function queue() {
    return inReadContext(queueInContext);
  }
  function queueInContext() {
    const routes=listRouteWork().map(e=>({do:'shopping-list-route',id:e.id,name:e.name,need:e.need,addedAt:e.addedAt,retryAt:e.routeRetryAt??null}));
    const stock=stockIntake.work().map(x=>({do:'shopping-stock-review',id:x.id,text:x.text,location:x.location,images:x.images.length,submittedAt:x.submittedAt,retryAt:x.retryAt}));
    if(!s.settings.monitoringEnabled)return [...stock,...routes];
    const today=shoppingDay(now()),familySetFingerprint=sesumPlacementFamilies().familySetFingerprint;
    const reader=libReader(),familyMembers=new Map();
    const alreadyInFamily=p=>{const w=s.watches[p.watchId];if(!reader||!w)return false;if(!familyMembers.has(w.id))familyMembers.set(w.id,linkedMembers(w,reader,{allChains:true}));return familyMembers.get(w.id).has(`kassal:${p.store}:${p.id}`);};
    const named=x=>{const row=x.watchId?{...x,familyId:x.watchId,familyName:x.watchName}:x,record=x.sourceKey&&x.do.startsWith('shopping-sesum-')?sesumSubjectRecord(x.sourceKey):null;return record?{...row,researchProductKey:sesumCatalogueFingerprint(record.source)}:row;};
    const flyers=s.settings.stores.filter(x=>!x.facebookGroup).map(store=>({store,...flyerReviewState(store,familySetFingerprint,today)})).filter(x=>x.due).map(({store,review,requiresRescan})=>({do:'shopping-review',storeId:store.id,name:store.name,url:store.url,lastReview:review?structuredClone(review):null,familySetFingerprint,requiresRescan,reason:requiresRescan&&review?'family-checklist-changed':review?'check-due':'unreviewed',fingerprint:hash(JSON.stringify([store.id,familySetFingerprint]))}));
    return [...stock,...(taxonomy?taxonomy.work():assortment.work()),...odaRefreshWork(),...catalog.pending().filter(p=>s.watches[p.watchId]?.enabled!==false&&!priceTooOld(p)&&(nativeReviewHeld(p)||!alreadyInFamily(p))).map(p=>({do:'shopping-product-review',watchId:p.watchId,watchName:s.watches[p.watchId]?.name,productId:p.id,productKey:catalogKey(p),store:p.store,name:p.name,fingerprint:p.fingerprint,sourceUrl:p.sourceUrl,...(nativeReviewHeld(p)?{reason:'reopened',reviewHold:structuredClone(p.reviewHold)}:{})})),...feedWork(),...flyers,...marketRefreshDue(today),...sesumOfferWork(),...(assortment.config.enabled?[]:[...sesumFamilyWork(),...sesumWork(),...sesumPlacementWork(),...sesumCatalogueWork()]),...libraryWork(),...listFamilyWork(),...unlinkedOrderLines(),...routes].map(named);
  }
  function completion() {
    return inReadContext(completionInContext);
  }
  function completionInContext() {
    const work=queue(),familySetFingerprint=s.settings.monitoringEnabled?sesumPlacementFamilies().familySetFingerprint:null,blockedStores=s.settings.monitoringEnabled?s.settings.stores.filter(x=>s.reviews[x.id]?.status==='blocked').map(x=>({storeId:x.id,name:x.name,evidence:s.reviews[x.id].evidence,requiresRescan:flyerReviewState(x,familySetFingerprint).requiresRescan})):[];
    const blockedRoutes=[...s.shoppingList.filter(e=>!e.checkedAt&&(e.routing==='blocked'||e.cartError)).map(({id,name,reason,cartError})=>({id,name,reason:cartError??reason})),...stockIntake.blocked().map(x=>({id:x.id,name:'Lagertelling',reason:x.note}))];
    const blockedCampaigns=s.settings.monitoringEnabled?sesumOfferWork({all:true}).filter(item=>item.status==='blocked'):[];
    const blockedFamilies=s.settings.monitoringEnabled&&!assortment.config.enabled?sesumFamilyWork({all:true}).filter(item=>item.status==='blocked'):[];
    const blockedPlacements=s.settings.monitoringEnabled&&!assortment.config.enabled?sesumPlacementWork({all:true}).filter(item=>item.status==='blocked'):[];
    const blockedCatalogue=s.settings.monitoringEnabled&&!assortment.config.enabled?sesumCatalogueWork({all:true}).filter(item=>item.status==='blocked'):[];
    const blockedOda=s.settings.monitoringEnabled&&odaConnected()?odaRefreshPlan({ignoreRetry:true}).flatMap(plan=>{const prior=s.odaRefreshAttempts[plan.watchId],due=new Set(plan.products.filter(p=>p.needsRefresh).map(p=>p.id)),remaining=prior?.fingerprint===plan.fingerprint?prior.results.filter(r=>due.has(r.id)&&(!r.ok||!r.available)):[];return remaining.length?[{watchId:plan.watchId,name:plan.name,retryAt:prior.retryAt,results:remaining}]:[];}):[];
    let collection;
    if(s.settings.monitoringEnabled&&!assortment.config.enabled&&typeof sesumCollectionStatus==='function'){
      let status;try{status=sesumCollectionStatus();}catch{status=null;}
      collection=sesumCollectionCompletion(status,status?.enabled?sesumFamilies():[]);
    }
    const scopeItems=s.settings.monitoringEnabled&&!assortment.config.enabled?sesumPlacement().items:[],unresolved=scopeItems.filter(i=>!['reviewed','no-active-family'].includes(i.status)),queued=new Set(work.filter(i=>i.do==='shopping-sesum-placement-review').flatMap(i=>[i.sourceKey,...(i.relatedSources??[]).map(r=>r.sourceKey)])),blocked=new Set(blockedPlacements.flatMap(i=>[i.sourceKey,...(i.relatedSources??[]).map(r=>r.sourceKey)]));
    const researchScopeSummary={sources:scopeItems.length,reviewedSourceRows:scopeItems.length-unresolved.length,unresolvedSourceRows:unresolved.length,queuedSourceRows:queued.size,blockedSourceRows:[...blocked].filter(k=>!queued.has(k)).length,unaccountedSourceRows:unresolved.filter(i=>!queued.has(i.sourceKey)&&!blocked.has(i.sourceKey)).length,lowerPriorityNameCandidates:unresolved.filter(i=>!i.discoveryScope.candidate&&i.discoveryScope.reason!=='await-current-price').length,awaitingCurrentPrice:unresolved.filter(i=>i.discoveryScope.reason==='await-current-price').length,placementTasks:work.filter(i=>i.do==='shopping-sesum-placement-review').length,coverageNote:'Every unresolved source is queued or explicitly blocked. Category terms and price age only rank work; they never remove it or certify relevance.'};
    const general=taxonomy?{enabled:true,...taxonomy.status()}:assortment.status(),generalCollection=assortmentCollectionStatus();
    return {assortment:{...general,collection:generalCollection},researchScope:researchScopeSummary,complete:(!general.enabled||general.complete&&generalCollection?.collectionComplete===true)&&researchScopeSummary.unaccountedSourceRows===0&&!work.length&&!blockedStores.length&&!blockedRoutes.length&&!blockedCampaigns.length&&!blockedFamilies.length&&!blockedPlacements.length&&!blockedCatalogue.length&&!blockedOda.length&&collection?.complete!==false,work,blockedStores,blockedRoutes,blockedCampaigns,blockedFamilies,blockedPlacements,blockedCatalogue,blockedOda,...(collection?{collection}:{})};
  }
  function listRouteAttempt(ids) {return update(()=>{for(const e of listRouteWork())if(ids.includes(e.id)){e.routeAttempts=(e.routeAttempts??0)+1;e.routeRetryAt=null;}return true;});}
  function listRouteFinish(ids,note) {return update(()=>{for(const e of listRouteWork())if(ids.includes(e.id)){if(e.routeAttempts>=3){e.routing='blocked';e.storeName??=NEAREST;e.reason=note??'Kunne ikke sorteres automatisk. Velg butikk selv eller legg varen inn på nytt.';}else e.routeRetryAt=new Date(now().getTime()+(e.routeAttempts>=2?300000:60000)).toISOString();}return true;});}
  function catalogObserve(input){
    const w=s.watches[input.watchId];if(!w)throw Error('Ukjent overvåkning.');
    const result=catalog.observe(input);w.catalogManaged=true;
    const pending=catalog.pending().filter(p=>p.watchId===w.id);
    if(w.marketCalibration?.status==='ready'&&pending.some(p=>w.marketCalibration.products.some(old=>String(old.id)===String(p.id)&&old.store===p.store)))w.marketCalibration={...w.marketCalibration,status:'needs-review'};
    save();return result;
  }
  function catalogReview(input){
    const w=s.watches[input.watchId];if(!w)throw Error('Ukjent overvåkning.');
    if(input.status==='approved'&&input.unit!==w.unit)throw Error('Katalogens enhet stemmer ikke med overvåkningen.');
    if(input.status==='approved'&&!text(input.packConflictEvidence)){const seen=catalog.entries(w.id).find(e=>String(e.id)===String(input.id)&&e.store===input.store),named=seen?namedPackConflict(seen.name,Number(input.packAmount),input.unit):null;if(named!==null)throw Error(`Varenavnet viser ${named} ${input.unit}, ikke ${input.packAmount}. Rett mengden, eller forklar avviket i packConflictEvidence.`);}
    const entry=catalog.review(input);
    if(w.marketCalibration?.status==='ready'&&w.marketCalibration.products.some(p=>String(p.id)===entry.id&&p.store===entry.store)){w.marketCalibration={...w.marketCalibration,status:'needs-review'};save();}
    return entry;
  }
  function nutrition(input){const entry=validateNutrition(input);if(!orders().some(o=>o.products.some(p=>p.productKey===entry.productKey)))throw Error('Ukjent produkt.');return update(()=>s.nutrition[entry.productKey]=entry);}
  function historyBasis(w,products,approved){
    // Only semantic identity and reviewed normalization belong in this basis.
    // New prices, receipt dates and review prose do not redefine past prices.
    const basis={version:1,mode:w.catalogManaged?'catalog':'caller-reviewed',unit:w.unit,products:products.map(p=>({store:String(p.store),id:String(p.id),packAmount:p.packAmount,unit:p.unit,metadataFingerprint:w.catalogManaged?approved.get(`${p.store}\0${p.id}`).fingerprint:null})).sort((a,b)=>a.store<b.store?-1:a.store>b.store?1:a.id<b.id?-1:a.id>b.id?1:a.packAmount-b.packAmount||(a.unit<b.unit?-1:a.unit>b.unit?1:0))};
    return {...basis,fingerprint:createHash('sha256').update(JSON.stringify(basis)).digest('hex')};
  }
  function knownHistoryBasis(basis){
    if(!basis||basis.version!==1||!['catalog','caller-reviewed'].includes(basis.mode)||!['kg','l','stk'].includes(basis.unit)||!Array.isArray(basis.products))return false;
    if(basis.products.some(p=>!p||typeof p.store!=='string'||typeof p.id!=='string'||!Number.isFinite(p.packAmount)||p.packAmount<=0||p.unit!==basis.unit||(basis.mode==='catalog'?!/^[a-f0-9]{64}$/.test(p.metadataFingerprint??''):p.metadataFingerprint!==null)))return false;
    const {version,mode,unit,products}=basis;
    return basis.fingerprint===createHash('sha256').update(JSON.stringify({version,mode,unit,products})).digest('hex');
  }
  function historyValues(w){
    const basis=s.priceHistoryBasis[w.id];
    if(!knownHistoryBasis(basis)||basis.unit!==w.unit||basis.mode!==(w.catalogManaged?'catalog':'caller-reviewed'))return [];
    const excluded=sesumScopedExclusions(w,libReader());
    if(basis.products.some(p=>excluded.has(catalogKey(p))))return [];
    if(w.catalogManaged){
      const entries=new Map(catalog.entries(w.id).map(p=>[`${p.store}\0${p.id}`,p]));
      if(basis.products.some(p=>{const entry=entries.get(`${p.store}\0${p.id}`);return !entry||entry.status!=='approved'||entry.fingerprint!==p.metadataFingerprint||entry.packAmount!==p.packAmount||entry.unit!==p.unit;}))return [];
    }
    return Object.values(s.priceHistory[w.id]??{});
  }
  function market(input){return inReadContext(()=>marketInContext(input));}
  function marketInContext(input){
    const w=s.watches[input.watchId];if(!w)throw Error('Ukjent overvåkning.');
    if(!Array.isArray(input.products)||input.products.length>500||input.products.some(p=>p.reviewed===true&&!text(p.equivalenceEvidence)))throw Error('Markedsprodukter krever konkret sammenligningsbelegg.');
    const days=input.windowDays??90;if(!Number.isInteger(days)||days<1||days>90)throw Error('Markedsvindu må være1–90 dager.');
    const excluded=sesumScopedExclusions(w,libReader());
    const approved=new Map(catalog.entries(w.id).filter(p=>p.status==='approved'&&!excluded.has(catalogKey(p))).map(p=>[`${p.store}\0${p.id}`,p]));
    const products=input.products.map(p=>{
      if(excluded.has(catalogKey(p)))return {...p,reviewed:false};
      if(!w.catalogManaged)return p;
      const entry=approved.get(`${p.store}\0${p.id}`);
      return {...p,reviewed:p.reviewed===true&&!!entry&&entry.packAmount===p.packAmount&&entry.unit===p.unit,equivalenceEvidence:entry?.equivalenceEvidence??p.equivalenceEvidence};
    });
    const result=calibrateMarket({unit:w.unit,products,now:now(),windowDays:days});
    const basis=historyBasis(w,result.products,approved);
    const ceiling=w.referenceCeiling;
    if(result.status==='ready'&&ceiling&&freshPrice(ceiling.checkedAt)&&ceiling.price<result.goodPrice){
      result.goodPrice=ceiling.price;
      if(result.excellentPrice!==null&&result.excellentPrice>=result.goodPrice*.98)result.excellentPrice=null;
      result.verifiedCurrentAlternative=structuredClone(ceiling);
      result.warnings.push('lower-verified-current-alternative');
    }
    return update(()=>{
      const {dailyBest,rejectedObservations,...summary}=result;
      const previousBasis=s.priceHistoryBasis[w.id]??null;
      let series=s.priceHistory[w.id]??{};
      const basisChanged=!knownHistoryBasis(previousBasis)||previousBasis.fingerprint!==basis.fingerprint;
      const needsNewBasis=basisChanged&&result.status==='insufficient';
      const knownAutomatic=!!w.marketCalibration&&w.priceGuide?.evidence?.startsWith('Kassal-markedshistorikk:')===true;
      const quarantine=needsNewBasis&&!w.manualLimits&&knownAutomatic;
      const automaticGuide=quarantine?{priceGuide:structuredClone(w.priceGuide??null),targetPrice:w.targetPrice??null,excellentPrice:w.excellentPrice??null}:null;
      const reason=knownHistoryBasis(previousBasis)?'reviewed-product-basis-changed':'legacy-unbound-history';
      const fallback=needsNewBasis?{status:'needs-review',reason,automaticGuideQuarantined:quarantine||w.marketCalibration?.fallback?.automaticGuideQuarantined===true}:result.status==='insufficient'?w.marketCalibration?.fallback??null:null;
      if(basisChanged){
        if(Object.keys(series).length||automaticGuide&&Object.values(automaticGuide).some(value=>value!==null))(s.priceHistoryArchive[w.id]??=[]).push({archivedAt:now().toISOString(),reason,basis:structuredClone(previousBasis),series:structuredClone(series),replacedBy:basis.fingerprint,...(automaticGuide?{automaticGuide}:{})});
        series={};
      }
      // A requested window does not prove a complete response: some sources
      // return only their latest receipts. Preserve older actual observations
      // only when their semantic basis is unchanged.
      for(const point of dailyBest)series[point.day]=point.price;
      const oldest=shoppingDay(new Date(now().getTime()-400*86400000));
      for(const day of Object.keys(series))if(day<oldest)delete series[day];
      s.priceHistory[w.id]=series;s.priceHistoryBasis[w.id]=basis;
      if(quarantine){w.priceGuide=null;w.targetPrice=null;w.excellentPrice=null;}
      w.marketCalibration={...summary,rejectedObservationCount:rejectedObservations.length,...(fallback?{fallback}:{} )};
      if(result.status==='ready'){
        // A limit the family set by hand survives the daily recalibration.
        if(!w.manualLimits){w.targetPrice=result.goodPrice;w.excellentPrice=result.excellentPrice;}
        w.priceGuide={referencePrice:result.referencePrice,checkedAt:result.checkedAt,evidence:`Kassal-markedshistorikk: ${result.coverage.observedDays} observerte dager, ${result.coverage.chainCount} kjeder, ${result.coverage.products} gjennomgåtte produkt/kjede-koblinger. Normalreferanse er median av dagens billigste sammenlignbare kjedepris i historikken. Bra kjøp er nedre kvartil, begrenset av faktisk aktuell markedspris. Svært bra krever gjentatt/vedvarende lavpris. Ingen utfylling av manglende dager. ${result.warnings.join(', ')}`};
        // A fresh reviewed market alternative may supersede a dearer legacy ceiling.
        if(w.referenceCeiling&&result.currentBestPrice<=w.referenceCeiling.price)w.referenceCeiling=null;
      }
      return {watchId:w.id,...result};
    });
  }
  function offerCounts() {
    const today=shoppingDay(now()),current=Object.values(s.offers).filter(o=>o.validTo>=today),byStore={};
    for(const o of current){const entry=byStore[o.storeId]??={comparable:0,notComparable:0};entry[o.comparable?'comparable':'notComparable']++;}
    return {current:current.length,byStore};
  }
  // The price table an agent holds each flyer page against. Keep it complete: the
  // server, not the reader, decides what is worth a trip or how much to buy.
  function checklist(...args){return inReadContext(()=>checklistInContext(...args));}
  function checklistInContext() {
    const a=analysis(),at=now().getTime(),context=currentPrices(),familySetFingerprint=sesumPlacementFamilies().familySetFingerprint;
    return Object.values(s.watches).filter(w=>w.enabled!==false).map(w=>itemView(w,a,at,new Map(),new Map(),context)).map(({id,name,unit,storage,prices,libraryGroups})=>({watchId:id,name,unit,storage,libraryGroups,normal:prices.normal,good:prices.good,excellent:prices.excellent,cheapestNow:prices.current,chain:prices.currentChain,familySetFingerprint}));
  }
  function view(...args){return inReadContext(()=>viewInContext(...args));}
  function viewInContext() {const a=analysis(),entries=catalog.entries(),found=deals(a);return {families:structuredClone(Object.values(s.watches)),settings:structuredClone(s.settings),analysis:a,nutrition:purchaseNutrition(orders().filter(o=>o.deliveryDate>=a.from&&o.deliveryDate<=a.to),nutritionRecords()),watches:structuredClone(Object.values(s.watches)),opportunities:found.opportunities,belowTripOffers:found.belowTrip,coveredOffers:found.covered,heldOffers:found.held,offerCounts:offerCounts(),reviews:structuredClone(Object.values(s.reviews)),queue:queue(),purchases:structuredClone(s.purchases),catalog:{total:entries.length,pending:entries.filter(p=>p.status==='pending').length,approved:entries.filter(p=>p.status==='approved').length,excluded:entries.filter(p=>p.status==='excluded').length}};}
  function catalogPackMap(prices=currentPrices()) {
    const byWatch=new Map();
    for(const e of prices.entries)if((e.status==='approved'||e.origin==='library')&&e.packAmount){const sizes=byWatch.get(e.watchId)??new Map();sizes.set(e.packAmount,(sizes.get(e.packAmount)??0)+1);byWatch.set(e.watchId,sizes);}
    return new Map([...byWatch].map(([id,sizes])=>[id,[...sizes].sort((x,y)=>y[1]-x[1]).map(([size])=>size)]));
  }
  function itemView(w,a,at,catalogPacks=new Map(),offerLow=new Map(),priceContext=currentPrices()) {
    const need=needOf(w,a),rate=rateOf(need),stock=estimateStock(w,rate,at),market=w.marketCalibration,rows=needRows(w,a);
    const normal=w.priceGuide?.referencePrice??null;
    const history=historyValues(w);
    const best=quotesFor(w,priceContext)[0]??null;
    const evaluationReference=comparisonReference(w,a,{kind:'input',unitPrice:Infinity},priceContext);
    // "Good" must be a real step below normal, or the guide just repeats itself.
    const good=w.targetPrice!=null?round(Math.min(w.targetPrice,normal?normal*.92:Infinity,evaluationReference?evaluationReference*.92:Infinity)):null;
    const excellent=w.excellentPrice!=null?round(Math.min(w.excellentPrice,good??Infinity,evaluationReference?evaluationReference*.92:Infinity)):null;
    const chains=market?.coverage?.chainCount;
    const basis=market?.status==='ready'?market.coverage.observedDays+' dager med priser fra '+chains+(chains===1?' kjede':' kjeder'):market?.status==='needs-review'?'En vare er endret og sjekkes på nytt':market?.fallback?.status==='needs-review'?'Endret varegrunnlag trenger nye prisdata':w.priceGuide?'Foreløpig, ut fra det dere har betalt':w.targetPrice?'Egen prisgrense':'For lite prisdata ennå';
    const sizes=commonPacks(rows,catalogPacks.get(w.id)??[],Object.keys(w.stockPacks??{}).map(Number));
    const links=linkStates(w,priceContext.reader).filter(link=>link.state==='ok');
    return {libraryCategory:links[0]?.group.category??null,libraryGroups:links.map(link=>link.group.name),packs:packBreakdown(sizes,stock.known?w.stockPacks??null:null,stock.amount),id:w.id,name:w.name,unit:w.unit,storage:w.storage,enabled:w.enabled!==false,manualLimits:w.manualLimits===true,followedAt:w.followedCategory?.at??null,annualAmount:need.amount===null?null:round(need.amount),annualBasis:need.basis,shelfLifeMonths:shelfLifeMonths(w),shelfCustom:w.shelfLifeMonths!=null,shelfDefault:defaultShelfLifeMonths(w),stock,spent:round(rows.reduce((n,p)=>n+p.spent,0)),prices:{normal,evaluationReference,good,excellent,targetPrice:w.targetPrice,current:best?round(best.unitPrice):null,currentChain:best?.storeName.replace(/\s*\(nettbutikk\)$/i,' (+ frakt)')??null,currentSourceUrl:best?.sourceUrl??null,currentCheckedAt:best?.lastChecked??null,lowestSeen:history.length>=30?Math.min(...history):null,historyDays:history.length,basis}};
  }
  const summaryOf=(main,steady=[])=>({dealCount:main.length+steady.length,excellentCount:main.filter(d=>d.tier==='excellent').length,potential:round([...main,...steady].reduce((n,d)=>n+(d.saving??0),0)),top:main[0]?.watchName??steady[0]?.name??null});
  function familyView(...args){return inReadContext(()=>familyViewInContext(...args));}
  function familyViewInContext() {
    const a=analysis(),at=now().getTime(),today=shoppingDay(now()),year=today.slice(0,4),found=deals(a);
    const onList=new Set(listOpen().map(x=>x.offerId));
    const pick=d=>({onList:onList.has(d.id),evidence:d.evidence,bestBefore:d.bestBefore,offerId:d.id,watchId:d.watchId,watchName:d.watchName,storeId:d.storeId,storeName:d.storeName,name:d.name,tier:d.tier,lowestSeen:d.lowestSeen,unit:d.unit,price:d.price,unitPrice:d.unitPrice,referencePrice:d.referencePrice,referenceType:d.referenceType,discountPct:d.discountPct,packAmount:d.packAmount,bundlePacks:d.bundlePacks,maxPacks:d.maxPacks,validFrom:d.validFrom,validTo:d.validTo,memberOnly:d.memberOnly,conditions:d.conditions,comparisonNote:d.comparisonNote,sourceUrl:d.sourceUrl,storage:d.storage,annualAmount:d.annualAmount,quantityBasis:d.quantityBasis,shelfMonths:d.shelfMonths,fullMonths:d.fullMonths,stock:d.stock,saving:d.saving,recommendedKey:d.recommendedKey,options:d.options});
    const byWatch=new Map();for(const d of found.opportunities){const list=byWatch.get(d.watchId)??[];list.push(d);byWatch.set(d.watchId,list);}
    const primary=[...byWatch.values()].map(list=>({...pick(list[0]),alsoAt:list.slice(1).map(x=>({storeName:x.storeName,unitPrice:x.unitPrice}))}));
    const main=primary.filter(d=>d.tier!=='small'),small=primary.filter(d=>d.tier==='small');
    const offerLow=new Map();for(const d of [...found.opportunities,...found.belowTrip,...found.covered])if(d.validFrom<=today&&(!offerLow.has(d.watchId)||d.unitPrice<offerLow.get(d.watchId).unitPrice))offerLow.set(d.watchId,d);
    const catalogPacks=catalogPackMap(found.prices),items=Object.values(s.watches).map(w=>itemView(w,a,at,catalogPacks,offerLow,found.prices)).sort((x,y)=>y.spent-x.spent);
    const familySetFingerprint=sesumPlacementFamilies().familySetFingerprint;
    const stores=s.settings.stores.map(x=>{const r=flyerReviewState(x,familySetFingerprint,today);return {id:x.id,name:x.name,status:r.status,checkedAt:r.review?.checkedAt??null,requiresRescan:r.requiresRescan};});
    const n=purchaseNutrition(orders().filter(o=>o.deliveryDate>=a.from&&o.deliveryDate<=a.to),nutritionRecords());
    const sum=list=>round(list.reduce((x,p)=>x+(p.saving??0),0));
    const stockImages=new Map(catalog.entries().filter(e=>e.status==='approved'&&e.image).map(e=>[e.watchId,imageRef(e.image)]));
    const inventoryOda=odaProducts(found.prices);
    for(const item of items){const options=inventoryOda.get(item.id),chosen=options?defaultOda(s.watches[item.id],options):null;item.image=imageRef(chosen?.image)??stockImages.get(item.id)??null;item.stockEvidence=structuredClone(s.watches[item.id].stockEvidence??null);}
    const stockReports=stockIntake.list().map(({baseStocks,appliedVersions,clientId,...item})=>({...item,result:item.result?{...item.result,changes:item.result.changes.map(({previous,...change})=>change)}:null}));
    const draft=odaDraft(a,today,at,found);
    const brandDeals=draft.items.flatMap(x=>{const place=x.places?.find(p=>p.sameBrand);return place?[{watchId:x.watchId,name:x.name,currentName:x.productName,currentUnit:x.unitPrice,unit:x.unit,place}]:[];}).sort((x,y)=>y.place.dropPct-x.place.dropPct);
    const families=taxonomy?sesumFamilies():[],taxReader=taxonomy?taxonomy.reader():null,categoryLinks=taxonomy?taxonomy.watchLinks(families):[];
    const comparisons=taxonomy?subcategoryPrices({at,reader:taxReader,families,links:categoryLinks,quotes:found.prices.quotes,nativeEntries:found.prices.reviewedNative,retainReviewed:(entry,key)=>{
      const original=reviewedReader()?.product(key);
      return !!original&&!nativeHoldsMember(original,key,entry.watchId,[entry]);
    },stores:s.settings.stores,choice:id=>s.odaChoices[id],excluded:(id,p,k)=>scopedProductHeld(found.prices[priceContextExclusions](s.watches[id]),p,k)||found.prices.excluded.has(id+'|'+k)||unwantedMatch(id)?.({key:k,name:p.name,ean:p.ean})===true,skipAlerts:new Set(main.map(d=>d.watchId)),planning:id=>{
      const w=s.watches[id],need=needOf(w,a),paid=needRows(w,a).filter(p=>p.baselineAmount>0).map(p=>p.baselineTotal/p.baselineAmount);
      const limits=[...paid,w.marketCalibration?.referencePrice,w.priceGuide?.referencePrice,freshPrice(w.referenceCeiling?.checkedAt,at)?w.referenceCeiling.price:null].filter(n=>n>0);
      return {need,stock:estimateStock(w,rateOf(need),at),shelfMonths:shelfLifeMonths(w),excellentPrice:w.excellentPrice,maxPacks:w.maxPacks,minDiscountPct:w.minDiscountPct,referenceFor:p=>comparisonReference(w,a,p,found.prices),referenceCap:limits.length?Math.min(...limits):null};
    }}):{comparisons:[],alerts:[],signals:[],storeFindings:[]};
    const alerted=new Set(comparisons.alerts.map(d=>d.watchId));
    // The price grid a suggestion belongs to: the family's own leaf category, or its followed view.
    const groupOf=new Map(categoryLinks.filter(l=>l.categories.length===1).map(l=>[l.watchId,l.categories[0].groupId]));
    for(const item of items)item.groupId=groupOf.get(item.id)??null;
    const bargains=bargainView({a,at,found,comparisons,reader:taxReader,onList:listOpen(),groupOf});
    const body={bargains,storeFindings:comparisons.storeFindings,subcategoryComparisons:comparisons.comparisons,priceAlerts:comparisons.alerts,categorySignals:comparisons.signals,brandDeals,stockReports,steady:steadyPrices(a,found,at).filter(d=>!alerted.has(d.watchId)),list:listView(today,found.prices,a),odaDraft:draft,monitoring:s.settings.monitoringEnabled===true,today,deals:main,smallDeals:small,belowTrip:found.belowTrip.map(d=>({...pick(d),alsoAt:[]})),covered:found.covered.map(pick),held:found.held,items,purchases:s.purchases.slice().reverse().slice(0,30).map(({previousStock,...p})=>p),saved:{year:sum(s.purchases.filter(p=>p.at.slice(0,4)===year)),all:sum(s.purchases)},stores,storesCheckedToday:stores.filter(x=>x.status==='ok'&&x.checkedAt&&shoppingDay(new Date(x.checkedAt))===today).length,analysis:{orderCount:a.orderCount,from:a.from,to:a.to,orderTotal:a.orderTotal,categories:a.categories,top:a.products.slice(0,15).map(p=>({name:p.name,spent:p.spent,orders:p.orders}))},nutrition:{spendPct:n.coverage.spendPct}};
    const top=bargains.top;
    return {...body,rev:hash(JSON.stringify(body)),summary:{...summaryOf(main,[...body.priceAlerts,...body.steady]),bargainCount:bargains.rows.filter(r=>r.reviewed).length,checkCount:bargains.rows.filter(r=>!r.reviewed).length,bargainSaving:bargains.total,topBargain:top?{watchId:top.watchId,familyName:top.familyName,storeName:top.storeName,unitPrice:top.unitPrice,unit:top.unit,discountPct:top.discountPct,reviewed:top.reviewed,saving:top.saving}:null,storeFindingCount:body.storeFindings.length,priceAlert:body.priceAlerts[0]??null,categorySignal:body.categorySignals[0]??null}};
  }
  function offerSource(id){const o=s.offers[id];if(!o)throw Error('Tilbudet finnes ikke lenger.');return {sourceUrl:o.sourceUrl,evidence:o.evidence};}
  function familySummary(...args){return inReadContext(()=>familySummaryInContext(...args));}
  function familySummaryInContext(){const f=familyView();return {rev:f.rev,...f.summary};}
  function pantry(input) {
    const w=s.watches[input.watchId];if(!w)throw Error('Ukjent vare.');
    let amount,packs=null;
    if(Array.isArray(input.packs)){
      if(!input.packs.length||input.packs.length>10)throw Error('Ugyldig pakkeliste.');
      packs={};amount=0;
      for(const p of input.packs){const size=positive(p.amount,'pakningsstørrelse'),count=Number(p.count);if(!Number.isInteger(count)||count<0||count>9999)throw Error('Ugyldig antall pakker.');if(count){packs[String(size)]=count;amount+=size*count;}}
      amount=round(amount);
    }
    else if(input.amount===null)amount=null;
    else if(input.months!=null){const rate=rateOf(needOf(w,analysis())),months=positive(input.months,'antall måneder',true);if(months>36)throw Error('Ugyldig antall måneder.');if(rate===null&&months>0)throw Error('Forbruket er ukjent. Oppgi mengden i stedet.');amount=months?round(months*rate):0;}
    else amount=positive(input.amount,'beholdning',true);
    return update(()=>{w.stockAmount=amount;w.stockCheckedAt=amount===null?null:now().toISOString();w.stockPacks=packs;delete w.stockEvidence;return {saved:true,item:itemView(w,analysis(),now().getTime(),catalogPackMap())};});
  }
  function item(input) {
    const w=input.id===undefined?null:s.watches[input.id];if(input.id!==undefined&&!w)throw Error('Ukjent vare.');
    const has=key=>input[key]!==undefined,next={...(w??{productKeys:[],maxPacks:100,storage:'pantry',unit:'stk'})};
    for(const key of ['name','unit','storage','enabled','shelfLifeMonths'])if(has(key))next[key]=input[key];
    if(has('annualAmount')){next.purchaseAmount=null;next.monthlyUsage=input.annualAmount===null?null:positive(input.annualAmount,'årsbehov')/12;}
    if(has('targetPrice')||has('excellentPrice')){if(has('targetPrice'))next.targetPrice=input.targetPrice;if(has('excellentPrice'))next.excellentPrice=input.excellentPrice;next.manualLimits=next.targetPrice!=null;}
    return watch(next);
  }
  // A family choice about one suggested buy. It hides a suggestion only; it
  // never changes a product review, a price or another family's options.
  // The library's "Ikke for oss": one physical product, by every chain's key,
  // name and barcode, chosen away for the families that follow its category.
  function unwantedAction(input) {
    const watchIds=[...new Set(Array.isArray(input?.watchIds)?input.watchIds:[])].filter(id=>typeof id==='string'&&Object.hasOwn(s.watches,id));
    if(!watchIds.length||watchIds.length>10)throw Error('Velg en varefamilie dere følger.');
    if(input.action==='remove'){
      const id=String(input.id??'');if(!id||id.length>400)throw Error('Ugyldig valg.');
      return update(()=>{let removed=0;for(const w of watchIds)if(s.familyUnwanted[w]?.[id]){delete s.familyUnwanted[w][id];removed++;}unwantedCache=null;return {saved:true,removed};});
    }
    if(input.action!=='add')throw Error('Ugyldig valg.');
    const strings=(list,max,len)=>[...new Set((Array.isArray(list)?list:[]).filter(x=>typeof x==='string'&&x.trim()&&x.length<=len))].slice(0,max);
    const keys=strings(input.keys,50,300),names=strings(input.names,20,300).map(normalName),ean=plainEan(input.ean)||null,label=String(input.label??names[0]??'').trim().slice(0,200);
    if(!keys.length&&!names.length&&!ean||!label)throw Error('Mangler varen som skal velges bort.');
    const id=ean?'ean:'+ean:keys.length?'key:'+keys[0]:'name:'+names[0];
    return update(()=>{
      for(const w of watchIds){s.familyUnwanted[w]??={};s.familyUnwanted[w][id]={id,label,brand:typeof input.brand==='string'?input.brand.slice(0,100):null,keys,names:[...new Set(names)],ean,source:'library',at:now().toISOString()};}
      unwantedCache=null;return {saved:true,id};
    });
  }
  // "Følg" on a native Sesum category in Varer: the household's own choice to
  // follow that shelf. It creates (or re-enables) a family linked to exactly
  // that leaf category, with an unknown need, so it gets suggestions, prices
  // and stock like any other family. Agents then refine it as usual.
  function followCategory(input) {
    if(!taxonomy)throw Error('Kategorier kan bare følges når Sesum er kategorikilden.');
    const groupId=String(input?.groupId??''),categoryId=groupId.startsWith('sesum-category:')?groupId.slice(15):'';
    if(!/^[1-9]\d{0,15}$/.test(categoryId)||!taxonomy.isLeaf(categoryId))throw Error('Velg en konkret underkategori.');
    const linked=()=>taxonomy.watchLinks(sesumFamilies()).filter(l=>l.categories.some(c=>c.groupId===groupId)).map(l=>l.watchId);
    const id='category-'+categoryId,existing=s.watches[id];
    if(input.action==='unfollow'){
      if(!existing?.followedCategory)throw Error('Denne familien ble ikke laget fra Varer. Endre den under familiens innstillinger.');
      update(()=>{existing.enabled=false;});
      return {saved:true,following:false};
    }
    if(input.action!=='follow')throw Error('Ugyldig valg.');
    if(!existing&&linked().length)return {saved:false,following:true,watchIds:linked()};
    const category=taxonomy.definition(categoryId),reader=taxonomy.reader();
    const counts=new Map();for(const row of reader?.members?.(groupId)??[]){const u=row.product?.unit;if(['kg','l','stk'].includes(u))counts.set(u,(counts.get(u)??0)+1);}
    const path=[];for(let c=category;c;c=c.parentId?taxonomy.definition(c.parentId):null)path.unshift(c.name);
    const text=path.join(' ').toLocaleLowerCase('nb-NO');
    // A shelf not read yet has no products to count; liquids are guessed per litre.
    const unit=[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]??(counts.size?null:/olje|melk|juice|saft|drikke|brus|vann|sjampo|såpe|vaskemiddel|eddik|saus/.test(text)?'l':'kg');
    if(!unit)throw Error('Kategorien har ingen felles enhet å sammenligne i.');
    // A first guess the family can change: frozen and canned shelves first, then fresh ones.
    const storage=/frys|frossen|frosne/.test(text)?'frozen':/hermetisk|hermetikk|tørr|boks|glass|krydder|bakevarer|hus & hjem|personlige/.test(text)?'pantry':/meieri|\bost|kjøtt|fisk|pålegg|kjøl|\begg|fersk|frukt|grønt|yoghurt|melk/.test(text)?'chilled':'pantry';
    if(!existing)watch({id,name:category.name,unit,storage,maxPacks:100});
    update(()=>{s.watches[id].enabled=true;s.watches[id].followedCategory={groupId,categoryId,path,at:now().toISOString()};});
    if(!linked().includes(id)){
      const family=sesumFamilies(id)[0];
      taxonomy.linkWatch({familyId:id,requirementsFingerprint:family.requirementsFingerprint,categories:[{id:categoryId,fingerprint:category.fingerprint}],reviewed:true,evidence:`Familien valgte å følge kategorien «${path.join(' › ')}» fra Varer.`});
    }
    return {saved:true,following:true,watchIds:[id]};
  }
  // What the family chose away, flattened for the library cards to leave out.
  function awayOf(watchId) {
    const list=Object.values(s.familyUnwanted[watchId]??{});
    return list.length?{keys:[...new Set(list.flatMap(e=>e.keys??[]))],names:[...new Set(list.flatMap(e=>e.names??[]).map(normalName))],eans:[...new Set(list.map(e=>plainEan(e.ean)).filter(Boolean))]}:null;
  }
  function unwantedFor(watchIds) {
    return watchIds.flatMap(watchId=>Object.values(s.familyUnwanted[watchId]??{}).map(e=>({...e,watchId}))).sort((a,b)=>a.label.localeCompare(b.label,'nb'));
  }
  // Families the household follows that a library family or category feeds.
  function explorerFollowers(id) {
    if(id.startsWith('followed:')){const w=s.watches[id.slice(9)];return w?[{watchId:w.id,name:w.name}]:[];}
    if(taxonomy)return taxonomy.watchLinks(sesumFamilies()).filter(f=>f.categories.some(c=>c.groupId===id)).map(f=>({watchId:f.watchId,name:f.name}));
    const reader=libReader();
    return reader?Object.values(s.watches).filter(w=>w.enabled!==false&&linkStates(w,reader).some(l=>l.state==='ok'&&l.groupId===id)).map(w=>({watchId:w.id,name:w.name})):[];
  }
  // The family's own reviewed products with current prices, chosen away or not,
  // so the library can offer "Ikke for oss" on them too.
  function ownVariants(watchIds) {
    const seen=new Set(),rows=[];
    for(const p of currentPrices().quotes){
      if(!watchIds.includes(p.watchId)||p.kind!=='catalog'||!(p.unitPrice>0))continue;
      const key=catalogKey(p);if(seen.has(key))continue;seen.add(key);
      rows.push({key,name:p.name,brand:p.brand??null,ean:p.ean??null,store:p.storeName??null,unitPrice:round(p.unitPrice),unit:p.unit??null,packAmount:p.packAmount??null});
    }
    return rows;
  }
  function bargainAction(input) {
    const keys=input.keys??{};
    // "Passer ikke" is the same household choice as "Ikke for oss" in the library.
    const named=typeof keys.mismatch==='string'&&keys.mismatch.indexOf('|name:')>0?{watchId:keys.mismatch.slice(0,keys.mismatch.indexOf('|name:')),name:keys.mismatch.slice(keys.mismatch.indexOf('|name:')+6)}:null;
    if(input.action==='undo')return update(()=>{for(const key of [keys.mismatch,keys.snooze])if(typeof key==='string')delete s.bargainHides[key];if(named)delete s.familyUnwanted[named.watchId]?.['name:'+named.name];unwantedCache=null;return {saved:true};});
    if(input.action==='mismatch'){
      if(!named||!named.name||named.name.length>300||!s.watches[named.watchId])throw Error('Ugyldig valg.');
      return update(()=>{
        s.familyUnwanted[named.watchId]??={};
        s.familyUnwanted[named.watchId]['name:'+named.name]={id:'name:'+named.name,label:String(input.label??named.name).slice(0,200),brand:null,keys:typeof input.productKey==='string'&&input.productKey.length<=300?[input.productKey]:[],names:[named.name],ean:null,source:'bargain',at:now().toISOString()};
        unwantedCache=null;return {saved:true};
      });
    }
    const kind=input.action==='mismatch'?'mismatch':input.action==='snooze'?'snooze':null;
    const key=kind&&keys[kind];
    if(!kind||typeof key!=='string'||key.length>400||!s.watches[key.split('|')[0]])throw Error('Ugyldig valg.');
    const unitPrice=Number(input.unitPrice);if(kind==='snooze'&&!(unitPrice>0))throw Error('Ugyldig pris.');
    return update(()=>{
      const cutoff=now().getTime()-30*86400000;
      for(const [k,v] of Object.entries(s.bargainHides))if(v.kind==='snooze'&&Date.parse(v.at)<cutoff)delete s.bargainHides[k];
      s.bargainHides[key]={kind,unitPrice:kind==='snooze'?unitPrice:null,at:now().toISOString()};
      return {saved:true};
    });
  }
  function dealAction(input) {
    const o=s.offers[input.offerId];
    if(input.action==='undo'){
      const index=s.purchases.findLastIndex(p=>p.offerId===input.offerId);
      return update(()=>{if(index>=0){const [entry]=s.purchases.splice(index,1),w=s.watches[entry.watchId];if(w){w.stockAmount=entry.previousStock.amount;w.stockCheckedAt=entry.previousStock.checkedAt;w.stockPacks=entry.previousStock.packs??null;}}delete s.dealDecisions[input.offerId];return {saved:true};});
    }
    if(!o)throw Error('Tilbudet finnes ikke lenger.');
    const decision={status:input.action,fingerprint:offerFingerprint(o),validTo:o.validTo,at:now().toISOString()};
    if(input.action==='snooze')return update(()=>{s.dealDecisions[o.id]=decision;return {saved:true};});
    if(input.action!=='bought')throw Error('Ukjent valg.');
    const packs=Number(input.packs);if(!Number.isInteger(packs)||packs<1||packs>1000||(o.maxPacks!==null&&packs>o.maxPacks))throw Error('Ugyldig antall pakker.');
    const a=analysis(),found=deals(a),deal=[...found.opportunities,...found.covered].find(d=>d.id===o.id),w=s.watches[o.watchId];
    if(!w)throw Error('Ukjent vare.');
    const campaignHeld=campaignOfferState(o,found.prices.campaigns),saving=!campaignHeld&&deal&&deal.referenceType!=='target'?round((deal.referencePrice-deal.unitPrice)*packs*o.packAmount):null;
    return update(()=>{
      const previousStock={amount:w.stockAmount,checkedAt:w.stockCheckedAt,packs:w.stockPacks?{...w.stockPacks}:null},stock=estimateStock(w,rateOf(needOf(w,a)),now().getTime());
      if(!stock.known)w.stockPacks={};
      if(w.stockPacks)addCounted(w,o.packAmount,packs);
      w.stockAmount=round((stock.amount??0)+packs*o.packAmount);w.stockCheckedAt=now().toISOString();
      s.dealDecisions[o.id]=decision;
      s.purchases.push({id:randomUUID(),offerId:o.id,watchId:w.id,name:w.name,storeId:o.storeId,packs,packAmount:o.packAmount,unit:o.unit,unitPrice:campaignHeld?null:round(o.price/o.packAmount),referencePrice:deal?.referencePrice??null,total:campaignHeld?null:round(o.price*packs),saving,previousStock,at:now().toISOString()});
      const cutoff=shoppingDay(new Date(now().getTime()-30*86400000));
      for(const [id,entry] of Object.entries(s.dealDecisions))if(entry.validTo<cutoff)delete s.dealDecisions[id];
      return {saved:true,saving};
    });
  }
  const NEAREST='Nærmeste butikk',MOVE_MIN_PCT=15,MOVE_MIN_KR=25;
  const imageRef=url=>url?hash(url):null;
  let imageIndex={at:0,map:new Map()};
  function imageSource(id) {
    if(now().getTime()-imageIndex.at>60000){
      const map=new Map();
      for(const e of catalog.entries())if(e.image)map.set(imageRef(e.image),e.image);
      for(const e of s.shoppingList)if(e.imageUrl)map.set(imageRef(e.imageUrl),e.imageUrl);
      for(const url of libReader()?.imageUrls()??[])map.set(imageRef(url),url);
      imageIndex={at:now().getTime(),map};
    }
    return imageIndex.map.get(id)??null;
  }
  // Quality numbers are shown only between options measured the same way.
  const sharedQuality=rows=>{const counts=new Map();for(const q of rows)if(q)counts.set(q.key,(counts.get(q.key)??0)+1);return [...counts].filter(([,n])=>n>=2).sort((a,b)=>b[1]-a[1])[0]?.[0]??null;};
  function variantsOf(options,keep=null,shared=sharedQuality(options.map(o=>o.quality))) {
    const best=shared?options.filter(o=>o.quality?.key===shared).sort((a,b)=>b.quality.score-a.quality.score)[0]:null;
    const shown=[...new Set([...options.slice(0,6),best,options.find(o=>o.productId===keep),...options.slice(6,8)].filter(Boolean))].slice(0,8).sort((a,b)=>a.unitPrice-b.unitPrice);
    return shown.map(o=>{const named=o.name.match(/maks\s+(\d+)/i);return {productKey:catalogKey(o),productId:o.productId,name:o.name,packAmount:o.packAmount,packPrice:o.currentPrice,unitPrice:round(o.unitPrice),maxAtOda:s.odaLimits[o.productId]?.max??(named?Number(named[1]):null),image:imageRef(o.image),library:o.origin==='library',pills:o.pills??null,quality:shared&&o.quality?.key===shared?{score:o.quality.score,label:o.quality.label}:null};});
  }
  // The library family a product belongs to. A declined watch has none, and a
  // linked watch has exactly its reviewed links. Until a watch is decided, the
  // family is shown for comparison only and never becomes a price reference.
  function familyMembers(w,base,prices) {
    const reader=prices.reader;if(!reader||w?.family?.kind==='own')return [];
    if(w?.variants?.length)return [...linkedMembers(w,reader,{allChains:true,excludedSet:prices[priceContextExclusions]?.(w)??null}).values()];
    if(!base)return [];
    const seen=new Map(),excluded=w?(prices[priceContextExclusions]?.(w)??sesumScopedExclusions(w,reader)):new Set();
    for(const m of reader.groupsOf(catalogKey(base))){
      if(m.s!=='approved'||!m.r||w&&reader.group(m.groupId)?.unit!==w.unit)continue;
      for(const row of reader.members(m.groupId))if(row.status==='approved'&&row.reviewCurrent&&!seen.has(row.productKey)&&!scopedProductHeld(excluded,row.product,row.productKey))seen.set(row.productKey,row);
    }
    return [...seen.values()];
  }
  const cleanStore=name=>name.replace(/\s*[–-]\s*Kassal.*$/,'').replace(/\s*\(nettbutikk\)$/i,'');
  // What the same family costs at other chains, cheapest first. Every chain with
  // a fresh price is shown; only the family's own stores may steer a purchase.
  function variantBlock(w,options,keep,prices,base,currentUnit,{annual=null,excludeStore=null,odaOptions=[]}={}) {
    const reader=prices.reader,rows=new Map(),preferred=odaOptions.length?defaultOda(w,odaOptions):null;
    const identity=x=>{const p=x.store?reader?.product(catalogKey(x)):null;return {brand:x.brand??p?.brand??null,ean:x.ean??p?.ean??null};};
    // A line moved to another store must still be able to come back to Oda.
    for(const o of odaOptions)rows.set('oda|'+o.productId,{...identity(o),storeName:'Oda',own:true,online:false,name:o.name,packAmount:o.packAmount,packPrice:o.currentPrice,unitPrice:round(o.unitPrice),offer:false,offerId:null,maxPacks:null,image:imageRef(o.image),odaProductId:o.productId,productKey:catalogKey(o),pills:o.pills??null,pin:o===preferred,rawQuality:o.quality});
    if(w)for(const q of quotesFor(w,prices)){
      if(q.store==='ODA_NO'||q.chainCode==='ODA_NO')continue;
      const key=q.kind==='offer'?'offer:'+q.offerId:catalogKey(q);
      rows.set(key,{...(q.kind==='offer'?{brand:null,ean:null}:identity(q)),storeName:cleanStore(q.storeName),own:!!q.storeId,online:/nettbutikk/i.test(q.storeName),name:q.name,packAmount:q.packAmount??null,packPrice:q.price??null,unitPrice:round(q.unitPrice),offer:q.kind==='offer',offerId:q.offerId??null,maxPacks:q.maxPacks??null,image:imageRef(q.image??reader?.product(catalogKey(q))?.image),productKey:q.kind==='catalog'?catalogKey(q):null,pills:q.kind==='catalog'?reader?.pills(catalogKey(q))??null:null,rawQuality:q.kind==='catalog'?reader?.quality(catalogKey(q))??null:null});
    }
    const family=familyMembers(w,base,prices);
    for(const m of family){
      const p=m.product,key=m.productKey;
      if(!m.eligible||p.store==='ODA_NO'||rows.has(key)||w&&(prices.excluded.has(w.id+'|'+key)||p.donorProductKey&&prices.excluded.has(w.id+'|'+p.donorProductKey)||nativeHoldsMember(p,m.productKey,w.id,prices.reviewedNative??[])))continue;
      const store=s.settings.stores.find(x=>x.chainCode===p.store);
      rows.set(key,{...identity(p),storeName:store?cleanStore(store.name):chainName(p.store),own:!!store,online:!!store&&/nettbutikk/i.test(store.name),name:p.name,packAmount:p.pack>0?p.pack:null,packPrice:m.price.grossPackPrice??null,unitPrice:round(m.unitPrice),offer:false,offerId:null,maxPacks:null,image:imageRef(p.image),productKey:m.productKey,pills:reader.pills(m.productKey),rawQuality:m.quality});
    }
    const sorted=collapseSameProduct([...rows.values()],s.sameProducts).sort((a,b)=>a.unitPrice-b.unitPrice),perChain=new Set(),cheapest=sorted.filter(x=>!perChain.has(x.storeName)&&perChain.add(x.storeName));
    const head=[...new Set([...cheapest,...sorted.filter(x=>x.pin)])],shown=[...new Set([...head,...sorted])].slice(0,Math.max(12,head.length)).sort((a,b)=>a.unitPrice-b.unitPrice);
    const shared=sharedQuality([...options.map(o=>o.quality),...shown.map(x=>x.rawQuality)]);
    const others=shown.map(({rawQuality,pin,...row})=>({...row,quality:shared&&rawQuality?.key===shared?{score:rawQuality.score,label:rawQuality.label}:null}));
    // One line per chain that truly beats this price. Savings use a physical
    // store when one is cheaper, since web prices still lack freight.
    const seenChains=new Set(),cheaper=currentUnit>0?others.filter(x=>x.unitPrice<currentUnit*.99&&x.storeName!==excludeStore&&!seenChains.has(x.storeName)&&seenChains.add(x.storeName)):[];
    // The cheapest store brand must not hide a real drop on the brand actually bought.
    const baseBrand=normalized(base?.brand??(base?.store?reader?.product(`kassal:${base.store}:${base.id}`)?.brand:null)??'');
    const baseName=base?.name??(base?.store?reader?.product(`kassal:${base.store}:${base.id}`)?.name:null)??'';
    const sameBrand=x=>!!baseBrand&&(x.brand?normalized(x.brand)===baseBrand:` ${normalized(x.name)} `.includes(` ${baseBrand} `))&&sameProductLine(baseName,x.name,baseBrand);
    const brandDrop=currentUnit>0?others.find(x=>x.unitPrice<=currentUnit*.9&&sameBrand(x)&&x.own&&!x.online&&!x.odaProductId&&x.storeName!==excludeStore)??null:null;
    if(brandDrop){brandDrop.sameBrand=true;brandDrop.dropPct=Math.round((1-brandDrop.unitPrice/currentUnit)*100);brandDrop.annualSaving=annual>0?round((currentUnit-brandDrop.unitPrice)*annual):null;}
    const places=(brandDrop?[brandDrop,...cheaper.filter(x=>x!==brandDrop&&x.storeName!==brandDrop.storeName)]:cheaper).slice(0,3);
    const byPrice=[...places].sort((a,b)=>a.unitPrice-b.unitPrice),basis=byPrice.find(x=>!x.online)??byPrice[0]??null,perUnit=basis?currentUnit-basis.unitPrice:0;
    const savings=basis?{perUnit,annual:annual>0?round(perUnit*annual):null,storeName:basis.storeName,online:basis.online}:null;
    return {odaReturn:preferred?{productId:preferred.productId,name:preferred.name,unitPrice:round(preferred.unitPrice)}:null,variants:variantsOf(options,keep,shared),others,places,savings,familyUnit:w?.unit??(family[0]?reader.group(family[0].groupId)?.unit??null:null)};
  }
  // A linked group may hold cheaper brands. They are offered, never swapped in.
  const defaultOda=(w,options)=>s.odaChoices[w.id]!=null?options.find(x=>x.productId===s.odaChoices[w.id])??null:options.find(x=>x.origin!=='library')??options[0];
  function localBest(w,amount,found,at) {
    const normal=w.priceGuide?.referencePrice??null;
    if(!normal)return null;
    const candidates=quotesFor(w,found.prices).filter(p=>p.store!=='ODA_NO'&&p.chainCode&&!/nettbutikk/i.test(p.storeName));
    const best=candidates.sort((x,y)=>x.unitPrice-y.unitPrice)[0];
    if(!best)return null;
    const reference=comparisonReference(w,analysis(),best,found.prices)??normal;
    const diffPct=(reference-best.unitPrice)/reference*100,saving=(reference-best.unitPrice)*amount;
    return diffPct>=MOVE_MIN_PCT&&saving>=MOVE_MIN_KR?{storeName:best.storeName,unitPrice:round(best.unitPrice),diffPct:Math.round(diffPct),saving:round(saving)}:null;
  }
  function watchImage(watchId,storeName,byWatch) {
    const list=byWatch.get(watchId);
    if(!list)return null;
    const code=storeName==='Oda'?'ODA_NO':s.settings.stores.find(x=>storeName&&x.name.startsWith(storeName))?.chainCode;
    return imageRef((list.find(e=>e.store===code)??list[0]).image);
  }
  function odaProducts(prices=currentPrices()) {
    const byWatch=new Map();
    for(const e of prices.quotes){const id=e.kind==='catalog'&&e.store==='ODA_NO'&&e.packAmount?odaProductIdFromUrl(e.productSourceUrl):null;if(id){const list=byWatch.get(e.watchId)??[];list.push({...e,currentPrice:e.price,productId:id,quality:prices.reader?.quality(`kassal:ODA_NO:${e.id}`)??null,pills:prices.reader?.pills(`kassal:ODA_NO:${e.id}`)??null});byWatch.set(e.watchId,list);}}
    for(const list of byWatch.values())list.sort((x,y)=>x.unitPrice-y.unitPrice);
    // Undecided watches can still choose among their family's Oda products. These
    // rows stay out of the quotes, so they never move a price reference.
    if(prices.reader)for(const w of Object.values(s.watches)){
      const list=byWatch.get(w.id);if(!list?.length||w.enabled===false||w.variants?.length||w.family?.kind==='own')continue;
      for(const m of familyMembers(w,list.find(x=>x.productId===s.odaChoices[w.id])??list[0],prices)){
        const p=m.product,oda=p.store==='ODA_NO'?odaProductIdFromUrl(p.sourceUrl):null;
        if(!oda||!m.eligible||!(p.pack>0)||prices.excluded.has(w.id+'|'+m.productKey)||nativeHoldsMember(p,m.productKey,w.id,prices.reviewedNative??[])||list.some(x=>x.productId===Number(oda)))continue;
        list.push({watchId:w.id,store:p.store,id:p.id,productKey:m.productKey,name:p.name,sourceUrl:p.sourceUrl,unit:w.unit,packAmount:p.pack,price:m.price.grossPackPrice??m.unitPrice*p.pack,currentPrice:m.price.grossPackPrice??m.unitPrice*p.pack,unitPrice:m.unitPrice,productId:Number(oda),quality:m.quality,pills:prices.reader.pills(m.productKey),origin:'library',kind:'catalog',image:p.image??null});
      }
      list.sort((x,y)=>x.unitPrice-y.unitPrice);
    }
    return byWatch;
  }
  // Another place only wins when the difference is worth acting on.
  function offersElsewhere(w,found,at) {
    return quotesFor(w,found.prices).filter(p=>p.store!=='ODA_NO').map(p=>({...p,offerId:p.offerId??null,online:/nettbutikk/i.test(p.storeName),minSavings:s.settings.stores.find(x=>x.id===p.storeId)?.minSavings??0}));
  }
  function betterThanOda(w,odaUnit,amount,found,at) {
    const best=offersElsewhere(w,found,at)[0];
    if(!best)return null;
    const diffPct=(odaUnit-best.unitPrice)/odaUnit*100,saving=(odaUnit-best.unitPrice)*amount;
    if(diffPct<MOVE_MIN_PCT||saving<Math.max(MOVE_MIN_KR,best.online?best.minSavings:0))return null;
    return {storeName:best.storeName,unitPrice:round(best.unitPrice),offerId:best.offerId,packAmount:best.packAmount??null,maxPacks:best.maxPacks??null,diffPct:Math.round(diffPct),saving:round(saving)};
  }
  function placeEntry(entry,w,odaOption,amount,found,at) {
    const better=betterThanOda(w,odaOption.unitPrice,amount,found,at);
    if(better){entry.storeName=better.storeName;entry.unitPrice=better.unitPrice;entry.saving=better.saving;entry.reason=better.diffPct+' % billigere enn Oda';entry.routing=null;return better;}
    entry.storeName='Oda';entry.odaProductId=odaOption.productId;entry.detail=odaOption.name;entry.unitPrice=round(odaOption.unitPrice);entry.reason='Oda er omtrent like billig';entry.routing=null;return null;
  }
  function recordOdaLimit(result) {
    const name=(result.line?.product?.name??'').toLocaleLowerCase('nb-NO');
    const match=(result.validationMessages??[]).map(text=>({text,found:text.match(/maks\s+(\d+)\s*stk\s+(.+?)\s+per\s+person/i)})).find(x=>x.found&&name.includes(x.found[2].toLocaleLowerCase('nb-NO')));
    if(!match&&s.odaLimits[result.productId])return structuredClone(s.odaLimits[result.productId]);
    return update(()=>s.odaLimits[result.productId]={max:match?Number(match.found[1]):null,message:match?.text??null,checkedAt:now().toISOString()});
  }
  // A cart line outside every watch can still sit in a reviewed library group.
  function libraryAlternative(productId,reader) {
    const key=reader?.byOdaId(productId);if(!key)return null;
    let found=null;
    for(const m of reader.groupsOf(key)){
      if(m.s!=='approved'||!m.r)continue;
      const rows=reader.members(m.groupId),own=rows.find(x=>x.productKey===key);if(!own?.eligible)continue;
      const cheaper=rows.filter(x=>x.status==='approved'&&x.eligible&&x.product.store==='ODA_NO'&&x.product.pack>0&&x.product.sourceUrl?.match(/\/products\/\d+-/)&&x.unitPrice<own.unitPrice*.95).sort((x,y)=>x.unitPrice-y.unitPrice)[0];
      if(!cheaper||found&&found.unitPrice<=cheaper.unitPrice)continue;
      const group=reader.group(m.groupId),shared=own.quality&&cheaper.quality&&own.quality.key===cheaper.quality.key;
      found={productId:Number(cheaper.product.sourceUrl.match(/\/products\/(\d+)-/)[1]),name:cheaper.product.name,unit:group.unit,unitPrice:round(cheaper.unitPrice),ownUnitPrice:round(own.unitPrice),packAmount:cheaper.product.pack,linePackAmount:own.product.pack,packPrice:cheaper.price.grossPackPrice,diffPct:Math.round((own.unitPrice-cheaper.unitPrice)/own.unitPrice*100),groupName:group.name,quality:shared?{label:own.quality.label,own:own.quality.score,other:cheaper.quality.score}:null};
    }
    return found;
  }
  function cartReview(...args){return inReadContext(()=>cartReviewInContext(...args));}
  function cartReviewInContext(cart) {
    const lines=[],at=now().getTime(),a=analysis(),found=deals(a),products=odaProducts(found.prices),byProduct=new Map(),reader=found.prices.reader;
    for(const [watchId,list] of products)for(const p of list)if(!byProduct.has(p.productId))byProduct.set(p.productId,{watchId,product:p});
    const walk=value=>{if(!value||typeof value!=='object')return;if(value.product&&typeof value.quantity==='number'){lines.push(value);return;}for(const child of Object.values(value))if(child&&typeof child==='object')walk(child);};
    walk(cart.groups);
    const messages=cart.validation_messages??cart.validationMessages??[],category=taxonomy?.reader();
    const open=listOpen();
    const amounts=cartAmounts(cart,lines);
    return {url:cart.url??null,total:cart.total_gross_amount??cart.totalGrossAmount??null,messages,lines:lines.map((line,index)=>{
      const hit=byProduct.get(line.product.id),w=hit&&s.watches[hit.watchId],limit=s.odaLimits[line.product.id]?.max??null;
      const lower=line.product.name.toLocaleLowerCase('nb-NO'),message=messages.find(text=>{const m=text.match(/maks\s+\d+\s*stk\s+(.+?)\s+per\s+person/i);return m&&lower.includes(m[1].toLocaleLowerCase('nb-NO'));})??null;
      const over=limit!=null&&line.quantity>limit?'Oda tillater maks '+limit+'.':null;
      const {total,estimated}=amounts[index];
      const productKey=hit?catalogKey(hit.product):reader?.byOdaId(line.product.id)??null;
      const outside=!hit&&productKey?reader.product(productKey):null;
      const packAmount=hit?.product.packAmount??outside?.pack??null,unit=w?.unit??outside?.unit??null;
      const lineUnit=total!==null&&packAmount>0&&line.quantity>0?total/(line.quantity*packAmount):null;
      const cheapestVariant=hit?products.get(hit.watchId)[0]:null;
      const cheaperVariant=cheapestVariant&&cheapestVariant.productId!==line.product.id&&cheapestVariant.unitPrice<lineUnit?{productId:cheapestVariant.productId,name:cheapestVariant.name,unitPrice:round(cheapestVariant.unitPrice),packPrice:cheapestVariant.currentPrice,packAmount:cheapestVariant.packAmount,diffPct:Math.round((lineUnit-cheapestVariant.unitPrice)/lineUnit*100)}:null;
      const quotes=w?quotesFor(w,found.prices):[],knownLow=quotes[0],cheapestKnown=knownLow&&knownLow.unitPrice<(cheaperVariant?.unitPrice??lineUnit)?{storeName:knownLow.storeName,unitPrice:round(knownLow.unitPrice)}:null;
      const block=hit?variantBlock(w,products.get(hit.watchId),line.product.id,found.prices,hit.product,lineUnit,{annual:needOf(w,a).amount}):variantBlock(null,[],null,found.prices,outside?{...outside,productKey}:null,lineUnit);
      const otherQuotes=quotes.filter(q=>q.chainCode!=='ODA_NO').map(q=>({...q,productKey:q.kind==='offer'?null:catalogKey(q)}));
      if(outside&&unit)for(const m of familyMembers(null,{...outside,productKey},found.prices)){
        const p=m.product,store=s.settings.stores.find(x=>x.chainCode===p.store);
        if(!store||!m.eligible||p.store==='ODA_NO'||p.unit!==unit||reader.group(m.groupId)?.unit!==unit)continue;
        otherQuotes.push({...p,storeId:store.id,productKey:m.productKey,price:m.price.grossPackPrice,packAmount:p.pack,lastChecked:m.price.receiptAt,unconfirmed:true});
      }
      const {compared,options}=cartOptions({line,unit,packAmount,total,watch:w,reader,category,stores:s.settings.stores,variablePack,
        quality:productKey?reader?.quality(productKey):null,
        quotes:otherQuotes,
        excluded:(p,k)=>w&&(found.prices.excluded.has(w.id+'|'+k)||scopedProductHeld(found.prices[priceContextExclusions](w),p,k)||
          nativeHoldsMember(p,k,w.id,found.prices.reviewedNative)||unwantedMatch(w.id)?.({key:k,name:p.name,ean:p.ean}))});
      const alternatives=options.filter(o=>!w||!hiddenBargain(s.bargainHides,{watchId:w.id,storeKey:o.storeId,productKey:o.productKey,offerId:o.offerId,productName:o.name,unitPrice:round(o.packPrice/o.packAmount)},at));
      const best=alternatives.find(o=>o.reviewed&&o.saving>=MOVE_MIN_KR&&100*o.saving/total>=MOVE_MIN_PCT);
      const better=best?{...best,unitPrice:round(best.packPrice/best.packAmount),diffPct:Math.round(100*best.saving/total)}:null;
      const onList=open.find(e=>e.cartSourceId===line.product.id)?.storeName??null;
      return {...block,productKey,pills:hit?hit.product.pills??null:outside?reader.pills(productKey):null,libraryAlternative:hit?null:libraryAlternative(line.product.id,reader),
        unitPrice:lineUnit===null?null:round(lineUnit),cheaperVariant,cheapestKnown,productId:line.product.id,name:line.product.name,quantity:line.quantity,total,estimated,
        limit:message??over,elsewhere:better,watchId:hit?.watchId??null,unit,packAmount,image:imageRef(hit?.product.image??outside?.image),alternatives,compared,onList};
    })};
  }
  function saveCartPicks(cart,ids) {
    if(!Array.isArray(ids)||!ids.length||ids.length>500)throw Error('Velg varer først.');
    const review=cartReview(cart),seen=new Set(),offers=new Set();
    const additions=ids.map(id=>{
      const line=review.lines.find(l=>l.alternatives.some(o=>o.id===id));
      if(!line||line.onList||seen.has(line.productId))throw Error('Kurven eller listen har endret seg. Oppdater og velg på nytt.');
      const o=line.alternatives.find(o=>o.id===id);
      if(offers.has(o.offerId)||listOpen().some(e=>o.offerId?e.offerId===o.offerId:e.productKey===o.productKey&&e.storeName===o.storeName))
        throw Error(o.name+' er allerede valgt. Sjekk antallet på listen.');
      seen.add(line.productId);
      if(o.offerId)offers.add(o.offerId);
      return {id:randomUUID(),cartSourceId:line.productId,need:'later',routing:null,routeAttempts:0,odaProductId:null,addedAt:now().toISOString(),checkedAt:null,
        offerId:o.offerId,watchId:o.reviewed?line.watchId:null,name:o.name,detail:'I Oda-kurven: '+line.name,storeId:o.storeId,storeName:o.storeName,
        productKey:o.productKey,productUrl:httpsUrl(o.sourceUrl),packs:o.packs,packAmount:o.packAmount,unit:o.unit,unitPrice:round(o.packPrice/o.packAmount),
        saving:o.reviewed&&o.saving>0?o.saving:null,reason:[!o.reviewed?'Sjekk variant':o.saving>0?'Billigere enn Oda':'Høyere råvarescore',...o.terms].join(' · ')};
    });
    return update(()=>{s.shoppingList.push(...additions);return {added:additions.length};});
  }
  const listOpen=()=>s.shoppingList.filter(x=>!x.checkedAt);
  function listView(today,priceContext=currentPrices(),a=analysis()) {
    const byWatch=new Map();for(const e of catalog.entries())if(e.status==='approved'&&e.image){const list=byWatch.get(e.watchId)??[];list.push(e);byWatch.set(e.watchId,list);}
    const products=odaProducts(priceContext);
    const decorate=({undoStock,boughtOffer,imageUrl,...entry})=>{const o=entry.offerId?s.offers[entry.offerId]:null,w=s.watches[entry.watchId],best=w?quotesFor(w,priceContext)[0]:null;
      const campaignHeld=!entry.checkedAt&&o?campaignOfferState(o,priceContext.campaigns):null;
      if(campaignHeld)return {...entry,unitPrice:null,saving:null,cheaper:null,offerHeldReason:campaignHeld,variants:[],others:[],places:[],savings:null,odaReturn:null,image:entry.watchId?watchImage(entry.watchId,entry.storeName,byWatch):null,sourceUrl:o.sourceUrl,validTo:null,expired:false};
      const cheaper=!entry.checkedAt&&best&&entry.unitPrice>best.unitPrice?{storeName:best.storeName,unitPrice:round(best.unitPrice),sourceUrl:best.sourceUrl}:null;
      const reference=!entry.checkedAt&&w&&o?comparisonReference(w,a,{kind:'offer',offerId:o.id,chainCode:s.settings.stores.find(x=>x.id===o.storeId)?.chainCode,unitPrice:o.price/o.packAmount},priceContext):null;
      const saving=!entry.checkedAt&&o?reference===null?null:round(Math.max(0,reference-o.price/o.packAmount)*entry.packs*o.packAmount):entry.saving;
      const productKey=entry.productKey??(entry.odaProductId?priceContext.reader?.byOdaId(entry.odaProductId)??null:null);
      return {...entry,productKey,family:lineFamily(entry,priceContext.reader),pills:productKey?priceContext.reader?.pills(productKey)??null:null,saving,cheaper,image:imageUrl?imageRef(imageUrl):entry.watchId?watchImage(entry.watchId,entry.storeName,byWatch):null,...(()=>{const options=products.get(entry.watchId)??[],oda=entry.storeName==='Oda';return !entry.checkedAt&&w&&(oda?entry.unitPrice:true)?variantBlock(w,oda?options:[],entry.odaProductId,priceContext,options.find(x=>x.productId===entry.odaProductId)??options[0]??null,entry.unitPrice,{annual:needOf(w,a).amount,excludeStore:oda?null:entry.storeName,odaOptions:oda||entry.need==='now'?[]:options}):{variants:[],others:[],places:[],savings:null,odaReturn:null};})(),expired:!!o&&o.validTo<today,sourceUrl:o?.sourceUrl??entry.productUrl??httpsUrl(productKey?priceContext.reader?.product(productKey)?.sourceUrl:null),validTo:o?.validTo??null};};
    return {open:listOpen().map(decorate),done:s.shoppingList.filter(x=>x.checkedAt).sort((x,y)=>y.checkedAt.localeCompare(x.checkedAt)).slice(0,20).map(decorate)};
  }
  const lineProduct=(entry,reader)=>entry.productKey??(entry.odaProductId?reader.byOdaId(entry.odaProductId)??null:null);
  const approvedGroup=(key,reader)=>key?reader.groupsOf(key).find(m=>m.s==='approved'&&m.r)?.groupId??null:null;
  function lineFamily(entry,reader) {
    if(!reader||entry.watchId)return null;
    const decision=s.listFamilies[normalized(entry.name)];
    const groupId=decision?.status==='linked'&&reader.group(decision.groupId)?decision.groupId:approvedGroup(lineProduct(entry,reader),reader);
    if(!groupId)return null;
    const group=reader.group(groupId),rows=reader.members(groupId).filter(m=>m.status==='approved'&&m.reviewCurrent&&m.eligible).sort((a,b)=>a.unitPrice-b.unitPrice);
    return {groupId,name:group.name,unit:group.unit,total:rows.length,rows:rows.slice(0,8).map(m=>({name:m.product.name,storeName:chainName(m.product.store),unitPrice:round(m.unitPrice),productKey:m.productKey}))};
  }
  // Every line on a list should end up in a reviewed family. A watch's own link
  // decision, an approved product or an explicit reviewed decision settles it.
  function listLineSettled(entry,reader) {
    const w=entry.watchId?s.watches[entry.watchId]:null;
    if(w)return true; // A followed family has its own build task.
    if(approvedGroup(lineProduct(entry,reader),reader))return true;
    const decision=s.listFamilies[normalized(entry.name)];
    return decision?.status==='none'||decision?.status==='linked'&&!!reader.group(decision.groupId);
  }
  function listFamilyWork() {
    const reader=libReader();if(!reader)return [];
    const found=new Map();
    for(const entry of s.shoppingList){
      if(['pending','choose'].includes(entry.routing)||listLineSettled(entry,reader))continue;
      const key=normalized(entry.name);if(!key)continue;
      const item=found.get(key)??{do:'shopping-list-family',key,name:entry.name,detail:entry.detail??null,storeName:entry.storeName??null,lineIds:[],fingerprint:hash('list-family:'+key)};
      item.lineIds.push(entry.id);found.set(key,item);
    }
    return [...found.values()];
  }
  function listFamily(input) {
    const reader=libReader();if(!reader)throw Error('Produktbiblioteket er ikke tilgjengelig.');
    const key=normalized(input.key);
    if(!listFamilyWork().some(x=>x.key===key))throw Error('Linjen venter ikke på en varefamilie.');
    if(!['linked','none'].includes(input.status))throw Error('Status må være linked eller none.');
    const evidence=required(input.evidence,'Vurderingsbelegg').slice(0,2000),reviewed=input.candidatesReviewed,queries=input.queries;
    if(!Number.isInteger(reviewed)||reviewed<0||reviewed>5000)throw Error('Oppgi hvor mange kandidater som er vurdert.');
    if(!Array.isArray(queries)||!queries.length||queries.length>30||queries.some(x=>typeof x!=='string'||!x.trim()))throw Error('Oppgi søkene som ble brukt.');
    let entry={name:s.shoppingList.find(x=>normalized(x.name)===key).name,status:input.status,evidence,candidatesReviewed:reviewed,queries:queries.map(x=>x.slice(0,120)),at:now().toISOString()};
    if(input.status==='linked'){
      const g=reader.group(input.groupId);if(!g)throw Error('Ukjent bibliotekgruppe. Vent til biblioteket er bygget på nytt.');
      if(input.groupFingerprint!==g.fingerprint)throw Error('Bibliotekgruppen er endret. Vurder gjeldende fingeravtrykk.');
      const approved=reader.members(input.groupId).filter(m=>m.status==='approved'&&m.reviewCurrent);
      if(!approved.length)throw Error('Varefamilien har ingen godkjente varer med prisdata innenfor grensen.');
      if(reviewed<approved.length)throw Error('Antall vurderte kandidater er lavere enn antall godkjente varer.');
      if(input.productKey&&!approved.some(m=>m.productKey===input.productKey))throw Error('Valgt vare er ikke godkjent i varefamilien.');
      entry={...entry,groupId:input.groupId,groupFingerprint:g.fingerprint,groupName:g.name};
    }
    return update(()=>{s.listFamilies[key]=entry;if(input.status==='linked'&&input.productKey)for(const line of s.shoppingList)if(normalized(line.name)===key&&!line.watchId&&!line.productKey)line.productKey=input.productKey;return entry;});
  }
  function listAdd(input) {
    const base={need:input.need==='now'?'now':'later',routing:null,routeAttempts:0,reason:null,odaProductId:null,id:randomUUID(),addedAt:now().toISOString(),checkedAt:null,offerId:null,watchId:null,detail:null,storeId:null,storeName:null,packs:null,packAmount:null,unit:null,unitPrice:null,saving:null};
    if(input.offerId!=null){
      const o=s.offers[input.offerId];if(!o)throw Error('Tilbudet finnes ikke lenger.');
      if(campaignOfferState(o))throw Error('Tilbudsvilkårene må sjekkes på nytt før tilbudet kan legges til.');
      const packs=Number(input.packs);if(!Number.isInteger(packs)||packs<1||packs>1000||(o.maxPacks!==null&&packs>o.maxPacks))throw Error('Ugyldig antall pakker.');
      const w=s.watches[o.watchId],store=s.settings.stores.find(x=>x.id===o.storeId),found=deals(),deal=[...found.opportunities,...found.belowTrip,...found.covered].find(d=>d.id===o.id);
      const saving=deal&&deal.referenceType!=='target'?round((deal.referencePrice-deal.unitPrice)*packs*o.packAmount):null;
      const existing=listOpen().find(x=>x.offerId===o.id);
      if(existing){existing.packs=packs;existing.saving=saving;return existing;}
      const entry={...base,offerId:o.id,watchId:o.watchId,name:w?.name??o.name,detail:o.name,storeId:o.storeId,storeName:store?.name??null,packs,packAmount:o.packAmount,unit:o.unit,unitPrice:round(o.price/o.packAmount),saving};
      s.shoppingList.push(entry);return entry;
    }
    const pickedImage=input.imageId==null?null:imageSource(String(input.imageId));
    const chosenKey=input.productKey==null?null:text(input.productKey,300);
    const chosenReason=input.alternative===true?'Billigere enn på Oda':input.bargain===true?'God pris nå':'Fast lav pris';
    if(input.watchId==null&&input.alternative===true){
      if(input.unit!=null&&!['kg','l','stk'].includes(input.unit))throw Error('Ugyldig enhet.');
      const size=input.packAmount==null?null:positive(input.packAmount,'pakningsstørrelse'),storeName=required(input.storeName,'Butikk').slice(0,120),name=required(input.name,'Varenavn').slice(0,120);
      const same=listOpen().find(x=>!x.watchId&&x.name===name&&x.storeName===storeName);if(same)return same;
      const entry={...base,name,detail:input.detail==null?null:text(input.detail,200),storeName,packs:size?positive(input.packs??1,'antall'):null,packAmount:size,unit:input.unit??null,unitPrice:input.unitPrice==null?null:positive(input.unitPrice,'pris'),saving:input.saving==null?null:positive(input.saving,'gevinst',true),reason:chosenReason,imageUrl:pickedImage,productKey:chosenKey};
      s.shoppingList.push(entry);return entry;
    }
    if(input.watchId!=null){
      const w=s.watches[input.watchId];if(!w)throw Error('Ukjent vare.');
      const size=input.packAmount==null&&input.storeName?null:positive(input.packAmount,'pakningsstørrelse'),rate=rateOf(needOf(w,analysis()));
      const existing=listOpen().find(x=>x.watchId===w.id&&!x.offerId&&(!input.storeName||x.storeName===String(input.storeName).slice(0,120)));if(existing)return existing;
      if(input.storeName){
        const packs=size?positive(input.packs??1,'antall'):null,entry={...base,watchId:w.id,name:w.name,detail:input.detail==null?null:text(input.detail,200),storeName:required(input.storeName,'Butikk').slice(0,120),packs,packAmount:size,unit:w.unit,unitPrice:input.unitPrice==null?null:positive(input.unitPrice,'pris'),saving:input.saving==null?null:positive(input.saving,'gevinst',true),reason:chosenReason,imageUrl:pickedImage,productKey:chosenKey};
        s.shoppingList.push(entry);return entry;
      }
      const entry={...base,watchId:w.id,name:w.name,packs:rate?Math.max(1,Math.ceil(rate/size)):1,packAmount:size,unit:w.unit};
      const options=odaProducts().get(w.id),option=options?defaultOda(w,options):null;
      if(option)placeEntry(entry,w,option,entry.packs*size,deals(),now().getTime());
      else entry.routing='pending';
      s.shoppingList.push(entry);return entry;
    }
    const entry={...base,name:required(input.name,'Varenavn').slice(0,120)},key=normalized(entry.name);
    const exact=key.length<2?[]:Object.values(s.watches).filter(w=>w.enabled!==false&&normalized(w.name)===key);
    if(exact.length===1){const replaced=placeOnWatch(entry,exact[0]);if(replaced)return replaced;s.shoppingList.push(entry);return entry;}
    if(entry.need==='now')entry.storeName=NEAREST;
    // Anything short of an exact name is a guess, and a guess must never reach
    // the real cart. The family picks; only an unknown word needs the agent.
    const suggestions=freeTextSuggestions(entry.name,entry.need);
    if(suggestions.length){entry.routing='choose';entry.suggestions=suggestions;}else entry.routing='pending';
    s.shoppingList.push(entry);return entry;
  }
  // Places a free-text entry on a known watch. Returns a replacement entry when
  // a concrete offer elsewhere took over.
  function placeOnWatch(entry,w) {
    entry.routing=null;entry.suggestions=null;
    if(entry.need==='now'){
      const a=analysis(),rate=rateOf(needOf(w,a)),local=rate?localBest(w,rate,deals(a),now().getTime()):null;
      entry.storeName=NEAREST;entry.watchId=w.id;entry.name=w.name;entry.unit=w.unit;
      if(local){entry.storeName=local.storeName;entry.unitPrice=local.unitPrice;entry.saving=local.saving;entry.reason=local.diffPct+' % under vanlig pris';}
      return null;
    }
    const a=analysis(),found=deals(a),options=odaProducts(found.prices).get(w.id);
    entry.name=w.name;
    const option=options?defaultOda(w,options):null;
    if(!option){entry.watchId=w.id;entry.unit=w.unit;entry.routing='pending';return null;}
    const rate=rateOf(needOf(w,a)),packs=rate?Math.max(1,Math.ceil(rate/option.packAmount)):1;
    Object.assign(entry,{watchId:w.id,packs,packAmount:option.packAmount,unit:w.unit});
    const better=placeEntry(entry,w,option,packs*option.packAmount,found,now().getTime());
    if(better?.offerId){const offerPacks=Math.max(1,Math.ceil(packs*option.packAmount/better.packAmount));return listAdd({offerId:better.offerId,packs:better.maxPacks?Math.min(better.maxPacks,offerPacks):offerPacks});}
    return null;
  }
  function freeTextSuggestions(name,need) {
    const terms=normalized(name).split(' ').filter(Boolean);if(terms.join('').length<3)return [];
    const rank=w=>{const parts=normalized(w.name).split(' '),hit=t=>parts.some(p=>p.startsWith(t)||t.length>=4&&p.includes(t));if(!terms.every(hit))return 0;return terms.reduce((n,t)=>n+(parts[0]===t?4:parts[0].startsWith(t)?3:parts.includes(t)?2:1),0);};
    const watches=Object.values(s.watches).filter(w=>w.enabled!==false).map(w=>({w,score:rank(w)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.w.name.localeCompare(b.w.name,'nb')).slice(0,5).map(({w})=>w);
    const result=watches.map(w=>({type:'watch',watchId:w.id,name:w.name,unit:w.unit}));
    const reader=libReader();if(!reader)return result;
    const chains=linkChains(),linked=new Set(watches.flatMap(w=>(w.variants??[]).map(l=>l.groupId)));
    for(const g of reader.searchGroups(name,8)){
      if(result.length>=6)break;
      if(linked.has(g.id))continue;
      const rows=reader.members(g.id).filter(m=>m.status==='approved'&&m.eligible&&chains.has(m.product.store)&&m.product.pack>0&&(need!=='now'||m.product.store!=='ODA_NO')).sort((x,y)=>x.unitPrice-y.unitPrice);
      const best=(need==='now'?null:rows.find(m=>m.product.store==='ODA_NO'&&/\/products\/\d+-/.test(m.product.sourceUrl??'')))??rows.find(m=>m.product.store!=='ODA_NO');
      if(!best||result.some(x=>x.productKey===best.productKey))continue;
      const oda=best.product.store==='ODA_NO',store=s.settings.stores.find(x=>x.chainCode===best.product.store);
      result.push({type:'library',productKey:best.productKey,name:best.product.name,groupName:g.name,storeName:oda?'Oda':store?.name.replace(/\s*[–-]\s*Kassal.*$/,'')??chainName(best.product.store),odaProductId:oda?Number(best.product.sourceUrl.match(/\/products\/(\d+)-/)[1]):null,unit:g.unit,unitPrice:round(best.unitPrice),packAmount:best.product.pack,packPrice:best.price.grossPackPrice});
    }
    return result;
  }
  const httpsUrl=value=>/^https:\/\//.test(value??'')?String(value).slice(0,1000):null;
  // A price claim on a free-text line must show what it was compared with.
  function routeComparison(input) {
    const c=input.comparison;
    if(!c||typeof c!=='object'||!Array.isArray(c.candidates)||!c.candidates.length||c.candidates.length>25)throw Error('Prisvalg krever comparison med basis og 1–25 sammenlignede varer.');
    const candidates=c.candidates.map(x=>{
      const receiptAt=x.receiptAt==null?null:String(x.receiptAt);
      if(receiptAt!==null&&!Number.isFinite(Date.parse(receiptAt)))throw Error('Ugyldig priskvittering i sammenligningen.');
      if(!['kg','l','stk'].includes(x.unit))throw Error('Ugyldig enhet i sammenligningen.');
      return {name:required(x.name,'Varenavn').slice(0,200),storeName:required(x.storeName,'Butikk').slice(0,80),unitPrice:positive(x.unitPrice,'enhetspris'),unit:x.unit,packPrice:x.packPrice==null?null:positive(x.packPrice,'pakkepris'),packAmount:x.packAmount==null?null:positive(x.packAmount,'pakning'),receiptAt,sourceUrl:/^https:\/\//.test(x.sourceUrl??'')?String(x.sourceUrl).slice(0,1000):null,chosen:x.chosen===true,note:x.note?String(x.note).slice(0,200):null};
    }).sort((a,b)=>a.unitPrice-b.unitPrice);
    const chosen=candidates.filter(x=>x.chosen);
    if(chosen.length!==1)throw Error('Marker nøyaktig én sammenlignet vare som valgt.');
    if(input.unitPrice!=null&&(chosen[0].unit!==input.unit||Math.abs(chosen[0].unitPrice-input.unitPrice)>Math.max(.01,input.unitPrice*.01)))throw Error('Valgt vare i sammenligningen stemmer ikke med registrert pris.');
    return {basis:required(c.basis,'Sammenligningsgrunnlag').slice(0,300),candidates,comparedAt:now().toISOString()};
  }
  function list(input) {
    const find=()=>{const entry=s.shoppingList.find(x=>x.id===input.id);if(!entry)throw Error('Finner ikke varen på listen.');return entry;};
    if(input.action==='add')return update(()=>listAdd(input));
    if(input.action==='route'){
      const entry=find(),storeName=required(input.storeName,'Butikk').slice(0,120),reason=required(input.reason,'Begrunnelse').slice(0,300);
      if(entry.checkedAt)throw Error('Varen er allerede kjøpt.');
      if(entry.need==='now'&&storeName==='Oda')throw Error('Trenger nå skal handles i en fysisk nærbutikk.');
      const odaProductId=input.odaProductId==null?null:Number(input.odaProductId);if(odaProductId!==null&&(!Number.isSafeInteger(odaProductId)||odaProductId<1))throw Error('Ugyldig Oda-vare.');
      const patch={imageUrl:/^https:\/\//.test(input.imageUrl??'')?String(input.imageUrl).slice(0,1000):entry.imageUrl??null,storeName,reason,routing:null,routeRetryAt:null,odaProductId,productUrl:httpsUrl(input.sourceUrl)??httpsUrl(input.comparison?.candidates?.find?.(x=>x.chosen===true)?.sourceUrl)??entry.productUrl??null,comparison:input.unitPrice==null&&input.comparison==null?entry.comparison??null:routeComparison(input),productKey:input.productKey&&libReader()?.product(input.productKey)?input.productKey:entry.productKey??null,detail:input.matchedName?String(input.matchedName).slice(0,200):entry.detail,unitPrice:input.unitPrice==null?entry.unitPrice:positive(input.unitPrice,'pris'),unit:input.unit??entry.unit,packAmount:input.packAmount==null?entry.packAmount:positive(input.packAmount,'pakning'),packs:input.packs==null?entry.packs:positive(input.packs,'antall')};
      if(patch.packs!==null&&(!Number.isInteger(patch.packs)||patch.packs>1000)||patch.unit!==null&&!['kg','l','stk'].includes(patch.unit))throw Error('Ugyldig mengde eller enhet.');
      if(storeName==='Oda'&&(!odaProductId||!patch.packs))throw Error('Oda-valg krever produkt-ID og antall pakker.');
      return update(()=>{Object.assign(entry,patch);return entry;});
    }
    if(input.action==='toOda'){
      const entry=find(),w=s.watches[entry.watchId];
      if(entry.checkedAt)throw Error('Varen er allerede kjøpt.');
      if(entry.need==='now')throw Error('Trenger nå skal handles i en fysisk nærbutikk.');
      const choice=w?odaProducts().get(w.id)?.find(x=>x.productId===Number(input.productId)):null;if(!choice)throw Error('Varianten finnes ikke.');
      return update(()=>{
        const wanted=entry.packs&&entry.packAmount?entry.packs*entry.packAmount:0;
        s.odaChoices[w.id]=choice.productId;
        Object.assign(entry,{storeName:'Oda',storeId:null,offerId:null,odaProductId:choice.productId,detail:choice.name,packAmount:choice.packAmount,packs:wanted?Math.max(1,Math.ceil(wanted/choice.packAmount-.001)):1,unit:w.unit,unitPrice:round(choice.unitPrice),saving:null,reason:'Flyttet til Oda',routing:null,imageUrl:null,productKey:null});
        return entry;
      });
    }
    if(input.action==='choose'){
      const entry=find();
      if(entry.checkedAt||entry.routing!=='choose')throw Error('Varen venter ikke på et valg.');
      if(input.agent===true)return update(()=>{entry.routing='pending';entry.suggestions=null;return entry;});
      const option=(entry.suggestions??[]).find(x=>input.watchId?x.watchId===input.watchId:x.productKey===input.productKey);
      if(!option)throw Error('Forslaget finnes ikke lenger.');
      if(option.type==='watch'){
        const w=s.watches[option.watchId];if(!w)throw Error('Ukjent vare.');
        return update(()=>{const replaced=placeOnWatch(entry,w);if(replaced){s.shoppingList=s.shoppingList.filter(x=>x!==entry);return replaced;}return entry;});
      }
      const quote=libReader()?.quote(option.productKey);
      if(!quote?.price.fresh||quote.price.reasons.length)throw Error('Prisen er ikke lenger fersk. Velg en annen vare.');
      return update(()=>{Object.assign(entry,{suggestions:null,routing:null,storeName:option.storeName,odaProductId:option.odaProductId,detail:option.name,unit:option.unit,packAmount:option.packAmount,packs:1,unitPrice:option.unitPrice,reason:'Valgt fra produktbiblioteket'});return entry;});
    }
    if(input.action==='check'){
      const entry=find();if(entry.checkedAt)return structuredClone(entry);
      if(entry.offerId&&s.offers[entry.offerId]){dealAction({offerId:entry.offerId,action:'bought',packs:entry.packs});entry.boughtOffer=true;}
      else if(entry.watchId&&entry.packAmount&&s.watches[entry.watchId]){
        const w=s.watches[entry.watchId],stock=estimateStock(w,rateOf(needOf(w,analysis())),now().getTime());
        entry.undoStock={amount:w.stockAmount,checkedAt:w.stockCheckedAt,packs:w.stockPacks?{...w.stockPacks}:null};
        // Oda purchases come back through the delivered order instead.
        if(entry.storeName!=='Oda')s.purchases.push({id:randomUUID(),offerId:null,listEntryId:entry.id,watchId:w.id,name:w.name,storeId:null,packs:entry.packs,packAmount:entry.packAmount,unit:entry.unit,unitPrice:entry.unitPrice,referencePrice:null,total:entry.unitPrice?round(entry.unitPrice*entry.packAmount*entry.packs):null,saving:null,previousStock:entry.undoStock,at:now().toISOString()});
        if(!stock.known)w.stockPacks={};
        if(w.stockPacks)addCounted(w,entry.packAmount,entry.packs);
        w.stockAmount=round((stock.amount??0)+entry.packs*entry.packAmount);w.stockCheckedAt=now().toISOString();
      }
      return update(()=>{entry.checkedAt=now().toISOString();const cutoff=new Date(now().getTime()-14*86400000).toISOString();s.shoppingList=s.shoppingList.filter(x=>!x.checkedAt||x.checkedAt>=cutoff);return entry;});
    }
    if(input.action==='uncheck'){
      const entry=find();
      if(entry.boughtOffer)dealAction({offerId:entry.offerId,action:'undo'});
      else if(entry.undoStock&&s.watches[entry.watchId]){const w=s.watches[entry.watchId];w.stockAmount=entry.undoStock.amount;w.stockCheckedAt=entry.undoStock.checkedAt;w.stockPacks=entry.undoStock.packs;s.purchases=s.purchases.filter(p=>p.listEntryId!==entry.id);}
      return update(()=>{entry.checkedAt=null;delete entry.boughtOffer;delete entry.undoStock;return entry;});
    }
    if(input.action==='variant'){
      const w=s.watches[input.watchId];if(!w)throw Error('Ukjent vare.');
      const choice=odaProducts().get(w.id)?.find(x=>x.productId===Number(input.productId));if(!choice)throw Error('Varianten finnes ikke.');
      return update(()=>{
        s.odaChoices[w.id]=choice.productId;
        for(const e of listOpen())if(e.watchId===w.id&&e.storeName==='Oda'){const wanted=(e.packs??1)*(e.packAmount??choice.packAmount);Object.assign(e,{odaProductId:choice.productId,detail:choice.name,unitPrice:round(choice.unitPrice),packAmount:choice.packAmount,packs:Math.max(1,Math.round(wanted/choice.packAmount))});}
        return {saved:true};
      });
    }
    if(input.action==='cartError'){const entry=find();return update(()=>{entry.cartError=String(input.message??'').slice(0,200);return entry;});}
    if(input.action==='remove'){find();return update(()=>{s.shoppingList=s.shoppingList.filter(x=>x.id!==input.id);return {removed:true};});}
    if(input.action==='clear')return update(()=>{s.shoppingList=listOpen();return {cleared:true};});
    throw Error('Ukjent listevalg.');
  }
  // A proposed cart for the next big delivery. It only ever suggests; adding to
  // the real cart stays a separate, explicit family action.
  // A store can simply be cheap without a campaign. When its everyday price sits
  // well below the other chains and the family is running low, it is worth a trip.
  function steadyPrices(a,found,at) {
    const campaign=new Set(found.opportunities.map(d=>d.watchId)),listed=new Set(listOpen().map(e=>e.watchId)),entries=new Map();
    for(const e of catalog.entries())if(e.status==='approved')entries.set(e.watchId+'|'+e.store+'|'+e.id,e);
    const result=[];
    for(const w of Object.values(s.watches)){
      const market=w.marketCalibration?.status==='ready'?w.marketCalibration:null;
      if(w.enabled===false||!market||campaign.has(w.id)||listed.has(w.id))continue;
      const cheapest=new Map();
      for(const p of quotesFor(w,found.prices))if(!cheapest.has(p.chainCode??p.storeId))cheapest.set(p.chainCode??p.storeId,{...p,currentUnitPrice:p.unitPrice});
      if(cheapest.size<2)continue;
      const prices=[...cheapest.values()],best=prices.sort((x,y)=>x.currentUnitPrice-y.currentUnitPrice)[0];
      const store=s.settings.stores.find(x=>x.chainCode===best.store);
      if(!store||/nettbutikk/i.test(store.name)||best.kind!=='catalog'||!(best.packAmount>0))continue;
      if(w.referenceCeiling&&!freshPrice(w.referenceCeiling.checkedAt,at))continue;
      const paid=needRows(w,a).filter(p=>p.baselineAmount>0).map(p=>p.baselineTotal/p.baselineAmount);
      const referencePrice=comparisonReference(w,a,best,found.prices);
      if(referencePrice===null)continue;
      const diffPct=(referencePrice-best.currentUnitPrice)/referencePrice*100;
      if(diffPct<20)continue;
      const need=needOf(w,a);if(need.amount===null)continue;
      const stock=estimateStock(w,rateOf(need),at);
      if(stock.known&&stock.months!=null&&stock.months>=3)continue;
      const tier=dealTier({unitPrice:best.currentUnitPrice,excellentPrice:w.excellentPrice,discountPct:diffPct,referenceType:'market'});
      const plan=planQuantities({tier,need,shelfMonths:shelfLifeMonths(w),stock,offer:{packAmount:best.packAmount,bundlePacks:1,price:best.currentUnitPrice*best.packAmount},caps:[100,w.maxPacks],unitSaving:Math.max(0,referencePrice-best.currentUnitPrice)});
      const recommended=plan.recommended;
      if(plan.covered||!recommended||recommended.saving<Math.max(100,store.minSavings))continue;
      const {months,packs,saving}=recommended;
      const entry=entries.get(w.id+'|'+best.store+'|'+best.id);
      result.push({watchId:w.id,name:w.name,productName:best.name,storeName:store.name.replace(/\s*[–-]\s*Kassal.*$/,''),unit:w.unit,unitPrice:round(best.currentUnitPrice),referencePrice:round(referencePrice),diffPct:Math.round(diffPct),packs,packAmount:best.packAmount,cost:recommended.cost,saving,months,stock,sourceUrl:entry?.sourceUrl??best.sourceUrl??null,image:imageRef(entry?.image)});
    }
    const rank=x=>x.stock.known?0:1;
    return result.sort((x,y)=>rank(x)-rank(y)||y.saving-x.saving).slice(0,8);
  }
  // Every fresh price clearly under what the household would otherwise pay, in
  // every store it uses: flyer offers, ordinary shelf prices and Oda alike.
  // Unreviewed shelf variants come from the subcategory comparison and stay
  // marked; they never count as reviewed savings.
  function bargainView({a,at,found,comparisons,reader,onList=[],groupOf=new Map()}) {
    const clean=name=>String(name).replace(/\s*[–-]\s*Kassal.*$/i,'');
    const shops=s.settings.stores.filter(x=>!x.facebookGroup),byChain=new Map(shops.filter(x=>x.chainCode).map(x=>[x.chainCode,x]));
    const storeOf=store=>!store?null:store.chainCode==='ODA_NO'?{key:'oda',name:'Oda',id:null}:{key:store.id,name:clean(store.name),id:store.id,online:/nettbutikk/i.test(store.name)};
    const storeByChain=chain=>chain==='ODA_NO'?{key:'oda',name:'Oda',id:null}:storeOf(byChain.get(chain));
    const stores=[{key:'oda',name:'Oda',oda:true,minSavings:0},...shops.filter(x=>x.chainCode!=='ODA_NO').map(x=>({...storeOf(x),minSavings:x.minSavings??0}))];
    const lib=libReader(),families=new Map(),candidates=[],odaPrice=new Map();
    for(const w of Object.values(s.watches)){
      if(w.enabled===false)continue;
      const need=needOf(w,a),terms=[w.name,...(w.variants??[]).map(v=>lib?.group(v.groupId)?.name)].filter(Boolean).map(t=>t.toLocaleLowerCase('nb-NO'));
      families.set(w.id,{name:w.name,unit:w.unit,storage:w.storage,need,stock:estimateStock(w,rateOf(need),at),shelfMonths:shelfLifeMonths(w),excellentPrice:w.excellentPrice,maxPacks:w.maxPacks,minDiscountPct:w.minDiscountPct,terms,variants:w.variants??[]});
      const seen=new Set(),chosen=s.odaChoices[w.id];
      for(const p of quotesFor(w,found.prices)){
        const store=p.kind==='catalog'?storeByChain(p.chainCode??p.store):null;
        if(!store||seen.has(store.key))continue;
        const odaProductId=store.key==='oda'?odaProductIdFromUrl(p.productSourceUrl):null;
        if(store.key==='oda'&&(!odaProductId||chosen&&odaProductId!==chosen))continue;
        seen.add(store.key);
        // The household's own Oda product price: what a cheaper store replaces.
        if(store.key==='oda')odaPrice.set(w.id,p.unitPrice);
        const reference=referenceDetail(w,a,p,found.prices);
        candidates.push({kind:'price',reviewed:true,watchId:w.id,storeKey:store.key,storeId:store.id,storeName:store.name,online:store.online,productKey:catalogKey(p),productName:p.name,unitPrice:p.unitPrice,packAmount:p.packAmount,packPrice:p.price,maxPacks:odaProductId?s.odaLimits[odaProductId]?.max??null:null,odaProductId,receiptAt:p.lastChecked,sourceUrl:p.productSourceUrl??p.sourceUrl,image:imageRef(p.image),reference});
      }
    }
    const offerRow=(d,covered=false)=>{
      const store=storeOf(shops.find(x=>x.id===d.storeId));if(!store)return;
      candidates.push({kind:'offer',reviewed:true,watchId:d.watchId,storeKey:store.key,storeId:store.id,storeName:store.name,online:store.online,offerId:d.id,productName:d.name,unitPrice:d.unitPrice,packAmount:d.packAmount,packPrice:d.price,bundlePacks:d.bundlePacks,maxPacks:d.maxPacks,validFrom:d.validFrom,validTo:d.validTo,bestBefore:d.bestBefore,memberOnly:d.memberOnly,conditions:d.conditions,receiptAt:d.observedAt,sourceUrl:d.sourceUrl,
        reference:{price:d.referencePrice,basis:d.referenceType==='market'?'usual':d.referenceType},tier:d.tier,plan:{options:d.options,recommendedKey:d.recommendedKey,fullMonths:d.fullMonths,covered}});
    };
    for(const d of [...found.opportunities,...found.belowTrip])offerRow(d);
    for(const d of found.covered)offerRow(d,true);
    const shelfRow=(sf,watchId,item,{median=null,reviewed=item.reviewed}={})=>{
      const w=s.watches[watchId],family=families.get(watchId),store=storeOf(shops.find(x=>x.id===sf.storeId));
      if(!w||!family||!store)return;
      const product=reader?.product?.(item.identity)??null;
      if(!reviewed&&!fitsFamily(family,{name:item.name,brand:product?.brand,attributes:product?.attributes}))return;
      let reference=referenceDetail(w,a,{kind:'input',chainCode:shops.find(x=>x.id===sf.storeId)?.chainCode??null,unitPrice:item.unitPrice},found.prices);
      if(median&&(!reference||median.unitPrice<reference.price))reference={price:median.unitPrice,basis:'chain-median',storeName:null};
      // An approximate weight or a weight range (900-1100 g) is never a fixed pack.
      const fixed=!variablePack(item.name)&&!/\d\s*[-–]\s*\d+(?:[,.]\d+)?\s*(?:g|kg)\b/i.test(item.name)&&item.pack?.amount>0;
      candidates.push({kind:'price',reviewed:reviewed===true,watchId,storeKey:store.key,storeId:store.id,storeName:store.name,online:store.online,productKey:item.identity,productName:item.name,unitPrice:item.unitPrice,packAmount:fixed?item.pack.amount:null,packPrice:fixed?item.pack.price:null,receiptAt:item.receiptAt,sourceUrl:item.sourceUrl,image:imageRef(product?.image),reference});
    };
    for(const sf of comparisons.storeFindings??[]){
      for(const f of sf.families)for(const item of f.items)shelfRow(sf,f.watchId,item);
      for(const m of sf.medianFindings??[])shelfRow(sf,m.watchId,{...m.store,identity:m.identity,pack:m.pack},{median:m.median,reviewed:m.reviewed});
    }
    for(const c of candidates)c.odaPrice=odaPrice.get(c.watchId)??null;
    const result=buildBargains({candidates,families,stores,hides:s.bargainHides,unwanted:c=>unwantedMatch(c.watchId)?.({key:c.productKey,name:c.productName})===true,at});
    const listed=onList.filter(e=>!e.checkedAt);
    const mark=row=>({...row,groupId:groupOf.get(row.watchId)??null,hideKeys:bargainHideKeys(row),onList:listed.some(e=>row.offerId?e.offerId===row.offerId:e.watchId===row.watchId&&(row.oda?e.storeName==='Oda':e.storeName===row.storeName||e.storeId===row.storeId))});
    return {...result,rows:result.rows.map(mark),minor:result.minor.map(mark)};
  }
  function odaDraft(a,today,at,found) {
    const dates=[...new Set(orders().map(o=>o.deliveryDate))].sort(),gaps=dates.slice(1).map((day,i)=>(Date.parse(day)-Date.parse(dates[i]))/86400000).sort((x,y)=>x-y);
    const gapDays=gaps.length>=2?gaps[Math.floor((gaps.length-1)/2)]:s.settings.stockUpDays??60,gapMonths=gapDays/30.44;
    const estimated=dates.length?shoppingDay(new Date(Date.parse(dates.at(-1))+gapDays*86400000)):today;
    const fromList=listOpen().filter(e=>e.storeName==='Oda'&&e.odaProductId);
    const listed=new Map();for(const e of listOpen())if(e.watchId&&e.packAmount&&!(e.storeName==='Oda'&&e.odaProductId))listed.set(e.watchId,(listed.get(e.watchId)??0)+e.packs*e.packAmount);
    const odaItems=odaProducts(found.prices);
    const items=[],missing=[],refresh=[];let covered=0;
    for(const w of Object.values(s.watches)){
      if(w.enabled===false)continue;
      const need=needOf(w,a);if(need.amount===null)continue;
      const options=odaItems.get(w.id),chosen=s.odaChoices[w.id];
      if(!options||chosen&&!options.some(p=>p.productId===chosen)){
        const known=catalog.entries(w.id).filter(e=>e.store==='ODA_NO'&&e.status==='approved'&&!variablePack(e.name)&&e.packAmount>0&&e.unit===w.unit&&!priceTooOld(e)&&odaProductIdFromUrl(e.sourceUrl));
        if(known.length&&(!chosen||known.some(e=>odaProductIdFromUrl(e.sourceUrl)===chosen)))refresh.push({watchId:w.id,name:w.name,reason:chosen?'chosen-variant-needs-refresh':'known-products-need-price',retryAt:s.odaRefreshAttempts[w.id]?.retryAt??null});
        else missing.push(w.name);
        continue;
      }
      const best=defaultOda(w,options),normal=w.priceGuide?.referencePrice??null,reference=comparisonReference(w,a,best,found.prices),discountPct=reference?(reference-best.unitPrice)/reference*100:0;
      const dear=!!normal&&best.unitPrice>normal*1.05,tier=dear?'dear':reference&&discountPct>=8?dealTier({unitPrice:best.unitPrice,excellentPrice:w.excellentPrice,discountPct,referenceType:'market'}):'small';
      const shelf=shelfLifeMonths(w),months=Math.min(shelf,dear?Math.min(1,gapMonths):tier==='excellent'?12:tier==='good'?3:Math.min(1,gapMonths));
      const stock=estimateStock(w,rateOf(need),at),needed=need.amount/12*months-(stock.amount??0)-(listed.get(w.id)??0);
      if(needed<=0){covered++;continue;}
      const wanted=packsFor(needed,{packAmount:best.packAmount,bundlePacks:1,cap:100}),limit=s.odaLimits[best.productId]??null,nameLimit=best.name.match(/maks\s+(\d+)/i),max=limit?.max??(nameLimit?Number(nameLimit[1]):null),packs=max!=null?Math.min(max,wanted):wanted;
      const elsewhere=betterThanOda(w,best.unitPrice,Math.max(wanted*best.packAmount,need.amount/12*Math.min(shelf,gapMonths)),found,at);
      items.push({...variantBlock(w,options,best.productId,found.prices,best,best.unitPrice,{annual:need.amount}),image:imageRef(best.image),pills:best.pills??null,productKey:catalogKey(best),watchId:w.id,name:w.name,productId:best.productId,productName:best.name,packAmount:best.packAmount,unit:w.unit,packs,wanted,maxAtOda:max,limitChecked:limit?.checkedAt??null,elsewhere,entryIds:[],packPrice:best.currentPrice,unitPrice:round(best.unitPrice),cost:round(best.currentPrice*packs),tier,stockKnown:stock.known,storage:w.storage});
    }
    for(const e of fromList){
      const row=items.find(x=>(e.watchId&&x.watchId===e.watchId)||x.productId===e.odaProductId),count=e.packs??1;
      if(row){row.wanted=Math.max(row.wanted,count);row.packs=Math.max(row.packs,row.maxAtOda!=null?Math.min(row.maxAtOda,count):count);row.cost=round(row.packPrice*row.packs);row.entryIds.push(e.id);continue;}
      const limit=s.odaLimits[e.odaProductId]?.max??null;
      items.push({variants:[],image:e.imageUrl?imageRef(e.imageUrl):null,watchId:e.watchId??'list:'+e.id,name:e.name,productId:e.odaProductId,productName:e.detail??e.name,packAmount:e.packAmount,unit:e.unit,packs:limit!=null?Math.min(limit,count):count,wanted:count,maxAtOda:limit,limitChecked:s.odaLimits[e.odaProductId]?.checkedAt??null,elsewhere:null,entryIds:[e.id],packPrice:e.unitPrice&&e.packAmount?round(e.unitPrice*e.packAmount):0,unitPrice:e.unitPrice,cost:e.unitPrice&&e.packAmount?round(e.unitPrice*e.packAmount*count):0,tier:'small',stockKnown:true,storage:null});
    }
    items.sort((x,y)=>y.cost-x.cost);
    return {nextAround:estimated<today?today:estimated,items,missing,refresh,covered,total:round(items.reduce((n,x)=>n+x.cost,0))};
  }
  function link(input) {
    const key=required(input.productKey,'Produktnøkkel');if(!orders().some(o=>o.products.some(p=>p.productKey===key)))throw Error('Ukjent produkt.');
    const w=input.watchId==null?null:s.watches[input.watchId];if(input.watchId!=null&&!w)throw Error('Ukjent overvåkning.');
    const evidence=required(input.evidence,'Koblingsbelegg');
    return update(()=>{s.productLinks[key]={watchId:w?.id??null,evidence,at:now().toISOString()};if(w&&!w.productKeys.includes(key)){w.productKeys.push(key);refillLinked(w,key);}return s.productLinks[key];});
  }
  // A line delivered before it was linked still belongs in counted stock. The
  // count time stays, since the burn-down still starts from that count.
  function refillLinked(w,key) {
    if(w.stockAmount==null||!w.stockCheckedAt)return;
    for(const order of orders()){
      if(order.deliveryDate<w.stockCheckedAt.slice(0,10))continue;
      for(const p of order.products)if(p.productKey===key&&p.pack?.unit===w.unit){w.stockAmount=round(w.stockAmount+p.quantity*p.pack.amount);if(w.stockPacks)addCounted(w,p.pack.amount,p.quantity);}
    }
  }
  function nutritionRecords() {
    const reader=libReader(),derived={};
    if(reader)for(const order of orders())for(const p of order.products){
      if(!p.odaProductId||derived[p.productKey])continue;
      const key=reader.byOdaId(p.odaProductId),n=key?reader.product(key)?.nutrition:null;
      if(!n||!reader.quote(key).reviewCurrent)continue;
      try{derived[p.productKey]={...validateNutrition({productKey:p.productKey,basis:n.basis,per100:n.per100,sourceUrl:n.sourceUrl,evidence:'Gjennomgått etikett for samme Oda-produkt i produktbiblioteket.'}),origin:'library'};}catch{}
    }
    return {...derived,...s.nutrition};
  }
  function linkCandidates(w,reader,rows=catalog.entries(w.id)) {
    const votes=new Map();
    for(const e of rows)if(e.status==='approved')for(const m of reader.groupsOf(`kassal:${e.store}:${e.id}`))if(m.s==='approved'&&m.r)votes.set(m.groupId,(votes.get(m.groupId)??0)+1);
    return [...votes].sort((a,b)=>b[1]-a[1]).flatMap(([groupId,count])=>{const members=reader.members(groupId).filter(m=>m.status==='approved').length;if(!members)return [];const g=reader.group(groupId);return [{groupId,name:g.name,category:g.category,unit:g.unit,fingerprint:g.fingerprint,inclusion:g.inclusion,exclusions:g.exclusions,matchingApproved:count,members}];});
  }
  const groupRows=entries=>{const map=new Map();for(const e of entries){const list=map.get(e.watchId)??[];list.push(e);map.set(e.watchId,list);}return map;};
  function libraryAudit(...args){return inReadContext(()=>libraryAuditInContext(...args));}
  function libraryAuditInContext() {
    const reader=libReader();
    if(!reader)return {status:libraryPrices?.status?.()??'disabled',findings:[],noGroup:[],multiGroup:[],links:null};
    const findings=[],entries=catalog.entries(),byWatch=groupRows(entries);
    const add=(kind,e,detail,signature)=>{const id=hash(JSON.stringify([kind,e.watchId,e.store,e.id,e.fingerprint,signature]));if(!s.libraryAcks[id])findings.push({id,kind,watchId:e.watchId,watchName:s.watches[e.watchId]?.name,store:e.store,productId:e.id,name:e.name,fingerprint:e.fingerprint,...detail});};
    for(const e of entries){
      if(e.status!=='approved'||s.watches[e.watchId]?.enabled===false)continue;
      const key=`kassal:${e.store}:${e.id}`,inLibrary=reader.active(key);
      if(priceTooOld(e)&&!inLibrary)continue;
      const named=namedPackConflict(e.name,e.packAmount,e.unit);
      if(named!==null)add('name-pack-conflict',e,{reviewedPack:e.packAmount,namedPack:named,unit:e.unit},named);
      const p=reader.product(key);if(!p||!inLibrary)continue;
      const rows=reader.groupsOf(key);
      if(rows.length&&!rows.some(m=>m.s==='approved'&&m.r))add('library-not-approved',e,{libraryStatus:rows.map(m=>({groupId:m.groupId,group:reader.group(m.groupId)?.name,status:m.s}))},rows.map(m=>m.groupId+':'+m.s).sort());
      else if(p.pack>0&&(p.unit!==e.unit||Math.abs(p.pack-e.packAmount)>p.pack*.01))add('library-pack-conflict',e,{reviewedPack:e.packAmount,reviewedUnit:e.unit,libraryPack:p.pack,libraryUnit:p.unit},[p.pack,p.unit]);
    }
    const enabled=Object.values(s.watches).filter(w=>w.enabled!==false),candidates=new Map(enabled.map(w=>[w.id,linkCandidates(w,reader,byWatch.get(w.id)??[])]));
    return {status:'ready',builtAt:reader.builtAt,findings,noGroup:enabled.filter(w=>!candidates.get(w.id).length&&!w.variants?.length).map(w=>({watchId:w.id,name:w.name})),multiGroup:enabled.filter(w=>candidates.get(w.id).length>1).map(w=>({watchId:w.id,name:w.name,groups:candidates.get(w.id).map(g=>g.name)})),links:{linked:enabled.filter(w=>w.family?.kind==='library').length,declined:enabled.filter(w=>w.family?.kind==='own').length,undecided:enabled.filter(w=>!w.family&&candidates.get(w.id).length).length}};
  }
  function libraryAuditAck(input) {
    if(!Array.isArray(input.items)||!input.items.length||input.items.length>500)throw Error('Oppgi 1–500 funn.');
    const open=new Map(libraryAudit().findings.map(x=>[x.id,x]));
    const rows=input.items.map(x=>{if(!open.has(x.id))throw Error('Ukjent eller allerede behandlet funn.');return [x.id,{evidence:required(x.evidence,'Vurderingsbelegg'),at:now().toISOString()}];});
    return update(()=>{for(const [id,entry] of rows)s.libraryAcks[id]=entry;return {acknowledged:rows.length};});
  }
  function libraryLinkCandidates(watchId) {
    const reader=libReader();if(!reader)throw Error('Produktbiblioteket er ikke tilgjengelig.');
    const list=watchId?[s.watches[watchId]]:Object.values(s.watches).filter(w=>w.enabled!==false);
    if(list.some(w=>!w))throw Error('Ukjent overvåkning.');
    return list.map(w=>({watchId:w.id,name:w.name,unit:w.unit,note:w.note??'',familyId:w.id,decision:w.family??null,links:linkStates(w,reader).map(({group,...link})=>link),excludedCatalogRows:catalog.entries(w.id).filter(e=>e.status==='excluded').map(e=>({productKey:`kassal:${e.store}:${e.id}`,name:e.name,reason:e.equivalenceEvidence})),candidates:linkCandidates(w,reader)}));
  }
  function libraryLink(input) {
    const w=s.watches[input.familyId??input.watchId];if(!w)throw Error('Ukjent varefamilie.');
    const evidence=required(input.evidence,'Koblingsbelegg'),variants=input.variants??input.links;
    if(!Array.isArray(variants)||variants.length>10)throw Error('Oppgi høyst ti varianter.');
    const reader=libReader();if(variants.length&&!reader)throw Error('Produktbiblioteket er ikke tilgjengelig.');
    const at=now().toISOString(),links=variants.map(link=>{
      const g=reader.group(link.groupId);if(!g)throw Error('Ukjent bibliotekgruppe.');
      if(link.groupFingerprint!==g.fingerprint)throw Error('Bibliotekgruppen er endret. Vurder gjeldende fingeravtrykk.');
      if(g.unit!==w.unit)throw Error('Bibliotekgruppens enhet stemmer ikke med varegruppen.');
      const requires=link.requires??[],brands=link.brands??[],excludeProductKeys=link.excludeProductKeys??[];
      if(!Array.isArray(requires)||requires.some(x=>!LINK_REQUIREMENTS.has(x))||!Array.isArray(brands)||brands.some(x=>!text(x))||!Array.isArray(excludeProductKeys)||excludeProductKeys.some(x=>!reader.product(x)))throw Error('Ugyldige krav i bibliotekkoblingen.');
      return {groupId:link.groupId,groupFingerprint:g.fingerprint,evidence:required(link.evidence,'Gruppebelegg'),requires,brands,excludeProductKeys,reviewedAt:at,...(link.scopeCoverage!==undefined?{scopeCoverage:structuredClone(link.scopeCoverage)}:{})};
    });
    for(const link of links)if(link.scopeCoverage!==undefined&&!scopeCoverageCurrent(link,links,id=>reader.group(id)))throw Error('Scope coverage requires an explicitly reviewed current parent/child definition and cannot weaken brand, attribute or exclusion requirements.');
    return update(()=>{w.variants=links;w.family={kind:links.length?'library':'own',evidence,at};return {watchId:w.id,familyId:w.id,decision:w.family,links};});
  }
  // Sends own, narrow families back to be built. The earlier reasoning stays with
  // them, so the agent can see why they were held out.
  function familyReopen(input) {
    const reason=required(input.evidence,'Begrunnelse').slice(0,1000),ids=input.familyIds;
    if(!Array.isArray(ids)||!ids.length||ids.length>200)throw Error('Oppgi 1–200 varefamilier.');
    const rows=ids.map(id=>{const w=Object.hasOwn(s.watches,id)?s.watches[id]:null;if(!w)throw Error('Ukjent varefamilie: '+id);if(w.family?.kind!=='own')throw Error('Bare en egen, smal familie kan gjenåpnes: '+id);return w;});
    return update(()=>{const at=now().toISOString();for(const w of rows){w.familyReopened={previous:w.family,evidence:reason,at};delete w.family;}return {reopened:rows.map(w=>w.id)};});
  }
  function libraryWork() {
    const reader=libReader();if(!reader)return [];
    const audit=libraryAudit(),rows=groupRows(catalog.entries()),findings=new Map();for(const f of audit.findings){const list=findings.get(f.watchId)??[];list.push(f.id);findings.set(f.watchId,list);}
    const work=[...findings].map(([watchId,ids])=>({do:'shopping-library-audit',watchId,watchName:s.watches[watchId]?.name,findings:ids.length,fingerprint:hash(ids.sort().join())}));
    for(const w of Object.values(s.watches)){
      if(w.enabled===false)continue;
      const broken=linkStates(w,reader).filter(l=>l.state!=='ok');
      if(broken.length){work.push({do:'shopping-family-build',watchId:w.id,watchName:w.name,reason:'group-changed',groups:broken.map(l=>l.groupId),fingerprint:hash(broken.map(l=>l.groupId+l.state+(l.group?.fingerprint??'')).join())});continue;}
      if(w.family)continue;
      const candidates=linkCandidates(w,reader,rows.get(w.id)??[]);
      work.push({do:'shopping-family-build',watchId:w.id,watchName:w.name,reason:w.familyReopened?'reopened':'undecided',previousDecision:w.familyReopened?.previous.evidence??null,groups:candidates.map(g=>g.groupId),fingerprint:hash(w.id+candidates.map(g=>g.groupId+g.fingerprint).join())});
    }
    return work;
  }
  // Everything the library knows about one product, for the family's item card.
  // Labels are shown as data; a score is only ranked against the same measurement.
  function productInfo(...args){return inReadContext(()=>productInfoInContext(...args));}
  // Agent evidence is separate from the compact family-facing product card.
  // Missing full facts remain explicitly incomplete; a fingerprint is not a
  // reading receipt and a known quote is never a new price observation.
  function agentProduct(key){return inReadContext(()=>{
    const reader=libReader(),p=reader?.product(key);
    if(!p)return {available:!!reader,product:null,groups:[],completeTextAvailable:false};
    const facts=p.reviewFacts??{},fields=['ingredients','description','packEvidence'],complete=Object.fromEntries(fields.map(k=>[k,Object.hasOwn(facts,k)]));
    const product={...structuredClone(p),productKey:key,productFingerprint:sesumDonorFingerprint(p),...Object.fromEntries(fields.map(k=>[k,complete[k]?facts[k]:p[k]??null])),rawPack:Object.hasOwn(facts,'rawPack')?structuredClone(facts.rawPack):p.rawPack??null,nutritionObservation:structuredClone(facts.nutritionObservation??null)};
    const groups=reader.groupsOf(key).map(m=>{const group=reader.group(m.groupId),review=m.reviewFacts??{};return {groupId:m.groupId,group:structuredClone(group),groupFingerprint:group?.fingerprint??null,status:m.s,reviewCurrent:m.r===true,equivalenceEvidence:Object.hasOwn(review,'equivalenceEvidence')?review.equivalenceEvidence:m.e??null,qualityEvidence:Object.hasOwn(review,'qualityEvidence')?review.qualityEvidence:m.qe??null,sourceReceipts:structuredClone(review.sourceReceipts??[]),reviewedAt:review.reviewedAt??null,completeEvidenceAvailable:['equivalenceEvidence','qualityEvidence','sourceReceipts','reviewedAt'].every(k=>Object.hasOwn(review,k))};});
    return {available:true,product,groups,completeTextAvailable:fields.every(k=>complete[k]),textCompleteness:complete,unknownTextFields:fields.filter(k=>product[k]==null),price:structuredClone(reader.quote(key)?.price??null),authority:'Current product and membership dossier, not household equivalence approval, fresh price or availability evidence. completeTextAvailable:false means display text may be truncated; obtain the actual full label before attesting complete reading. Null facts remain unknown.'};
  });}
  function productInfoInContext(input) {
    const reader=libReader(),w=input.watchId&&Object.hasOwn(s.watches,input.watchId)?s.watches[input.watchId]:null;
    if(!reader)return {available:false,product:null,groups:[],watchName:w?.name??null};
    let key=input.key&&reader.product(input.key)?input.key:null;
    if(!key&&w){const options=odaProducts().get(w.id),o=options?defaultOda(w,options):null;if(o){const found=`kassal:${o.store}:${o.id}`;if(reader.product(found))key=found;}}
    if(!key)return {available:true,product:null,groups:[],watchName:w?.name??null};
    const p=reader.product(key),price=reader.quote(key).price,store=s.settings.stores.find(x=>x.chainCode===p.store);
    const peersOf=m=>{
      if(!m.q)return {rank:null,of:null,peers:[]};
      const best=new Map();
      for(const x of reader.members(m.groupId)){
        if(x.quality?.key!==m.q.key||x.status!=='approved'||!x.reviewCurrent)continue;
        const name=x.product.name.toLocaleLowerCase('nb-NO'),seen=best.get(name),row={name:x.product.name,score:x.quality.score,own:x.productKey===key,unitPrice:x.eligible?round(x.unitPrice):null};
        if(!seen||row.own||!seen.own&&(row.unitPrice??Infinity)<(seen.unitPrice??Infinity))best.set(name,row);
      }
      const ranked=[...best.values()].sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name,'nb')),mine=ranked.find(x=>x.own);
      // Equal scores share a place, so a tie never reads as a worse product.
      return {rank:mine?ranked.filter(x=>x.score>mine.score).length+1:null,of:ranked.length,peers:[...new Set([...ranked.slice(0,6),...ranked.filter(x=>x.own)])]};
    };
    const readable=value=>value?value.replace(/\s*Kildens per100-verdier:\s*\{[^}]*\}?\.?/g,'').trim():null;
    const groups=reader.groupsOf(key).map(m=>{const g=reader.group(m.groupId);return {name:g.name,category:g.category,status:m.s,inclusion:g.inclusion,comparisonBasis:g.comparisonBasis,qualityBasis:g.qualityBasis,equivalenceEvidence:readable(m.e),qualityEvidence:m.qe,quality:m.q?{score:m.q.score,label:m.q.label,criterion:m.q.criterion,value:m.q.value,unit:m.q.unit,evidence:m.q.evidence,limitations:reader.qualityNote(m.q.key),...peersOf(m)}:null,nutrition:m.n??null,value:reader.valueDetail(key,m.groupId),qualityStatus:m.qs,qualityReason:m.qr};}).sort((a,b)=>Number(b.status==='approved')-Number(a.status==='approved')||Number(!!b.quality)-Number(!!a.quality));
    return {available:true,watchName:w?.name??null,product:{key,name:p.name,brand:p.brand,ean:p.ean,storeName:p.store==='ODA_NO'?'Oda':store?cleanStore(store.name):chainName(p.store),packAmount:p.pack,unit:p.unit,packEvidence:p.packEvidence,ingredients:p.ingredients,description:p.description,labels:Object.entries(p.attributes??{}).filter(([,value])=>value===true).map(([name])=>name),nutrition:p.nutrition,sourceUrl:/^https:\/\//.test(p.sourceUrl??'')?p.sourceUrl:null,image:imageRef(p.image),pills:reader.pills(key),price:{grossPackPrice:price.grossPackPrice,grossUnitPrice:price.directUnitVerified?price.grossUnitPrice:null,unit:price.unit,fresh:price.fresh,receiptAt:price.receiptAt}},groups};
  }
  // A flyer offer is fresh evidence by itself, so it shows even when every library
  // row for that chain is parked. Only a watch's reviewed links place it in a family.
  function explorerOffers(...args){return inReadContext(()=>explorerOffersInContext(...args));}
  function explorerOffersInContext() {
    const today=shoppingDay(now()),reader=libReader(),campaigns=Object.values(s.offers).some(o=>o.sesumCampaign)?sesumCampaignContexts():new Map();
    return Object.values(s.offers).flatMap(o=>{
      const w=s.watches[o.watchId],store=s.settings.stores.find(x=>x.id===o.storeId);
      if(o.validFrom>today||o.validTo<today||!o.comparable||!w||w.enabled===false||!store||campaignOfferState(o,campaigns))return [];
      const linked=linkStates(w,reader).filter(l=>l.state==='ok').map(l=>l.groupId),groups=linked.length?linked:['followed:'+w.id];
      return [{id:o.id,watchId:o.watchId,name:o.name,storeName:store.chainCode?chainName(store.chainCode):cleanStore(store.name),price:o.price,packAmount:o.packAmount,unit:o.unit,unitPrice:round(o.price/o.packAmount),validTo:o.validTo,memberOnly:o.memberOnly,conditions:o.conditions??null,maxPacks:o.maxPacks,bundlePacks:o.bundlePacks,comparisonNote:o.comparisonNote,sourceUrl:o.sourceUrl,groups}];
    });
  }
  // The household's own numbers, shown on the family they belong to.
  function explorerFollowed(...args){return inReadContext(()=>explorerFollowedInContext(...args));}
  function explorerFollowedInContext() {
    const reader=libReader(),a=analysis(),at=now().getTime(),context=currentPrices();
    return Object.values(s.watches).filter(w=>w.enabled!==false).map(w=>{
      const view=itemView(w,a,at,new Map(),new Map(),context),groups=linkStates(w,reader).filter(l=>l.state==='ok').map(l=>l.groupId);
      const excluded=sesumScopedExclusions(w,reader);
      return {id:w.id,name:w.name,unit:w.unit,kind:groups.length?'library':'own',groups,members:groups.length?[]:catalog.entries(w.id).filter(e=>e.status==='approved'&&!priceTooOld(e)&&!excluded.has(catalogKey(e))).map(e=>`kassal:${e.store}:${e.id}`),stock:{known:view.stock.known,amount:view.stock.amount,months:view.stock.months},annualAmount:view.annualAmount,prices:{good:view.prices.good,excellent:view.prices.excellent,normal:view.prices.normal,current:view.prices.current,currentChain:view.prices.currentChain},basis:view.prices.basis,away:awayOf(w.id)};
    });
  }
  function followedFamily(...args){return inReadContext(()=>followedFamilyInContext(...args));}
  function followedFamilyInContext(id) {
    const w=Object.hasOwn(s.watches,id.slice(9))?s.watches[id.slice(9)]:null,reader=libReader();
    if(!w||!reader)return null;
    const groups=linkStates(w,reader).filter(l=>l.state==='ok').map(l=>familyDetail(reader,l.groupId,{imageRef,chainName})).filter(Boolean);
    const seen=new Set(),members=[],allowed=linkedMembers(w,reader),native=catalog.entries(w.id),excluded=sesumScopedExclusions(w,reader);
    if(groups.length)for(const g of groups)for(const m of g.members){
      const member=allowed.get(m.key);
      if(!member||seen.has(m.key)||nativeHoldsMember(member.product,m.key,w.id,native))continue;
      seen.add(m.key);members.push({...m,variant:g.name});
    }
    if(!groups.length)for(const e of catalog.entries(w.id)){
      if(e.status==='pending'||priceTooOld(e)||excluded.has(catalogKey(e)))continue;
      const unitPrice=e.status==='approved'&&e.priceFresh&&e.currentPrice&&e.packAmount?round(e.currentPrice/e.packAmount):null;
      members.push({key:`kassal:${e.store}:${e.id}`,status:e.status,reviewCurrent:e.status==='approved',name:e.name,brand:e.brand,store:chainName(e.store),image:imageRef(e.image),pack:e.packAmount,unit:e.unit,packPrice:e.currentPrice,unitPrice,oldUnitPrice:unitPrice===null&&e.status==='approved'&&e.currentPrice&&e.packAmount?round(e.currentPrice/e.packAmount):null,fresh:!!e.priceFresh,receiptAt:e.lastChecked,quality:null,nutritionLevel:null,value:null,note:e.status==='excluded'?e.equivalenceEvidence:null});
    }
    const keys=new Set(groups.map(g=>g.sharedKey));
    return {id,name:w.name,category:groups[0]?.category??null,unit:w.unit,inclusion:groups.length?groups.map(g=>g.name+': '+(Array.isArray(g.inclusion)?g.inclusion.join(' '):g.inclusion)).join(' '):w.family?.evidence??w.note??'Varer dere har gjennomgått for denne familien.',exclusions:groups.flatMap(g=>g.exclusions??[]),qualityBasis:groups[0]?.qualityBasis??null,comparisonBasis:groups[0]?.comparisonBasis??null,sharedKey:keys.size===1?[...keys][0]:null,qualityNote:groups[0]?.qualityNote??[],members,offers:explorerOffers().filter(o=>o.groups.includes(id)||groups.some(g=>o.groups.includes(g.id)))};
  }
  const categoryOffers=()=>{
    const byWatch=new Map(taxonomy.watchLinks(sesumFamilies()).map(l=>[l.watchId,l]));
    return explorerOffers().flatMap(o=>{
      const link=byWatch.get(o.watchId);
      // A watch covering several leaves does not place a specific flyer SKU.
      return link?.categories.length===1?[{...o,groups:[link.categories[0].groupId]}]:[];
    });
  };
  const rawExplorer=createLibraryExplorer({reader:taxonomy?taxonomy.reader:libReader,imageRef,chainName,ownStores:()=>['ODA_NO',...s.settings.stores.map(x=>x.chainCode).filter(Boolean)],status:()=>libraryPrices?.status?.()??'disabled',activeOffers:taxonomy?categoryOffers:explorerOffers,followed:taxonomy?()=>taxonomy.watchLinks(sesumFamilies()).filter(f=>f.categories.length).map(f=>({id:f.watchId,name:f.name,kind:'library',groups:f.categories.map(c=>c.groupId),members:[],stock:{known:false},prices:{},fromCategory:!!s.watches[f.watchId]?.followedCategory,away:awayOf(f.watchId)})):explorerFollowed,followedFamily:taxonomy?()=>null:followedFamily});
  // A family read also evaluates campaign exclusions. Those evaluations must
  // share the reader already selected for the family, rather than rebuilding
  // the complete catalogue once per source and watch. The context ends before
  // returning, so a later request sees changed receipts and review decisions.
  const explorer={...rawExplorer,family:id=>inReadContext(()=>{const result=rawExplorer.family(id);if(!result?.family)return result;const followers=explorerFollowers(String(id??''));return {...result,family:{...result.family,followers,unwanted:unwantedFor(followers.map(f=>f.watchId)),own:ownVariants(followers.map(f=>f.watchId))}};}),offers:()=>inReadContext(()=>rawExplorer.offers())};
  function librarySearch(...args){return inReadContext(()=>librarySearchInContext(...args));}
  function librarySearchInContext(query,limit=30) {
    const reader=libReader();if(!reader)throw Error('Produktbiblioteket er ikke tilgjengelig.');
    return reader.search(String(query??'').slice(0,200),Math.min(200,Number(limit)||30)).map(({key,product,groups,price})=>({productKey:key,name:product.name,brand:product.brand,store:product.store,ean:product.ean,canonicalPackAmount:product.pack,unit:product.unit,packDocumented:product.packKnown,groups,grossPackPrice:price.grossPackPrice,grossUnitPrice:price.directUnitVerified?price.grossUnitPrice:null,receiptAt:price.receiptAt,priceFresh:price.fresh}));
  }
  function agentLibrarySearch(query,options={}){return inReadContext(()=>{
    const reader=libReader();if(!reader)throw Error('Produktbiblioteket er ikke tilgjengelig.');
    const result=reader.searchPage(query,options);
    return {...result,items:result.items.map(({key,product,groups,price})=>({productKey:key,name:product.name,brand:product.brand,store:product.store,ean:product.ean,canonicalPackAmount:product.pack,unit:product.unit,packDocumented:product.packKnown,groups,grossPackPrice:price.grossPackPrice,grossUnitPrice:price.directUnitVerified?price.grossUnitPrice:null,receiptAt:price.receiptAt,priceFresh:price.fresh})),authority:'Candidate search only. Read the complete current product dossier and group rules before identity or equivalence decisions; no price or family approval is inferred.'};
  });}
  // Barcode lookups only name products the family's own review or an explicit
  // group link already covers. A scan is the family's action; nothing is guessed.
  function scanLookup(code) {
    const ean=String(code??'').replace(/\D/g,'');if(!/^\d{8,14}$/.test(ean))throw Error('Ugyldig strekkode.');
    const plain=ean.replace(/^0+/,''),found=new Map(),reader=libReader();
    const add=(w,packAmount,productName)=>{if(!(packAmount>0))return;const key=w.id+'|'+packAmount;if(!found.has(key))found.set(key,{watchId:w.id,name:w.name,unit:w.unit,packAmount,productName});};
    for(const e of catalog.entries())if(e.status==='approved'&&e.ean?.replace(/^0+/,'')===plain&&s.watches[e.watchId]&&!variablePack(e.name))add(s.watches[e.watchId],e.packAmount,e.name);
    let known=null;
    if(reader)for(const key of reader.byEan(ean)){
      const p=reader.product(key);known??=p.name;
      if(variablePack(p.name))continue;
      // A scanned product is in the family's hands; an old price says nothing about that.
      for(const w of Object.values(s.watches))if(linkedMembers(w,reader,{includeParked:true}).has(key)&&p.unit===w.unit)add(w,p.pack,p.name);
    }
    return {ean,options:[...found.values()],knownProduct:known};
  }
  function stockScan(input) {
    if(input.action==='undo'){
      const entry=s.scanLog.find(x=>x.id===input.id),w=entry&&s.watches[entry.watchId];if(!w)throw Error('Finner ikke skanningen.');
      if(w.stockAmount!==entry.after.amount||w.stockCheckedAt!==entry.after.checkedAt)throw Error('Lageret er endret etter skanningen. Juster varen direkte.');
      return update(()=>{w.stockAmount=entry.previous.amount;w.stockCheckedAt=entry.previous.checkedAt;w.stockPacks=entry.previous.packs;s.scanLog=s.scanLog.filter(x=>x!==entry);return {undone:true};});
    }
    const result=scanLookup(input.ean);
    if(input.action!=='apply')return result;
    const repeated=input.clientId&&s.scanLog.find(x=>x.clientId===input.clientId);if(repeated)return {saved:true,id:repeated.id,amount:repeated.after.amount};
    const option=result.options.find(x=>x.watchId===input.watchId&&x.packAmount===input.packAmount);if(!option)throw Error('Skanningen passer ikke denne varen.');
    const count=Number(input.count);if(!Number.isInteger(count)||!count||Math.abs(count)>24)throw Error('Ugyldig antall.');
    const w=s.watches[option.watchId],stock=estimateStock(w,rateOf(needOf(w,analysis())),now().getTime());
    if(count<0&&!stock.known)throw Error('Denne varen er ikke talt ennå. Tell den først.');
    return update(()=>{
      const previous={amount:w.stockAmount,checkedAt:w.stockCheckedAt,packs:w.stockPacks?{...w.stockPacks}:null};
      if(!stock.known)w.stockPacks={};
      if(w.stockPacks){addCounted(w,option.packAmount,count);const size=String(Math.round(option.packAmount*1000)/1000);if(w.stockPacks[size]<=0)delete w.stockPacks[size];}
      w.stockAmount=Math.max(0,round((stock.amount??0)+count*option.packAmount));w.stockCheckedAt=now().toISOString();delete w.stockEvidence;
      const id=randomUUID();s.scanLog.push({id,clientId:input.clientId??null,watchId:w.id,previous,after:{amount:w.stockAmount,checkedAt:w.stockCheckedAt},at:now().toISOString()});s.scanLog=s.scanLog.slice(-30);
      return {saved:true,id,amount:w.stockAmount,name:w.name,unit:w.unit};
    });
  }
  function cartReceipt(id,patch) {return update(()=>s.cartReceipts[id]={...(s.cartReceipts[id]??{}),...patch,id,updatedAt:now().toISOString()});}
  function sesumFamilies(...args){return inReadContext(()=>sesumFamiliesInContext(...args));}
  function sesumFamiliesInContext(familyId) {
    const reader=reviewedReader(),entries=catalog.entries();
    return Object.values(s.watches).filter(w=>w.enabled!==false&&(!familyId||w.id===familyId)).map(w=>{
      const members=reader?[...linkedMembers(w,reader,{allChains:true,includeParked:true,ignoreScopedExclusions:true}).values()]:[];
      const products=members.map(m=>({productKey:m.productKey,source:m.product.source??m.productKey.split(':')[0],store:m.product.store,id:m.product.id,name:m.product.name,brand:m.product.brand,ean:m.product.ean,canonicalPackAmount:m.product.pack,unit:m.product.unit,sourceFingerprint:m.product.sourceFingerprint,metadataFingerprint:m.product.metadataFingerprint??m.product.textHash,sourceUrl:m.product.sourceUrl,reviewCurrent:m.reviewCurrent,groupIds:reader.groupsOf(m.productKey).filter(g=>g.s==='approved'&&g.r).map(g=>g.groupId),rawPack:m.product.rawPack}));
      const native=entries.filter(e=>e.watchId===w.id&&e.status==='approved');
      for(const e of native)if(!products.some(p=>p.productKey===catalogKey(e)))products.push({productKey:catalogKey(e),source:'kassal',store:e.store,id:e.id,name:e.name,brand:e.brand,ean:e.ean,canonicalPackAmount:e.packAmount,unit:e.unit,metadataFingerprint:e.fingerprint,sourceUrl:e.sourceUrl,reviewCurrent:true,groupIds:[],rawPack:{weight:e.weight,weightUnit:e.weightUnit}});
      const concrete=products.filter(p=>p.source!=='sesum').map(p=>p.name.replace(/\b\d+\s*[x×]\s*/giu,' ').replace(/\b\d+(?:[.,]\d+)?\s*(?:kg|g|ml|cl|dl|l|stk)\b/giu,' ').replace(/\s+/g,' ').trim());
      const queries=[...new Set([w.name,...(w.queries??[]),...members.map(m=>reader.group(m.groupId)?.name),...concrete].filter(x=>typeof x==='string'&&x.trim()).map(x=>x.trim()))];
      return {familyId:w.id,name:w.name,unit:w.unit,enabled:true,queries,categoryRequirementsFingerprint:hash(JSON.stringify([w.name,w.unit,w.note,w.variants,w.family])),requirementsFingerprint:hash(JSON.stringify([w.name,w.unit,w.variants??[],w.family??null,products.filter(p=>p.source!=='sesum').map(p=>[p.productKey,p.metadataFingerprint]).sort()])),products};
    });
  }
  function sesumPlacementFamilies(){
    return readValue('sesum-placement-families',buildSesumPlacementFamilies);
  }
  function buildSesumPlacementFamilies(){
    const reader=libReader();
    const families=Object.values(s.watches).filter(w=>w.enabled!==false).map(w=>{
      const variants=(w.variants??[]).map(link=>{const group=reader?.group(link.groupId);return {groupId:link.groupId,groupFingerprint:group?.fingerprint??null,reviewedGroupFingerprint:link.groupFingerprint,requires:[...(link.requires??[])].sort(),brands:[...(link.brands??[])].map(normalized).sort(),excludeProductKeys:[...(link.excludeProductKeys??[])].sort(),group:group?{name:group.name,unit:group.unit,inclusion:group.inclusion,exclusions:group.exclusions,comparisonBasis:group.comparisonBasis}:null,...(link.scopeCoverage?{scopeCoverage:structuredClone(link.scopeCoverage)}:{})};}).sort((a,b)=>a.groupId.localeCompare(b.groupId));
      const decision=w.family?{kind:w.family.kind,...(w.family.kind==='own'?{evidence:w.family.evidence}:{} )}:null;
      for(const variant of variants)if(variant.scopeCoverage)variant.scopeCoverageCurrent=scopeCoverageCurrent(variant,variants,id=>reader?.group(id));
      const criteria={familyId:w.id,name:w.name,unit:w.unit,note:w.note??'',decision,variants};
      const familyFingerprint=hash(JSON.stringify({...criteria,variants:effectiveScopeVariants(variants,id=>reader?.group(id))})),fullFingerprint=hash(JSON.stringify({...criteria,variants:variants.map(({scopeCoverage,scopeCoverageCurrent,...v})=>v)}));
      return {...criteria,familyFingerprint,...(familyFingerprint!==fullFingerprint?{equivalentFamilyFingerprints:[fullFingerprint]}:{})};
    }).sort((a,b)=>a.familyId.localeCompare(b.familyId));
    return {families,familySetFingerprint:hash(JSON.stringify(families.map(f=>[f.familyId,f.familyFingerprint])))};
  }
  function sesumResearchedFamilyIds(source,families=sesumPlacementFamilies().families){
    const current=new Map(families.map(f=>[f.familyId,new Set([f.familyFingerprint,...(f.equivalentFamilyFingerprints??[])])]));
    const own=s.sesumPlacementTargets[source.sourceKey],record=source.sourceKey.startsWith('sesum-product:')?null:sesumPrices.sourceRecord(source.sourceKey),neutral=record?sesumCatalogue.record('sesum-product:'+record.source.id):null;
    const reviews=[...(own?.sourceFingerprint===source.sourceFingerprint?[own]:[]),...(neutral&&sesumCatalogue.current(record.source)&&s.sesumPlacementTargets[neutral.sourceKey]?.sourceFingerprint===neutral.sourceFingerprint?[s.sesumPlacementTargets[neutral.sourceKey]]:[])];
    return [...new Set(reviews.flatMap(review=>review.targets.filter(target=>current.get(target.familyId)?.has(target.familyFingerprint)).map(target=>target.familyId)))];
  }
  function sesumEffectiveFamilyIds(source,families){const prior=Object.entries(s.sesumFamilyReviews[source.sourceKey]??{}).filter(([id,row])=>s.watches[id]?.enabled!==false&&s.watches[id]&&(row.status==='excluded'||row.holdExcluded===true)).map(([id])=>id);return [...new Set([...source.familyIds,...sesumResearchedFamilyIds(source,families),...prior])];}
  function currentSesumPlacement(source,semantic,registrationFingerprint){
    return placementProof(placementUnitSource(source),semantic.familySetFingerprint,registrationFingerprint,s.sesumPlacementReviews[source.sourceKey],s.sesumPlacementReviewHistory,semantic.families,sesumFamilyBasisIndex());
  }
  function sesumFamilyBasisIndex(){return readValue('sesum-family-proof-bases',()=>familyBasisIndex([...Object.values(s.sesumPlacementReviews),...(s.sesumPlacementReviewHistory??[])]));}
  function placementUnitSource(source){const approved=sesumResearches().get(source.sourceKey);return approved?.sourceFingerprint===source.sourceFingerprint?{...source,placementUnit:approved.unit}:source;}
  function sesumResearchFamilyIds(source,semantic,registrationFingerprint){
    const review=currentSesumPlacement(source,semantic,registrationFingerprint);
    const targets=review?.status==='reviewed'&&review.reviewedAllFamilies===true&&Array.isArray(review.targets)?review.targets.map(target=>target.familyId):[];
    // Keep exclusions as price holds, not new research against every old OR
    // hint. Revisit one only for an actual current target or reviewed variant.
    const researched=sesumResearchedFamilyIds(source,semantic.families);
    const intended=id=>researched.includes(id)||(s.watches[id]?.variants??[]).some(v=>(source.groups??[]).some(g=>g.groupId===v.groupId))||catalog.entries(id).some(e=>e.status==='approved'&&catalogKey(e)===source.productKey);
    const prior=Object.entries(s.sesumFamilyReviews[source.sourceKey]??{}).filter(([id,row])=>row.status==='blocked'||row.holdExcluded===true||row.status==='excluded'&&intended(id)).map(([id])=>id);
    return [...new Set([...targets,...prior])].filter(id=>s.watches[id]&&s.watches[id].enabled!==false);
  }
  const sesumSubjectRecord=key=>key?.startsWith('sesum-product:')?sesumCatalogue.record(key):sesumPrices.sourceRecord(key);
  function sesumPlacementSubjects(reader,chains){
    return readValue('sesum-placement-subjects',()=>{
    const real=sesumPrices.sourceSummaries().filter(source=>chains.has(source.store)&&sesumCatalogue.researchable(sesumPrices.sourceRecord(source.sourceKey).source)&&(!source.receiptAt||withinPriceHorizon(source.receiptAt,now().getTime(),reader?.horizonDays)));
    const ids=new Set(real.map(source=>sesumPrices.sourceRecord(source.sourceKey).source.id));
    return [...real,...sesumCatalogue.summaries().filter(source=>!source.parked&&!ids.has(sesumCatalogue.record(source.sourceKey).source.id))];
    });
  }
  function sesumPlacement(...args){return inReadContext(()=>sesumPlacementInContext(...args));}
  function sesumPlacementInContext(sourceKey){
    return readValue('sesum-placement',()=>{const result=buildSesumPlacement(sourceKey);for(const item of result.items)item.reviewDelta=placementDelta(placementUnitSource(item),item.registrationFingerprint,s.sesumPlacementReviews[item.sourceKey],result.families,sesumFamilyBasisIndex());return result;},[sourceKey]);
  }
  function buildSesumPlacement(sourceKey){
    const semantic=sesumPlacementFamilies(),reader=libReader(),research=sesumResearches(reader),chains=linkChains(),items=[];
    for(const source of sesumPlacementSubjects(reader,chains)){
      if(assortment.config.enabled&&!source.familyIds.length&&!s.sesumPlacementReviews[source.sourceKey])continue;
      if(sourceKey&&source.sourceKey!==sourceKey)continue;
      const receiptAt=reader?.quote(source.sourceKey)?.price.receiptAt??source.receiptAt;
      if(receiptAt&&!withinPriceHorizon(receiptAt,now().getTime(),reader?.horizonDays))continue;
      const registrationFingerprint=research.get(source.sourceKey)?.registrationFingerprint??null,proof=currentSesumPlacement(source,semantic,registrationFingerprint),review=proof??s.sesumPlacementReviews[source.sourceKey];
      const current=!!proof;
      items.push({...source,rawFamilyIds:[...source.familyIds],researchedFamilyIds:[...new Set([...sesumResearchedFamilyIds(source,semantic.families),...(current?review.targets.map(t=>t.familyId):[])])],registrationFingerprint,familySetFingerprint:semantic.familySetFingerprint,fingerprint:hash(JSON.stringify([source.sourceKey,source.sourceFingerprint,registrationFingerprint,semantic.familySetFingerprint])),status:current?review.status:'pending',reason:current?review.reason??null:'review-all-active-family-placement',retryAt:current?review.retryAt??null:null,review:review?structuredClone(review):null,...(sourceKey?{source:sesumSubjectRecord(source.sourceKey).source,registration:source.kind==='catalogue'?null:discovery.record(source.sourceKey)}:{})});
    }
    const knownEans=readValue('sesum-placement-known-eans',()=>new Set(sesumFamilies().flatMap(f=>f.products.filter(p=>p.source!=='sesum'&&p.reviewCurrent).flatMap(p=>Array.isArray(p.ean)?p.ean:p.ean?[p.ean]:[]))));
    const scopeFor=readValue('sesum-placement-router',()=>createResearchScope(semantic.families,sesumResearchTerms())),maxAge=sesumResearchMaxPriceAgeHours(),freshIds=new Set(items.filter(i=>i.receiptAt&&now().getTime()-Date.parse(i.receiptAt)>=0&&now().getTime()-Date.parse(i.receiptAt)<=maxAge*3600000).map(i=>sesumSubjectRecord(i.sourceKey).source.id));
    for(const item of items){item.discoveryScope=scopeFor(item);const raw=sesumSubjectRecord(item.sourceKey).source;if((raw.ean??[]).some(e=>knownEans.has(e)))item.discoveryScope={...item.discoveryScope,candidate:true,reason:'reviewed-identity-candidate',reviewedIdentityCandidate:true,retainedKnownResearch:true};if(item.registrationFingerprint||item.researchedFamilyIds.length||item.review?.targets?.length||item.status==='blocked')item.discoveryScope={...item.discoveryScope,candidate:true,retainedKnownResearch:true};if(Number.isFinite(maxAge)&&maxAge>0&&item.discoveryScope.candidate&&!item.discoveryScope.retainedKnownResearch&&!freshIds.has(sesumSubjectRecord(item.sourceKey).source.id))item.discoveryScope={...item.discoveryScope,candidate:false,reason:'await-current-price'};}
    return {...semantic,items,total:items.length,hasMore:false,scope:{mode:sourceKey?'exact-source':'all-active-sources',sourceKey:sourceKey??null}};
  }
  function sesumPlacementWork({all=false}={}){
    const rows=sesumPlacement().items.filter(item=>!['reviewed','no-active-family'].includes(item.status)&&(all||item.status!=='blocked'||!item.retryAt||Date.parse(item.retryAt)<=now().getTime()));
    const rank=i=>i.discoveryScope.candidate?0:i.discoveryScope.reason==='await-current-price'?1:2;rows.sort((a,b)=>rank(a)-rank(b));
    const registrations=sesumResearches();
    return groupPlacementWork(rows,item=>{const r=registrations.get(item.sourceKey);return item.registrationFingerprint&&!r?item.sourceKey:JSON.stringify([sesumCatalogueFingerprint(sesumSubjectRecord(item.sourceKey).source),r?[r.productKey,r.productFingerprint,r.packAmount,r.unit,r.groups]:null,item.status,item.retryAt]);}).map(item=>{const project=({sourceKey,sourceFingerprint,registrationFingerprint,familySetFingerprint,fingerprint,status,reason,retryAt,discoveryScope})=>({do:'shopping-sesum-placement-review',sourceKey,sourceFingerprint,registrationFingerprint,familySetFingerprint,fingerprint,status,reason,retryAt,discoveryScope});return {...project(item),...(item.relatedSources.length?{relatedSources:item.relatedSources.map(project),sourceCount:item.sourceCount,fingerprint:hash(JSON.stringify([item.fingerprint,item.relatedSources.map(r=>r.fingerprint)]))}:{} )};});
  }
  function sesumPlacementReview(input,{dryRun=false}={}){
    if(!['reviewed','no-active-family','blocked','reopen'].includes(input.status))throw Error('Ugyldig global familievurdering.');
    const data=sesumPlacement(input.sourceKey),source=data.items.find(item=>item.sourceKey===input.sourceKey);
    if(!source||input.sourceFingerprint!==source.sourceFingerprint||(input.registrationFingerprint??null)!==source.registrationFingerprint||input.familySetFingerprint!==data.familySetFingerprint)throw Error('Kildevare, produktgrunnlag eller aktivt familiesett er endret; les gjeldende plassering.');
    const checkedText=(value,label,min=20,field=label)=>{if(typeof value!=='string'||value.trim().length<min||value.length>6000)throw Error(`${label}${field===label?'':' ('+field+')'} krever konkret belegg på ${min}–6000 tegn; mottatt type=${typeof value}, lengde=${typeof value==='string'?value.trim().length:0}. Rett dette feltet fra faktisk lest belegg; en feltfeil er ikke manglende produktbelegg.`);return value.trim();};
    const approved=source.kind==='catalogue'?null:sesumPrices.approvedSource(source.sourceKey),reader=libReader(),product=approved?reader?.product(source.sourceKey):null,raw=sesumSubjectRecord(source.sourceKey).source;
    const measure=countedPackage(raw,input.countedPack,{packAmount:input.countedPack?.packAmount,unit:input.countedPack?.unit,fixedPackVerified:input.fixedPackVerified,at:now().getTime()});
    if(measure&&approved&&(measure.unit!==approved.unit||Math.abs(measure.packAmount-approved.packAmount)>1e-6*Math.max(measure.packAmount,approved.packAmount)))throw Error('Pakningsmålet motsier gjeldende gjennomgått produktgrunnlag; gjennomgå identiteten før ny plassering.');
    const knownUnit=approved?.unit??({g:'kg',kg:'kg',ml:'l',l:'l',liter:'l',stk:'stk',pcs:'stk',m:'m'}[String(raw.weightUnit??'').toLowerCase()]??null);
    const record={sourceKey:source.sourceKey,sourceFingerprint:source.sourceFingerprint,registrationFingerprint:source.registrationFingerprint,familySetFingerprint:data.familySetFingerprint,status:input.status,evidence:checkedText(input.evidence,'Plasseringsvurderingen',10,'input.evidence'),reviewedAt:now().toISOString(),targets:[]};
    if(measure){record.countedPack=measure;if(input.fixedPackVerified===true)record.fixedPackVerified=true;}
    if(['reviewed','no-active-family'].includes(input.status)){
      if(input.reviewedAllFamilies!==true)throw Error('Hele det gjeldende aktive familiesettet må være faktisk gjennomgått.');
      record.reviewedAllFamilies=true;record.scopeEvidence=checkedText(input.scopeEvidence,'Hele familiesettet',20,'input.scopeEvidence');
      record.familyProofVersion=1;record.reviewedFamilies=data.families.map(({familyId,familyFingerprint})=>({familyId,familyFingerprint}));
      if(input.reviewedFamilyIds!==undefined){
        const delta=source.reviewDelta;
        if(!Array.isArray(input.reviewedFamilyIds)||input.reviewedFamilyIds.length!==new Set(input.reviewedFamilyIds).size||delta.familiesToReview.some(id=>!input.reviewedFamilyIds.includes(id))||input.reviewedFamilyIds.some(id=>!delta.familiesToReview.includes(id)))throw Error('Gjennomgå alle og bare endrede/nye familier fra reviewDelta.');
        if(!Array.isArray(input.targets)||input.targets.some(t=>!input.reviewedFamilyIds.includes(t.familyId)))throw Error('Inkrementelle targets må tilhøre de gjennomgåtte familiene.');
        input={...input,targets:[...delta.retainedTargets,...input.targets]};
      }
      if(!Array.isArray(input.targets)||input.targets.length>data.families.length)throw Error('Oppgi eksplisitt targets for det gjennomgåtte familiesettet.');
      const seen=new Set(),families=new Map(data.families.map(f=>[f.familyId,f]));
      record.targets=input.targets.map(target=>{
        const family=families.get(target?.familyId);if(!family||seen.has(family.familyId)||target.familyFingerprint!==family.familyFingerprint)throw Error('En valgt families faktiske kriterier er endret eller ukjent.');
        const countNeedsMeasure=!approved&&measure?.unit===family.unit;
        if(knownUnit&&knownUnit!==family.unit&&!countNeedsMeasure)throw Error('Kildens dokumenterte mengdeenhet stemmer ikke med forskningsfamilien.'+(!approved&&knownUnit==='stk'&&['kg','l'].includes(family.unit)?' En fast antallspakke trenger countedPack med faktisk primærbelegg for hele pakkens netto kg/l, aldri vekt gjettet fra navnet.':!approved&&knownUnit==='m'&&family.unit==='stk'?' En fast meterpakke trenger countedPack med rule:measured-package-count-v1 og faktisk primærbelegg for samme hele pakkes meter og antall; aldri antall gjettet fra navn eller ark.':''));
        if(sesumFamilyDecision(source,family.familyId,sesumRequirements(family.familyId),source.registrationFingerprint)?.status==='excluded')throw Error('Denne kildevaren har et gjeldende konkret familieavslag; vurder og gjenåpne det eksplisitt før ny positiv plassering.');
        if(product&&family.variants.length&&family.variants.every(variant=>(variant.brands.length&&!variant.brands.some(brand=>normalized(product.brand).includes(brand)))||variant.requires.some(key=>product.attributes?.[key]!==true)))throw Error('Gjeldende gjennomgått produkt oppfyller ikke familiens merke-/egenskapskrav; manglende fakta må avklares.');
        seen.add(family.familyId);return {familyId:family.familyId,familyFingerprint:family.familyFingerprint,equivalenceEvidence:checkedText(target.equivalenceEvidence,'Konkret ekvivalens mot familiens krav',20,'input.targets[].equivalenceEvidence'),...(countNeedsMeasure?{countedPackReviewed:true}:{})};
      });
      if(input.status==='reviewed'&&!record.targets.length)throw Error('En positiv plassering krever minst én konkret gjennomgått familie.');
      if(input.status==='no-active-family'){
        if(record.targets.length||input.noActiveFamilyVerified!==true)throw Error('Ingen aktiv familie krever et eksplisitt bekreftet, tomt resultat.');
        if(approved){
          const native=catalog.entries();
          for(const family of data.families){
            const w=s.watches[family.familyId],anchor=product.nativeIdentity?.key??product.donorProductKey??approved.productKey,entry=native.find(e=>e.watchId===w.id&&catalogKey(e)===anchor),held=nativeHoldsMember(product,source.sourceKey,w.id,entry?[entry]:[])||scopedProductHeld(sesumScopedExclusions(w,reader),product,source.sourceKey);
            const own=entry?.status==='approved'&&entry.store===approved.source.store&&entry.unit===w.unit&&Math.abs(entry.packAmount-approved.packAmount)<=1e-6*Math.max(entry.packAmount,approved.packAmount);
            if(!held&&(linkedMembers(w,reader,{includeParked:true}).has(source.sourceKey)||own))throw Error('Kildevaren er allerede faktisk godkjent i en aktiv familie; ingen-aktiv-familie er ikke et gyldig resultat.');
          }
        }
        record.noActiveFamilyVerified=true;record.reason=checkedText(input.reason,'Påvist fravær av relevant aktiv familie',20,'input.reason');
      }
    }else if(input.status==='blocked'){
      record.reason=checkedText(input.reason,'Manglende plasseringsbelegg',20,'input.reason');record.retryAt=input.retryAt??new Date(now().getTime()+6*3600000).toISOString();
      if(!Number.isFinite(Date.parse(record.retryAt))||Date.parse(record.retryAt)<=now().getTime()||Date.parse(record.retryAt)>now().getTime()+7*86400000)throw Error('Ny plasseringsvurdering må være innen sju dager og i fremtiden.');
    }
    if(dryRun)return record;
    return update(()=>{
      const previous=s.sesumPlacementReviews[source.sourceKey],same=value=>JSON.stringify(Object.fromEntries(Object.entries(value).filter(([key])=>key!=='reviewedAt')));
      if(previous&&input.status!=='reopen'&&same(previous)===same(record))return structuredClone(previous);
      if(previous)(s.sesumPlacementReviewHistory??=[]).push({...structuredClone(previous),historyProofVersion:2});
      if(input.status==='reopen')(s.sesumPlacementReviewHistory??=[]).push({...record,historyProofVersion:2});
      if(input.status==='reopen')delete s.sesumPlacementReviews[source.sourceKey];else s.sesumPlacementReviews[source.sourceKey]=record;
      if(['reviewed','no-active-family'].includes(input.status))s.sesumPlacementTargets[source.sourceKey]={sourceFingerprint:source.sourceFingerprint,targets:structuredClone(record.targets)};
      return record;
    });
  }
  const sesumRequirements=familyId=>new Map(sesumPlacementFamilies().families.filter(f=>!familyId||f.familyId===familyId).map(f=>[f.familyId,f.familyFingerprint]));
  function sesumCatalogueWork({all=false}={}){
    return sesumPlacement().items.filter(item=>item.kind==='catalogue'&&item.status==='reviewed'&&item.researchedFamilyIds.length).map(item=>{
      const fingerprint=hash(JSON.stringify([item.sourceFingerprint,item.familySetFingerprint,item.review.targets])),prior=s.sesumCatalogueReviews[item.sourceKey],current=prior?.fingerprint===fingerprint;
      return {do:'shopping-sesum-catalog-review',sourceKey:item.sourceKey,sourceFingerprint:item.sourceFingerprint,familySetFingerprint:item.familySetFingerprint,fingerprint,familyIds:[...item.researchedFamilyIds],rawFamilyIds:[...item.rawFamilyIds],ageStatus:item.ageStatus,receiptAt:item.receiptAt,status:current&&prior.status==='pending'?'pending':'blocked',reason:current?prior.reason:'missing-configured-chain-price',retryAt:current?prior.retryAt:new Date(Date.parse(item.review.reviewedAt)+6*3600000).toISOString()};
    }).filter(item=>all||item.status!=='blocked'||Date.parse(item.retryAt)<=now().getTime());
  }
  function sesumCatalogueReview(input){
    const item=sesumCatalogueWork({all:true}).find(row=>row.sourceKey===input.sourceKey);
    if(!item||item.sourceFingerprint!==input.sourceFingerprint||item.familySetFingerprint!==input.familySetFingerprint||!['blocked','reopen'].includes(input.status))throw Error('Katalogvarens metadata, familiesett eller kjedegrunnlag er endret; les gjeldende plassering.');
    if(typeof input.evidence!=='string'||input.evidence.trim().length<20||input.evidence.length>6000||typeof input.reason!=='string'||input.reason.trim().length<10||input.reason.length>6000)throw Error('Konkret faktisk forskningsbelegg og manglende kjede-/prisgrunnlag kreves.');
    const retryAt=input.status==='reopen'?null:input.retryAt??new Date(now().getTime()+6*3600000).toISOString();
    if(retryAt!==null&&(!Number.isFinite(Date.parse(retryAt))||Date.parse(retryAt)<=now().getTime()||Date.parse(retryAt)>now().getTime()+7*86400000))throw Error('Nytt katalogforsøk må være innen sju dager og i fremtiden.');
    return update(()=>s.sesumCatalogueReviews[item.sourceKey]={sourceKey:item.sourceKey,sourceFingerprint:item.sourceFingerprint,familySetFingerprint:item.familySetFingerprint,fingerprint:item.fingerprint,status:input.status==='reopen'?'pending':'blocked',reason:input.reason.trim(),evidence:input.evidence.trim(),retryAt,reviewedAt:now().toISOString()});
  }
  function sesumReceivePrices(input){const metadata=sesumCatalogue.prepare(input),result=sesumPrices.ingest(input);sesumCatalogue.apply(metadata);return {...result,catalogueObserved:metadata.length};}
  function scopedProductHeld(excluded,p,key){
    return [key,...[p.nativeIdentity?.key,p.donorProductKey].filter(alias=>alias?.split(':')[1]===p.store)].some(alias=>excluded.has(alias));
  }
  function sesumScopedExclusions(w,reader,approvedByKey=null){
    const reviews=Object.entries(s.sesumFamilyReviews).filter(([,rows])=>rows[w.id]?.status==='excluded'||rows[w.id]?.holdExcluded===true),excluded=new Set();
    if(!reviews.length||!reader)return excluded;
    for(const [sourceKey] of reviews){
      const approved=approvedByKey?approvedByKey.get(sourceKey):sesumPrices.approvedSource(sourceKey),source=approved??sesumPrices.sourceRecord(sourceKey);if(!source)continue;
      excluded.add(sourceKey);
      const actualAt=source.price?.observedAt??source.receipt?.observedAt;
      if(!approved&&actualAt&&!withinPriceHorizon(actualAt,now().getTime(),reader.horizonDays))continue;
      const p=reader.product(sourceKey),reference=sesumPrices.identityReference(sourceKey),registered=s.sesumDiscovery.records?.[sourceKey];
      for(const alias of [p?.nativeIdentity?.key,p?.donorProductKey,reference?.productKey,registered?.nativeIdentity?.key])if(alias?.split(':')[1]===source.source.store)excluded.add(alias);
    }
    return excluded;
  }
  function quarantineScopedMarket(w,excluded){
    const basis=s.priceHistoryBasis[w.id],market=w.marketCalibration;
    if(![...(basis?.products??[]),...(market?.products??[])].some(p=>excluded.has(catalogKey(p))))return;
    const series=s.priceHistory[w.id]??{},automatic=!w.manualLimits&&w.priceGuide?.evidence?.startsWith('Kassal-markedshistorikk:')===true;
    const automaticGuide=automatic?{priceGuide:structuredClone(w.priceGuide),targetPrice:w.targetPrice??null,excellentPrice:w.excellentPrice??null}:null;
    if(Object.keys(series).length||automaticGuide)(s.priceHistoryArchive[w.id]??=[]).push({archivedAt:now().toISOString(),reason:'scoped-family-exclusion',basis:structuredClone(basis??null),series:structuredClone(series),marketCalibration:structuredClone(market??null),...(automaticGuide?{automaticGuide}:{})});
    s.priceHistory[w.id]={};delete s.priceHistoryBasis[w.id];
    if(automatic){w.priceGuide=null;w.targetPrice=null;w.excellentPrice=null;}
    if(market)w.marketCalibration={...market,status:'needs-review',fallback:{status:'needs-review',reason:'scoped-family-exclusion',automaticGuideQuarantined:automatic}};
  }
  function sesumResearch(source,reader){
    const groups=reader.groupsOf(source.sourceKey).filter(m=>m.s==='approved'&&m.r).map(m=>({groupId:m.groupId,groupFingerprint:reader.group(m.groupId).fingerprint})).sort((a,b)=>a.groupId.localeCompare(b.groupId));
    const registrationFingerprint=hash(JSON.stringify([source.sourceFingerprint,source.productKey,source.productFingerprint,groups]));
    return {...source,groups,registrationFingerprint};
  }
  function sesumResearches(reader=libReader()){
    return readValue('sesum-researches',()=>buildSesumResearches(reader),[reader]);
  }
  function buildSesumResearches(reader){
    if(!reader)return new Map();
    return new Map(sesumPrices.approvedSources().map(source=>[source.sourceKey,sesumResearch(source,reader)]));
  }
  function sesumFamilyContexts(){
    return readValue('sesum-family-contexts',buildSesumFamilyContexts);
  }
  function buildSesumFamilyContexts(){
    const reader=libReader(),sources=sesumResearches(reader),requirements=sesumRequirements(),native=catalog.entries(),semantic=sesumPlacementFamilies(),result=[];
    if(!reader||!sources.size)return result;
    const nativeByKey=new Map(native.map(e=>[e.watchId+'\0'+catalogKey(e),e])),chains=linkChains(),membersByFamily=new Map(),exclusionsByFamily=new Map();
    for(const source of sources.values()){
      if(!sesumCatalogue.researchable(source.source))continue;
      const p=reader.product(source.sourceKey),receiptAt=reader.quote(source.sourceKey)?.price.receiptAt??source.receipt.observedAt;
      if(!p||!chains.has(source.source.store)||receiptAt&&!withinPriceHorizon(receiptAt,now().getTime(),reader.horizonDays))continue;
      for(const familyId of sesumResearchFamilyIds(source,semantic,source.registrationFingerprint)){
        const w=s.watches[familyId];if(!w||w.enabled===false)continue;
        const decision=sesumFamilyDecision(source,familyId,requirements,source.registrationFingerprint);
        if(decision?.status==='excluded')continue;
        if(!exclusionsByFamily.has(familyId))exclusionsByFamily.set(familyId,sesumScopedExclusions(w,reader,sources));
        if(!membersByFamily.has(familyId))membersByFamily.set(familyId,linkedMembers(w,reader,{includeParked:true,excludedSet:exclusionsByFamily.get(familyId)}));
        const anchor=p.nativeIdentity?.key??p.donorProductKey??source.productKey,entry=nativeByKey.get(familyId+'\0'+anchor),held=nativeHoldsMember(p,source.sourceKey,familyId,entry?[entry]:[])||scopedProductHeld(exclusionsByFamily.get(familyId),p,source.sourceKey);
        const own=entry?.status==='approved'&&entry.store===source.source.store&&entry.unit===w.unit&&Math.abs(entry.packAmount-source.packAmount)<=1e-6*Math.max(entry.packAmount,source.packAmount);
        if(!held&&(membersByFamily.get(familyId).has(source.sourceKey)||own))continue;
        result.push({do:'shopping-sesum-family-review',sourceKey:source.sourceKey,sourceFingerprint:source.sourceFingerprint,registrationFingerprint:source.registrationFingerprint,watchId:familyId,watchName:w.name,familyId,familyName:w.name,familyDecisionKind:w.family?.kind??'undecided',familyFingerprint:requirements.get(familyId),fingerprint:hash(JSON.stringify([source.registrationFingerprint,requirements.get(familyId)])),groups:source.groups,status:decision?.status==='blocked'?'blocked':'pending',reason:decision?.reason??(held?'review-prior-family-exclusion':'review-new-family-membership'),retryAt:decision?.retryAt??null});
      }
    }
    return result;
  }
  function sesumFamilyWork({all=false}={}){
    return sesumFamilyContexts().filter(item=>all||item.status!=='blocked'||!item.retryAt||Date.parse(item.retryAt)<=now().getTime());
  }
  const campaignKey=(sourceKey,familyId)=>sourceKey+'\0'+familyId;
  function sesumCampaignContexts(){
    return readValue('sesum-campaign-contexts',buildSesumCampaignContexts);
  }
  function buildSesumCampaignContexts(){
    const claimedSources=new Set(Object.values(s.offers).map(offer=>offer.sesumCampaign?.sourceKey).filter(Boolean));
    const reader=libReader(),requirements=sesumRequirements(),native=catalog.entries(),research=sesumResearches(reader),sources=[...research.values()].filter(source=>source.packAmount>0&&(source.receipt.isPromo===true||source.receipt.promotion!=null||claimedSources.has(source.sourceKey))),result=new Map();
    if(!reader)return result;
    const nativeByKey=new Map(native.map(e=>[e.watchId+'\0'+catalogKey(e),e]));
    for(const w of Object.values(s.watches)){
      if(w.enabled===false)continue;
      const excluded=sesumScopedExclusions(w,reader,research),members=linkedMembers(w,reader,{excludedSet:excluded});
      for(const source of sources){
        const p=reader.product(source.sourceKey),stores=s.settings.stores.filter(store=>store.chainCode===source.source.store);
        if(!p||!stores.length||p.unit!==w.unit||reader.active?.(source.sourceKey)===false||sesumFamilyDecision(source,w.id,requirements,source.registrationFingerprint)?.status==='excluded')continue;
        const anchor=p.nativeIdentity?.key??p.donorProductKey??source.productKey,entry=nativeByKey.get(w.id+'\0'+anchor);
        if(nativeHoldsMember(p,source.sourceKey,w.id,entry?[entry]:[])||scopedProductHeld(excluded,p,source.sourceKey))continue;
        const own=entry?.status==='approved'&&entry.store===source.source.store&&entry.unit===w.unit&&Math.abs(entry.packAmount-source.packAmount)<=1e-6*Math.max(entry.packAmount,source.packAmount);
        if(!members.has(source.sourceKey)&&!own)continue;
        const context={...source,familyId:w.id,familyName:w.name,familyFingerprint:requirements.get(w.id),storeIds:stores.map(store=>store.id)};
        context.campaignFingerprint=campaignFingerprint(context);result.set(campaignKey(source.sourceKey,w.id),context);
      }
    }
    return result;
  }
  const currentCampaignReview=(review,context)=>review&&review.sourceFingerprint===context.sourceFingerprint&&review.familyFingerprint===context.familyFingerprint&&review.campaignFingerprint===context.campaignFingerprint;
  function campaignOfferState(offer,contexts){
    const claim=offer.sesumCampaign;if(!claim)return isSesumSource(offer.sourceUrl)?'sesum-offer-needs-review':null;
    const context=(contexts??sesumCampaignContexts()).get(campaignKey(claim.sourceKey,offer.watchId)),review=s.sesumOfferReviews[campaignKey(claim.sourceKey,offer.watchId)];
    if(!context||claim.sourceFingerprint!==context.sourceFingerprint||claim.familyFingerprint!==context.familyFingerprint||claim.campaignFingerprint!==context.campaignFingerprint)return 'sesum-campaign-changed';
    const store=s.settings.stores.find(s=>s.id===offer.storeId);
    if(!currentCampaignReview(review,context)||review.status!=='registered'||review.offerId!==offer.id||!store||store.chainCode!==context.source.store||review.offerTermsFingerprint!==offerTermsFingerprint(offer,store.chainCode))return 'sesum-offer-needs-review';
    const freshProof=offer.campaignFreshProof?.offerTermsFingerprint===review.offerTermsFingerprint&&offer.campaignFreshProof.sourceUrl===offer.sourceUrl?Date.parse(offer.campaignFreshProof.observedAt):0;
    if(!Number.isFinite(Date.parse(review.latestPrimaryReadAt))||Date.parse(offer.observedAt)>Math.max(Date.parse(review.latestPrimaryReadAt),freshProof))return 'sesum-offer-missing-primary-proof';
    if(!recentRead(offer.observedAt))return 'stale-sesum-offer-proof';
    if(offer.memberOnly&&!store.memberEligible)return 'member';
    return null;
  }
  function sesumOfferCandidates(...args){return inReadContext(()=>sesumOfferCandidatesInContext(...args));}
  function sesumOfferCandidatesInContext(familyId){
    const contexts=sesumCampaignContexts(),today=shoppingDay(now()),items=[];
    for(const context of contexts.values()){
      if(familyId&&context.familyId!==familyId)continue;
      const review=s.sesumOfferReviews[campaignKey(context.sourceKey,context.familyId)],linked=Object.values(s.offers).filter(o=>o.watchId===context.familyId&&o.sesumCampaign?.sourceKey===context.sourceKey);
      if(context.receipt.isPromo!==true&&context.receipt.promotion==null&&!linked.length)continue;
      const current=currentCampaignReview(review,context),offer=current&&review.offerId?s.offers[review.offerId]:null,hold=offer?campaignOfferState(offer,contexts):null,claim=offer?.sesumCampaign;
      const bound=claim?.sourceKey===context.sourceKey&&offer.watchId===context.familyId&&claim.sourceFingerprint===context.sourceFingerprint&&claim.familyFingerprint===context.familyFingerprint&&claim.campaignFingerprint===context.campaignFingerprint;
      const settled=current&&(review.status==='not-actionable'||review.status==='registered'&&offer&&bound&&(offer.validTo<today||hold===null||hold==='member'));
      const chain=offer?s.settings.stores.find(s=>s.id===offer.storeId)?.chainCode:null;
      items.push({...structuredClone(context),status:settled?review.status:current&&review.status==='blocked'?'blocked':'pending',reason:settled?null:hold??(current&&review.status==='blocked'?review.reason:'review-campaign-conditions'),review:review?structuredClone(review):null,offerId:offer?.id??null,offerTermsFingerprint:offer&&chain===context.source.store?offerTermsFingerprint(offer,chain):null});
    }
    return {items};
  }
  function sesumOfferWork({all=false}={}){
    const at=now().getTime();
    return sesumOfferCandidates().items.filter(item=>!['registered','not-actionable'].includes(item.status)&&(all||item.status!=='blocked'||!item.review.retryAt||Date.parse(item.review.retryAt)<=at)).map(item=>({do:'shopping-sesum-offer-review',watchId:item.familyId,familyId:item.familyId,familyName:item.familyName,sourceKey:item.sourceKey,sourceFingerprint:item.sourceFingerprint,familyFingerprint:item.familyFingerprint,campaignFingerprint:item.campaignFingerprint,offerTermsFingerprint:item.offerTermsFingerprint,status:item.status,reason:item.reason,retryAt:item.review?.retryAt??null}));
  }
  function sesumOfferReview(...args){return inReadContext(()=>sesumOfferReviewInContext(...args));}
  function sesumOfferReviewInContext(input){
    if(!input||!['registered','not-actionable','blocked'].includes(input.status))throw Error('Ugyldig Sesum-tilbudsvurdering.');
    if(input.inclusiveEndOfDayVerified!==undefined&&(input.inclusiveEndOfDayVerified!==true||input.status!=='registered'))throw Error('Inkludert sluttdag krever uttrykkelig true ved registrering av primærbekreftet tilbud.');
    const context=sesumCampaignContexts().get(campaignKey(input.sourceKey,input.familyId));
    if(!context||input.sourceFingerprint!==context.sourceFingerprint||input.familyFingerprint!==context.familyFingerprint||input.campaignFingerprint!==context.campaignFingerprint)throw Error('Sesum-kampanjen, varen eller familiens godkjenning er endret; les gjeldende belegg.');
    if(typeof input.evidence!=='string'||input.evidence.length>6000||input.evidence.trim().length<10)throw Error('Konkret kampanjebelegg på 10–6000 tegn kreves.');
    const evidence=input.evidence.trim();
    const key=campaignKey(context.sourceKey,context.familyId),previous=s.sesumOfferReviews[key],record={sourceKey:context.sourceKey,familyId:context.familyId,sourceFingerprint:context.sourceFingerprint,familyFingerprint:context.familyFingerprint,campaignFingerprint:context.campaignFingerprint,status:input.status,evidence,reviewedAt:now().toISOString()};
    let entry=null;
    if(input.status==='registered'){
      if(!!input.offer===!!input.offerId)throw Error('Oppgi enten et eksisterende offerId eller ett fullstendig tilbud.');
      entry=input.offer?buildOffer(input.offer,{campaignReview:true}):s.offers[input.offerId];
      if(!entry||entry.watchId!==context.familyId||entry.comparable!==true)throw Error('Tilbudet må gjelde den faktisk godkjente varefamilien.');
      const existing=s.offers[entry.id];
      if(existing?.sesumCampaign&&(existing.sesumCampaign.sourceKey!==context.sourceKey||existing.watchId!==context.familyId))throw Error('Tilbudet er allerede bundet til en annen Sesum-kilde eller varefamilie; bruk et eget externalId.');
      const store=s.settings.stores.find(s=>s.id===entry.storeId);
      const proof=validateCampaignOffer({campaign:context,offer:entry,chainCode:store?.chainCode,conditionsVerified:input.conditionsVerified,termsEvidence:input.termsEvidence,sourceReceipts:input.sourceReceipts,inclusiveEndOfDayVerified:input.inclusiveEndOfDayVerified,now:now()});
      record.offerId=entry.id;record.offerTermsFingerprint=offerTermsFingerprint(entry,store.chainCode);record.termsEvidence=proof.termsEvidence;record.sourceReceipts=proof.sourceReceipts;record.latestPrimaryReadAt=proof.latestPrimaryReadAt;
      if(proof.inclusiveEndOfDayVerified===true)record.inclusiveEndOfDayVerified=true;
      entry={...entry,sesumCampaign:{sourceKey:context.sourceKey,sourceFingerprint:context.sourceFingerprint,familyFingerprint:context.familyFingerprint,campaignFingerprint:context.campaignFingerprint}};
    }else if(input.status==='blocked'){
      record.reason=required(input.reason,'Uavklart kampanjevilkår');
      record.retryAt=input.retryAt??new Date(now().getTime()+6*3600000).toISOString();
      if(!Number.isFinite(Date.parse(record.retryAt))||Date.parse(record.retryAt)<=now().getTime()||Date.parse(record.retryAt)>now().getTime()+7*86400000)throw Error('Ny vurdering må være innen sju dager og i fremtiden.');
    }else{
      if(!['expired','wrong-variant','not-a-real-offer'].includes(input.reason)||input.resolutionVerified!==true)throw Error('Et faktisk påvist avslagsgrunnlag kreves; ukjente vilkår må blokkeres.');
      if(!Array.isArray(input.sourceReceipts)||!input.sourceReceipts.length||input.sourceReceipts.length>20||input.sourceReceipts.some(r=>!r||typeof r.evidence!=='string'||r.evidence.trim().length<10||r.evidence.length>6000||!Number.isFinite(Date.parse(r.observedAt))||Date.parse(r.observedAt)>now().getTime()||!recentRead(r.observedAt)||!/^https:\/\//.test(r.url??'')))throw Error('Et konkret, ferskt kildebelegg for avslaget kreves.');
      if(!input.sourceReceipts.some(r=>!isSesumSource(url(r.url))))throw Error('Et primært kildebelegg må avklare kampanjen.');
      if(input.reason==='expired'){
        const ends=['endsAt','ends_at','endDate','end_date','validTo','valid_to','validUntil','valid_until'].map(key=>context.receipt.promotion?.[key]).filter(value=>value!==null&&value!==undefined);
        if(ends.length){
          if(ends.some(value=>typeof value!=='string'||!Number.isFinite(Date.parse(value))||(/^\d{4}-\d\d-\d\d$/.test(value)?day(value)>=shoppingDay(now()):Date.parse(value)>now().getTime())))throw Error('Kampanjens kjente slutt er ikke dokumentert utløpt.');
        }else if(!input.resolvedValidTo||day(input.resolvedValidTo)>=shoppingDay(now()))throw Error('Ukjent slutt må avklares med primærbelegg og resolvedValidTo før utløp kan registreres.');
        if(input.resolvedValidTo)record.resolvedValidTo=day(input.resolvedValidTo);
      }
      record.reason=input.reason;record.resolutionVerified=true;record.sourceReceipts=input.sourceReceipts.map(r=>({url:url(r.url),observedAt:new Date(r.observedAt).toISOString(),evidence:text(r.evidence,6000)}));
    }
    return update(()=>{
      const same=r=>JSON.stringify(Object.fromEntries(Object.entries(r).filter(([key])=>key!=='reviewedAt')));
      if(previous&&same(previous)===same(record)&&(!entry||JSON.stringify(entry)===JSON.stringify(s.offers[entry.id])))return structuredClone(previous);
      if(previous)(s.sesumOfferReviewHistory??=[]).push(structuredClone(previous));
      if(entry){
        const prior=s.offers[entry.id],decision=s.dealDecisions[entry.id],chain=s.settings.stores.find(store=>store.id===entry.storeId)?.chainCode;
        // Adding reviewed source provenance alone must not undo a household's
        // existing decline or purchase of the unchanged ordinary offer.
        if(prior&&!prior.sesumCampaign&&decision?.fingerprint===offerFingerprint(prior)&&offerTermsFingerprint(prior,chain)===offerTermsFingerprint(entry,chain))s.dealDecisions[entry.id]={...decision,fingerprint:offerFingerprint(entry)};
        s.offers[entry.id]=entry;
      }
      s.sesumOfferReviews[key]=record;
      return {...record,offerId:entry?.id??null};
    });
  }
  const sesumFamilyDecision=(p,id,requirements,registrationFingerprint=null)=>{
    const row=s.sesumFamilyReviews[p.sourceKey]?.[id];
    return row?.sourceFingerprint===p.sourceFingerprint&&row.familyFingerprint===requirements.get(id)&&(row.registrationFingerprint??null)===registrationFingerprint?row:null;
  };
  function sesumWork(){
    const pending=sesumPrices.pending().filter(row=>sesumCatalogue.researchable(sesumPrices.sourceRecord(row.sourceKey).source));if(!pending.length)return [];
    const requirements=sesumRequirements(),semantic=sesumPlacementFamilies(),research=sesumResearches();
    return pending.filter(p=>{
      // Unknown source identity follows one complete current family placement.
      // Basis review and already registered products stay independent.
      if(p.basisReviewNeeded||research.has(p.sourceKey))return true;
      const review=currentSesumPlacement(p,semantic,null);
      return review?.status==='reviewed'&&review.reviewedAllFamilies===true&&Array.isArray(review.targets)&&review.targets.length>0;
    }).map(p=>({...p,rawFamilyIds:[...p.familyIds],researchedFamilyIds:sesumResearchedFamilyIds(p,semantic.families),familyIds:(p.basisReviewNeeded?sesumEffectiveFamilyIds(p,semantic.families):sesumResearchFamilyIds(p,semantic,research.get(p.sourceKey)?.registrationFingerprint??null)).filter(id=>sesumFamilyDecision(p,id,requirements,research.get(p.sourceKey)?.registrationFingerprint??null)?.status!=='excluded')})).filter(p=>p.familyIds.length||p.basisReviewNeeded).map(p=>({...p,do:p.basisReviewNeeded||p.hasReviewedDonor?'shopping-sesum-review':'shopping-sesum-discovery',reason:p.basisReviewNeeded?'review-direct-unit-basis':p.hasReviewedDonor?'review-source-bridge':'new-product-needs-family-research'}));
  }
  function sesumCandidates(...args){return inReadContext(()=>sesumCandidatesInContext(...args));}
  function prepareAgentContext({generalOnly=false}={}){
    const work=queue(),placement=generalOnly?{families:[],items:[]}:sesumPlacement(),native=catalog.entries(),reader=libReader(),research=generalOnly?new Map():sesumResearches(reader),stagesBySource=new Map(),placementBySource=new Map(placement.items.map(p=>[p.sourceKey,p])),nativeByKey=new Map();
    for(const item of work)for(const row of [item,...(item.relatedSources??[])])if(row.sourceKey){const stages=stagesBySource.get(row.sourceKey)??new Set();stages.add(item.do);stagesBySource.set(row.sourceKey,stages);}
    for(const e of native){const key=catalogKey(e),rows=nativeByKey.get(key)??[];rows.push(e);nativeByKey.set(key,rows);}
    return {work,placement,native,reader,research,stagesBySource,placementBySource,nativeByKey};
  }
  function agentContexts(assignments){if(!Array.isArray(assignments)||!assignments.length||assignments.length>3)throw Error('Prepare one to three worker contexts.');return inReadContext(()=>{const basis=prepareAgentContext({generalOnly:assignments.every(a=>a.jobs.every(j=>j.stages?.length&&j.stages.every(t=>['shopping-assortment-review','shopping-oda-category'].includes(t))))});return assignments.map(a=>agentContext(a,basis));});}
  function agentContext(assignment,basis=null){return inReadContext(()=>{
    const {work,placement,reader,research,stagesBySource,placementBySource,nativeByKey}=basis??prepareAgentContext({generalOnly:assignment.jobs.every(j=>j.stages?.length&&j.stages.every(t=>['shopping-assortment-review','shopping-oda-category'].includes(t)))});
    const reviewedIdentity=key=>{
      const identity=research.get(key),p=identity&&reader.product(identity.productKey);if(!p)return null;
      const facts=p.reviewFacts??{};
      return {productKey:identity.productKey,productFingerprint:identity.productFingerprint,registrationFingerprint:identity.registrationFingerprint,sourceFingerprint:identity.sourceFingerprint,identityEvidence:s.sesumPrices.bridges[key]?.equivalenceEvidence??null,identityPackEvidence:s.sesumPrices.bridges[key]?.packEvidence??null,
        product:{name:p.name,brand:p.brand,ean:p.ean,ingredients:facts.ingredients??p.ingredients,description:facts.description??p.description,packAmount:identity.packAmount,unit:identity.unit,packEvidence:facts.packEvidence??p.packEvidence,rawPack:facts.rawPack??p.rawPack,attributes:p.attributes,nutrition:p.nutrition,nutritionObservation:facts.nutritionObservation??null,sourceUrl:p.sourceUrl},
        completeTextAvailable:!!p.reviewFacts,groups:identity.groups.map(g=>{const m=reader.groupsOf(key).find(m=>m.groupId===g.groupId&&m.s==='approved'&&m.r);return {...g,equivalenceEvidence:m?.reviewFacts?.equivalenceEvidence??m?.e??null,qualityEvidence:m?.reviewFacts?.qualityEvidence??m?.qe??null,sourceReceipts:m?.reviewFacts?.sourceReceipts??[],reviewedAt:m?.reviewFacts?.reviewedAt??null};}),
        nativeFamilyReviews:[...new Set([...(nativeByKey.get(identity.productKey)??[]),...(nativeByKey.get(key)??[])])].map(e=>({watchId:e.watchId,status:e.status,fingerprint:e.fingerprint,equivalenceEvidence:e.equivalenceEvidence,review:e.review??null})),
        authority:'Reviewed identity and label facts only. No household family approval, fresh price, availability or campaign terms are inferred.'};
    };
    return buildAgentContext(work,assignment,{
      families:()=>{
        if(assignment.jobs.some(j=>j.stages?.includes('shopping-sesum-placement-review')))return placement.families;
        const keys=new Set(assignment.jobs.flatMap(j=>[j.productKey,...j.sourceKeys]).filter(Boolean)),ids=new Set(work.filter(i=>keys.has(i.productKey)||keys.has(i.sourceKey)||i.relatedSources?.some(r=>keys.has(r.sourceKey))).flatMap(i=>[i.watchId,i.familyId,...(i.familyIds??[])]).filter(Boolean));
        return placement.families.filter(f=>ids.has(f.familyId));
      },
      sources:key=>{const observation=sesumSubjectRecord(key);if(!observation)return null;const stages=[...(stagesBySource.get(key)??[])],row=placementBySource.get(key);return {sourceKey:key,observation,placement:row??null,registration:key.startsWith('sesum-product:')?null:discovery.record(key),reviewedIdentity:reviewedIdentity(key),...(stages.some(s=>s!=='shopping-sesum-placement-review')&&!key.startsWith('sesum-product:')?{candidate:sesumCandidates(undefined,key)}:{})};},
      products:key=>({productKey:key,entries:nativeByKey.get(key)??[],detail:agentProduct(key),assortment:assortment.dossier(key),taxonomy:taxonomy?.dossier(key)??null})
    });
  });}
  function agentPlacement(input){return inReadContext(()=>{
    const packet=agentContext(input.assignment);
    if(input.contextFingerprint!==packet.contextFingerprint)throw Error('Agent context changed; read a current packet before deciding.');
    const decisions=bindPlacementDecisions(packet,input.decisions);
    for(const decision of decisions)sesumPlacementReview(decision,{dryRun:true});
    const receipts=decisions.map(decision=>sesumPlacementReview(decision));
    return {saved:receipts.length,receipts:receipts.map(({sourceKey,sourceFingerprint,registrationFingerprint,familySetFingerprint,status,reviewedAt,targets})=>({sourceKey,sourceFingerprint,registrationFingerprint,familySetFingerprint,status,reviewedAt,targets}))};
  });}
  async function agentPlacementAsync(input,guard=()=>{}){
    const packet=agentContext(input.assignment);
    if(input.contextFingerprint!==packet.contextFingerprint)throw Error('Agent context changed; read a current packet before deciding.');
    const decisions=bindPlacementDecisions(packet,input.decisions),receipts=[];
    // Prevalidate every decision before saving any, then revalidate each small
    // synchronous chunk. No read cache or unchecked approval crosses an await.
    for(const dryRun of [true,false])for(let offset=0;offset<decisions.length;offset+=4){
      await new Promise(resolve=>setImmediate(resolve));guard();
      inReadContext(()=>{for(const decision of decisions.slice(offset,offset+4)){const receipt=sesumPlacementReview(decision,{dryRun});if(!dryRun)receipts.push(receipt);}});
    }
    return {saved:receipts.length,receipts:receipts.map(({sourceKey,sourceFingerprint,registrationFingerprint,familySetFingerprint,status,reviewedAt,targets})=>({sourceKey,sourceFingerprint,registrationFingerprint,familySetFingerprint,status,reviewedAt,targets}))};
  }
  function agentProgressSince(batch,startedAt){return inReadContext(()=>{
    const semantic=sesumPlacementFamilies(),research=sesumResearches(),entries=catalog.entries();
    return (batch?.items??[]).some(item=>{
      if(item.do==='shopping-oda-category'){const row=taxonomy?.dossier(item.productKey);return row?.sourceFingerprint===item.assortmentFingerprint&&Date.parse(row.placement?.reviewedAt)>=startedAt;}
      if(item.do==='shopping-assortment-review'){const row=assortment.dossier(item.productKey);return row?.sourceFingerprint===item.assortmentFingerprint&&row.review?.status==='reviewed'&&Date.parse(row.review.reviewedAt)>=startedAt;}
      if(item.do==='shopping-product-review')return entries.some(e=>catalogKey(e)===item.productKey&&e.watchId===item.watchId&&e.fingerprint===item.fingerprint&&['approved','excluded'].includes(e.status)&&Date.parse(e.review?.reviewedAt)>=startedAt);
      if(item.do!=='shopping-sesum-placement-review')return false;
      return [item,...(item.relatedSources??[])].some(i=>{const source=sesumSubjectRecord(i.sourceKey);if(!source||source.sourceFingerprint!==i.sourceFingerprint)return false;const proof=currentSesumPlacement({...source,sourceFingerprint:source.sourceFingerprint},semantic,research.get(i.sourceKey)?.registrationFingerprint??null);return proof&&['reviewed','no-active-family'].includes(proof.status)&&Date.parse(proof.reviewedAt)>=startedAt;});
    });
  });}
  function sesumCandidatesInContext(familyId,sourceKey){
    if(sourceKey!==undefined&&(typeof sourceKey!=='string'||sourceKey.length>250||!/^sesum:[A-Z0-9_]+:[1-9]\d*$/.test(sourceKey)||!sesumPrices.sourceRecord(sourceKey)))return [];
    const reader=reviewedReader(),requirements=sesumRequirements(),research=sesumResearches(),placement=sesumPlacement(),work=new Map(sesumFamilyContexts().map(item=>[item.sourceKey+'\0'+item.familyId,item])),placements=new Map(placement.items.map(item=>[item.sourceKey,item]));
    return sesumPrices.candidates(null,sourceKey??null).filter(p=>!familyId||sesumEffectiveFamilyIds(p,placement.families).includes(familyId)).map(p=>{const registrationFingerprint=research.get(p.sourceKey)?.registrationFingerprint??null,researchedFamilyIds=sesumResearchedFamilyIds(p,placement.families),effectiveFamilyIds=sesumEffectiveFamilyIds(p,placement.families);return {...p,researchedFamilyIds,effectiveFamilyIds,placement:placements.get(p.sourceKey)??null,registration:discovery.record(p.sourceKey),registrationFingerprint,families:effectiveFamilyIds.filter(id=>s.watches[id]).map(id=>{const w=s.watches[id];return {familyId:id,name:w.name,unit:w.unit,note:w.note??null,requirementsFingerprint:requirements.get(id),registrationFingerprint,sourceDecision:sesumFamilyDecision(p,id,requirements,registrationFingerprint),priorSourceDecision:s.sesumFamilyReviews[p.sourceKey]?.[id]?structuredClone(s.sesumFamilyReviews[p.sourceKey][id]):null,familyReview:work.get(p.sourceKey+'\0'+id)??null,family:w.family??null,variants:w.variants??[],groups:linkStates(w,reader).filter(l=>l.state==='ok').map(l=>({groupId:l.groupId,...reader.group(l.groupId)}))};})};});
  }
  function sesumPriceReview(input){
    if(input?.kind==='placement')return sesumPlacementReview(input);
    if(input?.kind==='catalogue')return sesumCatalogueReview(input);
    if(!['excluded','reopen','blocked'].includes(input.status))return sesumPrices.review(input);
    const source=sesumPrices.sourceRecord(input.sourceKey),requirements=sesumRequirements();
    if(!source||source.sourceFingerprint!==input.sourceFingerprint)throw Error('Sesum-kilden er endret; les gjeldende fingerprint.');
    if(!Array.isArray(input.familyIds)||!input.familyIds.length||new Set(input.familyIds).size!==input.familyIds.length||!input.familyFingerprints||typeof input.familyFingerprints!=='object')throw Error('Familieavslag krever familyIds og gjeldende familyFingerprints; søketreff er bare spor.');
    if(typeof input.equivalenceEvidence!=='string'||!input.equivalenceEvidence.trim()||input.equivalenceEvidence.length>6000)throw Error('Konkret familiebelegg på høyst 6000 tegn kreves.');
    const evidence=input.equivalenceEvidence.trim(),registrationFingerprint=sesumResearches().get(input.sourceKey)?.registrationFingerprint??null;
    if((input.registrationFingerprint??null)!==registrationFingerprint)throw Error('Produktets gjennomgåtte metadata eller gruppemedlemskap er endret; les gjeldende registrationFingerprint.');
    const effectiveFamilyIds=sesumEffectiveFamilyIds(source);
    for(const id of input.familyIds)if(!effectiveFamilyIds.includes(id)||!requirements.has(id)||!Object.hasOwn(input.familyFingerprints,id)||input.familyFingerprints[id]!==requirements.get(id))throw Error('Varefamilien er endret eller ukjent; les gjeldende krav før vurdering.');
    let reason=null,retryAt=null;
    if(input.status==='blocked'){
      const open=new Set(sesumFamilyContexts().filter(item=>item.sourceKey===source.sourceKey).map(item=>item.familyId));
      if(!registrationFingerprint||input.familyIds.some(id=>!open.has(id)))throw Error('Blokkering krever en aktuell uløst familievurdering for en godkjent kildeidentitet.');
      if(typeof input.reason!=='string'||input.reason.trim().length<10||input.reason.length>6000)throw Error('Oppgi det konkrete manglende familiebelegget som reason.');
      reason=input.reason.trim();retryAt=input.retryAt??new Date(now().getTime()+6*3600000).toISOString();
      if(!Number.isFinite(Date.parse(retryAt))||Date.parse(retryAt)<=now().getTime()||Date.parse(retryAt)>now().getTime()+7*86400000)throw Error('Ny familievurdering må være innen sju dager og i fremtiden.');
    }
    return update(()=>{
      s.sesumFamilyReviews[input.sourceKey]??={};
      for(const id of input.familyIds){
        const previous=s.sesumFamilyReviews[input.sourceKey][id],priorExclusion=previous?.status==='excluded'?previous:previous?.previousExclusion;
        if(input.status==='reopen')delete s.sesumFamilyReviews[input.sourceKey][id];else s.sesumFamilyReviews[input.sourceKey][id]={status:input.status,sourceFingerprint:source.sourceFingerprint,familyFingerprint:requirements.get(id),registrationFingerprint,evidence,...(input.status==='blocked'?{reason,retryAt,...(priorExclusion?{holdExcluded:true,previousExclusion:structuredClone(priorExclusion)}:{})}:{}),reviewedAt:now().toISOString()};
      }
      if(input.status==='excluded'){
        const reader=libReader();
        for(const id of input.familyIds)quarantineScopedMarket(s.watches[id],sesumScopedExclusions(s.watches[id],reader));
      }
      return {sourceKey:input.sourceKey,status:input.status,familyIds:[...input.familyIds]};
    });
  }
  function sesumRegister(input){
    const registration=discovery.register(input);
    const bridge=sesumPrices.review({...input,status:'approved',productKey:registration.productKey,productFingerprint:registration.productFingerprint,equivalenceEvidence:input.identityEvidence});
    return {registration,bridge};
  }
  // Translate only an exact current legacy basis. Unknown/stale negatives stay
  // conservative price holds and create current review work until an explicit
  // decision; changing the fingerprint domain never makes a product eligible.
  inReadContext(()=>{
  if(Object.keys(s.sesumFamilyReviews).length){
    const semantic=sesumRequirements(),legacy=new Map(sesumFamilies().map(f=>[f.familyId,hash(JSON.stringify([f.requirementsFingerprint,s.watches[f.familyId]?.note??null]))])),research=sesumResearches();
    for(const [sourceKey,rows] of Object.entries(s.sesumFamilyReviews)){
      const source=sesumPrices.sourceRecord(sourceKey),registrationFingerprint=research.get(sourceKey)?.registrationFingerprint??null;
      for(const [id,row] of Object.entries(rows))if(source&&row.sourceFingerprint===source.sourceFingerprint&&(row.registrationFingerprint??null)===registrationFingerprint&&semantic.has(id)&&row.familyFingerprint===legacy.get(id))rows[id]={...row,legacyFamilyFingerprint:row.familyFingerprint,familyFingerprint:semantic.get(id)};
    }
  }
  });
  return {assortment,taxonomy,taxonomyBootstrapPlan:()=>inReadContext(()=>{
      const families=sesumFamilies(),native=catalog.entries();return {familyCount:families.length,families:families.map(f=>({...f,products:f.products.filter(p=>p.reviewCurrent),odaTargets:native.filter(e=>e.watchId===f.familyId&&e.store==='ODA_NO'&&e.status==='approved').map(e=>({odaProductId:odaProductIdFromUrl(e.sourceUrl),name:e.name,sourceUrl:e.sourceUrl,productKey:catalogKey(e)})).filter(p=>p.odaProductId).map(p=>{const row=assortmentState.products?.['oda:ODA_NO:'+p.odaProductId];return {...p,imported:!!row,available:row?.available??null,actualReceiptAt:row?.prices?.[0]?.receiptAt??null};})})),watchLinks:taxonomy?.watchLinks(families)??[]};
    }),agentGroupSearch:(query,options)=>inReadContext(()=>taxonomy?taxonomy.search(query,options):searchAssortmentFamilies(libReader()?.index(),query,options)),agentPlacement,agentPlacementAsync,agentProgressSince,agentContext,agentContexts,agentProduct,agentLibrarySearch,agentGroup:id=>inReadContext(()=>{const category=taxonomy&&String(id).startsWith('sesum-category:')?taxonomy.definition(String(id).slice(15)):null;const group=category?{...category,groupId:id,fingerprint:category.fingerprint}:libReader()?.group(id);return group?{groupId:id,...structuredClone(group)}:null;}),agentFamilyBasis:()=>inReadContext(()=>agentFamilyBasis(sesumPlacementFamilies().families)),marketRefreshPlan,odaRefreshPlan,odaRefreshReceive,sesumFamilies,sesumPlacement,sesumReceivePrices,sesumReceiveMetadata:input=>sesumCatalogue.ingest(input),sesumCandidates,sesumRegister,sesumPriceReview,sesumOfferCandidates,sesumOfferReview,sesumPriceStatus:()=>inReadContext(()=>({...sesumPrices.status(),discovery:discovery.status(),catalogue:sesumCatalogue.status()})),familyReopen,listFamily,listFamilyWork,explorer,productInfo,libraryAudit,libraryAuditAck,libraryLink,libraryLinkCandidates,librarySearch,stockScan,stockIntake,feedFingerprint,completion,odaLimit:id=>s.odaLimits[id]?.max??null,imageSource,cartReview,saveCartPicks,recordOdaLimit,listRouteWork,listRouteAttempt,listRouteFinish,list,offerSource,feed,checklist,familyView,familySummary,pantry,item,dealAction,bargainAction,unwantedAction,followCategory,link,importOrders,settings,watch,offer,review,nutrition,market,catalogObserve,catalogReview,catalogEntries:watchId=>catalog.entries(watchId),analysis,queue,view,cartReceipt,receipt:id=>structuredClone(s.cartReceipts[id]??null)};
}
