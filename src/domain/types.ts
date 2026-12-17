export const WIRE_ASSIST_FIELDS = ["fromContact", "wireAwg", "wirePartNumber", "length", "wireColor", "toContact"] as const;
export type WireAssistField = typeof WIRE_ASSIST_FIELDS[number];

export type DesignStatus =
  | "draft"
  | "locked"
  | "submitted"
  | "in_review"
  | "quoted"
  | "released";

export type UserId = string;

export interface Project {
  id: string;
  name: string;
  description?: string;
  createdBy: UserId;
  createdAt: string;
  updatedAt: string;
}

export type ProjectMemberRole = "viewer" | "editor" | "owner" | "supplier_reviewer";

export interface ProjectMember {
  projectId: string;
  userId: string;
  role: ProjectMemberRole;
  createdAt: string;
  updatedAt: string;
}

export interface Design {
  id: string;
  projectId: string;
  name: string;
  description?: string;
  status: DesignStatus;
  currentRevisionId: string;
  createdBy: UserId;
  createdAt: string;
  updatedAt: string;
}

export interface Revision {
  id: string;
  designId: string;
  revisionNumber: number;
  baseRevisionId?: string;
  createdBy: UserId;
  createdAt: string;
  rulesetVersion: string;
  libraryVersion: string;
  snapshot: DesignSnapshot;
}

export interface ConnectorPin {
  id: string;
  number: string;
}

export interface SimInsertAssignment {
  slotId: string;
  occupiedSlotIds: string[];
  libraryComponentId: string;
  partNumber: string;
  pins: ConnectorPin[];
}

export interface ConnectorSlot {
  slotId: string;
  reference: string;
  partNumber?: string;
  libraryComponentId?: string;
  pins: ConnectorPin[];
  simInserts?: SimInsertAssignment[];
  backshellPartNumber?: string;
  backshellLibraryComponentId?: string;
  strainReliefPartNumber?: string;
  strainReliefLibraryComponentId?: string;
}

export interface SnapshotConnector {
  id: string;
  reference: string;
  partNumber?: string;
  libraryComponentId?: string;
  backshellPartNumber?: string;
  backshellLibraryComponentId?: string;
  strainReliefPartNumber?: string;
  strainReliefLibraryComponentId?: string;
  pins: ConnectorPin[];
  simInserts?: SimInsertAssignment[];
  location?: { x: number; y: number };
  /** Present when the canvas node is an ITA/Receiver frame; each slot is a wirelist connector. */
  slots?: ConnectorSlot[];
}

export interface SnapshotCableLabel {
  id: string;
  pathId?: string;
  /** Normalized 0..1 position along the attached cable leg. */
  positionAlongPath?: number;
  /** Canvas position when not snapped onto a cable leg. */
  location?: { x: number; y: number };
  text: string;
  /** Optional style filter ("Wrap" | "Wraptor" | "Shrink" | "Zip tie"); omitted = auto across all styles. */
  labelStyle?: string;
  labelComponentId?: string;
  labelPartNumber?: string;
}

export interface DesignSnapshot {
  connectors: SnapshotConnector[];
  junctions?: Array<{
    id: string;
    location: { x: number; y: number };
    label?: string;
    junctionType?: string;
  }>;
  cableLabels?: SnapshotCableLabel[];
  paths: Array<{
    id: string;
    runNumber?: number;
    wireName?: string;
    fromConnectorId: string;
    toConnectorId: string;
    pathType: string;
    /** Set on rows owned by the wirelist, including rows whose cells are blank. */
    wirelistManaged?: boolean;
    lengthFromCanvas?: boolean;
    wireLengthText?: string;
    assistedFields?: WireAssistField[];
    /** Conn-Pin text shown in the wirelist. Kept even when the canvas node is gone. */
    fromLocation?: string;
    toLocation?: string;
    length?: number;
    sleeving?: "none" | "expandable_sleeving" | "wire_braid_under_expandable_sleeving";
    wireComponentId?: string;
    fromContact?: string;
    fromSignalDescription?: string;
    wireAwg?: string;
    wirePartNumber?: string;
    wireColor?: string;
    wireGroup?: string;
    toContact?: string;
    toSignalDescription?: string;
    labelComponentId?: string;
    labelPartNumber?: string;
    labelText?: string;
    notes?: string;
  }>;
  pinMappings: Array<{
    id: string;
    pathId: string;
    fromConnectorId: string;
    fromPinId: string;
    toConnectorId: string;
    toPinId: string;
    mappingType: "one_to_one" | "one_to_many" | "loopback";
  }>;
  bundles: Array<{ id: string; name: string; pathIds: string[] }>;
  annotations: Array<{ id: string; text: string }>;
}

export interface ValidationIssue {
  severity: "error" | "warning" | "info";
  code: string;
  entityType?: string;
  entityId?: string;
  message: string;
}

export interface ValidationReport {
  errors: number;
  warnings: number;
  infos: number;
  results: ValidationIssue[];
}

export interface ValidationRun {
  id: string;
  revisionId: string;
  rulesetVersion: string;
  mode: "quick" | "full";
  status: "completed";
  snapshotHash: string;
  summary: {
    errors: number;
    warnings: number;
    infos: number;
  };
  results: ValidationIssue[];
  createdAt: string;
}

export interface QuoteSubmission {
  id: string;
  designId: string;
  revisionId: string;
  validationRunId: string;
  message?: string;
  idempotencyKey?: string;
  status: "received";
  estimatedResponseHours: number;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  designId: string;
  eventType: "design.state.changed";
  actorId: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface ExportArtifact {
  id: string;
  revisionId: string;
  format: "json" | "pdf" | "xlsx";
  status: "queued" | "processing" | "completed" | "failed";
  contentHash?: string;
  artifactUri?: string;
  errorMessage?: string;
  attemptCount: number;
  nextAttemptAt?: string;
  failureKind?: "transient" | "permanent";
  createdAt: string;
  updatedAt: string;
}

export interface RulesetVersion {
  version: string;
  isActive: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectRulesetPolicy {
  projectId: string;
  defaultRulesetVersion?: string;
  allowedRulesetVersions: string[];
  /** When set, overrides ruleset default severity for inactive library parts. */
  inactivePartSeverity?: "error" | "warning";
  /** When set, overrides ruleset default severity for unreviewed library parts. */
  unreviewedPartSeverity?: "error" | "warning" | "info";
  /** When set, overrides ruleset default severity for out-of-stock library parts. */
  outOfStockSeverity?: "error" | "warning" | "info";
  createdAt: string;
  updatedAt: string;
}
