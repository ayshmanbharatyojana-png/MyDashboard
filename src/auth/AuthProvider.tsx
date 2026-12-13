import {createContext,useContext,useEffect,useState} from 'react';

export type User = {
  id: number;
  username: string;
  role: string;
  unit?: string | null;
  block?: string | null;
};

type Auth = {
  user: User | null;
  loading: boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
};

const Context = createContext<Auth>({
  user: null, loading: true, refresh: async () => {}, logout: async () => {}
});
export const API = import.meta.env.VITE_API_BASE_URL || 'https://mydashboard-api.ayshmanbharatyojana.workers.dev';

export function AuthProvider({children}:{children:React.ReactNode}) {
  const [user,setUser] = useState<User|null>(null);
  const [loading,setLoading] = useState(true);

  const refresh = async () => {
    try {
      const r = await fetch(API + '/api/auth/me', {credentials:'include'});
      const d = await r.json();
      setUser(r.ok ? d.user : null);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  const logout = async () => {
    await fetch(API + '/api/auth/logout', {
      method:'POST', credentials:'include'
    }).catch(()=>{});
    setUser(null);
  };

  useEffect(() => { void refresh(); }, []);
  return <Context.Provider value={{user,loading,refresh,logout}}>{children}</Context.Provider>;
}
export const useAuth = () => useContext(Context);
