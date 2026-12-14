import { useCallback, useEffect, useMemo, useState } from "react";
import { API } from "../../auth/AuthProvider";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, LabelList } from "recharts";
import { Activity, AlertTriangle, Building2, Download, Package, RefreshCw, Wallet, Printer } from "lucide-react";
import "./dvdms-dashboard.css";

type Row = Record<string, any>;
type Tab = "Budget Utilization" | "Facility EDL" | "Indent Receive & Issue";
const nf = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
const num = (v: unknown) => { const n = Number(String(v ?? "").replace(/[₹,%\s,]/g, "")); return Number.isFinite(n) ? n : 0; };
const money = (v: number) => "₹" + nf.format(v);
const str = (r: Row, k: string) => String(r[k] ?? "").trim();
const sum = (rows: Row[], k: string) => rows.reduce((a, r) => a + num(r[k]), 0);
const parseDate = (v: string): Date | null => {
  if (!v) return null;
  const m = v.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{2}|\d{4})$/);
  const d = m ? new Date(`${m[2]} ${m[1]}, ${m[3].length === 2 ? 2000 + Number(m[3]) : m[3]}`) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};
const dateText = (v: string) => { const d = parseDate(v); return d ? d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—"; };

function Kpi({ title, value, detail, icon: Icon }: { title: string; value: string; detail: string; icon: any }) {
  return <div className="dvdms-kpi"><div><span>{title}</span><Icon size={19}/></div><strong>{value}</strong><small>{detail}</small></div>;
}
function DataTable({ headers, rows, rowStyle }: { headers: string[]; rows: Row[]; rowStyle?: (r: Row, h: string) => React.CSSProperties }) {
  return <div className="dvdms-table-wrap"><table className="dvdms-table"><thead><tr>{headers.map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>
    {rows.map((r,i)=><tr key={i}>{headers.map(h=><td key={h} style={rowStyle?.(r, h)}>{String(r[h] ?? "—")}</td>)}</tr>)}
    {!rows.length && <tr><td colSpan={headers.length}>No records match the selected filters.</td></tr>}
  </tbody></table></div>;
}

export function DvdmsDashboard() {
  const [budget,setBudget]=useState<Row[]>([]), [edl,setEdl]=useState<Row[]>([]), [indent,setIndent]=useState<Row[]>([]);
  const [tab,setTab]=useState<Tab>("Budget Utilization"), [location,setLocation]=useState("All"), [facilityType,setFacilityType]=useState("All"), [budgetFilter,setBudgetFilter]=useState("All"), [search,setSearch]=useState("");
  const [loading,setLoading]=useState(true), [error,setError]=useState(""), [updated,setUpdated]=useState<Date|null>(null);

  const load=useCallback(async()=>{
    setLoading(true); setError("");
    try {
      const keys=["BudgetUtilization","FacilityEdl","IndentRecieveIssue"];
      const responses=await Promise.all(keys.map(k=>fetch(`${API}/api/data/datasets/${k}`,{credentials:"include",cache:"no-store"})));
      const payloads=await Promise.all(responses.map(async r=>{const p=await r.json(); if(!r.ok) throw new Error(p.error||"Unable to load a DVDMS dataset."); return p.dataset?.rows as Row[];}));
      if(payloads.some(x=>!Array.isArray(x))) throw new Error("A DVDMS dataset returned an invalid response.");
      setBudget(payloads[0]); setEdl(payloads[1]); setIndent(payloads[2]); setUpdated(new Date());
    } catch(e) { setError(e instanceof Error?e.message:"Unable to load DVDMS data."); }
    finally { setLoading(false); }
  },[]);
  useEffect(()=>{void load(); const id=window.setInterval(()=>{if(document.visibilityState==="visible") void load();},600000); const focus=()=>{if(document.visibilityState==="visible") void load();}; window.addEventListener("focus",focus); return()=>{window.clearInterval(id);window.removeEventListener("focus",focus);};},[load]);

  const allRows=[...budget,...edl,...indent];
  const locations=useMemo(()=>[...new Set(allRows.map(r=>str(r,"Location")).filter(Boolean))].sort(),[budget,edl,indent]);
  const types=useMemo(()=>[...new Set(allRows.map(r=>str(r,"Facility Type")).filter(Boolean))].sort(),[budget,edl,indent]);
  const budgets=useMemo(()=>[...new Set(budget.map(r=>str(r,"Budget")).filter(Boolean))].sort(),[budget]);
  const filterRows=(rows:Row[])=>rows.filter(r=>(location==="All"||str(r,"Location")===location)&&(facilityType==="All"||str(r,"Facility Type")===facilityType)&&(!search||`${str(r,"Facility Name")} ${str(r,"Location")}`.toLowerCase().includes(search.toLowerCase())));
  const budgetRows=useMemo(()=>filterRows(budget).filter(r=>budgetFilter==="All"||str(r,"Budget")===budgetFilter),[budget,location,facilityType,search,budgetFilter]);
  const edlRows=useMemo(()=>filterRows(edl),[edl,location,facilityType,search]);
  const indentRows=useMemo(()=>filterRows(indent),[indent,location,facilityType,search]);
  const bt=useMemo(()=>({carry:sum(budgetRows,"Carry Forward Budget"),allocated:sum(budgetRows,"Allocated Budget"),utilized:sum(budgetRows,"Utilized Budget"),balance:sum(budgetRows,"Balance Budget")}),[budgetRows]);
  const budgetChart=useMemo(()=>{const m=new Map<string,any>();budgetRows.forEach(r=>{const n=str(r,"Budget")||"Not specified",x=m.get(n)||{name:n,allocated:0,utilized:0,balance:0};x.allocated+=num(r["Allocated Budget"]);x.utilized+=num(r["Utilized Budget"]);x.balance+=num(r["Balance Budget"]);m.set(n,x);});return [...m.values()].sort((a,b)=>b.utilized-a.utilized);},[budgetRows]);
  const et=useMemo(()=>({edl:sum(edlRows,"Number of EDL"),stock:sum(edlRows,"Active Stock Count"),avg:edlRows.length?edlRows.reduce((a,r)=>a+num(r["% Availability"]),0)/edlRows.length:0}),[edlRows]);
  const edlChart=useMemo(()=>{const m=new Map<string,any>();edlRows.forEach(r=>{const n=str(r,"Facility Type")||"Not specified",x=m.get(n)||{name:n,facilities:0,edl:0,stock:0};x.facilities++;x.edl+=num(r["Number of EDL"]);x.stock+=num(r["Active Stock Count"]);m.set(n,x);});return [...m.values()].sort((a,b)=>b.edl-a.edl);},[edlRows]);

  const today=new Date();
  const flagged: Row[] = useMemo<Row[]>(()=>indentRows.map((r): Row=>{
    const type=str(r,"Facility Type").toUpperCase(), ind=parseDate(str(r,"Last Indent Date")), rec=parseDate(str(r,"Last Receive Date")), issue=parseDate(str(r,"Date of last issue"));
    const days=ind?(today.getTime()-ind.getTime())/86400000:0;
    const limit=["DH","SH","DHQ","DISTRICT HOSPITAL","SUB-DISTRICT HOSPITAL"].includes(type)?15:type==="CHC"?30:["PHC","UPHC"].includes(type)?60:["UHWC","HWC"].includes(type)?90:Infinity;
    const overdue=!!ind&&days>limit, delayed=!!ind&&!!rec&&(rec.getTime()-ind.getTime()>7*86400000), early=!!ind&&!!rec&&rec<ind;
    const issueOld=!!issue&&(issue.getMonth()!==today.getMonth()||issue.getFullYear()!==today.getFullYear());
    return {...r,"Last Indent Date":dateText(str(r,"Last Indent Date")),"Last Receive Date":dateText(str(r,"Last Receive Date")),"Date of last issue":dateText(str(r,"Date of last issue")),"Indent status":overdue?"Overdue":ind?"Within timeline":"No indent date","Receive status":early?"Before indent":delayed?"Delayed >7 days":rec?"Within 7 days":"No receipt date","Issue status":issueOld?"Not issued this month":issue?"Issued this month":"No issue date","_indentFlag":overdue?"pink":"","_receiveFlag":early?"yellow":delayed?"pink":"","_issueFlag":issueOld?"pink":""};
  }),[indentRows]);
  const overdue=flagged.filter(r=>r["_indentFlag"]==="pink").length, delayed=flagged.filter(r=>r["_receiveFlag"]==="pink").length, stale=flagged.filter(r=>r["_issueFlag"]==="pink").length;

  const visible: Row[] = tab==="Budget Utilization"?budgetRows:tab==="Facility EDL"?edlRows:flagged;
  const headers=tab==="Budget Utilization"?["Budget","Location","Facility Type","Facility Name","Carry Forward Budget","Allocated Budget","Utilized Budget","Balance Budget","% Utilized Budget"]:tab==="Facility EDL"?["Location","Facility Name","Facility Type","Number of EDL","Active Stock Count","% Availability"]:["Location","Facility Type","Facility Name","Last Indent Date","Last Receive Date","Date of last issue","Indent status","Receive status","Issue status"];
  const sorted: Row[]=[...visible].sort((a,b)=>tab==="Budget Utilization"?num(b["Utilized Budget"])-num(a["Utilized Budget"]):tab==="Facility EDL"?num(b["% Availability"])-num(a["% Availability"]):str(a,"Location").localeCompare(str(b,"Location"))||str(a,"Facility Name").localeCompare(str(b,"Facility Name")));
  const exportCsv=()=>{const rows=sorted;if(!rows.length)return;const hs=headers;const csv=[hs,...rows.map(r=>hs.map(h=>String(r[h]??""))) ].map(line=>line.map(v=>`"${v.replace(/"/g,'""')}"`).join(",")).join("\r\n");const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download=`DVDMS_${tab.replace(/\W+/g,"_")}.csv`;a.click();URL.revokeObjectURL(url);};
  const cellStyle=(r:Row,h:string):React.CSSProperties=>{if(h==="Last Indent Date"&&r["_indentFlag"]==="pink")return{background:"#fce7f3"};if(h==="Last Receive Date"&&r["_receiveFlag"]==="pink")return{background:"#fce7f3"};if(h==="Last Receive Date"&&r["_receiveFlag"]==="yellow")return{background:"#fef9c3"};if(h==="Date of last issue"&&r["_issueFlag"]==="pink")return{background:"#fce7f3"};return{};};

  return <div className="dvdms-dashboard">
    <div className="dvdms-heading"><div><p className="dvdms-eyebrow">DRUGS & SUPPLY MANAGEMENT · AYODHYA</p><h1>DVDMS Dashboard</h1><p className="dvdms-muted">Live database · {budget.length+edl.length+indent.length} records · {updated?`Updated ${updated.toLocaleTimeString("en-IN")}`:"Waiting for refresh"}</p></div><div className="dvdms-actions"><button onClick={()=>void load()} disabled={loading}><RefreshCw size={16}/> Refresh</button><button onClick={exportCsv}><Download size={16}/> Export CSV</button><button onClick={()=>window.print()}><Printer size={16}/> Print / PDF</button></div></div>
    {error&&<div className="dvdms-error"><AlertTriangle size={17}/>{error}</div>}
    <div className="dvdms-tabs">{(["Budget Utilization","Facility EDL","Indent Receive & Issue"] as Tab[]).map(t=><button key={t} className={tab===t?"active":""} onClick={()=>setTab(t)}>{t}</button>)}</div>
    <div className="dvdms-filters"><label>Location / Block<select value={location} onChange={e=>setLocation(e.target.value)}><option>All</option>{locations.map(v=><option key={v}>{v}</option>)}</select></label><label>Facility Type<select value={facilityType} onChange={e=>setFacilityType(e.target.value)}><option>All</option>{types.map(v=><option key={v}>{v}</option>)}</select></label>{tab==="Budget Utilization"&&<label>Budget / Scheme<select value={budgetFilter} onChange={e=>setBudgetFilter(e.target.value)}><option>All</option>{budgets.map(v=><option key={v}>{v}</option>)}</select></label>}<label>Search Facility<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search facility or location"/></label></div>
    {loading?<div className="dvdms-panel">Loading all three DVDMS datasets…</div>:<>
      {tab==="Budget Utilization"&&<><div className="dvdms-kpis"><Kpi title="Budget rows" value={nf.format(budgetRows.length)} detail="Filtered records" icon={Building2}/><Kpi title="Carry Forward" value={money(bt.carry)} detail="Previous balance" icon={Wallet}/><Kpi title="Allocated Budget" value={money(bt.allocated)} detail="Current allocation" icon={Wallet}/><Kpi title="Utilized Budget" value={money(bt.utilized)} detail={`${bt.carry+bt.allocated?((bt.utilized/(bt.carry+bt.allocated))*100).toFixed(1):"0.0"}% of available budget`} icon={Activity}/><Kpi title="Balance Budget" value={money(bt.balance)} detail="Reported balance" icon={Wallet}/></div><section className="dvdms-panel"><h2>Budget-wise utilization</h2><div className="dvdms-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={budgetChart} margin={{top:22,right:12,left:8,bottom:8}}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="name"/><YAxis/><Tooltip formatter={(v:any)=>money(Number(v))}/><Legend/>{(["allocated","utilized","balance"] as const).map((k,i)=><Bar key={k} dataKey={k} name={k[0].toUpperCase()+k.slice(1)} fill={["#64748b","#0f766e","#2563eb"][i]}><LabelList dataKey={k} position="top" formatter={(v:any)=>nf.format(Number(v))}/></Bar>)}</BarChart></ResponsiveContainer></div></section></>}
      {tab==="Facility EDL"&&<><div className="dvdms-kpis"><Kpi title="Total Facilities" value={nf.format(edlRows.length)} detail="Filtered facilities" icon={Building2}/><Kpi title="Total EDL" value={nf.format(et.edl)} detail="Reported EDL count" icon={Package}/><Kpi title="Active Stock Count" value={nf.format(et.stock)} detail="Reported active stock" icon={Package}/><Kpi title="Average Availability" value={et.avg.toFixed(1)+"%"} detail="Average facility availability" icon={Activity}/></div><section className="dvdms-panel"><h2>Facility type-wise EDL and active stock</h2><div className="dvdms-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={edlChart} margin={{top:22,right:12,left:8,bottom:8}}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="name"/><YAxis/><Tooltip/><Legend/><Bar dataKey="edl" name="EDL" fill="#2563eb"><LabelList dataKey="edl" position="top"/></Bar><Bar dataKey="stock" name="Active Stock" fill="#0f766e"><LabelList dataKey="stock" position="top"/></Bar></BarChart></ResponsiveContainer></div></section></>}
      {tab==="Indent Receive & Issue"&&<><div className="dvdms-kpis"><Kpi title="Total Facilities" value={nf.format(indentRows.length)} detail="Filtered facilities" icon={Building2}/><Kpi title="Overdue Indent" value={nf.format(overdue)} detail="Beyond facility timeline" icon={AlertTriangle}/><Kpi title="Receipt Delayed >7 Days" value={nf.format(delayed)} detail="After indent date" icon={Package}/><Kpi title="Issue Not in Current Month" value={nf.format(stale)} detail="Latest issue date" icon={Activity}/></div><p className="dvdms-note">Pink: overdue indent, receipt delayed over 7 days, or issue date outside current month. Yellow: receipt date before indent date.</p></>}
      <section className="dvdms-panel"><h2>{tab} — Facility-wise Report</h2><p className="dvdms-muted">{nf.format(sorted.length)} records · all rows displayed</p><DataTable headers={headers} rows={sorted} rowStyle={cellStyle}/></section>
    </>}
  </div>;
}
export default DvdmsDashboard;
