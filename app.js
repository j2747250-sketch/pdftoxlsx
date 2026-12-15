(function () {
  'use strict';

  var X = window.StatementExtractor;
  var pdfjsLib = window.pdfjsLib;
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';

  var PREVIEW_LIMIT = 100;

  var fileInput = document.getElementById('file');
  var drop = document.getElementById('drop');
  var statusEl = document.getElementById('status');
  var resultEl = document.getElementById('result');
  var summaryEl = document.getElementById('summary');
  var fileInfoEl = document.getElementById('fileinfo');
  var thead = document.querySelector('#preview thead');
  var tbody = document.querySelector('#preview tbody');
  var moreEl = document.getElementById('more');
  var downloadBtn = document.getElementById('download');

  var current = null; // { rows, name }

  function setStatus(message, kind) {
    statusEl.textContent = message;
    statusEl.className = 'status' + (kind ? ' ' + kind : '');
  }

  function outputName(pdfName) {
    return pdfName.replace(/\.pdf$/i, '') + '.xlsx';
  }

  function showResult(rows, pdfName) {
    summaryEl.textContent = rows.length + (rows.length === 1 ? ' row found' : ' rows found');
    fileInfoEl.textContent = 'Preview of the first ' + Math.min(PREVIEW_LIMIT, rows.length) +
      (rows.length > PREVIEW_LIMIT ? ' rows. The Excel file has all ' + rows.length + ' rows.' : '') +
      ' Output file: ' + outputName(pdfName);

    thead.textContent = '';
    var headRow = document.createElement('tr');
    X.HEADERS.forEach(function (title) {
      var th = document.createElement('th');
      th.textContent = title;
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);

    tbody.textContent = '';
    rows.slice(0, PREVIEW_LIMIT).forEach(function (row) {
      var tr = document.createElement('tr');
      for (var c = 0; c < X.HEADERS.length; c++) {
        var td = document.createElement('td');
        var value = row[c];
        td.textContent = value === null || value === undefined ? '' : String(value);
        if (typeof value === 'number' && (c === 7 || c === 8 || c === 9)) td.className = 'num';
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    });

    moreEl.textContent = rows.length > PREVIEW_LIMIT
      ? 'Showing ' + PREVIEW_LIMIT + ' of ' + rows.length + ' rows. Download the Excel file to see them all.'
      : '';

    resultEl.hidden = false;
  }

  async function handleFile(file) {
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      setStatus('Please choose a PDF file.', 'error');
      return;
    }

    current = null;
    resultEl.hidden = true;
    setStatus('Reading PDF…');

    try {
      var buffer = await file.arrayBuffer();
      var pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
      setStatus('Extracting table rows…');
      var rawRows = await X.extractRowsFromPdf(pdf);
      if (!rawRows.length) {
        throw new Error('No table rows were found. Check that the PDF has the statement table with its column headers.');
      }
      var rows = X.formatRows(rawRows);
      current = { rows: rows, name: outputName(file.name) };
      showResult(rows, file.name);
      setStatus('Done. Check the preview, then download the Excel file.', 'ok');
    } catch (err) {
      console.error(err);
      var msg = err && err.message ? err.message : 'The file may be damaged or not supported.';
      setStatus('Could not convert this PDF. ' + msg, 'error');
    }
  }

  fileInput.addEventListener('change', function () {
    if (fileInput.files && fileInput.files[0]) handleFile(fileInput.files[0]);
  });

  ['dragenter', 'dragover'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) {
      e.preventDefault();
      drop.classList.add('over');
    });
  });

  ['dragleave', 'drop'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) {
      e.preventDefault();
      drop.classList.remove('over');
    });
  });

  drop.addEventListener('drop', function (e) {
    var files = e.dataTransfer && e.dataTransfer.files;
    if (files && files[0]) handleFile(files[0]);
  });

  downloadBtn.addEventListener('click', function () {
    if (!current) return;

    var aoa = [X.HEADERS.slice()].concat(current.rows);
    var ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [
      { wch: 7 }, { wch: 13 }, { wch: 24 }, { wch: 13 }, { wch: 14 },
      { wch: 60 }, { wch: 11 }, { wch: 16 }, { wch: 16 }, { wch: 18 }
    ];
    // Show amount cells with two decimals and thousands separators.
    for (var r = 1; r <= current.rows.length; r++) {
      for (var c = 7; c <= 9; c++) {
        var addr = XLSX.utils.encode_cell({ r: r, c: c });
        if (ws[addr] && ws[addr].t === 'n') ws[addr].z = '#,##0.00';
      }
    }
    ws['!autofilter'] = {
      ref: 'A1:' + XLSX.utils.encode_col(X.HEADERS.length - 1) + (current.rows.length + 1)
    };

    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Data');
    XLSX.writeFile(wb, current.name);
  });
})();
