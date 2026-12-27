using System.Text.RegularExpressions;

namespace Daftar.Domain;

public record Correction(int Index, string Name, string Code, string Nid, long? Gross, long? Deduct, long? Net,
    long?[] Items, long?[] Summary, bool IdentityChanged, int? Cover, long? CoverTotal);

public record PaymentSnapshot(int Index, string Name, string Code, string Nid, int Items, int Summary,
    int? Cover, IReadOnlyList<long?> OtherNetAmounts)
{
    // All money values are in piastres. A missing amount is not a zero.
    public Correction Correct(FormEdit e)
    {
        if (e.Person != Index || string.IsNullOrWhiteSpace(e.Employee) || e.Employee.Length > 160 ||
           e.Nid is null || !Regex.IsMatch(e.Nid, @"\A(?:[0-9]{14})?\z") ||
           e.Code is null || !Regex.IsMatch(e.Code, @"\A(?:[0-9]+(?:-[0-9]+)?)?\z") || e.Code.Length > 32 ||
           e.Items?.Length != Items || e.Summary?.Length != Summary)
            throw new InvalidChange("راجع بيانات الموظف وعدد البنود والرقم القومي.");
        if (e.Items.Concat(e.Summary).Concat(new[] { e.Gross, e.Deduct, e.Net })
                .Any(x => x is <= -1000000000000000 or >= 1000000000000000))
            throw new InvalidChange("قيمة المبلغ خارج النطاق المقبول.");
        var code = Regex.Replace(e.Code, @"^30200105-|-30200105$", "");
        var name = e.Employee.Trim();
        var changed = Nid != e.Nid || Code != code || Name != name;
        var total = Cover == null || OtherNetAmounts.Any(x => x == null) ? null : e.Net + OtherNetAmounts.Sum();
        return new(Index, name, code, e.Nid, e.Gross, e.Deduct, e.Net, e.Items, e.Summary, changed, Cover, total);
    }
}
