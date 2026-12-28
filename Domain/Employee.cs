using System.Text.RegularExpressions;

namespace Daftar.Domain;

public record EmployeeIdentity(string Name, string Code, string? Nid);
public record CareerEntry(Guid? Id, string Kind, string Department, string Category, string? Contract,
    string Grade, DateOnly EffectiveDate, DateOnly? PromotionDate, string? DecisionNumber,
    Guid? CollegeId = null, Guid? DepartmentId = null, string? College = null, string? JobGroup = null);

public sealed record Employee(Guid Id, long Version, EmployeeIdentity Identity, IReadOnlyList<CareerEntry> History)
{
    public CareerEntry? At(DateOnly date) => History.Where(e => e.EffectiveDate <= date).MaxBy(e => e.EffectiveDate);

    public static Employee Create(EmployeeIdentity identity, CareerEntry entry) =>
        new Employee(Guid.NewGuid(), 0, Validate(identity), []).Record(entry);

    static string Required(string? value, int limit)
    {
        if (string.IsNullOrWhiteSpace(value) || value.Trim().Length > limit)
            throw new InvalidChange("راجع الاسم والقسم والدرجة والحقول المطلوبة.");
        return value.Trim();
    }

    static string Digits(string value) => string.Concat(value.Select(c => c is >= '٠' and <= '٩' ? (char)('0' + c - '٠') : c));
    static EmployeeIdentity Validate(EmployeeIdentity identity)
    {
        var code = Digits(Required(identity.Code, 32));
        code = Regex.Replace(code, @"^30200105\s*[-–—/]\s*(?=[0-9]+$)|(?<=^[0-9]+)\s*[-–—/]\s*30200105$", "");
        if (!Regex.IsMatch(code, @"\A[0-9]+(-[0-9]+)?\z")) throw new InvalidChange("راجع كود الموظف.");
        var nid = Digits(identity.Nid?.Trim() ?? "");
        if (!Regex.IsMatch(nid, @"\A[0-9]{14}\z"))
            throw new InvalidChange("الرقم القومي إلزامي ويتكون من 14 رقمًا.");
        return new(Required(identity.Name, 160), code, nid);
    }

    public Employee CorrectIdentity(EmployeeIdentity identity) =>
        this with { Identity = Validate(identity), Version = Version + 1 };

    public Employee Record(CareerEntry entry)
    {
        if (entry.Id.HasValue && !History.Any(x => x.Id == entry.Id)) throw new StaleVersion();
        if (entry.Kind is not ("position" or "promotion" or "change") || entry.EffectiveDate == default)
            throw new InvalidChange("اختر نوع الحركة وتاريخ بدء تنفيذها.");
        if ((entry.Kind == "promotion") != entry.PromotionDate.HasValue || entry.PromotionDate == DateOnly.MinValue)
            throw new InvalidChange("تاريخ الترقية مطلوب للترقيات فقط.");
        if (entry.Category == "staff" ? entry.Contract is not ("permanent" or "reward")
            : entry.Category != "faculty" || !string.IsNullOrWhiteSpace(entry.Contract))
            throw new InvalidChange("راجع فئة العامل ونوع التعيين.");
        Validate(Identity);
        CareerCatalog.Validate(entry);
        if (History.Any(x => x.Id != entry.Id && x.EffectiveDate == entry.EffectiveDate))
            throw new InvalidChange("توجد حركة تبدأ في نفس اليوم. عدّل الحركة الموجودة لتضمين تغييرات ذلك اليوم.");
        var decision = entry.DecisionNumber?.Trim();
        if (decision?.Length > 80) throw new InvalidChange("رقم القرار أطول من 80 حرفًا.");
        var saved = entry with
        {
            Id = entry.Id ?? Guid.NewGuid(),
            Department = Required(entry.Department, 160),
            Grade = Required(entry.Grade, 100),
            Contract = entry.Category == "staff" ? entry.Contract : null,
            DecisionNumber = string.IsNullOrEmpty(decision) ? null : decision
        };
        var history = History.Where(x => x.Id != saved.Id).Append(saved).OrderByDescending(x => x.EffectiveDate).ToArray();
        return this with { History = history, Version = Version + 1 };
    }
}
