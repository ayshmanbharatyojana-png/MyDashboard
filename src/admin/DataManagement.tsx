import './data-management.css';
import { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { API } from '../auth/AuthProvider';
import {
  Upload, Database, History, RefreshCw,
  FileSpreadsheet, CheckCircle, AlertCircle, Pencil, Trash2
} from 'lucide-react';

type ImportMode = 'replace' | 'append';

type Dataset = {
  dataset_key: string;
  filename: string;
  row_count: number;
  created_at: string;
};

type ImportRecord = {
  id: string;
  dataset_key: string;
  filename: string;
  source: string;
  import_mode: string;
  row_count: number;
  created_at: string;
  is_current: number;
};

export function DataManagement() {
  const [file, setFile] = useState<File | null>(null);
  const [datasetKey, setDatasetKey] = useState('');
  const [mode, setMode] = useState<ImportMode>('replace');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [history, setHistory] = useState<ImportRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [renamingKey, setRenamingKey] = useState('');
  const [newDatasetKey, setNewDatasetKey] = useState('');

  async function loadData() {
    setLoading(true);
    setError('');

    try {
      const [datasetResponse, historyResponse] = await Promise.all([
        fetch(`${API}/api/data/datasets`, {
          credentials: 'include'
        }),
        fetch(`${API}/api/data/imports`, {
          credentials: 'include'
        })
      ]);

      if (!datasetResponse.ok || !historyResponse.ok) {
        throw new Error('Unable to load data. Please sign in again.');
      }

      const datasetData = await datasetResponse.json();
      const historyData = await historyResponse.json();

      setDatasets(datasetData.datasets || []);
      setHistory(historyData.imports || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load data');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  async function readFile(selected: File | null) {
    setFile(selected);
    setHeaders([]);
    setRows([]);
    setMessage('');
    setError('');

    if (!selected) return;

    try {
      const buffer = await selected.arrayBuffer();

      const workbook = XLSX.read(buffer, {
        type: 'array',
        cellDates: false
      });

      const sheetName = workbook.SheetNames[0];

      if (!sheetName) {
        throw new Error('The file contains no worksheets.');
      }

      const sheet = workbook.Sheets[sheetName];

      const matrix = XLSX.utils.sheet_to_json(
        sheet,
        {
          header: 1,
          defval: '',
          raw: false
        }
      ) as unknown[][];

      if (matrix.length < 2) {
        throw new Error('The file must contain a header and at least one data row.');
      }

      const columnNames = matrix[0].map(
        value => String(value ?? '').trim()
      );

      if (
        columnNames.length === 0 ||
        columnNames.some(value => !value)
      ) {
        throw new Error('Every column must have a heading.');
      }

      if (new Set(columnNames).size !== columnNames.length) {
        throw new Error('Duplicate column headings are not allowed.');
      }

      const dataRows = matrix.slice(1)
        .filter(row => row.some(value => String(value ?? '').trim() !== ''))
        .map(row => {
          const item: Record<string, unknown> = {};

          columnNames.forEach((heading, index) => {
            item[heading] = row[index] ?? '';
          });

          return item;
        });

      if (!dataRows.length) {
        throw new Error('No data rows found.');
      }

      if (dataRows.length > 50000) {
  throw new Error('Maximum 50,000 rows per import.');
}

      setHeaders(columnNames);
      setRows(dataRows);

      if (!datasetKey) {
        setDatasetKey(
          selected.name
            .replace(/\.[^/.]+$/, '')
            .replace(/[^a-zA-Z0-9_-]/g, '_')
            .slice(0, 80)
        );
      }

      setMessage(
        `Preview ready: ${dataRows.length} rows and ${columnNames.length} columns.`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to read file.');
    }
  }

  
async function importData() {
  if (!file || !headers.length || !rows.length || !datasetKey.trim()) {
    setError('Select a file and enter a valid dataset name.');
    return;
  }

  if (!/^[a-zA-Z0-9_-]{2,80}$/.test(datasetKey.trim())) {
    setError('Dataset name must use 2-80 letters, numbers, underscores or hyphens.');
    return;
  }

  if (rows.length > 50000) {
    setError('Maximum 50,000 rows per import.');
    return;
  }

  if (mode === 'replace') {
    const confirmed = window.confirm(
      `Create a new replacement version of ${datasetKey}? The previous version will remain in history.`
    );

    if (!confirmed) return;
  }

  setLoading(true);
  setError('');
  setMessage('');

  try {
    // STEP 1: Start the import session.
    setMessage('Starting import...');

    const startResponse = await fetch(`${API}/api/data/import/start`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        datasetKey: datasetKey.trim(),
        filename: file.name,
        mode,
        headers,
        expectedRows: rows.length
      })
    });

    const startData = await startResponse.json();

    if (!startResponse.ok) {
      throw new Error(startData.error || 'Unable to start import.');
    }

    const importId = startData.importId;
    const chunkSize = Number(startData.chunkSize || 200);

    if (!importId || !Number.isInteger(chunkSize) || chunkSize < 1) {
      throw new Error('Invalid import session response.');
    }

    // STEP 2: Upload records in batches.
    for (let start = 0; start < rows.length; start += chunkSize) {
      const chunk = rows.slice(start, start + chunkSize);

      setMessage(
        `Uploading records: ${Math.min(start + chunk.length, rows.length)} of ${rows.length}...`
      );

      const chunkResponse = await fetch(
        `${API}/api/data/import/${importId}/chunk`,
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            startIndex: start,
            rows: chunk
          })
        }
      );

      const chunkData = await chunkResponse.json();

      if (!chunkResponse.ok) {
        throw new Error(
          chunkData.error || `Upload failed at row ${start + 1}.`
        );
      }
    }

    // STEP 3: Complete and activate the new dataset.
    setMessage('All records uploaded. Finalising dataset...');

    const completeResponse = await fetch(
      `${API}/api/data/import/${importId}/complete`,
      {
        method: 'POST',
        credentials: 'include'
      }
    );

    const completeData = await completeResponse.json();

    if (!completeResponse.ok) {
      throw new Error(
        completeData.error || 'Unable to complete import.'
      );
    }

    setMessage(
      `Import successful! ${completeData.importedRows} new rows saved. Total: ${completeData.totalRows}.`
    );

    setFile(null);
    setHeaders([]);
    setRows([]);
    setDatasetKey('');

    const picker = document.getElementById('data-file') as HTMLInputElement | null;
    if (picker) picker.value = '';

    await loadData();

  } catch (e) {
    setError(e instanceof Error ? e.message : 'Import failed.');
  } finally {
    setLoading(false);
  }
}



  async function renameDataset(oldKey: string) {
    const newKey = newDatasetKey.trim();

    if (!/^[a-zA-Z0-9_-]{2,80}$/.test(newKey)) {
      setError('New dataset name must use 2-80 letters, numbers, underscores or hyphens.');
      return;
    }

    if (oldKey === newKey) {
      setError('The new name is the same as the current name.');
      return;
    }

    if (!window.confirm(
      `Rename ${oldKey} to ${newKey}? All records and import history will be preserved.`
    )) {
      return;
    }

    setLoading(true);
    setError('');
    setMessage('');

    try {
      const result = await fetch(
        `${API}/api/data/datasets/${encodeURIComponent(oldKey)}/rename`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ newDatasetKey: newKey })
        }
      );

      const data = await result.json();

      if (!result.ok) {
        throw new Error(data.error || 'Dataset rename failed.');
      }

      setMessage(`Dataset successfully renamed from ${oldKey} to ${newKey}.`);
      setRenamingKey('');
      setNewDatasetKey('');
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Dataset rename failed.');
    } finally {
      setLoading(false);
    }
  }


  async function deleteDataset(datasetKey: string) {
    const confirmed = window.confirm(
      `Permanently delete "${datasetKey}"? This will remove its active records, previous versions and import history. This action cannot be undone.`
    );

    if (!confirmed) return;

    setLoading(true);
    setError('');
    setMessage('');

    try {
      const result = await fetch(
        `${API}/api/data/datasets/${encodeURIComponent(datasetKey)}`,
        {
          method: 'DELETE',
          credentials: 'include'
        }
      );

      const data = await result.json();

      if (!result.ok) {
        throw new Error(data.error || 'Dataset deletion failed.');
      }

      setMessage(
        `Dataset "${datasetKey}" and its version history were deleted successfully.`
      );
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Dataset deletion failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="data-management">
      <div className="heading">
        <div>
          <p className="eyebrow">ADMINISTRATION</p>
          <h1>Data Management</h1>
          <p className="muted">
            Import, validate and manage programme datasets.
          </p>
        </div>

        <button className="secondary-button" onClick={() => void loadData()}>
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>

      <div className="data-kpis">
        <div className="data-card">
          <Database />
          <strong>{datasets.length}</strong>
          <span>Active datasets</span>
        </div>

        <div className="data-card">
          <FileSpreadsheet />
          <strong>
            {datasets.reduce((sum, item) => sum + Number(item.row_count || 0), 0)}
          </strong>
          <span>Current records</span>
        </div>

        <div className="data-card">
          <History />
          <strong>{history.length}</strong>
          <span>Recent imports</span>
        </div>
      </div>

      <section className="data-panel">
        <h2><Upload size={19} /> Upload CSV / Excel</h2>

        <p className="muted">
          Supported files: CSV, XLS and XLSX. The first worksheet is used.
        </p>

        <label htmlFor="data-file" className="data-upload">
          <FileSpreadsheet size={34} />
          <strong>{file ? file.name : 'Choose a data file'}</strong>
          <span>Select a CSV or Excel file</span>
          <input
            id="data-file"
            type="file"
            accept=".csv,.xls,.xlsx"
            onChange={e => void readFile(e.target.files?.[0] || null)}
          />
        </label>

        <div className="data-form-grid">
          <label>
            Dataset name
            <input
              value={datasetKey}
              onChange={e => setDatasetKey(e.target.value)}
              placeholder="Example: UWIN_Ayodhya"
            />
          </label>

          <label>
            Import method
            <select
              value={mode}
              onChange={e => setMode(e.target.value as ImportMode)}
            >
              <option value="replace">Replace (new version)</option>
              <option value="append">Append (add rows)</option>
            </select>
          </label>
        </div>

        {message && (
          <div className="data-success">
            <CheckCircle size={17} /> {message}
          </div>
        )}

        {error && (
          <div className="data-error">
            <AlertCircle size={17} /> {error}
          </div>
        )}

        {rows.length > 0 && (
          <>
            <h3>Data preview</h3>
            <p className="muted">
              Showing the first {Math.min(rows.length, 5)} of {rows.length} rows.
            </p>

            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    {headers.map(header => (
                      <th key={header}>{header}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 5).map((row, index) => (
                    <tr key={index}>
                      {headers.map(header => (
                        <td key={header}>{String(row[header] ?? '')}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <button
              className="primary-button"
              onClick={() => void importData()}
              disabled={loading}
            >
              <Upload size={17} />
              {loading ? 'Importing…' : 'Confirm and Import'}
            </button>
          </>
        )}
      </section>

      <section className="data-panel">
        <h2><Database size={19} /> Active datasets</h2>

        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Dataset</th>
                <th>Source file</th>
                <th>Records</th>
                <th>Last updated</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {datasets.map(item => (
                <tr key={item.dataset_key}>
                  <td>
                    {renamingKey === item.dataset_key ? (
                      <input
                        aria-label={`New name for ${item.dataset_key}`}
                        value={newDatasetKey}
                        onChange={e => setNewDatasetKey(e.target.value)}
                        maxLength={80}
                        autoFocus
                      />
                    ) : (
                      item.dataset_key
                    )}
                  </td>
                  <td>{item.filename}</td>
                  <td>{item.row_count}</td>
                  <td>{item.created_at}</td>
                  <td>
                    {renamingKey === item.dataset_key ? (
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button
                          className="primary-button"
                          onClick={() => void renameDataset(item.dataset_key)}
                          disabled={loading}
                        >
                          {loading ? 'Saving…' : 'Save'}
                        </button>
                        <button
                          className="secondary-button"
                          onClick={() => {
                            setRenamingKey('');
                            setNewDatasetKey('');
                            setError('');
                          }}
                          disabled={loading}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        className="secondary-button"
                        onClick={() => {
                          setRenamingKey(item.dataset_key);
                          setNewDatasetKey(item.dataset_key);
                          setError('');
                          setMessage('');
                        }}
                        disabled={loading || Boolean(renamingKey)}
                        title="Rename dataset"
                      >
                        <Pencil size={15} />
                        Rename
                      </button>
                    )}
                    {renamingKey !== item.dataset_key && (
                      <button
                        className="secondary-button"
                        onClick={() => void deleteDataset(item.dataset_key)}
                        disabled={loading || Boolean(renamingKey)}
                        title="Delete dataset and all its versions"
                        style={{
                          marginLeft: 8,
                          color: '#b42318',
                          borderColor: '#f0b8b5'
                        }}
                      >
                        <Trash2 size={15} />
                        Delete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!datasets.length && (
                <tr>
                  <td colSpan={5}>No datasets imported yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="data-panel">
        <h2><History size={19} /> Import history</h2>

        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Dataset</th>
                <th>File</th>
                <th>Source</th>
                <th>Method</th>
                <th>Rows</th>
                <th>Version status</th>
              </tr>
            </thead>
            <tbody>
              {history.map(item => (
                <tr key={item.id}>
                  <td>{item.dataset_key}</td>
                  <td>{item.filename}</td>
                  <td>{item.source}</td>
                  <td>{item.import_mode}</td>
                  <td>{item.row_count}</td>
                  <td>{item.is_current ? 'Current' : 'Previous'}</td>
                </tr>
              ))}
              {!history.length && (
                <tr>
                  <td colSpan={6}>No import history available.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
