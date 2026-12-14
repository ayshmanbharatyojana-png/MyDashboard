
import { useCallback, useEffect, useMemo, useState } from "react";
import { API } from "../../auth/AuthProvider";
import {
  Activity, Users, HeartPulse, ClipboardList, Building2,
  RefreshCw, Download, AlertTriangle, Filter, Stethoscope,
  ShieldCheck, TrendingUp
} from "lucide-react";
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis,
  CartesianGrid, Tooltip, Legend, LabelList
} from "recharts";

type Row = Record<string, any>;

const nf = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
const fmt = (v: number) => nf.format(v);
const num = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/[,%\s,]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const val = (r: Row, k: string) => String(r?.[k] ?? "").trim();
const total = (rows: Row[], key: string) =>
  rows.reduce((s, r) => s + num(r[key]), 0);

const overallKeys = [
  "Enumerated Population > 30 / 60 age group",
  "Total CBAC Done",
  "Total Members Screened",
  "New Members Screened",
  "Total Fully Screened",
  "Total Members suspected and Referred After Screening",
  "Total members examined by MO",
  "Total members diagnosed",
  "Total Patient Under Treatment (Till Current Date)",
  "Patient Under Treatment (Selected Date)",
  "Treatment And Referred",
  "Pending for Treatment",
  "Referred",
  "Follow Up Done"
];

function Kpi({ title, value, note, icon: Icon }: {
  title: string; value: string; note: string; icon: any;
}) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2 text-sm font-semibold text-slate-600">
        {title}
        <span className="rounded-xl bg-teal-50 p-2 text-teal-700">
          <Icon size={19}/>
        </span>
      </div>
      <div className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900">
        {value}
      </div>
      <p className="mt-1 text-xs text-slate-500">{note}</p>
    </article>
  );
}

function Panel({ title, note, children }: {
  title: string; note?: string; children: React.ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="font-bold text-slate-900">{title}</h2>
      {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Table({ rows, columns }: { rows: Row[]; columns: string[] }) {
  return (
    <div className="max-h-[560px] overflow-auto">
      <table className="w-full min-w-[1000px] border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700">
          <tr>{columns.map(c =>
            <th key={c} className="whitespace-nowrap border-b px-3 py-3 text-left">
              {c}
            </th>
          )}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b odd:bg-white even:bg-slate-50">
              {columns.map(c =>
                <td key={c} className="whitespace-nowrap px-3 py-2.5">
                  {String(r[c] ?? "—")}
                </td>
              )}
            </tr>
          ))}
          {!rows.length && (
            <tr><td colSpan={columns.length} className="p-6 text-center text-slate-500">
              No records found for the selected filters.
            </td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function NcdDashboard() {
  const [cbac, setCbac] = useState<Row[]>([]);
  const [anm, setAnm] = useState<Row[]>([]);
  const [disease, setDisease] = useState<Row[]>([]);
  const [infra, setInfra] = useState<Row[]>([]);
  const [mo, setMo] = useState<Row[]>([]);
  const [overall, setOverall] = useState<Row[]>([]);

  const [month, setMonth] = useState("All");
  const [unit, setUnit] = useState("All");
  const [phc, setPhc] = useState("All");
  const [hwc, setHwc] = useState("All");
  const [tab, setTab] = useState("Overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState<Date | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const keys = [
        "NcdCbacReport",
        "NcdAnmChoScreening",
        "NcdDiseaseWiseReport",
        "NcdHealthInfrastructure",
        "NcdMoScreening",
        "NcdOverallStatus"
      ];

      const responses = await Promise.all(
        keys.map(k => fetch(`${API}/api/data/datasets/${k}`, {
          credentials: "include",
          cache: "no-store"
        }))
      );

      const payloads = await Promise.all(responses.map(async r => {
        const p = await r.json();
        if (!r.ok) throw new Error(p.error || "Unable to load an NCD dataset.");
        if (!Array.isArray(p.dataset?.rows)) {
          throw new Error("An NCD dataset has no rows or is not active.");
        }
        return p.dataset.rows as Row[];
      }));

      setCbac(payloads[0]);
      setAnm(payloads[1]);
      setDisease(payloads[2]);
      setInfra(payloads[3]);
      setMo(payloads[4]);
      setOverall(payloads[5]);
      setUpdated(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load NCD datasets.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 600000);
    return () => window.clearInterval(id);
  }, [load]);

  const allRows = [...cbac, ...anm, ...disease, ...infra, ...mo, ...overall];

  const months = useMemo(() =>
    [...new Set(allRows.map(r => val(r, "Month")).filter(Boolean))].sort(),
    [cbac, anm, disease, infra, mo, overall]
  );

  const units = useMemo(() =>
    [...new Set(allRows.map(r => val(r, "Unit")).filter(Boolean))].sort(),
    [cbac, anm, disease, infra, mo, overall]
  );

  const phcs = useMemo(() =>
    [...new Set(allRows
      .filter(r => unit === "All" || val(r, "Unit") === unit)
      .map(r => val(r, "Phc/Uphc")).filter(Boolean))].sort(),
    [allRows, unit]
  );

  const hwcs = useMemo(() =>
    [...new Set(allRows
      .filter(r =>
        (unit === "All" || val(r, "Unit") === unit) &&
        (phc === "All" || val(r, "Phc/Uphc") === phc)
      )
      .map(r => val(r, "Hwc/Ward")).filter(Boolean))].sort(),
    [allRows, unit, phc]
  );

  const filter = (rows: Row[], withMonth = true) => rows.filter(r =>
    (!withMonth || month === "All" || val(r, "Month") === month) &&
    (unit === "All" || val(r, "Unit") === unit) &&
    (phc === "All" || !val(r, "Phc/Uphc") || val(r, "Phc/Uphc") === phc) &&
    (hwc === "All" || !val(r, "Hwc/Ward") || val(r, "Hwc/Ward") === hwc)
  );

  const cbacRows = useMemo(() => filter(cbac), [cbac, month, unit, phc, hwc]);
  const anmRows = useMemo(() => filter(anm), [anm, month, unit, phc, hwc]);
  const diseaseRows = useMemo(() => filter(disease), [disease, month, unit, phc, hwc]);
  const infraRows = useMemo(() => filter(infra), [infra, month, unit]);
  const moRows = useMemo(() => filter(mo), [mo, month, unit]);
  const overallRows = useMemo(() => filter(overall, false), [overall, unit, phc, hwc]);

  const sumOverall = (key: string) => total(overallRows, key);

  const screeningChart = useMemo(() => {
    const m = new Map<string, any>();
    diseaseRows.forEach(r => {
      const name = val(r, "Month") || "Not specified";
      const x = m.get(name) || { month: name, HT: 0, Diabetes: 0, COPD: 0 };
      x.HT += num(r["Total members screened For HT"]);
      x.Diabetes += num(r["Total members screened For D"]);
      x.COPD += num(r["Total members screened For COPD"]);
      m.set(name, x);
    });
    return [...m.values()];
  }, [diseaseRows]);

  const diseaseTotals = useMemo(() => ({
    ht: total(diseaseRows, "Total members screened For HT"),
    htControlled: total(diseaseRows, "Total members Controlled For HT"),
    diabetes: total(diseaseRows, "Total members screened For D"),
    diabetesControlled: total(diseaseRows, "Total members Controlled For D"),
    copd: total(diseaseRows, "Total members screened For COPD"),
    copdReferred: total(diseaseRows, "Total members Referred after screening For COPD"),
    copdExamined: total(diseaseRows, "Total members examined by MO For COPD")
  }), [diseaseRows]);

  const activityChart = useMemo(() => {
    const m = new Map<string, any>();
    [...cbacRows, ...anmRows].forEach(r => {
      const name = val(r, "User Type") || "Other";
      const x = m.get(name) || { type: name, CBAC: 0, "ANM/CHO": 0 };
      if (cbacRows.includes(r)) x.CBAC += num(r["Total Count"]);
      else x["ANM/CHO"] += num(r["Total Count"]);
      m.set(name, x);
    });
    return [...m.values()];
  }, [cbacRows, anmRows]);

  const facilityChart = useMemo(() => {
    const m = new Map<string, any>();
    infraRows.forEach(r => {
      const name = val(r, "Health Facility Name") || "Not specified";
      const x = m.get(name) || { facility: name, examined: 0, referred: 0, higher: 0 };
      x.examined += num(r["Examined Members"]);
      x.referred += num(r["Referred to this facility"]);
      x.higher += num(r["Referred to higher facility"]);
      m.set(name, x);
    });
    return [...m.values()].sort((a, b) => b.referred - a.referred);
  }, [infraRows]);

  const moTotals = useMemo(() => ({
    examined: total(moRows, "Total Members Examined"),
    referred: total(moRows, "Total Members Referred"),
    treatment: total(moRows, "Total Members Under Treatment")
  }), [moRows]);

  const tabs = ["Overview", "CBAC & ANM/CHO", "Disease-wise Screening", "MO & Infrastructure", "Facility Report"];

  const exportRows = tab === "CBAC & ANM/CHO" ? [...cbacRows, ...anmRows]
    : tab === "Disease-wise Screening" ? diseaseRows
    : tab === "MO & Infrastructure" ? [...moRows, ...infraRows]
    : overallRows;

  const exportCsv = () => {
    if (!exportRows.length) return;
    const headers = [...new Set(exportRows.flatMap(r => Object.keys(r)))];
    const csv = [headers, ...exportRows.map(r => headers.map(h => r[h] ?? ""))]
      .map(row => row.map(v => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `NCD_${tab.replace(/\W+/g, "_")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal-700">
            AYODHYA DISTRICT · NON-COMMUNICABLE DISEASES
          </p>
          <h1 className="mt-1 text-2xl font-extrabold text-slate-900">NCD Dashboard</h1>
          <p className="mt-1 text-sm text-slate-500">
            Screening, diagnosis, treatment and health infrastructure monitoring
            {updated ? ` · Updated ${updated.toLocaleTimeString("en-IN")}` : ""}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => void load()} disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold">
            <RefreshCw size={16} className={loading ? "animate-spin" : ""}/> Refresh
          </button>
          <button onClick={exportCsv}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold">
            <Download size={16}/> Export CSV
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-700">
          <Filter size={17}/> Filters
        </div>
        {[
          { label: "Month", value: month, set: setMonth, options: months },
          { label: "Unit", value: unit, set: (v: string) => { setUnit(v); setPhc("All"); setHwc("All"); }, options: units },
          { label: "PHC / UPHC", value: phc, set: (v: string) => { setPhc(v); setHwc("All"); }, options: phcs },
          { label: "HWC / Ward", value: hwc, set: setHwc, options: hwcs }
        ].map(f => (
          <label key={f.label} className="min-w-[145px] flex-1 text-xs font-semibold text-slate-600">
            {f.label}
            <select value={f.value} onChange={e => f.set(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="All">All</option>
              {f.options.map(v => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
        ))}
        <button onClick={() => { setMonth("All"); setUnit("All"); setPhc("All"); setHwc("All"); }}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700">
          Clear filters
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <AlertTriangle size={18}/><div>{error}<p className="mt-1 text-xs">Check that all six NCD datasets are active in Data Management and their dataset names match the expected names.</p></div>
        </div>
      )}

      <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2">
        {tabs.map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`rounded-lg px-3 py-2 text-sm font-semibold ${tab === t ? "bg-[#10243b] text-white" : "text-slate-600 hover:bg-slate-100"}`}>
            {t}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">
          Loading all six NCD datasets…
        </div>
      ) : !error && (
        <>
          {tab === "Overview" && <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Kpi title="Enumerated Population" value={fmt(sumOverall(overallKeys[0]))} note="Population above 30 / 60 years" icon={Users}/>
              <Kpi title="CBAC Completed" value={fmt(sumOverall(overallKeys[1]))} note="Total CBAC done" icon={ClipboardList}/>
              <Kpi title="Members Screened" value={fmt(sumOverall(overallKeys[2]))} note="Total members screened" icon={Activity}/>
              <Kpi title="Fully Screened" value={fmt(sumOverall(overallKeys[4]))} note="Total fully screened" icon={ShieldCheck}/>
              <Kpi title="Suspected & Referred" value={fmt(sumOverall(overallKeys[5]))} note="After screening" icon={TrendingUp}/>
              <Kpi title="Examined by MO" value={fmt(sumOverall(overallKeys[6]))} note="Medical officer examination" icon={Stethoscope}/>
              <Kpi title="Diagnosed" value={fmt(sumOverall(overallKeys[7]))} note="Total members diagnosed" icon={HeartPulse}/>
              <Kpi title="Under Treatment" value={fmt(sumOverall(overallKeys[8]))} note="Till current date" icon={Activity}/>
            </div>
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <Panel title="Disease-wise members screened" note="Based on the Disease Wise Report dataset">
                <div className="h-[330px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={[
                      { disease: "Hypertension", screened: diseaseTotals.ht, controlled: diseaseTotals.htControlled },
                      { disease: "Diabetes", screened: diseaseTotals.diabetes, controlled: diseaseTotals.diabetesControlled },
                      { disease: "COPD", screened: diseaseTotals.copd, controlled: 0 }
                    ]} margin={{ top: 25, right: 15, left: 5, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3"/>
                      <XAxis dataKey="disease"/>
                      <YAxis/>
                      <Tooltip formatter={(v: any) => fmt(Number(v))}/>
                      <Legend/>
                      <Bar dataKey="screened" name="Screened" fill="#0f766e">
                        <LabelList dataKey="screened" position="top" formatter={(v: any) => fmt(Number(v))}/>
                      </Bar>
                      <Bar dataKey="controlled" name="Controlled" fill="#2563eb">
                        <LabelList dataKey="controlled" position="top" formatter={(v: any) => fmt(Number(v))}/>
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
              <Panel title="CBAC and ANM/CHO activity" note="Total activity counts by user type">
                <div className="h-[330px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={[
                      { activity: "CBAC", count: total(cbacRows, "Total Count") },
                      { activity: "ANM/CHO", count: total(anmRows, "Total Count") }
                    ]} margin={{ top: 25, right: 15, left: 5, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3"/>
                      <XAxis dataKey="activity"/>
                      <YAxis/>
                      <Tooltip formatter={(v: any) => fmt(Number(v))}/>
                      <Bar dataKey="count" name="Total Count" fill="#2563eb">
                        <LabelList dataKey="count" position="top" formatter={(v: any) => fmt(Number(v))}/>
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
            </div>
          </>}

          {tab === "CBAC & ANM/CHO" && <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Kpi title="CBAC Records" value={fmt(cbacRows.length)} note="Source rows" icon={ClipboardList}/>
              <Kpi title="Total CBAC Count" value={fmt(total(cbacRows, "Total Count"))} note="CBAC report" icon={Activity}/>
              <Kpi title="ANM/CHO Records" value={fmt(anmRows.length)} note="Source rows" icon={Users}/>
              <Kpi title="ANM/CHO Total Count" value={fmt(total(anmRows, "Total Count"))} note="Screening activity" icon={HeartPulse}/>
            </div>
            <Panel title="CBAC report" note={`${fmt(cbacRows.length)} records`}>
              <Table rows={cbacRows} columns={["Month", "Unit", "Phc/Uphc", "Hwc/Ward", "User Type", "Name", "Username", "Total Count"]}/>
            </Panel>
            <Panel title="ANM / CHO screening report" note={`${fmt(anmRows.length)} records`}>
              <Table rows={anmRows} columns={["Month", "Unit", "Phc/Uphc", "Hwc/Ward", "User Type", "Name", "Username", "Total Count"]}/>
            </Panel>
          </>}

          {tab === "Disease-wise Screening" && <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Kpi title="HT Screened" value={fmt(diseaseTotals.ht)} note={`Controlled: ${fmt(diseaseTotals.htControlled)}`} icon={HeartPulse}/>
              <Kpi title="Diabetes Screened" value={fmt(diseaseTotals.diabetes)} note={`Controlled: ${fmt(diseaseTotals.diabetesControlled)}`} icon={Activity}/>
              <Kpi title="COPD Screened" value={fmt(diseaseTotals.copd)} note={`Referred: ${fmt(diseaseTotals.copdReferred)}`} icon={Stethoscope}/>
              <Kpi title="COPD Examined by MO" value={fmt(diseaseTotals.copdExamined)} note="Medical officer examination" icon={Users}/>
            </div>
            <Panel title="Disease-wise screening report" note={`${fmt(diseaseRows.length)} facility records`}>
              <Table rows={diseaseRows} columns={[
                "Month", "Unit", "Phc/Uphc", "Hwc/Ward",
                "Total members screened For HT", "Total members Controlled For HT",
                "Total members screened For D", "Total members Controlled For D",
                "Total members screened For COPD",
                "Total members Referred after screening For COPD",
                "Total members examined by MO For COPD"
              ]}/>
            </Panel>
          </>}

          {tab === "MO & Infrastructure" && <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <Kpi title="MO Members Examined" value={fmt(moTotals.examined)} note="Total MO examination" icon={Stethoscope}/>
              <Kpi title="MO Members Referred" value={fmt(moTotals.referred)} note="Total referred by MO" icon={Activity}/>
              <Kpi title="Under Treatment" value={fmt(moTotals.treatment)} note="MO report" icon={HeartPulse}/>
            </div>
            <Panel title="Facility-wise referral information" note="Health Infrastructure Report">
              <div className="h-[350px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={facilityChart} margin={{ top: 20, right: 15, left: 5, bottom: 55 }}>
                    <CartesianGrid strokeDasharray="3 3"/>
                    <XAxis dataKey="facility" angle={-25} textAnchor="end" interval={0} height={85}/>
                    <YAxis/>
                    <Tooltip/>
                    <Legend/>
                    <Bar dataKey="referred" name="Referred to this facility" fill="#0f766e">
                      <LabelList dataKey="referred" position="top"/>
                    </Bar>
                    <Bar dataKey="higher" name="Referred to higher facility" fill="#2563eb">
                      <LabelList dataKey="higher" position="top"/>
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <Table rows={infraRows} columns={[
                "Month", "Unit", "Health Facility Name", "Examined Members",
                "Referred to this facility", "Referred to higher facility"
              ]}/>
            </Panel>
            <Panel title="Medical Officer screening report" note={`${fmt(moRows.length)} records`}>
              <Table rows={moRows} columns={[
                "Month", "Unit", "Health Facility Name", "MO Name", "User Name",
                "Total Members Examined", "Total Members Referred", "Total Members Under Treatment"
              ]}/>
            </Panel>
          </>}

          {tab === "Facility Report" && <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Kpi title="Facility Records" value={fmt(overallRows.length)} note="Filtered HWC / Ward records" icon={Building2}/>
              <Kpi title="Pending for Treatment" value={fmt(sumOverall("Pending for Treatment"))} note="Overall status report" icon={AlertTriangle}/>
              <Kpi title="Treatment and Referred" value={fmt(sumOverall("Treatment And Referred"))} note="Overall status report" icon={Activity}/>
              <Kpi title="Follow Up Done" value={fmt(sumOverall("Follow Up Done"))} note="Overall status report" icon={ShieldCheck}/>
            </div>
            <Panel title="NCD overall status — facility-wise report" note={`${fmt(overallRows.length)} records · all matching rows displayed`}>
              <Table rows={overallRows} columns={[
                "Unit", "Phc/Uphc", "Hwc/Ward",
                "Enumerated Population > 30 / 60 age group",
                "Total CBAC Done", "Total Members Screened", "New Members Screened",
                "Total Fully Screened",
                "Total Members suspected and Referred After Screening",
                "Total members examined by MO", "Total members diagnosed",
                "Total Patient Under Treatment (Till Current Date)",
                "Patient Under Treatment (Selected Date)",
                "Patient Under Treatment (Financial Year)",
                "Treatment And Referred", "Pending for Treatment", "Referred", "Follow Up Done"
              ]}/>
            </Panel>
          </>}
        </>
      )}
    </div>
  );
}

export default NcdDashboard;
