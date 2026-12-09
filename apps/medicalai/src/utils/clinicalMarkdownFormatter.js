/**
 * Robust Clinical Markdown & Table Formatter
 * Parses Markdown tables (| a | b |), lists, code blocks, bold, italics,
 * headings, blockquotes, and alerts into sanitized, beautiful clinical HTML.
 */

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function formatInline(str) {
  if (!str) return '';
  return str
    // Inline code
    .replace(/`([^`]+)`/g, '<code class="px-1.5 py-0.5 rounded text-[11px] font-mono bg-slate-100 text-blue-700 border border-slate-200/80">$1</code>')
    // Bold with ** or __
    .replace(/\*\*(.*?)\*\*/g, '<strong class="font-semibold text-slate-900">$1</strong>')
    .replace(/__(.*?)__/g, '<strong class="font-semibold text-slate-900">$1</strong>')
    // Italic with * or _
    .replace(/\*(.*?)\*/g, '<em class="italic text-slate-700">$1</em>')
    .replace(/_([^_]+)_/g, '<em class="italic text-slate-700">$1</em>')
    // Strikethrough
    .replace(/~~(.*?)~~/g, '<del class="line-through text-slate-400">$1</del>');
}

export function formatClinicalMarkdown(rawText) {
  if (!rawText) return '';

  const lines = rawText.split('\n');
  const result = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // 1. Detect Markdown Table
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.includes('|')) {
      const tableLines = [];
      while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
        tableLines.push(lines[i].trim());
        i++;
      }

      if (tableLines.length >= 2) {
        // Parse Header
        const headerCells = tableLines[0]
          .split('|')
          .slice(1, -1)
          .map((c) => c.trim());

        // Check if second line is separator like |---|---|
        let dataStartIndex = 1;
        const isSeparator = /^\|?(\s*:?-+:?\s*\|)+\s*$/.test(tableLines[1]);
        if (isSeparator) {
          dataStartIndex = 2;
        }

        const rows = tableLines.slice(dataStartIndex).map((rowStr) =>
          rowStr
            .split('|')
            .slice(1, -1)
            .map((c) => c.trim())
        );

        let tableHtml = '<div class="my-3 overflow-x-auto rounded-xl border border-slate-200 shadow-xs bg-white">';
        tableHtml += '<table class="w-full text-left border-collapse text-[11.5px]">';
        tableHtml += '<thead class="bg-slate-50/80 border-b border-slate-200 text-slate-700 font-semibold uppercase tracking-wider text-[10px]">';
        tableHtml += '<tr>';
        headerCells.forEach((h) => {
          tableHtml += `<th class="py-2.5 px-3 border-r border-slate-200/60 last:border-r-0">${formatInline(escapeHtml(h))}</th>`;
        });
        tableHtml += '</tr></thead><tbody>';

        rows.forEach((row, rIdx) => {
          const bgClass = rIdx % 2 === 0 ? 'bg-white' : 'bg-slate-50/40';
          tableHtml += `<tr class="${bgClass} border-b border-slate-100 hover:bg-blue-50/30 transition-colors">`;
          headerCells.forEach((_, cIdx) => {
            const cellVal = row[cIdx] || '';
            tableHtml += `<td class="py-2 px-3 text-slate-700 border-r border-slate-100 last:border-r-0">${formatInline(escapeHtml(cellVal))}</td>`;
          });
          tableHtml += '</tr>';
        });

        tableHtml += '</tbody></table></div>';
        result.push(tableHtml);
        continue;
      } else {
        // Fallback single line starting with pipe
        result.push(`<p class="my-1 text-slate-800">${formatInline(escapeHtml(line))}</p>`);
        i++;
        continue;
      }
    }

    // 2. Fenced Code Block (```)
    if (trimmed.startsWith('```')) {
      const codeLines = [];
      i++; // Skip opening ```
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(escapeHtml(lines[i]));
        i++;
      }
      i++; // Skip closing ```
      result.push(
        `<pre class="my-2.5 p-3 rounded-xl bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto border border-slate-800 leading-relaxed shadow-inner"><code>${codeLines.join('\n')}</code></pre>`
      );
      continue;
    }

    // 3. Headings (# H1, ## H2, ### H3, #### H4)
    if (trimmed.startsWith('#### ')) {
      result.push(`<h4 class="text-xs font-bold text-slate-900 mt-3 mb-1 uppercase tracking-wider">${formatInline(escapeHtml(trimmed.slice(5)))}</h4>`);
      i++;
      continue;
    }
    if (trimmed.startsWith('### ')) {
      result.push(`<h3 class="text-sm font-bold text-slate-900 mt-3.5 mb-1.5 flex items-center gap-1.5 pb-1 border-b border-slate-100">${formatInline(escapeHtml(trimmed.slice(4)))}</h3>`);
      i++;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      result.push(`<h2 class="text-base font-bold text-slate-900 mt-4 mb-2 pb-1 border-b border-slate-200/80">${formatInline(escapeHtml(trimmed.slice(3)))}</h2>`);
      i++;
      continue;
    }
    if (trimmed.startsWith('# ')) {
      result.push(`<h1 class="text-lg font-extrabold text-slate-900 mt-4 mb-2">${formatInline(escapeHtml(trimmed.slice(2)))}</h1>`);
      i++;
      continue;
    }

    // 4. Blockquotes (> alert or quote)
    if (trimmed.startsWith('> ') || trimmed === '>') {
      const quoteLines = [];
      while (i < lines.length && (lines[i].trim().startsWith('> ') || lines[i].trim() === '>')) {
        const text = lines[i].trim().replace(/^>\s*/, '');
        if (text) quoteLines.push(text);
        i++;
      }
      let combinedQuote = quoteLines.join(' ');
      const isWarning = combinedQuote.includes('⚠️') || /warning|caution|alert|verification/i.test(combinedQuote);

      if (isWarning) {
        // Strip explanations from warnings, keeping strictly the headline
        if (/clinical decision support/i.test(combinedQuote) && /verification/i.test(combinedQuote)) {
          combinedQuote = '⚠️ **CLINICAL DECISION SUPPORT - ATTENDING PHYSICIAN VERIFICATION REQUIRED**';
        } else if (/patient age missing/i.test(combinedQuote)) {
          combinedQuote = '⚠️ **CRITICAL CLINICAL SAFETY WARNING: PATIENT AGE MISSING**';
        } else if (/security (policy )?notice/i.test(combinedQuote)) {
          combinedQuote = '⚠️ **SECURITY POLICY NOTICE**';
        } else if (/clinical scope notice/i.test(combinedQuote)) {
          combinedQuote = '⚠️ **CLINICAL SCOPE NOTICE**';
        }

        result.push(
          `<div class="my-1.5 py-1 px-2.5 border-l-2 border-amber-500 bg-amber-50/70 dark:bg-amber-950/30 rounded-r text-[11px] text-amber-900 dark:text-amber-200 leading-snug font-semibold">${formatInline(escapeHtml(combinedQuote))}</div>`
        );
      } else {
        result.push(
          `<div class="my-1.5 py-1 px-2.5 border-l-2 border-blue-500 bg-blue-50/50 dark:bg-blue-950/30 rounded-r text-[11px] text-slate-700 dark:text-slate-300 leading-snug">${formatInline(escapeHtml(combinedQuote))}</div>`
        );
      }
      continue;
    }

    // 5. Unordered List Items (- or * or •)
    if (/^[-*•]\s+/.test(trimmed)) {
      const listItems = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^[-*•]\s+/, '');
        listItems.push(`<li class="leading-relaxed pl-0.5">${formatInline(escapeHtml(itemText))}</li>`);
        i++;
      }
      result.push(`<ul class="my-1.5 space-y-1 list-disc list-outside pl-4 text-[12px] text-[#334155] first:mt-0 last:mb-0">${listItems.join('')}</ul>`);
      continue;
    }

    // 6. Ordered List Items (1. or 2.)
    if (/^\d+\.\s+/.test(trimmed)) {
      const listItems = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^\d+\.\s+/, '');
        listItems.push(`<li class="leading-relaxed pl-0.5">${formatInline(escapeHtml(itemText))}</li>`);
        i++;
      }
      result.push(`<ol class="my-1.5 space-y-1 list-decimal list-outside pl-4 text-[12px] text-[#334155] first:mt-0 last:mb-0">${listItems.join('')}</ol>`);
      continue;
    }

    // 7. Horizontal Rule
    if (/^(---|___|\*\*\*)$/.test(trimmed)) {
      result.push('<hr class="my-2.5 border-t border-slate-100" />');
      i++;
      continue;
    }

    // 8. Blank line (paragraph break)
    if (trimmed === '') {
      i++;
      continue;
    }

    // 9. Standard Paragraph
    result.push(`<p class="my-1 text-[12px] leading-relaxed text-[#16233B] first:mt-0 last:mb-0">${formatInline(escapeHtml(trimmed))}</p>`);
    i++;
  }

  return result.join('\n');
}

