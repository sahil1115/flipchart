import type { ReactNode } from 'react';

/**
 * One analysis card: a tag, a title, the formula, then its figures. The
 * Quant analysis and Pair check pages share it.
 */
export function Card({
  id,
  tag,
  title,
  formula,
  children,
  wide = false,
  double = false,
  solo = false,
}: {
  id: string;
  tag: string;
  title: string;
  formula: ReactNode;
  children: ReactNode;
  /** The whole row. */
  wide?: boolean;
  /** Two columns of the grid (the whole row when there are two or fewer). */
  double?: boolean;
  /** One column of three, but the whole row of two, where it has no partner. */
  solo?: boolean;
}) {
  return (
    <article
      className={`quant-card${wide ? ' wide' : double ? ' double' : solo ? ' solo' : ''}`}
      aria-labelledby={`${id}-title`}
      data-testid={`quant-${id}`}
    >
      <p className="quant-tag">{tag}</p>
      <h3 id={`${id}-title`}>{title}</h3>
      <p className="quant-formula" aria-label={`Formula: ${tag}`}>
        {formula}
      </p>
      {children}
    </article>
  );
}
export function Facts({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="quant-facts">
      {rows.map(([label, value], i) => (
        <div key={i}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
