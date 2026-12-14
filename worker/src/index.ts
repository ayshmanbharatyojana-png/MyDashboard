import { handleDataManagement, handleGitHubDataImport } from "./dataManagement";
export interface Env {
  DB: D1Database;
  APP_ORIGIN?: string;
  BOOTSTRAP_SECRET?: string;
  DATA_IMPORT_SECRET?: string;
}

const json = (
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

const sessionCookie = (token: string, age: number) =>
  `ayodhya_session=${token}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${age}`;

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value)
  );

  return [...new Uint8Array(digest)]
    .map(x => x.toString(16).padStart(2, "0"))
    .join("");
}

// Preserve compatibility with existing passwords.
async function passwordHash(
  password: string,
  salt: string
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: new TextEncoder().encode(salt),
      iterations: 100000,
      hash: "SHA-256"
    },
    key,
    256
  );

  return [...new Uint8Array(bits)]
    .map(x => x.toString(16).padStart(2, "0"))
    .join("");
}

function cors(req: Request, env: Env) {
  const origin = req.headers.get("Origin") || "";
  const allowed = env.APP_ORIGIN || "http://localhost:5173";

  return {
    "Access-Control-Allow-Origin":
      origin === allowed ? origin : allowed,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Headers":
      "Content-Type,X-Bootstrap-Secret,X-Data-Import-Secret,X-Dataset-Key,X-Filename,X-Import-Mode",
    "Access-Control-Allow-Methods":
      "GET,POST,PATCH,DELETE,OPTIONS",
    "Vary": "Origin"
  };
}

async function currentUser(req: Request, env: Env) {
  const token = req.headers
    .get("Cookie")
    ?.match(/(?:^|; )ayodhya_session=([^;]+)/)?.[1];

  if (!token) return null;

  return env.DB.prepare(`
    SELECT
      u.id,
      u.username,
      u.role,
      u.unit,
      u.block
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE
      s.token_hash = ?
      AND s.expires_at > datetime('now')
      AND u.status = 'active'
  `)
    .bind(await sha256(token))
    .first<any>();
}

// Account management permissions.
function mayManage(actor: any, target: any): boolean {
  if (
    !actor ||
    !target ||
    actor.id === target.id ||
    target.role === "Super Admin"
  ) {
    return false;
  }

  if (actor.role === "Super Admin") {
    return true;
  }

  if (actor.role === "District Admin") {
    return [
      "Block Admin",
      "Unit Admin",
      "Operator",
      "Viewer"
    ].includes(target.role);
  }

  if (actor.role === "Block Admin") {
    return (
      ["Operator", "Viewer"].includes(target.role) &&
      !!actor.block &&
      actor.block === target.block
    );
  }

  return false;
}

export default {
  async fetch(req: Request, env: Env) {
    const headers = cors(req, env);
    const { pathname } = new URL(req.url);

    if (req.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers
      });
    }

    try {
      // Health check
      if (pathname === "/api/health") {
        return json({
          ok: true,
          service: "MyDashboard API",
          time: new Date().toISOString()
        }, 200, headers);
      }

      // Initial Super Admin bootstrap.
      if (
        pathname === "/api/auth/bootstrap" &&
        req.method === "POST"
      ) {
        if (
          !env.BOOTSTRAP_SECRET ||
          req.headers.get("X-Bootstrap-Secret") !==
            env.BOOTSTRAP_SECRET
        ) {
          return json({
            error: "Not authorised"
          }, 401, headers);
        }

        const existing = await env.DB.prepare(
          "SELECT COUNT(*) AS total FROM users WHERE role = 'Super Admin'"
        ).first<any>();

        if (Number(existing?.total || 0) > 0) {
          return json({
            error: "Bootstrap is already completed"
          }, 403, headers);
        }

        const body = await req.json() as any;
        const username = String(body.username || "").trim();
        const password = String(body.password || "");

        if (username.length < 3 || password.length < 12) {
          return json({
            error: "Username must be at least 3 characters and password at least 12 characters"
          }, 400, headers);
        }

        const salt = crypto.randomUUID();

        try {
          await env.DB.prepare(`
            INSERT INTO users
              (username, password_hash, password_salt, role)
            VALUES (?, ?, ?, 'Super Admin')
          `)
            .bind(
              username,
              await passwordHash(password, salt),
              salt
            )
            .run();
        } catch {
          return json({
            error: "Administrator creation failed; username may already exist"
          }, 409, headers);
        }

        return json({
          ok: true,
          message: "Super Admin created"
        }, 201, headers);
      }

      // Login
      if (
        pathname === "/api/auth/login" &&
        req.method === "POST"
      ) {
        const body = await req.json() as any;

        const user = await env.DB.prepare(
          "SELECT * FROM users WHERE username = ? AND status = 'active'"
        )
          .bind(String(body.username || "").trim())
          .first<any>();

        if (
          !user ||
          await passwordHash(
            String(body.password || ""),
            user.password_salt
          ) !== user.password_hash
        ) {
          return json({
            error: "Invalid User ID or password"
          }, 401, headers);
        }

        const token =
          crypto.randomUUID() + crypto.randomUUID();

        const expires = new Date(
          Date.now() + 8 * 3600000
        )
          .toISOString()
          .replace("T", " ")
          .slice(0, 19);

        await env.DB.prepare(`
          INSERT INTO sessions
            (user_id, token_hash, expires_at)
          VALUES (?, ?, ?)
        `)
          .bind(
            user.id,
            await sha256(token),
            expires
          )
          .run();

        await env.DB.prepare(`
          INSERT INTO audit_logs
            (user_id, username, action)
          VALUES (?, ?, ?)
        `)
          .bind(user.id, user.username, "login")
          .run();

        return json({
          ok: true,
          user: {
            id: user.id,
            username: user.username,
            role: user.role,
            unit: user.unit,
            block: user.block || null
          }
        }, 200, {
          ...headers,
          "Set-Cookie": sessionCookie(token, 28800)
        });
      }

      // Current logged-in user
      if (pathname === "/api/auth/me") {
        const user = await currentUser(req, env);

        return user
          ? json({ user }, 200, headers)
          : json({ error: "Unauthenticated" }, 401, headers);
      }

      // Logout
      if (
        pathname === "/api/auth/logout" &&
        req.method === "POST"
      ) {
        const token = req.headers
          .get("Cookie")
          ?.match(/(?:^|; )ayodhya_session=([^;]+)/)?.[1];

        if (token) {
          await env.DB.prepare(
            "DELETE FROM sessions WHERE token_hash = ?"
          )
            .bind(await sha256(token))
            .run();
        }

        return json({
          ok: true
        }, 200, {
          ...headers,
          "Set-Cookie": sessionCookie("", 0)
        });
      }

      // Secure GitHub Actions CSV import (uses a separate secret).
         const githubImportResponse = await handleGitHubDataImport(
               req,
               env,
               env.DATA_IMPORT_SECRET,
               headers
         );

         if (githubImportResponse) {
         return githubImportResponse;
         }

      // Reject non-API paths.
      if (!pathname.startsWith("/api/")) {
        return json({
          service: "MyDashboard API",
          health: "/api/health"
        }, 200, headers);
      }


      // All admin routes require authentication.
      const actor = await currentUser(req, env);

      

      if (!actor) {
        return json({
          error: "Unauthenticated"
        }, 401, headers);
      }
      // Data Management API
         const dataResponse = await handleDataManagement(
               req,
               env,
               actor,
               pathname,
               headers
               );

         if (dataResponse) {
         return dataResponse;
         }

      // ==================================================
      // GET USERS
      // ==================================================
      if (
        pathname === "/api/admin/users" &&
        req.method === "GET"
      ) {
        let result;

        // Super Admin: all accounts.
        if (actor.role === "Super Admin") {
          result = await env.DB.prepare(`
            SELECT
              id, username, role, unit, block, status, created_at
            FROM users
            ORDER BY username
          `).all();

        // District Admin: all accounts except Super Admin.
        } else if (actor.role === "District Admin") {
          result = await env.DB.prepare(`
            SELECT
              id, username, role, unit, block, status, created_at
            FROM users
            WHERE role <> 'Super Admin'
            ORDER BY username
          `).all();

        // Block Admin: only Operators and Viewers in own block.
        } else if (
          actor.role === "Block Admin" &&
          actor.block
        ) {
          result = await env.DB.prepare(`
            SELECT
              id, username, role, unit, block, status, created_at
            FROM users
            WHERE
              block = ?
              AND role IN ('Operator', 'Viewer')
            ORDER BY username
          `)
            .bind(actor.block)
            .all();

        } else {
          return json({
            error: "Forbidden"
          }, 403, headers);
        }

        return json({
          users: result.results
        }, 200, headers);
      }

      // ==================================================
      // CREATE USER
      // ==================================================
      if (
        pathname === "/api/admin/users" &&
        req.method === "POST"
      ) {
        const body = await req.json() as any;
        const username = String(body.username || "").trim();
        const password = String(body.password || "");
        const role = String(body.role || "").trim();

        if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) {
          return json({
            error: "User ID must be 3-40 characters and use letters, numbers, dots, underscores or hyphens"
          }, 400, headers);
        }

        if (password.length < 12) {
          return json({
            error: "Password must contain at least 12 characters"
          }, 400, headers);
        }

        let block: string | null = null;
        let unit: string | null = null;

        // Super Admin can create every role below Super Admin.
        if (actor.role === "Super Admin") {
          if (!["District Admin", "Block Admin", "Unit Admin", "Operator", "Viewer"].includes(role)) {
            return json({
              error: "Super Admin can create District Admin, Block Admin, Unit Admin, Operator or Viewer accounts"
            }, 403, headers);
          }

        // District Admin can create every subordinate role, but not Super Admin.
        } else if (actor.role === "District Admin") {
          if (!["Block Admin", "Unit Admin", "Operator", "Viewer"].includes(role)) {
            return json({
              error: "District Admin can create Block Admin, Unit Admin, Operator or Viewer accounts"
            }, 403, headers);
          }

        // Block Admin can create only Operator and Viewer in their own block.
        } else if (actor.role === "Block Admin") {
          if (!["Operator", "Viewer"].includes(role)) {
            return json({
              error: "Block Admin can create Operator or Viewer accounts only"
            }, 403, headers);
          }

          if (!actor.block) {
            return json({
              error: "Your account has no assigned block. Contact District Admin."
            }, 403, headers);
          }

          block = actor.block;
        } else {
          return json({ error: "Forbidden" }, 403, headers);
        }

        // Block-level accounts created by Super/District Admin need a block.
        if (
          ["Block Admin", "Operator", "Viewer"].includes(role) &&
          actor.role !== "Block Admin"
        ) {
          block = String(body.block || "").trim();
          if (!block || block.length > 100 || /[,;]/.test(block)) {
            return json({
              error: "Enter exactly one valid block"
            }, 400, headers);
          }
        }

        // Unit Admin accounts need a unit assignment.
        if (role === "Unit Admin") {
          unit = String(body.unit || "").trim();
          if (!unit || unit.length > 100) {
            return json({
              error: "Enter one valid unit"
            }, 400, headers);
          }
        }

        const salt = crypto.randomUUID();

        try {
          await env.DB.prepare(`
            INSERT INTO users
              (username, password_hash, password_salt,
               role, unit, block, status)
            VALUES (?, ?, ?, ?, ?, ?, 'active')
          `)
            .bind(
              username,
              await passwordHash(password, salt),
              salt,
              role,
              unit,
              block
            )
            .run();
        } catch {
          return json({
            error: "Username already exists or account could not be created"
          }, 409, headers);
        }

        await env.DB.prepare(`
          INSERT INTO audit_logs
            (user_id, username, action)
          VALUES (?, ?, ?)
        `)
          .bind(
            actor.id,
            actor.username,
            `created ${role}: ${username}`
          )
          .run();

        return json({
          ok: true,
          message: "User created successfully",
          user: {
            username,
            role,
            unit,
            block,
            status: "active"
          }
        }, 201, headers);
      }

      // ==================================================
      // ENABLE / DISABLE USER
      // ==================================================
      const statusMatch = pathname.match(
        /^\/api\/admin\/users\/(\d+)\/status$/
      );

      if (
        statusMatch &&
        req.method === "PATCH"
      ) {
        const targetId = Number(statusMatch[1]);

        const body = await req.json() as any;
        const status = String(body.status || "");

        // Database CHECK constraint permits active/disabled.
        if (!["active", "disabled"].includes(status)) {
          return json({
            error: "Status must be active or disabled"
          }, 400, headers);
        }

        const target = await env.DB.prepare(`
          SELECT id, username, role, block
          FROM users
          WHERE id = ?
        `)
          .bind(targetId)
          .first<any>();

        if (!mayManage(actor, target)) {
          return json({
            error: "You are not permitted to manage this account"
          }, 403, headers);
        }

        await env.DB.prepare(
          "UPDATE users SET status = ? WHERE id = ?"
        )
          .bind(status, targetId)
          .run();

        await env.DB.prepare(`
          INSERT INTO audit_logs
            (user_id, username, action)
          VALUES (?, ?, ?)
        `)
          .bind(
            actor.id,
            actor.username,
            `${status} account: ${target.username}`
          )
          .run();

        return json({
          ok: true,
          message: `Account ${status} successfully`
        }, 200, headers);
      }

      return json({
        error: "API route not found"
      }, 404, headers);

} catch (error) {
  console.error("MyDashboard API request failed:", {
    name: error instanceof Error ? error.name : "UnknownError",
    message: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : null
  });

  return json({
    error: "Internal server error"
  }, 500, headers);
}
  }
};
