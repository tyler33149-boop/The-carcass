"""Builds Foundry.xlsx (uploaded to Google Drive, converted to a Google Sheet)."""
import datetime as dt
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.utils import get_column_letter

HDR = PatternFill("solid", fgColor="1F3A4D")
INP = PatternFill("solid", fgColor="FFF4CC")
WHITE = Font(bold=True, color="FFFFFF")

TABS = {
 "Prospects": ["ID","Date found","Business name","Town","Province","Type","Business phone","Public email",
   "Website","Facebook","Google profile","Score (0-10)","Problem 1","Problem 2","Problem 3",
   "Recommended plan","Mockup link","Status","Last contact","Notes"],
 "To Review": ["Review ID","Date added","Item type","Prospect / Lead ID","Business name","Link or file",
   "What it is","Decision","Tyler's notes","Date decided","Date sent"],
 "Leads": ["Lead ID","Submitted at","Business name","Owner name","Town","Phone","Email","Best time to call",
   "Type","Problems checked","One customer is worth","Budget","Comments","Consent given",
   "Consent timestamp","Heat","Matched plan","Status","Calls made"],
 "Calls": ["Date","Lead ID","Business name","Phone","Minutes","Outcome","Summary","Cost (CAD)","Agent / conversation ID"],
 "Clients": ["Client","Plan","Start date","Monthly fee (CAD)","Included minutes","Minutes used this month",
   "Overage minutes","Overage charge (CAD)","Earliest cancel date","Renewal date","Status"],
 "Do Not Contact": ["Date added","Business name","Phone","Email","How they said no","Notes"],
}
WIDTH = 18
LISTS = {
 ("Prospects","R"): "New,Mockup built,In review,Emailed,Follow-up sent,Replied,Form filled,Won,Lost,Do not contact",
 ("Prospects","P"): "Get Found,Never Miss a Call,Fully Handled,One-time website",
 ("To Review","C"): "Email,Mockup link,Call script,Voicemail script,Quote,Live website,Reply email",
 ("To Review","H"): "Waiting,Approved,Changes needed,Rejected",
 ("Leads","N"): "Yes,No",
 ("Leads","P"): "Hot,Warm,Cold",
 ("Leads","R"): "New,Reply drafted,Reply sent,Call booked,Talked to Tyler,Quoted,Won,Lost,Do not contact",
 ("Calls","F"): "Booked call,Call back later,Not interested,Do not call,Voicemail,No answer,Wrong number",
 ("Clients","B"): "Get Found,Never Miss a Call,Fully Handled,One-time website",
 ("Clients","K"): "Active,Paused,Cancelled",
 ("Do Not Contact","E"): "Email reply,Phone call,Form,In person,Other",
}

wb = Workbook(); wb.remove(wb.active)
for name, cols in TABS.items():
    ws = wb.create_sheet(name)
    ws.append(cols)
    for i, _ in enumerate(cols, 1):
        c = ws.cell(1, i); c.fill = HDR; c.font = WHITE
        c.alignment = Alignment(wrap_text=True, vertical="center")
        ws.column_dimensions[get_column_letter(i)].width = WIDTH
    ws.freeze_panes = "A2"
    for (tab, col), vals in LISTS.items():
        if tab == name:
            dv = DataValidation(type="list", formula1=f'"{vals}"', allow_blank=True)
            dv.add(f"{col}2:{col}1000"); ws.add_data_validation(dv)

# Clients formulas (overage rate lives on Scoreboard!B6)
cl = wb["Clients"]
for r in range(2, 51):
    cl[f"G{r}"] = f'=IF(A{r}="","",MAX(0,F{r}-E{r}))'
    cl[f"H{r}"] = f'=IF(A{r}="","",G{r}*Scoreboard!$B$7)'
    cl[f"I{r}"] = f'=IF(OR(C{r}="",B{r}="One-time website"),"",EDATE(C{r},3))'
    for col in "CIJ": cl[f"{col}{r}"].number_format = "yyyy-mm-dd"
    for col in "DH": cl[f"{col}{r}"].number_format = '"$"#,##0.00'

# Scoreboard
sb = wb.create_sheet("Scoreboard")
sb["A1"] = "Foundry Scoreboard"; sb["A1"].font = Font(bold=True, size=14)
sb["A2"] = "Yellow cells are settings you can change. Everything else is a formula."
rules = [("Weekly call cost alert (CAD)", 25), ("Max calls per day", 25), ("Max calls per lead, ever", 2),
         ("Client overage rate (CAD/min)", 0.40), ("Outbound call cap (minutes)", 3)]
sb["A3"] = "Setting"; sb["B3"] = "Value"; sb["C3"] = "Source"
for i, (k, v) in enumerate(rules, 4):
    sb[f"A{i}"] = k; sb[f"B{i}"] = v; sb[f"B{i}"].fill = INP; sb[f"C{i}"] = "Tyler's Foundry brief, section 8"
for c in ("A3","B3","C3"): sb[c].font = Font(bold=True)

H = ["Week starting (Mon)","Prospects found","Emails sent","Forms filled","Hot leads","Calls made",
     "Call minutes","Call cost (CAD)","Cost per lead (CAD)","Over cost alert?","Deals closed","MRR (CAD)"]
hr = 10
sb[f"A{hr-1}"] = "Weekly totals (Friday report covers Mon-Sun)"; sb[f"A{hr-1}"].font = Font(bold=True)
for i, h in enumerate(H, 1):
    c = sb.cell(hr, i, h); c.fill = HDR; c.font = WHITE; c.alignment = Alignment(wrap_text=True)
    sb.column_dimensions[get_column_letter(i)].width = 16
sb.column_dimensions["A"].width = 30; sb.column_dimensions["C"].width = 32
for k in range(12):
    r = hr + 1 + k
    if k == 0:
        sb[f"A{r}"] = dt.date(2026, 11, 16); sb[f"A{r}"].fill = INP
    else:
        sb[f"A{r}"] = f"=A{r-1}+7"
    w = f'">="&$A{r},{{col}},"<"&($A{r}+7)'
    def rng(tab, col): return f"'{tab}'!{col}:{col}"
    sb[f"B{r}"] = f"=COUNTIFS({rng('Prospects','B')},\">=\"&$A{r},{rng('Prospects','B')},\"<\"&($A{r}+7))"
    sb[f"C{r}"] = (f"=COUNTIFS({rng('To Review','C')},\"Email\",{rng('To Review','K')},\">=\"&$A{r},"
                   f"{rng('To Review','K')},\"<\"&($A{r}+7))")
    sb[f"D{r}"] = f"=COUNTIFS({rng('Leads','B')},\">=\"&$A{r},{rng('Leads','B')},\"<\"&($A{r}+7))"
    sb[f"E{r}"] = (f"=COUNTIFS({rng('Leads','P')},\"Hot\",{rng('Leads','B')},\">=\"&$A{r},"
                   f"{rng('Leads','B')},\"<\"&($A{r}+7))")
    sb[f"F{r}"] = f"=COUNTIFS({rng('Calls','A')},\">=\"&$A{r},{rng('Calls','A')},\"<\"&($A{r}+7))"
    sb[f"G{r}"] = f"=SUMIFS({rng('Calls','E')},{rng('Calls','A')},\">=\"&$A{r},{rng('Calls','A')},\"<\"&($A{r}+7))"
    sb[f"H{r}"] = f"=SUMIFS({rng('Calls','H')},{rng('Calls','A')},\">=\"&$A{r},{rng('Calls','A')},\"<\"&($A{r}+7))"
    sb[f"I{r}"] = f'=IFERROR(H{r}/D{r},"")'
    sb[f"J{r}"] = f'=IF(H{r}>$B$4,"YES - stop calls","")'
    sb[f"K{r}"] = f"=COUNTIFS({rng('Clients','C')},\">=\"&$A{r},{rng('Clients','C')},\"<\"&($A{r}+7))"
    sb[f"L{r}"] = (f"=SUMIFS({rng('Clients','D')},{rng('Clients','K')},\"Active\","
                   f"{rng('Clients','C')},\"<\"&($A{r}+7))")
    sb[f"A{r}"].number_format = "yyyy-mm-dd"
    for col in "HIL": sb[f"{col}{r}"].number_format = '"$"#,##0.00'
sb.freeze_panes = f"A{hr+1}"

wb.save("Foundry.xlsx")
print("saved")
