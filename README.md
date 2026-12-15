# Statement PDF → Excel

A small web page that converts a bank statement PDF into an Excel file (`.xlsx`).
It runs fully in the browser on GitHub Pages. No server, no upload, no data leaves the page.

## Use it

1. Open the published GitHub Pages link.
2. Choose the statement PDF (or drag and drop it).
3. Check the preview.
4. Click **Download Excel**.

The Excel file has one sheet, `Data`, with these columns:

`SNo.`, `Posting Date`, `Document No.`, `Document Date`, `Document Type`,
`Line Narration`, `Branch Code`, `Debit Amount`, `Credit Amount`, `Running Balance`

## Publish on GitHub Pages

1. Create a new repository on GitHub (for example `statement-pdf-to-excel`).
2. Upload all files in this folder to the repository root. Keep the `vendor` folder.
3. In the repository, open **Settings → Pages**.
4. Under **Build and deployment**, select **Deploy from a branch**.
5. Pick the `main` branch and the `/ (root)` folder, then click **Save**.
6. Wait a minute. Your site is at `https://<your-username>.github.io/<repo-name>/`.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page layout |
| `style.css` | Page styles |
| `app.js` | File handling, preview, Excel download |
| `extract.js` | Reads the PDF text and rebuilds the table rows |
| `vendor/` | Local copies of pdf.js and SheetJS (no CDN needed) |
| `xp.py` | Original Python script, for local command-line use |

## Why not Python on GitHub Pages?

GitHub Pages only serves static files. It cannot run Python code.
So the website uses JavaScript versions of the same steps:
read PDF text with `pdf.js`, rebuild the rows by column position, and write the Excel file with `SheetJS`.
The result is the same table as `xp.py`.

## Run the Python script locally (optional)

```bash
pip install pdfplumber openpyxl
# edit the pdf_path and excel_path values in xp.py first
python xp.py
```

## Limits

- The converter expects the same column headers as the original script.
- Two-line headers (for example `Document` above `Date` and `Type`) are read as one header.
- Page titles, address blocks and the `Opening Balance` line above the table are skipped.
- Rows wrapped onto a second line (Document Type and narration) are joined back into one row.
- `Total` and `Closing Balance` rows stay at the end of the sheet.
- Amounts become numbers in Excel. A `Cr` balance is written as a negative number and a `Dr` balance as a positive number, so the running balance adds up.
- Password-protected PDFs and scanned (image-only) PDFs are not supported.
