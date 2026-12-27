using Daftar.Domain;
using Daftar.Application;
using System.Text.Json;
namespace Daftar.Infrastructure;

public sealed class JsonAccountStore(string file) : IAccountStore
{
    public AccountTree Load() => File.Exists(file) ? JsonSerializer.Deserialize<AccountTree>(File.ReadAllText(file), JsonSerializerOptions.Web)! :
    new AccountTree(["الاستحقاقات","الاستحقاقات / الأجر الوظيفي","الاستحقاقات / الأجر الوظيفي / عادي",
        "الاستحقاقات / الأجر الوظيفي / أثر رجعي","الاستقطاعات","الاستقطاعات / الاشتراكات",
        "الاستقطاعات / الاشتراكات / اتصالات جروب","الاستقطاعات / الاشتراكات / سيجنال",
        "الاستقطاعات / المستبعدات","الاستقطاعات / المستبعدات / أجر وظيفي مستبعد"], new Dictionary<string, string>(), 0);

    public void Save(AccountTree tree)
    {
        File.WriteAllText(file + ".tmp", JsonSerializer.Serialize(tree, JsonSerializerOptions.Web));
        File.Move(file + ".tmp", file, true);
    }
}
