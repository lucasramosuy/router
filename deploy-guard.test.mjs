import test from 'node:test';
import assert from 'node:assert/strict';
import {assertSettings,normalizeRoutes,expectedRoutes,baselineRoutes,run} from './deploy-guard.mjs';
const settings={compatibility_date:'2026-09-23',compatibility_flags:[],bindings:[],logpush:false,tail_consumers:[],placement:{},observability:{enabled:true,head_sampling_rate:1,redact_query_string:false,issues:{enabled:true},logs:{enabled:true,head_sampling_rate:1,invocation_logs:true,persist:true},traces:{enabled:false,head_sampling_rate:1,persist:true}}};
test('live baseline accepted; all action-driving settings checked',()=>{
 assert.doesNotThrow(()=>assertSettings(settings,{enabled:false,previews_enabled:false},{schedules:[]}));
 for(const patch of [{bindings:[{type:'kv_namespace',name:'OTHER'}]},{compatibility_date:'2026-10-09'},{compatibility_flags:['nodejs_compat']},{placement:{mode:'smart'}}]) assert.throws(()=>assertSettings({...settings,...patch},{enabled:false,previews_enabled:false},{schedules:[]}));
 assert.throws(()=>assertSettings(settings,{enabled:true,previews_enabled:false},{schedules:[]}));
 assert.throws(()=>assertSettings(settings,{enabled:false,previews_enabled:true},{schedules:[]}));
 assert.throws(()=>assertSettings(settings,{enabled:false,previews_enabled:false},{schedules:[{}]}));
});
test('route normalization retains other Workers and detects changed assignments',()=>{
 const a=[{pattern:'lucasramos.uy/profe*',script:'proxy'},{pattern:'lucasramos.uy/qr*',script:'qr-studio'}];
 assert.deepEqual(normalizeRoutes(a),normalizeRoutes([...a].reverse()));
 assert.notDeepEqual(normalizeRoutes(a),normalizeRoutes([a[0],{...a[1],script:'proxy'}]));
 assert.equal(expectedRoutes.length,10);
 assert.ok(expectedRoutes.includes('lucasramos.uy/poster*'));
 assert.ok(baselineRoutes.includes('lucasramos.uy/tinta*'));
 assert.ok(!expectedRoutes.includes('lucasramos.uy/mes*'));
 assert.ok(!expectedRoutes.includes('lucasramos.uy/simuladores*'));
 assert.deepEqual(expectedRoutes,baselineRoutes);
});

async function withCloudflare(proxyPatterns, others, fn){
 const real=globalThis.fetch;
 const routes=[...proxyPatterns.map(pattern=>({pattern,script:'proxy'})),...others];
 globalThis.fetch=async u=>({ok:true,json:async()=>({success:true,result:u.endsWith('/settings')?settings:u.endsWith('/subdomain')?{enabled:false,previews_enabled:false}:u.endsWith('/schedules')?{schedules:[]}:routes})});
 process.env.CLOUDFLARE_API_TOKEN='x';
 try { await fn(); } finally { globalThis.fetch=real; }
}
test('pre/post exigen que Simuladores conserve su ruta propia',async()=>{
 const others=[{pattern:'lucasramos.uy/links',script:'links'},{pattern:'lucasramos.uy/simuladores*',script:'simuladores'}];
 await withCloudflare(baselineRoutes,others,()=>run('pre'));
 await withCloudflare(expectedRoutes,others,()=>run('pre'));
 await withCloudflare(expectedRoutes,others,()=>run('post'));
 await assert.rejects(withCloudflare(baselineRoutes.filter(p=>!p.includes('poster')),others,()=>run('post')),/Proxy routes changed/);
 await assert.rejects(withCloudflare(expectedRoutes,others.filter(r=>r.script!=='simuladores'),()=>run('pre')),/Simuladores must remain/);
 await assert.rejects(withCloudflare([...expectedRoutes,'lucasramos.uy/simuladores*'],others.filter(r=>r.script!=='simuladores'),()=>run('pre')),/Proxy routes changed/);
});
test('rutas desconocidas o /tinta* de otro Worker detienen el deploy',async()=>{
 await assert.rejects(withCloudflare([...baselineRoutes,'lucasramos.uy/*'],[],()=>run('pre')),/Proxy routes changed/);
 await assert.rejects(withCloudflare(baselineRoutes,[{pattern:'lucasramos.uy/tinta*',script:'otro'}],()=>run('pre')),/another Worker/);
});
