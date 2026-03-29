import { getStore } from "@netlify/blobs";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

const DEFAULT_PWD = "admin888";

async function getAdminPwd(configStore) {
  const pwd = await configStore.get("adminPassword", { type: "text" });
  return pwd || DEFAULT_PWD;
}

// 获取所有发票（遍历 store 中所有 key）
async function getAllInvoices(store) {
  const { blobs } = await store.list();
  if (!blobs.length) return [];
  const items = await Promise.all(
    blobs.map(async (b) => {
      const data = await store.get(b.key, { type: "json" });
      return data;
    })
  );
  return items.filter(Boolean);
}

export default async (req, context) => {
  // CORS preflight
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(req.url);
  const params = url.searchParams;
  const store = getStore("invoices");
  const configStore = getStore("config");

  try {
    // ========== 管理员登录 ==========
    if (params.get("action") === "login" && req.method === "POST") {
      const body = await req.json();
      const adminPwd = await getAdminPwd(configStore);
      const isFirst = adminPwd === DEFAULT_PWD;
      if (body.pwd !== adminPwd) {
        return json({ ok: false, msg: "密码错误" }, 401);
      }
      // 首次登录 — 设置新密码
      if (isFirst && body.newPwd) {
        if (!body.newPwd || body.newPwd.length < 6) {
          return json({ ok: false, msg: "新密码至少需要6位" }, 400);
        }
        await configStore.set("adminPassword", body.newPwd);
        return json({ ok: true, isFirst: true, msg: "密码设置成功" });
      }
      return json({ ok: true, isFirst, msg: "登录成功" });
    }

    // ========== 修改密码 ==========
    if (params.get("action") === "changepwd" && req.method === "POST") {
      const body = await req.json();
      const adminPwd = await getAdminPwd(configStore);
      if (body.oldPwd !== adminPwd) {
        return json({ ok: false, msg: "当前密码错误" }, 401);
      }
      if (!body.newPwd || body.newPwd.length < 6) {
        return json({ ok: false, msg: "新密码至少需要6位" }, 400);
      }
      await configStore.set("adminPassword", body.newPwd);
      return json({ ok: true, msg: "密码修改成功" });
    }

    // ========== 检查是否首次 ==========
    if (params.get("action") === "checkfirst" && req.method === "GET") {
      const adminPwd = await getAdminPwd(configStore);
      return json({ isFirst: adminPwd === DEFAULT_PWD });
    }

    // ========== GET — 获取发票 ==========
    if (req.method === "GET") {
      const all = await getAllInvoices(store);
      const user = params.get("user");
      if (user) {
        return json(all.filter((d) => d.user === user));
      }
      return json(all);
    }

    // ========== POST — 新增发票 ==========
    if (req.method === "POST") {
      const body = await req.json();
      if (!body.id || !body.user || !body.company || !body.taxNo) {
        return json({ ok: false, msg: "缺少必填字段" }, 400);
      }
      await store.setJSON(body.id, body);
      return json({ ok: true, id: body.id });
    }

    // ========== PUT — 更新发票 ==========
    if (req.method === "PUT") {
      const id = params.get("id");
      if (!id) return json({ ok: false, msg: "缺少 id" }, 400);
      const existing = await store.get(id, { type: "json" });
      if (!existing) return json({ ok: false, msg: "记录不存在" }, 404);
      const updates = await req.json();
      const updated = { ...existing, ...updates, id }; // id 不可变
      await store.setJSON(id, updated);
      return json({ ok: true });
    }

    // ========== DELETE — 删除发票 ==========
    if (req.method === "DELETE") {
      // 清除全部
      if (params.get("action") === "clear") {
        const all = await getAllInvoices(store);
        await Promise.all(all.map((d) => store.delete(d.id)));
        // 同时清除 files store 中的关联文件
        const fileStore = getStore("files");
        const { blobs: fileBlobs } = await fileStore.list();
        await Promise.all(fileBlobs.map((b) => fileStore.delete(b.key)));
        return json({ ok: true, msg: "已清除全部记录" });
      }
      // 删除单条
      const id = params.get("id");
      if (!id) return json({ ok: false, msg: "缺少 id" }, 400);
      // 删除关联文件
      const item = await store.get(id, { type: "json" });
      if (item) {
        const fileStore = getStore("files");
        if (item.screenshotKey) await fileStore.delete(item.screenshotKey);
        if (item.invoiceFileKey) await fileStore.delete(item.invoiceFileKey);
      }
      await store.delete(id);
      return json({ ok: true });
    }

    return json({ ok: false, msg: "不支持的请求方法" }, 405);
  } catch (err) {
    console.error("invoices function error:", err);
    return json({ ok: false, msg: "服务器错误: " + err.message }, 500);
  }
};

export const config = {
  path: "/.netlify/functions/invoices",
};
