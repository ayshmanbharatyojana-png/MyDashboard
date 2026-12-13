
import { useEffect, useMemo, useState } from 'react';
import {
  Activity, Baby, CalendarDays, Download, RefreshCw,
  Search, Syringe, Users, Printer
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer,
  Tooltip, XAxis, YAxis, Line, LineChart
} from 'recharts';
import * as XLSX from 'xlsx';
import { API } from '../../auth/AuthProvider';
import type { User } from '../../auth/AuthProvider';
import UwinDailySessionDashboard from './UwinDailySessionDashboard';

type Row = Record<string, string | number | null | undefined>;

type DatasetResponse = {
  dataset?: {
    datasetKey: string;
    rowCount: number;
    headers: string[];
    rows: Row[];
  };
  error?: string;
};

const n = (value: unknown) => {
  if (value === null || value === undefined || String(value).trim() === '') return 0;
  const parsed = Number(String(value).replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
};

const fmt = (value: number) =>
  Math.round(value).toLocaleString('en-IN');

const pct = (a: number, b: number) =>
  b > 0 ? `${(a / b * 100).toFixed(1)}%` : '—';

const monthSort = (value: string) => {
  const match = value.match(/^([A-Za-z]{3})[- /](\d{2,4})$/);
  if (!match) return value;

  const months = [
    'jan', 'feb', 'mar', 'apr', 'may', 'jun',
    'jul', 'aug', 'sep', 'oct', 'nov', 'dec'
  ];

  const m = months.indexOf(match[1].toLowerCase());
  const y = Number(match[2]) +
    (String(match[2]).length === 2 ? 2000 : 0);

  return `${y}-${String(m + 1).padStart(2, '0')}`;
};

const sum = (rows: Row[], key: string) =>
  rows.reduce((total, row) => total + n(row[key]), 0);

function Kpi({
  label,
  value,
  note,
  icon: Icon
}: {
  label: string;
  value: string;
  note: string;
  icon: any;
}) {
  return (
    <article className="uwin-kpi">
      <div className="uwin-kpi-top">
        <span>{label}</span>
        <Icon size={19} />
      </div>
      <strong>{value}</strong>
      <small>{note}</small>
    </article>
  );
}

function UwinViewTabs({
  active,
  onChange
}: {
  active: 'coverage' | 'daily';
  onChange: (view: 'coverage' | 'daily') => void;
}) {
  const tabStyle = (selected: boolean): React.CSSProperties => ({
    padding: '10px 18px',
    borderRadius: '8px',
    border: selected ? '1px solid #10243b' : '1px solid #cbd5e1',
    background: selected ? '#10243b' : '#fff',
    color: selected ? '#fff' : '#10243b',
    fontWeight: 600,
    cursor: 'pointer'
  });

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '10px',
        marginBottom: '18px',
        borderBottom: '1px solid #dbe3ec',
        paddingBottom: '12px'
      }}
    >
      <button
        type="button"
        onClick={() => onChange('coverage')}
        style={tabStyle(active === 'coverage')}
      >
        Monthly Coverage
      </button>

      <button
        type="button"
        onClick={() => onChange('daily')}
        style={tabStyle(active === 'daily')}
      >
        Daily Session Monitoring
      </button>
    </div>
  );
}

export function UwinDashboard({ user }: { user: User }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [month, setMonth] = useState('All Months');
  const [unit, setUnit] = useState('All Units');
  const [facility, setFacility] = useState('All Facilities');
  const [search, setSearch] = useState('');

  const [uwinView, setUwinView] =
    useState<'coverage' | 'daily'>('coverage');

  async function loadData() {
    setLoading(true);
    setError('');

    try {
      const response = await fetch(
        `${API}/api/data/datasets/UWIN_Ayodhya`,
        {
          credentials: 'include',
          cache: 'no-store'
        }
      );

      const data = await response.json() as DatasetResponse;

      if (!response.ok) {
        throw new Error(data.error || 'Unable to load UWIN_Ayodhya.');
      }

      if (!data.dataset?.rows) {
        throw new Error('The UWIN_Ayodhya dataset returned no rows.');
      }

      setRows(data.dataset.rows);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Unable to load UWIN data.'
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  const scopedRows = useMemo(
    () =>
      rows.filter(row => {
        if (
          user.role === 'Block Admin' &&
          user.block &&
          String(row.Unit).trim().toLowerCase() !==
            user.block.trim().toLowerCase()
        ) {
          return false;
        }

        if (
          user.role === 'Unit Admin' &&
          user.unit &&
          String(row.Unit).trim().toLowerCase() !==
            user.unit.trim().toLowerCase()
        ) {
          return false;
        }

        return true;
      }),
    [rows, user]
  );

  const months = useMemo(
    () =>
      [...new Set(
        scopedRows
          .map(r => String(r.Month || '').trim())
          .filter(Boolean)
      )].sort((a, b) =>
        monthSort(a).localeCompare(monthSort(b))
      ),
    [scopedRows]
  );

  const units = useMemo(
    () =>
      [...new Set(
        scopedRows
          .map(r => String(r.Unit || '').trim())
          .filter(Boolean)
      )].sort(),
    [scopedRows]
  );

  const facilities = useMemo(
    () =>
      [...new Set(
        scopedRows
          .filter(
            r => unit === 'All Units' || String(r.Unit) === unit
          )
          .map(r => String(r['Health Facility Name'] || '').trim())
          .filter(Boolean)
      )].sort(),
    [scopedRows, unit]
  );

  const filtered = useMemo(
    () =>
      scopedRows.filter(row =>
        (month === 'All Months' || String(row.Month) === month) &&
        (unit === 'All Units' || String(row.Unit) === unit) &&
        (
          facility === 'All Facilities' ||
          String(row['Health Facility Name']) === facility
        ) &&
        (
          !search ||
          `${row['Sub Center Name'] || ''} ${row['Health Facility Name'] || ''}`
            .toLowerCase()
            .includes(search.toLowerCase())
        )
      ),
    [scopedRows, month, unit, facility, search]
  );

  const metrics = useMemo(() => {
    const planned = sum(filtered, 'Session Planned');
    const held = sum(filtered, 'Session Held');

    const pregnantTarget = sum(
      filtered,
      'Number of Pregnant Women Target'
    );
    const pregnant = sum(
      filtered,
      'Number of Pregnant Women vaccinated'
    );

    const infantTarget = sum(
      filtered,
      'Number of Infants (0-1 year) Target'
    );
    const infants = sum(
      filtered,
      'Number of Infants (0-1 year) vaccinated'
    );

    const childTarget = sum(
      filtered,
      'Number of Children (>1 year) Target'
    );
    const children = sum(
      filtered,
      'Number of Children (>1 year) vaccinated'
    );

    const adolescentTarget = sum(
      filtered,
      'Number of Adolescents Target'
    );
    const adolescents = sum(
      filtered,
      'Number of Adolescents Vaccinated'
    );

    return {
      planned,
      held,
      pregnantTarget,
      pregnant,
      infantTarget,
      infants,
      childTarget,
      children,
      adolescentTarget,
      adolescents
    };
  }, [filtered]);

  const trend = useMemo(
    () =>
      months
        .map(m => {
          const group = filtered.filter(
            r => String(r.Month) === m
          );

          return {
            month: m,
            planned: sum(group, 'Session Planned'),
            held: sum(group, 'Session Held')
          };
        })
        .filter(x => x.planned || x.held),
    [months, filtered]
  );

  const vaccineColumns = [
    'Children vaccinated with BCG',
    'Children vaccinated with Hep B',
    'Children vaccinated with OPV-0',
    'Children vaccinated with OPV-1',
    'Children vaccinated with RVV-1',
    'Children vaccinated with fIPV-1',
    'Children vaccinated with PCV-1',
    'Children vaccinated with Penta-1',
    'Children vaccinated with OPV-2',
    'Children vaccinated with RVV-2',
    'Children vaccinated with Penta-2',
    'Children vaccinated with OPV-3',
    'Children vaccinated with RVV-3',
    'Children vaccinated with fIPV-2',
    'Children vaccinated with PCV-2',
    'Children vaccinated with Penta-3',
    'Children vaccinated with MR-1',
    'Children vaccinated with fIPV-3',
    'Children vaccinated with PCV-Booster',
    'Children vaccinated with JE-1',
    'Children vaccinated with DPT-1',
    'Children vaccinated with DPT-2',
    'Children vaccinated with DPT-3',
    'Children vaccinated with OPV-Booster',
    'Children vaccinated with MR-2',
    'Children vaccinated with DPT Booster-1',
    'Children vaccinated with JE-2',
    'Children vaccinated with DPT Booster-2'
  ];

  const vaccineData = useMemo(
    () =>
      vaccineColumns
        .map(key => ({
          dose: key.replace('Children vaccinated with ', ''),
          doses: sum(filtered, key)
        }))
        .sort((a, b) => b.doses - a.doses),
    [filtered]
  );

  const unitData = useMemo(
    () =>
      units
        .map(name => {
          const group = filtered.filter(
            r => String(r.Unit) === name
          );

          return {
            unit: name,
            planned: sum(group, 'Session Planned'),
            held: sum(group, 'Session Held')
          };
        })
        .filter(x => x.planned || x.held)
        .sort((a, b) => b.held - a.held),
    [units, filtered]
  );

  const subCentreRows = useMemo(() => {
    const map = new Map<
      string,
      {
        unit: string;
        facility: string;
        subCentre: string;
        population: number;
        planned: number;
        held: number;
        pregnant: number;
        infants: number;
        children: number;
        adolescents: number;
      }
    >();

    filtered.forEach(row => {
      const key =
        `${row.Month}|${row.Unit}|${row['Health Facility Name']}|${row['Sub Center Name']}`;

      const current = map.get(key) || {
        unit: String(row.Unit || ''),
        facility: String(row['Health Facility Name'] || ''),
        subCentre: String(row['Sub Center Name'] || ''),
        population: 0,
        planned: 0,
        held: 0,
        pregnant: 0,
        infants: 0,
        children: 0,
        adolescents: 0
      };

      current.population += n(row.Population);
      current.planned += n(row['Session Planned']);
      current.held += n(row['Session Held']);

      current.pregnant += n(
        row['Number of Pregnant Women vaccinated']
      );
      current.infants += n(
        row['Number of Infants (0-1 year) vaccinated']
      );
      current.children += n(
        row['Number of Children (>1 year) vaccinated']
      );
      current.adolescents += n(
        row['Number of Adolescents Vaccinated']
      );

      map.set(key, current);
    });

    return [...map.values()].sort(
      (a, b) =>
        a.unit.localeCompare(b.unit) ||
        a.facility.localeCompare(b.facility) ||
        a.subCentre.localeCompare(b.subCentre)
    );
  }, [filtered]);

  function exportExcel() {
    const book = XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.json_to_sheet(filtered),
      'UWIN Data'
    );

    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.json_to_sheet(subCentreRows),
      'Sub Centre Summary'
    );

    XLSX.writeFile(book, 'UWIN_Ayodhya_Report.xlsx');
  }

  // DAILY SESSION MONITORING VIEW
  if (uwinView === 'daily') {
    return (
      <div className="uwin-dashboard">
        <UwinViewTabs
          active={uwinView}
          onChange={setUwinView}
        />

        <UwinDailySessionDashboard user={user} />
      </div>
    );
  }

  // MONTHLY DATA LOADING
  if (loading) {
    return (
      <div className="uwin-state">
        Loading UWIN_Ayodhya data…
      </div>
    );
  }

  if (error) {
    return (
      <section className="uwin-state uwin-error">
        <h2>Unable to load UWIN dashboard</h2>
        <p>{error}</p>
        <button
          className="secondary-button"
          onClick={() => void loadData()}
        >
          <RefreshCw size={16} /> Retry
        </button>
      </section>
    );
  }

  // MONTHLY COVERAGE VIEW
  return (
    <div className="uwin-dashboard">

      <UwinViewTabs
        active={uwinView}
        onChange={setUwinView}
      />

      <div className="heading uwin-heading">
        <div>
          <p className="eyebrow">
            IMMUNIZATION MONITORING · AYODHYA
          </p>
          <h1>UWIN Dashboard</h1>
          <p className="muted">
            Live data from UWIN_Ayodhya · {fmt(rows.length)} records
          </p>
        </div>

        <div className="uwin-actions">
          <button
            className="secondary-button"
            onClick={() => void loadData()}
          >
            <RefreshCw size={16} /> Refresh
          </button>

          <button
            className="secondary-button"
            onClick={exportExcel}
          >
            <Download size={16} /> Excel
          </button>

          <button
            className="secondary-button"
            onClick={() => window.print()}
          >
            <Printer size={16} /> Print / PDF
          </button>
        </div>
      </div>

      <div className="uwin-filters">
        <label>
          Month
          <select
            value={month}
            onChange={e => setMonth(e.target.value)}
          >
            <option>All Months</option>
            {months.map(m => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>

        <label>
          Unit
          <select
            value={unit}
            onChange={e => {
              setUnit(e.target.value);
              setFacility('All Facilities');
            }}
          >
            <option>All Units</option>
            {units.map(u => (
              <option key={u}>{u}</option>
            ))}
          </select>
        </label>

        <label>
          Health Facility
          <select
            value={facility}
            onChange={e => setFacility(e.target.value)}
          >
            <option>All Facilities</option>
            {facilities.map(f => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>

        <label className="uwin-search">
          <span>Search Sub Centre</span>
          <div>
            <Search size={16} />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search facility or sub centre"
            />
          </div>
        </label>
      </div>

      <div className="uwin-kpis">
        <Kpi
          label="Records in view"
          value={fmt(filtered.length)}
          note="Month / Unit / Facility rows"
          icon={CalendarDays}
        />

        <Kpi
          label="Population"
          value={fmt(sum(filtered, 'Population'))}
          note="Sum of reported population"
          icon={Users}
        />

        <Kpi
          label="Sessions held"
          value={fmt(metrics.held)}
          note={`${pct(metrics.held, metrics.planned)} of planned sessions`}
          icon={Activity}
        />

        <Kpi
          label="Sessions planned"
          value={fmt(metrics.planned)}
          note={`${fmt(Math.max(0, metrics.planned - metrics.held))} not yet held`}
          icon={CalendarDays}
        />

        <Kpi
          label="Pregnant women vaccinated"
          value={fmt(metrics.pregnant)}
          note={`Target ${fmt(metrics.pregnantTarget)} · ${pct(metrics.pregnant, metrics.pregnantTarget)}`}
          icon={Users}
        />

        <Kpi
          label="Infants vaccinated"
          value={fmt(metrics.infants)}
          note={`Target ${fmt(metrics.infantTarget)} · ${pct(metrics.infants, metrics.infantTarget)}`}
          icon={Baby}
        />

        <Kpi
          label="Children vaccinated"
          value={fmt(metrics.children)}
          note={`Target ${fmt(metrics.childTarget)} · ${pct(metrics.children, metrics.childTarget)}`}
          icon={Syringe}
        />

        <Kpi
          label="Adolescents vaccinated"
          value={fmt(metrics.adolescents)}
          note={`Target ${fmt(metrics.adolescentTarget)} · ${pct(metrics.adolescents, metrics.adolescentTarget)}`}
          icon={Users}
        />
      </div>

      <div className="uwin-chart-grid">

        <section className="uwin-panel">
          <h2>Month-wise session performance</h2>
          <p className="muted">Planned versus held sessions</p>

          <div className="uwin-chart">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trend}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="month" />
                <YAxis />
                <Tooltip formatter={(v: number) => fmt(v)} />
                <Legend />

                <Line
                  type="monotone"
                  dataKey="planned"
                  name="Planned"
                  stroke="#64748b"
                  strokeWidth={2}
                />

                <Line
                  type="monotone"
                  dataKey="held"
                  name="Held"
                  stroke="#0f766e"
                  strokeWidth={2}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="uwin-panel">
          <h2>Unit-wise session performance</h2>
          <p className="muted">
            Sessions held by administrative unit
          </p>

          <div className="uwin-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={unitData}
                margin={{ left: 4, right: 12 }}
              >
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis
                  dataKey="unit"
                  interval={0}
                  angle={-25}
                  textAnchor="end"
                  height={65}
                />
                <YAxis />
                <Tooltip formatter={(v: number) => fmt(v)} />
                <Legend />

                <Bar
                  dataKey="planned"
                  name="Planned"
                  fill="#94a3b8"
                  radius={[4, 4, 0, 0]}
                />

                <Bar
                  dataKey="held"
                  name="Held"
                  fill="#0f766e"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="uwin-panel uwin-wide">
          <h2>Vaccine dose-wise achievement</h2>
          <p className="muted">
            Total reported doses for the selected filters
          </p>

          <div className="uwin-chart uwin-vaccine-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={vaccineData}
                layout="vertical"
                margin={{ left: 18, right: 25 }}
              >
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis type="number" />
                <YAxis
                  type="category"
                  dataKey="dose"
                  width={115}
                  tick={{ fontSize: 11 }}
                />
                <Tooltip formatter={(v: number) => fmt(v)} />

                <Bar
                  dataKey="doses"
                  name="Doses"
                  fill="#2563eb"
                  radius={[0, 4, 4, 0]}
                  label={{
                    position: 'right',
                    formatter: (v: number) => fmt(v),
                    fontSize: 10
                  }}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

      </div>

      <section className="uwin-panel uwin-table-panel">
        <div className="uwin-table-title">
          <div>
            <h2>Unit-wise / Sub Centre-wise report</h2>
            <p className="muted">
              {fmt(subCentreRows.length)} grouped records in current view
            </p>
          </div>

          <span className="muted">
            Export includes raw data and summary
          </span>
        </div>

        <div className="uwin-table-wrap">
          <table className="uwin-table">
            <thead>
              <tr>
                <th>Unit</th>
                <th>Health Facility</th>
                <th>Sub Centre</th>
                <th>Population</th>
                <th>Sessions Planned</th>
                <th>Sessions Held</th>
                <th>Held %</th>
                <th>Pregnant Women</th>
                <th>Infants</th>
                <th>Children</th>
                <th>Adolescents</th>
              </tr>
            </thead>

            <tbody>
              {subCentreRows.map((r, i) => (
                <tr
                  key={`${r.unit}-${r.facility}-${r.subCentre}-${i}`}
                >
                  <td>{r.unit}</td>
                  <td>{r.facility}</td>
                  <td>{r.subCentre}</td>
                  <td>{fmt(r.population)}</td>
                  <td>{fmt(r.planned)}</td>
                  <td>{fmt(r.held)}</td>
                  <td>{pct(r.held, r.planned)}</td>
                  <td>{fmt(r.pregnant)}</td>
                  <td>{fmt(r.infants)}</td>
                  <td>{fmt(r.children)}</td>
                  <td>{fmt(r.adolescents)}</td>
                </tr>
              ))}

              {!subCentreRows.length && (
                <tr>
                  <td colSpan={11}>
                    No records match the selected filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

    </div>
  );
}
