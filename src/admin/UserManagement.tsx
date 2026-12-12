import {FormEvent, useCallback, useEffect, useMemo, useState} from 'react';
import {API, useAuth} from '../auth/AuthProvider';

type Account = {
  id:number; username:string; role:string; unit:string|null;
  block:string|null; status:'active'|'disabled'; created_at:string;
};

export function UserManagement() {
  const {user} = useAuth();
  const [users,setUsers] = useState<Account[]>([]);
  const [username,setUsername] = useState('');
  const [password,setPassword] = useState('');
  const [role,setRole] = useState('');
  const [block,setBlock] = useState('');
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');

  const allowedRoles = useMemo(() => {
    if (user?.role === 'Super Admin') return ['District Admin'];
    if (user?.role === 'District Admin') return ['Block Admin'];
    if (user?.role === 'Block Admin') return ['Operator','Viewer'];
    return [];
  },[user?.role]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const r = await fetch(API + '/api/admin/users',{credentials:'include'});
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not load accounts');
      setUsers(d.users || []);
    } catch(e) {
      setError(e instanceof Error ? e.message : 'Could not load accounts');
    } finally { setLoading(false); }
  },[]);

  useEffect(() => { void load(); },[load]);
  useEffect(() => { setRole(allowedRoles[0] || ''); },[allowedRoles]);

  async function submit(e:FormEvent) {
    e.preventDefault(); setSaving(true); setError(''); setMessage('');
    try {
      const payload:any = {username,password,role};
      if (user?.role === 'District Admin') payload.block = block.trim();
      const r = await fetch(API + '/api/admin/users',{
        method:'POST', credentials:'include',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify(payload)
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not create account');
      setMessage('Account created successfully.');
      setUsername(''); setPassword(''); setBlock('');
      await load();
    } catch(e) {
      setError(e instanceof Error ? e.message : 'Could not create account');
    } finally { setSaving(false); }
  }

  async function changeStatus(account:Account) {
    const next = account.status === 'active' ? 'disabled' : 'active';
    setError(''); setMessage('');
    try {
      const r = await fetch(`${API}/api/admin/users/${account.id}/status`,{
        method:'PATCH', credentials:'include',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({status:next})
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not update account');
      setMessage(`Account ${next === 'active' ? 'activated' : 'disabled'}.`);
      await load();
    } catch(e) {
      setError(e instanceof Error ? e.message : 'Could not update account');
    }
  }

  if (!allowedRoles.length) {
    return <section className="notice"><h2>Access restricted</h2><p>Your role cannot manage user accounts.</p></section>;
  }

  return <div className="user-management">
    <div className="heading">
      <div><p className="eyebrow">ADMINISTRATION</p><h1>User Management</h1>
      <p className="muted">Create accounts within your permitted administrative scope.</p></div>
      <span className="pill">{user?.role}{user?.block ? ` · ${user.block}` : ''}</span>
    </div>

    <section className="um-card">
      <h2>Create account</h2>
      <p className="muted">
        {user?.role === 'Super Admin' ? 'Create a District Admin account.' :
         user?.role === 'District Admin' ? 'Create a Block Admin and assign exactly one block.' :
         `Create an Operator or Viewer in your assigned block (${user?.block || 'not assigned'}).`}
      </p>
      <form className="um-form" onSubmit={submit}>
        <label>User ID<input value={username} onChange={e=>setUsername(e.target.value)} minLength={3} maxLength={40} pattern="[A-Za-z0-9._-]+" required placeholder="Enter unique User ID"/></label>
        <label>Temporary password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={12} required placeholder="At least 12 characters"/></label>
        <label>Role<select value={role} onChange={e=>setRole(e.target.value)} required>
          {allowedRoles.map(x=><option key={x} value={x}>{x}</option>)}
        </select></label>
        {user?.role === 'District Admin' && <label>Assigned block<input value={block} onChange={e=>setBlock(e.target.value)} required maxLength={100} placeholder="Enter one block name"/></label>}
        {user?.role === 'Block Admin' && <div className="um-assigned"><b>Assigned block</b><span>{user.block || 'No block assigned — contact District Admin'}</span></div>}
        <button className="primary" disabled={saving || (user?.role === 'District Admin' && !block.trim())}>{saving?'Creating…':'Create account'}</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {message && <p className="um-success" role="status">{message}</p>}
    </section>

    <section className="um-card">
      <div className="um-list-head"><div><h2>Accounts</h2><p className="muted">Only accounts within your permitted scope are shown.</p></div>
      <button className="um-refresh" onClick={()=>void load()} disabled={loading}>Refresh</button></div>
      {loading ? <p className="muted">Loading accounts…</p> :
       users.length === 0 ? <p className="muted">No accounts found.</p> :
       <div className="um-table-wrap"><table className="um-table">
        <thead><tr><th>User ID</th><th>Role</th><th>Block / Unit</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>{users.map(a=><tr key={a.id}>
          <td>{a.username}</td><td>{a.role}</td><td>{a.block || a.unit || '—'}</td>
          <td><span className={a.status==='active'?'um-status active':'um-status disabled'}>{a.status}</span></td>
          <td><button className="um-action" disabled={a.role==='Super Admin'} onClick={()=>void changeStatus(a)}>{a.status==='active'?'Disable':'Activate'}</button></td>
        </tr>)}</tbody>
       </table></div>}
    </section>
  </div>;
}
