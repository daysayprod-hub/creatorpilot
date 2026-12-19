"""Usage: python tools/tracker_set.py ID STATUS [PCT] [--result TEXT] [--check TEXT] [--errors TEXT] [--fix TEXT]
Updates docs/tracker_data.json and rebuilds docs/LifeHub_Project_Tracker.xlsx."""
import json, sys, datetime, subprocess
a = sys.argv[1:]; tid, status = a[0], a[1]
pct = int(a[2]) if len(a) > 2 and a[2].isdigit() else None
opts = {a[i][2:]: a[i + 1] for i in range(len(a) - 1) if a[i].startswith("--")}
p = "docs/tracker_data.json"; d = json.load(open(p)); today = datetime.date.today().isoformat()
for t in d["tasks"]:
    if t["id"] == tid:
        t["status"] = status
        if pct is not None: t["pct"] = pct
        elif status == "Выполнено": t["pct"] = 100
        for k in ("result", "check", "errors", "fix"):
            if k in opts: t[k] = opts[k]
        if status != "Не начато" and not t["start"]: t["start"] = today
        if status == "Выполнено": t["end"] = today
        break
else: sys.exit("unknown id " + tid)
json.dump(d, open(p, "w"), ensure_ascii=False, indent=1)
subprocess.run([sys.executable, "tools/build_tracker.py"], check=True)
