"""Generates docs/LifeHub_Project_Tracker.xlsx from docs/tracker_data.json.
Update flow: edit statuses (tools/tracker_set.py or the JSON), run this script, run scripts/recalc.py."""
import json, sys, datetime
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.utils import get_column_letter
from openpyxl.comments import Comment

src = sys.argv[1] if len(sys.argv) > 1 else "docs/tracker_data.json"
out = sys.argv[2] if len(sys.argv) > 2 else "docs/LifeHub_Project_Tracker.xlsx"
d = json.load(open(src))
F = "Arial"
PURPLE, BLUE, INK, GREY = "4C3BCF", "2F6FED", "1B1F3B", "F3F4FA"
hfont = Font(name=F, bold=True, color="FFFFFF", size=11)
hfill = PatternFill("solid", fgColor=PURPLE)
thin = Side(style="thin", color="D5D8E8"); border = Border(left=thin, right=thin, top=thin, bottom=thin)
base = Font(name=F, size=10, color=INK); inputf = Font(name=F, size=10, color="0000FF")
wrap = Alignment(wrap_text=True, vertical="top")
STAT = ["Не начато", "В работе", "Выполнено", "Ошибка", "Заблокировано"]
COLORS = {"Выполнено": ("C6F0D5", "0B5D2A"), "В работе": ("D6E4FF", "1B3F99"), "Не начато": ("ECECF2", "4A4F63"), "Ошибка": ("FFD3D3", "8A1212"), "Заблокировано": ("FFE2B8", "8A4B00")}
TCOL = {"Пройден": COLORS["Выполнено"], "Не пройден": COLORS["Ошибка"], "Не выполнен": COLORS["Не начато"]}

wb = Workbook()
def header(ws, row, titles, widths):
    for i, (t, w) in enumerate(zip(titles, widths), 1):
        c = ws.cell(row=row, column=i, value=t); c.font = hfont; c.fill = hfill; c.border = border
        c.alignment = Alignment(wrap_text=True, vertical="center", horizontal="center")
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.row_dimensions[row].height = 32
def body(ws, r, vals, input_cols=()):
    for i, v in enumerate(vals, 1):
        c = ws.cell(row=r, column=i, value=v); c.font = inputf if i in input_cols else base; c.border = border; c.alignment = wrap
def colorize(ws, rng, mapping):
    for k, (bg, fg) in mapping.items():
        ws.conditional_formatting.add(rng, CellIsRule(operator="equal", formula=[f'"{k}"'], fill=PatternFill("solid", bgColor=bg, fgColor=bg), font=Font(name=F, bold=True, color=fg)))

# ---- Sheet 2: tasks (built first for references)
ws2 = wb.active; ws2.title = "ПОДРОБНЫЕ ЗАДАЧИ"
cols = ["ID", "Этап", "Раздел", "Задача", "Подробное описание", "Приоритет", "Статус", "Процент выполнения", "Результат", "Проверка", "Найденные ошибки", "Способ исправления", "Дата начала", "Дата завершения", "Ручной % (для «В работе» и «Ошибка»)"]
header(ws2, 1, cols, [8, 18, 16, 34, 44, 11, 15, 13, 40, 32, 28, 30, 13, 13, 17])
N = len(d["tasks"]); LAST = max(N + 60, 200)
for r, t in enumerate(d["tasks"], 2):
    body(ws2, r, [t["id"], t["stage"], t["section"], t["task"], t["desc"], t["prio"], t["status"], None, t["result"], t["check"], t["errors"], t["fix"],
                  datetime.date.fromisoformat(t["start"]) if t["start"] else None, datetime.date.fromisoformat(t["end"]) if t["end"] else None, (t["pct"] / 100 if t["status"] in ("В работе", "Ошибка") else None)], input_cols=(7, 15))
for r in range(2, LAST + 1):
    ws2.cell(row=r, column=8, value=f'=IF(A{r}="","",IF(G{r}="Выполнено",1,IF(OR(G{r}="Не начато",G{r}="Заблокировано"),0,IF(O{r}="",0,O{r}))))')
    ws2.cell(row=r, column=8).number_format = "0%"; ws2.cell(row=r, column=8).font = base; ws2.cell(row=r, column=8).border = border
    ws2.cell(row=r, column=15).number_format = "0%"; ws2.cell(row=r, column=15).font = inputf; ws2.cell(row=r, column=15).border = border
    for c in (13, 14): ws2.cell(row=r, column=c).number_format = "DD.MM.YYYY"; ws2.cell(row=r, column=c).border = border
dv = DataValidation(type="list", formula1='"' + ",".join(STAT) + '"', allow_blank=True); ws2.add_data_validation(dv); dv.add(f"G2:G{LAST}")
dvp = DataValidation(type="list", formula1='"Высокий,Средний,Низкий"', allow_blank=True); ws2.add_data_validation(dvp); dvp.add(f"F2:F{LAST}")
colorize(ws2, f"G2:G{LAST}", COLORS)
ws2.conditional_formatting.add(f"H2:H{LAST}", FormulaRule(formula=['AND(H2<>"",H2>=1)'], font=Font(name=F, bold=True, color="0B5D2A")))
ws2.freeze_panes = "E2"; ws2.auto_filter.ref = f"A1:O{LAST}"
ws2["O1"].comment = Comment("Заполняется только для задач «В работе» или «Ошибка». Для остальных статусов процент считается автоматически.", "LifeHub")

# ---- Sheet 1: progress
ws1 = wb.create_sheet("ОБЩИЙ ПРОГРЕСС", 0); ws1.sheet_view.showGridLines = False
ws1.column_dimensions["A"].width = 34; ws1.column_dimensions["B"].width = 22
for c in "CDEFG": ws1.column_dimensions[c].width = 15
ws1["A1"] = "LifeHub — общий прогресс"; ws1["A1"].font = Font(name=F, size=18, bold=True, color=PURPLE)
ws1["A2"] = "One platform. Endless possibilities."; ws1["A2"].font = Font(name=F, size=10, italic=True, color="6B7090")
T = "'ПОДРОБНЫЕ ЗАДАЧИ'"
rows = [("Название задачи", "Преобразование CreatorPilot в LifeHub", None),
        ("Всего задач", f'=COUNTA({T}!A2:A{LAST})', "0"),
        ("Выполнено", f'=COUNTIF({T}!G2:G{LAST},"Выполнено")', "0"),
        ("В процессе", f'=COUNTIF({T}!G2:G{LAST},"В работе")', "0"),
        ("Не начато", f'=COUNTIF({T}!G2:G{LAST},"Не начато")', "0"),
        ("Ошибки", f'=COUNTIF({T}!G2:G{LAST},"Ошибка")', "0"),
        ("Заблокировано (ждёт владельца)", f'=COUNTIF({T}!G2:G{LAST},"Заблокировано")', "0"),
        ("Общий процент выполнения", f'=IFERROR(AVERAGE({T}!H2:H{LAST}),0)', "0.0%"),
        ("Дата последнего обновления", f'=MAX({T}!M2:N{LAST})', "DD.MM.YYYY"),
        ("Тестов пройдено", "=COUNTIF('ТЕСТИРОВАНИЕ'!E2:E200,\"Пройден\")", "0"),
        ("Тестов не пройдено", "=COUNTIF('ТЕСТИРОВАНИЕ'!E2:E200,\"Не пройден\")", "0"),
        ("Тестов ещё не выполнено", "=COUNTIF('ТЕСТИРОВАНИЕ'!E2:E200,\"Не выполнен\")", "0")]
for i, (k, v, fmt) in enumerate(rows, 4):
    a = ws1.cell(row=i, column=1, value=k); a.font = Font(name=F, bold=True, size=11, color=INK); a.fill = PatternFill("solid", fgColor=GREY); a.border = border
    b = ws1.cell(row=i, column=2, value=v); b.font = Font(name=F, size=11, bold=(k == "Общий процент выполнения"), color=PURPLE if k == "Общий процент выполнения" else INK); b.border = border; b.alignment = Alignment(horizontal="left")
    if fmt: b.number_format = fmt
ws1["A17"] = "По этапам"; ws1["A17"].font = Font(name=F, bold=True, size=12, color=PURPLE)
for i, h in enumerate(["Этап", "Всего", "Выполнено", "Средний %"], 1):
    c = ws1.cell(row=18, column=i, value=h); c.font = hfont; c.fill = hfill; c.border = border; c.alignment = Alignment(horizontal="center")
stages = []
for t in d["tasks"]:
    if t["stage"] not in stages: stages.append(t["stage"])
for i, s in enumerate(stages, 19):
    ws1.cell(row=i, column=1, value=s)
    ws1.cell(row=i, column=2, value=f'=COUNTIF({T}!B2:B{LAST},A{i})')
    ws1.cell(row=i, column=3, value=f'=COUNTIFS({T}!B2:B{LAST},A{i},{T}!G2:G{LAST},"Выполнено")')
    ws1.cell(row=i, column=4, value=f'=IFERROR(AVERAGEIF({T}!B2:B{LAST},A{i},{T}!H2:H{LAST}),0)'); ws1.cell(row=i, column=4).number_format = "0%"
    for c in range(1, 5): ws1.cell(row=i, column=c).font = base; ws1.cell(row=i, column=c).border = border
from openpyxl.formatting.rule import DataBarRule
ws1.conditional_formatting.add(f"D19:D{18+len(stages)}", DataBarRule(start_type="num", start_value=0, end_type="num", end_value=1, color=BLUE))
ws1.conditional_formatting.add("B11", DataBarRule(start_type="num", start_value=0, end_type="num", end_value=1, color=PURPLE))
lg = 20 + len(stages)
ws1.cell(row=lg, column=1, value="Как пользоваться").font = Font(name=F, bold=True, size=12, color=PURPLE)
for j, line in enumerate(["Синим шрифтом отмечены ячейки для ручного ввода (статус, ручной %).", "Статус выбирается из списка. Процент для «Выполнено», «Не начато» и «Заблокировано» считается сам.", "Для «В работе» и «Ошибка» впиши процент в последний столбец листа «ПОДРОБНЫЕ ЗАДАЧИ».", "Новые строки добавляются внизу списка: формулы уже подготовлены до строки %d." % LAST, "Файл пересобирается скриптом tools/build_tracker.py из docs/tracker_data.json."], lg + 1):
    ws1.cell(row=j, column=1, value=line).font = base

# ---- Sheet 3
ws3 = wb.create_sheet("ТЕСТИРОВАНИЕ")
header(ws3, 1, ["Название теста", "Проверяемая функция", "Ожидаемый результат", "Фактический результат", "Статус", "Ошибка", "Исправление", "Дата проверки"], [34, 34, 30, 36, 14, 28, 28, 14])
for r, t in enumerate(d["tests"], 2):
    body(ws3, r, t[:7] + [datetime.date.fromisoformat(t[7]) if t[7] else None], input_cols=(5,)); ws3.cell(row=r, column=8).number_format = "DD.MM.YYYY"
dv3 = DataValidation(type="list", formula1='"Пройден,Не пройден,Не выполнен"', allow_blank=True); ws3.add_data_validation(dv3); dv3.add("E2:E200"); colorize(ws3, "E2:E200", TCOL)
ws3.freeze_panes = "A2"; ws3.auto_filter.ref = "A1:H200"

# ---- Sheet 4
ws4 = wb.create_sheet("БЕЗОПАСНОСТЬ")
header(ws4, 1, ["Проверка", "Уязвимость", "Уровень риска", "Результат", "Исправление", "Повторная проверка"], [28, 30, 14, 52, 34, 28])
for r, t in enumerate(d["security"], 2): body(ws4, r, t)
dv4 = DataValidation(type="list", formula1='"Высокий,Средний,Низкий"', allow_blank=True); ws4.add_data_validation(dv4); dv4.add("C2:C200")
for k, (bg, fg) in {"Высокий": COLORS["Ошибка"], "Средний": COLORS["Заблокировано"], "Низкий": COLORS["Выполнено"]}.items():
    ws4.conditional_formatting.add("C2:C200", CellIsRule(operator="equal", formula=[f'"{k}"'], fill=PatternFill("solid", bgColor=bg, fgColor=bg), font=Font(name=F, bold=True, color=fg)))
ws4.freeze_panes = "A2"; ws4.auto_filter.ref = "A1:F200"

# ---- Sheet 5
ws5 = wb.create_sheet("МОНЕТИЗАЦИЯ")
header(ws5, 1, ["Область", "Что проверяем", "Результат проверки", "Примечание", "Статус"], [24, 38, 38, 42, 16])
for r, t in enumerate(d["monet"], 2): body(ws5, r, t, input_cols=(5,))
dv5 = DataValidation(type="list", formula1='"' + ",".join(STAT) + '"', allow_blank=True); ws5.add_data_validation(dv5); dv5.add("E2:E200"); colorize(ws5, "E2:E200", COLORS)
ws5.freeze_panes = "A2"; ws5.auto_filter.ref = "A1:E200"

# ---- Sheet 6
ws6 = wb.create_sheet("ОТЧЁТЫ")
header(ws6, 1, ["Дата", "Что сделано", "Что проверено", "Что не работает", "Какие ошибки исправлены", "Процент готовности", "Следующие действия"], [13, 48, 36, 40, 34, 14, 36])
for r, t in enumerate(d["reports"], 2):
    body(ws6, r, [datetime.date.fromisoformat(t[0])] + t[1:]); ws6.cell(row=r, column=1).number_format = "DD.MM.YYYY"; ws6.cell(row=r, column=6).number_format = "0%"
ws6.freeze_panes = "A2"; ws6.auto_filter.ref = "A1:G200"
for ws in wb.worksheets: ws.sheet_properties.tabColor = PURPLE if ws.title == "ОБЩИЙ ПРОГРЕСС" else BLUE
wb.save(out); print("saved", out, N, "tasks")
