import type { VaultCard } from '../../api/vaultRepository';

export function money(n: number | null | undefined, digits = 0): string {
  if (n == null) return '—';
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '—';
  }
}

export function cardSubtitle(c: Pick<VaultCard, 'year' | 'setName' | 'releaseName' | 'cardNumber' | 'parallelName'>): string {
  const parts = [c.year, c.releaseName ?? c.setName, c.cardNumber ? `#${c.cardNumber}` : null, c.parallelName];
  return parts.filter(Boolean).join(' · ');
}

export function gradeLabel(c: Pick<VaultCard, 'gradeCompany' | 'gradeValue'>): string | null {
  if (!c.gradeCompany) return null;
  return `${c.gradeCompany} ${c.gradeValue ?? ''}`.trim();
}

export function valueNote(c: Pick<VaultCard, 'valueUsd' | 'valueStatus' | 'valueSampleCount'>): string {
  if (c.valueUsd != null) return `Median of ${c.valueSampleCount} recent sale${c.valueSampleCount === 1 ? '' : 's'}`;
  if (c.valueStatus === 'no_sales') return 'No recent sales found';
  if (c.valueStatus === 'error') return 'Could not price this yet';
  return 'Pricing…';
}
