import { readFile } from "node:fs/promises";
import path from "node:path";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Client } from "pg";
import type { TestProject } from "vitest/node";

const ROLE_PASSWORD = "chi-dung-trong-test";

declare module "vitest" {
  export interface ProvidedContext {
    bffConnectionString: string;
    ownerConnectionString: string;
  }
}

let container: StartedPostgreSqlContainer | undefined;

async function runSql(connectionString: string, sql: string): Promise<void> {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

function buildRoleUrl(baseUrl: string, role: string, password: string): string {
  const url = new URL(baseUrl);
  url.username = role;
  url.password = password;
  return url.toString();
}

export async function setup(project: TestProject): Promise<void> {
  const repoRoot = path.resolve(import.meta.dirname, "../../../..");
  const rolesSql = await readFile(path.join(repoRoot, "db/roles.sql"), "utf8");
  const bffSchemaSql = await readFile(path.join(repoRoot, "db/bff-schema.sql"), "utf8");

  // Dùng chung bản Postgres với API tests (DatabaseFixture.cs) và dựng quyền đúng như khi deploy.
  container = await new PostgreSqlContainer("postgres:18.7-alpine3.25")
    .withDatabase("learnops")
    .withUsername("learnops_owner")
    .withPassword(ROLE_PASSWORD)
    .start();

  const ownerConnectionString = container.getConnectionUri();
  await runSql(ownerConnectionString, rolesSql);
  await runSql(
    ownerConnectionString,
    ["learnops_api", "learnops_bff", "learnops_job"]
      .map((role) => `ALTER ROLE ${role} PASSWORD '${ROLE_PASSWORD}';`)
      .join("\n"),
  );
  await runSql(ownerConnectionString, bffSchemaSql);
  // Chạy lại roles.sql sau khi tạo bảng để chắc quyền và ALTER DEFAULT PRIVILEGES đúng khi chạy nhiều lần.
  await runSql(ownerConnectionString, rolesSql);

  const bffConnectionString = buildRoleUrl(ownerConnectionString, "learnops_bff", ROLE_PASSWORD);
  project.provide("ownerConnectionString", ownerConnectionString);
  project.provide("bffConnectionString", bffConnectionString);
}

export async function teardown(): Promise<void> {
  if (container) {
    await container.stop();
    container = undefined;
  }
}
