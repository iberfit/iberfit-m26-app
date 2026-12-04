// Lossless fast path for ordinary PNG: reuse its original zlib-compressed
// scanlines as a PDF image with PNG predictor 15. No pixel resampling, JPEG
// conversion, or JavaScript inflate/recompress cycle. Complex PNGs stay on
// pdf-lib's established decoder (alpha, palette, interlace, color metadata).
const signature=[137,80,78,71,13,10,26,10];
const crcTable=Uint32Array.from({length:256},(_,i)=>{
  let c=i;for(let bit=0;bit<8;bit++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);
  return c>>>0;
});
function crc32(bytes,start,end){
  let c=0xffffffff;
  for(let i=start;i<end;i++)c=crcTable[(c^bytes[i])&255]^(c>>>8);
  return (c^0xffffffff)>>>0;
}
export async function validatedPngScanlines(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<57||bytes.length>15_000_000||
    !signature.every((v,i)=>bytes[i]===v))return null;
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let width=0,height=0,colors=0,offset=8,total=0,ended=false;
  const parts=[];
  while(offset+12<=bytes.length){
    const length=data.getUint32(offset),end=offset+8+length;
    if(end+4>bytes.length)return null;
    const type=String.fromCharCode(...bytes.subarray(offset+4,offset+8));
    if(crc32(bytes,offset+4,end)!==data.getUint32(end))return null;
    if(type==='IHDR'){
      if(offset!==8||length!==13)return null;
      width=data.getUint32(offset+8);height=data.getUint32(offset+12);
      const depth=bytes[offset+16],mode=bytes[offset+17];
      if(depth!==8||![0,2].includes(mode)||bytes[offset+18]||bytes[offset+19]||bytes[offset+20])return null;
      colors=mode===0?1:3;
      if(!width||!height||width*height>16_000_000)return null;
    }else if(type==='IDAT'){
      if(!colors||ended)return null;
      parts.push(bytes.subarray(offset+8,end));total+=length;
    }else if(type==='IEND'){
      if(length!==0||!total||end+4!==bytes.length)return null;
      ended=true;break;
    }else return null; // preserve other PNG semantics via established decoder
    offset=end+4;
  }
  if(!ended)return null;
  const compressed=new Uint8Array(total);
  let p=0;for(const part of parts){compressed.set(part,p);p+=part.length;}
  // Native decompression validates the original stream and bounds decoded
  // size without retaining pixel buffers. The PDF gets the unchanged IDAT.
  const stride=width*colors+1,expected=stride*height;
  const reader=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  let count=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      if(count+value.length>expected){await reader.cancel();return null;}
      for(let i=(stride-count%stride)%stride;i<value.length;i+=stride){
        if(value[i]>4){await reader.cancel();return null;}
      }
      count+=value.length;
    }
  }catch{return null;}finally{reader.releaseLock();}
  if(count!==expected)return null;
  return {width,height,colors,compressed};
}
const nativeImages=new WeakMap();
export async function embedLosslessPng(doc,bytes){
  const png=await validatedPngScanlines(bytes);
  if(!png)return null;
  const {width,height,colors,compressed}=png;
  const context=doc.context;
  const ref=context.register(context.stream(compressed,{
    Type:'XObject',Subtype:'Image',Width:width,Height:height,
    BitsPerComponent:8,ColorSpace:colors===1?'DeviceGray':'DeviceRGB',
    Filter:'FlateDecode',DecodeParms:{Predictor:15,Colors:colors,BitsPerComponent:8,Columns:width},
  }));
  const image=Object.freeze({ref,width,height});
  nativeImages.set(image,doc);
  return image;
}
// Registered native XObjects do not need a PDFImage embedder. Use the same
// resource registration and standard PDF operators as PDFPage.drawImage.
// Other formats continue through PDF-lib's public PDFImage path.
export function drawIriPhoto(page,image,options,operators){
  if(!nativeImages.has(image)){page.drawImage(image,options);return;}
  if(nativeImages.get(image)!==page.doc)throw Error('IRI_PNG_DOCUMENT_MISMATCH');
  const {x,y,width,height}=options;
  if(![x,y,width,height].every(Number.isFinite)||width<=0||height<=0)throw Error('IRI_PNG_GEOMETRY_INVALID');
  const key=page.node.newXObject('Image',image.ref);
  const {pushGraphicsState,translate,scale,drawObject,popGraphicsState}=operators;
  page.pushOperators(pushGraphicsState(),translate(x,y),scale(width,height),drawObject(key),popGraphicsState());
}
