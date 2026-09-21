import pathlib

replacements = {
    '<a href="https://adymorse.try.clickhelp.co/smart/project-plexus-careflow/monitor-staffing-and-resource-utilization-task" target="_top">monitor staffing and resource utilization</a>':
        'monitor staffing and resource utilization',
    '<a href="https://adymorse.try.clickhelp.co/smart/project-plexus-careflow/analyze-patient-wait-times-and-capacity-task" target="_top">analyze patient wait times and capacity</a>':
        'analyze patient wait times and capacity',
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

print(f"\n{changed} file(s) updated")