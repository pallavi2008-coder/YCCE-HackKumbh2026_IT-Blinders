export function formatDateTime(isoString) {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatShortDate(isoString) {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
  });
}

export function getRiskLabel(risk) {
  switch (risk) {
    case 'critical':
      return 'Critical';
    case 'moderate':
      return 'Moderate Risk';
    case 'safe':
      return 'Safe';
    default:
      return 'Unknown';
  }
}

export function getTrendLabel(trend) {
  switch (trend) {
    case 'rapid_decline':
      return 'Rapid Decline';
    case 'declining':
      return 'Declining';
    case 'stable':
      return 'Stable';
    case 'rising':
      return 'Recovering';
    default:
      return 'Unknown';
  }
}

export function getRiskColor(risk) {
  switch (risk) {
    case 'critical':
      return '#F05252';
    case 'moderate':
      return '#F59E0B';
    case 'safe':
      return '#22C55E';
    default:
      return '#94A3B8';
  }
}

export function exportToCsv(filename, rows) {
  if (!rows || rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const csvLines = [
    headers.join(','),
    ...rows.map((row) =>
      headers
        .map((key) => {
          const val = row[key] ?? '';
          const escaped = String(val).replace(/"/g, '""');
          return `"${escaped}"`;
        })
        .join(',')
    ),
  ];
  const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
