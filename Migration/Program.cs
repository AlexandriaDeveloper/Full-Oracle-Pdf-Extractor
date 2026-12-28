using System.Data;
using System.Text.Json;
using Daftar.Application;
using Daftar.Domain;
using Daftar.Infrastructure;
using Microsoft.Data.SqlClient;
using Microsoft.Data.Sqlite;

if (args is ["faculty-preview"] or ["faculty-import"])
{
    FacultyImport.Run(args[0] == "faculty-import");
    return;
}
if (args is ["employees"])
{
    using var db = SqlServer.Open(SqlServer.Local());
    using var transaction = db.BeginTransaction();
    new SqlCommand(SqlEmployeeRepository.Schema, db, transaction).ExecuteNonQuery();
    transaction.Commit();
    Console.WriteLine("Employee schema ready.");
    return;
}
if (args.Length != 1 || args[0] is not ("check" or "import" or "verify" or "refresh-examples"))
    throw new ArgumentException("Run from the project root: check | import | verify | refresh-examples | employees");
var mode = args[0];
var data = Path.GetFullPath("data");
var inventory = File.ReadAllText(Path.Combine(data, "inventory.json"));
var examples = JsonSerializer.Deserialize<Inventory>(inventory, JsonSerializerOptions.Web)!;
if (examples.Rows is null) throw new InvalidDataException("Invalid inventory");
if (mode == "refresh-examples")
{
    using var sql = SqlServer.Open(SqlServer.Local());
    using var update = new SqlCommand("UPDATE dbo.documents SET content=@content,version=version+1 WHERE kind=N'inventory'", sql);
    update.Parameters.Add("@content", SqlDbType.NVarChar, -1).Value = inventory;
    if (update.ExecuteNonQuery() != 1) throw new InvalidOperationException("Missing inventory.");
    Console.WriteLine($"Updated example catalog: {examples.Rows.Length} rows");
    return;
}
var rules = File.ReadAllText(Path.Combine(data, "rules.json"));
var tree = JsonSerializer.Deserialize<AccountTree>(rules, JsonSerializerOptions.Web)!;
Console.WriteLine($"Rules: {tree.Nodes.Count} nodes, {tree.Map.Count} mappings, version {tree.Version}; example entries: {examples.Rows.Length}");
using var source = new SqliteConnection(new SqliteConnectionStringBuilder
{
    DataSource = Path.Combine(data, "forms.sqlite"),
    Mode = SqliteOpenMode.ReadOnly,
    Pooling = false
}.ToString());
source.Open();
using var snapshot = source.BeginTransaction(deferred: true);
SqliteCommand Source(string query) => new(query, source, snapshot);
using (var check = Source("PRAGMA integrity_check"))
    if (!Equals(check.ExecuteScalar(), "ok")) throw new InvalidDataException("SQLite integrity check failed.");
using (var fk = Source("PRAGMA foreign_key_check"))
    if (fk.ExecuteScalar() != null) throw new InvalidDataException("Orphan attachment.");
using (var master = SqlServer.Open(SqlServer.Local("master")))
{
    using var find = new SqlCommand("SELECT COUNT(*) FROM sys.databases WHERE name=N'DaftarPayroll'", master);
    var exists = Convert.ToInt32(find.ExecuteScalar()) > 0;
    Console.WriteLine($"SQL Server {master.ServerVersion}, target exists: {exists}");
    if (mode == "check") return;
    if (mode == "import")
    {
        if (exists) throw new InvalidOperationException("Destination already exists. No changes made.");
        new SqlCommand("CREATE DATABASE [DaftarPayroll]", master).ExecuteNonQuery();
    }
}
using var target = SqlServer.Open(SqlServer.Local());
using var tx = target.BeginTransaction(IsolationLevel.Serializable);
SqlCommand Sql(string text) => new(text, target, tx);
const string forms = "SELECT id,name,reviewer,files,employees,version,updated,deleted,inventory FROM forms ORDER BY id";
const string attachments = "SELECT form_id,position,content FROM attachments ORDER BY form_id,position";
if (mode == "import")
{
    Sql(SqlServer.Schema).ExecuteNonQuery();
    using (var rows = Source(forms).ExecuteReader())
        while (rows.Read())
        {
            using var insert = Sql("INSERT INTO dbo.forms(id,name,reviewer,files,employees,version,updated,deleted,inventory) VALUES(@id,@name,@reviewer,@files,@employees,@version,@updated,@deleted,@inventory)");
            for (int i = 0; i < rows.FieldCount; i++)
            {
                var param = "@" + rows.GetName(i);
                if (i is 3 or 8) insert.Parameters.Add(param, SqlDbType.NVarChar, -1).Value = rows.GetString(i);
                else insert.Parameters.AddWithValue(param, rows.GetValue(i));
            }
            insert.ExecuteNonQuery();
        }
    using (var rows = Source(attachments).ExecuteReader())
        while (rows.Read())
        {
            using var insert = Sql("INSERT INTO dbo.attachments(form_id,position,content) VALUES(@id,@index,@file)");
            insert.Parameters.AddWithValue("@id", rows.GetString(0));
            insert.Parameters.AddWithValue("@index", rows.GetInt32(1));
            insert.Parameters.Add("@file", SqlDbType.VarBinary, -1).Value = rows.GetValue(2);
            insert.ExecuteNonQuery();
        }
    foreach (var (kind, v, text) in new[] { ("rules", tree.Version, rules), ("inventory", 1, inventory) })
    {
        using var insert = Sql("INSERT INTO dbo.documents(kind,version,content) VALUES(@kind,@v,@text)");
        insert.Parameters.AddWithValue("@kind", kind);
        insert.Parameters.AddWithValue("@v", v);
        insert.Parameters.Add("@text", SqlDbType.NVarChar, -1).Value = text;
        insert.ExecuteNonQuery();
    }
}
long employees = 0, bytes = 0;
int formCount = 0, attachmentCount = 0, expected = 0;
foreach (var query in new[] { forms, attachments })
{
    using var before = Source(query).ExecuteReader();
    using var after = Sql(query.Replace(" FROM ", " FROM dbo.")).ExecuteReader();
    while (before.Read())
    {
        if (!after.Read()) throw new InvalidDataException("Missing row");
        for (var i = 0; i < before.FieldCount; i++)
        {
            bool same = before.GetValue(i) switch
            {
                byte[] blob => blob.AsSpan().SequenceEqual((byte[])after.GetValue(i)),
                long n => n == Convert.ToInt64(after.GetValue(i)),
                var value => Equals(value, after.GetValue(i))
            };
            if (!same) throw new InvalidDataException("Mismatch: " + before.GetName(i));
        }
        if (query == forms)
        {
            formCount++;
            using var doc = JsonDocument.Parse(after.GetString(8));
            int count = doc.RootElement.GetProperty("analysis").GetProperty("people").GetArrayLength();
            if (count != after.GetInt32(4)) throw new InvalidDataException("Invalid payment count");
            employees += count;
            expected += JsonSerializer.Deserialize<string[]>(after.GetString(3))!.Length;
        }
        else
        {
            attachmentCount++; bytes += ((byte[])after[2]).Length;
        }
    }
    if (after.Read()) throw new InvalidDataException("Unexpected destination row.");
}
if (expected != attachmentCount || !Equals(Sql("SELECT content FROM dbo.documents WHERE kind=N'rules'").ExecuteScalar(), rules)
    || !Equals(Sql("SELECT content FROM dbo.documents WHERE kind=N'inventory'").ExecuteScalar(), inventory))
    throw new InvalidDataException("Attachment or configuration mismatch.");
tx.Commit();
Console.WriteLine($"Verified every column and byte: forms={formCount}, payments={employees}, attachments={attachmentCount}, bytes={bytes}");
