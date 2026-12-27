import React, { useRef, useState, useEffect } from "react";
import {
  UploadCloud,
  FileText,
  CheckCircle2,
  Clock,
  AlertCircle,
  ArrowRight,
  Loader2,
} from "lucide-react";
import { Document } from "../types";
import { ErrorNote } from "./ui";
import {
  ALLOWED_EXTENSIONS,
  ALLOWED_MIME_TYPES,
  IMAGE_UPLOAD_MESSAGE,
  MAX_UPLOAD_MB,
  api,
} from "../services/api";

const UPLOAD_EXTENSIONS = ALLOWED_EXTENSIONS ?? [".pdf"];
const UPLOAD_MIME_TYPES = ALLOWED_MIME_TYPES ?? ["application/pdf"];
const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".tif", ".tiff"];
const UPLOAD_MAX_MB = MAX_UPLOAD_MB ?? 25;

interface DocumentUploadProps {
  courseId: number;
  initialDocuments?: Document[];
  onDocumentUploaded?: (doc: Document) => void;
  /** Offered once a document is ready: the next thing to do. */
  onNext?: () => void;
}

export const DocumentUpload: React.FC<DocumentUploadProps> = ({
  courseId,
  initialDocuments = [],
  onDocumentUploaded,
  onNext,
}) => {
  const [documents, setDocuments] = useState<Document[]>(initialDocuments);
  const [loadingDocs, setLoadingDocs] = useState<boolean>(true);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Load existing course documents on mount and courseId change
  useEffect(() => {
    let isMounted = true;
    const fetchDocuments = async () => {
      try {
        setLoadingDocs(true);
        setLoadError(null);
        const docs = await api.getCourseDocuments(courseId);
        if (isMounted) {
          setDocuments(docs);
        }
      } catch (err) {
        if (isMounted) setLoadError(err instanceof Error ? err.message : "Your documents could not be loaded.");
      } finally {
        if (isMounted) {
          setLoadingDocs(false);
        }
      }
    };

    fetchDocuments();

    return () => {
      isMounted = false;
    };
  }, [courseId, attempt]);

  // Sync initialDocuments if parent passes non-empty list
  useEffect(() => {
    if (initialDocuments && initialDocuments.length > 0) {
      setDocuments(initialDocuments);
    }
  }, [initialDocuments]);

  // Polling for documents in queued or processing status
  useEffect(() => {
    const pendingDocs = documents.filter(
      (d) => d.status === "queued" || d.status === "processing"
    );

    if (pendingDocs.length === 0) return;

    const interval = setInterval(async () => {
      try {
        const updatedDocs = await Promise.all(
          documents.map(async (doc) => {
            if (doc.status === "queued" || doc.status === "processing") {
              try {
                const refreshed = await api.getDocument(doc.id);
                return refreshed;
              } catch {
                return doc;
              }
            }
            return doc;
          })
        );
        setDocuments(updatedDocs);
      } catch (err) {
        console.error("Polling error:", err);
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [documents]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];

    // Validate size against shared MAX_UPLOAD_MB limit
    const maxSizeBytes = UPLOAD_MAX_MB * 1024 * 1024;
    if (file.size > maxSizeBytes) {
      setError(`File exceeds maximum allowed size of ${UPLOAD_MAX_MB}MB`);
      return;
    }

    // Validate type against backend-supported extensions and MIME types
    const lowerName = file.name.toLowerCase();
    if (file.type.startsWith("image/") || IMAGE_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
      setError(IMAGE_UPLOAD_MESSAGE);
      return;
    }
    const hasAllowedExt = UPLOAD_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    if (!UPLOAD_MIME_TYPES.includes(file.type) && !hasAllowedExt) {
      setError(
        `Unsupported file format. Please upload ${UPLOAD_EXTENSIONS.join(", ")} files.`
      );
      return;
    }

    setError(null);
    setUploading(true);

    try {
      const newDoc = await api.uploadDocument(courseId, file);
      setDocuments((prev) => [newDoc, ...prev]);
      if (onDocumentUploaded) {
        onDocumentUploaded(newDoc);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload document");
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFiles(e.dataTransfer.files);
    }
  };

  const [reprocessingId, setReprocessingId] = useState<number | null>(null);

  const handleReprocess = async (docId: number) => {
    try {
      setReprocessingId(docId);
      setError(null);
      const updated = await api.reprocessDocument(courseId, docId);
      setDocuments((prev) => prev.map((d) => (d.id === docId ? updated : d)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reprocess document");
    } finally {
      setReprocessingId(null);
    }
  };

  const renderStatusBadge = (doc: Document) => {
    if (doc.status === "ready" && (doc.chunks_count ?? 0) > 0) {
      return (
        <span className="flex items-center gap-1 text-xs font-semibold text-secondary bg-subtle border border-line px-2.5 py-0.5 rounded-pill">
          <CheckCircle2 className="w-3 h-3" /> Ready ({doc.chunks_count} chunks)
        </span>
      );
    }
    if (doc.status === "ready" && (doc.chunks_count ?? 0) === 0) {
      return (
        <span className="flex items-center gap-1 text-xs font-semibold text-warning bg-warning-light border border-warning/25 px-2.5 py-0.5 rounded-pill">
          <AlertCircle className="w-3 h-3" /> No Chunks
        </span>
      );
    }
    if (doc.status === "processing" || reprocessingId === doc.id) {
      return (
        <span className="flex items-center gap-1 text-xs font-semibold text-primary bg-primary-light border border-primary/25 px-2.5 py-0.5 rounded-pill">
          <Loader2 className="w-3 h-3 animate-spin" /> Ingesting & Indexing
        </span>
      );
    }
    if (doc.status === "failed" || doc.status === "error") {
      return (
        <span className="flex items-center gap-1 text-xs font-semibold text-error bg-error-light border border-error/25 px-2.5 py-0.5 rounded-pill">
          <AlertCircle className="w-3 h-3" /> Failed
        </span>
      );
    }
    return (
      <span className="flex items-center gap-1 text-xs font-semibold text-warning bg-warning-light border border-warning/25 px-2.5 py-0.5 rounded-pill">
        <Clock className="w-3 h-3 animate-pulse" /> Queued
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        accept={UPLOAD_EXTENSIONS.join(",")}
        onChange={(e) => handleFiles(e.target.files)}
        className="hidden"
      />
      <button
        type="button"
        onDragEnter={handleDrag}
        onDragLeave={handleDrag}
        onDragOver={handleDrag}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        disabled={uploading}
        className={`flex w-full flex-col items-center gap-2 rounded-lg border-2 border-dashed p-6 text-center transition-colors ${dragActive ? "border-primary bg-primary-light" : "border-control-border bg-surface hover:bg-subtle"}`}
      >
        {uploading ? <Loader2 size={28} aria-hidden className="animate-spin text-primary" /> : <UploadCloud size={28} aria-hidden className="text-primary" />}
        <span className="font-extrabold text-heading">{uploading ? "Uploading & queuing document..." : "Upload course syllabus or study materials"}</span>
        <span className="max-w-sm text-sm text-muted">Choose a file or drop it here (PDF only, up to {UPLOAD_MAX_MB}MB).</span>
      </button>

      {error && <ErrorNote message={error} />}

      {onNext && documents.some((d) => d.status === "ready" && (d.chunks_count ?? 0) > 0) && (
        <button type="button" className="btn-primary" onClick={onNext}>Next: your study plan <ArrowRight size={20} aria-hidden /></button>
      )}

      {/* Uploaded Documents List */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h4 className="text-xs font-bold text-heading ">
            Uploaded Materials ({documents.length})
          </h4>
        </div>

        {loadingDocs ? (
          <div className="p-6 rounded-xl border border-line bg-surface text-center text-xs text-muted flex items-center justify-center gap-2 shadow-sm">
            <Loader2 className="w-4 h-4 animate-spin text-primary" />
            <span>Loading course materials...</span>
          </div>
        ) : loadError ? (
          <ErrorNote message={loadError} onRetry={() => setAttempt((n) => n + 1)} />
        ) : documents.length === 0 ? (
          <div className="p-6 rounded-xl border border-line bg-surface text-center text-xs text-muted shadow-sm">
            No documents uploaded yet. Upload a PDF to get started.
          </div>
        ) : (
          <div className="space-y-2.5">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="bg-surface rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 border border-line"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-primary-light border border-primary/20 flex items-center justify-center shrink-0 text-primary">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-heading truncate max-w-xs sm:max-w-md">
                      {doc.filename || `Document #${doc.id}`}
                    </p>
                    <p className="text-xs text-muted">
                      {doc.size_bytes ? `${(doc.size_bytes / 1024).toFixed(1)} KB • ` : ""}
                      {doc.pages ? `${doc.pages} pages • ` : ""}
                      {doc.chunks_count !== undefined ? `${doc.chunks_count} chunks • ` : ""}
                      {new Date(doc.created_at).toLocaleDateString()}
                    </p>
                    {doc.error && (
                      <p
                        className={`text-xs mt-0.5 truncate max-w-xs sm:max-w-md ${doc.status === "ready" ? "text-muted" : "text-error"}`}
                        title={doc.error}
                      >
                        {doc.error}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {renderStatusBadge(doc)}
                  <button
                    onClick={() => handleReprocess(doc.id)}
                    disabled={
                      reprocessingId === doc.id ||
                      doc.status === "queued" ||
                      doc.status === "processing"
                    }
                    title="Reprocess document"
                    className="p-1.5 rounded-lg text-muted hover:text-heading hover:bg-codeblock transition disabled:opacity-40 text-xs font-semibold min-h-[44px]"
                  >
                    Reprocess
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
