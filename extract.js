/*
 * Statement PDF -> table row extraction.
 *
 * Pure logic: takes positioned text items per page and returns rows that
 * match the column layout of the statement (same columns as xp.py).
 * Runs in the browser and in Node (module.exports).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.StatementExtractor = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var HEADERS = [
    'SNo.', 'Posting Date', 'Document No.', 'Document Date', 'Document Type',
    'Line Narration', 'Branch Code', 'Debit Amount', 'Credit Amount', 'Running Balance'
  ];

  // Header label patterns per output column. Matched against the text of a
  // line, so split PDF text items (e.g. "Posting" + "Date") still match.
  // Spaces are optional inside a label because pdf.js can join words that are
  // close together ("DocumentNo.").
  var COLUMN_PATTERNS = [
    { col: 0, patterns: [/\bs\s*no\b/, /\bsl\s*no\b/, /\bsr\s*no\b/, /\bserial\s*no\b/] },
    { col: 1, patterns: [/\bposting\s*date\b/, /\btxn\s*date\b/, /\btransaction\s*date\b/] },
    { col: 2, patterns: [/\bdocument\s*no\b/, /\bdoc\s*no\b/, /\bdocument\s*number\b/, /\bcheque\s*no\b/, /\bchq\s*\/?\s*no\b/, /\bref\s*no\b/] },
    { col: 3, patterns: [/\bdocument\s*date\b/, /\bdoc\s*date\b/] },
    { col: 4, patterns: [/\bdocument\s*type\b/, /\bdoc\s*type\b/] },
    { col: 5, patterns: [/\bline\s*narration\b/, /\bnarration\b/, /\bparticulars\b/, /\bdescription\b/, /\bremarks\b/] },
    { col: 6, patterns: [/\bbranch\s*code\b/, /\bbranch\b/] },
    { col: 7, patterns: [/\bdebit\s*amount\b/, /\bdebit\b/, /\bwithdrawal\s*(amount|amt)?\b/, /\bwithdrawals?\b/] },
    { col: 8, patterns: [/\bcredit\s*amount\b/, /\bcredit\b/, /\bdeposit\s*(amount|amt)?\b/, /\bdeposits?\b/] },
    { col: 9, patterns: [/\brunning\s*balance\b/, /\bclosing\s*balance\b/, /\bbalance\b/] }
  ];

  var NOISE_RE = /^(page\b|pg\.?\s*\d|continued\b|contd\.?\b|\(continued\)|this is a (computer|system) generated|end of statement)/i;

  function itemHeight(item) {
    return item.h > 0 ? item.h : 8;
  }

  // Group text items into visual lines (top to bottom).
  function groupLines(items) {
    var sorted = items.slice().sort(function (a, b) {
      return (b.y - a.y) || (a.x - b.x);
    });
    var lines = [];
    for (var i = 0; i < sorted.length; i++) {
      var it = sorted[i];
      var line = lines[lines.length - 1];
      var tol = Math.max(2, 0.35 * Math.min(line ? itemHeight(line.items[0]) : 8, itemHeight(it)));
      if (line && Math.abs(line.y - it.y) <= tol) {
        line.items.push(it);
      } else {
        lines.push({ y: it.y, items: [it] });
      }
    }
    for (var j = 0; j < lines.length; j++) {
      lines[j].items.sort(function (a, b) { return a.x - b.x; });
    }
    return lines;
  }

  // Match column label patterns against header cells (one cell = one label).
  function matchCells(cells) {
    var matches = [];
    for (var c = 0; c < COLUMN_PATTERNS.length; c++) {
      var def = COLUMN_PATTERNS[c];
      var hit = null;
      for (var i = 0; i < cells.length && !hit; i++) {
        var text = cells[i].text.toLowerCase();
        for (var p = 0; p < def.patterns.length; p++) {
          if (def.patterns[p].test(text)) { hit = cells[i]; break; }
        }
      }
      if (hit) matches.push({ col: def.col, x0: hit.x });
    }
    return matches;
  }

  // Fallback for labels split into adjacent items (e.g. "Posting" + "Date").
  // Returns [{col, x0}, ...] sorted by x, or null.
  function detectHeaderFromLineItems(items) {
    if (!items || items.length < 3) return null;
    var text = '';
    var ranges = [];
    for (var i = 0; i < items.length; i++) {
      if (text) text += ' ';
      var start = text.length;
      text += items[i].str;
      ranges.push({ start: start, end: text.length, x: items[i].x });
    }
    var lower = text.toLowerCase();
    var matches = [];
    for (var c = 0; c < COLUMN_PATTERNS.length; c++) {
      var def = COLUMN_PATTERNS[c];
      var best = null;
      for (var p = 0; p < def.patterns.length; p++) {
        var m = def.patterns[p].exec(lower);
        if (m && (!best || m.index < best.index)) best = m;
      }
      if (!best) continue;
      for (var r = 0; r < ranges.length; r++) {
        if (best.index >= ranges[r].start && best.index < ranges[r].end) {
          matches.push({ col: def.col, x0: ranges[r].x });
          break;
        }
      }
    }
    if (matches.length < 4) return null;
    matches.sort(function (a, b) { return a.x0 - b.x0; });
    var unique = [];
    for (var u = 0; u < matches.length; u++) {
      if (!unique.length || Math.abs(unique[unique.length - 1].x0 - matches[u].x0) > 0.5) {
        unique.push(matches[u]);
      }
    }
    return unique.length >= 4 ? unique : null;
  }

  function dedupeColumns(matches) {
    matches.sort(function (a, b) { return a.x0 - b.x0; });
    var unique = [];
    for (var i = 0; i < matches.length; i++) {
      if (!unique.length || Math.abs(unique[unique.length - 1].x0 - matches[i].x0) > 0.5) {
        unique.push(matches[i]);
      }
    }
    return unique;
  }

  /*
   * Try to read the table header starting at lines[startIdx].
   * Supports headers on two lines ("Document" above "Date" / "Type"):
   * short text-only lines that line up with the header cells are merged into
   * those cells before matching.
   * Returns { cols, endIndex } or null.
   */
  function tryHeaderBlock(lines, startIdx) {
    var anchor = lines[startIdx];
    if (!anchor || anchor.items.length < 4) return null;

    var cells = anchor.items.map(function (it) {
      return { x: it.x, text: it.str.trim() };
    });
    var h = itemHeight(anchor.items[0]);
    var maxGap = Math.max(2.5, 2.6 * h);
    var endIndex = startIdx;
    var extra = 0;

    while (extra < 2 && endIndex + 1 < lines.length) {
      var next = lines[endIndex + 1];
      if (Math.abs(anchor.y - next.y) > maxGap && Math.abs(lines[endIndex].y - next.y) > maxGap) break;
      var assigns = [];
      var ok = true;
      for (var k = 0; k < next.items.length; k++) {
        var nit = next.items[k];
        var nt = nit.str.trim();
        if (!nt || /\d/.test(nt)) { ok = false; break; }
        var best = -1;
        var bestDx = 4;
        for (var c = 0; c < cells.length; c++) {
          var dx = Math.abs(cells[c].x - nit.x);
          if (dx <= bestDx) { bestDx = dx; best = c; }
        }
        if (best < 0) { ok = false; break; }
        assigns.push({ cell: cells[best], text: nt });
      }
      if (!ok) break;
      for (var a = 0; a < assigns.length; a++) {
        assigns[a].cell.text += ' ' + assigns[a].text;
      }
      endIndex++;
      extra++;
    }

    var matched = matchCells(cells);
    // Fill columns whose label is split across several text items.
    var lineMatched = detectHeaderFromLineItems(anchor.items);
    if (lineMatched) {
      var have = {};
      for (var mi = 0; mi < matched.length; mi++) have[matched[mi].col] = true;
      for (var li = 0; li < lineMatched.length; li++) {
        if (!have[lineMatched[li].col]) {
          matched.push(lineMatched[li]);
          have[lineMatched[li].col] = true;
        }
      }
    }
    if (matched.length < 4) return null;
    matched = dedupeColumns(matched);
    if (matched.length < 4) return null;
    return { cols: matched, endIndex: endIndex };
  }

  var DATE_RE = /^\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4}$/;

  // A transaction row starts with a serial number followed by a date.
  function isTransactionStartLine(line) {
    var items = line.items;
    var serial = false;
    for (var i = 0; i < items.length; i++) {
      var s = items[i].str.trim();
      if (!serial && /^\d{1,5}$/.test(s)) { serial = true; continue; }
      if (serial && DATE_RE.test(s)) return true;
    }
    return false;
  }

  // Continuation lines only carry wrapped Document Type and/or narration text.
  function isContinuation(cells) {
    var extra = false;
    for (var i = 0; i < cells.length; i++) {
      if (!cells[i]) continue;
      if (i !== 4 && i !== 5) return false;
      extra = true;
    }
    if (!extra) return false;
    var text = (cells[4] + ' ' + cells[5]).trim();
    return !NOISE_RE.test(text);
  }

  // Put the label of Total / Closing Balance rows into the narration column.
  function summaryRow(cells) {
    var labelIndex = -1;
    var label = '';
    var closing = false;
    for (var i = 0; i < cells.length; i++) {
      var s = cells[i].trim();
      if (!s) continue;
      if (/^total$/i.test(s)) { labelIndex = i; label = s; }
      else if (/^closing\s+balance$/i.test(s)) { labelIndex = i; label = 'Closing Balance'; closing = true; }
    }
    if (labelIndex < 0) return null;
    for (var j = 0; j < cells.length; j++) {
      if (j === labelIndex || !cells[j]) continue;
      if (j !== 7 && j !== 8 && j !== 9) return null;
    }
    var row = new Array(HEADERS.length).fill('');
    row[5] = label;
    for (var k = 7; k <= 9; k++) {
      if (k !== labelIndex) row[k] = cells[k];
    }
    if (closing && !row[9]) {
      for (var m = 7; m <= 8; m++) {
        if (cells[m] && /\d/.test(cells[m])) { row[9] = cells[m]; break; }
      }
    }
    return row;
  }

  function columnForX(x, cols) {
    var chosen = cols[0].col;
    for (var i = 0; i < cols.length; i++) {
      if (x >= cols[i].x0 - 1.5) chosen = cols[i].col;
      else break;
    }
    return chosen;
  }

  function joinItems(items) {
    var out = '';
    var prev = null;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (prev && out && !/\s$/.test(out) && !/^\s/.test(it.str)) {
        var gap = it.x - prev.x1;
        if (gap > 0.15 * Math.max(itemHeight(it), itemHeight(prev))) out += ' ';
      }
      out += it.str;
      prev = it;
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  function buildRow(items, cols) {
    var cells = new Array(HEADERS.length).fill('');
    var byCol = {};
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var col = columnForX(it.x, cols);
      if (!byCol[col]) byCol[col] = [];
      byCol[col].push(it);
    }
    var filled = 0;
    var keys = Object.keys(byCol);
    for (var k = 0; k < keys.length; k++) {
      var colIndex = Number(keys[k]);
      var list = byCol[keys[k]].slice().sort(function (a, b) { return a.x - b.x; });
      cells[colIndex] = joinItems(list);
      if (cells[colIndex]) filled++;
    }
    return { cells: cells, filled: filled };
  }

  /*
   * pages: [{ width, items: [{ str, x, y, x1, h }] }]
   * returns: array of rows, each row is an array of HEADERS.length strings.
   */
  function extractRows(pages) {
    var rows = [];
    var lastCols = null;
    var lastWidth = null;

    for (var p = 0; p < pages.length; p++) {
      var page = pages[p] || {};
      var lines = groupLines(page.items || []);

      // Page titles, address blocks and "Opening Balance" sit above the first
      // transaction row. Ignore everything above it.
      var firstTx = -1;
      for (var t = 0; t < lines.length; t++) {
        if (isTransactionStartLine(lines[t])) { firstTx = t; break; }
      }
      if (firstTx < 0) continue;

      var cols = null;
      for (var h = 0; h < firstTx; h++) {
        var block = tryHeaderBlock(lines, h);
        if (block) { cols = block.cols; break; }
      }
      if (cols) {
        lastCols = cols;
        lastWidth = page.width || null;
      } else if (lastCols) {
        var scale = page.width && lastWidth ? page.width / lastWidth : 1;
        cols = lastCols.map(function (c) { return { col: c.col, x0: c.x0 * scale }; });
      } else {
        // No header seen yet: skip this page and look on the next one.
        continue;
      }

      var current = null;
      for (var l = firstTx; l < lines.length; l++) {
        var line = lines[l];
        var built = buildRow(line.items, cols);
        if (!built.filled) continue;

        if (isTransactionStartLine(line)) {
          rows.push(built.cells);
          current = built.cells;
          continue;
        }

        var summary = summaryRow(built.cells);
        if (summary) {
          rows.push(summary);
          current = null;
          continue;
        }

        if (current && isContinuation(built.cells)) {
          for (var ci = 4; ci <= 5; ci++) {
            if (built.cells[ci]) {
              current[ci] = current[ci] ? current[ci] + ' ' + built.cells[ci] : built.cells[ci];
            }
          }
          continue;
        }

        // Any other line after the table started is page text, not a row.
      }
    }
    return rows;
  }

  // Convert an amount cell to a number. "Cr" balances become negative and
  // "Dr" balances stay positive, so the running balance adds up. Placeholders
  // like "-" become empty cells. Non-amount text is kept as it is.
  function toAmount(value) {
    if (value === null || value === undefined) return '';
    var s = String(value).trim();
    if (!s) return '';
    if (/^[-–—]+$/.test(s)) return '';
    var negative = false;
    if (/^\(.*\)$/.test(s)) {
      negative = true;
      s = s.slice(1, -1).trim();
    }
    s = s.replace(/^(inr|rs\.?|₹)\s*/i, '');
    var suffix = '';
    var m = s.match(/\s+(dr|cr)\.?$/i);
    if (m) {
      suffix = m[1].toLowerCase();
      s = s.slice(0, m.index).trim();
    }
    if (!/^-?[\d,]+(\.\d+)?$/.test(s)) return value;
    var n = parseFloat(s.replace(/,/g, ''));
    if (isNaN(n)) return value;
    if (negative) n = -n;
    if (suffix === 'cr') n = -Math.abs(n);
    return n;
  }

  function formatRows(rows) {
    return rows.map(function (row) {
      var out = row.slice(0, HEADERS.length);
      while (out.length < HEADERS.length) out.push('');
      out[7] = toAmount(out[7]);
      out[8] = toAmount(out[8]);
      out[9] = toAmount(out[9]);
      return out;
    });
  }

  // Read text items from a pdf.js document and extract the rows.
  async function extractRowsFromPdf(pdf) {
    var pages = [];
    for (var i = 1; i <= pdf.numPages; i++) {
      var page = await pdf.getPage(i);
      var viewport = page.getViewport({ scale: 1 });
      var content = await page.getTextContent();
      var items = [];
      for (var j = 0; j < content.items.length; j++) {
        var it = content.items[j];
        if (typeof it.str !== 'string' || !it.str.trim()) continue;
        var t = it.transform;
        var x = t[4];
        var y = t[5];
        var h = Math.abs(t[3]) || it.height || 8;
        items.push({
          str: it.str,
          x: x,
          y: y,
          x1: x + (it.width || 0),
          h: h
        });
      }
      pages.push({ width: viewport.width, height: viewport.height, items: items });
    }
    return extractRows(pages);
  }

  return {
    HEADERS: HEADERS,
    extractRows: extractRows,
    extractRowsFromPdf: extractRowsFromPdf,
    formatRows: formatRows,
    toAmount: toAmount
  };
});
