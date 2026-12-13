import { useCallback, useEffect, useMemo, useState } from 'react';
import { API } from '../../auth/AuthProvider';
import type { User } from '../../auth/AuthProvider';
import { Activity, Baby, CalendarDays, Download, RefreshCw, Search, Syringe, Users } from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis, LabelList
} from 'recharts';

type DailyRow = Record<string, string | number | null | undefined>;
type Props = { user: User };
const DATASET_KEY = '12-Dec-2026_Session_Site_wise_Coverage_Report';

const value = (row: DailyRow, key: string) => row[key];
const text = (row: DailyRow, key: string) => String(value(row, key) ?? '').trim();
const number = (row: DailyRow, key: string) => {
  const raw = text(row, key).replace(/,/g, '');
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
};
const total = (rows: DailyRow[], key: string) => rows.reduce((s, row) => s + number(row, key), 0);
const fmt = (n: number) => Math.round(n).toLocaleString('en-IN');
const pct = (a: number, b: number) => b > 0 ? `${(a / b * 100).toFixed(1)}%` : '—';

function isoDate(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const serial = Number(s);
  if (Number.isFinite(serial) && serial > 0 && serial < 100000) {
    return new Date(Date.UTC(1899, 11, 30) + serial * 86400000).toISOString().slice(0, 10);
  }
  const dmy = s.match(/^(\d{1,2})[-/ ]([A-Za-z]{3})[-/ ](\d{2,4})$/);
  const d = dmy
    ? new Date(`${dmy[2]} ${dmy[1]}, ${dmy[3].length === 2 ? 2000 + Number(dmy[3]) : dmy[3]}`)
    : new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toISOString().slice(0, 10);
}
function dateLabel(s: string) {
  if (!s) return '—';
  const d = new Date(`${s}T00:00:00`);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
function Kpi({ label, value: display, note, icon: Icon }: { label: string; value: string; note: string; icon: any }) {
  return <article className="uwin-kpi"><div className="uwin-kpi-top"><span>{label}</span><Icon size={19}/></div><strong>{display}</strong><small>{note}</small></article>;
}

export default function UwinDailySessionDashboard({ user }: Props) {
  const [rows, setRows] = useState<DailyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [date, setDate] = useState('Latest Date');
  const [unit, setUnit] = useState('All Units');
  const [facility, setFacility] = useState('All Facilities');
  const [status, setStatus] = useState('All Status');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${API}/api/data/datasets/${encodeURIComponent(DATASET_KEY)}`, {
        credentials: 'include',
        cache: 'no-store'
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Unable to load the daily UWIN session report.');
      if (!Array.isArray(payload.dataset?.rows)) throw new Error('Daily session dataset returned no row list.');
      setRows(payload.dataset.rows as DailyRow[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load daily session data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 60000);
    return () => window.clearInterval(timer);
  }, [load]);

  const scopedRows = useMemo(() => rows.filter(row => {
    const rowUnit = text(row, 'UNIT');
    if (user.role === 'Block Admin' && user.block && rowUnit.toLowerCase() !== user.block.trim().toLowerCase()) return false;
    if (user.role === 'Unit Admin' && user.unit && rowUnit.toLowerCase() !== user.unit.trim().toLowerCase()) return false;
    return true;
  }), [rows, user]);

  const dates = useMemo(() => [...new Set(scopedRows.map(r => isoDate(text(r, 'Date'))).filter(Boolean))].sort(), [scopedRows]);
  const units = useMemo(() => [...new Set(scopedRows.map(r => text(r, 'UNIT')).filter(Boolean))].sort(), [scopedRows]);
  const facilities = useMemo(() => [...new Set(scopedRows
    .filter(r => unit === 'All Units' || text(r, 'UNIT') === unit)
    .map(r => text(r, 'Health Facility Name')).filter(Boolean))].sort(), [scopedRows, unit]);
  const activeDate = date === 'Latest Date' ? (dates[dates.length - 1] || '') : date;

  const filtered = useMemo(() => scopedRows.filter(row => {
    const rowDate = isoDate(text(row, 'Date'));
    const haystack = [
      text(row, 'UNIT'), text(row, 'Health Facility Name'),
      text(row, 'Vaccinator Name'), text(row, 'Session Site Name')
    ].join(' ').toLowerCase();
    return (date === 'All Dates' || rowDate === activeDate) &&
      (unit === 'All Units' || text(row, 'UNIT') === unit) &&
      (facility === 'All Facilities' || text(row, 'Health Facility Name') === facility) &&
      (status === 'All Status' ||
        (status === 'Session Held' && number(row, 'Session Held') > 0) ||
        (status === 'Not Held' && number(row, 'Session Held') === 0)) &&
      (!search || haystack.includes(search.toLowerCase()));
  }), [scopedRows, date, activeDate, unit, facility, status, search]);

  const planned = total(filtered, 'Session Planned');
  const held = total(filtered, 'Session Held');
  const notHeld = filtered.filter(r => number(r, 'Session Planned') > number(r, 'Session Held')).length;
  const pw = total(filtered, 'PW Vaccinated');
  const infants = total(filtered, 'Infant Vaccinated');
  const children = total(filtered, 'Child Vaccinated');
  const adolescents = total(filtered, 'Adolescent Vaccinated');

  const unitSummary = useMemo(() => units.map(name => {
    const group = filtered.filter(r => text(r, 'UNIT') === name);
    return { unit: name, planned: total(group, 'Session Planned'), held: total(group, 'Session Held') };
  }).filter(r => r.planned || r.held).sort((a, b) => b.held - a.held), [units, filtered]);

  const facilitySummary = useMemo(() => {
    const map = new Map<string, { unit: string; facility: string; planned: number; held: number; pw: number; infants: number; children: number; adolescents: number }>();
    filtered.forEach(row => {
      const key = `${text(row, 'UNIT')}|${text(row, 'Health Facility Name')}`;
      const item = map.get(key) || {
        unit: text(row, 'UNIT'), facility: text(row, 'Health Facility Name'),
        planned: 0, held: 0, pw: 0, infants: 0, children: 0, adolescents: 0
      };
      item.planned += number(row, 'Session Planned');
      item.held += number(row, 'Session Held');
      item.pw += number(row, 'PW Vaccinated');
      item.infants += number(row, 'Infant Vaccinated');
      item.children += number(row, 'Child Vaccinated');
      item.adolescents += number(row, 'Adolescent Vaccinated');
      map.set(key, item);
    });
    return [...map.values()].sort((a, b) => b.held - a.held);
  }, [filtered]);

  const exportCsv = () => {
    const headers = ['Date', 'UNIT', 'Health Facility Name', 'Vaccinator Name', 'Session Site Name', 'Session Planned', 'Session Held', 'PW Vaccinated', 'Infant Vaccinated', 'Child Vaccinated', 'Adolescent Vaccinated'];
    const csv = [headers, ...filtered.map(r => headers.map(h => text(r, h)))]
      .map(line => line.map(v => `"${v.replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `UWIN_Daily_Session_${activeDate || 'All_Dates'}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <div className="uwin-state">Loading daily session report…</div>;
  if (error) return <section className="uwin-state uwin-error"><h2>Daily session report unavailable</h2><p>{error}</p><button className="secondary-button" onClick={() => void load()}><RefreshCw size={16}/> Retry</button></section>;

  return <div className="uwin-dashboard">
    <div className="heading uwin-heading">
      <div><p className="eyebrow">UWIN DAILY MONITORING · AYODHYA</p><h2>Daily Session Site-wise Coverage</h2><p className="muted">Dataset: {DATASET_KEY} · {fmt(rows.length)} source records</p></div>
      <div className="uwin-actions"><button className="secondary-button" onClick={() => void load()}><RefreshCw size={16}/> Refresh</button><button className="secondary-button" onClick={exportCsv}><Download size={16}/> Export CSV</button></div>
    </div>

    <div className="uwin-filters">
      <label>Session Date<select value={date} onChange={e => setDate(e.target.value)}><option>Latest Date</option><option>All Dates</option>{dates.map(d => <option key={d} value={d}>{dateLabel(d)}</option>)}</select></label>
      <label>Unit<select value={unit} onChange={e => { setUnit(e.target.value); setFacility('All Facilities'); }}><option>All Units</option>{units.map(u => <option key={u}>{u}</option>)}</select></label>
      <label>Health Facility<select value={facility} onChange={e => setFacility(e.target.value)}><option>All Facilities</option>{facilities.map(f => <option key={f}>{f}</option>)}</select></label>
      <label>Session Status<select value={status} onChange={e => setStatus(e.target.value)}><option>All Status</option><option>Session Held</option><option>Not Held</option></select></label>
      <label className="uwin-search"><span>Search site / vaccinator</span><div><Search size={16}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search session site or vaccinator"/></div></label>
    </div>

    <div className="uwin-kpis">
      <Kpi label="Session sites / records" value={fmt(filtered.length)} note="Filtered report rows" icon={CalendarDays}/>
      <Kpi label="Sessions planned" value={fmt(planned)} note="Total planned sessions" icon={Activity}/>
      <Kpi label="Sessions held" value={fmt(held)} note={`${pct(held, planned)} of planned`} icon={Activity}/>
      <Kpi label="Sites with sessions not fully held" value={fmt(notHeld)} note="Planned exceeds held" icon={CalendarDays}/>
      <Kpi label="Pregnant women vaccinated" value={fmt(pw)} note="PW Vaccinated" icon={Users}/>
      <Kpi label="Infants vaccinated" value={fmt(infants)} note="Infant Vaccinated" icon={Baby}/>
      <Kpi label="Children vaccinated" value={fmt(children)} note="Child Vaccinated" icon={Syringe}/>
      <Kpi label="Adolescents vaccinated" value={fmt(adolescents)} note="Adolescent Vaccinated" icon={Users}/>
    </div>

    <div className="uwin-chart-grid">
      <section className="uwin-panel"><h2>Unit-wise session performance</h2><p className="muted">Planned versus held sessions</p><div className="uwin-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={unitSummary} margin={{ top: 20, right: 12, left: 8, bottom: 8 }}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="unit"/><YAxis/><Tooltip/><Legend/><Bar dataKey="planned" name="Planned" fill="#94a3b8"><LabelList dataKey="planned" position="top"/></Bar><Bar dataKey="held" name="Held" fill="#0f766e"><LabelList dataKey="held" position="top"/></Bar></BarChart></ResponsiveContainer></div></section>
      <section className="uwin-panel"><h2>Facility-wise session performance</h2><p className="muted">Facilities ranked by sessions held</p><div className="uwin-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={facilitySummary.slice(0, 20)} margin={{ top: 20, right: 12, left: 8, bottom: 65 }}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="facility" interval={0} angle={-35} textAnchor="end" height={75} tick={{ fontSize: 10 }}/><YAxis/><Tooltip/><Legend/><Bar dataKey="held" name="Held" fill="#2563eb"><LabelList dataKey="held" position="top"/></Bar></BarChart></ResponsiveContainer></div></section>
    </div>

    <section className="uwin-panel uwin-table-panel"><h2>Facility-wise daily report</h2><p className="muted">{fmt(facilitySummary.length)} facilities · sorted by sessions held</p><div className="uwin-table-wrap"><table className="uwin-table"><thead><tr><th>Unit</th><th>Health Facility</th><th>Planned</th><th>Held</th><th>Held %</th><th>PW</th><th>Infants</th><th>Children</th><th>Adolescents</th></tr></thead><tbody>{facilitySummary.map((r,i)=><tr key={`${r.unit}-${r.facility}-${i}`}><td>{r.unit}</td><td>{r.facility}</td><td>{fmt(r.planned)}</td><td>{fmt(r.held)}</td><td>{pct(r.held,r.planned)}</td><td>{fmt(r.pw)}</td><td>{fmt(r.infants)}</td><td>{fmt(r.children)}</td><td>{fmt(r.adolescents)}</td></tr>)}{!facilitySummary.length&&<tr><td colSpan={9}>No records match the selected filters.</td></tr>}</tbody></table></div></section>

    <section className="uwin-panel uwin-table-panel"><h2>Session site-wise detail</h2><p className="muted">{fmt(filtered.length)} report rows · includes vaccinator and session site</p><div className="uwin-table-wrap"><table className="uwin-table"><thead><tr><th>Date</th><th>Unit</th><th>Health Facility</th><th>Vaccinator</th><th>Session Site</th><th>Planned</th><th>Held</th><th>PW</th><th>Infants</th><th>Children</th><th>Adolescents</th></tr></thead><tbody>{filtered.map((r,i)=><tr key={`${text(r,'Date')}-${text(r,'UNIT')}-${text(r,'Session Site Name')}-${i}`}><td>{dateLabel(isoDate(text(r,'Date')))}</td><td>{text(r,'UNIT')}</td><td>{text(r,'Health Facility Name')}</td><td>{text(r,'Vaccinator Name')}</td><td>{text(r,'Session Site Name')}</td><td>{fmt(number(r,'Session Planned'))}</td><td>{fmt(number(r,'Session Held'))}</td><td>{fmt(number(r,'PW Vaccinated'))}</td><td>{fmt(number(r,'Infant Vaccinated'))}</td><td>{fmt(number(r,'Child Vaccinated'))}</td><td>{fmt(number(r,'Adolescent Vaccinated'))}</td></tr>)}{!filtered.length&&<tr><td colSpan={11}>No records match the selected filters.</td></tr>}</tbody></table></div></section>
  </div>;
}
