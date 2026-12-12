
export interface Env {
  DB: D1Database;
  APP_ORIGIN?: string;
  BOOTSTRAP_SECRET?: string;
}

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

const cookie = (v: string, age: number) =>
  `ayodhya_session=${v}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${age}`;

async function hash(v: string) {
  const b = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(v)
  );
  return [...new Uint8Array(b)]
    .map(x => x.toString(16).padStart(2, "0"))
    .join("");
}

// Preserve the existing password hashing algorithm.
async function passHash(password: string, salt: string) {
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
      iterations: 210000,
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
      "Content-Type,X-Bootstrap-Secret",
    "Access-Control-Allow-Methods":
      "GET,POST,PATCH,OPTIONS",
    "Vary": "Origin"
  };
}

async function who(req: Request, env: Env) {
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
    WHERE s.token_hash = ?
      AND s.expires_at > datetime('now')
      AND u.status = 'active'
  `)
    .bind(await hash(token))
    .first<any>();
}

function canManageTarget(actor: any, target: any) {
  if (!actor || !target || actor.id === target.id) {
    return false;
  }

  if (target.role === "Super Admin") return false;

  if (actor.role === "Super Admin") {
    return true;
  }

  if (actor.role === "District Admin") {
    return [
      "Block Admin",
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
    const h = cors(req, env);
    const url = new URL(req.url);
    const p = url.pathname;

    if (req.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: h
      });
    }

    try {
      // Health check
      if (p === "/api/health") {
        return response({
          ok: true,
          service: "MyDashboard API",
          time: new Date().toISOString()
        }, 200, h);
      }

      // Initial Super Admin bootstrap
      if (
        p === "/api/auth/bootstrap" &&
        req.method === "POST"
      ) {
        if (
          !env.BOOTSTRAP_SECRET ||
          req.headers.get("X-Bootstrap-Secret") !==
            env.BOOTSTRAP_SECRET
        ) {
          return response({ error: "Not authorised" }, 401, h);
        }

        const b = await req.json() as any;

        if (
          !b.username ||
          !b.password ||
          String(b.password).length < 12
        ) {
          return response({
            error: "Username and password of at least 12 characters are required"
          }, 400, h);
        }

        const salt = crypto.randomUUID();

        try {
          await env.DB.prepare(`
            INSERT INTO users
              (username, password_hash, password_salt, role)
            VALUES (?, ?, ?, 'Super Admin')
          `)
            .bind(
              String(b.username).trim(),
              await passHash(String(b.password), salt),
              salt
            )
            .run();
        } catch {
          return response({
            error: "Username may already exist"
          }, 409, h);
        }

        return response({
          ok: true,
          message: "Administrator created"
        }, 201, h);
      }

      // Login
      if (
        p === "/api/auth/login" &&
        req.method === "POST"
      ) {
        const b = await req.json() as any;

        const u = await env.DB.prepare(`
          SELECT *
          FROM users
          WHERE username = ?
            AND status = 'active'
        `)
          .bind(String(b.username || "").trim())
          .first<any>();

        if (
          !u ||
          await passHash(
            String(b.password || ""),
            u.password_salt
          ) !== u.password_hash
        ) {
          return response({
            error: "Invalid User ID or password"
          }, 401, h);
        }

        const token =
          crypto.randomUUID() + crypto.randomUUID();

        const expires = new Date(
          Date.now() + 8 * 3600000
        ).toISOString().replace("T", " ").slice(0, 19);

        await env.DB.prepare(`
          INSERT INTO sessions
            (user_id, token_hash, expires_at)
          VALUES (?, ?, ?)
        `)
          .bind(u.id, await hash(token), expires)
          .run();

        await env.DB.prepare(`
          INSERT INTO audit_logs
            (user_id, username, action)
          VALUES (?, ?, ?)
        `)
          .bind(u.id, u.username, "login")
          .run();

        return response({
          ok: true,
          user: {
            id: u.id,
            username: u.username,
            role: u.role,
            unit: u.unit,
            block: u.block
          }
        }, 200, {
          ...h,
          "Set-Cookie": cookie(token, 28800)
        });
      }

      // Current user
      if (p === "/api/auth/me") {
        const u = await who(req, env);

        return u
          ? response({ user: u }, 200, h)
          : response({ error: "Unauthenticated" }, 401, h);
      }

      // Logout
      if (
        p === "/api/auth/logout" &&
        req.method === "POST"
      ) {
        const token = req.headers
          .get("Cookie")
          ?.match(/(?:^|; )ayodhya_session=([^;]+)/)?.[1];

        if (token) {
          await env.DB.prepare(
            "DELETE FROM sessions WHERE token_hash = ?"
          )
            .bind(await hash(token))
            .run();
        }

        return response({ ok: true }, 200, {
          ...h,
          "Set-Cookie": cookie("", 0)
        });
      }

      // Protected API routes
      if (p.startsWith("/api/")) {
        const actor = await who(req, env);

        if (!actor) {
          return response({
            error: "Unauthenticated"
          }, 401, h);
        }

        // List users within permitted scope
        if (
          p === "/api/admin/users" &&
          req.method === "GET"
        ) {
          let rows;

          if (
            ["Super Admin", "District Admin"].includes(actor.role)
          ) {
            rows = await env.DB.prepare(`
              SELECT
                id, username, role, unit, block,
                status, created_at
              FROM users
              ORDER BY username
            `).all();
          } else if (
            actor.role === "Block Admin" &&
            actor.block
          ) {
            rows = await env.DB.prepare(`
              SELECT
                id, username, role, unit, block,
                status, created_at
              FROM users
              WHERE block = ?
              ORDER BY username
            `)
              .bind(actor.block)
              .all();
          } else {
            return response({ error: "Forbidden" }, 403, h);
          }

          return response({
            users: rows.results
          }, 200, h);
        }

        // Create users according to hierarchy
        if (
          p === "/api/admin/users" &&
          req.method === "POST"
        ) {
          const b = await req.json() as any;

          const username = String(b.username || "").trim();
          const password = String(b.password || "");
          const requestedRole = String(b.role || "").trim();

          if (
            username.length < 3 ||
            username.length > 40 ||
            !/^[a-zA-Z0-9._-]+$/.test(username)
          ) {
            return response({
              error: "Username must be 3-40 characters and use letters, numbers, dots, underscores or hyphens"
            }, 400, h);
          }

          if (password.length < 12) {
            return response({
              error: "Password must contain at least 12 characters"
            }, 400, h);
          }

          let assignedBlock: string | null = null;

          if (actor.role === "Super Admin") {
            if (requestedRole !== "District Admin") {
              return response({
                error: "Super Admin can create District Admin accounts only"
              }, 403, h);
            }
          } else if (actor.role === "District Admin") {
            if (requestedRole !== "Block Admin") {
              return response({
                error: "District Admin can create Block Admin accounts only"
              }, 403, h);
            }

            assignedBlock = String(b.block || "").trim();

            if (!assignedBlock || assignedBlock.length > 100) {
              return response({
                error: "Select exactly one valid block"
              }, 400, h);
            }
          } else if (actor.role === "Block Admin") {
            if (
              !["Operator", "Viewer"].includes(requestedRole)
            ) {
              return response({
                error: "Block Admin can create Operator or Viewer accounts only"
              }, 403, h);
            }

            if (!actor.block) {
              return response({
                error: "Your account has no assigned block. Contact District Admin."
              }, 403, h);
            }

            assignedBlock = actor.block;
          } else {
            return response({ error: "Forbidden" }, 403, h);
          }

          const salt = crypto.randomUUID();

          try {
            await env.DB.prepare(`
              INSERT INTO users (
                username,
                password_hash,
                password_salt,
                role,
                unit,
                block,
                status
              )
              VALUES (?, ?, ?, ?, ?, ?, 'active')
            `)
              .bind(
                username,
                await passHash(password, salt),
                salt,
                requestedRole,
                assignedBlock,
                assignedBlock
              )
              .run();
          } catch {
            return response({
              error: "Username already exists or account could not be created"
            }, 409, h);
          }

          await env.DB.prepare(`
            INSERT INTO audit_logs
              (user_id, username, action)
            VALUES (?, ?, ?)
          `)
            .bind(
              actor.id,
              actor.username,
              `created ${requestedRole}: ${username}`
            )
            .run();

          return response({
            ok: true,
            message: "User created successfully",
            user: {
              username,
              role: requestedRole,
              unit: assignedBlock,
              block: assignedBlock,
              status: "active"
            }
          }, 201, h);
        }

        // Activate / deactivate users
        const statusMatch = p.match(
          /^\/api\/admin\/users\/(\d+)\/status$/
        );

        if (
          statusMatch &&
          req.method === "PATCH"
        ) {
          const targetId = Number(statusMatch[1]);
          const b = await req.json() as any;
          const status = String(b.status || "");

          if (!["active", "inactive"].includes(status)) {
            return response({
              error: "Status must be active or inactive"
            }, 400, h);
          }

          const target = await env.DB.prepare(`
            SELECT id, username, role, block
            FROM users
            WHERE id = ?
          `)
            .bind(targetId)
            .first<any>();

          if (!canManageTarget(actor, target)) {
            return response({
              error: "You are not permitted to manage this account"
            }, 403, h);
          }

          await env.DB.prepare(`
            UPDATE users
            SET status = ?
            WHERE id = ?
          `)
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

          return response({
            ok: true,
            message: `Account ${status} successfully`
          }, 200, h);
        }

        return response({
          error: "API route not found"
        }, 404, h);
      }

      return response({
        service: "MyDashboard API",
        health: "/api/health"
      }, 200, h);

    } catch (e) {
      return response({
        error: "Internal server error",
        detail: e instanceof Error
          ? e.message
          : "Unknown"
      }, 500, h);
    }
  }
};
