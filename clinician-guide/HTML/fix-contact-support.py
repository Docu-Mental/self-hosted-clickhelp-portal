import pathlib

old = '"id":"37e64ee3-343a-2c48-85c2-df0c3b853d14","t":"Contact Support","imgs":{},"c":[],"s":0,"d":0,"e":1,"vals":{"_customCssClass":null,"actionType":"OpenLink","_url":"../index.html"}}'
new = old.replace('"_url":"../index.html"', '"_url":"mailto:support@demo-company.com?subject=Support%20request"')

changed = 0
for f in pathlib.Path(".").glob("*.html"):
    text = f.read_text(encoding="utf-8")
    if old in text:
        f.write_text(text.replace(old, new), encoding="utf-8")
        changed += 1
        print("updated:", f.name)
    else:
        print("no match:", f.name)

print(f"\n{changed} file(s) updated")