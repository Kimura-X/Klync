"""Check the per-user Windows candidate authoring rules without running msiexec."""
from pathlib import Path
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import windows_msi as msi


class PackageTests(unittest.TestCase):
    def test_stable_build_requires_release_version_and_embeds_public_key(self):
        for invalid in ("0.1.101", "0.9.0", "../", "1.0", "1.0.0-rc1", "1.0.0+abc", "01.0.0", "1.0.65536", "1.256.0", "1.0.0\n"):
            with self.subTest(version=invalid), self.assertRaises(ValueError):
                msi.stable_version(invalid)
        with self.assertRaises(ValueError):
            msi.package_properties("1.0.0")
        with self.assertRaises(ValueError):
            msi.package_properties("0.1.101", stable=True)
        props = msi.package_properties("1.0.0", stable=True)
        self.assertIn("-p:Version=1.0.0", props)
        self.assertIn("-p:KlyncUpdatePublicKey=" + msi.STABLE_PUBLIC_KEY, props)
        self.assertNotIn("-p:KlyncLocalPackage=1.0.0", props)
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "Klync.exe").write_bytes(b"host")
            stable = ET.fromstring(msi.author(root, "1.0.0", stable=True))
            old = ET.fromstring(msi.author(root, "0.1.109"))
            pkg = stable.find(".//{*}Package")
            self.assertEqual(pkg.get("Version"), "1.0.0")
            self.assertEqual(pkg.get("UpgradeCode"), old.find(".//{*}Package").get("UpgradeCode"))
            self.assertNotIn("candidate", pkg.find("./{*}SummaryInformation").get("Description"))
            self.assertEqual(pkg.find(".//{*}Directory[@Id='AppVersionDir']").get("Name"), "1.0.0")

    def test_only_distinct_local_build_numbers(self):
        for version in ("0.1.0", "0.1.01", "0.1.65536", "0.1.1-dev", "1.0.1", "..", "0.1.3\n"):
            with self.subTest(version=version), self.assertRaises(ValueError):
                msi.local_version(version)
        self.assertEqual(msi.local_version("0.1.101"), "0.1.101")

    def test_never_pick_up_local_state(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for name in ("TestUpdates/windows-update.json", "workspace.json", "private.pem",
                         "Resources/backend/.env", "runtime/secret.pfx", "Klync.pdb",
                         "Resources/web/local.klyncbackup", "runtime/__pycache__/local.pyc",
                         "Resources/web/settings.json", "Resources/config/ai.json"):
                with self.subTest(name=name):
                    target = root / name
                    target.parent.mkdir(exist_ok=True, parents=True)
                    target.write_bytes(b"fixture")
                    with self.assertRaises(ValueError):
                        msi.audit(root, set())
                    target.unlink()
            with self.assertRaises(ValueError):
                msi.audit(root, {"Klync.exe"})

    def test_per_user_upgrade_keeps_data_outside_the_file_list(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for name in ("Klync.exe", "runtime/python.exe", "Resources/web/index.html"):
                target = root / name
                target.parent.mkdir(exist_ok=True, parents=True)
                target.write_bytes(b"fixture")
            before, after = [ET.fromstring(msi.author(root, version)) for version in ("0.1.101", "0.1.102")]
            def one(doc, node):
                found = doc.findall(".//{*}" + node)
                self.assertEqual(len(found), 1, node)
                return found[0]
            a, b = one(before, "Package"), one(after, "Package")
            self.assertEqual(b.get("Scope"), "perUser")
            self.assertNotEqual(a.get("ProductCode"), b.get("ProductCode"))
            self.assertEqual(a.get("UpgradeCode"), b.get("UpgradeCode"))
            # A failed InstallFiles must not require Windows to rebuild the old
            # product registration (SecureRepair under the standard user token).
            self.assertEqual(one(b, "MajorUpgrade").get("Schedule"), "afterInstallExecute")
            paths = b.findall(".//{*}StandardDirectory[@Id='LocalAppDataFolder']/{*}Directory")
            self.assertEqual([d.get("Name") for d in paths], ["Programs"])
            self.assertIsNotNone(paths[0].find("./{*}Directory[@Id='INSTALLFOLDER'][@Name='Klync']"))
            link = one(b, "Shortcut")
            self.assertEqual(link.get("Target"), "[#KlyncExe]")
            self.assertIsNone(link.get("Arguments"))
            self.assertEqual(link.get("WorkingDirectory"), "AppVersionDir")
            app_id = one(link, "ShortcutProperty")
            self.assertEqual(app_id.get("Key"), "System.AppUserModel.ID")
            self.assertEqual(app_id.get("Value"), "KimuraX.Klync.Desktop")
            self.assertEqual(one(a, "ShortcutProperty").get("Value"), app_id.get("Value"))
            identity = Path(__file__).resolve().parents[2] / "work/windows/Host/ShellIcon.cs"
            self.assertIn('"' + app_id.get("Value") + '"', identity.read_text(encoding="utf-8"))
            self.assertTrue(all(v.get("Root") == "HKCU" for v in b.findall(".//{*}RegistryValue")))
            self.assertEqual(one(a, "Shortcut").get("Name"), link.get("Name"))
            self.assertEqual(len(b.findall(".//{*}File")), 3)
            for forbidden in ("RemoveFile", "CustomAction", "ServiceInstall"):
                self.assertFalse(b.findall(".//{*}" + forbidden))

    def test_upgrade_never_writes_into_the_old_version_tree(self):
        # Rollback of an in-place copy left empty host files on a non-elevated
        # Windows 11 machine. Preserve the whole old application until removal.
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "runtime").mkdir()
            (root / "runtime/python.exe").write_bytes(b"fixture")
            (root / "Klync.exe").write_bytes(b"old")
            owners, keys, shortcuts = [], [], []
            for version in ("0.1.107", "0.1.109"):
                if version.endswith(".109"):
                    (root / "Klync.exe").write_bytes(b"new")
                    (root / "sidecar.json").write_bytes(b"extra")
                doc = ET.fromstring(msi.author(root, version))
                parent = doc.find(".//{*}Directory[@Id='INSTALLFOLDER']")
                tree = parent.find("./{*}Directory[@Id='AppVersionDir']")
                self.assertIsNotNone(tree)
                self.assertEqual(tree.get("Name"), version)
                self.assertEqual(tree.findall(".//{*}File"), doc.findall(".//{*}File"))
                components = tree.findall(".//{*}Component")
                owners.append({c.get("Guid") for c in components})
                keys.append({c.find("./{*}RegistryValue").get("Name") for c in components})
                menu = doc.find(".//{*}StandardDirectory[@Id='ProgramMenuFolder']/{*}Component")
                shortcuts.append(menu.get("Guid"))
                self.assertEqual(menu.find("./{*}Shortcut").get("WorkingDirectory"), "AppVersionDir")
                removable = {d.get("Directory") for d in doc.findall(".//{*}RemoveFolder[@On='uninstall']")}
                self.assertEqual(removable, {"INSTALLFOLDER", "AppVersionDir"} |
                                 {d.get("Id") for d in tree.findall(".//{*}Directory")})
            self.assertTrue(owners[0].isdisjoint(owners[1]))
            self.assertTrue(keys[0].isdisjoint(keys[1]))
            self.assertEqual(shortcuts[0], shortcuts[1])

    def test_local_candidates_advance_file_versions_without_changing_the_product(self):
        windows = Path(__file__).resolve().parents[2] / "work/windows"
        host = ET.parse(windows / "Host/Klync.Windows.csproj")
        core = ET.parse(windows / "Core/Klync.Core.csproj")
        self.assertEqual(host.findtext(".//Version"), "0.1.0-dev")
        for project, expected in [(host, "$(KlyncLocalPackage).0"), (core, "1.$(KlyncLocalPackage)")]:
            with self.subTest(expected=expected):
                field = project.find(".//FileVersion")
                self.assertIsNotNone(field)
                self.assertEqual(field.get("Condition"), "'$(KlyncLocalPackage)' != ''")
                self.assertEqual(field.text, expected)


if __name__ == "__main__":
    unittest.main(verbosity=2)
