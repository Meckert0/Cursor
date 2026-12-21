"use client";

import { useState, type ComponentProps } from "react";
import type { ColumnsCounted } from "@/lib/wirelist-columns-counted";
import { ConnectorModulesSection } from "./connector-modules-section";
import { WirelistColumnsCountedPanel } from "./wirelist-columns-counted-panel";
import styles from "./wirelist-details-section.module.css";

type Props = ComponentProps<typeof ConnectorModulesSection> & {
  counted: ColumnsCounted | null;
  onToggleWirelistDetails: () => void;
};

export function WirelistDetailsSection({ counted, onToggleWirelistDetails, ...connectorProps }: Props) {
  const [connectorInfoOpen, setConnectorInfoOpen] = useState(false);

  return (
    <section className={styles.detailsBlock}>
      <button
        type="button"
        className={styles.detailsToggle}
        onClick={() => setConnectorInfoOpen((previous) => !previous)}
        aria-expanded={connectorInfoOpen}
        aria-controls="wirelist-connector-info"
      >
        {connectorInfoOpen ? "Hide Connector Info" : "Show Connector Info"}
      </button>
      <button
        type="button"
        className={styles.detailsToggle}
        onClick={onToggleWirelistDetails}
        aria-expanded={counted !== null}
        aria-controls="wirelist-details-panel"
      >
        {counted ? "Hide Wirelist Details" : "Wirelist Details"}
      </button>
      {connectorInfoOpen ? (
        <div id="wirelist-connector-info" className={styles.connectorsColumn}>
          <ConnectorModulesSection {...connectorProps} />
        </div>
      ) : null}
      {counted ? (
        <div id="wirelist-details-panel" className={styles.wirelistPanel}>
          <WirelistColumnsCountedPanel counted={counted} />
        </div>
      ) : null}
    </section>
  );
}
