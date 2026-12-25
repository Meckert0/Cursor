"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { DetailsSummary } from "@/components/details-summary";
import { ConnectorPickerDialog } from "@/components/connector-picker-dialog";
import { CreateItemDialog, type CreateItemResult } from "@/components/create-item-dialog";
import { isBlankModule } from "../../../../src/domain/library";
import {
  applyCableLabelTextEdit,
  CABLE_LABEL_STYLES,
  listAvailableLabelStyles,
  selectCableLabelForBundle
} from "../../../../src/domain/cable-label-selection";
import { SimInsertControls } from "@/components/sim-insert-controls";
import { availableSimInserts, catalogModulePins, isSimHost, normalizeCanvasSimModules, simPlacement, usableSimPins, type SimInsertAssignment, type SimRelationship } from "@/lib/sim-modules";
import type { LibraryComponentDto, PartMediaDto, RevisionDto } from "@/lib/api";
import { bundledStrainReliefProfile, cableExitFacesLeft, sideProfileExitPoint, sideProfilesByPart, standaloneSideProfile } from "@/lib/part-media";
import { itaFrameIncludesBackshell } from "../../../../src/domain/module-accessory-compatibility";
import { containedProfileRect, housingSideHeightInches, placeStrainRelief, sideProfileScale, STRAIN_RELIEF_PROFILES } from "../../../../src/domain/part-side-profiles";
import type { CompatibilityRule } from "../../../../src/domain/compatibility-rules";
import {
  buildNextCanvasId,
  buildNextConnectorReference,
  buildNextSectionName
} from "@/lib/cable-canvas-ids";
import {
  buildConnectorPinsFromComponent,
  cableLabelCanvasAngle,
  cableLabelCanvasPosition,
  cableLabelTextScale,
  filterAllowedAccessoryOptionsForModule,
  filterAllowedStrainReliefOptionsForFrame,
  buildCableBraidCrosses,
  buildCableSleeveOutline,
  formatBundleDiameterLabel,
  formatCableSectionCanvasLabel,
  formatConnectorPinsLabel,
  getSleevingLabel,
  loadInitialCanvasDraft,
  normalizeSelectedPathId,
  SLEEVING_OPTIONS,
  snapPointToCableSegments,
  type CableLabel
} from "@/lib/cable-canvas-utils";
import { cableSectionBundleDiameters } from "@/lib/bundle-diameter";
import {
  isCanvasConnectorPart,
  isCanvasFramePart
} from "@/lib/part-fields";
import {
  buildSlotsForFrame,
  flattenFramePins,
  frameAttributesFromComponent,
  isFrameHousingConnector,
  moduleMatchesFrameSide,
  modulesAllowedForFrameSlot,
  retargetSlotReferences,
  slotIdsForFrame,
  usedConnectorReferences,
  type FrameModuleRelationship
} from "@/lib/connector-frames";
import type { ContactCompatRow, ContactRelationshipRow } from "@/lib/connector-contact-groups";
import { isWireRunPath } from "@/lib/path-roles";
import {
  useCanvasHistory,
  type CanvasNodePosition as NodePosition,
  type CanvasSelection,
  type CanvasUndoSnapshot as UndoSnapshot
} from "@/lib/use-canvas-history";
import { useCanvasPersistence, type CanvasSaveResult } from "@/lib/use-canvas-persistence";
import { useCanvasViewportAnchor } from "@/lib/use-canvas-viewport-anchor";
import styles from "./cable-canvas.module.css";

type DragState = {
  nodeId: string;
  offsetX: number;
  offsetY: number;
};

type LabelDragState = {
  labelId: string;
  offsetX: number;
  offsetY: number;
};

type ConnectState = {
  fromNodeId: string;
  pointerCanvasX: number;
  pointerCanvasY: number;
};

type JunctionNode = NonNullable<RevisionDto["snapshot"]["junctions"]>[number];
const EMPTY_MEDIA: PartMediaDto[] = [];
const EMPTY_RELATIONSHIPS: CompatibilityRule[] = [];
const EMPTY_CATALOG: LibraryComponentDto[] = [];

export function CableCanvas({
  revisionId,
  snapshot,
  snapshotHash,
  connectorCatalog,
  sideProfileMedia = EMPTY_MEDIA,
  backshellCatalog: providedBackshellCatalog = EMPTY_CATALOG,
  strainReliefCatalog: providedStrainReliefCatalog = EMPTY_CATALOG,
  accessoryRelationships: providedAccessoryRelationships = EMPTY_RELATIONSHIPS,
  moduleAllowedRelationships = [],
  insertAllowedRelationships = [],
  wireCatalog = [],
  sleeveCatalog = [],
  labelCatalog = EMPTY_CATALOG,
  contactCatalog,
  moduleContactCompat,
  contactRelationships,
  quickAddConnectorAction,
  createNewItemAction,
  saveCanvasAction,
  readOnly = false
}: {
  revisionId: string;
  snapshot: RevisionDto["snapshot"];
  snapshotHash: string;
  connectorCatalog: LibraryComponentDto[];
  sideProfileMedia?: PartMediaDto[];
  backshellCatalog?: LibraryComponentDto[];
  strainReliefCatalog?: LibraryComponentDto[];
  accessoryRelationships?: CompatibilityRule[];
  moduleAllowedRelationships?: FrameModuleRelationship[];
  insertAllowedRelationships?: SimRelationship[];
  wireCatalog?: LibraryComponentDto[];
  sleeveCatalog?: LibraryComponentDto[];
  labelCatalog?: LibraryComponentDto[];
  contactCatalog?: LibraryComponentDto[];
  moduleContactCompat?: ContactCompatRow[];
  contactRelationships?: ContactRelationshipRow[];
  quickAddConnectorAction: (formData: FormData) => Promise<{
    ok: boolean;
    notice?: string;
    error?: string;
    newConnectorPartNumber?: string;
    connectorCatalog: LibraryComponentDto[];
  }>;
  createNewItemAction?: (formData: FormData) => Promise<CreateItemResult>;
  saveCanvasAction?: (input: {
    snapshot: RevisionDto["snapshot"];
    expectedSnapshotHash: string;
  }) => Promise<CanvasSaveResult>;
  readOnly?: boolean;
}) {
  const [createdAccessories, setCreatedAccessories] = useState<LibraryComponentDto[]>([]);
  const [createdAccessoryRules, setCreatedAccessoryRules] = useState<CompatibilityRule[]>([]);
  const [createItemOpen, setCreateItemOpen] = useState(false);
  const [itemTarget, setItemTarget] = useState<{ connectorId: string; slotId?: string; module: LibraryComponentDto; reference: string } | null>(null);
  const backshellCatalog = useMemo(() => [...new Map([...providedBackshellCatalog, ...createdAccessories.filter(part => part.category === "backshell")].map(part => [part.id, part])).values()], [providedBackshellCatalog, createdAccessories]);
  const strainReliefCatalog = useMemo(() => [...new Map([...providedStrainReliefCatalog, ...createdAccessories.filter(part => part.category === "strain-relief")].map(part => [part.id, part])).values()], [providedStrainReliefCatalog, createdAccessories]);
  const accessoryRelationships = useMemo(() => [...providedAccessoryRelationships, ...createdAccessoryRules], [providedAccessoryRelationships, createdAccessoryRules]);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<HTMLElement | null>(null);
  useCanvasViewportAnchor(canvasRef, controlsRef);
  const nodeWidth = 120;
  const connectorNodeHeight = 56;
  const profileNodeHeight = 120;
  const junctionNodeSize = 24;
  const initialDraft = useMemo(() => {
    const draft = loadInitialCanvasDraft(revisionId, snapshot);
    const normalized = normalizeCanvasSimModules(draft.connectors, connectorCatalog, insertAllowedRelationships);
    return { ...draft, connectors: normalized, recoveredDirty: draft.recoveredDirty || normalized !== draft.connectors };
  }, [revisionId, snapshot, connectorCatalog, insertAllowedRelationships]);
  const [connectors, setConnectors] = useState<RevisionDto["snapshot"]["connectors"]>(() => initialDraft.connectors);
  const [junctions, setJunctions] = useState<JunctionNode[]>(() => initialDraft.junctions);
  const [pathsState, setPathsState] = useState<RevisionDto["snapshot"]["paths"]>(() => initialDraft.paths);
  const [cableLabels, setCableLabels] = useState<CableLabel[]>(() => initialDraft.cableLabels);
  const [positions, setPositions] = useState<Record<string, NodePosition>>(() => initialDraft.positions);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [labelDragState, setLabelDragState] = useState<LabelDragState | null>(null);
  const [connectState, setConnectState] = useState<ConnectState | null>(null);
  const [selectedPathId, setSelectedPathId] = useState(snapshot.paths[0]?.id ?? "");
  const [selectedEntity, setSelectedEntity] = useState<CanvasSelection | null>(
    snapshot.paths[0]?.id ? { type: "path", id: snapshot.paths[0].id } : null
  );
  const [connectorCatalogState, setConnectorCatalogState] = useState<LibraryComponentDto[]>(connectorCatalog);
  const [failedSideProfileUrls, setFailedSideProfileUrls] = useState<Set<string>>(() => new Set());
  const sideProfileByPart = useMemo(() => sideProfilesByPart(sideProfileMedia, failedSideProfileUrls), [sideProfileMedia, failedSideProfileUrls]);
  const catalogPartByNumber = useMemo(() => {
    const byNumber = new Map<string, LibraryComponentDto | null>();
    for (const part of connectorCatalogState) byNumber.set(part.partNumber, byNumber.has(part.partNumber) ? null : part);
    return byNumber;
  }, [connectorCatalogState]);
  const catalogPartById = useMemo(() => new Map(connectorCatalogState.map(part => [part.id, part])), [connectorCatalogState]);
  const reliefCatalogById = useMemo(() => new Map(strainReliefCatalog.map(part => [part.id, part])), [strainReliefCatalog]);
  const connectorVisualById = useMemo(() => new Map(connectors.map(connector => {
    const partId = connector.libraryComponentId ?? catalogPartByNumber.get(connector.partNumber ?? "")?.id;
    const part = partId ? catalogPartById.get(partId) : undefined;
    const isFrame = isFrameHousingConnector(connector) || part?.category === "frame";
    let sideProfile = standaloneSideProfile(part, sideProfileByPart, connectorCatalogState, isFrame)
      ?? (partId ? sideProfileByPart.get(partId) : undefined);
    const suppressFrameRelief = Boolean(part && isFrame && itaFrameIncludesBackshell(part));
    const reliefId = suppressFrameRelief ? undefined : connector.strainReliefLibraryComponentId;
    const reliefMatches = suppressFrameRelief || !connector.strainReliefPartNumber
      ? []
      : strainReliefCatalog.filter(item => item.partNumber === connector.strainReliefPartNumber);
    const reliefPart = (reliefId ? reliefCatalogById.get(reliefId) : undefined)
      ?? (reliefMatches.length === 1 ? reliefMatches[0] : undefined);
    const reliefProfile = reliefPart ? STRAIN_RELIEF_PROFILES[reliefPart.partNumber] : undefined;
    const bundledRelief = reliefPart && reliefProfile ? bundledStrainReliefProfile(reliefPart) : undefined;
    const reliefMedia = reliefPart && reliefProfile
      ? sideProfileByPart.get(reliefPart.id) ?? (bundledRelief && !failedSideProfileUrls.has(bundledRelief.url) ? bundledRelief : undefined)
      : undefined;
    if (!sideProfile && reliefMedia) sideProfile = reliefMedia;
    const scale = sideProfileScale(part ?? reliefPart, part);
    const hasProfile = Boolean(sideProfile);
    const envelopeWidth = hasProfile ? nodeWidth * scale : nodeWidth;
    const envelopeHeight = hasProfile ? profileNodeHeight * scale : connectorNodeHeight;
    let relief: { media: NonNullable<typeof reliefMedia>; left: number; top: number; width: number; height: number } | undefined;
    if (sideProfile && reliefMedia && reliefProfile && sideProfile !== reliefMedia) {
      const artwork = containedProfileRect(envelopeWidth, envelopeHeight, sideProfile.pixelWidth ?? envelopeWidth, sideProfile.pixelHeight ?? envelopeHeight);
      const exitX = sideProfileExitPoint(sideProfile, envelopeWidth, envelopeHeight, false).x;
      const placed = placeStrainRelief(reliefProfile, housingSideHeightInches(part) ?? reliefProfile.heightIn, artwork, exitX);
      if (placed) relief = { media: reliefMedia, ...placed };
    }
    const width = relief ? Math.max(envelopeWidth, relief.left + relief.width) : envelopeWidth;
    const height = relief ? Math.max(envelopeHeight, relief.top + relief.height) : envelopeHeight;
    return [connector.id, { sideProfile, relief, envelopeWidth, envelopeHeight, width: hasProfile || relief ? width : nodeWidth, height: hasProfile || relief ? height : connectorNodeHeight }];
  })), [connectors, catalogPartById, catalogPartByNumber, connectorCatalogState, failedSideProfileUrls, reliefCatalogById, sideProfileByPart, strainReliefCatalog]);
  const nodeCenters = useMemo(() => {
    const centers = new Map<string, NodePosition>();
    for (const connector of connectors) {
      const position = positions[connector.id];
      const visual = connectorVisualById.get(connector.id);
      if (position) centers.set(connector.id, { x: position.x + (visual?.width ?? nodeWidth) / 2, y: position.y + (visual?.height ?? connectorNodeHeight) / 2 });
    }
    for (const junction of junctions) {
      const position = positions[junction.id];
      if (position) centers.set(junction.id, { x: position.x + junctionNodeSize / 2, y: position.y + junctionNodeSize / 2 });
    }
    return centers;
  }, [connectors, junctions, positions, connectorVisualById]);
  const connectorFacingLeft = useMemo(() => new Map(connectors.map(connector => [connector.id,
    cableExitFacesLeft(connector.id, nodeCenters, pathsState.filter(path => !isWireRunPath(path)))
  ])), [connectors, nodeCenters, pathsState]);
  const [showConnectorSearchDialog, setShowConnectorSearchDialog] = useState(false);
  const [connectorSearchTarget, setConnectorSearchTarget] = useState<"connector" | "frame" | { slotId: string } | { simSlotId: string; moduleSlotId?: string }>("connector");
  const [openSimModule, setOpenSimModule] = useState<string | null>(null);
  const [includeReverseCompat, setIncludeReverseCompat] = useState(false);
  const [connectorNameDraft, setConnectorNameDraft] = useState("");
  const [connectorNameError, setConnectorNameError] = useState<string | null>(null);
  const [connectorNameSyncKey, setConnectorNameSyncKey] = useState("");
  const [slotNameDrafts, setSlotNameDrafts] = useState<Record<string, string>>({});
  const [slotNameErrors, setSlotNameErrors] = useState<Record<string, string>>({});
  const [slotNameSyncKey, setSlotNameSyncKey] = useState("");
  const [junctionLabelDraft, setJunctionLabelDraft] = useState("");
  const [junctionLabelSyncKey, setJunctionLabelSyncKey] = useState("");
  const [inlineLengthEdit, setInlineLengthEdit] = useState<{ pathId: string; draft: string } | null>(null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const { canUndo, canRedo, pushCheckpoint, undo, redo } = useCanvasHistory();
  const inlineLengthInputRef = useRef<HTMLInputElement | null>(null);
  const labelTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const positionsRef = useRef(positions);
  const cableLabelsRef = useRef(cableLabels);
  const dragStartSnapshotRef = useRef<UndoSnapshot | null>(null);

  useEffect(() => {
    positionsRef.current = positions;
  }, [positions]);

  useEffect(() => {
    cableLabelsRef.current = cableLabels;
  }, [cableLabels]);

  useEffect(() => {
    if (!dragState) {
      return;
    }
    const onPointerMove = (event: globalThis.PointerEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) {
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const connectorVisual = connectorVisualById.get(dragState.nodeId);
      const width = connectorVisual?.width ?? junctionNodeSize;
      const height = connectorVisual?.height ?? junctionNodeSize;
      const nextX = Math.max(0, Math.min(rect.width - width, event.clientX - rect.left - dragState.offsetX));
      const nextY = Math.max(0, Math.min(rect.height - height, event.clientY - rect.top - dragState.offsetY));
      setPositions((previous) => ({
        ...previous,
        [dragState.nodeId]: { x: nextX, y: nextY }
      }));
    };
    const onPointerUp = () => {
      const dragStartSnapshot = dragStartSnapshotRef.current;
      const startPosition = dragStartSnapshot?.positions[dragState.nodeId];
      const endPosition = positionsRef.current[dragState.nodeId];
      const moved = Boolean(
        startPosition &&
          endPosition &&
          (startPosition.x !== endPosition.x || startPosition.y !== endPosition.y)
      );
      if (moved && dragStartSnapshot) {
        pushCheckpoint(dragStartSnapshot);
      }
      dragStartSnapshotRef.current = null;
      setDragState(null);
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [connectorVisualById, dragState, junctionNodeSize, nodeWidth, pushCheckpoint]);

  useEffect(() => {
    if (!connectState) {
      return;
    }
    const onPointerMove = (event: globalThis.PointerEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) {
        return;
      }
      const rect = canvas.getBoundingClientRect();
      setConnectState((previous) =>
        previous
          ? {
              ...previous,
              pointerCanvasX: event.clientX - rect.left,
              pointerCanvasY: event.clientY - rect.top
            }
          : null
      );
    };
    const onPointerUp = () => {
      setConnectState(null);
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [connectState]);

  const allNodeIds = useMemo(
    () => [...connectors.map((connector) => connector.id), ...junctions.map((junction) => junction.id)],
    [connectors, junctions]
  );
  const junctionIdSet = useMemo(() => new Set(junctions.map((junction) => junction.id)), [junctions]);

  const getNodeAttachment = useCallback(
    (nodeId: string) => {
      const position = positions[nodeId];
      if (!position) {
        return null;
      }
      if (junctionIdSet.has(nodeId)) {
        return { x: position.x + junctionNodeSize / 2, y: position.y + junctionNodeSize / 2 };
      }
      const visual = connectorVisualById.get(nodeId);
      const width = visual?.width ?? nodeWidth;
      const height = visual?.height ?? connectorNodeHeight;
      if (visual?.relief) {
        const facingLeft = connectorFacingLeft.get(nodeId) ?? false;
        const outer = visual.relief.left + visual.relief.width;
        return {
          x: position.x + (facingLeft ? width - outer : outer),
          y: position.y + visual.relief.top + visual.relief.height / 2
        };
      }
      if (visual?.sideProfile) {
        const exit = sideProfileExitPoint(visual.sideProfile, width, height, connectorFacingLeft.get(nodeId) ?? false);
        return { x: position.x + exit.x, y: position.y + exit.y };
      }
      return { x: position.x + width / 2, y: position.y + height / 2 };
    },
    [connectorFacingLeft, connectorNodeHeight, connectorVisualById, junctionIdSet, junctionNodeSize, nodeWidth, positions]
  );

  const paths = useMemo(
    () =>
      pathsState
        .map((path) => {
          const from = getNodeAttachment(path.fromConnectorId);
          const to = getNodeAttachment(path.toConnectorId);
          if (!from || !to) {
            return null;
          }
          return {
            id: path.id,
            pathType: path.pathType,
            x1: from.x,
            y1: from.y,
            x2: to.x,
            y2: to.y
          };
        })
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry)),
    [getNodeAttachment, pathsState]
  );

  const bundleDiameterBySection = useMemo(
    () =>
      cableSectionBundleDiameters({
        connectors,
        junctions,
        cablePaths: pathsState,
        wireRuns: snapshot.paths,
        wireCatalog,
        connectorCatalog: connectorCatalogState,
        pinMappings: snapshot.pinMappings
      }),
    [connectorCatalogState, connectors, junctions, pathsState, snapshot.paths, snapshot.pinMappings, wireCatalog]
  );

  const pathsRef = useRef(paths);
  useEffect(() => {
    pathsRef.current = paths;
  }, [paths]);

  const bundleDiameterBySectionRef = useRef(bundleDiameterBySection);
  useEffect(() => {
    bundleDiameterBySectionRef.current = bundleDiameterBySection;
  }, [bundleDiameterBySection]);

  const resolveCableLabelSelection = useCallback(
    (label: Pick<CableLabel, "pathId" | "text" | "labelStyle">, diameters: Map<string, number | null>) => {
      if (!label.pathId) {
        return null;
      }
      const bundleDiameterIn = diameters.get(label.pathId) ?? null;
      return selectCableLabelForBundle({
        bundleDiameterIn,
        text: label.text,
        labelStyle: label.labelStyle,
        labels: labelCatalog
      });
    },
    [labelCatalog]
  );

  const labelSelectionById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof selectCableLabelForBundle>>();
    for (const label of cableLabels) {
      const selection = resolveCableLabelSelection(label, bundleDiameterBySection);
      if (selection) {
        map.set(label.id, selection);
      }
    }
    return map;
  }, [bundleDiameterBySection, cableLabels, resolveCableLabelSelection]);

  const availableLabelStyles = useMemo(() => {
    const fromCatalog = listAvailableLabelStyles(labelCatalog);
    const merged = [...CABLE_LABEL_STYLES];
    for (const style of fromCatalog) {
      if (!merged.some((existing) => existing.toLowerCase() === style.toLowerCase())) {
        merged.push(style as (typeof CABLE_LABEL_STYLES)[number]);
      }
    }
    return merged;
  }, [labelCatalog]);

  const resolvedCableLabels = useMemo(() => {
    if (labelCatalog.length === 0) {
      return cableLabels;
    }
    let changed = false;
    const synced = cableLabels.map((label) => {
      if (!label.pathId) {
        if (label.labelComponentId !== undefined || label.labelPartNumber !== undefined) {
          changed = true;
          return { ...label, labelComponentId: undefined, labelPartNumber: undefined };
        }
        return label;
      }
      const selection = labelSelectionById.get(label.id);
      const nextId = selection?.selected?.id;
      const nextPartNumber = selection?.selected?.partNumber;
      if (label.labelComponentId !== nextId || label.labelPartNumber !== nextPartNumber) {
        changed = true;
        return { ...label, labelComponentId: nextId, labelPartNumber: nextPartNumber };
      }
      return label;
    });
    return changed ? synced : cableLabels;
  }, [cableLabels, labelCatalog.length, labelSelectionById]);

  const hasResolvedLabelDiff = useMemo(() => {
    const baselineLabels = snapshot.cableLabels ?? [];
    if (baselineLabels.length !== resolvedCableLabels.length) {
      return false;
    }
    return resolvedCableLabels.some((label, index) => {
      const base = baselineLabels[index];
      return (
        base &&
        base.id === label.id &&
        (base.labelPartNumber !== label.labelPartNumber || base.labelComponentId !== label.labelComponentId)
      );
    });
  }, [resolvedCableLabels, snapshot.cableLabels]);

  const { dirty, conflict, saveMessage } = useCanvasPersistence({
    revisionId,
    baselineSnapshot: snapshot,
    baselineSnapshotHash: snapshotHash,
    connectors,
    junctions,
    paths: pathsState,
    cableLabels: resolvedCableLabels,
    positions,
    saveCanvasAction,
    readOnly,
    initiallyDirty: (initialDraft.recoveredDirty || hasResolvedLabelDiff) && !readOnly
  });

  useEffect(() => {
    if (!labelDragState) {
      return;
    }
    const onPointerMove = (event: globalThis.PointerEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) {
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const pointerX = event.clientX - rect.left;
      const pointerY = event.clientY - rect.top;
      const targetX = Math.max(24, Math.min(rect.width - 24, pointerX - labelDragState.offsetX));
      const targetY = Math.max(18, Math.min(rect.height - 18, pointerY - labelDragState.offsetY));
      setCableLabels((previous) =>
        previous.map((label) => {
          if (label.id !== labelDragState.labelId) {
            return label;
          }
          const snapped = snapPointToCableSegments(
            { x: targetX, y: targetY },
            pathsRef.current,
            { currentPathId: label.pathId }
          );
          if (snapped) {
            const nextDraft: CableLabel = {
              ...label,
              pathId: snapped.pathId,
              positionAlongPath: snapped.positionAlongPath,
              location: { x: snapped.x, y: snapped.y }
            };
            const selection = resolveCableLabelSelection(nextDraft, bundleDiameterBySectionRef.current);
            return {
              ...nextDraft,
              ...(labelCatalog.length > 0
                ? {
                    labelComponentId: selection?.selected?.id,
                    labelPartNumber: selection?.selected?.partNumber
                  }
                : {})
            };
          }
          return {
            ...label,
            pathId: undefined,
            positionAlongPath: undefined,
            location: { x: targetX, y: targetY },
            labelComponentId: undefined,
            labelPartNumber: undefined
          };
        })
      );
    };
    const onPointerUp = () => {
      const dragStartSnapshot = dragStartSnapshotRef.current;
      const startLabel = dragStartSnapshot?.cableLabels.find((entry) => entry.id === labelDragState.labelId);
      const endLabel = cableLabelsRef.current.find((entry) => entry.id === labelDragState.labelId);
      const moved = Boolean(
        startLabel &&
          endLabel &&
          (startLabel.pathId !== endLabel.pathId ||
            startLabel.positionAlongPath !== endLabel.positionAlongPath ||
            startLabel.location?.x !== endLabel.location?.x ||
            startLabel.location?.y !== endLabel.location?.y)
      );
      if (moved && dragStartSnapshot) {
        pushCheckpoint(dragStartSnapshot);
      }
      dragStartSnapshotRef.current = null;
      setLabelDragState(null);
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [labelCatalog.length, labelDragState, pushCheckpoint, resolveCableLabelSelection]);

  const normalizedSelectedPathId = useMemo(
    () => normalizeSelectedPathId(pathsState, selectedPathId),
    [pathsState, selectedPathId]
  );
  const selectedPath = useMemo(() => {
    if (!selectedEntity || selectedEntity.type !== "path") {
      return null;
    }
    return pathsState.find((path) => path.id === normalizedSelectedPathId) ?? null;
  }, [pathsState, normalizedSelectedPathId, selectedEntity]);

  const inlineLengthPathId = inlineLengthEdit?.pathId;
  useEffect(() => {
    if (inlineLengthPathId === undefined || !inlineLengthInputRef.current) {
      return;
    }
    // Select once when opening an editor; draft changes must preserve the caret.
    inlineLengthInputRef.current.focus();
    inlineLengthInputRef.current.select();
  }, [inlineLengthPathId]);
  const selectedEntityLabel = useMemo(() => {
    if (!selectedEntity) {
      return "none";
    }
    if (selectedEntity.type === "path") {
      const path = pathsState.find((entry) => entry.id === selectedEntity.id);
      return path?.wireName ?? "section";
    }
    if (selectedEntity.type === "connector") {
      const connector = connectors.find((entry) => entry.id === selectedEntity.id);
      return connector ? `${isFrameHousingConnector(connector) ? "frame" : "connector"} ${connector.reference}` : "connector";
    }
    if (selectedEntity.type === "cableLabel") {
      const cableLabel = cableLabels.find((entry) => entry.id === selectedEntity.id);
      if (!cableLabel) {
        return "label";
      }
      const selectedPart = labelSelectionById.get(cableLabel.id)?.selected?.partNumber ?? cableLabel.labelPartNumber;
      return selectedPart ? `label ${selectedPart}` : "label (unsnapped)";
    }
    const junction = junctions.find((entry) => entry.id === selectedEntity.id);
    return junction ? `junction ${junction.label ?? junction.id}` : "junction";
  }, [cableLabels, connectors, junctions, labelSelectionById, pathsState, selectedEntity]);
  const frameCatalog = useMemo(
    () => connectorCatalogState.filter((component) => isCanvasFramePart(component)),
    [connectorCatalogState]
  );
  const moduleCatalog = useMemo(
    () => connectorCatalogState.filter((component) => isCanvasConnectorPart(component)),
    [connectorCatalogState]
  );
  const selectedConnector = useMemo(() => {
    if (!selectedEntity || selectedEntity.type !== "connector") {
      return null;
    }
    return connectors.find((connector) => connector.id === selectedEntity.id) ?? null;
  }, [connectors, selectedEntity]);
  const selectedIsFrame = selectedConnector ? isFrameHousingConnector(selectedConnector) : false;
  const selectedLibraryPart = (selectedIsFrame ? frameCatalog : moduleCatalog).find((part) =>
    selectedConnector?.libraryComponentId
      ? part.id === selectedConnector.libraryComponentId
      : part.partNumber === selectedConnector?.partNumber
  );
  const moduleDefined = Boolean(selectedConnector?.libraryComponentId);
  const allowedBackshellOptions = useMemo(() => {
    return filterAllowedAccessoryOptionsForModule(backshellCatalog, selectedLibraryPart, accessoryRelationships);
  }, [backshellCatalog, selectedLibraryPart, accessoryRelationships]);
  const allowedStrainReliefOptions = useMemo(() => {
    return filterAllowedAccessoryOptionsForModule(strainReliefCatalog, selectedLibraryPart, accessoryRelationships);
  }, [strainReliefCatalog, selectedLibraryPart, accessoryRelationships]);
  const frameStrainReliefOptions = useMemo(() => {
    return selectedIsFrame
      ? filterAllowedStrainReliefOptionsForFrame(strainReliefCatalog, selectedLibraryPart, accessoryRelationships)
      : [];
  }, [accessoryRelationships, selectedIsFrame, selectedLibraryPart, strainReliefCatalog]);
  const selectedJunction = useMemo(() => {
    if (!selectedEntity || selectedEntity.type !== "junction") {
      return null;
    }
    return junctions.find((junction) => junction.id === selectedEntity.id) ?? null;
  }, [junctions, selectedEntity]);
  const selectedCableLabel = useMemo(() => {
    if (!selectedEntity || selectedEntity.type !== "cableLabel") {
      return null;
    }
    return cableLabels.find((label) => label.id === selectedEntity.id) ?? null;
  }, [cableLabels, selectedEntity]);
  const selectedCableLabelSelection = selectedCableLabel
    ? labelSelectionById.get(selectedCableLabel.id) ?? null
    : null;
  const selectedCableLabelSection = selectedCableLabel?.pathId
    ? pathsState.find((path) => path.id === selectedCableLabel.pathId) ?? null
    : null;
  const selectedCableLabelBundleDiameter = selectedCableLabel?.pathId
    ? bundleDiameterBySection.get(selectedCableLabel.pathId) ?? null
    : null;
  const selectedConnectorLibraryId = selectedConnector?.libraryComponentId;
  const simSearchTarget = typeof connectorSearchTarget !== "string" && "simSlotId" in connectorSearchTarget ? connectorSearchTarget : null;
  const selectedSimModule = simSearchTarget?.moduleSlotId
    ? selectedConnector?.slots?.find(slot => slot.slotId === simSearchTarget.moduleSlotId)
    : selectedConnector;
  const searchPool = useMemo(() => {
    if (connectorSearchTarget === "connector") return moduleCatalog;
    if (connectorSearchTarget === "frame") return frameCatalog;
    if ("simSlotId" in connectorSearchTarget) {
      const hostModule = connectorSearchTarget.moduleSlotId ? selectedConnector?.slots?.find(slot => slot.slotId === connectorSearchTarget.moduleSlotId) : selectedConnector;
      const host = moduleCatalog.find(part => part.id === hostModule?.libraryComponentId);
      return host ? availableSimInserts(host, connectorSearchTarget.simSlotId, hostModule?.simInserts ?? [], connectorCatalogState, insertAllowedRelationships) : [];
    }
    if (!selectedConnectorLibraryId) {
      return [];
    }
    const frameComponent = connectorCatalogState.find((component) => component.id === selectedConnectorLibraryId);
    return modulesAllowedForFrameSlot(
      selectedConnectorLibraryId,
      connectorSearchTarget.slotId,
      moduleAllowedRelationships,
      moduleCatalog
    ).filter((module) => moduleMatchesFrameSide(module, frameComponent, includeReverseCompat));
  }, [
    connectorCatalogState,
    frameCatalog,
    connectorSearchTarget,
    includeReverseCompat,
    moduleAllowedRelationships,
    moduleCatalog,
    selectedConnectorLibraryId,
    selectedConnector,
    insertAllowedRelationships
  ]);
  const connectorNameKey = selectedConnector
    ? `${selectedConnector.id}:${selectedConnector.reference}`
    : "";
  if (connectorNameKey !== connectorNameSyncKey) {
    setConnectorNameSyncKey(connectorNameKey);
    setConnectorNameDraft(selectedConnector?.reference ?? "");
    setConnectorNameError(null);
  }
  const nextSlotNameSyncKey = selectedConnector
    ? `${selectedConnector.id}:${(selectedConnector.slots ?? [])
        .map((slot) => `${slot.slotId}:${slot.reference}`)
        .join("|")}`
    : "";
  if (nextSlotNameSyncKey !== slotNameSyncKey) {
    setSlotNameSyncKey(nextSlotNameSyncKey);
    const drafts: Record<string, string> = {};
    for (const slot of selectedConnector?.slots ?? []) {
      drafts[slot.slotId] = slot.reference;
    }
    setSlotNameDrafts(drafts);
    setSlotNameErrors({});
  }
  const junctionLabelKey = selectedJunction ? `${selectedJunction.id}:${selectedJunction.label ?? ""}` : "";
  if (junctionLabelKey !== junctionLabelSyncKey) {
    setJunctionLabelSyncKey(junctionLabelKey);
    setJunctionLabelDraft(selectedJunction?.label ?? "");
  }

  const connectPreview = useMemo(() => {
    if (!connectState) {
      return null;
    }
    const start = getNodeAttachment(connectState.fromNodeId);
    if (!start) {
      return null;
    }
    return {
      x1: start.x,
      y1: start.y,
      x2: connectState.pointerCanvasX,
      y2: connectState.pointerCanvasY
    };
  }, [connectState, getNodeAttachment]);

  const addCanvasPart = (kind: "connector" | "frame") => {
    if (readOnly) {
      return;
    }
    pushUndoCheckpoint();
    const connectorId = buildNextCanvasId(
      connectors.map((connector) => connector.id),
      "c_canvas_"
    );
    const reference = buildNextConnectorReference(connectors);
    setConnectors((previous) => [...previous, { id: connectorId, reference, pins: [], ...(kind === "frame" ? { slots: [] } : {}) }]);
    setPositions((previous) => ({
      ...previous,
      [connectorId]: { x: 80 + ((connectors.length + 1) % 5) * 150, y: 80 + Math.floor((connectors.length + 1) / 5) * 110 }
    }));
    setSelectedEntity({ type: "connector", id: connectorId });
  };

  const addJunction = () => {
    if (readOnly) {
      return;
    }
    pushUndoCheckpoint();
    const junctionId = buildNextCanvasId(
      junctions.map((junction) => junction.id),
      "j_canvas_"
    );
    setJunctions((previous) => [...previous, { id: junctionId, location: { x: 0, y: 0 }, junctionType: "junction" }]);
    setPositions((previous) => ({
      ...previous,
      [junctionId]: { x: 140 + (junctions.length % 5) * 130, y: 160 + Math.floor(junctions.length / 5) * 96 }
    }));
    setSelectedEntity({ type: "junction", id: junctionId });
  };

  const addCableLabel = () => {
    if (readOnly) {
      return;
    }
    pushUndoCheckpoint();
    const labelId = buildNextCanvasId(
      cableLabels.map((label) => label.id),
      "lbl_canvas_"
    );
    const location = {
      x: 110 + (cableLabels.length % 5) * 130,
      y: 52 + Math.floor(cableLabels.length / 5) * 58
    };
    setCableLabels((previous) => [
      ...previous,
      {
        id: labelId,
        location,
        text: ""
      }
    ]);
    setSelectedEntity({ type: "cableLabel", id: labelId });
  };

  const updateSelectedCableLabelText = (rawNextText: string) => {
    if (readOnly || !selectedCableLabel) {
      return;
    }
    const candidates = selectedCableLabelSelection?.candidates ?? [];
    const nextText = selectedCableLabel.pathId && candidates.length > 0
      ? applyCableLabelTextEdit(selectedCableLabel.text, rawNextText, candidates)
      : rawNextText.replace(/\r\n?/g, "\n");
    if (nextText === selectedCableLabel.text) {
      return;
    }
    pushUndoCheckpoint();
    setCableLabels((previous) =>
      previous.map((label) => {
        if (label.id !== selectedCableLabel.id) {
          return label;
        }
        const updated: CableLabel = { ...label, text: nextText };
        const nextSelection = resolveCableLabelSelection(updated, bundleDiameterBySection);
        return {
          ...updated,
          ...(labelCatalog.length > 0
            ? {
                labelComponentId: nextSelection?.selected?.id,
                labelPartNumber: nextSelection?.selected?.partNumber
              }
            : {})
        };
      })
    );
  };

  const updateSelectedCableLabelStyle = (nextStyleRaw: string) => {
    if (readOnly || !selectedCableLabel) {
      return;
    }
    const nextStyle = nextStyleRaw.trim() || undefined;
    if (nextStyle === selectedCableLabel.labelStyle) {
      return;
    }
    pushUndoCheckpoint();
    setCableLabels((previous) =>
      previous.map((label) => {
        if (label.id !== selectedCableLabel.id) {
          return label;
        }
        const updated: CableLabel = { ...label, labelStyle: nextStyle };
        const nextSelection = resolveCableLabelSelection(updated, bundleDiameterBySection);
        return {
          ...updated,
          ...(labelCatalog.length > 0
            ? {
                labelComponentId: nextSelection?.selected?.id,
                labelPartNumber: nextSelection?.selected?.partNumber
              }
            : {})
        };
      })
    );
  };

  const addPathBetweenNodes = (fromId: string, toId: string) => {
    if (readOnly) {
      return;
    }
    if (!fromId || !toId || fromId === toId) {
      return;
    }
    if (!allNodeIds.includes(fromId) || !allNodeIds.includes(toId)) {
      return;
    }
    const existingPath = pathsState.find(
      (path) =>
        (path.fromConnectorId === fromId && path.toConnectorId === toId) ||
        (path.fromConnectorId === toId && path.toConnectorId === fromId)
    );
    if (existingPath) {
      setSelectedPathId(existingPath.id);
      setSelectedEntity({ type: "path", id: existingPath.id });
      return;
    }
    const nextPathId = buildNextCanvasId(
      pathsState.map((path) => path.id),
      "p_canvas_"
    );
    pushUndoCheckpoint();
    setPathsState((previous) => [
      ...previous,
      {
        id: nextPathId,
        wireName: buildNextSectionName(pathsState),
        fromConnectorId: fromId,
        toConnectorId: toId,
        pathType: "cable",
        length: undefined,
        sleeving: "none",
        wireComponentId: undefined
      }
    ]);
    setSelectedPathId(nextPathId);
    setSelectedEntity({ type: "path", id: nextPathId });
  };

  function createUndoSnapshot(): UndoSnapshot {
    return {
      connectors,
      junctions,
      paths: pathsState,
      cableLabels,
      positions,
      selectedEntity,
      selectedPathId
    };
  }

  function pushUndoCheckpoint(snapshot?: UndoSnapshot) {
    pushCheckpoint(snapshot ?? createUndoSnapshot());
  }

  function applySnapshot(snapshotToApply: UndoSnapshot) {
    setConnectors(snapshotToApply.connectors);
    setJunctions(snapshotToApply.junctions);
    setPathsState(snapshotToApply.paths);
    setCableLabels(snapshotToApply.cableLabels);
    setPositions(snapshotToApply.positions);
    setSelectedEntity(snapshotToApply.selectedEntity);
    setSelectedPathId(snapshotToApply.selectedPathId);
    setDragState(null);
    setLabelDragState(null);
    setConnectState(null);
    setInlineLengthEdit(null);
  }

  const handleUndo = () => {
    if (readOnly) {
      return;
    }
    const previous = undo(createUndoSnapshot());
    if (!previous) {
      return;
    }
    applySnapshot(previous);
  };

  const handleRedo = () => {
    if (readOnly) {
      return;
    }
    const next = redo(createUndoSnapshot());
    if (!next) {
      return;
    }
    applySnapshot(next);
  };

  const removeSelectedEntity = () => {
    if (readOnly) {
      return;
    }
    if (!selectedEntity) {
      return;
    }
    if (selectedEntity.type === "cableLabel") {
      pushUndoCheckpoint();
      setCableLabels((previous) => previous.filter((label) => label.id !== selectedEntity.id));
      setSelectedEntity(null);
      if (labelDragState?.labelId === selectedEntity.id) {
        setLabelDragState(null);
      }
      return;
    }
    if (selectedEntity.type === "path") {
      const selectedPathEntry = pathsState.find((path) => path.id === selectedEntity.id);
      // Wirelist-owned wire runs are only deletable from the wirelist grid.
      if (selectedPathEntry && isWireRunPath(selectedPathEntry)) {
        return;
      }
      pushUndoCheckpoint();
      const nextPaths = pathsState.filter((path) => path.id !== selectedEntity.id);
      setPathsState(nextPaths);
      setCableLabels((previous) =>
        previous.map((label) =>
          label.pathId === selectedEntity.id
            ? {
                ...label,
                location: cableLabelCanvasPosition(label, paths),
                pathId: undefined,
                positionAlongPath: undefined,
                labelComponentId: undefined,
                labelPartNumber: undefined
              }
            : label
        )
      );
      setSelectedPathId(normalizeSelectedPathId(nextPaths, ""));
      setSelectedEntity(null);
      return;
    }
    pushUndoCheckpoint();
    const removedPathIds = new Set(
      pathsState
        .filter(
          (path) =>
            !isWireRunPath(path) &&
            (path.fromConnectorId === selectedEntity.id || path.toConnectorId === selectedEntity.id)
        )
        .map((path) => path.id)
    );
    const nextPaths = pathsState.filter(
      (path) =>
        isWireRunPath(path) ||
        (path.fromConnectorId !== selectedEntity.id && path.toConnectorId !== selectedEntity.id)
    );
    const nextPositions = { ...positions };
    delete nextPositions[selectedEntity.id];
    if (selectedEntity.type === "connector") {
      setConnectors((previous) => previous.filter((connector) => connector.id !== selectedEntity.id));
    } else {
      setJunctions((previous) => previous.filter((junction) => junction.id !== selectedEntity.id));
    }
    setPathsState(nextPaths);
    if (removedPathIds.size > 0) {
      setCableLabels((previous) =>
        previous.map((label) =>
          label.pathId && removedPathIds.has(label.pathId)
            ? {
                ...label,
                location: cableLabelCanvasPosition(label, paths),
                pathId: undefined,
                positionAlongPath: undefined,
                labelComponentId: undefined,
                labelPartNumber: undefined
              }
            : label
        )
      );
    }
    setPositions(nextPositions);
    setSelectedPathId(normalizeSelectedPathId(nextPaths, selectedPathId));
    setSelectedEntity(null);
    if (dragState?.nodeId === selectedEntity.id) {
      setDragState(null);
    }
    if (connectState?.fromNodeId === selectedEntity.id) {
      setConnectState(null);
    }
  };

  const updateSelectedPath = (patch: Partial<RevisionDto["snapshot"]["paths"][number]>) => {
    if (readOnly) {
      return;
    }
    if (!normalizedSelectedPathId) {
      return;
    }
    const currentPath = pathsState.find((path) => path.id === normalizedSelectedPathId);
    if (!currentPath) {
      return;
    }
    const hasChanges = Object.entries(patch).some(([key, value]) => currentPath[key as keyof typeof currentPath] !== value);
    if (!hasChanges) {
      return;
    }
    pushUndoCheckpoint();
    setPathsState((previous) =>
      previous.map((path) => (path.id === normalizedSelectedPathId ? { ...path, ...patch } : path))
    );
  };

  const updateSelectedPathLength = (nextLength: string) => {
    if (!selectedPath) {
      return;
    }
    const normalized = nextLength.trim();
    if (normalized.length === 0) {
      updateSelectedPath({ length: undefined });
      return;
    }
    const parsed = Number(normalized);
    if (Number.isNaN(parsed) || parsed < 0) {
      return;
    }
    updateSelectedPath({ length: parsed });
  };

  const updateSelectedPathSleevingType = (nextType: string) => {
    if (!selectedPath) {
      return;
    }
    const normalized = nextType as "none" | "expandable_sleeving" | "wire_braid_under_expandable_sleeving";
    updateSelectedPath({ sleeving: normalized });
  };

  const commitConnectorName = (rawValue: string) => {
    if (readOnly) {
      return;
    }
    if (!selectedEntity || selectedEntity.type !== "connector") {
      return;
    }
    const activeConnector = connectors.find((connector) => connector.id === selectedEntity.id);
    if (!activeConnector) {
      return;
    }
    const normalized = rawValue.trim();
    if (!normalized) {
      setConnectorNameError("Connector name is required.");
      return;
    }
    if (normalized === activeConnector.reference) {
      setConnectorNameError(null);
      return;
    }
    const takenByOthers = usedConnectorReferences(
      connectors.filter((connector) => connector.id !== activeConnector.id)
    );
    if (takenByOthers.has(normalized.toLowerCase())) {
      setConnectorNameError("That name is already used by another connector.");
      return;
    }
    const retargetedSlots = retargetSlotReferences(
      activeConnector.slots ?? [],
      activeConnector.reference,
      normalized
    );
    const slotNameClash = retargetedSlots.some((slot) => takenByOthers.has(slot.reference.toLowerCase()));
    if (slotNameClash) {
      setConnectorNameError("That name is already used by another connector.");
      return;
    }
    setConnectorNameError(null);
    pushUndoCheckpoint();
    setConnectors((previous) =>
      previous.map((connector) =>
        connector.id === activeConnector.id
          ? { ...connector, reference: normalized, slots: connector.slots ? retargetedSlots : connector.slots }
          : connector
      )
    );
  };

  const commitJunctionLabel = (rawValue: string) => {
    if (readOnly || !selectedJunction) {
      return;
    }
    const normalized = rawValue.trim();
    const currentLabel = selectedJunction.label ?? "";
    if (normalized === currentLabel) {
      return;
    }
    pushUndoCheckpoint();
    setJunctions((previous) =>
      previous.map((junction) =>
        junction.id === selectedJunction.id
          ? { ...junction, label: normalized || undefined }
          : junction
      )
    );
  };

  const applyConnectorLibrarySelection = (component: LibraryComponentDto) => {
    if (readOnly) {
      return;
    }
    if (!selectedEntity || selectedEntity.type !== "connector") {
      return;
    }
    const activeConnector = connectors.find((connector) => connector.id === selectedEntity.id);
    if (!activeConnector) {
      return;
    }
    if (isFrameHousingConnector(activeConnector) ? !isCanvasFramePart(component) : !isCanvasConnectorPart(component)) return;
    const normalizedPartNumber = component.partNumber.trim();
    if (isCanvasFramePart(component)) {
      const slotIds = slotIdsForFrame(frameAttributesFromComponent(component));
      const nextSlots = buildSlotsForFrame(activeConnector.reference, slotIds, activeConnector.slots);
      const nextPins = flattenFramePins(nextSlots);
      const keptFrameStrainRelief = filterAllowedStrainReliefOptionsForFrame(strainReliefCatalog, component, accessoryRelationships)
        .find((option) => option.component.id === activeConnector.strainReliefLibraryComponentId)?.component;
      const unchanged =
        normalizedPartNumber === (activeConnector.partNumber ?? "") &&
        component.id === (activeConnector.libraryComponentId ?? "") &&
        JSON.stringify(nextSlots) === JSON.stringify(activeConnector.slots ?? []) &&
        JSON.stringify(nextPins) === JSON.stringify(activeConnector.pins) &&
        (keptFrameStrainRelief?.id ?? undefined) === activeConnector.strainReliefLibraryComponentId;
      if (unchanged) {
        return;
      }
      pushUndoCheckpoint();
      setConnectors((previous) =>
        previous.map((connector) =>
          connector.id === activeConnector.id
            ? {
                ...connector,
                partNumber: normalizedPartNumber || undefined,
                libraryComponentId: component.id || undefined,
                pins: nextPins,
                slots: nextSlots,
                backshellPartNumber: undefined,
                backshellLibraryComponentId: undefined,
                strainReliefPartNumber: keptFrameStrainRelief?.partNumber.trim() || undefined,
                strainReliefLibraryComponentId: keptFrameStrainRelief?.id
              }
            : connector
        )
      );
      return;
    }

    const simInserts = isSimHost(component) || activeConnector.simInserts ? activeConnector.simInserts ?? [] : undefined;
    const nextPins = isSimHost(component) ? usableSimPins(component, simInserts ?? [], connectorCatalogState, insertAllowedRelationships) : buildConnectorPinsFromComponent(component);
    const allowedBackshellIds = new Set(
      filterAllowedAccessoryOptionsForModule(backshellCatalog, component, accessoryRelationships)
        .map((option) => option.component.id)
    );
    const allowedStrainReliefIds = new Set(
      filterAllowedAccessoryOptionsForModule(strainReliefCatalog, component, accessoryRelationships)
        .map((option) => option.component.id)
    );
    const keepBackshell =
      Boolean(activeConnector.backshellLibraryComponentId) &&
      allowedBackshellIds.has(activeConnector.backshellLibraryComponentId!);
    const keepStrainRelief =
      Boolean(activeConnector.strainReliefLibraryComponentId) &&
      allowedStrainReliefIds.has(activeConnector.strainReliefLibraryComponentId!);
    const nextBackshellId = keepBackshell ? activeConnector.backshellLibraryComponentId : undefined;
    const nextStrainReliefId = keepStrainRelief ? activeConnector.strainReliefLibraryComponentId : undefined;
    const partNumberUnchanged = normalizedPartNumber === (activeConnector.partNumber ?? "");
    const libraryIdUnchanged = component.id === (activeConnector.libraryComponentId ?? "");
    const pinsUnchanged =
      nextPins.length === activeConnector.pins.length &&
      nextPins.every((pin, index) => {
        const existing = activeConnector.pins[index];
        return existing?.id === pin.id && existing?.number === pin.number;
      });
    const accessoriesUnchanged =
      nextBackshellId === activeConnector.backshellLibraryComponentId &&
      nextStrainReliefId === activeConnector.strainReliefLibraryComponentId;
    if (partNumberUnchanged && libraryIdUnchanged && pinsUnchanged && accessoriesUnchanged && !activeConnector.slots && JSON.stringify(simInserts) === JSON.stringify(activeConnector.simInserts)) {
      return;
    }
    pushUndoCheckpoint();
    setConnectors((previous) =>
      previous.map((connector) =>
        connector.id === activeConnector.id
          ? {
              ...connector,
              partNumber: normalizedPartNumber || undefined,
              libraryComponentId: component.id || undefined,
              pins: nextPins,
              simInserts,
              slots: undefined,
              backshellPartNumber: keepBackshell ? connector.backshellPartNumber : undefined,
              backshellLibraryComponentId: nextBackshellId,
              strainReliefPartNumber: keepStrainRelief ? connector.strainReliefPartNumber : undefined,
              strainReliefLibraryComponentId: nextStrainReliefId
            }
          : connector
      )
    );
  };

  const applySlotModuleSelection = (slotId: string, component: LibraryComponentDto) => {
    if (readOnly || !isCanvasConnectorPart(component) || !selectedEntity || selectedEntity.type !== "connector") {
      return;
    }
    const activeConnector = connectors.find((connector) => connector.id === selectedEntity.id);
    if (!activeConnector?.slots) {
      return;
    }
    const allowedBackshellIds = new Set(
      filterAllowedAccessoryOptionsForModule(backshellCatalog, component, accessoryRelationships)
        .map((option) => option.component.id)
    );
    const allowedStrainReliefIds = new Set(
      filterAllowedAccessoryOptionsForModule(strainReliefCatalog, component, accessoryRelationships)
        .map((option) => option.component.id)
    );
    const nextSlots = activeConnector.slots.map((slot) => {
      if (slot.slotId !== slotId) {
        return slot;
      }
      const keepBackshell =
        Boolean(slot.backshellLibraryComponentId) && allowedBackshellIds.has(slot.backshellLibraryComponentId!);
      const keepStrainRelief =
        Boolean(slot.strainReliefLibraryComponentId) &&
        allowedStrainReliefIds.has(slot.strainReliefLibraryComponentId!);
      const simInserts = isSimHost(component) || slot.simInserts ? slot.simInserts ?? [] : undefined;
      return {
        ...slot,
        partNumber: component.partNumber.trim() || undefined,
        libraryComponentId: component.id || undefined,
        pins: isSimHost(component) ? usableSimPins(component, simInserts ?? [], connectorCatalogState, insertAllowedRelationships) : buildConnectorPinsFromComponent(component),
        simInserts,
        backshellPartNumber: keepBackshell ? slot.backshellPartNumber : undefined,
        backshellLibraryComponentId: keepBackshell ? slot.backshellLibraryComponentId : undefined,
        strainReliefPartNumber: keepStrainRelief ? slot.strainReliefPartNumber : undefined,
        strainReliefLibraryComponentId: keepStrainRelief ? slot.strainReliefLibraryComponentId : undefined
      };
    });
    pushUndoCheckpoint();
    setConnectors((previous) =>
      previous.map((connector) =>
        connector.id === activeConnector.id
          ? { ...connector, slots: nextSlots, pins: flattenFramePins(nextSlots) }
          : connector
      )
    );
  };

  const applySimInsertSelection = (slotId: string, part: LibraryComponentDto | undefined, moduleSlotId?: string) => {
    if (readOnly || !selectedConnector) return;
    const hostModule = moduleSlotId ? selectedConnector.slots?.find(slot => slot.slotId === moduleSlotId) : selectedConnector;
    if (!hostModule) return;
    const host = moduleCatalog.find(item => item.id === hostModule.libraryComponentId);
    if (part && (!host || !availableSimInserts(host, slotId, hostModule.simInserts ?? [], [part], insertAllowedRelationships).length)) return;
    const simInserts: SimInsertAssignment[] = (hostModule.simInserts ?? []).filter(item => item.slotId.trim().toUpperCase() !== slotId.trim().toUpperCase());
    if (part && host) simInserts.push({ slotId, occupiedSlotIds: simPlacement(host, slotId, part)!, libraryComponentId: part.id, partNumber: part.partNumber, pins: catalogModulePins(part) });
    const pins = host && isSimHost(host) ? usableSimPins(host, simInserts, connectorCatalogState, insertAllowedRelationships) : hostModule.pins;
    pushUndoCheckpoint();
    setConnectors(previous => previous.map(connector => {
      if (connector.id !== selectedConnector.id) return connector;
      if (!moduleSlotId) return { ...connector, simInserts, pins };
      const slots = (connector.slots ?? []).map(slot => slot.slotId === moduleSlotId ? { ...slot, simInserts, pins } : slot);
      return { ...connector, slots, pins: flattenFramePins(slots) };
    }));
  };

  const renderSimControls = (module: { reference: string; simInserts?: SimInsertAssignment[] }, host: LibraryComponentDto | undefined, moduleSlotId?: string) => {
    const moduleKey = `${selectedConnector?.id}:${moduleSlotId ?? "self"}`;
    return <SimInsertControls host={host} assignments={module.simInserts} reference={module.reference} catalog={connectorCatalogState} relationships={insertAllowedRelationships}
      open={openSimModule === moduleKey} onOpen={() => setOpenSimModule(moduleKey)} onClose={() => setOpenSimModule(null)} readOnly={readOnly}
      onChoose={simSlotId => { setConnectorSearchTarget({ simSlotId, moduleSlotId }); setShowConnectorSearchDialog(true); }}
      onRemove={simSlotId => applySimInsertSelection(simSlotId, undefined, moduleSlotId)} />;
  };

  const commitSlotName = (slotId: string, rawValue: string) => {
    if (readOnly || !selectedEntity || selectedEntity.type !== "connector") {
      return;
    }
    const activeConnector = connectors.find((connector) => connector.id === selectedEntity.id);
    const activeSlot = activeConnector?.slots?.find((slot) => slot.slotId === slotId);
    if (!activeConnector || !activeSlot) {
      return;
    }
    const normalized = rawValue.trim();
    if (!normalized) {
      setSlotNameErrors((previous) => ({ ...previous, [slotId]: "Module name is required." }));
      return;
    }
    if (normalized === activeSlot.reference) {
      setSlotNameErrors((previous) => ({ ...previous, [slotId]: "" }));
      return;
    }
    const taken = usedConnectorReferences(
      connectors.map((connector) =>
        connector.id === activeConnector.id
          ? {
              ...connector,
              slots: (connector.slots ?? []).filter((slot) => slot.slotId !== slotId)
            }
          : connector
      )
    ).has(normalized.toLowerCase());
    if (taken) {
      setSlotNameErrors((previous) => ({ ...previous, [slotId]: "That name is already used by another connector." }));
      return;
    }
    setSlotNameErrors((previous) => ({ ...previous, [slotId]: "" }));
    pushUndoCheckpoint();
    setConnectors((previous) =>
      previous.map((connector) =>
        connector.id === activeConnector.id
          ? {
              ...connector,
              slots: (connector.slots ?? []).map((slot) =>
                slot.slotId === slotId ? { ...slot, reference: normalized } : slot
              )
            }
          : connector
      )
    );
  };

  const applySlotAccessorySelection = (
    slotId: string,
    kind: "backshell" | "strainRelief",
    componentId: string
  ) => {
    if (readOnly || !selectedEntity || selectedEntity.type !== "connector") {
      return;
    }
    const activeConnector = connectors.find((connector) => connector.id === selectedEntity.id);
    if (!activeConnector?.slots) {
      return;
    }
    const slot = activeConnector.slots.find((entry) => entry.slotId === slotId);
    if (!slot) return;
    const modulePart = moduleCatalog.find((part) => slot.libraryComponentId ? part.id === slot.libraryComponentId : part.partNumber === slot.partNumber);
    const catalog = kind === "backshell" ? backshellCatalog : strainReliefCatalog;
    const component = filterAllowedAccessoryOptionsForModule(catalog, modulePart, accessoryRelationships)
      .find((option) => option.component.id === componentId)?.component;
    if (componentId && !component) return;
    const nextPartNumber = component?.partNumber.trim() || undefined;
    const nextLibraryId = component?.id || undefined;
    pushUndoCheckpoint();
    setConnectors((previous) =>
      previous.map((connector) => {
        if (connector.id !== activeConnector.id) {
          return connector;
        }
        return {
          ...connector,
          slots: (connector.slots ?? []).map((slot) => {
            if (slot.slotId !== slotId) {
              return slot;
            }
            if (kind === "backshell") {
              return {
                ...slot,
                backshellPartNumber: nextPartNumber,
                backshellLibraryComponentId: nextLibraryId
              };
            }
            return {
              ...slot,
              strainReliefPartNumber: nextPartNumber,
              strainReliefLibraryComponentId: nextLibraryId
            };
          })
        };
      })
    );
  };

  const applyConnectorAccessorySelection = (
    kind: "backshell" | "strainRelief",
    componentId: string
  ) => {
    if (readOnly) {
      return;
    }
    if (!selectedEntity || selectedEntity.type !== "connector") {
      return;
    }
    const activeConnector = connectors.find((connector) => connector.id === selectedEntity.id);
    if (!activeConnector) {
      return;
    }
    const catalog = kind === "backshell" ? backshellCatalog : strainReliefCatalog;
    const frameStrainRelief = isFrameHousingConnector(activeConnector) && kind === "strainRelief";
    const component = (frameStrainRelief
      ? filterAllowedStrainReliefOptionsForFrame(strainReliefCatalog, selectedLibraryPart, accessoryRelationships)
      : filterAllowedAccessoryOptionsForModule(catalog, selectedLibraryPart, accessoryRelationships))
      .find((option) => option.component.id === componentId)?.component;
    if (componentId && !component) return;
    const nextPartNumber = component?.partNumber.trim() || undefined;
    const nextLibraryId = component?.id || undefined;
    const partKey = kind === "backshell" ? "backshellPartNumber" : "strainReliefPartNumber";
    const idKey = kind === "backshell" ? "backshellLibraryComponentId" : "strainReliefLibraryComponentId";
    if (activeConnector[partKey] === nextPartNumber && activeConnector[idKey] === nextLibraryId) {
      return;
    }
    pushUndoCheckpoint();
    setConnectors((previous) =>
      previous.map((connector) =>
        connector.id === activeConnector.id
          ? {
              ...connector,
              [partKey]: nextPartNumber,
              [idKey]: nextLibraryId
            }
          : connector
      )
    );
  };

  const startInlineLengthEdit = (pathId: string) => {
    if (readOnly) {
      return;
    }
    const path = pathsState.find((entry) => entry.id === pathId);
    if (!path) {
      return;
    }
    setSelectedPathId(pathId);
    setSelectedEntity({ type: "path", id: pathId });
    setInlineLengthEdit({
      pathId,
      draft: typeof path.length === "number" ? String(path.length) : "0"
    });
  };

  const commitInlineLengthEdit = () => {
    if (readOnly) {
      return;
    }
    if (!inlineLengthEdit) {
      return;
    }
    const normalized = inlineLengthEdit.draft.trim();
    const parsed = Number(normalized);
    if (normalized.length === 0 || Number.isNaN(parsed) || parsed < 0) {
      setInlineLengthEdit(null);
      return;
    }
    const currentPath = pathsState.find((path) => path.id === inlineLengthEdit.pathId);
    if (!currentPath || currentPath.length === parsed) {
      setInlineLengthEdit(null);
      return;
    }
    pushUndoCheckpoint();
    setPathsState((previous) =>
      previous.map((path) => (path.id === inlineLengthEdit.pathId ? { ...path, length: parsed } : path))
    );
    setInlineLengthEdit(null);
  };

  const createPickerPart = async (formData: FormData) => {
    const result = await quickAddConnectorAction(formData);
    setConnectorCatalogState(result.connectorCatalog);
    return result;
  };

  const handleCanvasBackgroundPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest(`.${styles.connectorNode}, .${styles.junctionNode}, .${styles.connectHandle}, .${styles.cableMarkerTag}`)) {
      return;
    }
    if (
      target instanceof SVGLineElement ||
      target instanceof SVGRectElement ||
      target instanceof SVGTextElement ||
      target instanceof SVGForeignObjectElement ||
      target.closest(`.${styles.cableLabel}, .${styles.inlineLengthInput}`)
    ) {
      return;
    }
    setSelectedEntity(null);
    setSelectedPathId("");
  };

  useEffect(() => {
    if (readOnly) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      if (document.querySelector("dialog[open]") || tagName === "input" || tagName === "textarea" || tagName === "select" || target?.isContentEditable) {
        return;
      }
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === "z") {
        event.preventDefault();
        if (event.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if ((event.ctrlKey || event.metaKey) && key === "y") {
        event.preventDefault();
        handleRedo();
        return;
      }
      if ((key === "delete" || key === "backspace") && selectedEntity) {
        event.preventDefault();
        removeSelectedEntity();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const openNewItem = (target: typeof itemTarget) => {
    setItemTarget(target);
    setCreateItemOpen(true);
  };
  const hasModuleCreationContext = selectedIsFrame
    ? selectedConnector?.slots?.some(slot => slot.libraryComponentId && moduleCatalog.some(part => part.id === slot.libraryComponentId))
    : moduleDefined && Boolean(selectedLibraryPart);
  const createNewItem = async (data: FormData): Promise<CreateItemResult> => {
    const target = itemTarget;
    if (readOnly || !createNewItemAction) return { ok: false, error: "Switch to edit mode to create items." };
    const isAccessory = data.get("category") === "backshell" || data.get("category") === "strain-relief";
    if (isAccessory && !target) return { ok: false, error: "Select a defined module to create a compatible accessory." };
    if (target) data.set("parentPartId", target.module.id);
    const result = await createNewItemAction(data);
    if (!result.ok || !result.part) return { ...result, ok: false, error: result.error ?? "Could not create the item." };
    const part = result.part;
    if (part.category === "module" || part.category === "frame") {
      const connectorId = buildNextCanvasId(connectors.map(connector => connector.id), "c_canvas_");
      const reference = buildNextConnectorReference(connectors);
      const slots = part.category === "frame" ? buildSlotsForFrame(reference, slotIdsForFrame(frameAttributesFromComponent(part))) : undefined;
      const pins = slots ? flattenFramePins(slots) : buildConnectorPinsFromComponent(part);
      pushUndoCheckpoint();
      setConnectorCatalogState(previous => [...previous.filter(item => item.id !== part.id), part]);
      setConnectors(previous => [...previous, { id: connectorId, reference, partNumber: part.partNumber, libraryComponentId: part.id, pins, ...(slots ? { slots } : {}) }]);
      setPositions(previous => ({ ...previous, [connectorId]: { x: 80 + ((connectors.length + 1) % 5) * 150, y: 80 + Math.floor((connectors.length + 1) / 5) * 110 } }));
      setSelectedEntity({ type: "connector", id: connectorId });
      return result;
    }
    if (!target || !result.relationship) return { ok: false, error: "Could not link the new accessory." };
    setCreatedAccessories(previous => [...previous.filter(item => item.id !== part.id), part]);
    setCreatedAccessoryRules(previous => [...previous, result.relationship!]);
    const partKey = part.category === "backshell" ? "backshellPartNumber" : "strainReliefPartNumber";
    const idKey = part.category === "backshell" ? "backshellLibraryComponentId" : "strainReliefLibraryComponentId";
    pushUndoCheckpoint();
    setConnectors(previous => previous.map(connector => {
      if (connector.id !== target.connectorId) return connector;
      if (target.slotId) return { ...connector, slots: connector.slots?.map(slot => slot.slotId === target.slotId && slot.libraryComponentId === target.module.id
        ? { ...slot, [partKey]: part.partNumber, [idKey]: part.id } : slot) };
      return connector.libraryComponentId === target.module.id ? { ...connector, [partKey]: part.partNumber, [idKey]: part.id } : connector;
    }));
    return result;
  };

  return (
    <section className={styles.wrapper}>
      {createItemOpen ? <CreateItemDialog parentPartNumber={itemTarget?.module.partNumber} destination={itemTarget?.reference}
        allowStrainRelief={Boolean(itemTarget && !isBlankModule(itemTarget.module))} onCreate={createNewItem} onClose={() => { setCreateItemOpen(false); setItemTarget(null); }} /> : null}
      <section className={styles.topSection} ref={controlsRef} data-testid="canvas-controls">
        <div className={styles.toolbar}>
          <button type="button" onClick={() => addCanvasPart("connector")} disabled={readOnly}>
            Add connector
          </button>
          <button type="button" onClick={() => addCanvasPart("frame")} disabled={readOnly}>
            Add frame
          </button>
          <button type="button" onClick={addJunction} disabled={readOnly}>
            Add junction
          </button>
          <button type="button" onClick={addCableLabel} disabled={readOnly}>
            Add label
          </button>
          <button type="button" className={styles.deleteButton} onClick={removeSelectedEntity} disabled={readOnly || !selectedEntity}>
            Delete
          </button>
          <button type="button" className={styles.undoButton} onClick={handleUndo} disabled={readOnly || !canUndo}>
            Undo
          </button>
          <button type="button" className={styles.undoButton} onClick={handleRedo} disabled={readOnly || !canRedo}>
            Redo
          </button>
          <span className={styles.selectionSummary}>Selected: {selectedEntityLabel}</span>
          <span
            className={dirty || conflict ? styles.saveStatusDirty : styles.saveStatus}
            data-testid="canvas-save-status"
            aria-live="polite"
          >
            {readOnly ? "View only" : saveMessage}
          </span>
          {conflict ? (
            <button
              type="button"
              className={styles.undoButton}
              data-testid="canvas-conflict-reload"
              onClick={() => window.location.reload()}
            >
              Reload
            </button>
          ) : null}
        </div>
        <div className={styles.selectionDetailsShell}>
          {selectedEntity?.type === "path" ? (
            <div className={styles.detailPanel}>
              <label>
                Length (inches)
                <input
                  value={typeof selectedPath?.length === "number" ? String(selectedPath.length) : ""}
                  disabled={readOnly}
                  onChange={(event) => updateSelectedPathLength(event.target.value)}
                  placeholder="e.g. 30"
                />
              </label>
              <label>
                Sleeving
                <select
                  value={selectedPath?.sleeving ?? "none"}
                  disabled={readOnly}
                  onChange={(event) => updateSelectedPathSleevingType(event.target.value)}
                >
                  {SLEEVING_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : null}
          {selectedEntity?.type === "connector" && selectedConnector ? (
            <div className={`${styles.detailPanel} ${styles.partDetailsPanel}`}>
              <section className={styles.partIdentity} aria-label={selectedIsFrame ? "Frame details" : "Connector details"}>
                <h2 className={styles.partHeading}>{selectedIsFrame ? "Frame" : "Connector"}</h2>
                <label>
                  {selectedIsFrame ? "Frame name" : "Connector name"}
                  <input
                    value={connectorNameDraft}
                    disabled={readOnly}
                    onChange={(event) => setConnectorNameDraft(event.target.value)}
                    onBlur={(event) => commitConnectorName(event.target.value)}
                    placeholder="e.g. J1"
                  />
                </label>
                {connectorNameError ? <span className={styles.quickAddError}>{connectorNameError}</span> : null}
                <div className={styles.partSummary}>
                  {moduleDefined ? (
                    <button
                      type="button"
                      className={styles.changeConnectorButton}
                      onClick={() => {
                        setConnectorSearchTarget(selectedIsFrame ? "frame" : "connector");
                        setShowConnectorSearchDialog(true);
                      }}
                      disabled={readOnly}
                      aria-label={selectedIsFrame ? "Change frame" : "Change connector"}
                    >
                      {selectedConnector.partNumber
                        ? `Part number: ${selectedConnector.partNumber}`
                        : selectedIsFrame ? "Change frame" : "Change connector"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setConnectorSearchTarget(selectedIsFrame ? "frame" : "connector");
                        setShowConnectorSearchDialog(true);
                      }}
                      disabled={readOnly}
                    >
                      {selectedIsFrame ? "Define Frame" : "Define Connector"}
                    </button>
                  )}
                  {selectedLibraryPart?.description ? <span className={styles.partDescription}><span aria-hidden="true"> · </span>{selectedLibraryPart.description}</span> : null}
                </div>
                {selectedIsFrame && frameStrainReliefOptions.length > 0 ? (
                  <label>
                    Strain relief
                    <select
                      value={selectedConnector.strainReliefLibraryComponentId ?? ""}
                      disabled={readOnly || !moduleDefined}
                      aria-label="Frame strain relief"
                      onChange={(event) => applyConnectorAccessorySelection("strainRelief", event.target.value)}
                    >
                      <option value="">No strain relief</option>
                      {selectedConnector.strainReliefLibraryComponentId && !frameStrainReliefOptions.some(
                        (option) => option.component.id === selectedConnector.strainReliefLibraryComponentId
                      ) ? (
                        <option value={selectedConnector.strainReliefLibraryComponentId} disabled>
                          {selectedConnector.strainReliefPartNumber ?? selectedConnector.strainReliefLibraryComponentId} (incompatible — reselect)
                        </option>
                      ) : null}
                      {frameStrainReliefOptions.map((option) => (
                        <option key={option.component.id} value={option.component.id}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : selectedIsFrame && selectedConnector.strainReliefLibraryComponentId ? (
                  <div className={styles.unavailableAccessory}>
                    <span>{selectedConnector.strainReliefPartNumber ?? selectedConnector.strainReliefLibraryComponentId} · incompatible strain relief</span>
                    <button type="button" aria-label="Remove frame strain relief" disabled={readOnly} onClick={() => applyConnectorAccessorySelection("strainRelief", "")}>Remove strain relief</button>
                  </div>
                ) : null}
              </section>
              {selectedIsFrame ? (
                <section className={styles.partModules} aria-label="Frame modules">
                  <h2 className={styles.partHeading}>Modules</h2>
                  <div className={styles.slotBlocks}>
                    {(selectedConnector.slots ?? []).map((slot) => {
                      const slotModuleDefined = Boolean(slot.libraryComponentId);
                      const slotLibraryPart = moduleCatalog.find((part) =>
                        slot.libraryComponentId ? part.id === slot.libraryComponentId : part.partNumber === slot.partNumber
                      );
                      const slotHasSimControls = isSimHost(slotLibraryPart) || Boolean(slot.simInserts?.length);
                      const slotBackshells = filterAllowedAccessoryOptionsForModule(
                        backshellCatalog,
                        slotLibraryPart,
                        accessoryRelationships
                      );
                      const slotStrainReliefs = filterAllowedAccessoryOptionsForModule(
                        strainReliefCatalog,
                        slotLibraryPart,
                        accessoryRelationships
                      );
                      return (
                        <article key={slot.slotId} className={`${styles.slotBlock} ${slotHasSimControls ? styles.slotBlockWithSim : ""}`} aria-label={`Slot ${slot.slotId} module`}>
                          <div className={styles.moduleIdentityRow}>
                            <div className={styles.slotIdentity}>
                              {(selectedConnector.slots?.length ?? 0) === 1 ? (
                                <div className={styles.moduleName}><span>Module name</span><strong>{slot.reference}</strong></div>
                              ) : (
                                <>
                                  <label>
                                    Slot {slot.slotId} name
                                    <input
                                      className={styles.slotNameInput}
                                      value={slotNameDrafts[slot.slotId] ?? slot.reference}
                                      disabled={readOnly}
                                      onChange={(event) =>
                                        setSlotNameDrafts((previous) => ({
                                          ...previous,
                                          [slot.slotId]: event.target.value
                                        }))
                                      }
                                      onBlur={(event) => commitSlotName(slot.slotId, event.target.value)}
                                      placeholder={`e.g. ${selectedConnector.reference}${slot.slotId}`}
                                      aria-label={`Slot ${slot.slotId} module name`}
                                    />
                                  </label>
                                  {slotNameErrors[slot.slotId] ? (
                                    <span className={styles.quickAddError}>{slotNameErrors[slot.slotId]}</span>
                                  ) : null}
                                </>
                              )}
                            </div>
                            <div className={`${styles.modulePart} ${styles.partSummary}`}>
                              {slotModuleDefined ? (
                                <button
                                  type="button"
                                  className={styles.changeConnectorButton}
                                  onClick={() => {
                                    setConnectorSearchTarget({ slotId: slot.slotId });
                                    setShowConnectorSearchDialog(true);
                                  }}
                                  disabled={readOnly}
                                  aria-label={`Change slot ${slot.slotId} module`}
                                >
                                  {slot.partNumber ? `Part number: ${slot.partNumber}` : "Change module"}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConnectorSearchTarget({ slotId: slot.slotId });
                                    setShowConnectorSearchDialog(true);
                                  }}
                                  disabled={readOnly}
                                  aria-label={`Define slot ${slot.slotId} module`}
                                >
                                  Select module
                                </button>
                              )}
                              {slotLibraryPart?.description ? <span className={styles.partDescription}><span aria-hidden="true"> · </span>{slotLibraryPart.description}</span> : null}
                            </div>
                          </div>
                          <div className={styles.slotConfiguration}>
                            {renderSimControls(slot, slotLibraryPart, slot.slotId)}
                            <div className={styles.slotAccessoryFields}>
                              {slotBackshells.length > 0 ? (<label>
                                Backshell
                                <select
                                  value={slot.backshellLibraryComponentId ?? ""}
                                  disabled={readOnly || !slotModuleDefined}
                                  aria-label={`Slot ${slot.slotId} backshell`}
                                  onChange={(event) =>
                                    applySlotAccessorySelection(slot.slotId, "backshell", event.target.value)
                                  }
                                >
                                  <option value="">No backshell</option>
                                  {slotBackshells.map((option) => (
                                    <option key={option.component.id} value={option.component.id}>
                                      {option.label}
                                    </option>
                                  ))}
                                </select>
                              </label>) : slot.backshellLibraryComponentId ? <div className={styles.unavailableAccessory}><span>{slot.backshellPartNumber ?? slot.backshellLibraryComponentId} · incompatible backshell</span><button type="button" aria-label={`Remove slot ${slot.slotId} backshell`} disabled={readOnly} onClick={() => applySlotAccessorySelection(slot.slotId, "backshell", "")}>Remove backshell</button></div> : null}
                              {slotStrainReliefs.length > 0 ? (<label>
                                Strain relief
                                <select
                                  value={slot.strainReliefLibraryComponentId ?? ""}
                                  disabled={readOnly || !slotModuleDefined}
                                  aria-label={`Slot ${slot.slotId} strain relief`}
                                  onChange={(event) =>
                                    applySlotAccessorySelection(slot.slotId, "strainRelief", event.target.value)
                                  }
                                >
                                  <option value="">No strain relief</option>
                                  {slot.strainReliefLibraryComponentId && !slotStrainReliefs.some(
                                    (option) => option.component.id === slot.strainReliefLibraryComponentId
                                  ) ? (
                                    <option value={slot.strainReliefLibraryComponentId} disabled>
                                      {slot.strainReliefPartNumber ?? slot.strainReliefLibraryComponentId} (incompatible — reselect)
                                    </option>
                                  ) : null}
                                  {slotStrainReliefs.map((option) => (
                                    <option key={option.component.id} value={option.component.id}>
                                      {option.label}
                                    </option>
                                  ))}
                                </select>
                              </label>) : slot.strainReliefLibraryComponentId ? <div className={styles.unavailableAccessory}><span>{slot.strainReliefPartNumber ?? slot.strainReliefLibraryComponentId} · incompatible strain relief</span><button type="button" aria-label={`Remove slot ${slot.slotId} strain relief`} disabled={readOnly} onClick={() => applySlotAccessorySelection(slot.slotId, "strainRelief", "")}>Remove strain relief</button></div> : null}
                            </div>
                            {slotLibraryPart && slotModuleDefined && createNewItemAction ? <button type="button" className={styles.createNewItem} disabled={readOnly} onClick={() => openNewItem({ connectorId: selectedConnector.id, slotId: slot.slotId, module: slotLibraryPart, reference: slot.reference })}>Create new Item</button> : null}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                  {!selectedConnector.slots?.length ? <p className={styles.partDescription}>Define a frame to choose its modules.</p> : null}
                </section>
              ) : (
                <section className={`${styles.partAccessories} ${isSimHost(selectedLibraryPart) || selectedConnector.simInserts?.length ? styles.partAccessoriesWithSim : ""}`} aria-label="Connector accessories">
                  {renderSimControls(selectedConnector, selectedLibraryPart)}
                  <div className={styles.accessoryGroup}>
                    <h2 className={styles.partHeading}>Accessories</h2>
                    <div className={styles.accessoryFields}>
                      {allowedBackshellOptions.length > 0 ? (<label>
                        Backshell
                        <select
                          value={selectedConnector.backshellLibraryComponentId ?? ""}
                          disabled={readOnly || !moduleDefined}
                          onChange={(event) => applyConnectorAccessorySelection("backshell", event.target.value)}
                        >
                          <option value="">No backshell</option>
                          {selectedConnector.backshellLibraryComponentId &&
                          !allowedBackshellOptions.some(
                            (option) => option.component.id === selectedConnector.backshellLibraryComponentId
                          ) ? (
                            <option value={selectedConnector.backshellLibraryComponentId} disabled>
                              {selectedConnector.backshellPartNumber ?? selectedConnector.backshellLibraryComponentId}{" "}
                              (incompatible — reselect)
                            </option>
                          ) : null}
                          {allowedBackshellOptions.map((option) => (
                            <option key={option.component.id} value={option.component.id}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>) : selectedConnector.backshellLibraryComponentId ? <div className={styles.unavailableAccessory}><span>{selectedConnector.backshellPartNumber ?? selectedConnector.backshellLibraryComponentId} · incompatible backshell</span><button type="button" disabled={readOnly} onClick={() => applyConnectorAccessorySelection("backshell", "")}>Remove backshell</button></div> : null}
                      {allowedStrainReliefOptions.length > 0 ? (<label>
                        Strain relief
                        <select
                          value={selectedConnector.strainReliefLibraryComponentId ?? ""}
                          disabled={readOnly || !moduleDefined}
                          onChange={(event) => applyConnectorAccessorySelection("strainRelief", event.target.value)}
                        >
                          <option value="">No strain relief</option>
                          {selectedConnector.strainReliefLibraryComponentId &&
                          !allowedStrainReliefOptions.some(
                            (option) => option.component.id === selectedConnector.strainReliefLibraryComponentId
                          ) ? (
                            <option value={selectedConnector.strainReliefLibraryComponentId} disabled>
                              {selectedConnector.strainReliefPartNumber ??
                                selectedConnector.strainReliefLibraryComponentId}{" "}
                              (incompatible — reselect)
                            </option>
                          ) : null}
                          {allowedStrainReliefOptions.map((option) => (
                            <option key={option.component.id} value={option.component.id}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>) : selectedConnector.strainReliefLibraryComponentId ? <div className={styles.unavailableAccessory}><span>{selectedConnector.strainReliefPartNumber ?? selectedConnector.strainReliefLibraryComponentId} · incompatible strain relief</span><button type="button" disabled={readOnly} onClick={() => applyConnectorAccessorySelection("strainRelief", "")}>Remove strain relief</button></div> : null}
                    </div>
                    {moduleDefined && selectedLibraryPart && createNewItemAction ? <button type="button" className={styles.createNewItem} disabled={readOnly} onClick={() => openNewItem({ connectorId: selectedConnector.id, module: selectedLibraryPart, reference: selectedConnector.reference })}>Create new Item</button> : null}
                    {!moduleDefined ? (
                      <span className={styles.connectorPartNumber}>Define connector first</span>
                    ) : allowedBackshellOptions.length === 0 && allowedStrainReliefOptions.length === 0 ? (
                      <span className={styles.connectorPartNumber}>
                        No compatible accessories yet.
                      </span>
                    ) : null}
                  </div>
                </section>
              )}
            </div>
          ) : null}
          {selectedEntity?.type === "junction" && selectedJunction ? (
            <div className={styles.detailPanel}>
              <label>
                Junction label
                <input
                  value={junctionLabelDraft}
                  disabled={readOnly}
                  onChange={(event) => setJunctionLabelDraft(event.target.value)}
                  onBlur={(event) => commitJunctionLabel(event.target.value)}
                  placeholder="e.g. Splice-A"
                />
              </label>
              <span className={styles.connectorPartNumber}>Id: {selectedJunction.id}</span>
            </div>
          ) : null}
          {selectedEntity?.type === "cableLabel" && selectedCableLabel ? (
            <div className={`${styles.detailPanel} ${styles.labelEditorPanel}`} data-testid="cable-label-editor">
              <label className={styles.labelTextField}>
                Label text
                <div
                  className={styles.labelTextareaFrame}
                  onClick={() => labelTextareaRef.current?.focus()}
                >
                  {(() => {
                    const maxCharsPerLine = selectedCableLabelSelection?.selected?.maxCharactersPerLine ?? null;
                    const wrapActive = Boolean(maxCharsPerLine && selectedCableLabel.text.length > 0);
                    const wrappedLineCount = selectedCableLabelSelection?.wrappedLines.length ?? 0;
                    return (
                      <textarea
                        ref={labelTextareaRef}
                        className={`${styles.labelTextarea}${wrapActive ? ` ${styles.labelTextareaConstrained}` : ""}`}
                        data-wrap-columns={maxCharsPerLine ? String(maxCharsPerLine) : ""}
                        rows={Math.max(3, Math.min(9, wrappedLineCount || 3))}
                        style={
                          wrapActive && maxCharsPerLine
                            ? {
                                width: `${maxCharsPerLine + 0.15}ch`,
                                ...(wrappedLineCount > 9 ? { overflowY: "auto" } : {})
                              }
                            : undefined
                        }
                        value={selectedCableLabel.text}
                        disabled={readOnly}
                        onChange={(event) => updateSelectedCableLabelText(event.target.value)}
                        placeholder={
                          selectedCableLabelSelection?.largest
                            ? `Up to ${selectedCableLabelSelection.largest.maxLines} lines × ${selectedCableLabelSelection.largest.maxCharactersPerLine} chars/line`
                            : "Drag label onto a cable leg to size automatically"
                        }
                      />
                    );
                  })()}
                </div>
              </label>
              <label className={styles.labelStyleField}>
                Label style
                <select
                  value={selectedCableLabel.labelStyle ?? ""}
                  disabled={readOnly}
                  onChange={(event) => updateSelectedCableLabelStyle(event.target.value)}
                >
                  <option value="">Auto (any style)</option>
                  {availableLabelStyles.map((style) => (
                    <option key={style} value={style}>
                      {style}
                    </option>
                  ))}
                </select>
              </label>
              <div className={styles.labelMetaSummary} data-testid="cable-label-meta">
                {!selectedCableLabel.pathId ? (
                  <>
                    <span className={styles.labelMetaPrimary}>Not snapped to a cable leg</span>
                    <span className={styles.labelMetaSecondary}>
                      Drag this label onto a cable leg to auto-select a part number from its bundle diameter.
                    </span>
                  </>
                ) : selectedCableLabelSelection?.selected ? (
                  <>
                    <span className={styles.labelMetaPrimary} data-testid="cable-label-part-number">
                      Auto P/N: {selectedCableLabelSelection.selected.partNumber} ({selectedCableLabelSelection.selected.labelStyle})
                    </span>
                    <span className={styles.labelMetaSecondary} data-testid="cable-label-limits">
                      {selectedCableLabelSelection.wrappedLines.length}/{selectedCableLabelSelection.selected.maxLines} lines · max{" "}
                      {selectedCableLabelSelection.selected.maxCharactersPerLine} chars/line
                    </span>
                    <span className={styles.labelMetaSecondary}>
                      {selectedCableLabelSection?.wireName ?? selectedCableLabel.pathId} ·{" "}
                      {formatBundleDiameterLabel(selectedCableLabelBundleDiameter)}
                      {selectedCableLabelSelection.largest &&
                      selectedCableLabelSelection.largest.id !== selectedCableLabelSelection.selected.id
                        ? ` · upgrades up to ${selectedCableLabelSelection.largest.partNumber} (${selectedCableLabelSelection.largest.maxLines}×${selectedCableLabelSelection.largest.maxCharactersPerLine})`
                        : " · max capacity for this leg"}
                    </span>
                    {selectedCableLabelSelection.overflow ? (
                      <span className={styles.labelMetaWarning}>
                        Text exceeds {selectedCableLabelSelection.selected.partNumber} limit — shorten text to fit.
                      </span>
                    ) : null}
                  </>
                ) : (
                  <>
                    <span className={styles.labelMetaWarning} data-testid="cable-label-part-number">
                      {selectedCableLabelBundleDiameter === null
                        ? "Bundle diameter unavailable"
                        : `No matching label for ${formatBundleDiameterLabel(selectedCableLabelBundleDiameter)}`}
                    </span>
                    <span className={styles.labelMetaSecondary}>
                      {selectedCableLabelSection?.wireName ?? selectedCableLabel.pathId}
                      {selectedCableLabel.labelStyle ? ` · style filter: ${selectedCableLabel.labelStyle}` : ""}
                    </span>
                  </>
                )}
              </div>
            </div>
          ) : null}
          {!selectedEntity ? <div className={styles.detailPanelEmpty} aria-hidden="true" /> : null}
        </div>
        {createNewItemAction && !hasModuleCreationContext ? <div className={styles.createItemActions}>
          <button type="button" className={styles.createNewItem} disabled={readOnly} onClick={() => openNewItem(null)}>Create new Item</button>
        </div> : null}
      </section>
      {showConnectorSearchDialog ? (
        <ConnectorPickerDialog
          parts={searchPool}
          mode={simSearchTarget ? "sim-insert" : connectorSearchTarget === "frame" ? "frame" : "connector"}
          destination={simSearchTarget ? `${selectedSimModule?.reference ?? ""} · SIM ${simSearchTarget.simSlotId}` : selectedConnector?.reference ?? ""}
          slot={typeof connectorSearchTarget === "string" || !("slotId" in connectorSearchTarget) ? undefined : {
            slotId: connectorSearchTarget.slotId,
            framePartNumber: selectedConnector?.partNumber,
            reverse: includeReverseCompat,
            onReverseChange: setIncludeReverseCompat
          }}
          readOnly={readOnly}
          onCreatePart={createPickerPart}
          onSelect={(component) => {
            if (simSearchTarget) {
              applySimInsertSelection(simSearchTarget.simSlotId, component, simSearchTarget.moduleSlotId);
            } else if (typeof connectorSearchTarget === "string") {
              applyConnectorLibrarySelection(component);
            } else if ("slotId" in connectorSearchTarget) {
              applySlotModuleSelection(connectorSearchTarget.slotId, component);
            }
            setShowConnectorSearchDialog(false);
            setIncludeReverseCompat(false);
          }}
          onClose={() => {
            setShowConnectorSearchDialog(false);
            setIncludeReverseCompat(false);
          }}
        />
      ) : null}
      <div className={styles.canvas} ref={canvasRef} data-testid="cable-canvas" onPointerDown={handleCanvasBackgroundPointerDown}>
        <svg className={styles.lines} aria-hidden>
          {paths.map((path) => {
            const pathEntry = pathsState.find((entry) => entry.id === path.id);
            const sleeving = pathEntry?.sleeving ?? "none";
            const selected = selectedEntity?.type === "path" && selectedEntity.id === path.id;
            const selectPath = (event: ReactPointerEvent<SVGElement>) => {
              event.stopPropagation();
              setSelectedPathId(path.id);
              setSelectedEntity({ type: "path", id: path.id });
            };
            const outline = buildCableSleeveOutline({
              x1: path.x1,
              y1: path.y1,
              x2: path.x2,
              y2: path.y2,
              sleeving,
              selected
            });
            const outlineClass = [
              styles.cableSleeveOutline,
              sleeving === "none" ? "" : styles.cableSleeveOutlineSleeved,
              sleeving !== "none" && selected ? styles.selectedLine : ""
            ]
              .filter(Boolean)
              .join(" ");
            const sleeveOutline = (
              <rect
                x={outline.x}
                y={outline.y}
                width={outline.width}
                height={outline.height}
                transform={`rotate(${outline.angle} ${outline.centerX} ${outline.centerY})`}
                className={outlineClass}
                onPointerDown={selectPath}
              />
            );
            if (sleeving === "wire_braid_under_expandable_sleeving") {
              const crosses = buildCableBraidCrosses({
                x1: path.x1,
                y1: path.y1,
                x2: path.x2,
                y2: path.y2,
                width: selected ? 16 : 12
              });
              return (
                <g key={path.id} data-cable-section={path.id}>
                  <line
                    x1={path.x1}
                    y1={path.y1}
                    x2={path.x2}
                    y2={path.y2}
                    className={styles.braidHit}
                    onPointerDown={selectPath}
                  />
                  {crosses.map((segment, index) => (
                    <line
                      key={`${path.id}-braid-${index}`}
                      x1={segment.x1}
                      y1={segment.y1}
                      x2={segment.x2}
                      y2={segment.y2}
                      className={selected ? `${styles.sleevingBraid} ${styles.selectedLine}` : styles.sleevingBraid}
                      onPointerDown={selectPath}
                    />
                  ))}
                  {sleeveOutline}
                </g>
              );
            }
            const classNames = [
              sleeving === "expandable_sleeving" ? styles.sleevingExpandable : "",
              selected ? styles.selectedLine : ""
            ].filter(Boolean);
            return (
              <g key={path.id} data-cable-section={path.id}>
                <line
                  x1={path.x1}
                  y1={path.y1}
                  x2={path.x2}
                  y2={path.y2}
                  className={classNames.length > 0 ? classNames.join(" ") : undefined}
                  onPointerDown={selectPath}
                />
                {sleeveOutline}
              </g>
            );
          })}
          {connectPreview ? (
            <line
              x1={connectPreview.x1}
              y1={connectPreview.y1}
              x2={connectPreview.x2}
              y2={connectPreview.y2}
              className={styles.previewLine}
            />
          ) : null}
        </svg>
        {paths.map((path) => {
          const pathEntry = pathsState.find((entry) => entry.id === path.id);
          const isEditingLength = inlineLengthEdit?.pathId === path.id;
          const midpointX = (path.x1 + path.x2) / 2;
          const midpointY = (path.y1 + path.y2) / 2;
          const sectionName = pathEntry?.wireName ?? path.id;
          const rawLength = pathEntry?.length ?? 0;
          const lengthInches = Number.isFinite(rawLength) && rawLength >= 0 ? rawLength : 0;
          const sleeving = pathEntry?.sleeving ?? "none";
          const bundleDiameter = bundleDiameterBySection.get(path.id) ?? null;
          const label = formatCableSectionCanvasLabel({
            wireName: sectionName,
            lengthInches,
            sleeving,
            bundleDiameterIn: bundleDiameter
          });
          if (isEditingLength) {
            return (
              <input
                key={path.id}
                ref={inlineLengthInputRef}
                className={styles.inlineLengthInput}
                style={{ left: midpointX, top: midpointY }}
                value={inlineLengthEdit.draft}
                onChange={(event) =>
                  setInlineLengthEdit((previous) =>
                    previous && previous.pathId === path.id ? { ...previous, draft: event.target.value } : previous
                  )
                }
                onBlur={commitInlineLengthEdit}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    commitInlineLengthEdit();
                  }
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setInlineLengthEdit(null);
                  }
                }}
                aria-label={`Length in inches for ${sectionName}`}
              />
            );
          }
          return (
            <button
              key={path.id}
              type="button"
              className={`${styles.cableLabel}${
                selectedEntity?.type === "path" && selectedEntity.id === path.id ? ` ${styles.cableLabelSelected}` : ""
              }`}
              style={{ left: midpointX, top: midpointY }}
              data-testid={`cable-label-${path.id}`}
              aria-label={label}
              onFocus={() => {
                setSelectedPathId(path.id);
                setSelectedEntity({ type: "path", id: path.id });
              }}
              onPointerDown={(event) => {
                event.stopPropagation();
                setSelectedPathId(path.id);
                setSelectedEntity({ type: "path", id: path.id });
              }}
              onClick={() => {
                setSelectedPathId(path.id);
                setSelectedEntity({ type: "path", id: path.id });
              }}
              onDoubleClick={() => startInlineLengthEdit(path.id)}
            >
              <span className={styles.cableLabelSummary}>
                <span>{lengthInches} in</span>
              </span>
              <span className={styles.cableLabelDetails}>
                <span className={styles.cableLabelName}>{sectionName}</span>
                <span>{getSleevingLabel(sleeving)}</span>
                <span>{formatBundleDiameterLabel(bundleDiameter)}</span>
              </span>
            </button>
          );
        })}

        {cableLabels.map((label) => {
          const position = cableLabelCanvasPosition(label, paths);
          const angleDeg = cableLabelCanvasAngle(label, paths);
          const selection = labelSelectionById.get(label.id);
          const resolvedPartNumber = selection?.selected?.partNumber ?? label.labelPartNumber;
          const displayText = selection?.selected
            ? selection.wrappedLines.join("\n")
            : label.text;
          const textScale = cableLabelTextScale(displayText);
          const isSelected = selectedEntity?.type === "cableLabel" && selectedEntity.id === label.id;
          const isSnapped = Boolean(label.pathId);
          return (
            <button
              key={label.id}
              type="button"
              disabled={readOnly}
              data-testid={`cable-marker-${label.id}`}
              data-snapped-path={label.pathId ?? ""}
              data-part-number={resolvedPartNumber ?? ""}
              data-angle-deg={String(Math.round(angleDeg * 10) / 10)}
              aria-label={
                resolvedPartNumber
                  ? `Cable label ${resolvedPartNumber}${label.text ? `: ${label.text}` : ""}`
                  : `Unsnapped cable label${label.text ? `: ${label.text}` : ""}`
              }
              className={`${styles.cableMarkerTag}${
                !isSnapped ? ` ${styles.cableMarkerTagUnsnapped}` : ""
              }${isSelected ? ` ${styles.cableMarkerTagSelected}` : ""}`}
              style={{
                left: `${position.x}px`,
                top: `${position.y}px`,
                transform: `translate(-50%, -50%) rotate(${angleDeg}deg)`
              }}
              onPointerDown={(event) => {
                if (readOnly) {
                  return;
                }
                event.stopPropagation();
                const canvasRect = canvasRef.current?.getBoundingClientRect();
                const pointerX = canvasRect ? event.clientX - canvasRect.left : position.x;
                const pointerY = canvasRect ? event.clientY - canvasRect.top : position.y;
                dragStartSnapshotRef.current = createUndoSnapshot();
                setSelectedEntity({ type: "cableLabel", id: label.id });
                setLabelDragState({
                  labelId: label.id,
                  offsetX: pointerX - position.x,
                  offsetY: pointerY - position.y
                });
              }}
              onClick={(event) => {
                event.stopPropagation();
                setSelectedEntity({ type: "cableLabel", id: label.id });
              }}
            >
              <span
                className={styles.cableMarkerTagText}
                style={textScale < 1 ? { transform: `scale(${textScale})` } : undefined}
              >
                {displayText || "\u00A0"}
              </span>
            </button>
          );
        })}

        {connectors.map((connector) => {
          const position = positions[connector.id] ?? { x: 0, y: 0 };
          const visual = connectorVisualById.get(connector.id);
          const sideProfile = visual?.sideProfile;
          const relief = visual?.relief;
          const facingLeft = connectorFacingLeft.get(connector.id) ?? false;
          const exit = relief
            ? {
                x: facingLeft ? visual.width - (relief.left + relief.width) : relief.left + relief.width,
                y: relief.top + relief.height / 2
              }
            : sideProfile ? sideProfileExitPoint(sideProfile, visual.width, visual.height, facingLeft) : undefined;
          return (
            <button
              key={connector.id}
              type="button"
              disabled={readOnly}
              aria-label={`${isFrameHousingConnector(connector) ? "Frame" : "Connector"} ${connector.reference}`}
              className={`${styles.connectorNode} ${sideProfile ? styles.connectorWithProfile : ""} ${
                selectedEntity?.type === "connector" && selectedEntity.id === connector.id ? styles.selectedNode : ""
              }`}
              style={{ left: `${position.x}px`, top: `${position.y}px`, width: sideProfile ? visual.width : undefined, height: sideProfile ? visual.height : undefined }}
              title={connector.partNumber ? `${connector.reference} · ${connector.partNumber}` : connector.reference}
              onPointerDown={(event) => {
                if (readOnly) {
                  return;
                }
                event.stopPropagation();
                const rect = event.currentTarget.getBoundingClientRect();
                dragStartSnapshotRef.current = createUndoSnapshot();
                setSelectedEntity({ type: "connector", id: connector.id });
                setDragState({
                  nodeId: connector.id,
                  offsetX: event.clientX - rect.left,
                  offsetY: event.clientY - rect.top
                });
              }}
              onPointerUp={() => {
                if (connectState && connectState.fromNodeId !== connector.id) {
                  addPathBetweenNodes(connectState.fromNodeId, connector.id);
                }
                setConnectState(null);
              }}
            >
              {sideProfile ? <>
                <Image
                  key={`${sideProfile.id}:${sideProfile.url}`}
                  unoptimized
                  className={styles.connectorProfile}
                  style={relief
                    ? {
                        position: "absolute",
                        left: facingLeft ? visual.width - visual.envelopeWidth : 0,
                        top: 0,
                        width: visual.envelopeWidth,
                        height: visual.envelopeHeight,
                        transform: facingLeft ? "scaleX(-1)" : undefined
                      }
                    : { transform: facingLeft ? "scaleX(-1)" : undefined }}
                  data-cable-exit={facingLeft ? "left" : "right"}
                  src={sideProfile.url}
                  alt={sideProfile.altText ?? `${connector.partNumber ?? connector.reference} side profile`}
                  width={sideProfile.pixelWidth ?? nodeWidth}
                  height={sideProfile.pixelHeight ?? connectorNodeHeight}
                  draggable={false}
                  onError={() => setFailedSideProfileUrls(previous => new Set(previous).add(sideProfile.url))}
                />
                {relief ? <Image
                  key={`${relief.media.id}:${relief.media.url}`}
                  unoptimized
                  className={styles.strainReliefProfile}
                  style={{
                    left: facingLeft ? visual.width - (relief.left + relief.width) : relief.left,
                    top: relief.top,
                    width: relief.width,
                    height: relief.height,
                    transform: facingLeft ? "scaleX(-1)" : undefined
                  }}
                  data-cable-exit={facingLeft ? "left" : "right"}
                  src={relief.media.url}
                  alt={relief.media.altText ?? `${connector.strainReliefPartNumber ?? "Strain relief"} side profile`}
                  width={relief.media.pixelWidth ?? Math.ceil(relief.width)}
                  height={relief.media.pixelHeight ?? Math.ceil(relief.height)}
                  draggable={false}
                  onError={() => setFailedSideProfileUrls(previous => new Set(previous).add(relief.media.url))}
                /> : null}
                <strong className={`${styles.connectorProfileReference} ${position.y < 20 ? styles.connectorProfileReferenceBelow : ""}`}>{connector.reference}</strong>
              </> : <>
                <strong>{connector.reference}</strong>
                <span>{connector.id}</span>
                <span>{isFrameHousingConnector(connector) ? `Frame · ${connector.slots?.length ?? 0} slots` : formatConnectorPinsLabel(connector)}</span>
              </>}
              <span
                className={styles.connectHandle}
                style={exit ? { left: exit.x, top: exit.y, right: "auto", transform: "translate(-50%, -50%)" } : undefined}
                onPointerDown={(event) => {
                  if (readOnly) {
                    return;
                  }
                  event.stopPropagation();
                  const canvasRect = canvasRef.current?.getBoundingClientRect();
                  setConnectState({
                    fromNodeId: connector.id,
                    pointerCanvasX: canvasRect ? event.clientX - canvasRect.left : 0,
                    pointerCanvasY: canvasRect ? event.clientY - canvasRect.top : 0
                  });
                }}
              >
                +
              </span>
            </button>
          );
        })}
        {junctions.map((junction) => {
          const position = positions[junction.id] ?? { x: 0, y: 0 };
          return (
            <button
              key={junction.id}
              type="button"
              disabled={readOnly}
              className={`${styles.junctionNode} ${
                selectedEntity?.type === "junction" && selectedEntity.id === junction.id ? styles.selectedNode : ""
              }`}
              style={{ left: `${position.x}px`, top: `${position.y}px` }}
              onPointerDown={(event) => {
                if (readOnly) {
                  return;
                }
                event.stopPropagation();
                const rect = event.currentTarget.getBoundingClientRect();
                dragStartSnapshotRef.current = createUndoSnapshot();
                setSelectedEntity({ type: "junction", id: junction.id });
                setDragState({
                  nodeId: junction.id,
                  offsetX: event.clientX - rect.left,
                  offsetY: event.clientY - rect.top
                });
              }}
              onPointerUp={() => {
                if (connectState && connectState.fromNodeId !== junction.id) {
                  addPathBetweenNodes(connectState.fromNodeId, junction.id);
                }
                setConnectState(null);
              }}
              aria-label={`Junction ${junction.id}`}
              title={`Junction ${junction.id}`}
            >
              <span
                className={styles.connectHandle}
                onPointerDown={(event) => {
                  if (readOnly) {
                    return;
                  }
                  event.stopPropagation();
                  const canvasRect = canvasRef.current?.getBoundingClientRect();
                  setConnectState({
                    fromNodeId: junction.id,
                    pointerCanvasX: canvasRect ? event.clientX - canvasRect.left : 0,
                    pointerCanvasY: canvasRect ? event.clientY - canvasRect.top : 0
                  });
                }}
              >
                +
              </span>
            </button>
          );
        })}
      </div>
      <section className={styles.detailsBlock}>
        <button
          type="button"
          className={styles.detailsToggle}
          onClick={() => setIsDetailsOpen((previous) => !previous)}
          aria-expanded={isDetailsOpen}
        >
          {isDetailsOpen ? "Hide Details" : "Show Details"}
        </button>
        {isDetailsOpen ? (
          <DetailsSummary
            revisionId={revisionId}
            snapshot={snapshot}
            connectors={connectors}
            junctions={junctions}
            paths={pathsState}
            cableLabels={resolvedCableLabels}
            connectorCatalog={connectorCatalogState}
            backshellCatalog={backshellCatalog}
            strainReliefCatalog={strainReliefCatalog}
            wireCatalog={wireCatalog}
            sleeveCatalog={sleeveCatalog}
            labelCatalog={labelCatalog}
            contactCatalog={contactCatalog}
            moduleContactCompat={moduleContactCompat}
            contactRelationships={contactRelationships}
          />
        ) : null}
      </section>
    </section>
  );
}
