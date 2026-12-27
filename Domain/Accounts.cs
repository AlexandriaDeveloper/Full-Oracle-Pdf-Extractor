namespace Daftar.Domain;

public record AccountKey(string Section, string Key);
public record AccountTree(IReadOnlyList<string> Nodes, IReadOnlyDictionary<string, string> Map, int Version,
    IReadOnlyDictionary<string, string>? Codes = null, IReadOnlyList<string>? Rejected = null)
{
    public AccountTree Decide(int version, AccountKey item, string decision, string parent, string? name, string? code)
    {
        if (version != Version) throw new StaleVersion();
        if (Map.ContainsKey(item.Key) || !Nodes.Contains(item.Section))
            throw new InvalidChange("البند مرتبط بالفعل أو قسمه غير محدد.");
        var rejected = (Rejected ?? []).ToList();
        if (decision == "reject" && !rejected.Contains(item.Key))
        {
            rejected.Add(item.Key);
            return this with { Rejected = rejected, Version = Version + 1 };
        }
        if (decision == "restore" && rejected.Remove(item.Key))
            return this with { Rejected = rejected, Version = Version + 1 };
        if (decision != "accept" || rejected.Contains(item.Key) || parent is null ||
            !(parent == item.Section || parent.StartsWith(item.Section + " / ", StringComparison.Ordinal)))
            throw new InvalidChange("راجع حالة الاقتراح والقسم المختار.");
        code = code?.Trim();
        if (string.IsNullOrEmpty(code) || code.Length > 32 || !code.All(char.IsAsciiDigit))
            throw new InvalidChange("أدخل كودًا من ١ إلى ٣٢ رقمًا.");
        // Validate the parent and name before saving the new node and its source mapping together.
        var next = Revise(version, parent, name, null);
        var path = next.Nodes[^1];
        var codes = Codes is null ? new Dictionary<string, string>() : new Dictionary<string, string>(Codes);
        codes[path] = code;
        var links = new Dictionary<string, string>(Map) { [item.Key] = path };
        return next with { Codes = codes, Map = links };
    }

    public AccountTree Revise(int version, string path, string? name, AccountKey? item)
    {
        if (version != Version) throw new StaleVersion();
        if (path is null) throw new InvalidChange("اختر مسار الحساب.");
        var nodes = Nodes.ToList();
        var map = new Dictionary<string, string>(Map);
        if (item is null)
        {
            name = name?.Trim();
            if (string.IsNullOrWhiteSpace(name) || name.Length > 120 || name.Contains('/') ||
                !nodes.Contains(path) || map.ContainsValue(path) || Codes?.ContainsKey(path) == true)
                throw new InvalidChange("اختر فرعًا غير مرتبط وأدخل اسمًا صحيحًا.");
            var node = path + " / " + name;
            if (nodes.Contains(node)) throw new InvalidChange("هذا الاسم موجود في نفس الفرع.");
            nodes.Add(node);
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
            Rejected = item is null ? Rejected : Rejected?.Where(k => k != item.Key).ToArray()
        };
    }
}
