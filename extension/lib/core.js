/* TonyFlow own queue and workflow domain model. No provider-specific endpoint knowledge. */
(function(root){
 const VERSION=1, providers=['flow','chatgpt','grok','gemini','muse'];
 const uid=()=>crypto.randomUUID();
 const clip=(x,n=20000)=>String(x??'').trim().slice(0,n);
 const integer=(x,min,max,d)=>Math.min(max,Math.max(min,Number.isFinite(Number(x))&&String(x).trim()!==''?Math.trunc(Number(x)):d));
 const statuses=['queued','preparing','awaiting','submitting','running','done','failed','review','skipped'];
 const inFlight=s=>['preparing','awaiting','submitting','running'].includes(s);
 const newState=()=>({version:VERSION,project:'TonyFlow Studio',projects:['TonyFlow Studio'],jobs:[],assets:[],prompts:[],workflows:[],profiles:{},bindings:{},settings:{concurrency:1,timeout:10,delay:8,confirm:true,download:false,notification:true,autoHandoff:false,bridge:false,bridgeToken:'',bridgePort:8765},run:false,runScope:null,log:[],lastRunAt:0});
 const normalizeKind=k=>['video','image','text'].includes(k)?k:'video';
 function makeJob(input={},index=0){
   const prompt=clip(input.prompt);
   if(!prompt)throw Error('Prompt is required');
   const provider=providers.includes(input.provider)?input.provider:'flow';
   return {id:uid(), title:clip(input.title||input.name||'Shot '+String(index+1).padStart(2,'0'),100),project:clip(input.project,100),provider,kind:normalizeKind(input.kind),prompt,refs:[...new Set(Array.isArray(input.refs)?input.refs.map(v=>clip(v,100)):[])].slice(0,12),
   refNotes:clip(input.refNotes||input.references,4000),model:clip(input.model,100),mode:clip(input.mode,100),ratio:clip(input.ratio,20),duration:clip(input.duration,20),outputs:integer(input.outputs,1,4,1),depends:[],status:'queued',results:[],error:'',createdAt:Date.now(),updatedAt:Date.now(),attempt:0,dispatch:null};
 }
 function parseBatch(text,defaults={}){
   const str=clip(text,500000);if(!str)return [];
   let src;
   if(/^[\[{]/.test(str)){const obj=JSON.parse(str);src=Array.isArray(obj)?obj:obj.jobs||obj.shots;}
   else src=str.split(/\n\s*\n|\n---+\n/).filter(v=>v.trim()).map(prompt=>({prompt}));
   if(!Array.isArray(src)||src.length>200)throw Error('Expected array of ≤ 200 shots');
   return src.map((v,i)=>makeJob({...defaults,...(typeof v==='string'?{prompt:v}:v)},i));
 }
 function workflowValidate(nodes){
   if(!Array.isArray(nodes)||!nodes.length||nodes.length>200)throw Error('Workflow needs 1–200 nodes');
   const index=new Map();
   for(const n of nodes){if(!n||typeof n.key!=='string'||!n.key.trim()||index.has(n.key))throw Error('Unique node key required');index.set(n.key,n);}
   const seen=new Set(),stack=new Set(),sort=[];
   function visit(key){if(stack.has(key))throw Error('Workflow cycle detected: '+key);if(seen.has(key))return;const n=index.get(key);if(!n)throw Error('Unknown dependency: '+key);stack.add(key);for(const dep of Array.isArray(n.depends)?n.depends:[])visit(dep);stack.delete(key);seen.add(key);sort.push(n);}
   for(const key of index.keys())visit(key);return sort;
 }
 function instantiate(nodes,project=''){
   const sorted=workflowValidate(nodes);
   const indexes=new Map(sorted.map((n,i)=>[n.key,makeJob({...n,project:n.project||project},i)]));
   return sorted.map(n=>{const j=indexes.get(n.key);j.nodeKey=n.key;j.depends=(n.depends||[]).map(key=>indexes.get(key).id);j.inputFrom=(n.inputFrom||[]).map(key=>{if(!(n.depends||[]).includes(key))throw Error('inputFrom must be a direct dependency');return indexes.get(key).id});return j;});
 }
 function eligible(jobs,bindings,concurrency=1,project=null){
   const active=jobs.filter(j=>inFlight(j.status));const slots=Math.max(0,concurrency-active.length);const used=new Set(active.map(j=>j.dispatch?.tabId||bindings[j.provider]?.tabId).filter(Boolean));
   const byId=new Map(jobs.map(j=>[j.id,j]));const list=[];
   for(const j of jobs){
     if(list.length>=slots)break;
     if(j.status!=='queued'||(project&&j.project&&j.project!==project)||!j.depends.every(k=>byId.get(k)?.status==='done'))continue;
     const tab=bindings[j.provider]?.tabId;if(!tab||used.has(tab))continue;used.add(tab);list.push(j);
   }return list;
 }
 function interpolate(job,jobs){let p=job.prompt;for(const id of job.depends){const upstream=jobs.find(j=>j.id===id);if(!upstream)continue;const v=upstream.results.filter(r=>r.kind==='text').map(r=>r.text).join('\n');if(upstream.nodeKey)p=p.split('{{'+upstream.nodeKey+'.text}}').join(v);}return p;}
 function candidateResults(base,current,kind){
   const old=new Set(base.map(r=>r.key));const unique=new Map();
   for(const r of current||[]){if(r.kind===kind&&r.key&&!old.has(r.key)&&!unique.has(r.key))unique.set(r.key,r);}return [...unique.values()];
 }
 function safe(s){return clip(s,100).replace(/[<>:"/\\|?*\x00-\x1F]/g,'-').replace(/^\.+|\.+$/g,'').trim()||'untitled'}
 function filename(project,j,n,r){let ext=r.kind==='image'?'png':'mp4';try{const m=new URL(r.url).pathname.match(/\.(png|jpe?g|webp|avif|mp4|webm|mov)$/i);if(m)ext=m[1].toLowerCase()}catch{}return 'TonyFlow/'+safe(project)+'/'+safe(j.title)+'-'+String(n+1).padStart(2,'0')+'.'+ext;}
 function providerFor(url){try{const u=new URL(url),h=u.hostname;if(u.protocol!=='https:')return null;if(h==='flow.google.com'||h==='labs.google'&&/^\/fx\//.test(u.pathname))return 'flow';if(h==='chatgpt.com')return 'chatgpt';if(h==='grok.com')return 'grok';if(h==='gemini.google.com')return 'gemini';if(h==='muse.ai'||h.endsWith('.muse.ai'))return 'muse';}catch{}return null}
 function validResultUrl(url){try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password}catch{return false}}
 function canBind(state,provider,tabId){return !state.jobs.some(j=>inFlight(j.status)&&(j.provider===provider||j.dispatch?.tabId===tabId))}
 function recover(state){for(const j of state.jobs){if(j.status==='submitting'||j.status==='preparing'){j.status='review';j.error='Interrupted before submission confirmation; check provider before retry.';state.run=false}}return state;}
 function allowedMediaHost(url){
   try{const u=new URL(url),h=u.hostname;if(u.protocol!=='https:'||u.username||u.password)return false;
     return ['flow.google.com','storage.googleapis.com','flow-content.google','chatgpt.com','grok.com','gemini.google.com','muse.ai'].includes(h)||['.googleusercontent.com','.oaiusercontent.com','.oaistatic.com','.grok.com','.x.ai','.muse.ai'].some(s=>h.endsWith(s)||h===s.slice(1));
   }catch{return false}
 }
 function levels(nodes){const topo=workflowValidate(nodes),depth=new Map();for(const node of topo)depth.set(node.key,Math.max(0,...(node.depends||[]).map(k=>depth.get(k)+1)));return topo.map(node=>({node,level:depth.get(node.key)}))}
 const api={VERSION,providers,statuses,inFlight,newState,makeJob,parseBatch,workflowValidate,instantiate,eligible,interpolate,candidateResults,safe,filename,providerFor,validResultUrl,allowedMediaHost,levels,canBind,recover,integer,clip,uid};
 if(typeof module!=='undefined')module.exports=api;else root.TF=api;
})(globalThis);
