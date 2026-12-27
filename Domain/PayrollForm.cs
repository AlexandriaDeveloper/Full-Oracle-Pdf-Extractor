namespace Daftar.Domain;

public sealed class InvalidChange(string message) : Exception(message);
public sealed class StaleVersion : Exception;

public record FormInfo(string Id, string Name, string Reviewer, string[] Files, int Count, long Version, string Updated, bool Deleted);
public record FormEdit(long Version, string Action, string? Name = null, string? Reviewer = null, int? Person = null,
                string? Employee = null, string? Code = null, string? Nid = null, long? Gross = null, long? Deduct = null, long? Net = null,
                long?[]? Items = null, long?[]? Summary = null);

public sealed class PayrollForm(FormInfo snapshot)
{
    public FormInfo Info { get; private set; } = snapshot;
    public bool Purged { get; private set; }
    public Correction? Change { get; private set; }

    private static string Required(string? value)
        => !string.IsNullOrWhiteSpace(value) && value.Trim().Length <= 160 ? value.Trim()
           : throw new InvalidChange("تحقق من اسم الاستمارة والمراجع.");

    public static PayrollForm Create(string name, string reviewer, string[] files, int count) =>
        new(new FormInfo(Guid.NewGuid().ToString("N"), Required(name), Required(reviewer), files, count, 1, DateTime.UtcNow.ToString("O"), false));

    public void Apply(FormEdit edit, PaymentSnapshot? payment = null)
    {
        if (Purged || edit.Version != Info.Version) throw new StaleVersion();
        Change = null;
        switch (edit.Action)
        {
            case "trash" when !Info.Deleted: Info = Info with { Deleted = true }; break;
            case "restore" when Info.Deleted: Info = Info with { Deleted = false }; break;
            case "purge" when Info.Deleted && edit.Name == Info.Name: Purged = true; break;
            case "rename" when !Info.Deleted:
                Info = Info with { Name = Required(edit.Name), Reviewer = Required(edit.Reviewer) };
                break;
            case "person" when !Info.Deleted && payment != null:
                Change = payment.Correct(edit);
                break;
            default: throw new InvalidChange("راجع حالة الاستمارة والعملية المطلوبة.");
        }
        Info = Info with { Version = Info.Version + 1, Updated = DateTime.UtcNow.ToString("O") };
    }
}
