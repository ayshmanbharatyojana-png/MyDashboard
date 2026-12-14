import {useState} from 'react';
import {Activity,Baby,BriefcaseMedical,ChartNoAxesCombined,ClipboardList,Database,FileSpreadsheet,HeartPulse,LayoutDashboard,Menu,Package,ShieldCheck,Users,X,LogOut} from 'lucide-react';
import {AuthProvider,useAuth} from '../auth/AuthProvider';
import {Login} from '../auth/Login';
import {modules} from '../config/modules';
import {DashboardHome} from '../modules/dashboard/DashboardHome';
import {UserManagement} from '../admin/UserManagement';
import {DataManagement} from '../admin/DataManagement';
import {UwinDashboard} from '../modules/uwin/UwinDashboard';
import {DvdmsDashboard} from '../modules/dvdms/DvdmsDashboard';
import '../modules/uwin/uwin-dashboard.css';
import {AbhaDashboard} from '../modules/abha/AbhaDashboard';
import {NcdDashboard} from '../modules/ncd/NcdDashboard';

const icons:Record<string,any>={UWIN:Baby,'HMIS vs MaNTrA':ChartNoAxesCombined,'Ayushman Bharat':HeartPulse,DVDMS:Package,ABHA:ShieldCheck,'Arogya Mela':Activity,'Maternal & Child Health':BriefcaseMedical,Immunization:ClipboardList,'User Management':Users,Reports:FileSpreadsheet};

function Portal(){
  const {user,loading,logout}=useAuth();
  const [active,setActive]=useState('Dashboard');
  const [open,setOpen]=useState(false);
  if(loading)return <div className="loading">Loading portal…</div>;
  if(!user)return <Login/>;
  const go=(s:string)=>{setActive(s);setOpen(false);};
  const canManage=['Super Admin','District Admin','Block Admin'].includes(user.role);
  const visibleModules=modules.filter(m=>m.label!=='User Management'||canManage);

  return <div className="shell">
    <aside className={open?'sidebar open':'sidebar'}>
      <div className="brand"><HeartPulse/><span><b>MyDashboard</b><small>Health Dashboard</small></span><button className="close" onClick={()=>setOpen(false)}><X/></button></div>
      <p className="side-label">WORKSPACE</p>
      <button className={active==='Dashboard'?'nav active':'nav'} onClick={()=>go('Dashboard')}><LayoutDashboard/>Dashboard</button>
      {['Super Admin','District Admin'].includes(user.role) && <button className={active==='Data Management'?'nav active':'nav'} onClick={()=>go('Data Management')}><Database/>Data Management</button>}
      <p className="side-label">HEALTH PROGRAMMES</p>
<nav>
  {visibleModules.filter(m => m.label !== 'User Management' && m.label !== 'Reports').map(m => {
    const Icon = icons[m.label] || ClipboardList;
    return (
      <button
        key={m.label}
        className={active === m.label ? 'nav active' : 'nav'}
        onClick={() => go(m.label)}
      >
        <Icon />{m.label}
      </button>
    ); })} <p 
    
  className="side-label">NCD</p><button className={active === 'NCD Dashboard' ? 'nav active' : 'nav'} onClick={() => go('NCD Dashboard')} ><Activity />NCD Dashboard</button>{visibleModules.filter(m => m.label === 'User Management' || m.label === 'Reports').map(m => {
    const Icon = icons[m.label] || ClipboardList;
    return ( <button key={m.label} className={active === m.label ? 'nav active' : 'nav'} onClick={() => go(m.label)}><Icon />{m.label}</button>);})}</nav>
      <div className="user"><b>{user.username}</b><small>{user.role}{user.block?` · ${user.block}`:''}</small><button className="nav" onClick={()=>void logout()}><LogOut/>Sign out</button></div>
    </aside>
    {open&&<button className="backdrop" onClick={()=>setOpen(false)}/>}
    <main><header><button className="menu" onClick={()=>setOpen(true)}><Menu/></button><span>MyDashboard / <b>{active}</b></span><small>● Portal workspace</small></header>
      <section className="content">
        {active==='Dashboard'?<DashboardHome navigate={go}/>:
         active==='Data Management'?<DataManagement/>:
         active==='User Management'?<UserManagement/>:
         active==='UWIN'?<UwinDashboard user={user}/>:
         active==='DVDMS'?<DvdmsDashboard/>:
         active==='ABHA'?<AbhaDashboard/>:
         active==='NCD'?<NcdDashboard/> :
         <><div className="heading"><div><p className="eyebrow">PROGRAMME MODULE</p><h1>{active}</h1><p className="muted">{modules.find(m=>m.label===active)?.description}</p></div></div><section className="notice placeholder"><h2>{active} workspace</h2><p>This module is ready for its programme-specific data, KPIs, charts, filters and facility-wise reports. No live statistics are configured yet.</p></section></>}
      </section><footer>MyDashboard · Starter foundation</footer>
    </main>
  </div>;
}
export default function App(){return <AuthProvider><Portal/></AuthProvider>;}
