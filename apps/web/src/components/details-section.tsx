import type { ReactNode } from "react";
import styles from "./details-purchasing-bom.module.css";

export function DetailsSection({ title, count, unit, testId, children }: {
  title: string;
  count: number;
  unit: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <details className={styles.section} data-testid={testId} open>
      <summary>
        <h2>{title}</h2>
        <span>{count} {unit}{count === 1 ? "" : "s"}</span>
      </summary>
      <div className={styles.content}>{children}</div>
    </details>
  );
}
