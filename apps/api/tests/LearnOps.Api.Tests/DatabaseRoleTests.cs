using Npgsql;

namespace LearnOps.Api.Tests;

// ADR-0002, ADR-0005: 3 user runtime và 1 user sao lưu, mỗi user chỉ có đúng quyền cần dùng.
public sealed class DatabaseRoleTests(DatabaseFixture database)
{
    private const string InsertBffSession =
        "INSERT INTO bff.sessions (id, cookie_hash, api_session_id, access_token_enc, access_expires_at, refresh_token_enc, created_at, last_seen_at) "
        + "VALUES (gen_random_uuid(), gen_random_uuid()::text::bytea, gen_random_uuid(), '', now(), '', now(), now())";

    private const string InsertOldJobRun =
        "INSERT INTO job_runs (id, job, started_at, finished_at, succeeded) "
        + "VALUES (gen_random_uuid(), 'cleanup', '2020-01-01', '2020-01-01', true)";

    [Theory]
    [InlineData("learnops_api", "SELECT count(*) FROM users")]
    [InlineData("learnops_job", "SELECT count(*) FROM users")]
    [InlineData("learnops_job", "DELETE FROM bff.sessions WHERE last_seen_at < now() - interval '30 days'")]
    [InlineData("learnops_job", "DELETE FROM activity_logs WHERE occurred_at < now() - interval '90 days'")]
    [InlineData("learnops_job", "DELETE FROM email_outbox WHERE created_at < now() - interval '30 days'")]
    [InlineData("learnops_api", "SELECT count(*) FROM job_runs")]
    [InlineData("learnops_job", InsertOldJobRun)]
    [InlineData("learnops_job", "DELETE FROM job_runs WHERE finished_at < '2021-01-01'")]
    [InlineData("learnops_job", "SELECT pg_database_size(current_database())")]
    [InlineData("learnops_backup", "SELECT count(*) FROM users")]
    [InlineData("learnops_backup", "SELECT count(*) FROM bff.sessions")]
    [InlineData("learnops_backup", "SELECT count(*) FROM migrations.history")]
    [InlineData("learnops_backup", InsertOldJobRun)]
    [InlineData("learnops_bff", InsertBffSession)]
    [InlineData("learnops_bff", "UPDATE bff.sessions SET token_version = token_version")]
    public async Task Lam_duoc_viec_cua_minh(string role, string sql) => await ExecuteAsync(role, sql);

    [Theory]
    [InlineData("learnops_api", "SELECT count(*) FROM bff.sessions")]
    [InlineData("learnops_api", "CREATE TABLE hack (id int)")]
    [InlineData("learnops_api", "DROP TABLE notes")]
    [InlineData("learnops_api", "SELECT count(*) FROM migrations.history")]
    [InlineData("learnops_api", "DELETE FROM activity_logs")]
    [InlineData("learnops_api", "DELETE FROM email_outbox")]
    [InlineData("learnops_api", InsertOldJobRun)]
    [InlineData("learnops_api", "UPDATE job_runs SET succeeded = true")]
    [InlineData("learnops_api", "DELETE FROM job_runs")]
    [InlineData("learnops_job", "UPDATE job_runs SET succeeded = true")]
    [InlineData("learnops_job", InsertBffSession)]
    [InlineData("learnops_job", "UPDATE bff.sessions SET token_version = 1")]
    [InlineData("learnops_job", "TRUNCATE users CASCADE")]
    [InlineData("learnops_job", "SELECT public.purge_trashed_roadmap_history(gen_random_uuid(), gen_random_uuid())")]
    [InlineData("learnops_backup", "UPDATE users SET display_name = display_name")]
    [InlineData("learnops_backup", "DELETE FROM notes")]
    [InlineData("learnops_backup", "UPDATE job_runs SET succeeded = true")]
    [InlineData("learnops_backup", "DELETE FROM job_runs")]
    [InlineData("learnops_backup", InsertBffSession)]
    [InlineData("learnops_backup", "CREATE TABLE hack (id int)")]
    [InlineData("learnops_bff", "SELECT count(*) FROM public.users")]
    [InlineData("learnops_bff", "CREATE TABLE bff.hack (id int)")]
    public async Task Bi_chan_khi_vuot_quyen(string role, string sql)
    {
        var error = await Assert.ThrowsAsync<PostgresException>(() => ExecuteAsync(role, sql));

        Assert.Equal(PostgresErrorCodes.InsufficientPrivilege, error.SqlState);
    }

    [Theory]
    [InlineData("public", "learnops_api")]
    [InlineData("bff", "learnops_bff")]
    public async Task Bang_co_cot_serial_tao_sau_nay_van_INSERT_duoc(string schema, string role)
    {
        var table = $"{schema}.seq_probe_{role}";
        await ExecuteOnAsync(database.OwnerConnectionString, $"CREATE TABLE {table} (id serial PRIMARY KEY, v int)");
        try
        {
            await ExecuteAsync(role, $"INSERT INTO {table} (v) VALUES (1)");
        }
        finally
        {
            await ExecuteOnAsync(database.OwnerConnectionString, $"DROP TABLE {table}");
        }
    }

    private Task ExecuteAsync(string role, string sql) =>
        ExecuteOnAsync(database.ConnectionStringFor(role), sql);

    private static async Task ExecuteOnAsync(string connectionString, string sql)
    {
        var ct = TestContext.Current.CancellationToken;
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync(ct);
        await using var command = new NpgsqlCommand(sql, connection);
        await command.ExecuteNonQueryAsync(ct);
    }
}
