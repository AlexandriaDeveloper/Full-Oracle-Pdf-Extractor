using System.Text.Json;

namespace Daftar.Application;

public static class AccountInventory
{
    // Expand on read so archived reports benefit without changing their original analysis.
    public static Inventory Expand(Inventory inventory)
    {
        if (inventory.Analysis is not { ValueKind: JsonValueKind.Object } data) return inventory;
        var extra = new Dictionary<(string, string, string), Row>();
        void Add(string kind, string section, string label, JsonElement source, int page)
        {
            if (string.IsNullOrWhiteSpace(label) || label == "عنوان غير مقروء") return;
            var key = (kind, section, label);
            extra[key] = extra.TryGetValue(key, out var row)
                ? row with { Count = row.Count + 1 }
                : new Row(kind, section, "", label, source.GetProperty("doc").ToString(), page, 1);
        }

        foreach (var person in Entries(data, "people"))
            foreach (var item in Entries(person, "summary"))
                Add("كشف صرف", item.GetProperty("section").GetString()!, item.GetProperty("label").GetString()!,
                    item, item.GetProperty("page").GetInt32());

        foreach (var sheet in Entries(data, "sheets"))
            foreach (var header in Entries(sheet, "headers"))
            {
                var parts = header.GetString()?.Split(" · ", 2, StringSplitOptions.TrimEntries);
                if (parts is [ "الاستحقاقات" or "الاستقطاعات", var label ] &&
                    label is not ("إجمالي المستحق" or "إجمالي الاستقطاعات" or "الصافي"))
                    Add("Excel", parts[0], label, sheet, sheet.GetProperty("sheetIndex").GetInt32() + 1);
            }

        var existing = inventory.Rows.Select(r => r.Key).ToHashSet();
        return inventory with { Rows = [.. inventory.Rows, .. extra.Values.Where(r => !existing.Contains(r.Key))] };
    }

    private static IEnumerable<JsonElement> Entries(JsonElement data, string field) =>
        data.TryGetProperty(field, out var value) && value.ValueKind == JsonValueKind.Array
            ? value.EnumerateArray() : [];
}
