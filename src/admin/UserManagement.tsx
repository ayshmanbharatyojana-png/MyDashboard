import {FormEvent, useCallback, useEffect, useMemo, useState} from 'react';
import {API, useAuth} from '../auth/AuthProvider';

type Account = {
  id: number;
  username: string;
  role: string;
  unit: string | null;
  block: string | null;
  status: 'active' | 'disabled';
  created_at: string;
};

export function UserManagement() {
  const {user} = useAuth();
  const [users, setUsers] = useState<Account[]>([]);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('');
  const [block, setBlock] = useState('');
  const [unit, setUnit] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  // Creation permissions:
  // Super Admin: every role below Super Admin.
  // District Admin: every subordinate role, but never Super Admin.
  // Block Admin: Operator and Viewer in their own block.
  const allowedRoles = useMemo(() => {
    if (user?.role === 'Super Admin') {
      return ['District Admin', 'Block Admin', 'Unit Admin', 'Operator', 'Viewer'];
    }
    if (user?.role === 'District Admin') {
      return ['Block Admin', 'Unit Admin', 'Operator', 'Viewer'];
    }
    if (user?.role === 'Block Admin') {
      return ['Operator', 'Viewer'];
    }
    return [];
  }, [user?.role]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(API + '/api/admin/users', {
        credentials: 'include'
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Could not load accounts');
      }
      setUsers(data.users || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load accounts');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setRole(allowedRoles[0] || '');
    setBlock('');
    setUnit('');
  }, [allowedRoles]);

  const needsBlock = ['Block Admin', 'Operator', 'Viewer'].includes(role) &&
    (user?.role === 'Super Admin' || user?.role === 'District Admin');
  const needsUnit = role === 'Unit Admin';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');

    try {
      const payload: {
        username: string;
        password: string;
        role: string;
        block?: string;
        unit?: string;
      } = {username: username.trim(), password, role};

      if (needsBlock) {
        payload.block = block.trim();
      }
      if (needsUnit) {
        payload.unit = unit.trim();
      }

      const response = await fetch(API + '/api/admin/users', {
        method: 'POST',
        credentials: 'include',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload)
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Could not create account');
      }

      setMessage('Account created successfully.');
      setUsername('');
      setPassword('');
      setBlock('');
      setUnit('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create account');
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(account: Account) {
    const next = account.status === 'active' ? 'disabled' : 'active';
    setError('');
    setMessage('');

    try {
      const response = await fetch(
        `${API}/api/admin/users/${account.id}/status`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({status: next})
        }
      );

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Could not update account');
      }

      setMessage(`Account ${next === 'active' ? 'activated' : 'disabled'}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update account');
    }
  }

  // Match backend mayManage() rules for the status action.
  function canChangeStatus(account: Account) {
    if (!user || account.id === user.id || account.role === 'Super Admin') {
      return false;
    }
    if (user.role === 'Super Admin') {
      return true;
    }
    if (user.role === 'District Admin') {
      return ['Block Admin', 'Unit Admin', 'Operator', 'Viewer'].includes(account.role);
    }
    if (user.role === 'Block Admin') {
      return ['Operator', 'Viewer'].includes(account.role) &&
        !!user.block && user.block === account.block;
    }
    return false;
  }

  if (!allowedRoles.length) {
    return (
      <section className="notice">
        <h2>Access restricted</h2>
        <p>Your role cannot manage user accounts.</p>
      </section>
    );
  }

  const createDescription =
    user?.role === 'Super Admin'
      ? 'Create District Admin, Block Admin, Unit Admin, Operator or Viewer accounts.'
      : user?.role === 'District Admin'
        ? 'Create Block Admin, Unit Admin, Operator or Viewer accounts and assign their scope.'
        : `Create an Operator or Viewer in your assigned block (${user?.block || 'not assigned'}).`;

  return (
    <div className="user-management">
      <div className="heading">
        <div>
          <p className="eyebrow">ADMINISTRATION</p>
          <h1>User Management</h1>
          <p className="muted">
            Create accounts within your permitted administrative scope.
          </p>
        </div>
        <span className="pill">
          {user?.role}{user?.block ? ` · ${user.block}` : ''}
        </span>
      </div>

      <section className="um-card">
        <h2>Create account</h2>
        <p className="muted">{createDescription}</p>

        <form className="um-form" onSubmit={submit}>
          <label>
            User ID
            <input
              value={username}
              onChange={event => setUsername(event.target.value)}
              minLength={3}
              maxLength={40}
              pattern="[A-Za-z0-9._-]+"
              required
              placeholder="Enter unique User ID"
              autoComplete="off"
            />
          </label>

          <label>
            Temporary password
            <input
              type="password"
              value={password}
              onChange={event => setPassword(event.target.value)}
              minLength={12}
              required
              placeholder="At least 12 characters"
              autoComplete="new-password"
            />
          </label>

          <label>
            Role
            <select
              value={role}
              onChange={event => {
                setRole(event.target.value);
                setBlock('');
              }}
              required
            >
              {allowedRoles.map(item => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>

          {needsBlock && (
            <label>
              Assigned block
              <input
                value={block}
                onChange={event => setBlock(event.target.value)}
                required
                maxLength={100}
                placeholder="Enter one block name"
              />
            </label>
          )}

          {needsUnit && (
            <label>
              Assigned unit
              <input
                value={unit}
                onChange={event => setUnit(event.target.value)}
                required
                maxLength={100}
                placeholder="Enter one unit name"
              />
            </label>
          )}

          {user?.role === 'Block Admin' && (
            <div className="um-assigned">
              <b>Assigned block</b>
              <span>
                {user.block || 'No block assigned — contact District Admin'}
              </span>
            </div>
          )}

          <button
            className="primary"
            type="submit"
            disabled={
              saving ||
              !role ||
              (needsBlock && !block.trim()) ||
              (needsUnit && !unit.trim()) ||
              (user?.role === 'Block Admin' && !user.block)
            }
          >
            {saving ? 'Creating…' : 'Create account'}
          </button>
        </form>

        {error && <p className="error" role="alert">{error}</p>}
        {message && <p className="um-success" role="status">{message}</p>}
      </section>

      <section className="um-card">
        <div className="um-list-head">
          <div>
            <h2>Accounts</h2>
            <p className="muted">
              Only accounts within your permitted scope are shown.
            </p>
          </div>
          <button
            type="button"
            className="um-refresh"
            onClick={() => void load()}
            disabled={loading}
          >
            Refresh
          </button>
        </div>

        {loading ? (
          <p className="muted">Loading accounts…</p>
        ) : users.length === 0 ? (
          <p className="muted">No accounts found.</p>
        ) : (
          <div className="um-table-wrap">
            <table className="um-table">
              <thead>
                <tr>
                  <th>User ID</th>
                  <th>Role</th>
                  <th>Block / Unit</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {users.map(account => (
                  <tr key={account.id}>
                    <td>{account.username}</td>
                    <td>{account.role}</td>
                    <td>{account.block || account.unit || '—'}</td>
                    <td>
                      <span className={
                        account.status === 'active'
                          ? 'um-status active'
                          : 'um-status disabled'
                      }>
                        {account.status}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="um-action"
                        disabled={!canChangeStatus(account)}
                        onClick={() => void changeStatus(account)}
                        title={
                          canChangeStatus(account)
                            ? 'Change account status'
                            : 'You cannot manage this account'
                        }
                      >
                        {account.status === 'active' ? 'Disable' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
