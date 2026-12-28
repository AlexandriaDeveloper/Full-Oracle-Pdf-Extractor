using Daftar.Domain;
using Daftar.Application;
using Daftar.Infrastructure;
using System.Text.Json;
using Microsoft.Data.SqlClient;

static void Check(bool test, string reason)
{
    if (!test) throw new Exception(reason);
}
static void Reject<T>(Action action) where T : Exception
{
    try { action(); } catch (T) { return; }
    throw new Exception($"Expected {typeof(T).Name}");
}
// Only use a newly created, uniquely named test database.
var testName = "DaftarTest_" + Guid.NewGuid().ToString("N");
var connection = SqlServer.Local(testName);
using var master = SqlServer.Open(SqlServer.Local("master"));
new SqlCommand($"CREATE DATABASE [{testName}]", master).ExecuteNonQuery();
try
{
    using (var setup = SqlServer.Open(connection))
    {
        new SqlCommand(SqlServer.Schema, setup).ExecuteNonQuery();
        using var seed = new SqlCommand("INSERT INTO dbo.documents(kind,version,content) VALUES(N'rules',0,@tree)", setup);
        var tree = new AccountTree(["الاستحقاقات","الاستحقاقات / الأجر الوظيفي / عادي","الاستقطاعات",
            "الاستقطاعات / الاشتراكات","الاستقطاعات / الاشتراكات / سيجنال","الاستقطاعات / الاشتراكات / اتصالات جروب"],
            new Dictionary<string, string>(), 0);
        seed.Parameters.AddWithValue("@tree", JsonSerializer.Serialize(tree, JsonSerializerOptions.Web));
        seed.ExecuteNonQuery();
    }
    var staff = new EmployeeService(new SqlEmployeeRepository(connection));
    var college = staff.AddCollege(new("كلية أ"));
    var other = staff.AddCollege(new("كلية ب"));
    var dept = staff.AddDepartment(new("قسم أ", college.Id));
    var dept2 = staff.AddDepartment(new("قسم ب", other.Id));
    staff.AddDepartment(new("قسم أ", other.Id));
    Reject<InvalidChange>(() => staff.AddDepartment(new("قسم أ", college.Id)));
    Reject<InvalidChange>(() => staff.AddCollege(new(" كلية  أ ")));
    var identity = new EmployeeIdentity("اسم تجريبي", "30200105-001", "00000000000001");
    var first = new CareerEntry(null, "position", "قسم أ", "faculty", null, "أستاذ مساعد", new(2020, 1, 1), null, null, college.Id, dept.Id);
    Reject<InvalidChange>(() => staff.Save(new(null, 0, identity with { Nid = null }, first)));
    Reject<InvalidChange>(() => staff.Save(new(null, 0, identity, first with { DepartmentId = dept2.Id })));
    Reject<InvalidChange>(() => staff.Save(new(null, 0, identity, first with { Grade = "غير محدد" })));
    Check(CareerCatalog.Faculty.Length == 8 && CareerCatalog.Staff.SelectMany(g => g.Grades).Distinct().Count() == 13, "grade sets");
    foreach (var g in CareerCatalog.Faculty) Employee.Create(identity, first with { Grade = g, College = college.Name });
    var person = staff.Save(new(null, 0, identity, first));
    Check(person.Identity.Code == "001", "employee unit prefix");
    Reject<InvalidChange>(() => staff.Save(new(null, 0, identity with { Code = "02" }, first)));
    Reject<InvalidChange>(() => staff.Save(new(null, 0, identity with { Nid = null }, first)));
    var promotion = first with { Kind = "promotion", Grade = "أستاذ", EffectiveDate = new(2026, 4, 1), PromotionDate = new(2026, 3, 15), DecisionNumber = "10" };
    var promoted = staff.Save(new(person.Id, 1, null, promotion));
    Reject<StaleVersion>(() => staff.Save(new(person.Id, 1, identity, null)));
    Reject<InvalidChange>(() => staff.Save(new(person.Id, 2, null, promotion)));
    Reject<InvalidChange>(() => staff.Save(new(person.Id, 2, null, promotion with { EffectiveDate = new(2027, 1, 1), PromotionDate = null })));
    Reject<InvalidChange>(() => staff.Save(new(person.Id, 2, null, first with { EffectiveDate = new(2027, 1, 1), Contract = "reward" })));
    Check(staff.List(new(2019, 1, 1)).Single().Current == null, "no fabricated grade before first entry");
    Check(staff.List(new(2026, 3, 31)).Single().Current!.Grade == "أستاذ مساعد", "prior grade");
    Check(staff.List(new(2026, 4, 1)).Single().Current!.PromotionDate == promotion.PromotionDate, "promotion date persisted");
    var corrected = staff.Save(new(person.Id, 2, null, promoted.History.First() with { EffectiveDate = new(2026, 4, 10) }));
    Check(corrected.History.Count == 2 && corrected.At(new(2026, 4, 9))!.Grade == first.Grade, "edit in place");
    staff.Save(new(person.Id, 3, null, first with { Kind = "change", Grade = "أستاذ", DepartmentId = dept2.Id, CollegeId = other.Id, EffectiveDate = new(2027, 1, 1) }));
    Check(staff.List(new(2026, 4, 10)).Single().Current!.Department == "قسم أ", "historical department");
    Check(staff.List(new(2027, 1, 1)).Single().Current!.Department == "قسم ب", "transfer");
    var reward = first with { Category = "staff", Contract = "reward", JobGroup = "التخصصية", Grade = "الثالثة (ج)" };
    Reject<InvalidChange>(() => staff.Save(new(null, 0, new("عامل تجريبي", "002", "00000000000002"), reward with { Grade = "السادسة (ب)" })));
    Check(staff.List(new(2027, 1, 1)).Single().Current!.College == other.Name, "college transfer");
    var worker = staff.Save(new(null, 0, new("عامل تجريبي", "002", "00000000000002"), reward));
    staff.Save(new(worker.Id, 1, null, reward with { Kind = "change", Contract = "permanent", EffectiveDate = new(2024, 1, 1) }));
    Check(staff.List(new(2025, 1, 1)).Single(x => x.Employee.Id == worker.Id).Current!.Contract == "permanent", "staff contract");
    Console.WriteLine("Employee history passed.");

    var store = new SqlAccountStore(connection);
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
    Reject<InvalidChange>(() => service.Change(accept with { Code = "" }, newItems));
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

    var report = inventory with { Analysis = JsonSerializer.Deserialize<JsonElement>("""
        {"people":[{"summary":[{"section":"الاستقطاعات","label":"رسم","doc":0,"page":3}]},
                   {"summary":[{"section":"الاستقطاعات","label":"رسم","doc":0,"page":4}]}],
         "sheets":[{"doc":1,"sheetIndex":0,"headers":["الاسم","الاستحقاقات · بدل","الصافي","الاستقطاعات · رسم"]}]}
        """) };
    var expanded = AccountInventory.Expand(report);
    Check(expanded.Rows.Length == 5 && expanded.Rows[0] == rows[0] &&
        expanded.Rows[2] is { Kind: "كشف صرف", Page: 3, Count: 2, Code: "" } &&
        expanded.Rows[3].Kind == "Excel", "derive uncoded rows and preserve existing indices");
    service.Change(new(2, "الاستقطاعات", "رسم", 6, Decision: "accept", Code: ""), expanded);
    var restored = new AccountService(store).Current;
    Check(restored.Map[AccountInventory.Expand(report).Rows[2].Key] == "الاستقطاعات / رسم" &&
        !restored.Map.ContainsKey(expanded.Rows[4].Key), "reuse approved rule only for original source type");

    var addNode = new Change(-1, path, "تجريبي", restored.Version, Code: "٠٠١٠٠");
    Reject<InvalidChange>(() => service.Change(addNode with { Code = "1A" }, inventory));
    var manual = service.Change(addNode, inventory);
    Check(store.Load().Codes![path + " / تجريبي"] == "00100", "manual code preserves zeros");
    var update = new Change(-1, path + " / سيجنال", null, manual.Version, Decision: "code", Code: "00100");
    Reject<InvalidChange>(() => service.Change(update with { Path = "الاستقطاعات" }, inventory));
    Reject<InvalidChange>(() => service.Change(update with { Code = "12-34" }, inventory));
    service.Change(update, inventory);
    Reject<StaleVersion>(() => service.Change(update, inventory));
    var coded = store.Load();
    Check(coded.Codes![update.Path] == "00100" && coded.Map[rows[0].Key] == update.Path, "code edit preserves mapping");
    service.Change(update with { Version = coded.Version, Code = "" }, inventory);
    Check(!store.Load().Codes!.ContainsKey(update.Path), "clear only the reference code");

    var unclear = rows[0] with { Section = "استكمال غير مصنف", Label = "خدمة جديدة" };
    var uncertain = inventory with { Rows = [unclear] };
    var classify = new Change(0, path, "خدمة جديدة", store.Load().Version, Decision: "accept", Code: "00100");
    Reject<InvalidChange>(() => service.Change(classify, uncertain));
    Reject<InvalidChange>(() => service.Change(classify with { Classification = "الاستحقاقات" }, uncertain));
    Reject<InvalidChange>(() => service.Change(classify with { Classification = "الاستحقاقات", Path = "الاستحقاقات" }, inventory));
    service.Change(classify with { Classification = "الاستقطاعات" }, uncertain);
    var reviewed = store.Load();
    Check(reviewed.Map[unclear.Key] == path + " / خدمة جديدة", "manual section and parent keep source key");
    var second = inventory with { Rows = [unclear with { Label = "وصف ثان" }] };
    service.Change(new(0, path + " / خدمة جديدة", null, reviewed.Version, Classification: "الاستقطاعات"), second);
    Check(store.Load().Map[second.Rows[0].Key] == reviewed.Map[unclear.Key], "classify and link existing leaf");

    using (var fixture = SqlServer.Open(connection))
        new SqlCommand("""
            CREATE TABLE dbo.accounts(id int, code nvarchar(32), name nvarchar(80), parent_id int);
            CREATE TABLE dbo.account_mappings(id int,pdf_name nvarchar(80),oracle_code nvarchar(32),section nvarchar(20),account_id int);
            CREATE TABLE dbo.account_mapping_aliases(id int,mapping_id int,alias_name nvarchar(80));
            INSERT dbo.accounts VALUES(1,'0',N'فرع',NULL),(2,'00100',N'حساب',1);
            INSERT dbo.account_mappings VALUES(10,N'خدمة','00100','DEDUCTION',2),(11,N'معلق',NULL,'EARNING',NULL),
                (12,N'بند تجريبي',NULL,'EARNING',NULL),(13,N'خدمة أخرى',NULL,'DEDUCTION',2);
            INSERT dbo.account_mapping_aliases VALUES(20,10,N'اسم بديل');
            """,fixture).ExecuteNonQuery();
    var ledger = FacultyLedgerReader.Read(connection);
    Check(ledger.Rules.Length == 3 && ledger.Rules[0].Aliases.Single() == "اسم بديل", "read filtered ledger");
    Reject<InvalidChange>(() => Ledger.Create(ledger.Accounts, [ledger.Rules[0] with { AccountId = 1 }]));
    var beforeImport = store.Load();
    store.Save(beforeImport with { Ledger = ledger, Version = beforeImport.Version + 1 });
    var imported = new AccountService(store);
    var bind = new Change(-1, path + " / سيجنال", null, imported.Current.Version, Decision:"ledger", LedgerRuleId:10);
    Reject<InvalidChange>(() => imported.Change(bind with { Path = path }, inventory));
    Reject<InvalidChange>(() => imported.Change(bind with { Path = "الاستحقاقات / الأجر الوظيفي / عادي" }, inventory));
    imported.Change(bind, inventory);
    Reject<StaleVersion>(() => imported.Change(bind, inventory));
    imported.Change(bind with { LedgerRuleId = 11, LedgerAccountId = 2, Path = "", Version = imported.Current.Version },inventory);
    var afterImport = store.Load();
    Check(afterImport.Ledger!.Links[10] == bind.Path && afterImport.Ledger.Rules[1].AccountId == 2 &&
        afterImport.Map.SequenceEqual(beforeImport.Map) && afterImport.Nodes.SequenceEqual(beforeImport.Nodes), "SQL ledger isolation");
    var batchVersion = afterImport.Version;
    Reject<InvalidChange>(() => imported.Build(new(batchVersion, [new(13,path),new(10,path)])));
    Check(store.Load().Version == batchVersion && !imported.Current.Ledger!.Links.ContainsKey(13), "atomic batch rejection");
    Reject<InvalidChange>(() => imported.Build(new(batchVersion, [new(13,"الاستحقاقات")])));
    Reject<InvalidChange>(() => imported.Build(new(batchVersion, [new(13,path),new(13,path)])));
    var built = imported.Build(new(batchVersion, [new(13,path)]));
    Check(built.Version == batchVersion + 1 && built.Ledger!.Links[13] == path + " / خدمة أخرى" &&
        store.Load().Codes![path + " / خدمة أخرى"] == "00100" && built.Map.SequenceEqual(afterImport.Map), "batch create and bind");
    Reject<StaleVersion>(() => imported.Build(new(batchVersion,[new(13,path)])));
    var evidence = new Row("فردي","الاستقطاعات","00100","خدمة أخرى","0",1,1);
    var sampleTree = afterImport with { Map = new Dictionary<string,string> { [evidence.Key] = path + " / سيجنال" } };
    var preview = AccountService.Preview(sampleTree);
    Check(preview.Single(r => r.Id == 13).Target == path + " / سيجنال" &&
        preview.All(r => r.Id != 10), "existing approved links and exact evidence");
    Check(AccountService.Preview(sampleTree with { Rejected = [evidence.Key] }).Single(p=>p.Id==13).Review, "rejected item excluded");
    var dual = sampleTree;
    var applied = dual.ApplyBatch(new(dual.Version,[new(13,null),new(11,"الاستحقاقات")]),AccountService.Preview(dual));
    Check(applied.Version == dual.Version + 1 && applied.Ledger!.Links[13] == path + " / سيجنال" &&
        applied.Ledger.Links[11] == "الاستحقاقات / معلق", "mixed link and create in one version");
    var conflicting = evidence with { Kind = "إجماليات" };
    var ambiguous = sampleTree with { Map = new Dictionary<string,string>(sampleTree.Map) { [conflicting.Key] = path + " / اتصالات جروب" } };
    Check(AccountService.Preview(ambiguous).Single(r => r.Id == 13).Review, "conflicting paths need review");
    Console.WriteLine("Ledger import and binding passed.");

    var db = new SqlFormRepository(connection);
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
    Console.WriteLine("Domain, mapping and SQL Server lifecycle passed.");
}
finally
{
    SqlConnection.ClearAllPools();
    new SqlCommand($"DROP DATABASE [{testName}]", master).ExecuteNonQuery();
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
