"""Check the per-user Windows candidate authoring rules without running msiexec."""
from pathlib import Path
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import windows_msi as msi


class PackageTests(unittest.TestCase):
    def test_interactive_installer_launches_only_from_successful_finish(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "Klync.exe").write_bytes(b"fixture")
            package = ET.fromstring(msi.author(root, "1.0.0", stable=True)).find("{*}Package")
        self.assertIsNotNone(package.find("{*}UIRef[@Id='KlyncInstaller']"))
        ui = ET.parse(msi.UI_SOURCE)
        self.assertIsNotNone(ui.find(".//{*}UI[@Id='KlyncInstaller']"))
        sequence = ui.find(".//{*}InstallUISequence")
        options = sequence.find("{*}Show[@Dialog='KlyncOptions']")
        self.assertEqual(options.get("Before"), "CostInitialize")
        self.assertIn("NOT Installed", options.get("Condition"))
        success = sequence.find("{*}Show[@Dialog='KlyncComplete']")
        self.assertEqual(success.get("OnExit"), "success")
        self.assertIn("NOT REMOVE", success.get("Condition"))
        for show in sequence.findall("{*}Show"):
            self.assertIn("UILevel = 5", show.get("Condition"))
        dialog = ui.find(".//{*}Dialog[@Id='KlyncComplete']")
        launch = dialog.find("{*}Control[@Type='CheckBox']")
        self.assertEqual(launch.get("Text"), "立即启动 Klync")
        prop = ui.find(".//{*}Property[@Id='" + launch.get("Property") + "']")
        self.assertEqual(prop.get("Value"), launch.get("CheckBoxValue"))
        actions = ui.findall(".//{*}CustomAction")
        self.assertEqual(len(actions), 1)
        action = actions[0]
        self.assertEqual(action.get("FileRef"), "KlyncExe")
        self.assertEqual(action.get("ExeCommand"), "")
        self.assertEqual(action.get("Return"), "asyncNoWait")
        self.assertFalse(ui.findall(".//{*}InstallExecuteSequence"))
        self.assertFalse(ui.findall(".//{*}Custom"))
        finish = dialog.find("{*}Control[@Id='Finish']")
        events = finish.findall("{*}Publish")
        self.assertEqual([e.get("Event") for e in events], ["DoAction", "EndDialog"])
        self.assertEqual(len(ui.findall(".//{*}Publish[@Event='DoAction']")), 1)
        self.assertEqual(events[0].get("Value"), action.get("Id"))
        self.assertLess(int(events[0].get("Order")), int(events[1].get("Order")))
        for guard in ('UILevel = 5', 'NOT Installed', 'NOT REMOVE', 'NOT REINSTALL',
                      'NOT ReplacedInUseFiles', launch.get("Property") + ' = "1"'):
            self.assertIn(guard, events[0].get("Condition"))
        worker = (msi.ROOT / "work/windows/Host/WindowsInstaller.cs").read_text(encoding="utf-8")
        self.assertIn('"/passive", "/norestart"', worker)

    def test_error_dialog_keeps_the_engine_message_and_retry_choices(self):
        ui = ET.parse(msi.UI_SOURCE)
        name = ui.find(".//{*}Property[@Id='ErrorDialog']").get("Value")
        error = ui.find(".//{*}Dialog[@Id='" + name + "']")
        self.assertEqual(error.get("ErrorDialog"), "yes")
        self.assertEqual(error.find("{*}Control").get("Id"), "ErrorText")
        self.assertEqual({e.get("Value") for e in error.findall(".//{*}Publish[@Event='EndDialog']")},
                         {"Error" + op for op in ("Yes", "No", "Ok", "Cancel", "Ignore", "Abort", "Retry")})
        self.assertIn("重试", ui.find(".//{*}Error[@Id='1500']").get("Message"))
        for state, end in (("error", "Exit"), ("cancel", "Exit")):
            show = ui.find(".//{*}Show[@OnExit='" + state + "']")
            page = ui.find(".//{*}Dialog[@Id='" + show.get("Dialog") + "']")
            self.assertEqual(page.find(".//{*}Publish[@Event='EndDialog']").get("Value"), end)
            self.assertFalse(page.findall(".//{*}Publish[@Event='DoAction']"))

    def test_desktop_shortcut_is_optional_and_follows_the_previous_choice(self):
        ui = ET.parse(msi.UI_SOURCE)
        box = ui.find(".//{*}Dialog[@Id='KlyncOptions']/{*}Control[@Type='CheckBox']")
        self.assertEqual(box.get("Text"), "创建桌面快捷方式")
        key = box.get("Property")
        self.assertEqual(key, key.upper())
        owners = []
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "Klync.exe").write_bytes(b"fixture")
            for version in ("0.1.101", "0.1.102"):
                doc = ET.fromstring(msi.author(root, version))
                prop = doc.find(".//{*}Property[@Id='" + key + "']")
                self.assertIsNone(prop.get("Value"))
                self.assertEqual(prop.get("Secure"), "yes")
                search = prop.find("{*}RegistrySearch")
                owner = doc.find(".//{*}StandardDirectory[@Id='DesktopFolder']/{*}Component")
                owners.append(owner.get("Guid"))
                self.assertEqual(owner.get("Condition"), key + ' = "1"')
                self.assertIsNotNone(doc.find(".//{*}ComponentRef[@Id='" + owner.get("Id") + "']"))
                flag = owner.find("{*}RegistryValue[@Name='" + search.get("Name") + "']")
                self.assertEqual(search.get("Root"), "HKCU")
                self.assertEqual(flag.get("Key"), search.get("Key"))
                self.assertEqual(flag.get("Type"), "string")
                self.assertEqual(flag.get("Value"), box.get("CheckBoxValue"))
                self.assertEqual(search.get("Bitness"), owner.get("Bitness"))
        self.assertEqual(owners[0], owners[1])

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

    def test_previous_product_hint_is_local_and_stable_only(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "Klync.exe").write_bytes(b"host")
            prop = ".//{*}RegistryValue[@Value='[WIX_UPGRADE_DETECTED]']"
            self.assertIsNone(ET.fromstring(msi.author(root, "0.1.109")).find(prop))
            flag = ET.fromstring(msi.author(root, "1.1.1", stable=True)).find(prop)
            self.assertIsNotNone(flag)
            self.assertEqual(flag.get("Root"), "HKCU")
            self.assertEqual(flag.get("Key"), msi.COMPONENTS)
            self.assertEqual(flag.get("Name"), "UpgradeFrom.1.1.1")
            self.assertEqual(flag.get("Type"), "string")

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
            self.assertEqual(len(b.findall(".//{*}Shortcut")), 2)
            for folder_id in ("ProgramMenuFolder", "DesktopFolder"):
                node = "StandardDirectory[@Id='" + folder_id + "']"
                link = one(one(b, node), "Shortcut")
                self.assertEqual(link.get("Name"), "Klync")
                self.assertEqual(link.get("Target"), "[#KlyncExe]")
                self.assertIsNone(link.get("Arguments"))
                self.assertEqual(link.get("WorkingDirectory"), "AppVersionDir")
                app_id = one(link, "ShortcutProperty")
                self.assertEqual(app_id.get("Key"), "System.AppUserModel.ID")
                self.assertEqual(app_id.get("Value"), "KimuraX.Klync.Desktop")
                self.assertEqual(one(one(a, node), "ShortcutProperty").get("Value"), app_id.get("Value"))
            identity = Path(__file__).resolve().parents[2] / "work/windows/Host/ShellIcon.cs"
            self.assertIn('"' + app_id.get("Value") + '"', identity.read_text(encoding="utf-8"))
            self.assertTrue(all(v.get("Root") == "HKCU" for v in b.findall(".//{*}RegistryValue")))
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
