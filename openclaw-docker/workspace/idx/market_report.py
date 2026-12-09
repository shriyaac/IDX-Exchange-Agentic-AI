# Week 11: weekly market report template, filled in from california_sold (Week 5 analytics).
#   python3 market_report.py 'Irvine'          -> prints the report as text
#   python3 market_report.py 'Irvine' --json   -> prints {"subject", "text", "html"} for the email agent
#
# The report has four parts: key numbers (median price, $/sq ft, days on market,
# list-to-close ratio, inventory), the monthly price trend, the 5 most recent sales,
# and a plain-English market read.
# Note: the sold data covers March-September 2026, so "weekly" means the report is
# re-sent each week with the latest numbers available, not only that week's sales.
import datetime
import html
import json
import sys

import pandas as pd

from market_stats import engine, get_market_summary, get_price_trend, market_read, money

RECENT_SALES_SQL = """
    SELECT UnparsedAddress, CloseDate, ClosePrice, ListPrice, BedroomsTotal,
           BathroomsTotalInteger, LivingArea, DaysOnMarket
    FROM california_sold
    WHERE City = %s
      AND PropertyType = 'Residential'
      AND CloseDate <= CURDATE()
    ORDER BY CloseDate DESC
    LIMIT 5
"""


def build_report(city: str) -> dict | None:
    s = get_market_summary(city)
    if s["sold_count"] == 0:
        return None
    trend = get_price_trend(city)
    recent = pd.read_sql(RECENT_SALES_SQL, engine, params=(city,))
    week = datetime.date.today().strftime("%b %d, %Y")
    subject = f"Weekly Market Report: {city} (week of {week})"

    key_numbers = [
        ("Homes sold (last 12 months)", f"{s['sold_count']:,}"),
        ("Median sold price", money(s["median_close_price"])),
        ("Average sold price", money(s["avg_close_price"])),
        ("Median price per sq ft", money(s["median_price_per_sqft"])),
        ("Days on market", f"{s['avg_dom']} average, {s['median_dom']} median"),
        ("List-to-close ratio", f"{s['list_to_close_pct']}% of asking price"),
        ("Active listings now", f"{s['active_listings']:,}"),
    ]
    first, last = trend["avg_price"].iloc[0], trend["avg_price"].iloc[-1]
    change = (last - first) / first * 100
    trend_line = (f"{trend['month'].iloc[0]} to {trend['month'].iloc[-1]}: average price "
                  f"{'up' if change >= 0 else 'down'} {abs(change):.1f}% ({money(first)} -> {money(last)})")
    read = market_read(s)

    def num(x):
        return "?" if pd.isna(x) else f"{int(x):,}"

    def sale_line(r):
        return (f"{r['UnparsedAddress'] or '(address not listed)'}: sold {money(r['ClosePrice'])} on {r['CloseDate']} "
                f"(listed {money(r['ListPrice'])}), {num(r['BedroomsTotal'])} bd / {num(r['BathroomsTotalInteger'])} ba, "
                f"{num(r['LivingArea'])} sq ft, {num(r['DaysOnMarket'])} days on market")

    # ---- plain-text version (WhatsApp preview) ----
    text = [subject, "", "Key numbers"]
    text += [f"  {label}: {value}" for label, value in key_numbers]
    text += ["", "Monthly trend"]
    text += [f"  {r['month']}: {r['sales']} sales, average {money(r['avg_price'])}" for _, r in trend.iterrows()]
    text += [f"  {trend_line}", "", "Most recent sales"]
    text += [f"  {i}. {sale_line(r)}" for i, (_, r) in enumerate(recent.iterrows(), 1)]
    text += ["", f"Market read: {read}", "Source: california_sold (MLS sold data, March-September 2026)."]

    # ---- HTML version (the email itself) ----
    e = html.escape
    cell = 'style="padding:6px 10px;border-bottom:1px solid #e5e7eb;"'
    rows_key = "".join(f"<tr><td {cell}>{e(l)}</td><td {cell}><b>{e(v)}</b></td></tr>" for l, v in key_numbers)
    rows_trend = "".join(
        f"<tr><td {cell}>{e(r['month'])}</td><td {cell}>{r['sales']}</td><td {cell}>{e(money(r['avg_price']))}</td></tr>"
        for _, r in trend.iterrows())
    items_recent = "".join(f"<li>{e(sale_line(r))}</li>" for _, r in recent.iterrows())
    body = f"""<div style="font-family:Arial,sans-serif;max-width:640px;color:#111827;">
<h2 style="margin-bottom:4px;">{e(subject)}</h2>
<p style="color:#6b7280;margin-top:0;">Residential sales from california_sold, last 12 months</p>
<h3>Key numbers</h3><table style="border-collapse:collapse;">{rows_key}</table>
<h3>Monthly trend</h3>
<table style="border-collapse:collapse;"><tr><th {cell} align="left">Month</th><th {cell} align="left">Sales</th><th {cell} align="left">Average price</th></tr>{rows_trend}</table>
<p>{e(trend_line)}</p>
<h3>Most recent sales</h3><ol>{items_recent}</ol>
<p><b>Market read:</b> {e(read)}</p>
<p style="color:#6b7280;font-size:12px;">Source: california_sold (MLS sold data, March-September 2026). Figures are estimates, not appraisals.</p>
</div>"""
    return {"subject": subject, "text": "\n".join(text), "html": body}


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if a != "--json"]
    city = " ".join(args).strip()
    if not city:
        print("Usage: python3 market_report.py '<City>' [--json]")
        sys.exit(1)
    report = build_report(city)
    if report is None:
        msg = f"No sales found for '{city}'. Check the spelling (e.g. 'Irvine')."
        print(json.dumps({"error": msg}) if "--json" in sys.argv else msg)
        sys.exit(1)
    print(json.dumps(report) if "--json" in sys.argv else report["text"])
