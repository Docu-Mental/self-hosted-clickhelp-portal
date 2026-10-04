import pathlib

replacements = {
    '"_url":"https://adymorse.try.clickhelp.co/articles/release-notes-v1-0"':
        '"_url":"../../release-notes-v01/index.html"',
    '"_url":"https://adymorse.try.clickhelp.co/articles/release-notes-v-2-0"':
        '"_url":"../../release-notes-v02/index.html"',
}

changed = 0
for f in pathlib.Path(".").glob("*.html"):
    text = f.read_text(encoding="utf-8")
    original = text
    for old, new in replacements.items():
        text = text.replace(old, new)
    if text != original:
        f.write_text(text, encoding="utf-8")
        changed += 1
        print("updated:", f.name)
    else:
        print("no match:", f.name)

print(f"\n{changed} file(s) updated")