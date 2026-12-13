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
  // Work light-to-heavy. For equal pair counts, the current heavier
  // denomination decides the lexicographic tie before all earlier ones.
  // Store only the chosen count per stage and sum, not a candidate object
  // and copied inventory for every transition. 289 exceeds all valid counts.
  const unreachable=MAX_DENOMINATIONS*MAX_PAIRS_PER_DENOMINATION+1;
  let states=new Uint16Array(ceiling+1).fill(unreachable);
  states[0]=0;
  const choices=[];
  for(let i=plates.length-1;i>=0;i--){
    const {weight,count}=plates[i];
    const next=new Uint16Array(ceiling+1).fill(unreachable);
    const chosen=new Uint8Array(ceiling+1);
    for(let sum=0;sum<=ceiling;sum++){
      if(states[sum]===unreachable)continue;
      const available=Math.min(count,Math.floor((ceiling-sum)/weight));
      for(let n=0;n<=available;n++){
        const total=sum+n*weight,pairs=states[sum]+n;
        if(pairs<next[total]||(pairs===next[total]&&n>chosen[total])){
          next[total]=pairs;chosen[total]=n;
        }
      }
    }
    choices[i]=chosen;states=next;
  }
  let achievable=ceiling;
  while(achievable>0&&states[achievable]===unreachable)achievable--;
  const total=bar+2*achievable;
  let remainder=achievable;
  const perSide=Object.freeze(plates.flatMap(({weight},i)=>{
    const count=choices[i][remainder];remainder-=count*weight;
    return count>0?[Object.freeze({mass:fromTicks(weight),count,unit})]:[];
  }));
  return Object.freeze({status:total===target?'exact':'below-target',unit,
    targetMass:fromTicks(target),barMass:fromTicks(bar),totalMass:fromTicks(total),
    deficit:fromTicks(target-total),perSide,platesPerSide:states[achievable],
    // UI must keep a non-exact result separate from a valid exact calculation.
    matchesTarget:total===target,changesPrescription:false});
}
