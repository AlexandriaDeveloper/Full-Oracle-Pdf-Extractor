using Daftar.Domain;
using Microsoft.Data.SqlClient;
using System.Data;

namespace Daftar.Infrastructure;

public static class FacultyLedgerReader
{
    public static Ledger Read(string connection)
    {
        using var db = SqlServer.Open(connection);
        using var tx = db.BeginTransaction(IsolationLevel.Serializable);
        using var cmd = new SqlCommand("""
            SELECT id,code,name,parent_id FROM dbo.accounts ORDER BY id;
            SELECT mapping_id,alias_name FROM dbo.account_mapping_aliases ORDER BY id;
            SELECT id,pdf_name,oracle_code,section,account_id FROM dbo.account_mappings ORDER BY id;
            """, db, tx);
        using var reader = cmd.ExecuteReader();
        var accounts = new List<LedgerAccount>();
        var aliases = new Dictionary<int, List<string>>();
        var rules = new List<LedgerRule>();
        while (reader.Read())
            accounts.Add(new(reader.GetInt32(0),reader.GetString(1),reader.GetString(2),reader.IsDBNull(3)? null : reader.GetInt32(3)));
        reader.NextResult();
        while (reader.Read())
        {
            var id = reader.GetInt32(0);
            if (!aliases.TryGetValue(id, out var names)) aliases[id] = names = [];
            names.Add(reader.GetString(1));
        }
        reader.NextResult();
        while (reader.Read())
        {
            var id = reader.GetInt32(0);
            var section = reader.GetString(3) switch
            {
                "EARNING" => "الاستحقاقات",
                "DEDUCTION" => "الاستقطاعات",
                _ => throw new InvalidDataException("Unknown section")
            };
            rules.Add(new(id,reader.GetString(1),reader.IsDBNull(2)? null : reader.GetString(2),
                section,reader.IsDBNull(4)? null : reader.GetInt32(4),aliases.GetValueOrDefault(id)?.ToArray() ?? []));
        }
        reader.Close();
        tx.Commit();
        return Ledger.Create(accounts.ToArray(), rules.ToArray());
    }
}
