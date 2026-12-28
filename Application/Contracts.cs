using System.Text.Json;
using Daftar.Domain;

namespace Daftar.Application;

public record FormInput(string Name, string Reviewer, string[] Files);
public record Change(int Index, string Path, string? Name, int Version, Guid? Analysis = null, string? Decision = null, string? Code = null, string? Classification = null, int? LedgerRuleId = null, int? LedgerAccountId = null);
public record Attachment(string Name, byte[] Bytes);
public record Upload(byte[] Bytes, int[] Sizes, string Columns);
public record Inventory(int Files, int Pages, int Detail, Row[] Rows, Dictionary<string, int>? Types = null, JsonElement? Analysis = null);
public record Row(string Kind, string Section, string Code, string Label, string Source, int Page, int Count)
{
    public string Key => JsonSerializer.Serialize(new[] { Kind, Section, Code, Label });
}
public interface IFormRepository
{
    List<FormInfo> List();
    FormInfo? Find(string id);
    (FormInfo Info, Inventory Inventory)? Read(string id);
    Attachment? FileFor(string id, int index);
    PaymentSnapshot? Payment(string id, long version, int index);
    void Insert(FormInfo info, Inventory inventory, Upload upload);
    void Commit(PayrollForm form);
}
public interface IAccountStore
{
    AccountTree Load();
    void Save(AccountTree state);
}
public interface IReportReader
{
    Task<Inventory> Read(Upload upload, CancellationToken token);
}
