export function effectivePixelRatio(dpr:number,quality:number,capPixels:number,width:number,height:number,adaptive:number):number {
 return Math.min(dpr*Math.max(.4,Math.min(1,quality)),Math.sqrt(capPixels/Math.max(1,width*height)))*Math.max(.55,Math.min(1,adaptive));
}
