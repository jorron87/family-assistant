import {createHash} from 'node:crypto';
import {fitsFamily} from './shopping-bargains.mjs';

const rounded=n=>Math.round(n*100)/100;
const money=value=>value!=null&&value!==''&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value):null;

// The cart can report gross lines before discounts, with a separate basket
// discount. Never count a higher gross amount as money the household can save.
export function cartAmount(line,applyLimit=false){
  const gross=money(line.total_gross_amount??line.totalGrossAmount),price=money(line.product.price);
  const advertised=price===null?null:rounded(price*line.quantity);
  const cap=Number(line.product.description?.match(/maks\s+(\d+)\s+til nedsatt pris/i)?.[1]);
  if(applyLimit&&cap>0&&cap<line.quantity&&advertised!==null&&gross>advertised){
    return {total:rounded(cap*price+(line.quantity-cap)*gross/line.quantity),estimated:false};
  }
  const total=gross===null?advertised:advertised===null?gross:Math.min(gross,advertised);
  return {total,estimated:gross===null||total!==gross};
}

// Only attribute discounts to lines if the entire calculation balances to
// the cent against both independent totals from this same cart response.
export function cartAmounts(cart,lines){
  const breakdown=cart.total_breakdown??cart.totalBreakdown;
  const subtotal=money(breakdown?.subtotal),discount=breakdown?.product_discounts??breakdown?.productDiscounts;
  if(subtotal!==null&&discount!=null&&Number(discount)<=0){
    const gross=lines.map(l=>money(l.total_gross_amount??l.totalGrossAmount));
    const amounts=lines.map(l=>cartAmount(l,true));
    if(gross.every(x=>x!==null)&&rounded(gross.reduce((a,b)=>a+b,0))===subtotal&&
      rounded(amounts.reduce((s,x)=>s+x.total,0))===rounded(subtotal+Number(discount)))
      return amounts.map(x=>({...x,estimated:false}));
  }
  return lines.map(line=>cartAmount(line));
}

function compatibleVariant(line,product){
  const a=line.product.name,b=product.name;
  const required=[/norvegia/i,/frukost/i,/valnøttkjerner/i,/hele bønner/i,/laktosefri/i,/glutenfri/i];
  if(required.some(re=>re.test(a)&&!re.test(b)))return false;
  if(/yellow mustard|gul sennep/i.test(a)&&!/yellow mustard|gul sennep/i.test(b))return false;
  if(/usøtet|uten tilsatt sukker|sukkerfri/i.test(b)&&!/usøtet|uten tilsatt sukker|sukkerfri/i.test(a))return false;
  const fat=a.match(/(\d+(?:[,.]\d+)?)\s*%/);
  if(fat&&/kjøttdeig|rømme|melk/i.test(a)&&fat[1]!==b.match(/(\d+(?:[,.]\d+)?)\s*%/)?.[1])return false;
  return true;
}

export function cartOptions({line,unit,packAmount,total,quality,watch,quotes,reader,category,stores,excluded,variablePack}){
  const wanted=line.quantity*packAmount,options=[];
  if(!(wanted>0&&total>0&&unit)||line.product.availability?.is_available===false)return {compared:false,options};
  let compared=false;
  const physical=stores.filter(s=>!s.facebookGroup&&s.chainCode!=='ODA_NO'&&!/nettbutikk/i.test(s.name));
  function consider(store,p,reviewed){
    if(!store||p.unit!==unit||!(p.packAmount>0&&p.price>0)||variablePack(p.name))return;
    const bundle=p.bundlePacks??1;
    const packs=Math.ceil(wanted/(p.packAmount*bundle)-1e-9)*bundle;
    if(!Number.isSafeInteger(packs)||packs<1||packs>1000||p.maxPacks!=null&&packs>p.maxPacks)return;
    const cost=rounded(packs*p.price),saving=rounded(total-cost);
    const other=p.productKey&&reader?.quality(p.productKey);
    const scores=quality?.key&&quality.key===other?.key&&Number.isFinite(quality.score)&&Number.isFinite(other.score)
      ?{label:quality.label,own:quality.score,other:other.score}:null;
    if(reviewed)compared=true;
    if(saving<=0&&!(reviewed&&scores&&scores.other>scores.own))return;
    const terms=[p.memberOnly?'Medlemspris':null,bundle>1?'Kjøp '+bundle+' om gangen':null,p.maxPacks?'Maks '+p.maxPacks+' pk':null,p.conditions,p.validTo?'T.o.m. '+p.validTo:null].filter(Boolean);
    const option={storeId:store.id,storeName:store.name.replace(/\s*[–-]\s*Kassal.*$/i,''),name:p.name,productKey:p.productKey??null,
      offerId:p.offerId??null,unit,packAmount:p.packAmount,packPrice:p.price,packs,cost,saving,reviewed,scores,terms,receiptAt:p.lastChecked,sourceUrl:p.sourceUrl};
    option.id=createHash('sha256').update(JSON.stringify([line.product.id,line.quantity,watch?.id,packAmount,total,option])).digest('hex').slice(0,24);
    options.push(option);
  }
  for(const q of quotes)consider(physical.find(s=>s.id===q.storeId),q,!q.unconfirmed);
  // Only the actual leaf of this Oda SKU, never siblings or broad ancestors.
  // These are leads, not approvals, and cannot update a watch or its stock.
  const key=category?.byOdaId(line.product.id);
  if(key){
    const family={terms:[(watch?.name??line.product.name).toLocaleLowerCase('nb-NO')],variants:watch?.variants};
    for(const {groupId} of category.groupsOf(key)){
      if(!category.group(groupId)?.leaf)continue;
      for(const m of category.members(groupId)){
        const p=m.product;
        if(!m.eligible||!p.packKnown||p.unit!==unit||p.store==='ODA_NO'||excluded(p,m.productKey)||!compatibleVariant(line,p)||
           quotes.some(q=>q.productKey===m.productKey)||!fitsFamily(family,p))continue;
        consider(physical.find(s=>s.chainCode===p.store),{...p,productKey:m.productKey,price:m.price.grossPackPrice,packAmount:p.pack,lastChecked:m.price.receiptAt},false);
      }
    }
  }
  options.sort((a,b)=>Number(b.reviewed)-Number(a.reviewed)||b.saving-a.saving);
  const seen=new Set();
  return {compared,options:options.filter(o=>{
    if(!o.reviewed&&options.some(x=>x.reviewed&&x.storeId===o.storeId&&x.saving>=o.saving))return false;
    const tag=o.storeId+'|'+(o.reviewed?o.saving>0?'price':'quality':'check');
    if(seen.has(tag))return false;
    seen.add(tag);return true;
  })};
}
