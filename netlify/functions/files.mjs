import { getStore } from "@netlify/blobs";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export default async (req, context) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const store = getStore("files");
  const url = new URL(req.url);
  const params = url.searchParams;

  try {
    // ========== POST — 上传文件 ==========
    if (req.method === "POST") {
      const body = await req.json();
      if (!body.data || !body.key) {
        return new Response(
          JSON.stringify({ ok: false, msg: "缺少 data 或 key" }),
          { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } }
        );
      }
      // body.data 是 base64 data URL (data:image/png;base64,xxxx)
      // body.key 是存储键 (如 screenshot_xxx 或 invoice_xxx)
      // body.contentType 可选
      await store.set(body.key, body.data);
      return new Response(
        JSON.stringify({ ok: true, key: body.key }),
        { headers: { ...CORS_HEADERS, "Content-Type": "application/json" } }
      );
    }

    // ========== GET — 下载文件 ==========
    if (req.method === "GET") {
      const key = params.get("key");
      if (!key) {
        return new Response(
          JSON.stringify({ ok: false, msg: "缺少 key 参数" }),
          { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } }
        );
      }
      const data = await store.get(key, { type: "text" });
      if (!data) {
        return new Response(
          JSON.stringify({ ok: false, msg: "文件不存在" }),
          { status: 404, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } }
        );
      }
      // raw=true: 返回二进制数据（用于 <img src="..."> 直接引用）
      if (params.get("raw") === "true") {
        const match = data.match(/^data:([^;]+);base64,(.+)$/);
        if (match) {
          const binary = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0));
          return new Response(binary, {
            headers: {
              ...CORS_HEADERS,
              "Content-Type": match[1],
              "Cache-Control": "public, max-age=86400",
            },
          });
        }
      }
      // 默认返回 JSON（含 base64 data URL，用于下载）
      return new Response(
        JSON.stringify({ ok: true, data }),
        { headers: { ...CORS_HEADERS, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ ok: false, msg: "不支持的请求方法" }),
      { status: 405, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("files function error:", err);
    return new Response(
      JSON.stringify({ ok: false, msg: "服务器错误: " + err.message }),
      { status: 500, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } }
    );
  }
};

export const config = {
  path: "/.netlify/functions/files",
};
