// Bundle the production server, including Colyseus's dynamically chosen transport.
import { build } from 'esbuild';
import { readFileSync,writeFileSync,existsSync } from 'node:fs';
import { resolve,dirname,join } from 'node:path';
const dir=resolve('dist/server/server/src');
const src=readFileSync(join(dir,'app.js'),'utf8');
const result=await build({
 stdin:{contents:"import {WebSocketTransport} from '@colyseus/ws-transport';\n"+src.replace('new Server({','new Server({ transport:new WebSocketTransport(),'),resolveDir:dir,sourcefile:'app.js'},
 outfile:join(dir,'standalone.mjs'),bundle:true,platform:'node',format:'esm',target:'node22',metafile:true,
 banner:{js:"import {createRequire as _makeRequire} from 'node:module';const require=_makeRequire(import.meta.url);"}
});
const roots=new Set();
for(const f of Object.keys(result.metafile.inputs)){
 if(!f.includes('node_modules/'))continue;
 const [a,b]=f.split('node_modules/').pop().split('/');
 roots.add(f.slice(0,f.lastIndexOf('node_modules/'))+'node_modules/'+(a.startsWith('@')?a+'/'+b:a));
}
for(const name of ['three','@colyseus/sdk'])roots.add('node_modules/'+name);
const licenses=[];
for(const d of [...roots].sort()){
 const meta=join(d,'package.json');
 if(!existsSync(meta))continue;
 const pkg=JSON.parse(readFileSync(meta,'utf8'));
 const file=['LICENSE','LICENSE.md','LICENSE.txt','License','license','license.md','LICENCE','License.md'].map(f=>join(d,f)).find(existsSync);
 licenses.push([pkg.name,pkg.version,pkg.license].join(' ')+'\n'+(file?readFileSync(file,'utf8'):pkg.homepage||''));
}
licenses.push(readFileSync('client/public/models/Fenice.txt','utf8'));
licenses.push(readFileSync('client/public/models/FURNITURE.txt','utf8'));
writeFileSync('THIRD_PARTY.txt',licenses.join('\n\n-------------------------\n\n'));
