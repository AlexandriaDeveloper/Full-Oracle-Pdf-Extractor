using Daftar.Domain;
using Daftar.Infrastructure;
using Microsoft.Data.SqlClient;
using System.Text.Json;

static class FacultyImport
{
    public static void Run(bool apply)
    {
        var ledger = FacultyLedgerReader.Read(SqlServer.Local("FacultyMedicineHR"));
        var connection = SqlServer.Local();
        var store = new SqlAccountStore(connection);
        var current = store.Load();
        Console.WriteLine($"Accounts {ledger.Accounts.Length}, rules {ledger.Rules.Length}, aliases {ledger.Rules.Sum(r=>r.Aliases.Length)}, pending {ledger.Rules.Count(r=>r.AccountId==null)}");
        Console.WriteLine($"Daftar v{current.Version}, nodes {current.Nodes.Count}, mappings {current.Map.Count}");
        if (current.Ledger != null)
        {
            Console.WriteLine("Already imported. Existing decisions retained.");
            return;
        }
        if (!apply) return;
        using var db = SqlServer.Open(connection);
        using var cmd = new SqlCommand("SELECT content FROM dbo.documents WHERE kind=N'rules' AND version=@version",db);
        cmd.Parameters.Add("@version", System.Data.SqlDbType.Int).Value = current.Version;
        var original = cmd.ExecuteScalar() as string ?? throw new InvalidOperationException("Version changed");
        Directory.CreateDirectory("backups");
        var file = Path.Combine("backups",$"rules-v{current.Version}-{DateTime.UtcNow:yyyyMMdd-HHmmss-fff}.json");
        using (var writer = new StreamWriter(new FileStream(file,FileMode.CreateNew))) writer.Write(original);
        var backup = File.ReadAllText(file);
        if (backup != original || JsonSerializer.Deserialize<AccountTree>(backup,JsonSerializerOptions.Web)?.Version != current.Version)
            throw new InvalidDataException("Backup mismatch");
        Console.WriteLine($"Verified {file}");
        var next = current with { Version = current.Version + 1, Ledger = ledger };
        store.Save(next);
        if (JsonSerializer.Serialize(next) != JsonSerializer.Serialize(store.Load()))
            throw new InvalidDataException("Read-back mismatch");
        Console.WriteLine($"Verified v{next.Version}");
    }
}
