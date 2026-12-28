namespace Daftar.Domain;

public record LedgerAccount(int Id, string Code, string Name, int? ParentId);
public record LedgerRule(int Id, string Name, string? Code, string Section, int? AccountId, string[] Aliases);

public record Ledger(LedgerAccount[] Accounts, LedgerRule[] Rules, IReadOnlyDictionary<int, string> Links)
{
    public static Ledger Create(LedgerAccount[] accounts, LedgerRule[] source)
    {
        if (accounts.Length == 0 || accounts.Select(a => a.Code).Distinct().Count() != accounts.Length ||
            accounts.Select(a => a.Id).Distinct().Count() != accounts.Length)
            throw new InvalidChange("الدليل فارغ أو أكواده مكررة.");
        var index = accounts.ToDictionary(a => a.Id);
        var parents = accounts.Select(a => a.ParentId).ToHashSet();
        foreach (var a in accounts)
        {
            if (string.IsNullOrWhiteSpace(a.Name) || a.Code.Length is 0 or > 32 || !a.Code.All(char.IsAsciiDigit) ||
                (a.ParentId is int id && (!index.TryGetValue(id, out var parent) ||
                    parent.Code.Length >= a.Code.Length || !a.Code.StartsWith(parent.Code, StringComparison.Ordinal))))
                throw new InvalidChange("تسلسل حسابات غير صالح.");
        }
        var rules = source.Where(r => !r.Name.Contains("تجريبي")).ToArray();
        if (rules.Select(r => r.Id).Distinct().Count() != rules.Length ||
            rules.Any(r => string.IsNullOrWhiteSpace(r.Name) || r.Section is not ("الاستحقاقات" or "الاستقطاعات") ||
            (r.AccountId is int id && (!index.TryGetValue(id, out var account) || parents.Contains(id) ||
                (r.Code != null && account.Code != r.Code)))))
            throw new InvalidChange("راجع البنود والأكواد والحسابات النهائية في الدليل.");
        return new(accounts.OrderBy(a => a.Code, StringComparer.Ordinal).ToArray(), rules, new Dictionary<int, string>());
    }

    public Ledger Assign(int ruleId, int? accountId)
    {
        var rule = Rules.SingleOrDefault(r => r.Id == ruleId);
        if (rule == null || rule.AccountId != null || accountId == null ||
            !Accounts.Any(a => a.Id == accountId) || Accounts.Any(a => a.ParentId == accountId))
            throw new InvalidChange("اختر حسابًا نهائيًا لبند معلق.");
        return this with { Rules = Rules.Select(r => r.Id == ruleId ? r with { AccountId = accountId } : r).ToArray() };
    }

    public Ledger Bind(int ruleId, string path, AccountTree tree)
    {
        var rule = Rules.SingleOrDefault(r => r.Id == ruleId) ?? throw new InvalidChange("بند الدليل غير موجود.");
        var links = new Dictionary<int, string>(Links);
        if (path == "") links.Remove(ruleId);
        else
        {
            if (rule.AccountId == null || !tree.Nodes.Contains(path) ||
                !path.StartsWith(rule.Section + " / ", StringComparison.Ordinal) ||
                tree.Nodes.Any(p => p.StartsWith(path + " / ", StringComparison.Ordinal)))
                throw new InvalidChange("اختر بند صرف نهائيًا بنفس الطبيعة لحساب محدد.");
            links[ruleId] = path;
        }
        return this with { Links = links };
    }
}
