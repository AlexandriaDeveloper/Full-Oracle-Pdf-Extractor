using Daftar.Domain;
using Daftar.Application;
using Daftar.Infrastructure;
using System.Text.Json;

static void Check(bool test, string reason)
{
    if (!test) throw new Exception(reason);
}
static void Reject<T>(Action action) where T : Exception
{
    try { action(); } catch (T) { return; }
    throw new Exception($"Expected {typeof(T).Name}");
}
var root = Directory.CreateTempSubdirectory("daftar-");
try
{
    var accountFile = Path.Combine(root.FullName, "test.json");
    var store = new JsonAccountStore(accountFile);
    var service = new AccountService(store);
    var rows = new Row[]{new("فردي","الاستقطاعات","100","سيجنال","0",1,1),
        new("فردي","الاستقطاعات","100","اتصالات جروب","0",1,1)};
    var inventory = new Inventory(1, 1, 1, rows);
    var path = "الاستقطاعات / الاشتراكات";
    Reject<InvalidChange>(() => service.Change(new(0, path, null, 0), inventory));
    Reject<InvalidChange>(() => service.Change(new(0, "الاستحقاقات / الأجر الوظيفي / عادي", null, 0), inventory));
    service.Change(new(0, path + " / سيجنال", null, 0), inventory);
    Reject<StaleVersion>(() => service.Change(new(1, path + " / اتصالات جروب", null, 0), inventory));
    service.Change(new(1, path + " / اتصالات جروب", null, 1), inventory);
    var map = store.Load().Map;
    Check(map.Count == 2 && map[rows[0].Key] != map[rows[1].Key], "reused account code");

    var newItems = inventory with { Rows = [rows[0] with { Label = "A" }, rows[1] with { Label = "B" }] };
    Change accept = new(0, path, "A1", 2, Decision: "accept", Code: "00100");
    Reject<InvalidChange>(() => service.Change(accept with { Path = "الاستحقاقات" }, newItems));
    Reject<InvalidChange>(() => service.Change(accept with { Code = "bad" }, newItems));
    service.Change(accept, newItems);
    Reject<StaleVersion>(() => service.Change(accept, newItems));
    Reject<InvalidChange>(() => service.Change(accept with { Index = 1, Version = 3 }, newItems));
    var reject = accept with { Decision = "reject", Index = 1, Version = 3 };
    service.Change(reject, newItems);
    Check(store.Load().Rejected!.Contains(newItems.Rows[1].Key), "persist rejection");
    service.Change(reject with { Decision = "restore", Version = 4 }, newItems);
    service.Change(accept with { Index = 1, Version = 5, Name = "B1" }, newItems);
    var saved = store.Load();
    Check(saved.Rejected!.Count == 0 && saved.Codes!.Count == 2 && newItems.Rows.All(r => saved.Codes[saved.Map[r.Key]] == "00100"), "distinct names with same edited code");

    var db = new SqliteFormRepository(Path.Combine(root.FullName, "test.sqlite"));
    var payroll = new PayrollService(db, new SampleReader());
    var upload = new Upload("%PDF-synthetic"u8.ToArray(), [14], "");
    var input = new FormInput("sample", "reviewer", ["test.pdf"]);
    Reject<InvalidChange>(() => payroll.Analyze(upload with { Sizes = [0] }, input, default).GetAwaiter().GetResult());
    var onlyCover = new PayrollService(db, new CoverReader());
    foreach (var save in new FormInput?[] { null, input })
        Reject<InvalidChange>(() => onlyCover.Analyze(upload, save, default).GetAwaiter().GetResult());
    Check(db.List().Count == 0, "cover alone must never be archived");
    var form = (await payroll.Analyze(upload, input, default)).Saved!;
    var id = form.Id;
    Check(db.FileFor(id, 0)!.Bytes.SequenceEqual(upload.Bytes), "attachment");
    var edit = new FormEdit(1, "person", Person: 0, Employee: "sample", Code: "30200105-001", Nid: "", Gross: 500, Deduct: 0, Net: 500, Items: [0], Summary: []);
    Reject<InvalidChange>(() => payroll.Change(id, edit with { Items = [] }));
    Reject<InvalidChange>(() => payroll.Change(id, edit with { Nid = "1" }));
    payroll.Change(id, edit);
    Reject<StaleVersion>(() => payroll.Change(id, edit));
    JsonElement Snapshot() => db.Read(id)!.Value.Inventory.Analysis!.Value;
    Check(Snapshot().GetProperty("people")[0].GetProperty("pay").GetString() == "001", "prefix");
    Check(Snapshot().GetProperty("covers")[0].GetProperty("total").GetInt64() == 500, "known zero");
    payroll.Change(id, edit with { Version = 2, Net = null });
    Check(Snapshot().GetProperty("covers")[0].GetProperty("total").ValueKind == JsonValueKind.Null, "unknown total");
    Reject<InvalidChange>(() => payroll.Change(id, new(3, "purge", "sample")));
    payroll.Change(id, new(3, "trash"));
    Check(db.Read(id) == null && db.FileFor(id, 0) == null, "hidden after trash");
    Reject<InvalidChange>(() => payroll.Change(id, new(4, "purge", "wrong")));
    payroll.Change(id, new(4, "restore"));
    Check(db.FileFor(id, 0) != null, "restore");
    payroll.Change(id, new(5, "trash"));
    payroll.Change(id, new(6, "purge", "sample"));
    Check(db.Find(id) == null, "purge");
    Console.WriteLine("Domain, mapping and SQLite lifecycle passed.");
}
finally
{
    Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
    root.Delete(true);
}
sealed class SampleReader : IReportReader
{
    public Task<Inventory> Read(Upload upload, CancellationToken token) => Task.FromResult(new Inventory(1, 1, 1, [], Analysis: JsonSerializer.Deserialize<JsonElement>("""
    {"people":[{"name":"sample","pay":"001","nid":"","items":[{"amount":1}],"summary":[],"cover":0},{"cover":0,"net":0}],"covers":[{}]}
    """)));
}
sealed class CoverReader : IReportReader
{
    public Task<Inventory> Read(Upload upload, CancellationToken token) => Task.FromResult(new Inventory(1, 1, 1, [], Analysis: JsonSerializer.Deserialize<JsonElement>("""
    {"people":[],"covers":[{}],"sheets":[]}
    """)));
}
