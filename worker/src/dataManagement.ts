
export interface DataManagementEnv {
  DB: D1Database;
}

type Actor = {
  id: number;
  username: string;
  role: string;
  block?: string | null;
  unit?: string | null;
};

const response = (
  data: unknown,
  status = 200,
  headers: HeadersInit = {}
) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...headers
    }
  });

const canImport = (role: string) =>
  ["Super Admin", "District Admin"].includes(role);

const validDatasetKey = (value: string) =>
  /^[a-zA-Z0-9_-]{2,80}$/.test(value);

// Large CSV import configuration
const MAX_IMPORT_ROWS = 50000;
const MAX_CHUNK_ROWS = 200;
const IMPORT_SESSION_HOURS = 6;

export async function handleDataManagement(
  req: Request,
  env: DataManagementEnv,
  actor: Actor,
  pathname: string,
  headers: HeadersInit = {}
): Promise<Response | null> {

  // List current datasets.
  if (
    pathname === "/api/data/datasets" &&
    req.method === "GET"
  ) {
    const result = await env.DB.prepare(`
      SELECT
        dataset_key,
        filename,
        row_count,
        headers_json,
        created_at,
        created_by_username
      FROM data_versions
      WHERE is_current = 1
      ORDER BY dataset_key
    `).all();

    return response({
      datasets: result.results
    }, 200, headers);
  }

  // List import history.
  if (
    pathname === "/api/data/imports" &&
    req.method === "GET"
  ) {
    const result = await env.DB.prepare(`
      SELECT
        id,
        dataset_key,
        source,
        filename,
        import_mode,
        status,
        row_count,
        created_by_username,
        created_at,
        is_current
      FROM data_versions
      ORDER BY created_at DESC
      LIMIT 100
    `).all();

    return response({
      imports: result.results
    }, 200, headers);
  }

  
  // START a large CSV import session.
  if (
    pathname === "/api/data/import/start" &&
    req.method === "POST"
  ) {
    if (!canImport(actor.role)) {
      return response({ error: "Not authorised" }, 403, headers);
    }

    let body: any;

    try {
      body = await req.json();
    } catch {
      return response({ error: "Invalid JSON" }, 400, headers);
    }

    const datasetKey = String(body.datasetKey || "").trim();
    const filename = String(body.filename || "").trim();
    const mode = String(body.mode || "replace");
    const headersList = body.headers;
    const expectedRows = Number(body.expectedRows);

    if (!validDatasetKey(datasetKey)) {
      return response({ error: "Invalid dataset key" }, 400, headers);
    }

    if (!filename || filename.length > 200) {
      return response({ error: "Invalid filename" }, 400, headers);
    }

    if (!["replace", "append"].includes(mode)) {
      return response({ error: "Invalid import mode" }, 400, headers);
    }

    if (
      !Number.isInteger(expectedRows) ||
      expectedRows < 1 ||
      expectedRows > MAX_IMPORT_ROWS
    ) {
      return response({
        error: `Import must contain 1-${MAX_IMPORT_ROWS} rows`
      }, 400, headers);
    }

    if (
      !Array.isArray(headersList) ||
      headersList.length === 0 ||
      headersList.length > 200 ||
      !headersList.every(
        (h: unknown) =>
          typeof h === "string" &&
          h.trim().length > 0 &&
          h.length <= 200
      ) ||
      new Set(headersList).size !== headersList.length
    ) {
      return response({ error: "Invalid column headers" }, 400, headers);
    }

    const previous = await env.DB.prepare(`
      SELECT id, headers_json
      FROM data_versions
      WHERE dataset_key = ? AND is_current = 1
      LIMIT 1
    `).bind(datasetKey).first<any>();

    if (
      mode === "append" &&
      previous &&
      previous.headers_json !== JSON.stringify(headersList)
    ) {
      return response({
        error: "Append requires exactly the same column headers"
      }, 400, headers);
    }

    const importId = crypto.randomUUID();

    try {
      await env.DB.prepare(`
        INSERT INTO data_import_sessions (
          id, dataset_key, source, filename, import_mode,
          headers_json, expected_rows, uploaded_rows,
          created_by, created_by_username, status, expires_at
        )
        VALUES (?, ?, 'dashboard', ?, ?, ?, ?, 0, ?, ?, 'uploading',
                datetime('now', '+6 hours'))
      `).bind(
        importId,
        datasetKey,
        filename,
        mode,
        JSON.stringify(headersList),
        expectedRows,
        String(actor.id),
        actor.username
      ).run();

      return response({
        ok: true,
        importId,
        chunkSize: MAX_CHUNK_ROWS,
        expectedRows
      }, 201, headers);

    } catch (error) {
      console.error("Import session creation failed:", error);
      return response({ error: "Could not start import" }, 500, headers);
    }
  }

  // UPLOAD one batch of rows.
  const chunkMatch = pathname.match(
    /^\/api\/data\/import\/([a-f0-9-]+)\/chunk$/
  );

  if (chunkMatch && req.method === "POST") {
    if (!canImport(actor.role)) {
      return response({ error: "Not authorised" }, 403, headers);
    }

    const importId = chunkMatch[1];
    let body: any;

    try {
      body = await req.json();
    } catch {
      return response({ error: "Invalid JSON" }, 400, headers);
    }

    const startIndex = Number(body.startIndex);
    const rows = body.rows;

    if (
      !Number.isInteger(startIndex) ||
      startIndex < 0 ||
      !Array.isArray(rows) ||
      rows.length < 1 ||
      rows.length > MAX_CHUNK_ROWS
    ) {
      return response({ error: "Invalid import batch" }, 400, headers);
    }

    const session = await env.DB.prepare(`
      SELECT *
      FROM data_import_sessions
      WHERE id = ?
        AND created_by = ?
        AND status = 'uploading'
        AND expires_at > datetime('now')
      LIMIT 1
    `).bind(importId, String(actor.id)).first<any>();

    if (!session) {
      return response({
        error: "Import session not found or expired"
      }, 404, headers);
    }

    if (startIndex !== Number(session.uploaded_rows)) {
      return response({
        error: "Batch position does not match. Refresh the import session."
      }, 409, headers);
    }

    if (startIndex + rows.length > Number(session.expected_rows)) {
      return response({
        error: "Batch exceeds the expected row count"
      }, 400, headers);
    }

    const headersList = JSON.parse(session.headers_json);

    for (const row of rows) {
      if (
        !row ||
        typeof row !== "object" ||
        Array.isArray(row) ||
        !headersList.every(
          (h: string) => Object.prototype.hasOwnProperty.call(row, h)
        )
      ) {
        return response({
          error: "A row does not match the selected headers"
        }, 400, headers);
      }
    }

    try {
      const statements = rows.map(
        (row: Record<string, unknown>, index: number) =>
          env.DB.prepare(`
            INSERT INTO data_import_staging_rows (
              import_id, row_index, row_json
            )
            VALUES (?, ?, ?)
          `).bind(
            importId,
            startIndex + index + 1,
            JSON.stringify(row)
          )
      );

      statements.push(
        env.DB.prepare(`
          UPDATE data_import_sessions
          SET uploaded_rows = uploaded_rows + ?
          WHERE id = ?
            AND uploaded_rows = ?
            AND status = 'uploading'
        `).bind(rows.length, importId, startIndex)
      );

      await env.DB.batch(statements);

      return response({
        ok: true,
        uploadedRows: startIndex + rows.length,
        expectedRows: Number(session.expected_rows)
      }, 200, headers);

    } catch (error) {
      console.error("Import batch failed:", error);
      return response({
        error: "Batch upload failed. Existing data is unchanged."
      }, 500, headers);
    }
  }

  // COMPLETE the import and activate the new version.
  const completeMatch = pathname.match(
    /^\/api\/data\/import\/([a-f0-9-]+)\/complete$/
  );

  if (completeMatch && req.method === "POST") {
    if (!canImport(actor.role)) {
      return response({ error: "Not authorised" }, 403, headers);
    }

    const importId = completeMatch[1];

    const session = await env.DB.prepare(`
      SELECT *
      FROM data_import_sessions
      WHERE id = ?
        AND created_by = ?
        AND status = 'uploading'
        AND expires_at > datetime('now')
      LIMIT 1
    `).bind(importId, String(actor.id)).first<any>();

    if (!session) {
      return response({
        error: "Import session not found or expired"
      }, 404, headers);
    }

    const expectedRows = Number(session.expected_rows);
    const uploadedRows = Number(session.uploaded_rows);

    if (uploadedRows !== expectedRows) {
      return response({
        error: `Upload incomplete: ${uploadedRows} of ${expectedRows} rows received`
      }, 400, headers);
    }

    const datasetKey = session.dataset_key;
    const mode = session.import_mode;
    const headersList = JSON.parse(session.headers_json);

    const previous = await env.DB.prepare(`
      SELECT id, headers_json, row_count
      FROM data_versions
      WHERE dataset_key = ? AND is_current = 1
      LIMIT 1
    `).bind(datasetKey).first<any>();

    if (
      mode === "append" &&
      previous &&
      previous.headers_json !== session.headers_json
    ) {
      return response({
        error: "Current dataset headers changed. Start the import again."
      }, 409, headers);
    }

    const versionId = crypto.randomUUID();
    const previousCount =
      mode === "append" ? Number(previous?.row_count || 0) : 0;

    try {
      const statements = [
        env.DB.prepare(`
          INSERT INTO data_versions (
            id, dataset_key, source, filename, import_mode,
            status, headers_json, row_count,
            created_by, created_by_username, is_current
          )
          VALUES (?, ?, 'dashboard', ?, ?, 'complete', ?, ?, ?, ?, 0)
        `).bind(
          versionId,
          datasetKey,
          session.filename,
          mode,
          session.headers_json,
          previousCount + expectedRows,
          session.created_by,
          session.created_by_username
        )
      ];

      if (mode === "append" && previous) {
        statements.push(
          env.DB.prepare(`
            INSERT INTO data_rows (version_id, row_index, row_json)
            SELECT ?, row_index, row_json
            FROM data_rows
            WHERE version_id = ?
          `).bind(versionId, previous.id)
        );
      }

      statements.push(
        env.DB.prepare(`
          INSERT INTO data_rows (version_id, row_index, row_json)
          SELECT ?, row_index + ?, row_json
          FROM data_import_staging_rows
          WHERE import_id = ?
          ORDER BY row_index
        `).bind(versionId, previousCount, importId)
      );

      statements.push(
        env.DB.prepare(`
          UPDATE data_versions
          SET is_current = 0
          WHERE dataset_key = ?
        `).bind(datasetKey)
      );

      statements.push(
        env.DB.prepare(`
          UPDATE data_versions
          SET is_current = 1
          WHERE id = ?
        `).bind(versionId)
      );

      statements.push(
        env.DB.prepare(`
          INSERT INTO audit_logs (user_id, username, action)
          VALUES (?, ?, ?)
        `).bind(
          actor.id,
          actor.username,
          `Imported dataset ${datasetKey}: ${mode}, ${expectedRows} rows`
        )
      );

      statements.push(
        env.DB.prepare(`
          UPDATE data_import_sessions
          SET status = 'complete'
          WHERE id = ?
        `).bind(importId)
      );

      statements.push(
        env.DB.prepare(`
          DELETE FROM data_import_staging_rows
          WHERE import_id = ?
        `).bind(importId)
      );

      // D1 batch executes these changes transactionally.
      await env.DB.batch(statements);

      return response({
        ok: true,
        message: "Data imported successfully",
        versionId,
        datasetKey,
        mode,
        importedRows: expectedRows,
        totalRows: previousCount + expectedRows
      }, 201, headers);

    } catch (error) {
      console.error("Import completion failed:", error);
      return response({
        error: "Import completion failed. The previous active dataset has been preserved."
      }, 500, headers);
    }
  }


  // Import CSV/XLSX data after frontend parsing.
  if (
    pathname === "/api/data/import" &&
    req.method === "POST"
  ) {
    if (!canImport(actor.role)) {
      return response({
        error: "You are not authorised to import data"
      }, 403, headers);
    }

    const raw = await req.text();

    if (raw.length > 4_000_000) {
      return response({
        error: "Import is too large. Maximum request size is 4 MB."
      }, 413, headers);
    }

    let body: any;

    try {
      body = JSON.parse(raw);
    } catch {
      return response({
        error: "Invalid JSON request"
      }, 400, headers);
    }

    const datasetKey = String(body.datasetKey || "").trim();
    const filename = String(body.filename || "").trim();
    const mode = String(body.mode || "replace");
    const headersList = body.headers;
    const rows = body.rows;

    if (!validDatasetKey(datasetKey)) {
      return response({
        error: "Dataset key must contain 2-80 letters, numbers, underscores or hyphens"
      }, 400, headers);
    }

    if (!filename || filename.length > 200) {
      return response({
        error: "Enter a valid filename"
      }, 400, headers);
    }

    if (!["replace", "append"].includes(mode)) {
      return response({
        error: "Import mode must be replace or append"
      }, 400, headers);
    }

    if (
      !Array.isArray(headersList) ||
      headersList.length === 0 ||
      headersList.length > 200 ||
      !headersList.every(
        (h: unknown) =>
          typeof h === "string" &&
          h.trim().length > 0 &&
          h.length <= 200
      )
    ) {
      return response({
        error: "Invalid column headers"
      }, 400, headers);
    }

    if (
      new Set(headersList).size !== headersList.length
    ) {
      return response({
        error: "Duplicate column headers are not allowed"
      }, 400, headers);
    }

    if (
      !Array.isArray(rows) ||
      rows.length === 0 ||
      rows.length > 2000
    ) {
      return response({
        error: "Import must contain 1-2000 data rows"
      }, 400, headers);
    }

    for (const row of rows) {
      if (
        !row ||
        typeof row !== "object" ||
        Array.isArray(row) ||
        !headersList.every(
          (h: string) =>
            Object.prototype.hasOwnProperty.call(row, h)
        )
      ) {
        return response({
          error: "A row does not match the selected column headers"
        }, 400, headers);
      }
    }

    const previous = await env.DB.prepare(`
      SELECT id, headers_json, row_count
      FROM data_versions
      WHERE dataset_key = ? AND is_current = 1
      LIMIT 1
    `)
      .bind(datasetKey)
      .first<any>();

    if (
      mode === "append" &&
      previous &&
      previous.headers_json !== JSON.stringify(headersList)
    ) {
      return response({
        error: "Append requires exactly the same column headers as the current dataset"
      }, 400, headers);
    }

    const versionId = crypto.randomUUID();
    const previousCount = mode === "append"
      ? Number(previous?.row_count || 0)
      : 0;

    try {
      await env.DB.prepare(`
        INSERT INTO data_versions (
          id,
          dataset_key,
          source,
          filename,
          import_mode,
          status,
          headers_json,
          row_count,
          created_by,
          created_by_username,
          is_current
        )
        VALUES (?, ?, 'dashboard', ?, ?, 'complete',
                ?, ?, ?, ?, 0)
      `)
        .bind(
          versionId,
          datasetKey,
          filename,
          mode,
          JSON.stringify(headersList),
          previousCount + rows.length,
          String(actor.id),
          actor.username
        )
        .run();

      // Preserve all rows from the previous current version.
      if (mode === "append" && previous) {
        await env.DB.prepare(`
          INSERT INTO data_rows (
            version_id,
            row_index,
            row_json
          )
          SELECT ?, row_index, row_json
          FROM data_rows
          WHERE version_id = ?
        `)
          .bind(versionId, previous.id)
          .run();
      }

      // Insert incoming rows in small batches.
      for (let start = 0; start < rows.length; start += 80) {
        const chunk = rows.slice(start, start + 80);

        const statements = chunk.map(
          (row: Record<string, unknown>, index: number) =>
            env.DB.prepare(`
              INSERT INTO data_rows (
                version_id,
                row_index,
                row_json
              )
              VALUES (?, ?, ?)
            `).bind(
              versionId,
              previousCount + start + index + 1,
              JSON.stringify(row)
            )
        );

        await env.DB.batch(statements);
      }

      // Activate the new version only after all rows are saved.
      await env.DB.batch([
        env.DB.prepare(`
          UPDATE data_versions
          SET is_current = 0
          WHERE dataset_key = ?
        `).bind(datasetKey),

        env.DB.prepare(`
          UPDATE data_versions
          SET is_current = 1
          WHERE id = ?
        `).bind(versionId),

        env.DB.prepare(`
          INSERT INTO audit_logs (
            user_id,
            username,
            action
          )
          VALUES (?, ?, ?)
        `).bind(
          actor.id,
          actor.username,
          `Imported dataset ${datasetKey}: ${mode}, ${rows.length} rows`
        )
      ]);

      return response({
        ok: true,
        message: "Data imported successfully",
        versionId,
        datasetKey,
        mode,
        importedRows: rows.length,
        totalRows: previousCount + rows.length
      }, 201, headers);

    } catch (error) {
      console.error("Data import failed:", error);

      await env.DB.prepare(`
        DELETE FROM data_versions WHERE id = ?
      `).bind(versionId).run().catch(() => {});

      return response({
        error: "Import failed. The previous active dataset has been preserved."
      }, 500, headers);
    }
  }

    // Rename a dataset while preserving all versions and records.
  const renameMatch = pathname.match(
    /^\/api\/data\/datasets\/([a-zA-Z0-9_-]{2,80})\/rename$/
  );

  if (renameMatch && req.method === "PATCH") {
    if (!canImport(actor.role)) {
      return response({
        error: "Only Super Admin and District Admin can rename datasets"
      }, 403, headers);
    }

    const oldKey = renameMatch[1];

    let body: any;

    try {
      body = await req.json();
    } catch {
      return response({ error: "Invalid request body" }, 400, headers);
    }

    const newKey = String(body.newDatasetKey || "").trim();

    if (!validDatasetKey(newKey)) {
      return response({
        error: "New name must contain 2-80 letters, numbers, underscores or hyphens"
      }, 400, headers);
    }

    if (oldKey === newKey) {
      return response({
        error: "The new name is the same as the current name"
      }, 400, headers);
    }

    const existing = await env.DB.prepare(`
      SELECT id FROM data_versions
      WHERE dataset_key = ?
      LIMIT 1
    `).bind(newKey).first();

    if (existing) {
      return response({
        error: "A dataset with this name already exists"
      }, 409, headers);
    }

    const current = await env.DB.prepare(`
      SELECT id FROM data_versions
      WHERE dataset_key = ? AND is_current = 1
      LIMIT 1
    `).bind(oldKey).first();

    if (!current) {
      return response({ error: "Dataset not found" }, 404, headers);
    }

    await env.DB.batch([
      env.DB.prepare(`
        UPDATE data_versions
        SET dataset_key = ?
        WHERE dataset_key = ?
      `).bind(newKey, oldKey),

      env.DB.prepare(`
        INSERT INTO audit_logs (user_id, username, action)
        VALUES (?, ?, ?)
      `).bind(
        actor.id,
        actor.username,
        `Renamed dataset ${oldKey} to ${newKey}`
      )
    ]);

    return response({
      ok: true,
      message: "Dataset renamed successfully",
      oldDatasetKey: oldKey,
      newDatasetKey: newKey
    }, 200, headers);
  }

  
  // Permanently delete a dataset and all its versions.
  const deleteMatch = pathname.match(
    /^\/api\/data\/datasets\/([a-zA-Z0-9_-]{2,80})$/
  );

  if (deleteMatch && req.method === "DELETE") {
    if (!canImport(actor.role)) {
      return response({
        error: "Only Super Admin and District Admin can delete datasets"
      }, 403, headers);
    }

    const datasetKey = deleteMatch[1];

    const existing = await env.DB.prepare(`
      SELECT COUNT(*) AS version_count
      FROM data_versions
      WHERE dataset_key = ?
    `).bind(datasetKey).first<{ version_count: number }>();

    if (!existing || Number(existing.version_count || 0) === 0) {
      return response({ error: "Dataset not found" }, 404, headers);
    }

    try {
      await env.DB.batch([
        env.DB.prepare(`
          DELETE FROM data_rows
          WHERE version_id IN (
            SELECT id FROM data_versions WHERE dataset_key = ?
          )
        `).bind(datasetKey),

        env.DB.prepare(`
          DELETE FROM data_versions
          WHERE dataset_key = ?
        `).bind(datasetKey),

        env.DB.prepare(`
          INSERT INTO audit_logs (user_id, username, action)
          VALUES (?, ?, ?)
        `).bind(
          actor.id,
          actor.username,
          `Deleted dataset ${datasetKey} including all versions`
        )
      ]);

      return response({
        ok: true,
        message: "Dataset deleted successfully",
        datasetKey
      }, 200, headers);

    } catch (error) {
      console.error("Dataset deletion failed:", error);
      return response({
        error: "Dataset deletion failed"
      }, 500, headers);
    }
  }

  // Read the current rows for one dataset.
  const match = pathname.match(
    /^\/api\/data\/datasets\/([a-zA-Z0-9_-]{2,80})$/
  );

  if (match && req.method === "GET") {
    const datasetKey = match[1];

    const version = await env.DB.prepare(`
      SELECT *
      FROM data_versions
      WHERE dataset_key = ? AND is_current = 1
      LIMIT 1
    `)
      .bind(datasetKey)
      .first<any>();

    if (!version) {
      return response({
        error: "Dataset not found"
      }, 404, headers);
    }

    const result = await env.DB.prepare(`
      SELECT row_index, row_json
      FROM data_rows
      WHERE version_id = ?
      ORDER BY row_index
      LIMIT 10000
    `)
      .bind(version.id)
      .all();

    return response({
      dataset: {
        datasetKey,
        filename: version.filename,
        headers: JSON.parse(version.headers_json),
        rowCount: version.row_count,
        versionId: version.id,
        rows: result.results.map(
          (item: any) => JSON.parse(item.row_json)
        )
      }
    }, 200, headers);
  }

  return null;
}
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"' && cell.length === 0) {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some(value => value.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }

  if (quoted) throw new Error("CSV contains an unclosed quoted field.");

  row.push(cell);
  if (row.some(value => value.trim() !== "")) rows.push(row);

  return rows;
}

export async function handleGitHubDataImport(
  req: Request,
  env: DataManagementEnv,
  secret: string | undefined,
  headers: HeadersInit = {}
): Promise<Response | null> {
  if (
    new URL(req.url).pathname !== "/api/data/github-import" ||
    req.method !== "POST"
  ) return null;

  if (
    !secret ||
    req.headers.get("X-Data-Import-Secret") !== secret
  ) {
    return response({ error: "Not authorised" }, 401, headers);
  }

  const datasetKey = (req.headers.get("X-Dataset-Key") || "").trim();
  const filename = (req.headers.get("X-Filename") || "").trim();
  const mode = req.headers.get("X-Import-Mode") || "replace";

  if (!validDatasetKey(datasetKey)) {
    return response({ error: "Invalid dataset key" }, 400, headers);
  }

  if (!filename || filename.length > 200) {
    return response({ error: "Invalid filename" }, 400, headers);
  }

  if (!["replace", "append"].includes(mode)) {
    return response({ error: "Invalid import mode" }, 400, headers);
  }

  const raw = await req.text();

  if (!raw || new TextEncoder().encode(raw).length > 4_000_000) {
    return response({ error: "CSV is empty or exceeds 4 MB" }, 413, headers);
  }

  try {
    const matrix = parseCsv(raw.replace(/^\uFEFF/, ""));

    if (matrix.length < 2) {
      return response({ error: "CSV must contain headers and data rows" }, 400, headers);
    }

    const headersList = matrix[0].map(value => value.trim());

    if (
      headersList.length === 0 ||
      headersList.length > 200 ||
      headersList.some(value => !value || value.length > 200) ||
      new Set(headersList).size !== headersList.length
    ) {
      return response({ error: "Invalid or duplicate CSV headers" }, 400, headers);
    }

    const rows = matrix.slice(1);

    if (rows.length > 2000) {
      return response({ error: "Maximum 2,000 rows per import" }, 413, headers);
    }

    if (rows.some(row => row.length !== headersList.length)) {
      return response({ error: "CSV rows must have the same number of columns" }, 400, headers);
    }

    const previous = await env.DB.prepare(`
      SELECT id, headers_json, row_count
      FROM data_versions
      WHERE dataset_key = ? AND is_current = 1
      LIMIT 1
    `).bind(datasetKey).first<any>();

    if (
      mode === "append" &&
      previous &&
      previous.headers_json !== JSON.stringify(headersList)
    ) {
      return response({ error: "Append requires the same column headings" }, 400, headers);
    }

    const versionId = crypto.randomUUID();
    const previousCount = mode === "append"
      ? Number(previous?.row_count || 0)
      : 0;

    await env.DB.prepare(`
      INSERT INTO data_versions (
        id, dataset_key, source, filename, import_mode,
        status, headers_json, row_count,
        created_by, created_by_username, is_current
      )
      VALUES (?, ?, 'github', ?, ?, 'complete', ?, ?, NULL, 'GitHub Actions', 0)
    `).bind(
      versionId,
      datasetKey,
      filename,
      mode,
      JSON.stringify(headersList),
      previousCount + rows.length
    ).run();

    try {
      if (mode === "append" && previous) {
        await env.DB.prepare(`
          INSERT INTO data_rows (version_id, row_index, row_json)
          SELECT ?, row_index, row_json
          FROM data_rows
          WHERE version_id = ?
        `).bind(versionId, previous.id).run();
      }

      for (let start = 0; start < rows.length; start += 80) {
        const statements = rows.slice(start, start + 80).map((values, index) => {
          const item: Record<string, string> = {};
          headersList.forEach((heading, column) => {
            item[heading] = values[column];
          });

          return env.DB.prepare(`
            INSERT INTO data_rows (version_id, row_index, row_json)
            VALUES (?, ?, ?)
          `).bind(
            versionId,
            previousCount + start + index + 1,
            JSON.stringify(item)
          );
        });

        await env.DB.batch(statements);
      }

      await env.DB.batch([
        env.DB.prepare(`
          UPDATE data_versions SET is_current = 0
          WHERE dataset_key = ?
        `).bind(datasetKey),
        env.DB.prepare(`
          UPDATE data_versions SET is_current = 1
          WHERE id = ?
        `).bind(versionId)
      ]);
    } catch (error) {
      await env.DB.prepare(
        "DELETE FROM data_rows WHERE version_id = ?"
      ).bind(versionId).run().catch(() => {});

      await env.DB.prepare(
        "DELETE FROM data_versions WHERE id = ?"
      ).bind(versionId).run().catch(() => {});

      throw error;
    }

    return response({
      ok: true,
      datasetKey,
      filename,
      mode,
      importedRows: rows.length,
      totalRows: previousCount + rows.length,
      versionId
    }, 201, headers);

  } catch (error) {
    console.error("GitHub CSV import failed:", error);
    return response({ error: "GitHub CSV import failed" }, 500, headers);
  }
}
