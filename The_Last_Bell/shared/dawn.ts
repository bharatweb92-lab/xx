export const DAWN_SECONDS = 25 * 60;
export function dawnClock(seconds:number){
  const minutes=Math.floor(Math.max(0,Math.min(DAWN_SECONDS,seconds))*360/DAWN_SECONDS);
  return (Math.floor(minutes/60)||12)+':'+String(minutes%60).padStart(2,'0')+' AM';
}
