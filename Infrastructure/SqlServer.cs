using Microsoft.Data.SqlClient;
using System.Data;
using System.Text.Json;
using Daftar.Application;
using Daftar.Domain;

namespace Daftar.Infrastructure;

public static class SqlServer
{
    public const string Database = "DaftarPayroll";
    public static string Local(string database = Database) => new SqlConnectionStringBuilder
    {
        DataSource = "lpc:.",
        InitialCatalog = database,
        IntegratedSecurity = true,
        Encrypt = SqlConnectionEncryptOption.Mandatory,
        TrustServerCertificate = true,
        ConnectTimeout = 10,
        ApplicationName = "Daftar"
    }.ConnectionString;

    public static SqlConnection Open(string connection)
    {
        var db = new SqlConnection(connection);
        try { db.Open(); return db; }
        catch { db.Dispose(); throw; }
    }

    public const string Schema = """
        CREATE TABLE dbo.forms(
          id nvarchar(32) COLLATE Latin1_General_100_BIN2 PRIMARY KEY,
          name nvarchar(160) NOT NULL, reviewer nvarchar(160) NOT NULL,
          files nvarchar(max) NOT NULL, employees int NOT NULL,
          version bigint NOT NULL DEFAULT 1, updated nvarchar(48) NOT NULL,
          deleted bit NOT NULL DEFAULT 0, inventory nvarchar(max) NOT NULL);
        CREATE TABLE dbo.attachments(
          form_id nvarchar(32) COLLATE Latin1_General_100_BIN2 NOT NULL REFERENCES dbo.forms(id) ON DELETE CASCADE,
          position int NOT NULL, content varbinary(max) NOT NULL, PRIMARY KEY(form_id,position));
        CREATE TABLE dbo.documents(
          kind nvarchar(32) PRIMARY KEY, version int NOT NULL, content nvarchar(max) NOT NULL);
        """ + "\n" + SqlEmployeeRepository.Schema;
}

public sealed class SqlAccountStore(string connection) : IAccountStore
{
    private T Read<T>(string kind)
    {
        using var db = SqlServer.Open(connection);
        using var cmd = new SqlCommand("SELECT content FROM dbo.documents WHERE kind=@kind", db);
        cmd.Parameters.Add("@kind", SqlDbType.NVarChar, 32).Value = kind;
        var json = cmd.ExecuteScalar() as string ?? throw new InvalidDataException("Missing SQL document: " + kind);
        return JsonSerializer.Deserialize<T>(json, JsonSerializerOptions.Web) ?? throw new InvalidDataException(kind);
    }

    public AccountTree Load() => Read<AccountTree>("rules");
    public Inventory Examples() => Read<Inventory>("inventory");
    public void Save(AccountTree state)
    {
        using var db = SqlServer.Open(connection);
        using var cmd = new SqlCommand("UPDATE dbo.documents SET content=@doc,version=@v WHERE kind=N'rules' AND version=@v-1", db);
        cmd.Parameters.Add("@doc", SqlDbType.NVarChar, -1).Value = JsonSerializer.Serialize(state, JsonSerializerOptions.Web);
        cmd.Parameters.Add("@v", SqlDbType.Int).Value = state.Version;
        if (cmd.ExecuteNonQuery() != 1) throw new StaleVersion();
    }
}
