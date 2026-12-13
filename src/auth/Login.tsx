import {FormEvent,useState} from 'react';import {HeartPulse} from 'lucide-react';import {useAuth} from './AuthProvider';
export function Login(){
  const {refresh}=useAuth();
  const [username,setUsername]=useState('');
  const [password,setPassword]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const submit=async(e:FormEvent)=>{e.preventDefault();setBusy(true);setError('');
                                    try{
                                      const api=import.meta.env.VITE_API_BASE_URL||'https://mydashboard-api.ayshmanbharatyojana.workers.dev';
                                      const r=await fetch(api+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',body:JSON.stringify({username,password})});
                                      const d=await r.json();if(!r.ok)throw new Error(d.error||'Login failed');await refresh();}catch(x){setError(x instanceof Error?x.message:'Could not connect to API');}finally{setBusy(false);}};return <div className="login-screen"><form className="login-card" onSubmit={submit}><div className="logo"><HeartPulse size={30}/></div><p className="eyebrow">AYODHYA DISTRICT</p><h1>Health Portal</h1><p className="muted">Sign in with your assigned portal credentials.</p><label>User ID</label><input value={username} onChange={e=>setUsername(e.target.value)} required autoComplete="username"/><label>Password</label><input type="password" value={password} onChange={e=>setPassword(e.target.value)} required autoComplete="current-password"/>{error&&<p className="error">{error}</p>}<button className="primary" disabled={busy}>{busy?'Signing in…':'Sign in'}</button><small>Administrator setup instructions are in README.md.</small></form></div>}

