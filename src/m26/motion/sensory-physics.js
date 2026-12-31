import {IBERFIT_DESIGN_TOKENS} from '../design/tokens.generated.js';

const config=IBERFIT_DESIGN_TOKENS.motion.spring;
const clamp=(value,lower,upper)=>Math.min(upper,Math.max(lower,value));
const fixed=value=>Number(value.toFixed(5));

// Under-damped analytical step response with a normalized endpoint.
// The curve is bounded and sampled once per animation, not on each frame.
// Only transform/opacity are animated. It has no operational side effects.
export function sensorySpringProgress(t){
  if(!Number.isFinite(t)||t<=0)return 0;
  if(t>=1)return 1;
  const z=config.dampingRatio,w=config.angularTravel;
  const wd=w*Math.sqrt(1-z*z);
  const response=x=>1-Math.exp(-z*w*x)*(Math.cos(wd*x)+z*w/wd*Math.sin(wd*x));
  return clamp(response(t)/response(1),0,1+config.maxOvershoot);
}
const profiles=Object.freeze({
  feedback:{kind:'scale',amplitude:-.018,opacity:.94},
  set:{kind:'scale',amplitude:-.028,opacity:.88},
  reorder:{kind:'translateY',amplitude:6,opacity:.82},
  status:{kind:'translateY',amplitude:2,opacity:1},
});
const frameCache=new Map();
export function sensoryMotionFrames(preset){
  const profile=profiles[preset];
  if(!Object.hasOwn(profiles,preset)||!profile)return null;
  if(frameCache.has(preset))return frameCache.get(preset);
  const frames=Array.from({length:config.samples},(_,index)=>{
    const offset=index/(config.samples-1),p=sensorySpringProgress(offset);
    const remaining=profile.amplitude*(1-p);
    const transform=profile.kind==='scale'?`scale(${fixed(1+remaining)})`:`translateY(${fixed(remaining)}px)`;
    return Object.freeze({offset,transform,opacity:fixed(clamp(profile.opacity+(1-profile.opacity)*p,0,1))});
  });
  const result=Object.freeze(frames);
  frameCache.set(preset,result);
  return result;
}
