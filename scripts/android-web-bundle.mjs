// Copies the built web app into the Android app, so it can start with no internet (first launch included).
// Run after `next build`, before building the APK or bundle:
//   npx next build && node scripts/android-web-bundle.mjs
// The Android app serves these files for https://twmg.vercel.app when the phone is offline or the site
// can't be reached (see OfflineShell.kt). Only prerendered pages and hashed build files are copied: no
// API routes, no server code and nothing secret (the Supabase URL and anon key are public by design).
import {cpSync,existsSync,mkdirSync,readFileSync,readdirSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const root=process.cwd(),next=join(root,'.next'),out=join(root,'android/app/src/main/assets/web');
const pages={'index.html':'server/app/index.html','login.html':'server/app/login.html','terms.html':'server/app/terms.html','privacy.html':'server/app/privacy.html'};
for(const src of Object.values(pages))if(!existsSync(join(next,src))){console.error(`Missing .next/${src}. Run "npx next build" first.`);process.exit(1);}
rmSync(out,{recursive:true,force:true});mkdirSync(out,{recursive:true});
for(const [name,src] of Object.entries(pages))cpSync(join(next,src),join(out,name));
// Stored as next/static: Android leaves asset folders starting with "_" out of the APK. OfflineShell maps /_next/static/ to it.
cpSync(join(next,'static'),join(out,'next/static'),{recursive:true});
cpSync(join(root,'public/favicon.svg'),join(out,'favicon.svg'));
// The same security headers the site sends (next.config.ts), so an offline page is just as locked down.
const manifest=JSON.parse(readFileSync(join(next,'routes-manifest.json'),'utf8'));
const headers=Object.fromEntries((manifest.headers.find(h=>h.source==='/:path*')?.headers||[]).map(h=>[h.key,h.value]));
if(!headers['Content-Security-Policy']){console.error('The build has no Content-Security-Policy header; refusing to bundle a page without it.');process.exit(1);}
writeFileSync(join(out,'headers.json'),JSON.stringify(headers));
const files=[];const walk=d=>{for(const f of readdirSync(d)){const p=join(d,f);if(statSync(p).isDirectory())walk(p);else files.push(p)}};walk(out);
const size=files.reduce((n,f)=>n+statSync(f).size,0);
writeFileSync(join(out,'build.json'),JSON.stringify({buildId:readFileSync(join(next,'BUILD_ID'),'utf8').trim(),files:files.length,bytes:size}));
console.log(`Bundled ${files.length} files (${(size/1048576).toFixed(1)} MB) into android/app/src/main/assets/web`);
