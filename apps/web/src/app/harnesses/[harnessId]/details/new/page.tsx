import { PageHeader } from "@/components/page-header";
import Link from "next/link";
import { DetailsBomSection } from "@/components/details-bom-section";
import { DetailsPurchasingBom } from "@/components/details-purchasing-bom";
import { DetailsSummary } from "@/components/details-summary";
import {
  getHarness,
  getRevision,
  getRevisionBom,
  listLibraryComponents,
  listModuleContactCompat,
  listPartRelationships
} from "@/lib/api";
import { requireSignedInUser } from "@/lib/auth";
import styles from "./page.module.css";

export default async function HarnessDetailsPage({
  params
}: {
  params: Promise<{
    harnessId: string;
  }>;
}) {
  const signedInUser = await requireSignedInUser();
  const { harnessId } = await params;
  const harness = await getHarness(harnessId);
  const [
    detail,
    moduleCatalog,
    frameCatalog,
    backshellCatalog,
    strainReliefCatalog,
    wireCatalog,
    sleeveCatalog,
    labelCatalog,
    bom,
    contactCatalog,
    moduleContactCompat,
    contactRelationships
  ] = await Promise.all([
    getRevision(harness.currentRevisionId),
    listLibraryComponents({
      category: "module",
      isActive: true
    }),
    listLibraryComponents({
      category: "frame",
      isActive: true
    }),
    listLibraryComponents({
      category: "backshell",
      isActive: true
    }),
    listLibraryComponents({
      category: "strain-relief",
      isActive: true
    }),
    listLibraryComponents({
      category: "wire",
      isActive: true
    }),
    listLibraryComponents({
      category: "sleeve-tube-braid",
      isActive: true
    }),
    listLibraryComponents({
      category: "label",
      isActive: true
    }),
    getRevisionBom(harness.currentRevisionId),
    listLibraryComponents({
      category: "contact",
      isActive: true
    }),
    listModuleContactCompat(),
    listPartRelationships({ relationshipType: "CONTACT_ALLOWED" })
  ]);
  const connectorCatalog = [...moduleCatalog, ...frameCatalog];

  return (
    <div className={styles.page}>
      <main className={styles.main}>
        <PageHeader className={styles.header} user={signedInUser} pageKey="details" values={{ harnessName: harness.name }}>
          <div className={styles.actions}>
            <Link href={`/harnesses/${harness.id}/canvas`}>Back to canvas</Link>
          </div>
        </PageHeader>

        <DetailsSummary
          revisionId={detail.id}
          snapshot={detail.snapshot}
          connectorCatalog={connectorCatalog}
          backshellCatalog={backshellCatalog}
          strainReliefCatalog={strainReliefCatalog}
          wireCatalog={wireCatalog}
          sleeveCatalog={sleeveCatalog}
          labelCatalog={labelCatalog}
          contactCatalog={contactCatalog}
          moduleContactCompat={moduleContactCompat}
          contactRelationships={contactRelationships}
        />
        <DetailsPurchasingBom
          revisionId={detail.id}
          snapshot={detail.snapshot}
          connectorCatalog={connectorCatalog}
          wireCatalog={wireCatalog}
          labelCatalog={labelCatalog}
        />

        <DetailsBomSection
          revisionId={detail.id}
          snapshot={detail.snapshot}
          bom={bom}
          connectorCatalog={connectorCatalog}
          backshellCatalog={backshellCatalog}
          strainReliefCatalog={strainReliefCatalog}
          wireCatalog={wireCatalog}
          sleeveCatalog={sleeveCatalog}
          labelCatalog={labelCatalog}
          classNames={{
            card: styles.card,
            bomTableWrap: styles.bomTableWrap,
            bomTable: styles.bomTable,
            bomUnresolved: styles.bomUnresolved
          }}
        />
      </main>
    </div>
  );
}
