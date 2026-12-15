import pdfplumber
import openpyxl

# Paths to input PDF and output Excel files
pdf_path = r"/Users/anirudh/Downloads/stmt_to_excl/stmtu.pdf"
excel_path = r"/Users/anirudh/Downloads/stmt_to_excl/stmtu.xlsx"

# Initialize workbook
wb = openpyxl.Workbook()
ws = wb.active
ws.title = "Data"

# Define column headers
headers = ["SNo.", "Posting Date", "Document No.", "Document Date", "Document Type",
           "Line Narration", "Branch Code", "Debit Amount", "Credit Amount", "Running Balance"]
ws.append(headers)

# Open the PDF file
with pdfplumber.open(pdf_path) as pdf:
    for page in pdf.pages:
        # Extract tables from the page
        tables = page.extract_tables()
        for table in tables:
            for row in table:
                ws.append(row)  # Append rows to Excel

# Save to Excel
wb.save(excel_path)
print(f"Data saved to {excel_path}")
