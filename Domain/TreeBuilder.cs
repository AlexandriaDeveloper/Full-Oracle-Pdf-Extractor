using System.Text;
using System.Text.RegularExpressions;

namespace Daftar.Domain;

public record ApprovedItem(string Section, string Code, string Name, string Path);
public record TreeProposal(int Id, string Code, string Name, string Section, string? Target,
    string Parent, bool Review, string Reason);
public record TreeChoice(int Id, string? Parent);
public record TreeBatch(int Version, TreeChoice[] Choices);

public partial record AccountTree
{
    private static string NormalizeLabel(string value) =>
        Regex.Replace(value.Normalize(NormalizationForm.FormKC), @"[\sـ\u064b-\u065f]+", "")
            .Replace('أ','ا').Replace('إ','ا').Replace('آ','ا').Replace('ى','ي');

    public TreeProposal[] Propose(ApprovedItem[] approved, List<(string Section, string Code, string Name)> rejected)
    {
        if (Ledger == null) return [];
        var proposals = new List<TreeProposal>();
        var accounts = Ledger.Accounts.ToDictionary(a => a.Id);
        foreach (var rule in Ledger.Rules)
        {
            if (Ledger.Links.ContainsKey(rule.Id) || rule.AccountId is not int accountId) continue;
            var code = accounts[accountId].Code;
            var section = rule.Section;
            var label = NormalizeLabel(rule.Name);
            var paths = approved.Where(a => a.Section == section && NormalizeLabel(a.Name) == label).ToArray();
            var exact = paths.Where(a => a.Code == code).Select(a => a.Path).Distinct().ToArray();
            var target = exact.Length == 1 ? exact[0] : null;
            var leaves = Nodes.Where(p => p.StartsWith(section + " / ", StringComparison.Ordinal) &&
                NormalizeLabel(p.Split(" / ")[^1]) == label).ToArray();
            string? reason = null;
            if (rejected.Any(r => r.Section == section && (r.Code == code || r.Code == "") && NormalizeLabel(r.Name) == label))
                reason = "سبق رفض اقتراح لهذا البند";
            else if (Ledger.Rules.Count(r => r.Section == section && NormalizeLabel(r.Name) == label) > 1)
                reason = "الاسم مكرر في الدليل";
            else if (rule.Code != null && rule.Code != code)
                reason = "كود أوراكل مختلف عن كود الحساب";
            else if (paths.Any(p => p.Code != "" && p.Code != code) || paths.Select(p => p.Path).Distinct().Count() > 1)
                reason = "تعارض في أكواد أو مسارات الربط السابقة";
            else if (target != null && (!Nodes.Contains(target) || !target.StartsWith(section + " / ", StringComparison.Ordinal) ||
                Nodes.Any(p => p.StartsWith(target + " / ", StringComparison.Ordinal)) ||
                (Codes?.TryGetValue(target, out var savedCode) == true && savedCode != code)))
                reason = "راجع كود البند ومساره";
            else if (target == null && (Ledger.Rules.Any(r => r.Id != rule.Id && r.Section == section &&
                r.Aliases.Any(alias => NormalizeLabel(alias) == label)) || paths.Length > 0 || leaves.Length > 0 || label.Length == 0 ||
                rule.Name.Length > 120 || rule.Name.Contains('/') || label.Split("مستبعد").Length > 2 ||
                rule.Name.EndsWith(" x", StringComparison.OrdinalIgnoreCase)))
                reason = "راجع الاسم أو البند الموجود قبل الإضافة";

            var parent = section;
            if (target == null && reason == null)
            {
                var branches = approved.Where(p => p.Section == section && p.Code == code)
                    .Select(p => p.Path).Distinct().ToArray();
                var common = branches.Select(p => p.Split(" / ")[..^1]).Select(parts => string.Join(" / ", parts)).Distinct().ToArray();
                if (label.Contains("مستبعد") && section == "الاستقطاعات" && Nodes.Contains(section + " / المستبعدات"))
                    parent += " / المستبعدات";
                else if (branches.Length >= 2 && common.Length == 1 && Nodes.Contains(common[0]) &&
                    common[0].StartsWith(section + " / ", StringComparison.Ordinal)) parent = common[0];
            }
            proposals.Add(new(rule.Id, code, rule.Name, section, target, parent, reason != null,
                reason ?? (target != null ? "الاسم والكود والقسم مطابقون لربط سابق" : "راجع الاسم والفرع قبل إنشاء البند")));
        }
        return proposals.ToArray();
    }

    public AccountTree ApplyBatch(TreeBatch batch, TreeProposal[] proposals)
    {
        if (batch.Version != Version) throw new StaleVersion();
        if (batch.Choices is not { Length: > 0 } || batch.Choices.Length > proposals.Length ||
            batch.Choices.Any(c => c == null) || batch.Choices.DistinctBy(c => c.Id).Count() != batch.Choices.Length)
            throw new InvalidChange("اختر بنودًا مختلفة من المعاينة.");
        var next = this;
        foreach (var choice in batch.Choices)
        {
            var p = proposals.SingleOrDefault(p => p.Id == choice.Id);
            if (p == null || p.Review || Ledger == null || Ledger.Links.ContainsKey(choice.Id))
                throw new InvalidChange("راجع البنود المحددة قبل الحفظ.");
            var target = p.Target;
            if (target == null)
            {
                var parent = choice.Parent;
                if (parent == null || !Nodes.Contains(parent) || (parent != p.Section &&
                    !parent.StartsWith(p.Section + " / ", StringComparison.Ordinal)) ||
                    !Nodes.Any(n => n.StartsWith(parent + " / ", StringComparison.Ordinal)))
                    throw new InvalidChange("اختر فرعًا قائمًا من نفس القسم.");
                next = next.Revise(next.Version, parent, p.Name, null, p.Code);
                target = next.Nodes[^1];
            }
            else if (choice.Parent != null) throw new InvalidChange("البند مرتبط بمسار موجود.");
            next = next.BindLedger(next.Version, p.Id, target);
        }
        return next with { Version = Version + 1 };
    }
}
