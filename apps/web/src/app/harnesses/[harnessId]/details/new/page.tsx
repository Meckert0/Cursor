import { PageHeader } from "@/components/page-header";
import Link from "next/link";
import { DetailsBomSection } from "@/components/details-bom-section";
import { DetailsPurchasingBom } from "@/components/details-purchasing-bom";
import {
  getHarness,
  getRevision,
  getRevisionBom,
  listLibraryComponents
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
    bom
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
    getRevisionBom(harness.currentRevisionId)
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

        <DetailsPurchasingBom
          revisionId={detail.id}
          snapshot={detail.snapshot}
          connectorCatalog={connectorCatalog}
          backshellCatalog={backshellCatalog}
          strainReliefCatalog={strainReliefCatalog}
          wireCatalog={wireCatalog}
          sleeveCatalog={sleeveCatalog}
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
            bomTableWrap: styles.bomTableWrap,
            bomTable: styles.bomTable,
            bomUnresolved: styles.bomUnresolved
          }}
        />
      </main>
    </div>
  );
}
