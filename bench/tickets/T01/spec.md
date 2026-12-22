# T01 spec: safe CSV export

Payroll officers open our CSV files in spreadsheet programs. Today `toCsv` joins cells with commas, so a name with a comma or a line break breaks the file, and a cell that starts with `=` can run as a formula when the file is opened.

Goal: `toCsv` writes RFC 4180 CSV and neutralizes spreadsheet formulas. No other behavior changes.
