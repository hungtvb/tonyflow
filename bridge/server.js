'use strict';
/* Local MCP stdio + authenticated HTTP command mailbox for the extension. */
const http=require('node:http'),crypto=require('node:crypto'),readline=require('node:readline');
const port=Number(process.env.TONYFLOW_PORT||8765),token=process.env.TONYFLOW_TOKEN||'';
const tools=[
 {name:'tonyflow_enqueue',description:'Queue a prompt for human-supervised AI production. Does not start generation.',inputSchema:{type:'object',properties:{title:{type:'string'},prompt:{type:'string',minLength:1,maxLength:20000},provider:{type:'string',enum:['flow','chatgpt','grok','gemini','muse']},kind:{type:'string',enum:['video','image','text']},refs:{type:'array',items:{type:'string'},maxItems:12},refNotes:{type:'string'},model:{type:'string'},mode:{type:'string'},ratio:{type:'string'},duration:{type:'string'},outputs:{type:'integer',minimum:1,maximum:4}},required:['prompt','provider','kind'],additionalProperties:false}},
 {name:'tonyflow_status',description:'Read queue state and summaries. No credentials or media bytes.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'tonyflow_list_workflows',description:'List saved workflows and their node metadata.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'tonyflow_queue_workflow',description:'Instantiate a saved workflow into the queue. Does not start generation.',inputSchema:{type:'object',properties:{id:{type:'string'}},required:['id'],additionalProperties:false}},
 {name:'tonyflow_assets',description:'List local reference asset metadata and IDs.',inputSchema:{type:'object',properties:{},additionalProperties:false}}
];
const actions={'tonyflow_enqueue':'enqueue','tonyflow_status':'status','tonyflow_list_workflows':'workflows','tonyflow_queue_workflow':'queueWorkflow','tonyflow_assets':'assets'};
const allowedVersions=new Set(['2024-11-05','2025-03-26','2025-06-18','2025-11-25']);
function validate(name,args){
 if(!args||typeof args!=='object'||Array.isArray(args))throw Error('Arguments must be an object');
 const schema=tools.find(t=>t.name===name)?.inputSchema;if(!schema)throw Error('Unknown tool');
 if(Object.keys(args).some(k=>!(k in schema.properties)))throw Error('Unknown argument');
 for(const k of schema.required||[])if(!(k in args))throw Error('Missing '+k);
 for(const [k,v]of Object.entries(args)){const p=schema.properties[k];if(p.type==='string'&&typeof v!=='string'||p.type==='integer'&&!Number.isInteger(v)||p.type==='array'&&(!Array.isArray(v)||v.some(x=>typeof x!=='string')))throw Error('Invalid '+k);if(p.enum&&!p.enum.includes(v))throw Error('Invalid '+k);if(p.minLength!==undefined&&v.length<p.minLength||p.maxLength!==undefined&&v.length>p.maxLength||p.maxItems!==undefined&&v.length>p.maxItems||p.minimum!==undefined&&v<p.minimum||p.maximum!==undefined&&v>p.maximum)throw Error('Out of range '+k)}
}
function mailbox({authToken,waitMs=65000}){
 const pending=new Map();
 const check=req=>{const h=Buffer.from(req.headers.authorization||''),x=Buffer.from('Bearer '+authToken);return h.length===x.length&&crypto.timingSafeEqual(h,x)};
 const json=(res,code,data)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data))};
 const server=http.createServer(async(req,res)=>{
  if(!check(req)){json(res,401,{error:'Unauthorized'});return}
  if(req.method==='GET'&&req.url==='/extension/poll'){json(res,200,{commands:[...pending.values()].slice(0,8).map(({id,type,args})=>({id,type,args}))});return}
  if(req.method==='POST'&&req.url==='/extension/result'){
    try{const chunks=[];let count=0;for await(const chunk of req){count+=chunk.length;if(count>1024*1024)throw Error('Body limit');chunks.push(chunk)}const payload=JSON.parse(Buffer.concat(chunks).toString('utf8')),entry=pending.get(payload.id);if(!entry){json(res,404,{error:'Unknown command'});return}pending.delete(entry.id);clearTimeout(entry.timer);entry.resolve(payload.response);json(res,200,{ok:true})}catch{json(res,400,{error:'Invalid result payload'})}return;
  }
  json(res,404,{error:'Not found'});
 });
 function command(type,args){if(pending.size>=100)return Promise.reject(Error('Mailbox busy'));return new Promise((resolve,reject)=>{const id=crypto.randomUUID(),timer=setTimeout(()=>{pending.delete(id);reject(Error('Extension did not answer. Enable localhost bridge and open TonyFlow. A queued action may have completed; inspect queue before retry.'))},waitMs);pending.set(id,{id,type,args,timer,resolve,reject})})}
 function close(){for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Bridge closed'))}pending.clear();server.close()}
 return {server,command,close};
}
function attachMcp(input,output,box){
 const send=m=>output.write(JSON.stringify(m)+'\n');
 const response=(id,result)=>send({jsonrpc:'2.0',id,result});
 const error=(id,code,message)=>send({jsonrpc:'2.0',id,error:{code,message}});
 const rl=readline.createInterface({input,crlfDelay:Infinity});
 rl.on('line',async line=>{
  let req;try{if(Buffer.byteLength(line)>1024*1024)throw Error('Line too long');req=JSON.parse(line)}catch{error(null,-32700,'Parse error');return}
  if(req?.jsonrpc!=='2.0'||typeof req.method!=='string'){error(req?.id??null,-32600,'Invalid Request');return}
  if(req.id===undefined)return;
  const id=req.id;
  try{
   if(req.method==='initialize'){const requested=req.params?.protocolVersion;response(id,{protocolVersion:allowedVersions.has(requested)?requested:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'tonyflow-local',version:'0.1.0'}})}
   else if(req.method==='ping')response(id,{});
   else if(req.method==='tools/list')response(id,{tools});
   else if(req.method==='tools/call'){
     try{const name=req.params?.name,args=req.params?.arguments||{};validate(name,args);const r=await box.command(actions[name],args);response(id,{content:[{type:'text',text:JSON.stringify(r)}],...(r?.error?{isError:true}:{})})}catch(e){response(id,{content:[{type:'text',text:e.message}],isError:true})}
   }else error(id,-32601,'Method not found')
  }catch(e){error(id,-32603,e.message)}
 });return rl;
}
if(require.main===module){
 if(token.length<24||!Number.isInteger(port)||port<1024||port>65535){console.error('Set TONYFLOW_TOKEN (≥24 characters) and valid TONYFLOW_PORT.');process.exit(1)}
 const box=mailbox({authToken:token});box.server.on('error',e=>{console.error('Local bridge: '+e.message);process.exit(1)});box.server.listen(port,'127.0.0.1',()=>console.error('TonyFlow bridge ready on localhost:'+port));const rl=attachMcp(process.stdin,process.stdout,box);rl.on('close',()=>box.close());process.on('SIGTERM',()=>{box.close();process.exit(0)})
}
module.exports={mailbox,attachMcp,validate,tools};
