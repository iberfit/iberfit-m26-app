// Bounded, document-scoped cache of the actual fontkit shaping result.
// pdf-lib calls layout for both measurement and encoding. Never share
// report text or mutable font objects between documents.
export function documentFontkit(fontkit){
  return {
    async create(bytes){
      const font=await fontkit.create(bytes);
      const original=font.layout.bind(font);
      const cache=new Map();
      let chars=0;
      Object.defineProperty(font,'layout',{configurable:true,value:function(value,...args){
        // PDF-lib calls layout(text, undefined) with the default shaping.
        // Explicit feature/script/language requests retain original semantics.
        if(typeof value!=='string'||args.some(arg=>arg!==undefined)||value.length>512)
          return original(value,...args);
        if(cache.has(value))return cache.get(value);
        const run=original(value,...args);
        if(cache.size<1024&&chars+value.length<=65536){
          cache.set(value,run);chars+=value.length;
        }
        return run;
      }});
      return font;
    },
  };
}

// Greedy line breaking with exact width probes, not approximate character
// widths. The bundled Latin report faces use nonnegative word advances at
// whitespace boundaries. Probe exponentially, then bisect the first
// overflowing range. The original overlong-word and line-limit behavior
// is retained. Real font parity is checked in the Deno PDF smoke.
export function wrapReportWords(words,measure,maxWidth,maxLines){
  if(maxLines<=0)return [];
  const lines=[];
  let start=0;
  while(start<words.length&&lines.length<maxLines){
    const remaining=words.length-start;
    const phrase=n=>words.slice(start,start+n).join(' ');
    let lo=1,hi=Math.min(remaining,8);
    // One overlong word is retained, as in the legacy greedy renderer.
    if(measure(phrase(lo))>maxWidth){
      lines.push(words[start]);start++;continue;
    }
    while(hi>lo&&measure(phrase(hi))<=maxWidth){
      lo=hi;if(lo===remaining)break;
      hi=Math.min(remaining,lo*2);
    }
    while(hi-lo>1){
      const mid=lo+Math.floor((hi-lo)/2);
      if(measure(phrase(mid))<=maxWidth)lo=mid;
      else hi=mid;
    }
    // If the final adjacent bound has not been measured (two words, or
    // after bisection), use the exact metric once more.
    if(hi>lo&&measure(phrase(hi))<=maxWidth)lo=hi;
    lines.push(phrase(lo));
    start+=lo;
  }
  return lines;
}
