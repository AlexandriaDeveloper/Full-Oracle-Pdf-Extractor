namespace Daftar.Domain;

public record AccountKey(string Section, string Key, bool HasCode = true)
{
    // Classification selects a destination, never rewrites the original source key.
    public AccountKey Classify(string? section)
    {
        if (section == null) return this;
        if (section is not ("الاستحقاقات" or "الاستقطاعات") ||
            (Section is "الاستحقاقات" or "الاستقطاعات" && Section != section))
            throw new InvalidChange("راجع طبيعة البند والقسم المحدد في التقرير.");
        return this with { Section = section };
    }
}
public partial record AccountTree(IReadOnlyList<string> Nodes, IReadOnlyDictionary<string, string> Map, int Version,
    IReadOnlyDictionary<string, string>? Codes = null, IReadOnlyList<string>? Rejected = null, Ledger? Ledger = null)
{
    public AccountTree BindLedger(int version, int? ruleId, string path, int? accountId = null)
    {
        if (version != Version) throw new StaleVersion();
        if (Ledger == null || ruleId == null) throw new InvalidChange("اختر بندًا من الدليل المحاسبي.");
        return this with { Ledger = accountId == null ? Ledger.Bind(ruleId.Value, path, this) : Ledger.Assign(ruleId.Value, accountId), Version = Version + 1 };
    }

    public AccountTree Decide(int version, AccountKey item, string decision, string parent, string? name, string? code)
    {
        if (version != Version) throw new StaleVersion();
        if (Map.ContainsKey(item.Key))
            throw new InvalidChange("البند مرتبط بالفعل.");
        var rejected = (Rejected ?? []).ToList();
        if (decision == "reject" && !rejected.Contains(item.Key))
        {
            rejected.Add(item.Key);
            return this with { Rejected = rejected, Version = Version + 1 };
        }
        if (decision == "restore" && rejected.Remove(item.Key))
            return this with { Rejected = rejected, Version = Version + 1 };
        if (!Nodes.Contains(item.Section) || decision != "accept" || rejected.Contains(item.Key) || parent is null ||
            !(parent == item.Section || parent.StartsWith(item.Section + " / ", StringComparison.Ordinal)))
            throw new InvalidChange("راجع حالة الاقتراح والقسم المختار.");
        var next = Revise(version, parent, name, null, ReferenceCode(code, item.HasCode));
        var path = next.Nodes[^1];
        var links = new Dictionary<string, string>(Map) { [item.Key] = path };
        return next with { Map = links };
    }

    private static string ReferenceCode(string? input, bool required = false)
    {
        var code = string.Concat((input ?? "").Trim().Select(c =>
            c is >= '٠' and <= '٩' ? (char)('0' + (c - '٠')) : c));
        if ((required && code.Length == 0) || code.Length > 32 || !code.All(char.IsAsciiDigit))
            throw new InvalidChange("أدخل كودًا من ١ إلى ٣٢ رقمًا.");
        return code;
    }

    private AccountTree WithCode(string path, string code)
    {
        var codes = new Dictionary<string, string>(Codes ?? new Dictionary<string, string>());
        if (code.Length == 0) codes.Remove(path);
        else codes[path] = code;
        return this with { Codes = codes };
    }

    public AccountTree ChangeCode(int version, string path, string? code)
    {
        if (version != Version) throw new StaleVersion();
        if (code is null || !Nodes.Contains(path) || !path.Contains(" / "))
            throw new InvalidChange("اختر بندًا أو فرعًا داخل القسم.");
        return WithCode(path, ReferenceCode(code)) with { Version = Version + 1 };
    }

    public AccountTree Revise(int version, string path, string? name, AccountKey? item, string? code = null)
    {
        if (version != Version) throw new StaleVersion();
        if (path is null) throw new InvalidChange("اختر مسار الحساب.");
        var nodes = Nodes.ToList();
        var map = new Dictionary<string, string>(Map);
        if (item is null)
        {
            name = name?.Trim();
            if (string.IsNullOrWhiteSpace(name) || name.Length > 120 || name.Contains('/') ||
                !nodes.Contains(path) || map.ContainsValue(path) || Ledger?.Links.Values.Contains(path) == true)
                throw new InvalidChange("اختر فرعًا غير مرتبط وأدخل اسمًا صحيحًا.");
            var node = path + " / " + name;
            if (nodes.Contains(node)) throw new InvalidChange("هذا الاسم موجود في نفس الفرع.");
            nodes.Add(node);
            return WithCode(node, ReferenceCode(code)) with { Nodes = nodes, Version = Version + 1 };
        }
        else if (path == "") map.Remove(item.Key);
        else if (nodes.Contains(path) && path.StartsWith(item.Section + " / ", StringComparison.Ordinal) &&
            !nodes.Any(x => x.StartsWith(path + " / ", StringComparison.Ordinal))) map[item.Key] = path;
        else throw new InvalidChange("اختر بندًا نهائيًا من نفس القسم.");
        return this with
        {
            Nodes = nodes,
            Map = map,
            Version = Version + 1,
            Rejected = Rejected?.Where(k => k != item.Key).ToArray()
        };
    }
}
