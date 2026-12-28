// Build a local XLSX download. User-supplied fields are always inline strings;
// amounts stay in integer piastres until serialization.
export const { exportEmployees, exportComparison } = (() => {
  const xml = (s) =>
    String(s)
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const decl = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  function letter(i) {
    let result = "";
    for (let n = i + 1; n; n = Math.floor((n - 1) / 26))
      result = String.fromCharCode(65 + ((n - 1) % 26)) + result;
    return result;
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  // ZIP32 container with UTF-8 XML parts, produced entirely in the browser.
  async function archive(parts) {
    const contents = [],
      directory = [],
      encoder = new TextEncoder();
    let offset = 0,
      dirSize = 0;
    function header(...fields) {
      const bytes = new Uint8Array(
        fields.reduce((n, x) => n + (Array.isArray(x) ? 4 : 2), 0),
      );
      const view = new DataView(bytes.buffer);
      let pos = 0;
      for (const f of fields) {
        if (Array.isArray(f)) {
          view.setUint32(pos, f[0], true);
          pos += 4;
        } else {
          view.setUint16(pos, f, true);
          pos += 2;
        }
      }
      return bytes;
    }
    for (const [path, make] of Object.entries(parts)) {
      const name = encoder.encode(path);
      const raw = encoder.encode(decl + make());
      let crc = -1;
      for (const b of raw) crc = crcTable[(crc ^ b) & 255] ^ (crc >>> 8);
      let data = raw,
        method = 0;
      if (typeof CompressionStream !== "undefined") {
        let compressor;
        try {
          compressor = new CompressionStream("deflate-raw");
        } catch {}
        if (compressor) {
          const stream = new Blob([raw]).stream().pipeThrough(compressor);
          data = new Uint8Array(await new Response(stream).arrayBuffer());
          method = 8;
        }
      }
      const common = [
        20,
        0,
        method,
        0,
        33,
        [~crc],
        [data.length],
        [raw.length],
        name.length,
        0,
      ];
      const local = header([0x04034b50], ...common);
      const central = header(
        [0x02014b50],
        20,
        ...common,
        0,
        0,
        0,
        [0],
        [offset],
      );
      contents.push(local, name, data);
      directory.push(central, name);
      dirSize += central.length + name.length;
      offset += local.length + name.length + data.length;
    }
    const count = Object.keys(parts).length;
    const end = header(
      [0x06054b50],
      0,
      0,
      count,
      count,
      [dirSize],
      [offset],
      0,
    );
    return new Blob([...contents, ...directory, end], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  }
  const colors = [
    "12364A",
    "08766B",
    "A64C1A",
    "20567C",
    "E6F5F0",
    "FFF0E5",
    "E5F0FA",
    "FFFFFF",
    "F2F7FA",
    "E3EEF3",
    "FFF1C7",
  ];
  function styles() {
    const fonts = [
      ["19364A", 11],
      ["FFFFFF", 17],
      ["FFFFFF", 11],
      ["076257", 11],
      ["963B10", 11],
      ["164B73", 11],
      ["425F70", 10],
      ["86420F", 10],
    ];
    const xfs = [];
    function style(font, fill, format = 0, align = "right") {
      xfs.push(
        '<xf xfId="0" numFmtId="' +
          format +
          '" fontId="' +
          font +
          '" fillId="' +
          (fill == null ? 0 : fill + 2) +
          '" borderId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="' +
          align +
          '" vertical="center" wrapText="1" readingOrder="' +
          (format === 49 ? 1 : 2) +
          '"/></xf>',
      );
    }
    style(0, null);
    style(1, 0);
    style(6, 9);
    for (let i = 0; i < 4; i++) style(2, i, 0, "center");
    for (let i = 0; i < 2; i++) {
      style(0, 7 + i);
      style(0, 7 + i, 49, "center");
      style(0, 7 + i, 164, "center");
    }
    for (let i = 0; i < 3; i++) style(3 + i, 4 + i, 164, "center");
    style(7, 10);
    style(5, 9, 0, "center");
    return (
      '<styleSheet xmlns="' +
      ns +
      '"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00;[Red](#,##0.00);0.00"/></numFmts>' +
      '<fonts count="' +
      fonts.length +
      '">' +
      fonts
        .map(
          ([color, size], i) =>
            "<font>" +
            (i && i !== 6 ? "<b/>" : "") +
            '<sz val="' +
            size +
            '"/><color rgb="FF' +
            color +
            '"/><name val="Arial"/></font>',
        )
        .join("") +
      "</fonts>" +
      '<fills count="' +
      (colors.length + 2) +
      '"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
      colors
        .map(
          (c) =>
            '<fill><patternFill patternType="solid"><fgColor rgb="FF' +
            c +
            '"/><bgColor indexed="64"/></patternFill></fill>',
        )
        .join("") +
      "</fills>" +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="' +
      xfs.length +
      '">' +
      xfs.join("") +
      '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
    );
  }
  function cell(ref, value, style) {
    const start = '<c r="' + ref + '" s="' + style + '"';
    if (value == null || value === "") return start + "/>";
    if (typeof value === "number") return start + "><v>" + value + "</v></c>";
    return (
      start +
      ' t="inlineStr"><is><t xml:space="preserve">' +
      xml(value) +
      "</t></is></c>"
    );
  }
  function sheet({ columns, rows, groups }) {
    const last = letter(columns.length - 1),
      end = rows.length + 2;
    if (end > 1048576 || columns.length > 16384)
      throw Error("Worksheet size limit");
    const row = (n, h, s) =>
      '<row r="' + n + '" ht="' + h + '" customHeight="1">' + s + "</row>";
    const merges = [];
    const bands = groups
      .map(([label, first, stop], i) => {
        if (stop > first)
          merges.push(letter(first) + "1:" + letter(stop) + "1");
        return cell(letter(first) + "1", label, 3 + i);
      })
      .join("");
    const header = columns
      .map(([label, w, group], i) => cell(letter(i) + "2", label, 3 + group))
      .join("");
    const headerLines = Math.max(
      ...columns.map(([label, w]) => Math.ceil(label.length / (w * 0.72))),
    );
    const body = rows
      .map((r, j) => {
        const base = 7 + 3 * (j % 2);
        const cells = columns
          .map(([label, w, group, total], i) => {
            const val = r[i];
            if (group === 0)
              return cell(letter(i) + (j + 3), val, i === 1 ? base : base + 1);
            return cell(
              letter(i) + (j + 3),
              val == null ? null : val / 100,
              total ? 12 + group : base + 2,
            );
          })
          .join("");
        return row(
          j + 3,
          Math.min(180, Math.max(28, Math.ceil(r[1].length / 30) * 18)),
          cells,
        );
      })
      .join("");
    return (
      '<worksheet xmlns="' +
      ns +
      '"><sheetPr><tabColor rgb="FF' +
      colors[1] +
      '"/><pageSetUpPr fitToPage="1"/></sheetPr>' +
      '<dimension ref="A1:' +
      last +
      end +
      '"/><sheetViews><sheetView rightToLeft="1" showGridLines="0" zoomScale="85" workbookViewId="0"><pane xSplit="3" ySplit="2" topLeftCell="D3" activePane="bottomRight" state="frozen"/><selection pane="bottomRight" activeCell="D3" sqref="D3"/></sheetView></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="24"/><cols>' +
      columns
        .map(
          ([, w], i) =>
            '<col min="' +
            (i + 1) +
            '" max="' +
            (i + 1) +
            '" width="' +
            w +
            '" customWidth="1"/>',
        )
        .join("") +
      "</cols><sheetData>" +
      row(1, 28, bands) +
      row(2, Math.min(180, Math.max(40, headerLines * 19)), header) +
      body +
      '</sheetData><autoFilter ref="A2:' +
      last +
      end +
      '"/><mergeCells count="' +
      merges.length +
      '">' +
      merges.map((m) => '<mergeCell ref="' + m + '"/>').join("") +
      "</mergeCells>" +
      '<printOptions horizontalCentered="1"/><pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup paperSize="8" orientation="landscape" fitToWidth="' +
      Math.ceil(columns.length / 14) +
      '" fitToHeight="0"/></worksheet>'
    );
  }
  function workbook(tabs) {
    const rels = (entries) =>
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      entries
        .map(
          ([type, target], i) =>
            '<Relationship Id="rId' +
            (i + 1) +
            '" Type="' +
            rel +
            "/" +
            type +
            '" Target="' +
            target +
            '"/>',
        )
        .join("") +
      "</Relationships>";
    const parts = {
      "[Content_Types].xml": () =>
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        [
          ["workbook", "sheet.main"],
          ["styles", "styles"],
          ...tabs.map((_, i) => ["worksheets/sheet" + (i + 1), "worksheet"]),
        ]
          .map(
            ([path, t]) =>
              '<Override PartName="/xl/' +
              path +
              '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.' +
              t +
              '+xml"/>',
          )
          .join("") +
        "</Types>",
      "_rels/.rels": () => rels([["officeDocument", "xl/workbook.xml"]]),
      "xl/workbook.xml": () =>
        '<workbook xmlns="' +
        ns +
        '" xmlns:r="' +
        rel +
        '"><bookViews><workbookView activeTab="0"/></bookViews><sheets>' +
        tabs
          .map(
            (t, i) =>
              '<sheet name="' +
              t.name +
              '" sheetId="' +
              (i + 1) +
              '" r:id="rId' +
              (i + 1) +
              '"/>',
          )
          .join("") +
        '</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>',
      "xl/_rels/workbook.xml.rels": () =>
        rels([
          ...tabs.map((_, i) => [
            "worksheet",
            "worksheets/sheet" + (i + 1) + ".xml",
          ]),
          ["styles", "styles.xml"],
        ]),
      "xl/styles.xml": styles,
    };
    tabs.forEach(
      (t, i) =>
        (parts["xl/worksheets/sheet" + (i + 1) + ".xml"] = () => sheet(t)),
    );
    return archive(parts);
  }
  async function exportComparison(before, after, rows) {
    const columns = [
      ["الحالة", 18, 0],
      ["الموظف", 40, 0],
      ["الكود", 18, 0],
      ["الرقم القومي", 24, 0],
      ["المصدر", 22, 0],
      ["ملاحظات", 38, 0],
      ["قبل", 22, 1],
      ["بعد", 22, 2],
      ["الفرق", 21, 3, true],
    ];
    const groups = [
      ["مقارنة الصرفيات", 0, 5],
      [before, 6, 6],
      [after, 7, 7],
      ["التغير", 8, 8],
    ];
    const blob = await workbook([{ name: "الفروق", columns, rows, groups }]);
    const a = document.createElement("a"),
      url = URL.createObjectURL(blob);
    a.href = url;
    a.download = "مقارنة الصرفيات.xlsx";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  async function exportEmployees(people) {
    const sections = ["الاستحقاقات", "الاستقطاعات"];
    const buckets = [new Map(), new Map()];
    let skipped = 0;
    const records = people.map((person) => {
      const amounts = new Map(),
        occurrences = new Map();
      // Never add a summary category to its individual components.
      const items = person.items.length ? person.items : person.summary || [];
      for (const x of items) {
        if (!Number.isFinite(x.amount) || x.amount === 0) continue;
        const group = sections.indexOf(x.section);
        if (group < 0) {
          skipped++;
          continue;
        }
        const identity = JSON.stringify([group, x.code || "", x.label]);
        const ordinal = (occurrences.get(identity) || 0) + 1;
        occurrences.set(identity, ordinal);
        const key = identity + ":" + ordinal;
        buckets[group].set(key, x.label);
        amounts.set(key, x.amount);
      }
      return amounts;
    });
    const columns = [
      ["الكود", 16, 0],
      ["الاسم", 38, 0],
      ["الرقم القومي", 22, 0],
    ];
    const groups = [["بيانات الموظف", 0, 2]];
    const labels = new Map();
    for (const [i, bucket] of buckets.entries()) {
      const first = columns.length;
      for (const label of bucket.values()) {
        const n = (labels.get(label) || 0) + 1;
        labels.set(label, n);
        columns.push([
          n === 1 ? label : label + " (" + n + ")",
          Math.min(32, Math.max(17, label.length * 0.74)),
          i + 1,
        ]);
      }
      columns.push([
        i ? "إجمالي الاستقطاعات" : "إجمالي المستحق",
        24,
        i + 1,
        true,
      ]);
      groups.push([sections[i], first, columns.length - 1]);
    }
    groups.push(["صافي الصرف", columns.length, columns.length]);
    columns.push(["الصافي", 20, 3, true]);
    const keys = buckets.map((b) => Array.from(b.keys()));
    const rows = people.map((r, i) => [
      r.pay,
      r.name,
      r.nid,
      ...keys[0].map((k) => records[i].get(k)),
      r.gross,
      ...keys[1].map((k) => records[i].get(k)),
      r.deduct,
      r.net,
    ]);
    const date = new Date().toLocaleDateString("sv-SE");
    const blob = await workbook([{ name: "الموظفون", columns, rows, groups }]);
    const url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download = "صرفيات الموظفين - " + people.length + " - " + date + ".xlsx";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return skipped;
  }
  return { exportEmployees, exportComparison };
})();
