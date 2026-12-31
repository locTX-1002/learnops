// Xin quyền gửi mail bằng một tài khoản Gmail, gửi thử một thư cho chính nó, rồi ghi cấu hình ra file để dán vào Render.
//   node scripts/trien-khai/cap-quyen-gmail.mjs <file JSON tải từ Google Cloud> <địa chỉ Gmail> <file .env mới, ngoài repo>
// Chỉ xin quyền gmail.send (gửi, không đọc hộp thư). Không in bí mật ra màn hình.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";

const SCOPE = "https://www.googleapis.com/auth/gmail.send";
const WAIT_MS = 5 * 60_000;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function isInsideGitRepo(directory) {
  try {
    execFileSync("git", ["-C", directory, "rev-parse"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const [clientFile, address, outArg] = process.argv.slice(2);
if (!clientFile || !address || !outArg) fail("Cách dùng: node cap-quyen-gmail.mjs <file JSON của Google> <địa chỉ Gmail> <file .env mới, ngoài repo>");
if (!/^[^\s<>"@]+@[^\s<>"@]+$/.test(address)) fail("Địa chỉ Gmail chưa đúng dạng.");
const out = resolve(outArg);
if (existsSync(out)) fail(`${out} đã có. Đổi tên file khác để khỏi mất khóa cũ.`);
if (!existsSync(dirname(out))) fail(`Chưa có thư mục ${dirname(out)}.`);
if (isInsideGitRepo(dirname(out))) fail("Thư mục này nằm trong một repo git, bí mật có thể bị commit. Chọn chỗ khác.");

let client;
try {
  client = JSON.parse(readFileSync(clientFile, "utf8")).installed;
} catch {
  fail("Không đọc được file JSON tải từ Google Cloud.");
}
if (!client?.client_id || !client.client_secret) fail('File JSON không phải loại "Desktop app". Tạo lại OAuth client, chọn Application type là Desktop app.');

const base64url = (buffer) => buffer.toString("base64url");
const state = base64url(randomBytes(32));
const verifier = base64url(randomBytes(32));
const sameState = (value) => value.length === state.length && timingSafeEqual(Buffer.from(value), Buffer.from(state));

async function post(url, init) {
  const response = await fetch(url, { method: "POST", signal: AbortSignal.timeout(30_000), ...init });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = typeof body.error === "string" ? body.error : (body.error?.errors?.[0]?.reason ?? "");
    fail(`Google từ chối (${response.status} ${code}).`);
  }
  return body;
}

// Chỉ nghe ở 127.0.0.1, máy khác trong mạng không gọi vào được.
const server = createServer();
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const redirect = `http://127.0.0.1:${server.address().port}`;
const ask = new URL("https://accounts.google.com/o/oauth2/v2/auth");
ask.search = new URLSearchParams({
  client_id: client.client_id,
  redirect_uri: redirect,
  response_type: "code",
  scope: SCOPE,
  access_type: "offline",
  prompt: "consent",
  login_hint: address,
  state,
  code_challenge: base64url(createHash("sha256").update(verifier).digest()),
  code_challenge_method: "S256",
}).toString();
console.log(`Mở địa chỉ này trong trình duyệt, chọn đúng tài khoản Gmail rồi bấm cho phép:\n\n${ask}\n`);

const code = await new Promise((done) => {
  const timer = setTimeout(() => fail("Quá 5 phút chưa thấy cấp quyền. Chạy lại khi sẵn sàng."), WAIT_MS);
  server.on("request", (request, response) => {
    const query = new URL(request.url, redirect).searchParams;
    const valid = sameState(query.get("state") ?? "");
    response.writeHead(valid ? 200 : 404, { "content-type": "text/plain; charset=utf-8" });
    response.end(valid ? "Xong. Bạn đóng tab này và quay lại cửa sổ lệnh." : "");
    if (!valid) return;
    clearTimeout(timer);
    if (query.get("error")) fail("Bạn chưa cho phép, hoặc Google từ chối. Chưa ghi gì ra file.");
    done(query.get("code"));
  });
});
server.close();
server.closeAllConnections();

const token = await post("https://oauth2.googleapis.com/token", {
  body: new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: client.client_id,
    client_secret: client.client_secret,
    redirect_uri: redirect,
    code_verifier: verifier,
  }),
});
if (!token.refresh_token) fail("Google không trả khóa dùng lâu dài. Vào myaccount.google.com/permissions gỡ quyền của ứng dụng rồi chạy lại.");
if (!(token.scope ?? "").split(" ").includes(SCOPE)) fail("Quyền gửi thư chưa được tick ở màn hình cho phép. Chạy lại và tick ô đó.");

const from = `LearnOps <${address}>`;
const mail = [
  `From: ${from}`,
  `To: ${address}`,
  `Subject: =?utf-8?B?${Buffer.from("LearnOps gửi thử").toString("base64")}?=`,
  "MIME-Version: 1.0",
  "Content-Type: text/plain; charset=utf-8",
  "Content-Transfer-Encoding: base64",
  "",
  Buffer.from("LearnOps đã gửi được mail bằng tài khoản này.").toString("base64"),
].join("\r\n");
await post("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
  headers: { authorization: `Bearer ${token.access_token}`, "content-type": "application/json" },
  body: JSON.stringify({ raw: base64url(Buffer.from(mail)) }),
});

const values = {
  EMAIL_PROVIDER: "gmail",
  EMAIL_FROM: from,
  GMAIL_CLIENT_ID: client.client_id,
  GMAIL_CLIENT_SECRET: client.client_secret,
  GMAIL_REFRESH_TOKEN: token.refresh_token,
};
writeFileSync(out, Object.entries(values).map(([name, value]) => `${name}=${value}\n`).join(""), { mode: 0o600, flag: "wx" });
console.log(`Đã gửi thư thử tới ${address} và ghi cấu hình vào ${out}. Không gửi file này cho ai.`);
