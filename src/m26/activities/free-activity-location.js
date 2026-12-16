// Browser foreground acquisition. No fabricated location, no background
// guarantee and no location permission request until an explicit start.
export function createFreeActivityLocation({geo=globalThis.navigator?.geolocation,clock,wallClock,onSample,onStatus=()=>{},canRun}={}){
  if(!['function'].includes(typeof clock)||typeof wallClock!=='function'||typeof onSample!=='function'||typeof canRun!=='function')throw Error('M26_FREE_GPS_CONFIG');
  let watch=null,epoch=0,active=false;
  const report=status=>{try{onStatus(status);}catch{}};
  function stop(){epoch++;active=false;const id=watch;watch=null;if(id!==null)try{geo.clearWatch(id);}catch{}}
  function start(){if(active||!canRun())return false;if(typeof geo?.watchPosition!=='function'||typeof geo?.clearWatch!=='function'){report('unavailable');return false;}
    const lease=++epoch;active=true;report('acquiring');
    const live=()=>active&&lease===epoch&&canRun();
    try{const id=geo.watchPosition(position=>{if(!live())return;const t=clock(),age=wallClock()-position?.timestamp,c=position?.coords;
      if(!Number.isFinite(age)||age<0||age>15000||!c||![c.latitude,c.longitude,c.accuracy].every(Number.isFinite))return;
      // Correlate the measurement time to the local monotonic clock; a cached
      // observation from before start/resume is rejected by the activity core.
      if(c.accuracy>40){report('weak');return;}
      const accepted=onSample({at:t-age,lat:c.latitude,lon:c.longitude,accuracy:c.accuracy});
      if(accepted)report('tracking');
    },error=>{if(!live())return;if(error?.code===1){stop();report('denied');}else report('unavailable');},{enableHighAccuracy:true,maximumAge:0,timeout:15000});
      if(!active||lease!==epoch){geo.clearWatch(id);return false;}watch=id;return true;
    }catch{stop();report('unavailable');return false;}}
  return Object.freeze({start,stop,get active(){return active;}});
}
