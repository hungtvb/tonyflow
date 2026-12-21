'use strict';
const $=id=>document.getElementById(id),T=TF,A=TFAssets;
const names={flow:'Google Flow',chatgpt:'ChatGPT',grok:'Grok',gemini:'Gemini',muse:'Muse'};
const urls={flow:'https://flow.google.com/',chatgpt:'https://chatgpt.com/',grok:'https://grok.com/',gemini:'https://gemini.google.com/',muse:'https://muse.ai/'};
let S=T.newState(),view='queue',editing=null,activeWorkflow=null,nodes=[],presetEdit=null,version=0,tickBusy=false,timer,assetURLs=[];
let lastRendered='',profileSignature='',linkSource=null,graphResize=null;
const projectJobs=()=> $('allProjects').checked?S.jobs:S.jobs.filter(j=>!j.project||j.project===S.project);
const el=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e};
const button=(label,fn,cls='')=>{const b=el('button',cls,label);b.type='button';b.addEventListener('click',()=>doAsync(fn));return b};
const doAsync=fn=>Promise.resolve().then(fn).catch(e=>toast(e.message,true));
function toast(msg,error=false){const e=$('toast');e.textContent=msg;e.className=error?'error':'';e.hidden=false;clearTimeout(timer);timer=setTimeout(()=>e.hidden=true,4500)}
function selectValues(e){return Array.from(e.selectedOptions).map(o=>o.value)}
function options(e,items,keep=true){const old=keep?(e.multiple?selectValues(e):[e.value]):[];e.replaceChildren(...items.map(([val,txt])=>{const o=el('option','',txt);o.value=val;o.selected=old.includes(val);return o}));if(!e.multiple&&!e.selectedOptions.length&&e.options.length)e.selectedIndex=0}
async function request(action,data={}){
 const res=await chrome.runtime.sendMessage({scope:'TF_STUDIO',action,data});if(!res?.ok)throw Error(res?.error||'Extension worker did not respond');return res.data
}
async function mutate(action,data={},msg=''){const s=await request(action,data);if(s?.version){S=s;render()}if(msg)toast(msg);return s}
function go(name){view=name;document.querySelectorAll('.view').forEach(v=>v.hidden=v.id!=='v-'+name);document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===name));render(true);if(name==='providers')doAsync(refreshTabs)}
const empty=text=>el('div','empty',text);
function render(force=false){
 const shown=projectJobs(),running=shown.filter(j=>T.inFlight(j.status)).length,done=shown.filter(j=>j.status==='done').length;
 $('total').textContent=shown.length;$('active').textContent=running;$('done').textContent=done;$('review').textContent=shown.filter(j=>j.status==='review'||j.status==='failed').length;
 $('meter').style.width=(shown.length?done/shown.length*100:0)+'%';$('runBadge').textContent=S.run?'Scheduling · '+(S.runScope||'All projects'):'Tạm dừng';$('runBadge').className='chip '+(S.run?'running':'');$('pause').disabled=!S.run;$('start').disabled=S.run||!shown.some(j=>j.status==='queued');
 if(document.activeElement!==$('project'))$('project').value=S.project;$('projectNames').replaceChildren(...[...new Set([S.project,...(S.projects||[]),...S.jobs.map(j=>j.project).filter(Boolean)])].map(v=>{const o=el('option');o.value=v;return o}));
 const sig=JSON.stringify([view,S.project,$('allProjects').checked,S.jobs,S.assets,S.prompts,S.workflows,S.bindings,S.profiles,S.log.slice(-20),$('filter').value,$('albumFilter').value]);if(!force&&sig===lastRendered)return;lastRendered=sig;version++;
 if(view==='queue')renderQueue();
 if(view==='compose')options($('shotRefs'),S.assets.map(a=>[a.id,a.album+' / '+a.name]));
 if(view==='workflows'){renderWorkflows();renderNodes()}
 if(view==='prompts')renderPresets();
 if(view==='providers')renderProviders();
 if(view==='logs')renderLogs();
 if(view==='assets')doAsync(renderAssets);
}
function renderQueue(){
 const holder=$('queueList');holder.replaceChildren();const filter=$('filter').value;
 for(const j of projectJobs().filter(j=>!filter||j.status===filter)){
  const c=el('article','card'),head=el('div','card-head');head.append(el('h3','',j.title),el('span','chip '+j.status,j.status));c.append(head);
  c.append(el('div','meta',[names[j.provider],j.kind,j.model,j.ratio,j.duration,j.mode,j.outputs+' output',j.project,j.nodeKey].filter(Boolean).join(' · ')));
  c.append(el('p','preview',j.prompt));
  const assets=j.refs.map(id=>S.assets.find(a=>a.id===id)?.name||'Missing asset');if(assets.length||j.refNotes)c.append(el('p','meta','References: '+[...assets,j.refNotes].filter(Boolean).join(' · ')));
  if(j.depends.length){const deps=j.depends.map(id=>S.jobs.find(x=>x.id===id));c.append(el('p','meta','Depends: '+deps.map(x=>x?.title+' ('+x?.status+')').join(', ')))}
  if(j.inputFrom?.length){for(const id of j.inputFrom){const source=S.jobs.find(x=>x.id===id);for(const r of source?.results||[]){if(!r.url)continue;const line=el('div','result-row');line.append(el('span','',source.title+': '+r.kind),button('Open reference',()=>openResult(r)),button('Import as asset',()=>importResult(r,source.title)));c.append(line)}}}
  if(j.error)c.append(el('p','warn',j.error));
  if(j.status==='awaiting')c.append(el('div','info','Kiểm tra model, mode, tỷ lệ, số output và reference trên tab '+names[j.provider]+'. Nếu prompt bị thay đổi, TonyFlow sẽ không bấm Generate.'));
  for(let i=0;i<j.results.length;i++){const r=j.results[i],line=el('div','result-row');
   if(r.kind==='text'){line.append(el('div','result-text',r.text),button('Copy',()=>navigator.clipboard.writeText(r.text)))}
   else{line.append(el('span','',r.kind+' '+(i+1)+(r.downloadState?' · '+r.downloadState:'')),button('Open',()=>openResult(r)));if(T.validResultUrl(r.url)){line.append(button('Download',()=>mutate('download',{id:j.id,index:i},'Đã yêu cầu tải file')),button('Save asset',()=>importResult(r,j.title)))}else line.append(el('span','muted','Blob: tải từ provider'))}
   c.append(line)
  }
  const actions=el('div','job-actions');
  if(j.status==='queued'){actions.append(button('Edit',()=>editShot(j)),button('↑',()=>mutate('move',{id:j.id,direction:'up'})),button('↓',()=>mutate('move',{id:j.id,direction:'down'})),button('Skip',()=>mutate('skip',{id:j.id})),button('Delete',()=>mutate('delete',{id:j.id})))}
  if(j.status==='awaiting')actions.append(button('Mở tab AI',()=>focusTab(j.dispatch.tabId)),button('Xác nhận & Generate',()=>mutate('confirm',{id:j.id}),'primary'),button('Hủy chuẩn bị',()=>mutate('cancelPrep',{id:j.id})));
  if(j.status==='running'||j.status==='submitting')actions.append(button('Mở tab AI',()=>focusTab(j.dispatch.tabId)));
  if(['review','failed','skipped','done'].includes(j.status)){actions.append(button('Run again',()=>{if(confirm('Hãy kiểm tra job cũ trên provider để tránh phát sinh credit trùng. Xếp lại job?'))return mutate('retry',{id:j.id,confirmed:true})}),button('Delete',()=>mutate('delete',{id:j.id})));if(j.status==='review')actions.append(button('Mark done',()=>{if(confirm('Đánh dấu đã hoàn thành sau khi kiểm tra trên provider?'))return mutate('markDone',{id:j.id,confirmed:true})}));}
  c.append(actions);holder.append(c)
 }if(!holder.childElementCount)holder.append(empty('Chưa có shot phù hợp. Tạo shot hoặc nhập batch để bắt đầu.'));
}
async function focusTab(id){const tab=await chrome.tabs.get(id);await chrome.tabs.update(id,{active:true});if(tab.windowId!==undefined)await chrome.windows.update(tab.windowId,{focused:true})}
async function openResult(r){if(T.validResultUrl(r.url))return chrome.tabs.create({url:r.url});throw Error('Blob URL chỉ tồn tại trong tab tạo; mở tab AI để xem')}
async function importResult(r,title){
 if(!T.validResultUrl(r.url))throw Error('Không hỗ trợ blob');
 // User explicitly requested import; ordinary provider CORS/authorization still applies.
 const res=await fetch(r.url,{credentials:'omit',signal:AbortSignal.timeout(30000)});if(!res.ok)throw Error('Không đọc được URL media. Tải từ provider rồi import thủ công.');
 const blob=await res.blob();if(!/^(image|video)\//.test(blob.type))throw Error('URL không trả về ảnh hoặc video hợp lệ.');
 const extension=blob.type.split('/')[1].split(';')[0].replace('jpeg','jpg');await storeAsset(new File([blob],T.safe(title)+'.'+extension,{type:blob.type}),S.project);toast('Đã lưu media vào thư viện');
}
function shotData(){return {title:$('shotTitle').value,provider:$('shotProvider').value,kind:$('shotKind').value,prompt:$('shotPrompt').value,model:$('shotModel').value,mode:$('shotMode').value,ratio:$('shotRatio').value,duration:$('shotDuration').value,outputs:Number($('shotOutputs').value),refs:selectValues($('shotRefs')),refNotes:$('shotRefNotes').value}}
function editShot(j){editing=j.id;go('compose');$('composeTitle').textContent='Chỉnh sửa '+j.title;for(const [id,key] of Object.entries({shotTitle:'title',shotProvider:'provider',shotKind:'kind',shotPrompt:'prompt',shotModel:'model',shotMode:'mode',shotRatio:'ratio',shotDuration:'duration',shotOutputs:'outputs',shotRefNotes:'refNotes'}))$(id).value=j[key]||'';for(const o of $('shotRefs').options)o.selected=j.refs.includes(o.value)}
function resetShot(){editing=null;$('shotForm').reset();$('composeTitle').textContent='Tạo shot'}
function renderWorkflows(){const h=$('workflowList');h.replaceChildren();for(const wf of S.workflows){const c=el('div','card');c.append(el('h3','',wf.name),el('p','meta',wf.nodes.length+' node · '+wf.nodes.map(n=>n.key).join(' → ')));const row=el('div','job-actions');row.append(button('Queue workflow',()=>mutate('workflowRun',{id:wf.id},'Workflow đã vào queue'),'primary'),button('Edit',()=>{activeWorkflow=wf.id;nodes=structuredClone(wf.nodes);$('wfName').value=wf.name;renderNodes()}),button('Delete',()=>{if(confirm('Xóa workflow đã lưu?'))return mutate('workflowDelete',{id:wf.id})}));c.append(row);h.append(c)}if(!h.childElementCount)h.append(empty('Chưa có workflow. Thêm node để xây pipeline.'))}
function renderNodes(){renderGraph();const h=$('nodeList');h.replaceChildren();for(const n of nodes){const row=el('div','node-box'),left=el('div');left.append(el('strong','',n.key+' · '+(n.title||'Node')),el('small','',names[n.provider]+' · '+n.kind+' · '+((n.depends||[]).length?' ← '+n.depends.join(', '):'Start')));const actions=el('div','job-actions');actions.append(button('Edit',()=>{for(const [k,v]of Object.entries({nodeKey:n.key,nodeName:n.title,nodeProvider:n.provider,nodeKind:n.kind,nodePrompt:n.prompt,nodeDepends:(n.depends||[]).join(','),nodeInputs:(n.inputFrom||[]).join(',')}))$(k).value=v||''}),button('×',()=>{nodes=nodes.filter(x=>x.key!==n.key);renderNodes()}));row.append(left,actions);h.append(row)}}
function renderGraph(){
 const cols=$('graphColumns'),graph=$('workflowGraph'),canvas=$('graphLines');cols.replaceChildren();
 if(graphResize){graphResize.disconnect();graphResize=null}
 if(!nodes.length){cols.append(empty('Tạo node để xem đồ thị workflow'));canvas.width=1;canvas.height=1;return}
 let ordered;try{ordered=T.levels(nodes)}catch{cols.append(el('div','info','Đồ thị chưa hợp lệ. Kiểm tra key, dependency hoặc cycle.'));canvas.width=1;canvas.height=1;return}
 const groups=new Map();for(const n of ordered){if(!groups.has(n.level))groups.set(n.level,[]);groups.get(n.level).push(n.node)}
 for(const [level,items]of groups){
  const col=el('div','graph-column');col.append(el('span','meta','Stage '+(level+1)));
  for(const n of items){const card=el('div','graph-node'+(linkSource===n.key?' selected':''));card.dataset.key=n.key;
    card.append(el('small','',n.key),el('strong','',n.title||n.key),el('span','meta',names[n.provider]+' · '+n.kind));
    const connect=button(linkSource&&linkSource!==n.key?'Connect here':linkSource===n.key?'Cancel link':'Link output',()=>{if(linkSource&&linkSource!==n.key){const prev=[...(n.depends||[])];n.depends=[...new Set([...prev,linkSource])];try{T.workflowValidate(nodes)}catch(e){n.depends=prev;throw e}linkSource=null}else linkSource=linkSource===n.key?null:n.key;renderNodes()});
    card.append(connect);if(n.depends?.length){const list=el('div','graph-deps');for(const src of n.depends)list.append(button(src+' ×',()=>{n.depends=n.depends.filter(d=>d!==src);n.inputFrom=(n.inputFrom||[]).filter(d=>d!==src);renderNodes()}));card.append(list)}
    col.append(card);
  }cols.append(col);
 }
 function draw(){
  if(!graph.clientWidth||!cols.clientHeight)return;const w=cols.scrollWidth,h=cols.scrollHeight,scale=devicePixelRatio||1;
  canvas.width=Math.ceil(w*scale);canvas.height=Math.ceil(h*scale);canvas.style.width=w+'px';canvas.style.height=h+'px';const ctx=canvas.getContext('2d');ctx.scale(scale,scale);ctx.strokeStyle='#7293c3';ctx.lineWidth=2;
  const base=cols.getBoundingClientRect(),elements=new Map(Array.from(cols.querySelectorAll('[data-key]')).map(e=>[e.dataset.key,e]));
  for(const n of nodes)for(const key of n.depends||[]){const a=elements.get(key)?.getBoundingClientRect(),b=elements.get(n.key)?.getBoundingClientRect();if(!a||!b)continue;const x1=a.right-base.left,y1=a.top+a.height/2-base.top,x2=b.left-base.left,y2=b.top+b.height/2-base.top;ctx.beginPath();ctx.moveTo(x1,y1);const dx=Math.max(16,(x2-x1)/2);ctx.bezierCurveTo(x1+dx,y1,x2-dx,y2,x2,y2);ctx.stroke();ctx.beginPath();ctx.moveTo(x2-7,y2-4);ctx.lineTo(x2,y2);ctx.lineTo(x2-7,y2+4);ctx.stroke();}
 }
 requestAnimationFrame(draw);graphResize=new ResizeObserver(draw);graphResize.observe(cols);
}
const splitKeys=v=>v.split(',').map(x=>x.trim()).filter(Boolean);
function nodeFromForm(){return {key:$('nodeKey').value.trim(),title:$('nodeName').value,provider:$('nodeProvider').value,kind:$('nodeKind').value,prompt:$('nodePrompt').value,depends:splitKeys($('nodeDepends').value),inputFrom:splitKeys($('nodeInputs').value)}}
async function storeAsset(file,album){if(!/^(image|video)\//.test(file.type)||file.size>100*1024*1024)throw Error('Chỉ nhận ảnh/video ≤100 MB mỗi file');const id=T.uid();await A.put({id,name:file.name,blob:file});try{await mutate('assetRegister',{asset:{id,name:file.name,album}})}catch(e){await A.remove(id);throw e}}
async function renderAssets(){
 const gen=++version;for(const url of assetURLs)URL.revokeObjectURL(url);assetURLs=[];const h=$('assetsList');h.replaceChildren();
 options($('albumFilter'),[['','Tất cả album'],...[...new Set(S.assets.map(a=>a.album))].map(a=>[a,a])]);
 const filtered=S.assets.filter(a=>!$('albumFilter').value||a.album===$('albumFilter').value);
 for(const a of filtered){const asset=await A.get(a.id);if(gen!==version||view!=='assets')return;const c=el('article','card');if(asset?.blob&&a.type.startsWith('image/')){const img=el('img','asset-preview');const url=URL.createObjectURL(asset.blob);assetURLs.push(url);img.src=url;img.alt=a.name;c.append(img)}else{c.append(el('div','asset-preview video','▶'))}
 c.append(el('h3','',a.name),el('p','meta',a.album+' · '+(a.size/1024/1024).toFixed(2)+' MB'));
 const row=el('div','job-actions');row.append(button('Download',async()=>{if(!asset?.blob)throw Error('Missing binary');exportBlob(asset.blob,a.name)}),button('Delete',()=>{if(confirm('Xóa asset '+a.name+'?'))return mutate('assetDelete',{id:a.id})}));if(a.type.startsWith('video/'))row.append(button('Extract last frame',()=>extractFrame(asset,a.album)));c.append(row);h.append(c)}
 if(!filtered.length)h.append(empty('Nhập ảnh nhân vật hoặc video để tạo thư viện.'));
}
async function extractFrame(asset,album){
 if(!asset?.blob)throw Error('Asset not found');const url=URL.createObjectURL(asset.blob);const v=document.createElement('video');v.preload='auto';v.muted=true;v.src=url;
 try{const wait=(event,timeout=12000)=>new Promise((resolve,reject)=>{let id=setTimeout(()=>reject(Error('Video decode timeout')),timeout);v.addEventListener(event,()=>{clearTimeout(id);resolve()},{once:true});v.addEventListener('error',()=>{clearTimeout(id);reject(Error('Unsupported video'))},{once:true})});
 await wait('loadedmetadata');if(!Number.isFinite(v.duration)||!v.videoWidth)throw Error('Cannot decode video');const t=Math.max(0,v.duration-Math.min(.08,v.duration*.05));const seeking=wait('seeked');v.currentTime=t;await seeking;
 const canvas=document.createElement('canvas');canvas.width=v.videoWidth;canvas.height=v.videoHeight;canvas.getContext('2d').drawImage(v,0,0);const blob=await new Promise(r=>canvas.toBlob(r,'image/png'));if(!blob)throw Error('Frame extraction failed');
 await storeAsset(new File([blob],T.safe(asset.name.replace(/\.[^.]+$/,''))+'-last-frame.png',{type:'image/png'}),album);toast('Đã lưu frame cuối')
 }finally{URL.revokeObjectURL(url);v.removeAttribute('src');v.load()}
}
function renderPresets(){const h=$('presetList');h.replaceChildren();for(const p of S.prompts){const c=el('article','card');c.append(el('h3','',p.name),el('p','preview',p.prompt));const a=el('div','job-actions');a.append(button('Dùng prompt',()=>{resetShot();go('compose');$('shotTitle').value=p.name;$('shotPrompt').value=p.prompt;$('shotProvider').value=p.provider;$('shotKind').value=p.kind}),button('Edit',()=>{presetEdit=p.id;$('presetName').value=p.name;$('presetPrompt').value=p.prompt;$('presetProvider').value=p.provider;$('presetKind').value=p.kind}),button('Delete',()=>mutate('templateDelete',{id:p.id})));c.append(a);h.append(c)}}
function renderProviders(){
 const h=$('providerCards');h.replaceChildren();for(const provider of T.providers){const p=S.bindings[provider],c=el('div','card');c.append(el('h3','',names[provider]),el('p','meta',p?'Bound · '+(p.title||p.tabId):'Chưa kết nối'));c.append(button('Thiết lập',()=>{$('profileProvider').value=provider;loadProfile();refreshTabs()}));h.append(c)}
 const p=$('profileProvider').value,kind=$('profileKind').value;const b=S.bindings[p];$('boundInfo').textContent=b?'Tab #'+b.tabId+' · '+b.title:'Chưa có tab kết nối cho '+names[p];
 const signature=JSON.stringify([p,kind,S.profiles[p]?.[kind]||{}]);if(signature!==profileSignature)loadProfile();
}
function loadProfile(){const p=$('profileProvider').value,k=$('profileKind').value,profile=S.profiles[p]?.[k]||{};profileSignature=JSON.stringify([p,k,profile]);for(const role of ['prompt','submit','result','file','busy','error'])$('sel-'+role).value=profile[role]||'';$('settingsRules').value=JSON.stringify(profile.settings||{},null,2);}
async function refreshTabs(){const p=$('profileProvider').value,tabs=(await chrome.tabs.query({})).filter(t=>T.providerFor(t.url)===p);options($('tabSelect'),tabs.map(t=>[String(t.id),t.title||t.url]));if(!tabs.length)options($('tabSelect'),[['','Không có tab phù hợp']]);}
function getProfile(){return {...Object.fromEntries(['prompt','submit','result','file','busy','error'].map(role=>[role,$('sel-'+role).value])),settings:JSON.parse($('settingsRules').value||'{}')}}
function renderLogs(){const h=$('logList');h.replaceChildren(...S.log.slice().reverse().map(x=>{const c=el('div','log-entry '+(x.level==='warn'?'warn':''));c.append(el('div','meta',new Date(x.ts).toLocaleString()),el('div','',x.message));return c}));if(!h.childElementCount)h.append(empty('Chưa có nhật ký.'))}
function exportBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function exportJSON(obj,name){exportBlob(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}),name)}
function settingsForm(){for(const k of ['concurrency','timeout','delay','confirm','download','notification','autoHandoff','bridge','bridgePort','bridgeToken']){const e=$(k);if(e.type==='checkbox')e.checked=!!S.settings[k];else e.value=S.settings[k]??''}}
function on(id,fn){$(id).addEventListener('click',()=>doAsync(fn))}
async function init(){
 for(const id of ['shotProvider','nodeProvider','presetProvider','profileProvider'])options($(id),T.providers.map(p=>[p,names[p]]),false);
 for(const [role,label] of Object.entries({prompt:'Prompt field',submit:'Generate / Send',result:'Result selector',file:'File input (tùy chọn)',busy:'Busy indicator (tùy chọn)',error:'Error message (tùy chọn)'})){
  const row=el('div','selector'),l=el('label','',label),input=el('input');input.id='sel-'+role;input.placeholder=role==='file'?'input[type=file]':'CSS selector';l.append(input);row.append(l);
  if(role!=='file')row.append(button('Pick',async()=>{const p=$('profileProvider').value,k=$('profileKind').value;await mutate('profile',{provider:p,kind:k,profile:getProfile()});await mutate('pick',{provider:p,kind:k,role});await focusTab(S.bindings[p].tabId);toast('Chọn phần tử trên tab AI')}));$('selectors').append(row)
 }
 document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.view)));
 document.querySelectorAll('[data-go]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.go)));
 $('filter').addEventListener('change',()=>render(true));$('allProjects').addEventListener('change',()=>render(true));$('albumFilter').addEventListener('change',()=>render(true));
 $('project').addEventListener('change',()=>doAsync(()=>mutate('project',{name:$('project').value})));
 on('expand',()=>chrome.tabs.create({url:chrome.runtime.getURL('studio.html')}));
 on('start',()=>mutate('start',{allProjects:$('allProjects').checked}));on('pause',()=>mutate('pause'));on('clearFinished',()=>{if(confirm('Dọn job đã kết thúc, giữ những job đang là dependency?'))return mutate('clearFinished')});
 on('exportQueue',()=>exportJSON({project:S.project,shots:projectJobs().map(({title,provider,kind,prompt,model,mode,ratio,duration,outputs,refs,refNotes})=>({title,provider,kind,prompt,model,mode,ratio,duration,outputs,refs,refNotes}))},T.safe(S.project)+'-shots.json'));
 on('exportArchive',()=>exportJSON({format:'tonyflow-project-v1',project:S.project,jobs:S.jobs.filter(j=>j.project===S.project).map(({title,provider,kind,prompt,model,mode,ratio,duration,outputs,refs,refNotes})=>({title,provider,kind,prompt,model,mode,ratio,duration,outputs,refs,refNotes})),workflows:S.workflows,prompts:S.prompts},T.safe(S.project)+'-project.json'));
 $('archiveFile').addEventListener('change',()=>doAsync(async()=>{const f=$('archiveFile').files[0];if(!f)return;const archive=JSON.parse(await f.text());if(confirm('Import định nghĩa shot/workflow/preset, không khôi phục file media hoặc lịch sử chạy?'))await mutate('archiveImport',{archive},'Project imported');$('archiveFile').value=''}));
 $('shotForm').addEventListener('submit',e=>{e.preventDefault();doAsync(async()=>{const j=shotData();await mutate(editing?'updateJob':'add',editing?{id:editing,job:j}:{job:j},'Shot saved');resetShot();go('queue')})});on('cancelEdit',resetShot);
 on('importBatch',async()=>{await mutate('batch',{text:$('batch').value,defaults:{provider:$('shotProvider').value,kind:$('shotKind').value}},'Batch imported');$('batch').value='';go('queue')});
 $('batchFile').addEventListener('change',()=>doAsync(async()=>{const f=$('batchFile').files[0];if(f)$('batch').value=await f.text();$('batchFile').value=''}));
 on('nodeAdd',()=>{const n=nodeFromForm();if(!n.key||!n.prompt)throw Error('Cần node key và prompt');nodes=nodes.filter(x=>x.key!==n.key);nodes.push(n);renderNodes();$('nodeKey').value='';$('nodeName').value='';$('nodePrompt').value='';$('nodeDepends').value='';$('nodeInputs').value=''});
 on('wfSave',async()=>{await mutate('workflowSave',{id:activeWorkflow,name:$('wfName').value,nodes},'Workflow saved');activeWorkflow=null;nodes=[];$('wfName').value='';renderNodes()});
 on('wfReset',()=>{activeWorkflow=null;nodes=[];$('wfName').value='';renderNodes()});
 on('wfDemo',()=>{activeWorkflow=null;$('wfName').value='Linh & Quân — Hẹn hò';nodes=[{key:'script',title:'Viết shot',provider:'chatgpt',kind:'text',prompt:'Viết prompt tiếng Anh cho cảnh Linh và Quân hẹn hò ăn bánh tráng vỉa hè, lãng mạn hài hước.',depends:[]},{key:'scene',title:'Tạo cảnh',provider:'flow',kind:'image',prompt:'Create a cinematic reference image based on: {{script.text}}',depends:['script']},{key:'video',title:'Tạo video',provider:'flow',kind:'video',prompt:'Animate this scene with natural acting: {{script.text}}',depends:['script','scene'],inputFrom:['scene']}];renderNodes()});
 on('wfWrite',()=>{$('wfJson').value=JSON.stringify({name:$('wfName').value,nodes},null,2)});
 on('wfRead',()=>{const obj=JSON.parse($('wfJson').value);T.workflowValidate(obj.nodes);T.instantiate(obj.nodes);activeWorkflow=null;nodes=obj.nodes;$('wfName').value=obj.name||'Workflow';renderNodes()});
 $('assetFiles').addEventListener('change',()=>doAsync(async()=>{for(const f of $('assetFiles').files)await storeAsset(f,$('album').value);$('assetFiles').value='';toast('Media saved')}));
 on('presetSave',async()=>{await mutate('templateSave',{id:presetEdit,name:$('presetName').value,prompt:$('presetPrompt').value,provider:$('presetProvider').value,kind:$('presetKind').value},'Preset saved');presetEdit=null;$('presetName').value='';$('presetPrompt').value=''});
 for(const id of ['profileProvider','profileKind'])$(id).addEventListener('change',()=>{loadProfile();doAsync(refreshTabs)});
 on('refreshTabs',refreshTabs);on('openProvider',()=>chrome.tabs.create({url:urls[$('profileProvider').value]}));on('bindTab',()=>mutate('bind',{tabId:Number($('tabSelect').value),provider:$('profileProvider').value},'Connected'));
 on('profileSave',()=>mutate('profile',{provider:$('profileProvider').value,kind:$('profileKind').value,profile:getProfile()},'Profile saved'));
 on('discover',async()=>{const out=await request('discover',{provider:$('profileProvider').value,kind:$('profileKind').value});$('diagnostic').textContent=JSON.stringify(out,null,2);if(out.promptCandidates.length===1&&!$('sel-prompt').value)$('sel-prompt').value=out.promptCandidates[0].selector;if(out.submitCandidates.length===1&&!$('sel-submit').value)$('sel-submit').value=out.submitCandidates[0].selector;toast('Kiểm tra gợi ý trước khi lưu')});
 on('profileTest',async()=>{await mutate('profile',{provider:$('profileProvider').value,kind:$('profileKind').value,profile:getProfile()});const st=await request('inspect',{provider:$('profileProvider').value,kind:$('profileKind').value});$('diagnostic').textContent=JSON.stringify({prompt:st.promptOK,submit:st.submitOK,ready:st.ready,resultSelector:st.resultValid,resultCount:st.media.length,busy:st.busy,error:st.error,hints:st.detail},null,2)});
 on('exportLog',()=>exportJSON(S.log,'tonyflow-log.json'));
 $('nav').addEventListener('click',e=>{if(e.target.dataset.view==='settings')settingsForm()});
 on('saveSettings',async()=>{const settings={};for(const k of ['concurrency','timeout','delay','confirm','download','notification','autoHandoff','bridge','bridgePort','bridgeToken'])settings[k]=$(k).type==='checkbox'?$(k).checked:$(k).value;const origins=[];if(settings.autoHandoff)origins.push('https://*.googleusercontent.com/*','https://storage.googleapis.com/*','https://flow-content.google/*','https://*.oaiusercontent.com/*','https://*.oaistatic.com/*','https://*.grok.com/*','https://*.x.ai/*','https://*.muse.ai/*');
 if(settings.bridge){if(settings.bridgeToken.length<24)throw Error('Bridge token must be at least 24 characters');origins.push('http://127.0.0.1/*')}
 if(origins.length&&!await chrome.permissions.request({origins}))throw Error('Requested permission not granted');
 await mutate('settings',{settings},'Settings saved')});
 S=await request('state');settingsForm();render(true);
 chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes['tonyflow.state.v1']?.newValue){S=changes['tonyflow.state.v1'].newValue;render()}});
 setInterval(()=>{if(tickBusy)return;tickBusy=true;request('tick').then(s=>{S=s;render()}).catch(e=>{if(view==='queue')console.warn(e)}).finally(()=>tickBusy=false)},2500);
}
init().catch(e=>toast(e.message,true));
