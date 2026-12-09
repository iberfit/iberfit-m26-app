// Local arithmetic only. No workout mutation, permissions, network or storage.
// A configured mass is not evidence of a bar's rated capacity or actual work.
const MASS_TICKS_PER_UNIT=4;
const MAX_MASS=1000;
const MAX_DENOMINATIONS=12;
const MAX_PAIRS_PER_DENOMINATION=24;
const UNITS=new Set(['kg','lb']);

function massTicks(value,{positive=false}={}){
  if(typeof value!=='number'&&typeof value!=='string')return null;
  const raw=String(value).trim();
  // Require an explicit decimal; never coerce missing input to zero.
  if(!/^\d{1,4}(?:[.,]\d{1,2})?$/u.test(raw))return null;
  const amount=Number(raw.replace(',','.'));
  const ticks=amount*MASS_TICKS_PER_UNIT;
  if(!Number.isSafeInteger(ticks)||amount>MAX_MASS||amount<0||(positive&&amount===0))return null;
  return ticks;
}
function pairCount(value){
  if(typeof value!=='number'&&typeof value!=='string')return null;
  if(!/^\d{1,2}$/u.test(String(value).trim()))return null;
  const count=Number(value);
  return Number.isSafeInteger(count)&&count>=0&&count<=MAX_PAIRS_PER_DENOMINATION?count:null;
}
const fromTicks=ticks=>ticks/MASS_TICKS_PER_UNIT;
const invalid=reason=>Object.freeze({status:'invalid',reason});

/**
 * Calculate symmetric plate pairs for an explicitly entered total and bar mass.
 * Counts represent AVAILABLE MATCHED PAIRS, not individual loose plates.
 * The selected solution maximizes achievable mass at or below target, then
 * minimizes plate count. Equal solutions prefer heavier denominations.
 * Never assume inventory, round up, choose a new training target or write data.
 * Bounds: 12 denominations, 24 pairs each, 1000 kg/lb, 0.25-unit increments.
 */
export function calculateSymmetricPlateLoading({unit,targetMass,barMass,inventory}={}){
  if(!UNITS.has(unit))return invalid('unit-required');
  const target=massTicks(targetMass),bar=massTicks(barMass,{positive:true});
  if(target===null||bar===null)return invalid('mass-invalid');
  if(target<bar)return invalid('target-below-bar');
  if(!Array.isArray(inventory)||inventory.length>MAX_DENOMINATIONS)return invalid('inventory-invalid');
  const seen=new Set(),plates=[];
  for(const item of inventory){
    if(!item||typeof item!=='object'||Array.isArray(item)||item.unit!==unit)return invalid('inventory-unit-mismatch');
    const weight=massTicks(item.mass,{positive:true}),count=pairCount(item.pairs);
    if(weight===null||count===null||seen.has(weight))return invalid('inventory-invalid');
    seen.add(weight);if(count>0)plates.push({weight,count});
  }
  plates.sort((a,b)=>b.weight-a.weight);
  // Total mass is bar + twice the per-side mass; a quarter-unit total may
  // not be attainable symmetrically. Floor the search, never the target.
  const ceiling=Math.floor((target-bar)/2);
  const states=new Array(ceiling+1).fill(null);
  states[0]={pairs:0,counts:[]};
  // Process heavy denominations first. Each stage uses an independent table,
  // which enforces finite stock (unbounded/greedy algorithms are incorrect).
  for(const {weight,count} of plates){
    const next=new Array(ceiling+1).fill(null);
    for(let sum=0;sum<=ceiling;sum++){
      const prior=states[sum];if(prior===null)continue;
      const available=Math.min(count,Math.floor((ceiling-sum)/weight));
      for(let n=0;n<=available;n++){
        const total=sum+n*weight,candidate={pairs:prior.pairs+n,counts:[...prior.counts,n]},old=next[total];
        if(old===null||candidate.pairs<old.pairs||
          (candidate.pairs===old.pairs&&prefersHeavy(candidate.counts,old.counts)))next[total]=candidate;
      }
    }
    for(let i=0;i<next.length;i++)states[i]=next[i];
  }
  let achievable=ceiling;
  while(achievable>0&&states[achievable]===null)achievable--;
  const solution=states[achievable],total=bar+2*achievable;
  const perSide=Object.freeze(plates.flatMap(({weight},i)=>solution.counts[i]>0
    ?[Object.freeze({mass:fromTicks(weight),count:solution.counts[i],unit})]:[]));
  return Object.freeze({status:total===target?'exact':'below-target',unit,
    targetMass:fromTicks(target),barMass:fromTicks(bar),totalMass:fromTicks(total),
    deficit:fromTicks(target-total),perSide,platesPerSide:solution.pairs,
    // UI must keep a non-exact result separate from a valid exact calculation.
    matchesTarget:total===target,changesPrescription:false});
}
function prefersHeavy(a,b){
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]>b[i];
  return false;
}
