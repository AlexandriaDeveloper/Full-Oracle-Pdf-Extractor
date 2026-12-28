using Daftar.Domain;
using System.Text.RegularExpressions;
namespace Daftar.Application;

public sealed class PayrollService(IFormRepository forms, IReportReader reader)
{
    public List<FormInfo> List() => forms.List();
    public (FormInfo Info, Inventory Inventory)? Read(string id) => forms.Read(id);
    public Attachment? FileFor(string id, int index) => forms.FileFor(id, index);
    public void Change(string id, FormEdit command)
    {
        var form = new PayrollForm(forms.Find(id) ?? throw new StaleVersion());
        var payment = command.Action == "person" && command.Person is int index
            ? forms.Payment(id, command.Version, index) : null;
        form.Apply(command, payment);
        forms.Commit(form);
    }

    public async Task<(Inventory Inventory, FormInfo? Saved)> Analyze(Upload upload, FormInput? input, CancellationToken token)
    {
        if (upload.Bytes.Length is < 5 or > 26214400 || upload.Sizes.Length is < 1 or > 20 ||
           upload.Sizes.Any(n => n < 5) || upload.Sizes.Sum(n => (long)n) != upload.Bytes.Length ||
           upload.Columns.Length > 2048 || upload.Columns != "" && !Regex.IsMatch(upload.Columns,
            @"\A[0-9]{1,3}(:[0-9]{1,3}){4}(;[0-9]{1,3}(:[0-9]{1,3}){4})*\z"))
            throw new InvalidChange("راجع حجم الملفات واختيار الأعمدة.");
        if (input != null && input.Files?.Length != upload.Sizes.Length) throw new InvalidChange("راجع عدد المرفقات.");
        var offset = 0;
        for (var i = 0; i < upload.Sizes.Length; i++)
        {
            var ext = upload.Bytes.AsSpan(offset, 5).SequenceEqual("%PDF-"u8) ? ".pdf" :
                upload.Bytes.AsSpan(offset, 4).SequenceEqual("PK\x03\x04"u8) ? ".xlsx" : null;
            if (ext == null) throw new InvalidChange("الملف غير صالح. اختر PDF أو XLSX.");
            if (input != null)
            {
                var name = input.Files[i];
                if (string.IsNullOrWhiteSpace(name) || name.Length > 255 || Path.GetFileName(name) != name ||
                    !name.EndsWith(ext, StringComparison.OrdinalIgnoreCase)) throw new InvalidChange("راجع أسماء الملفات وامتداداتها.");
            }
            offset += upload.Sizes[i];
        }
        var result = await reader.Read(upload, token);
        var analysis = result.Analysis!.Value;
        var employeeCount = analysis.GetProperty("people").GetArrayLength();
        // An Excel preview must stay available for manual column selection.
        var hasExcel = analysis.TryGetProperty("sheets", out var sheets) && sheets.EnumerateArray().Any(sheet =>
            sheet.GetProperty("rows").GetArrayLength() > 0 ||
            sheet.GetProperty("preview").EnumerateArray().Any(row =>
                row.EnumerateArray().Any(cell => !string.IsNullOrWhiteSpace(cell.GetString()))));
        if (employeeCount == 0 && !hasExcel)
            throw new InvalidChange(analysis.GetProperty("covers").GetArrayLength() > 0
                ? "الكافر وحده لا يكفي. أضف ملف صرف يحتوي على بيانات الموظفين."
                : "لم نتمكن من قراءة بيانات الصرف. أضف كشف صرف أو بيانًا فرديًا أو ملف Excel قابلًا للقراءة.");
        if (input == null) return (result, null);
        var form = PayrollForm.Create(input.Name, input.Reviewer, input.Files, employeeCount);
        forms.Insert(form.Info, result, upload);
        return (result, form.Info);
    }
}

public sealed class AccountService(IAccountStore store)
{
    private readonly object gate = new();
    public AccountTree Current { get; private set; } = store.Load();
    public static TreeProposal[] Preview(AccountTree tree)
    {
        var evidence = new List<ApprovedItem>();
        foreach (var (key, path) in tree.Map)
        {
            var fields = System.Text.Json.JsonSerializer.Deserialize<string[]>(key);
            if (fields is [_, var section, var code, var name])
                evidence.Add(new(section, code, name, path));
        }
        var rejected = new List<(string Section, string Code, string Name)>();
        foreach (var key in tree.Rejected ?? [])
        {
            if (System.Text.Json.JsonSerializer.Deserialize<string[]>(key) is [_, var section, var code, var name])
                rejected.Add((section,code,name));
        }
        return tree.Propose(evidence.ToArray(), rejected);
    }

    public AccountTree Build(TreeBatch batch)
    {
        lock (gate)
        {
            var next = Current.ApplyBatch(batch, Preview(Current));
            store.Save(next);
            return Current = next;
        }
    }

    public AccountTree Change(Change edit, Inventory source)
    {
        lock (gate)
        {
            AccountKey? key = null;
            if (edit.Index != -1)
            {
                if (edit.Index < 0 || edit.Index >= source.Rows.Length) throw new InvalidChange("البند غير موجود.");
                var r = source.Rows[edit.Index];
                key = new AccountKey(r.Section, r.Key, !string.IsNullOrWhiteSpace(r.Code)).Classify(edit.Classification);
            }
            var next = edit.Decision switch
            {
                "ledger" when key is null => Current.BindLedger(edit.Version, edit.LedgerRuleId, edit.Path, edit.LedgerAccountId),
                "code" when key is null => Current.ChangeCode(edit.Version, edit.Path, edit.Code),
                null => Current.Revise(edit.Version, edit.Path, edit.Name, key, edit.Code),
                _ => Current.Decide(edit.Version, key ?? throw new InvalidChange("اختر بندًا من الملف."),
                    edit.Decision, edit.Path, edit.Name, edit.Code)
            };
            store.Save(next);
            return Current = next;
        }
    }
}
