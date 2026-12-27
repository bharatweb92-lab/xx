import {networkInterfaces} from 'node:os';
import {spawn} from 'node:child_process';
import {buildServer,findClientDist} from './dist/server/server/src/standalone.mjs';
if(!findClientDist().exists) throw Error('Game files missing. Run npm run build.');
const {gameServer}=buildServer();
const port=Number(process.env.PORT||2567);
await gameServer.listen(port,'0.0.0.0');
const url='http://localhost:'+port;
console.log('\nTHE LAST BELL    /    V4.6.0  /    DOOR ESCAPE + SURVIVE UNTIL DAWN + SCHOOL BUS ESCAPE\n\nPlay here    '+url);
let addresses=[];
try { addresses=Object.values(networkInterfaces()).flat(); } catch { console.log("Use your computer IP for Wi-Fi play."); }
for(const addr of addresses){
  if(addr && !addr.internal && addr.family==='IPv4')
    console.log('Same Wi-Fi   http://'+addr.address+':'+port);
}
console.log('\nKeep this window open while playing. Press Ctrl+C to stop.\n');
if(process.platform==='win32'){
  const browser=spawn('explorer.exe',[url],{detached:true,stdio:'ignore'});
  browser.on('error',()=>console.log('Open '+url+' in your browser.'));
  browser.unref();
}
