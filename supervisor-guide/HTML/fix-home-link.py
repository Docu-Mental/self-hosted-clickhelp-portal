import pathlib

old = '"id":"c8cf8b44-1844-3622-c8dc-f4304bb8f536","t":"Home","imgs":{},"c":[],"s":0,"d":0,"e":1,"vals":{"_customCssClass":null,"actionType":"OpenLink","_url":"../index.html"}}'
new = old.replace('"_url":"../index.html"', '"_url":"../../index.html"')  # adjust ../ count if needed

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