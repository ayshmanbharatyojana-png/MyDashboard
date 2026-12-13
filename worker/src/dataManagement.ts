export interface DataEnv { DB: D1Database; DATA_IMPORT_SECRET?: string }
type Actor = { id: number | string; username: string; role: string; block?: string | null; unit?: string | null };
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const canImport=(a:Actor)=>['Super Admin','District Admin'].includes(a.role);
const keyOk=(s:string)=>/^[a-z0-9][a-z0-9_-]{1,63}$/.test(s);
function parseCsv(input:string):{headers:string[];rows:Record<string,string>[]} {
  const matrix:string[][]=[]; let row:string[]=[], cell='', quoted=false;
  for(let i=0;i<input.length;i++){const c=input[i]; if(quoted){if(c==='"'&&input[i+1]==='"'){cell+='"';i++;}else if(c==='"')quoted=false;else cell+=c;}else if(c==='"'){quoted=true;}else if(c===','){row.push(cell);cell='';}else if(c==='\n'){row.push(cell.replace(/\r$/,''));matrix.push(row);row=[];cell='';}else cell+=c;}
  if(quoted)throw new Error('CSV contains an unclosed quoted field'); if(cell.length||row.length){row.push(cell.replace(/\r$/,''));matrix.push(row);}
  while(matrix.length&&matrix[matrix.length-1].every(v=>!v.trim()))matrix.pop();
  if(matrix.length<2)throw new Error('File must contain a header row and at least one data row');
  const headers=matrix[0].map(v=>v.trim()); if(headers.some(v=>!v))throw new Error('Column headers cannot be blank');
  if(new Set(headers.map(v=>v.toLowerCase())).size!==headers.length)throw new Error('Duplicate column headers are not allowed');
  const rows=matrix.slice(1).filter(r=>r.some(v=>v.trim())).map((r,i)=>{if(r.length!==headers.length)throw new Error(`Row ${i+2} has ${r.length} columns; expected ${headers.length}`);return Object.fromEntries(headers.map((h,j)=>[h,r[j]]));});
  if(!rows.length)throw new Error('No non-empty data rows found'); if(rows.length>5000)throw new Error('Maximum 5,000 rows per import'); return {headers,rows};
}
async function store(env:DataEnv,actor:Actor,source:'dashboard'|'github',datasetKey:string,filename:string,mode:'replace'|'append',headers:string[],rows:Record<string,unknown>[]) {
  if(!keyOk(datasetKey))return reply({error:'Dataset key must use lowercase letters, numbers, underscore or hyphen (2–64 characters)'},400);
  if(!headers.length||headers.length>150||rows.length>5000)return reply({error:'Invalid import dimensions (maximum 150 columns and 5,000 rows)'},400);
  if(rows.some(r=>Object.keys(r).length!==headers.length))return reply({error:'Rows do not match the supplied headers'},400);
  const prior=await env.DB.prepare('SELECT id,headers_json FROM data_versions WHERE dataset_key=? AND is_current=1 ORDER BY created_at DESC LIMIT 1').bind(datasetKey).first<any>();
  const versionId=crypto.randomUUID();
  const effectiveHeaders=mode==='append'&&prior?JSON.parse(prior.headers_json) as string[]:headers;
  if(mode==='append'&&prior&&JSON.stringify(effectiveHeaders)!==JSON.stringify(headers))return reply({error:'Append requires exactly the same column names and order as the current dataset'},409);
  const oldRows=mode==='append'&&prior?await env.DB.prepare('SELECT row_json FROM data_rows WHERE version_id=? ORDER BY row_index').bind(prior.id).all<any>():{results:[]};
  const total=(oldRows.results?.length||0)+rows.length; if(total>20000)return reply({error:'Dataset limit is 20,000 rows. Use Replace or archive older data.'},400);
  const statements:D1PreparedStatement[]=[];
  statements.push(env.DB.prepare('UPDATE data_versions SET is_current=0 WHERE dataset_key=? AND is_current=1').bind(datasetKey));
  statements.push(env.DB.prepare(`INSERT INTO data_versions(id,dataset_key,source,filename,import_mode,status,headers_json,row_count,created_by,created_by_username,is_current) VALUES(?,?,?,?,?,'complete',?,?,?,?,1)`).bind(versionId,datasetKey,source,filename,mode,JSON.stringify(effectiveHeaders),total,String(actor.id),actor.username));
  let index=0;
  if(mode==='append'&&prior){for(const item of oldRows.results||[])statements.push(env.DB.prepare('INSERT INTO data_rows(version_id,row_index,row_json) VALUES(?,?,?)').bind(versionId,index++,item.row_json));}
  for(const row of rows)statements.push(env.DB.prepare('INSERT INTO data_rows(version_id,row_index,row_json) VALUES(?,?,?)').bind(versionId,index++,JSON.stringify(row)));
  for(let i=0;i<statements.length;i+=80)await env.DB.batch(statements.slice(i,i+80));
  return reply({ok:true,versionId,datasetKey,rowCount:total,addedRows:rows.length,mode,headers:effectiveHeaders},201);
}
export async function handleDataManagement(req:Request,env:DataEnv,actor:Actor):Promise<Response|null>{
 const url=new URL(req.url),p=url.pathname;
 if(p==='/api/data/datasets'&&req.method==='GET'){
  const q=await env.DB.prepare(`SELECT v.dataset_key,v.filename,v.source,v.row_count,v.headers_json,v.created_at,v.created_by_username FROM data_versions v WHERE v.is_current=1 ORDER BY v.dataset_key`).all<any>();
  return reply({datasets:(q.results||[]).map(x=>({...x,headers:JSON.parse(x.headers_json)}))});
 }
 if(p==='/api/data/imports'&&req.method==='GET'){
  if(!canImport(actor))return reply({error:'Only Super Admin and District Admin can view import history'},403);
  const q=await env.DB.prepare('SELECT id,dataset_key,source,filename,import_mode,status,row_count,created_by_username,created_at,is_current FROM data_versions ORDER BY created_at DESC LIMIT 100').all(); return reply({imports:q.results||[]});
 }
 const dataMatch=p.match(/^\/api\/data\/datasets\/([a-z0-9_-]+)$/);
 if(dataMatch&&req.method==='GET'){
  const key=dataMatch[1]; const version=await env.DB.prepare('SELECT * FROM data_versions WHERE dataset_key=? AND is_current=1 LIMIT 1').bind(key).first<any>(); if(!version)return reply({error:'Dataset not found'},404);
  const q=await env.DB.prepare('SELECT row_json FROM data_rows WHERE version_id=? ORDER BY row_index').bind(version.id).all<any>(); return reply({dataset:{datasetKey:key,headers:JSON.parse(version.headers_json),rows:(q.results||[]).map((x:any)=>JSON.parse(x.row_json)),versionId:version.id,updatedAt:version.created_at}});
 }
 if(p==='/api/data/import'&&req.method==='POST'){
  if(!canImport(actor))return reply({error:'Only Super Admin and District Admin can import data'},403);
  const raw=await req.text();if(raw.length>2_500_000)return reply({error:'Import request exceeds 2.5 MB'},413);
  let body:any;try{body=JSON.parse(raw)}catch{return reply({error:'Invalid JSON request'},400)}
  if(!Array.isArray(body.headers)||!Array.isArray(body.rows))return reply({error:'Headers and rows are required'},400);
  return store(env,actor,'dashboard',String(body.datasetKey||''),String(body.filename||'upload.csv').slice(0,180),body.mode==='append'?'append':'replace',body.headers.map(String),body.rows);
 }
 if(p==='/api/data/github-import'&&req.method==='POST'){
  if(!env.DATA_IMPORT_SECRET||req.headers.get('X-Data-Import-Secret')!==env.DATA_IMPORT_SECRET)return reply({error:'Not authorised'},401);
  const raw=await req.text();if(raw.length>2_500_000)return reply({error:'Import request exceeds 2.5 MB'},413);
  const key=req.headers.get('X-Dataset-Key')||'';const filename=req.headers.get('X-Filename')||'github.csv';const mode=req.headers.get('X-Import-Mode')==='append'?'append':'replace';
  try{const parsed=parseCsv(raw);return store(env,{id:'github-actions',username:'GitHub Actions',role:'District Admin'},'github',key,filename,mode,parsed.headers,parsed.rows);}catch(e){return reply({error:e instanceof Error?e.message:'CSV parse failed'},400)}
 }
 if(p==='/api/data/rollback'&&req.method==='POST'){
  if(!canImport(actor))return reply({error:'Only Super Admin and District Admin can restore versions'},403);
  const body=await req.json() as any;const id=String(body.versionId||'');const target=await env.DB.prepare('SELECT id,dataset_key FROM data_versions WHERE id=?').bind(id).first<any>();if(!target)return reply({error:'Version not found'},404);
  await env.DB.batch([env.DB.prepare('UPDATE data_versions SET is_current=0 WHERE dataset_key=?').bind(target.dataset_key),env.DB.prepare('UPDATE data_versions SET is_current=1 WHERE id=?').bind(id)]);return reply({ok:true,datasetKey:target.dataset_key,versionId:id});
 }
 return null;
}
