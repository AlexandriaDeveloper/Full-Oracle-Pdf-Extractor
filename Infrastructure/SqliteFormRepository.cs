using Microsoft.Data.Sqlite;
using System.Text.Json;
using System.Text.Json.Nodes;
using Daftar.Domain;
using Daftar.Application;
namespace Daftar.Infrastructure;

public sealed class SqliteFormRepository : IFormRepository
{
    private readonly string connection;
    private static readonly JsonSerializerOptions Json = JsonSerializerOptions.Web;

    public SqliteFormRepository(string path)
    {
        connection = new SqliteConnectionStringBuilder { DataSource = path, ForeignKeys = true }.ToString();
        using var db = Open();
        using var cmd = db.CreateCommand();
        cmd.CommandText = """
            CREATE TABLE IF NOT EXISTS forms(
              id TEXT PRIMARY KEY, name TEXT NOT NULL, reviewer TEXT NOT NULL,
              files TEXT NOT NULL, employees INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1,
              updated TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, inventory TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS attachments(
              form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
              position INTEGER NOT NULL, content BLOB NOT NULL, PRIMARY KEY(form_id,position));
            """;
        cmd.ExecuteNonQuery();
    }

    private SqliteConnection Open()
    {
        var db = new SqliteConnection(connection);
        db.Open();
        return db;
    }


    public void Insert(FormInfo info, Inventory inventory, Upload upload)
    {
        var sizes = upload.Sizes;
        var body = upload.Bytes;
        using var db = Open();
        using var tx = db.BeginTransaction();
        using var cmd = db.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "INSERT INTO forms(id,name,reviewer,files,employees,updated,inventory) VALUES($id,$name,$reviewer,$files,$count,$now,$data)";
        cmd.Parameters.AddWithValue("$id", info.Id);
        cmd.Parameters.AddWithValue("$name", info.Name);
        cmd.Parameters.AddWithValue("$reviewer", info.Reviewer);
        cmd.Parameters.AddWithValue("$files", JsonSerializer.Serialize(info.Files));
        cmd.Parameters.AddWithValue("$count", info.Count);
        cmd.Parameters.AddWithValue("$now", info.Updated);
        cmd.Parameters.AddWithValue("$data", JsonSerializer.Serialize(inventory, Json));
        cmd.ExecuteNonQuery();
        int offset = 0;
        for (int i = 0; i < sizes.Length; i++)
        {
            var bytes = body.AsSpan(offset, sizes[i]);

            cmd.CommandText = "INSERT INTO attachments VALUES($id,$index,$bytes)";
            cmd.Parameters.Clear();
            cmd.Parameters.AddWithValue("$id", info.Id);
            cmd.Parameters.AddWithValue("$index", i);
            cmd.Parameters.AddWithValue("$bytes", bytes.ToArray());
            cmd.ExecuteNonQuery();
            offset += sizes[i];
        }
        tx.Commit();

    }
    private const string Fields = "id,name,reviewer,files,employees,version,updated,deleted";
    private static FormInfo Info(SqliteDataReader r) => new(r.GetString(0), r.GetString(1), r.GetString(2),
        JsonSerializer.Deserialize<string[]>(r.GetString(3))!, r.GetInt32(4), r.GetInt64(5), r.GetString(6), r.GetBoolean(7));

    public List<FormInfo> List()
    {
        using var db = Open();
        using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT " + Fields + " FROM forms ORDER BY updated DESC";
        using var reader = cmd.ExecuteReader();
        var rows = new List<FormInfo>();
        while (reader.Read()) rows.Add(Info(reader));
        return rows;
    }

    public (FormInfo Info, Inventory Inventory)? Read(string id)
    {
        using var db = Open();
        using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT " + Fields + ",inventory FROM forms WHERE id=$id AND deleted=0";
        cmd.Parameters.AddWithValue("$id", id);
        using var r = cmd.ExecuteReader();
        return r.Read() ? (Info(r), JsonSerializer.Deserialize<Inventory>(r.GetString(8), Json)!) : null;
    }

    public Attachment? FileFor(string id, int index)
    {
        using var db = Open();
        using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT files,content FROM attachments JOIN forms ON forms.id=form_id WHERE form_id=$id AND position=$index AND deleted=0";
        cmd.Parameters.AddWithValue("$id", id);
        cmd.Parameters.AddWithValue("$index", index);
        using var r = cmd.ExecuteReader();

        if (!r.Read()) return null;
        return new(JsonSerializer.Deserialize<string[]>(r.GetString(0))![index], (byte[])r[1]);
    }
    public FormInfo? Find(string id)
    {
        using var db = Open();
        using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT " + Fields + " FROM forms WHERE id=$id";
        cmd.Parameters.AddWithValue("$id", id);
        using var reader = cmd.ExecuteReader();
        return reader.Read() ? Info(reader) : null;
    }
    private static JsonNode Snapshot(SqliteConnection db, string id, long version)
    {
        using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT inventory FROM forms WHERE id=$id AND version=$v AND deleted=0";
        cmd.Parameters.AddWithValue("$id", id);
        cmd.Parameters.AddWithValue("$v", version);
        return cmd.ExecuteScalar() is string json ? JsonNode.Parse(json)! : throw new StaleVersion();
    }
    public PaymentSnapshot? Payment(string id, long version, int index)
    {
        using var db = Open();
        var rows = Snapshot(db, id, version)["analysis"]!["people"]!.AsArray();
        if (index < 0 || index >= rows.Count) return null;
        var row = rows[index]!;
        var cover = (int?)row["cover"];
        return new(index, (string)row["name"]!, (string)row["pay"]!, (string)row["nid"]!,
           row["items"]!.AsArray().Count, row["summary"]?.AsArray().Count ?? 0, cover,
           rows.Where((r, i) => i != index && (int?)r!["cover"] == cover).Select(r => (long?)r!["net"]).ToArray());
    }

    // Mutate only the known fields, preserving report-specific metadata in older snapshots.
    private static void Project(JsonNode analysis, Correction e)
    {
        var i = e.Index;
        var row = analysis["people"]![i]!;
        for (int j = 0; j < e.Items.Length; j++) row["items"]![j]!["amount"] = e.Items[j];
        for (int j = 0; j < e.Summary.Length; j++) row["summary"]![j]!["amount"] = e.Summary[j];
        if (e.IdentityChanged)
        {
            foreach (var sheet in analysis["sheets"]?.AsArray() ?? new JsonArray())
                foreach (var entry in sheet!["rows"]!.AsArray())
                    if ((int?)entry!["person"] == i) entry["person"] = null;
            row["identityEdited"] = true;
        }
        row["name"] = e.Name; row["nid"] = e.Nid; row["pay"] = e.Code;
        row["gross"] = e.Gross; row["deduct"] = e.Deduct; row["net"] = e.Net; row["edited"] = true;
        if (e.Cover is int c) analysis["covers"]![c]!["total"] = e.CoverTotal;
    }
    public void Commit(PayrollForm form)
    {
        var info = form.Info;
        using var db = Open();
        using var cmd = db.CreateCommand();
        cmd.Parameters.AddWithValue("$id", info.Id);
        cmd.Parameters.AddWithValue("$v", info.Version - 1);
        if (form.Purged)
        {
            cmd.CommandText = "DELETE FROM forms WHERE id=$id AND version=$v AND deleted=1";
        }
        else
        {
            var set = "name=$name,reviewer=$reviewer,deleted=$deleted,version=version+1,updated=$now";
            cmd.Parameters.AddWithValue("$name", info.Name);
            cmd.Parameters.AddWithValue("$reviewer", info.Reviewer);
            cmd.Parameters.AddWithValue("$deleted", info.Deleted);
            cmd.Parameters.AddWithValue("$now", info.Updated);
            if (form.Change is { } change)
            {
                var doc = Snapshot(db, info.Id, info.Version - 1);
                Project(doc["analysis"]!, change);
                cmd.Parameters.AddWithValue("$data", doc.ToJsonString());
                set += ",inventory=$data";
            }
            cmd.CommandText = "UPDATE forms SET " + set + " WHERE id=$id AND version=$v";
        }
        if (cmd.ExecuteNonQuery() != 1) throw new StaleVersion();
    }
}
