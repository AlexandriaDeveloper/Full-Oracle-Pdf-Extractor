import { transformFileAsync } from "@babel/core";
import linker from "@angular/compiler-cli/linker/babel";
const angularLinker = {
  name: "angular-linker",
  setup(build) {
    build.onLoad({ filter: /@angular[\\/].*\.mjs$/ }, async ({ path }) => {
      const linked = await transformFileAsync(path, {
        plugins: [linker],
        babelrc: false,
        configFile: false,
        compact: true,
      });
      return { contents: linked.code, loader: "js" };
    });
  },
};
import { build } from "esbuild";
import { mkdir, copyFile, writeFile } from "node:fs/promises";
import * as icons from "lucide";
const out = process.env.DAFTAR_OUTPUT || "../Web/wwwroot";
await mkdir(out, { recursive: true });
await build({
  plugins: [angularLinker],
  entryPoints: ["compiled/main.js"],
  outfile: out + "/main.js",
  bundle: true,
  platform: "browser",
  target: "es2022",
  minify: true,
  define: { ngDevMode: "false", ngServerMode: "false", ngJitMode: "false" },
});
for (const file of ["index.html", "styles.css"])
  await copyFile("src/" + file, out + "/" + file);
for (const [name, pkg] of [
  ["cairo", "@fontsource-variable/cairo"],
  ["lucide", "lucide"],
])
  await copyFile(
    "node_modules/" + pkg + "/LICENSE",
    out + "/" + name + "-license.txt",
  );
for (const lang of ["arabic", "latin"])
  await copyFile(
    "node_modules/@fontsource-variable/cairo/files/cairo-" +
      lang +
      "-wght-normal.woff2",
    out + "/" + lang + ".woff2",
  );
const symbols =
  "Files FilePlus2 FileText FolderOpen Folder Archive Users Paperclip Trash2 Search FileSpreadsheet Check CheckCheck Plus SlidersHorizontal Database Layers3 UploadCloud X CircleAlert ChevronLeft ChevronRight ArrowLeft ArrowRight ArrowUpDown Download Pencil RotateCcw Menu Landmark Building2 CalendarDays ListTree ListFilter ChartNoAxesColumn ChartColumn Wallet Eye FileCheck2 AlertTriangle CircleCheck BookOpen Banknote Link2 Filter Save ArrowUpRight ShieldCheck Inbox"
    .split(" ")
    .map((name) => {
      const icon = icons[name];
      if (!icon) throw Error(name);
      return (
        '<symbol id="' +
        name +
        '" viewBox="0 0 24 24">' +
        icon
          .map(
            ([tag, attrs]) =>
              "<" +
              tag +
              " " +
              Object.entries(attrs)
                .map(([k, v]) => k + '="' + v + '"')
                .join(" ") +
              "/>",
          )
          .join("") +
        "</symbol>"
      );
    });
await writeFile(
  out + "/icons.svg",
  '<svg xmlns="http://www.w3.org/2000/svg">' + symbols.join("") + "</svg>",
);
