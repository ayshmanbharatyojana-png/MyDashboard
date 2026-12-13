import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { API } from "../../auth/AuthProvider";
import {
  Activity, BadgeCheck, Baby, Download, Filter, HeartPulse,
  RefreshCw, Users
} from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis
} from "recharts";

type EkRecord = {
  unit: string; subCentre: string; village: string; ashaArea: string;
  ashaName: string; ashaId: string; population: number; abhaCreated: number;
};
type UwinRecord = {
  month: string; unit: string; available: number; created: number;
  childCreated: number; guardianCreated: number;
};

const nf = new Intl.NumberFormat("en-IN");
const fmt = (n: number) => nf.format(Math.round(n));
const pct = (n: number) => `${n.toFixed(1)}%`;

function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (ch === "," && !quoted) {
      row.push(cell.trim()); cell = "";
    } else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some(v => v !== "")) out.push(row);
      row = []; cell = "";
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some(v => v !== "")) out.push(row);
  return out;
}
const num = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/,/g, "").replace(/%/g, "").trim());
  return Number.isFinite(n) ? n : 0;
};
function records(text: string, required: string[]) {
  const rows = parseCsv(text.replace(/^\uFEFF/, ""));
  if (rows.length < 2) throw new Error("The CSV contains no data rows.");
  const headers = rows[0].map(h => h.trim().toLowerCase());
  const index = (h: string) => headers.indexOf(h.toLowerCase());
  const missing = required.filter(h => index(h) < 0);
  if (missing.length) throw new Error(`Missing CSV columns: ${missing.join(", ")}`);
  return { rows: rows.slice(1), index };
}
function Stat({ label, value, note, icon: Icon, tone }: {
  label: string; value: string; note: string; icon: any; tone: string;
}) {
  return <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="flex items-center justify-between gap-2 text-sm font-semibold text-slate-600">
      {label}<span className={`rounded-xl p-2 ${tone}`}><Icon size={19}/></span>
    </div>
    <div className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900">{value}</div>
    <p className="mt-1 text-xs text-slate-500">{note}</p>
  </article>;
}
function Panel({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
    <h2 className="text-base font-bold text-slate-900">{title}</h2>
    {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
    <div className="mt-4">{children}</div>
  </section>;
}

export function AbhaDashboard() {
  const [ekRows, setEkRows] = useState<EkRecord[]>([]);
  const [uwinRows, setUwinRows] = useState<UwinRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [ekUnit, setEkUnit] = useState("All Units");
  const [ekSubCentre, setEkSubCentre] = useState("All SC/Wards");
  const [ekVillage, setEkVillage] = useState("All Villages");
  const [ekAsha, setEkAsha] = useState("All ASHAs");
  const [uwinUnit, setUwinUnit] = useState("All Units");
  const [month, setMonth] = useState("All Months");
  const [activeTab, setActiveTab] = useState<"overview" | "ekavach" | "uwin">("overview");

  const loadData = async () => {
    setLoading(true); setError("");
    try {
      const [ekResponse, uwinResponse] = await Promise.all([
        fetch(`${API}/api/data/datasets/eKavachABHA`, {
          credentials: "include",
          cache: "no-store"
        }),
        fetch(`${API}/api/data/datasets/UwinBalAbha`, {
          credentials: "include",
          cache: "no-store"
        })
      ]);
      if (!ekResponse.ok) {
        const detail = await ekResponse.json().catch(() => ({}));
        throw new Error(detail.error || `Unable to load dataset eKavachABHA (${ekResponse.status}).`);
      }
      if (!uwinResponse.ok) {
        const detail = await uwinResponse.json().catch(() => ({}));
        throw new Error(detail.error || `Unable to load dataset UwinBalAbha (${uwinResponse.status}).`);
      }
      const [ekPayload, uwinPayload] = await Promise.all([
        ekResponse.json(),
        uwinResponse.json()
      ]);
      const ekData = ekPayload.dataset;
      const uwinData = uwinPayload.dataset;
      if (!ekData || !uwinData) throw new Error("One or both ABHA datasets were not returned by the portal API.");

      const ekHeaders = (ekData.headers || []).map((h: string) => h.trim().toLowerCase());
      const ekIndex = (name: string) => ekHeaders.indexOf(name.toLowerCase());
      const ekRequired = [
        "UNIT/UPHC", "SC/Ward", "Village/Mohalla", "Asha Area",
        "ASHA Name", "ASHA ID", "Population", "ABHA Created"
      ];
      const missingEk = ekRequired.filter(name => ekIndex(name) < 0);
      if (missingEk.length) throw new Error(`eKavachABHA is missing columns: ${missingEk.join(", ")}`);
      const parsedEk = (ekData.rows || []).map((r: Record<string, unknown>) => ({
        unit: String(r[ekData.headers[ekIndex("UNIT/UPHC")]] || "Unspecified"),
        subCentre: String(r[ekData.headers[ekIndex("SC/Ward")]] || "Unspecified"),
        village: String(r[ekData.headers[ekIndex("Village/Mohalla")]] || "Unspecified"),
        ashaArea: String(r[ekData.headers[ekIndex("Asha Area")]] || "Unspecified"),
        ashaName: String(r[ekData.headers[ekIndex("ASHA Name")]] || "Unspecified"),
        ashaId: String(r[ekData.headers[ekIndex("ASHA ID")]] || ""),
        population: num(r[ekData.headers[ekIndex("Population")]]),
        abhaCreated: num(r[ekData.headers[ekIndex("ABHA Created")]])
      }));

      const uwHeaders = (uwinData.headers || []).map((h: string) => h.trim().toLowerCase());
      const uwIndex = (name: string) => uwHeaders.indexOf(name.toLowerCase());
      const uwRequired = [
        "Month", "UNIT", "Abha Available", "Abha Created",
        "Child Abha Created", "Guardian Abha Created"
      ];
      const missingUwin = uwRequired.filter(name => uwIndex(name) < 0);
      if (missingUwin.length) throw new Error(`UwinBalAbha is missing columns: ${missingUwin.join(", ")}`);
      const parsedUwin = (uwinData.rows || []).map((r: Record<string, unknown>) => ({
        month: String(r[uwinData.headers[uwIndex("Month")]] || "Unspecified"),
        unit: String(r[uwinData.headers[uwIndex("UNIT")]] || "Unspecified"),
        available: num(r[uwinData.headers[uwIndex("Abha Available")]]),
        created: num(r[uwinData.headers[uwIndex("Abha Created")]]),
        childCreated: num(r[uwinData.headers[uwIndex("Child Abha Created")]]),
        guardianCreated: num(r[uwinData.headers[uwIndex("Guardian Abha Created")]])
      }));
      setEkRows(parsedEk); setUwinRows(parsedUwin);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load ABHA datasets.");
    } finally { setLoading(false); }
  };

  useEffect(() => { void loadData(); }, []);

  const ekUnits = useMemo(() => [...new Set(ekRows.map(r => r.unit))].sort(), [ekRows]);
  const uwinUnits = useMemo(() => [...new Set(uwinRows.map(r => r.unit))].sort(), [uwinRows]);
  const months = useMemo(() => [...new Set(uwinRows.map(r => r.month))], [uwinRows]);
  const ekSubCentres = useMemo(() => [...new Set(ekRows.filter(r =>
    ekUnit === "All Units" || r.unit === ekUnit
  ).map(r => r.subCentre))].sort(), [ekRows, ekUnit]);

  const ekVillages = useMemo(() => [...new Set(ekRows.filter(r =>
    (ekUnit === "All Units" || r.unit === ekUnit) &&
    (ekSubCentre === "All SC/Wards" || r.subCentre === ekSubCentre)
  ).map(r => r.village))].sort(), [ekRows, ekUnit, ekSubCentre]);

  const ekAshas = useMemo(() => [...new Set(ekRows.filter(r =>
    (ekUnit === "All Units" || r.unit === ekUnit) &&
    (ekSubCentre === "All SC/Wards" || r.subCentre === ekSubCentre) &&
    (ekVillage === "All Villages" || r.village === ekVillage)
  ).map(r => r.ashaName))].sort(), [ekRows, ekUnit, ekSubCentre, ekVillage]);

  const filteredEk = useMemo(() => ekRows.filter(r =>
    (ekUnit === "All Units" || r.unit === ekUnit) &&
    (ekSubCentre === "All SC/Wards" || r.subCentre === ekSubCentre) &&
    (ekVillage === "All Villages" || r.village === ekVillage) &&
    (ekAsha === "All ASHAs" || r.ashaName === ekAsha)
  ), [ekRows, ekUnit, ekSubCentre, ekVillage, ekAsha]);
  const filteredUwin = useMemo(() => uwinRows.filter(r =>
    (uwinUnit === "All Units" || r.unit === uwinUnit) &&
    (month === "All Months" || r.month === month)
  ), [uwinRows, uwinUnit, month]);

  const ekTotals = useMemo(() => filteredEk.reduce((a, r) => ({
    population: a.population + r.population,
    created: a.created + r.abhaCreated
  }), { population: 0, created: 0 }), [filteredEk]);
  const uwinTotals = useMemo(() => filteredUwin.reduce((a, r) => ({
    available: a.available + r.available,
    created: a.created + r.created,
    child: a.child + r.childCreated,
    guardian: a.guardian + r.guardianCreated
  }), { available: 0, created: 0, child: 0, guardian: 0 }), [filteredUwin]);

  const ekUnitData = useMemo(() => {
    const map = new Map<string, { unit: string; population: number; created: number }>();
    filteredEk.forEach(r => {
      const v = map.get(r.unit) || { unit: r.unit, population: 0, created: 0 };
      v.population += r.population; v.created += r.abhaCreated; map.set(r.unit, v);
    });
    return [...map.values()].sort((a, b) => b.created - a.created);
  }, [filteredEk]);

  const uwinMonthData = useMemo(() => {
    const map = new Map<string, { month: string; available: number; created: number; child: number; guardian: number }>();
    filteredUwin.forEach(r => {
      const v = map.get(r.month) || { month: r.month, available: 0, created: 0, child: 0, guardian: 0 };
      v.available += r.available; v.created += r.created; v.child += r.childCreated; v.guardian += r.guardianCreated;
      map.set(r.month, v);
    });
    return [...map.values()];
  }, [filteredUwin]);

  // Keep every filtered source row in the detailed report; do not group by Unit.
  const ekTable = useMemo(() => [...filteredEk].sort((a, b) =>
    a.unit.localeCompare(b.unit) ||
    a.subCentre.localeCompare(b.subCentre) ||
    a.village.localeCompare(b.village) ||
    a.ashaName.localeCompare(b.ashaName)
  ), [filteredEk]);

  const uwinTable = useMemo(() => [...filteredUwin].sort((a, b) =>
    a.month.localeCompare(b.month) || a.unit.localeCompare(b.unit)
  ), [filteredUwin]);

  const exportCsv = (kind: "ekavach" | "uwin") => {
    const rows = kind === "ekavach"
      ? [["Unit / UPHC","SC / Ward","Village / Mohalla","ASHA Area","ASHA Name","ASHA ID","Population","ABHA Created","Remaining","Coverage %"], ...ekTable.map(r => [
          r.unit, r.subCentre, r.village, r.ashaArea, r.ashaName, r.ashaId,
          r.population, r.abhaCreated, Math.max(0, r.population-r.abhaCreated),
          r.population ? (r.abhaCreated/r.population*100).toFixed(1) : "0.0"
        ])]
      : [["Month","Unit","ABHA Available","ABHA Created","Child ABHA Created","Guardian ABHA Created"],
          ...uwinTable.map(r => [r.month,r.unit,r.available,r.created,r.childCreated,r.guardianCreated])];
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `${kind}-ABHA-report.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const tabs = [
    ["overview", "Overview"], ["ekavach", "eKavach ABHA"], ["uwin", "UWIN Bal ABHA"]
  ] as const;

  return <div className="space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Ayodhya District · Digital Health</p>
        <h1 className="mt-1 text-2xl font-extrabold text-slate-900">ABHA Dashboard</h1>
        <p className="mt-1 text-sm text-slate-500">eKavach and UWIN Bal ABHA performance monitoring</p>
      </div>
      <button onClick={() => void loadData()} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
        <RefreshCw size={16} className={loading ? "animate-spin" : ""}/> Refresh data
      </button>
    </div>

    <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2">
      {tabs.map(([id, label]) => <button key={id} onClick={() => setActiveTab(id)}
        className={`rounded-lg px-4 py-2 text-sm font-semibold ${activeTab===id ? "bg-[#10243b] text-white" : "text-slate-600 hover:bg-slate-100"}`}>{label}</button>)}
    </div>

    {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}<p className="mt-1 text-xs">Expected portal datasets: eKavachABHA and UwinBalAbha</p></div>}
    {loading && <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Loading ABHA datasets…</div>}

    {!loading && !error && activeTab !== "uwin" && <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold text-slate-900">eKavach ABHA indicators</h2>
        <div className="flex flex-wrap items-center gap-2"><Filter size={15} className="text-slate-500"/>
          <select value={ekUnit} onChange={e=>{setEkUnit(e.target.value);setEkSubCentre("All SC/Wards");setEkVillage("All Villages");setEkAsha("All ASHAs");}} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option>All Units</option>{ekUnits.map(u=><option key={u}>{u}</option>)}</select>
          <select value={ekSubCentre} onChange={e=>{setEkSubCentre(e.target.value);setEkVillage("All Villages");setEkAsha("All ASHAs");}} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option>All SC/Wards</option>{ekSubCentres.map(v=><option key={v}>{v}</option>)}</select>
          <select value={ekVillage} onChange={e=>{setEkVillage(e.target.value);setEkAsha("All ASHAs");}} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option>All Villages</option>{ekVillages.map(v=><option key={v}>{v}</option>)}</select>
          <select value={ekAsha} onChange={e=>setEkAsha(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option>All ASHAs</option>{ekAshas.map(v=><option key={v}>{v}</option>)}</select>
          <button onClick={()=>{setEkUnit("All Units");setEkSubCentre("All SC/Wards");setEkVillage("All Villages");setEkAsha("All ASHAs");}} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold">Clear Filters</button>
          <button onClick={()=>exportCsv("ekavach")} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold"><Download size={15}/> Excel/CSV</button>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Population" value={fmt(ekTotals.population)} note="Selected eKavach area" icon={Users} tone="bg-blue-50 text-blue-700"/>
        <Stat label="ABHA Created" value={fmt(ekTotals.created)} note="eKavach records" icon={BadgeCheck} tone="bg-emerald-50 text-emerald-700"/>
        <Stat label="ABHA Remaining" value={fmt(Math.max(0,ekTotals.population-ekTotals.created))} note="Population less ABHA created" icon={Activity} tone="bg-amber-50 text-amber-700"/>
        <Stat label="Coverage" value={pct(ekTotals.population ? ekTotals.created/ekTotals.population*100 : 0)} note="Created ÷ population" icon={HeartPulse} tone="bg-violet-50 text-violet-700"/>
      </div>
      <Panel title="Unit-wise eKavach ABHA creation" note="ABHA created by Unit / UPHC, sorted highest to lowest">
        <div style={{height:Math.max(340,ekUnitData.length*42)}}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={ekUnitData} layout="vertical" margin={{top:8,right:35,left:12,bottom:8}} barSize={17}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false}/>
              <XAxis type="number" tick={{fontSize:11}}/>
              <YAxis type="category" dataKey="unit" width={145} tick={{fontSize:11}} interval={0}/>
              <Tooltip formatter={(v:any)=>fmt(Number(v))}/>
              <Bar dataKey="created" name="ABHA Created" fill="#0f766e" radius={[0,7,7,0]}/>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>
      <Panel title="eKavach ABHA all-record detailed report" note={`${fmt(ekTable.length)} matching source records · one row per ASHA area / village record`}>
        <div className="max-h-[560px] overflow-auto">
          <table className="w-full min-w-[1250px] border-collapse text-sm">
            <thead className="sticky top-0 bg-slate-100 text-slate-700">
              <tr>{["Unit / UPHC","SC / Ward","Village / Mohalla","ASHA Area","ASHA Name","ASHA ID","Population","ABHA Created","Remaining","Coverage"].map(h=><th key={h} className="whitespace-nowrap border-b px-3 py-3 text-right first:text-left">{h}</th>)}</tr>
            </thead>
            <tbody>{ekTable.map((r,i)=><tr key={`${r.unit}-${r.subCentre}-${r.village}-${r.ashaId}-${i}`} className="border-b odd:bg-white even:bg-slate-50">
              <td className="whitespace-nowrap px-3 py-2 font-semibold">{r.unit}</td>
              <td className="whitespace-nowrap px-3 py-2">{r.subCentre}</td>
              <td className="px-3 py-2">{r.village}</td>
              <td className="px-3 py-2">{r.ashaArea}</td>
              <td className="whitespace-nowrap px-3 py-2">{r.ashaName}</td>
              <td className="whitespace-nowrap px-3 py-2">{r.ashaId}</td>
              <td className="px-3 py-2 text-right">{fmt(r.population)}</td>
              <td className="px-3 py-2 text-right font-bold text-emerald-700">{fmt(r.abhaCreated)}</td>
              <td className="px-3 py-2 text-right">{fmt(Math.max(0,r.population-r.abhaCreated))}</td>
              <td className="px-3 py-2 text-right">{pct(r.population?r.abhaCreated/r.population*100:0)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </Panel>
    </>}

    {!loading && !error && activeTab !== "ekavach" && <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold text-slate-900">UWIN Bal ABHA indicators</h2>
        <div className="flex flex-wrap items-center gap-2">
          <select value={month} onChange={e=>setMonth(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option>All Months</option>{months.map(m=><option key={m}>{m}</option>)}</select>
          <select value={uwinUnit} onChange={e=>setUwinUnit(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option>All Units</option>{uwinUnits.map(u=><option key={u}>{u}</option>)}</select>
          <button onClick={()=>exportCsv("uwin")} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold"><Download size={15}/> Excel/CSV</button>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="ABHA Available" value={fmt(uwinTotals.available)} note="UWIN Bal ABHA records" icon={Users} tone="bg-blue-50 text-blue-700"/>
        <Stat label="ABHA Created" value={fmt(uwinTotals.created)} note="UWIN Bal ABHA created" icon={BadgeCheck} tone="bg-emerald-50 text-emerald-700"/>
        <Stat label="Child ABHA Created" value={fmt(uwinTotals.child)} note="Child ABHA category" icon={Baby} tone="bg-violet-50 text-violet-700"/>
        <Stat label="Guardian ABHA Created" value={fmt(uwinTotals.guardian)} note="Guardian ABHA category" icon={HeartPulse} tone="bg-amber-50 text-amber-700"/>
      </div>
      <Panel title="Month-wise UWIN Bal ABHA performance" note="Monthly totals for ABHA available, created, child and guardian ABHA">
        <div className="h-[340px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={uwinMonthData} margin={{top:10,right:20,left:5,bottom:5}}>
              <CartesianGrid strokeDasharray="3 3"/>
              <XAxis dataKey="month" tick={{fontSize:11}}/>
              <YAxis tick={{fontSize:11}}/>
              <Tooltip formatter={(v:any)=>fmt(Number(v))}/>
              <Legend/>
              <Line type="monotone" dataKey="available" name="ABHA Available" stroke="#2563eb" strokeWidth={2.5} dot={{r:3}}/>
              <Line type="monotone" dataKey="created" name="ABHA Created" stroke="#0f766e" strokeWidth={2.5} dot={{r:3}}/>
              <Line type="monotone" dataKey="child" name="Child ABHA Created" stroke="#9333ea" strokeWidth={2} dot={{r:3}}/>
              <Line type="monotone" dataKey="guardian" name="Guardian ABHA Created" stroke="#d97706" strokeWidth={2} dot={{r:3}}/>
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Panel>
      <Panel title="UWIN Bal ABHA unit and month report" note={`${fmt(uwinTable.length)} matching source rows · no pagination`}>
        <div className="max-h-[560px] overflow-auto">
          <table className="w-full min-w-[760px] border-collapse text-sm">
            <thead className="sticky top-0 bg-slate-100 text-slate-700"><tr>{["Month","Unit","ABHA Available","ABHA Created","Child ABHA Created","Guardian ABHA Created"].map(h=><th key={h} className="border-b px-3 py-3 text-right first:text-left">{h}</th>)}</tr></thead>
            <tbody>{uwinTable.map((r,i)=><tr key={`${r.month}-${r.unit}-${i}`} className="border-b odd:bg-white even:bg-slate-50">
              <td className="whitespace-nowrap px-3 py-2">{r.month}</td><td className="px-3 py-2 font-semibold">{r.unit}</td><td className="px-3 py-2 text-right">{fmt(r.available)}</td><td className="px-3 py-2 text-right font-bold text-emerald-700">{fmt(r.created)}</td><td className="px-3 py-2 text-right">{fmt(r.childCreated)}</td><td className="px-3 py-2 text-right">{fmt(r.guardianCreated)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </Panel>
    </>}

    {!loading && !error && activeTab === "overview" && <p className="text-xs text-slate-500">The eKavach and UWIN totals are displayed in separate sections because they are separate reporting datasets. Child and guardian counts are shown as supplied in the UWIN file and are not added again to ABHA Created.</p>}
    <p className="text-xs text-slate-500">Sources: eKavachABHA ({fmt(ekRows.length)} rows) · UwinBalAbha ({fmt(uwinRows.length)} rows). Refresh loads the latest active versions from portal Data Management.</p>
  </div>;
}

export default AbhaDashboard;
