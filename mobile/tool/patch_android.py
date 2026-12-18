"""Patch the generated Android project: Google services plugin, permissions, Arabic label."""
import pathlib, re

root = pathlib.Path("android")

def patch(path_kts, path_groovy, fn):
    p = root / path_kts if (root / path_kts).exists() else root / path_groovy
    s = p.read_text()
    s2 = fn(s, p.suffix == ".kts")
    p.write_text(s2)
    print("patched", p)

def settings(s, kts):
    if "com.google.gms.google-services" in s:
        return s
    line = '    id("com.google.gms.google-services") version "4.4.2" apply false\n' if kts else '    id "com.google.gms.google-services" version "4.4.2" apply false\n'
    return re.sub(r"(plugins\s*\{\n)", r"\1" + line, s, count=1)

def app(s, kts):
    if "com.google.gms.google-services" not in s:
        line = '    id("com.google.gms.google-services")\n' if kts else '    id "com.google.gms.google-services"\n'
        s = re.sub(r"(plugins\s*\{\n)", r"\1" + line, s, count=1)
    return s

patch("settings.gradle.kts", "settings.gradle", settings)
patch("app/build.gradle.kts", "app/build.gradle", app)

m = root / "app/src/main/AndroidManifest.xml"
x = m.read_text()
perms = ['android.permission.INTERNET', 'android.permission.POST_NOTIFICATIONS']
for perm in perms:
    if perm not in x:
        x = x.replace("<application", f'<uses-permission android:name="{perm}"/>\n    <application', 1)
x = re.sub(r'android:label="[^"]*"', 'android:label="رواء"', x, count=1)
m.write_text(x)
print("patched", m)
