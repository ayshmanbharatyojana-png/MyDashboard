import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, Baby, CalendarDays, Download, RefreshCw, Search, Syringe, Users } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis, LabelList } from 'recharts';
import { API } from '../../auth/AuthProvider';
import type { User } from '../../auth/AuthProvider';

type DailyRow = Record<string, string | number | null | undefined>;
type Props = { user: User };

const DATASET_KEY = '12-Dec-2026_Session_Site_wise_Coverage_Report';
const REPORT_DATE = '12-Dec-2026';

const text = (row: DailyRow, key: string) => String(row[key] ?? '').trim();
const number = (row: DailyRow, key: string) => {
  const raw = text(row, key).replace(/,/g, '');
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
};
const total = (rows: DailyRow[], key: string) =>
  rows.reduce((sum, row) => sum + number(row, key), 0);
const fmt = (n: number) => Math.round(n).toLocaleString('en-IN');
const pct = (a: number, b: number) => b > 0 ? `${(a / b * 100).toFixed(1)}%` : '—';

// This source report has no Date or UNIT column.
// LGD Block Name is used as the administrative unit, with Sub District name as fallback.
const unitName = (row: DailyRow) =>
  text(row, 'LGD Block Name') || text(row, 'Sub District name') || 'Unassigned';

const vaccinationColumns = {
  pw: 'Number of Pregnant Women vaccinated',
  infants: 'Number of Infants (0-1 year) vaccinated',
  children: 'Number of Children (>1 year) vaccinated',
  adolescents: 'Number of Adolescents Vaccinated'
};

function Kpi({
  label, value, note, icon: Icon
}: {
  label: string; value: string; note: string; icon: any
}) {
  return (
    <article className="uwin-kpi">
      <div className="uwin-kpi-top"><span>{label}</span><Icon size={19} /></div>
      <strong>{value}</strong>
      <small>{note}</small>
    </article>
  );
}

export default function UwinDailySessionDashboard({ user }: Props) {
  const [rows, setRows] = useState<DailyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unit, setUnit] = useState('All Units');
  const [facility, setFacility] = useState('All Facilities');
  const [status, setStatus] = useState('All Status');
  const [recordType, setRecordType] = useState('All Types');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(
        `${API}/api/data/datasets/${encodeURIComponent(DATASET_KEY)}`,
        { credentials: 'include', cache: 'no-store' }
      );
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Unable to load the daily UWIN report.');
      if (!Array.isArray(payload.dataset?.rows)) {
        throw new Error('Daily session dataset returned no row list.');
      }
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
    }, 600000);
    return () => window.clearInterval(timer);
  }, [load]);

  const scopedRows = useMemo(() => rows.filter(row => {
    const rowUnit = unitName(row).toLowerCase();
    if (user.role === 'Block Admin' && user.block &&
        rowUnit !== user.block.trim().toLowerCase()) return false;
    if (user.role === 'Unit Admin' && user.unit &&
        rowUnit !== user.unit.trim().toLowerCase()) return false;
    return true;
  }), [rows, user]);

  const units = useMemo(
    () => [...new Set(scopedRows.map(unitName).filter(Boolean))].sort(),
    [scopedRows]
  );

  const facilities = useMemo(
    () => [...new Set(scopedRows
      .filter(r => unit === 'All Units' || unitName(r) === unit)
      .map(r => text(r, 'Health Facility Name')).filter(Boolean))].sort(),
    [scopedRows, unit]
  );

  const filtered = useMemo(() => scopedRows.filter(row => {
    const rowType = text(row, 'Type');
    const haystack = [
      unitName(row),
      text(row, 'Sub District name'),
      text(row, 'Health Facility Name'),
      text(row, 'Sub Center Name'),
      text(row, 'Session Site Name')
    ].join(' ').toLowerCase();

    return (unit === 'All Units' || unitName(row) === unit) &&
      (facility === 'All Facilities' || text(row, 'Health Facility Name') === facility) &&
      (recordType === 'All Types' || rowType === recordType) &&
      (status === 'All Status' ||
        (status === 'Session Held' && number(row, 'Session Held') > 0) ||
        (status === 'Not Held' && number(row, 'Session Planned') > number(row, 'Session Held'))) &&
      (!search || haystack.includes(search.toLowerCase()));
  }), [scopedRows, unit, facility, recordType, status, search]);

  const planned = total(filtered, 'Session Planned');
  const held = total(filtered, 'Session Held');
  const notFullyHeld = filtered.filter(
    r => number(r, 'Session Planned') > number(r, 'Session Held')
  ).length;

  const pw = total(filtered, vaccinationColumns.pw);
  const infants = total(filtered, vaccinationColumns.infants);
  const children = total(filtered, vaccinationColumns.children);
  const adolescents = total(filtered, vaccinationColumns.adolescents);

  const facilitySummary = useMemo(() => {
    const map = new Map<string, {
      unit: string; facility: string; planned: number; held: number;
      pw: number; infants: number; children: number; adolescents: number;
      beneficiaries: number; beneficiariesPerSession: number;
    }>();

    filtered.forEach(row => {
      const name = text(row, 'Health Facility Name') || 'Unspecified facility';
      const key = `${unitName(row)}|${name}`;
      const item = map.get(key) || {
        unit: unitName(row), facility: name, planned: 0, held: 0,
        pw: 0, infants: 0, children: 0, adolescents: 0,
        beneficiaries: 0, beneficiariesPerSession: 0
      };

      item.planned += number(row, 'Session Planned');
      item.held += number(row, 'Session Held');

      // Count Session Site records where each vaccination category is zero.
      // Delivery Point records are excluded from these four zero-site counts.
      if (text(row, 'Type') === 'Session Site') {
        if (number(row, vaccinationColumns.pw) === 0) item.pw++;
        if (number(row, vaccinationColumns.infants) === 0) item.infants++;
        if (number(row, vaccinationColumns.children) === 0) item.children++;
        if (number(row, vaccinationColumns.adolescents) === 0) item.adolescents++;
      }

      // Retain the actual vaccination totals for the beneficiaries/session calculation.
      item.beneficiaries += number(row, vaccinationColumns.pw) +
        number(row, vaccinationColumns.infants) +
        number(row, vaccinationColumns.children) +
        number(row, vaccinationColumns.adolescents);

      map.set(key, item);
    });

    return [...map.values()].map(item => ({
      ...item,
      beneficiariesPerSession: item.held > 0 ? item.beneficiaries / item.held : 0,
      zeroSiteTotal: item.pw + item.infants + item.children + item.adolescents
    })).sort((a, b) => b.beneficiariesPerSession - a.beneficiariesPerSession);
  }, [filtered]);

  const exportCsv = () => {
    const headers = [
      'State name', 'District name', 'Sub District name', 'LGD Block Name',
      'Health Facility Name', 'Sub Center Name', 'Session Site Name', 'Type',
      'Session Planned', 'Session Held',
      vaccinationColumns.pw, vaccinationColumns.infants,
      vaccinationColumns.children, vaccinationColumns.adolescents
    ];
    const csv = [
      headers,
      ...filtered.map(row => headers.map(h => text(row, h)))
    ].map(line =>
      line.map(v => `"${v.replace(/"/g, '""')}"`).join(',')
    ).join('\r\n');

    const url = URL.createObjectURL(
      new Blob([csv], { type: 'text/csv;charset=utf-8' })
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = `UWIN_Daily_Session_${REPORT_DATE}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <div className="uwin-state">Loading daily session report…</div>;

  if (error) {
    return (
      <section className="uwin-state uwin-error">
        <h2>Daily session report unavailable</h2>
        <p>{error}</p>
        <button className="secondary-button" onClick={() => void load()}>
          <RefreshCw size={16} /> Retry
        </button>
      </section>
    );
  }

  return (
    <div className="uwin-dashboard">
      <div className="heading uwin-heading">
        <div>
          <p className="eyebrow">UWIN DAILY MONITORING · AYODHYA</p>
          <h2>Daily Session Site-wise Coverage</h2>
          <p className="muted">
            Report date: {REPORT_DATE} · {fmt(rows.length)} source records
            · 329 Session Sites · 5 Delivery Points
          </p>
        </div>
        <div className="uwin-actions">
          <button className="secondary-button" onClick={() => void load()}>
            <RefreshCw size={16} /> Refresh
          </button>
          <button className="secondary-button" onClick={exportCsv}>
            <Download size={16} /> Export CSV
          </button>
        </div>
      </div>

      <div className="uwin-filters">
        <label>
          Unit
          <select value={unit} onChange={e => {
            setUnit(e.target.value);
            setFacility('All Facilities');
          }}>
            <option>All Units</option>
            {units.map(u => <option key={u}>{u}</option>)}
          </select>
        </label>

        <label>
          Health Facility
          <select value={facility} onChange={e => setFacility(e.target.value)}>
            <option>All Facilities</option>
            {facilities.map(f => <option key={f}>{f}</option>)}
          </select>
        </label>

        <label>
          Record Type
          <select value={recordType} onChange={e => setRecordType(e.target.value)}>
            <option>All Types</option>
            <option>Session Site</option>
            <option>Delivery Point</option>
          </select>
        </label>

        <label>
          Session Status
          <select value={status} onChange={e => setStatus(e.target.value)}>
            <option>All Status</option>
            <option>Session Held</option>
            <option>Not Held</option>
          </select>
        </label>

        <label className="uwin-search">
          <span>Search facility / sub centre / site</span>
          <div>
            <Search size={16} />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search report"
            />
          </div>
        </label>
      </div>

      <div className="uwin-kpis">
<Kpi label="Sessions planned" value={fmt(planned)}
          note="Total planned sessions" icon={Activity} />
        <Kpi label="Sessions held" value={fmt(held)}
          note={`${pct(held, planned)} of planned`} icon={Activity} />
        <Kpi label="Sites not held" value={fmt(notFullyHeld)}
          note="Planned exceeds held" icon={CalendarDays} />
        <Kpi label="Pregnant women vaccinated" value={fmt(pw)}
          note="Number of Pregnant Women vaccinated" icon={Users} />
        <Kpi label="Infants vaccinated" value={fmt(infants)}
          note="Infants aged 0–1 year" icon={Baby} />
        <Kpi label="Children vaccinated" value={fmt(children)}
          note="Children older than 1 year" icon={Syringe} />
        <Kpi label="Adolescents vaccinated" value={fmt(adolescents)}
          note="Number of Adolescents Vaccinated" icon={Users} />
      </div>

      <div className="uwin-chart-grid">
        <section className="uwin-panel uwin-wide">
          <h2>Health Facility-wise session performance</h2>
          <p className="muted">
            Session Held + Session Not Held, with Total Beneficiaries per Session shown separately
          </p>
          <div
            className="uwin-chart"
            style={{ height: `${Math.max(360, facilitySummary.length * 46)}px` }}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={facilitySummary.map(item => ({
                  facility: item.facility,
                  held: item.held,
                  notHeld: Math.max(0, item.planned - item.held),
                  beneficiariesPerSession: Number(item.beneficiariesPerSession.toFixed(1))
                }))}
                layout="vertical"
                barSize={16}
                barGap={2}
                barCategoryGap="8%"
                margin={{ top: 12, right: 42, left: 18, bottom: 12 }}
              >
                <XAxis
                      type="number"
                      axisLine={{ stroke: '#ffffff' }}
                      tickLine={{ stroke: '#ffffff' }}
                      tick={{ fill: '#64748b' }}
                />
                
                <YAxis
                      type="category"
                      dataKey="facility"
                      interval={0}
                      orientation="left"
                      axisLine={{ stroke: '#ffffff' }}
                      tickLine={{ stroke: '#ffffff' }}
                      tick={{
                         fill: '#64748b',
                         fontSize: 12
                      }}
                      width={195}
                      tickMargin={8}
                />

                
                <Tooltip
                  formatter={(value: number, name: string) => [
                    name === 'Total Beneficiaries / Session'
                      ? Number(value).toFixed(1)
                      : fmt(Number(value)),
                    name
                  ]}
                />
                <Legend />
                <Bar
                  dataKey="held"
                  name="Session Held"
                  stackId="sessions"
                  fill="#0f766e"
                  radius={[8, 8, 8, 8]}
                >
                  <LabelList
                    dataKey="held"
                    position="center"
                    fontSize={10}
                    fill="#ffffff"
                    formatter={(value: string) => Number(value) === 0 ? '' : fmt(Number(value))
                    }
                  />
                </Bar>
                <Bar
                  dataKey="notHeld"
                  name="Session Not Held"
                  stackId="sessions"
                  fill="#f59e0b"
                  radius={[8, 8, 8, 8]}
                >
                  <LabelList
                    dataKey="notHeld"
                    position="center"
                    fontSize={10}
                    fill="#ffffff"
                    formatter={(value: string) => Number(value) === 0 ? '' : fmt(Number(value))
                    }
                  />
                </Bar>
                <Bar
                  dataKey="beneficiariesPerSession"
                  name="Total Beneficiaries / Session"
                  fill="#2563eb"
                  radius={[8, 8, 8, 8]}
                >
                  <LabelList
                    dataKey="beneficiariesPerSession"
                    position="right"
                    fontSize={10}
                    fill="#2563eb"
                    formatter={(value: number) =>
                      Number(value) === 0 ? '' : Number(value).toFixed(1)
                    }
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="uwin-panel uwin-wide">
          <h2>Facility-wise Zero Vaccination Analysis</h2>
          <p className="muted">
            Number of Session Sites with zero vaccination in each category · stacked by facility
          </p>
          <div
            className="uwin-chart"
            style={{ height: `${Math.max(360, facilitySummary.length * 46)}px` }}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={[...facilitySummary]
                  .sort((a, b) => b.zeroSiteTotal - a.zeroSiteTotal)
                  .map(item => ({
                    facility: item.facility,
                    pwZero: item.pw,
                    infantsZero: item.infants,
                    childrenZero: item.children,
                    adolescentsZero: item.adolescents
                  }))}
                layout="vertical"
                barSize={16}
                barGap={2}
                barCategoryGap="8%"
                margin={{ top: 12, right: 38, left: 18, bottom: 12 }}
              >
                <XAxis
                  type="number"
                  allowDecimals={false}
                  axisLine={{ stroke: '#ffffff' }}
                  tickLine={{ stroke: '#ffffff' }}
                  tick={{ fill: '#64748b' }}
                />
                <YAxis
                  type="category"
                  dataKey="facility"
                  interval={0}
                  axisLine={{ stroke: '#ffffff' }}
                  tickLine={{ stroke: '#ffffff' }}
                  tick={{ fill: '#64748b', fontSize: 12 }}
                  width={195}
                  tickMargin={8}
                />
                <Tooltip
                  formatter={(value: number, name: string) => [fmt(Number(value)), name]}
                />
                <Legend />
                <Bar dataKey="pwZero" name="PW Zero Sites" stackId="zeroSites" fill="#0f766e">
                  <LabelList dataKey="pwZero" position="center" fontSize={10} fill="#ffffff"
                    formatter={(value: number) => Number(value) === 0 ? '' : fmt(Number(value))} />
                </Bar>
                <Bar dataKey="infantsZero" name="Infants Zero Sites" stackId="zeroSites" fill="#2563eb">
                  <LabelList dataKey="infantsZero" position="center" fontSize={10} fill="#ffffff"
                    formatter={(value: number) => Number(value) === 0 ? '' : fmt(Number(value))} />
                </Bar>
                <Bar dataKey="childrenZero" name="Children Zero Sites" stackId="zeroSites" fill="#d97706">
                  <LabelList dataKey="childrenZero" position="center" fontSize={10} fill="#ffffff"
                    formatter={(value: number) => Number(value) === 0 ? '' : fmt(Number(value))} />
                </Bar>
                <Bar dataKey="adolescentsZero" name="Adolescents Zero Sites" stackId="zeroSites" fill="#9333ea">
                  <LabelList dataKey="adolescentsZero" position="center" fontSize={10} fill="#ffffff"
                    formatter={(value: number) => Number(value) === 0 ? '' : fmt(Number(value))} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <section className="uwin-panel uwin-table-panel">
        <h2>Facility-wise daily report</h2>
        <p className="muted">{fmt(facilitySummary.length)} facilities · sorted by total beneficiaries per session (highest first)</p>
        <div className="uwin-table-wrap">
          <table className="uwin-table">
            <thead>
              <tr>
                <th>Health Facility</th><th>Planned</th>
                <th>Held</th><th>Total Beneficiary / Session</th>
                <th>PW Zero Sites</th><th>Infants Zero Sites</th>
                <th>Children Zero Sites</th><th>Adolescents Zero Sites</th>
              </tr>
            </thead>
            <tbody>
              {facilitySummary.map((r, i) => (
                <tr key={`${r.facility}-${i}`}>
                  <td>{r.facility}</td>
                  <td>{fmt(r.planned)}</td><td>{fmt(r.held)}</td>
                  <td>{r.beneficiariesPerSession.toFixed(1)}</td>
                  <td>{fmt(r.pw)}</td><td>{fmt(r.infants)}</td><td>{fmt(r.children)}</td>
                  <td>{fmt(r.adolescents)}</td>
                </tr>
              ))}
              {!facilitySummary.length && (
                <tr><td colSpan={8}>No records match the selected filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      

      <section className="uwin-panel uwin-table-panel">
        <h2>Sessions Not Held</h2>
        <p className="muted">
          {fmt(filtered.filter(r => number(r, 'Session Planned') > number(r, 'Session Held')).length)}
          {' '}session sites where planned sessions exceed held sessions
        </p>
        <div className="uwin-table-wrap">
          <table className="uwin-table">
            <thead><tr>
              <th>Unit</th><th>Health Facility</th><th>Sub Centre</th>
              <th>Session Site</th><th>Type</th><th>Planned</th>
              <th>Held</th><th>Not Held</th>
            </tr></thead>
            <tbody>
              {filtered
                .filter(r => number(r, 'Session Planned') > number(r, 'Session Held'))
                .sort((a, b) =>
                  (number(b, 'Session Planned') - number(b, 'Session Held')) -
                  (number(a, 'Session Planned') - number(a, 'Session Held'))
                )
                .map((r, i) => (
                  <tr key={`not-held-${unitName(r)}-${text(r, 'Session Site Name')}-${i}`}>
                    <td>{unitName(r)}</td><td>{text(r, 'Health Facility Name')}</td>
                    <td>{text(r, 'Sub Center Name')}</td><td>{text(r, 'Session Site Name')}</td>
                    <td>{text(r, 'Type')}</td><td>{fmt(number(r, 'Session Planned'))}</td>
                    <td>{fmt(number(r, 'Session Held'))}</td>
                    <td>{fmt(number(r, 'Session Planned') - number(r, 'Session Held'))}</td>
                  </tr>
                ))}
              {!filtered.some(r => number(r, 'Session Planned') > number(r, 'Session Held')) && (
                <tr><td colSpan={8}>All planned sessions have been held for the selected filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

    </div>
  );
}
