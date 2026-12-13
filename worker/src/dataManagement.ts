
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

  
  // Permanently delete a dataset and all its versions and rows.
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
