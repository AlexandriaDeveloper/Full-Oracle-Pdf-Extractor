"""Offline checks for the declared project graph and AI client entry points."""
from pathlib import Path
import subprocess
import unittest
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent
ALLOWED = {
    "Domain": set(),
    "Application": {"Domain"},
    "Infrastructure": {"Application", "Domain"},
    "Web": {"Infrastructure", "Application", "Domain"},
    "Tests": {"Infrastructure", "Application", "Domain"},
    "Migration": {"Infrastructure", "Application", "Domain"},
}
ADAPTERS = (
    "CLAUDE.md", "GEMINI.md", ".github/copilot-instructions.md",
    ".cursor/rules/daftar.mdc", ".windsurf/rules/daftar.md",
)


def resolved(base, name):
    return (base / name.replace(chr(92), "/")).resolve()


class ArchitectureTests(unittest.TestCase):
    def test_declared_dependencies(self):
        projects = {resolved(ROOT, p.attrib["Path"])
                    for p in ET.parse(ROOT / "Daftar.slnx").iter("Project")}
        expected = {ROOT / name / (name + ".csproj") for name in ALLOWED}
        self.assertEqual(projects, expected, "Review the DDD boundary for new projects")
        for project in projects:
            layer = project.stem
            with self.subTest(layer=layer):
                xml = ET.parse(project)
                for ref in xml.iter("ProjectReference"):
                    if "Include" in ref.attrib:
                        target = resolved(project.parent, ref.attrib["Include"])
                        self.assertIn(target, projects)
                        self.assertIn(target.stem, ALLOWED[layer], f"{layer} -> {target.stem}")
                for tag in ("PackageReference", "FrameworkReference", "Reference"):
                    for ref in xml.iter(tag):
                        name = ref.get("Include", ref.get("Update", "")).lower()
                        if not name:
                            continue
                        if "sqlite" in name:
                            self.assertEqual(layer, "Migration", name)
                        if layer in ("Domain", "Application"):
                            self.assertFalse(any(part in name for part in (
                                "aspnetcore", "sqlclient", "entityframework", "dapper",
                                "sqlserver", "npgsql", "mysql", "pythonnet"
                            )), f"{layer} must not depend on {name}")
                if layer in ("Domain", "Application"):
                    self.assertEqual(xml.getroot().get("Sdk"), "Microsoft.NET.Sdk")

    def test_instructions_are_discoverable(self):
        files = ["AGENTS.md", "docs/REPORTS.md", "docs/ROADMAP.md", *ADAPTERS]
        for path in files:
            with self.subTest(path=path):
                body = (ROOT / path).read_text(encoding="utf-8")
                self.assertTrue(body.strip())
                if path in ADAPTERS:
                    self.assertIn("AGENTS.md", body)
                    self.assertIn("docs/REPORTS.md", body)
        if (ROOT / ".git").exists():
            result = subprocess.run(["git", "check-ignore", "--no-index", "--", *files],
                                    cwd=ROOT, capture_output=True, text=True)
            self.assertEqual(result.returncode, 1, result.stdout or result.stderr)


if __name__ == "__main__":
    unittest.main()
