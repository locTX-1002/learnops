// Sinh khóa, mật khẩu và chuỗi kết nối cho lần deploy đầu tiên, ghi ra 5 file để dán vào Neon, Render và GitHub.
//   node scripts/trien-khai/tao-cau-hinh.mjs <thư mục mới, ngoài repo>
// Script hỏi chuỗi kết nối chủ DB của Neon, không gửi gì ra mạng và không in bí mật ra màn hình.
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";

const FILL = "DIEN_SAU";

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

const target = process.argv[2] ? resolve(process.argv[2]) : fail("Cách dùng: node tao-cau-hinh.mjs <thư mục mới, ngoài repo>");
if (existsSync(target)) fail(`${target} đã có. Script không ghi đè, vì đổi khóa sẽ làm hỏng bản đang chạy.`);
if (!existsSync(dirname(target))) fail(`Chưa có thư mục ${dirname(target)}.`);
if (isInsideGitRepo(dirname(target))) fail("Thư mục này nằm trong một repo git, bí mật có thể bị commit. Chọn chỗ khác.");

const prompt = createInterface({ input: process.stdin, output: process.stdout });
const answer = (await prompt.question("Dán chuỗi kết nối của Neon (postgresql://...), Connection pooling TẮT: ")).trim();
prompt.close();

let owner;
try {
  owner = new URL(answer);
} catch {
  fail("Chuỗi kết nối không đúng dạng postgresql://...");
}
if (!/^postgres(ql)?:$/.test(owner.protocol) || !owner.password) fail("Cần chuỗi postgresql:// có cả mật khẩu.");
if (owner.hostname.includes("-pooler")) fail('Host có "-pooler". Tắt "Connection pooling" trong Neon rồi chép lại.');

const database = decodeURIComponent(owner.pathname.slice(1));
const host = owner.hostname;
// base64url chỉ có chữ, số, "-", "_": dán vào SQL, URL hay chuỗi Npgsql đều không phải thoát ký tự.
const password = () => randomBytes(32).toString("base64url");
const key = () => randomBytes(32).toString("base64");
const roles = Object.fromEntries(["learnops_api", "learnops_bff", "learnops_job", "learnops_backup"].map((role) => [role, password()]));
const npgsql = (role) => `Host=${host};Port=5432;Database=${database};Username=${role};Password=${roles[role]};SSL Mode=VerifyFull`;
const uri = (role) => `postgresql://${role}:${roles[role]}@${host}/${encodeURIComponent(database)}`;

const internalKey = randomBytes(32).toString("base64url");
const emailContentKey = key();
const signingKey = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .trim()
  .replaceAll("\n", "\\n");
// Chủ DB sửa được mọi bảng, nên luôn kiểm chứng chỉ máy chủ, dù chuỗi Neon đưa chỉ ghi sslmode=require.
const ownerUri = `postgresql://${owner.username}:${owner.password}@${owner.host}${owner.pathname}?sslmode=verify-full&sslrootcert=system`;
const lines = (values) => Object.entries(values).map(([name, value]) => `${name}=${value}\n`).join("");

const files = {
  "1-neon.sql": Object.entries(roles).map(([role, value]) => `ALTER ROLE ${role} PASSWORD '${value}';\n`).join(""),
  "2-render-api.env": lines({
    ConnectionStrings__Api: npgsql("learnops_api"),
    INTERNAL_API_KEY: internalKey,
    Auth__JwtSigningKey: signingKey,
    Auth__CodeHmacKey: key(),
    EMAIL_CONTENT_KEY: emailContentKey,
    Turnstile__SecretKey: FILL,
    EMAIL_FROM: FILL,
    RESEND_API_KEY: FILL,
    OPS_ALERT_EMAIL: FILL,
    App__PublicUrl: FILL,
  }),
  "3-render-web.env": lines({
    BFF_DATABASE_URL: `${uri("learnops_bff")}?sslmode=verify-full`,
    BFF_SESSION_KEY: key(),
    INTERNAL_API_KEY: internalKey,
    API_BASE_URL: FILL,
    APP_BASE_URL: FILL,
    TURNSTILE_SITE_KEY: FILL,
  }),
  "4-github-secrets.env": lines({
    JOB_DATABASE: npgsql("learnops_job"),
    EMAIL_CONTENT_KEY: emailContentKey,
    EMAIL_FROM: FILL,
    RESEND_API_KEY: FILL,
    OPS_ALERT_EMAIL: FILL,
    HEALTHCHECKS_JOB_URL: FILL,
    BACKUP_DATABASE: `${uri("learnops_backup")}?sslmode=verify-full&sslrootcert=system`,
    BACKUP_AGE_RECIPIENT: FILL,
    BACKUP_S3_ENDPOINT: FILL,
    BACKUP_S3_BUCKET: "learnops-backup",
    BACKUP_S3_ACCESS_KEY_ID: FILL,
    BACKUP_S3_SECRET_ACCESS_KEY: FILL,
    HEALTHCHECKS_BACKUP_URL: FILL,
  }),
  // Để riêng: các giá trị này nằm trong environment "production", chỉ nhánh main dùng được.
  "5-github-production.env": lines({
    OWNER_DATABASE: ownerUri,
    RENDER_API_DEPLOY_HOOK: FILL,
    RENDER_WEB_DEPLOY_HOOK: FILL,
  }),
};

mkdirSync(target, { mode: 0o700 });
for (const [name, content] of Object.entries(files)) writeFileSync(join(target, name), content, { mode: 0o600, flag: "wx" });
console.log(`Đã tạo 5 file trong ${target}. Chỗ ghi ${FILL} thì điền theo hướng dẫn. Giữ thư mục này ở nơi an toàn, không gửi cho ai.`);
