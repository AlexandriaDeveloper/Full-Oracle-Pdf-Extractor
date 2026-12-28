namespace Daftar.Domain;

public record College(Guid Id, string Name);
public record Department(Guid Id, Guid CollegeId, string Name);
public record JobGroup(string Name, string[] Grades);

public static class CareerCatalog
{
    // Civil Service Law 81/2016, annex tables 1–3. No eligibility or pay calculation.
    private static readonly string[] Levels = [
        "السادسة (ب)", "السادسة (أ)", "الخامسة (ب)", "الخامسة (أ)",
        "الرابعة (ب)", "الرابعة (أ)", "الثالثة (ج)", "الثالثة (ب)", "الثالثة (أ)",
        "الثانية (ب)", "الثانية (أ)", "الأولى (ب)", "الأولى (أ)"
    ];
    public static readonly JobGroup[] Staff = [
        new("التخصصية",Levels[6..]),
        new("الفنية",Levels[4..]),
        new("الكتابية",Levels[4..]),
        new("الحرفية",Levels[..11]),
        new("الخدمة المعاونة",Levels[..9])
    ];
    public static readonly string[] Faculty = ["معيد","مدرس مساعد","مدرس","أستاذ مساعد","أستاذ",
        "مدرس متفرغ","أستاذ مساعد متفرغ","أستاذ متفرغ"];

    public static string UnitName(string? value)
    {
        var name = string.Join(" ", (value ?? "").Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        return name.Length is > 0 and <= 160 ? name : throw new InvalidChange("أدخل اسمًا من حرف إلى 160 حرفًا.");
    }

    public static void Validate(CareerEntry e)
    {
        if (e.CollegeId is null || e.DepartmentId is null || string.IsNullOrWhiteSpace(e.College))
            throw new InvalidChange("اختر الكلية والقسم التابع لها.");
        if (e.Category == "faculty" ? !string.IsNullOrEmpty(e.JobGroup) || !Faculty.Contains(e.Grade)
            : !Staff.Any(group => group.Name == e.JobGroup && group.Grades.Contains(e.Grade)))
            throw new InvalidChange("اختر درجة معتمدة للفئة والمجموعة الوظيفية.");
    }
}
