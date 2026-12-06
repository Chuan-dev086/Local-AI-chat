import { useCallback, useEffect, useRef, useState } from "react";
import {
  deleteRagDocument,
  fetchRagDocuments,
  uploadDocument,
} from "../api/chatApi";

export function useRagDocuments({ setNotice, sessionId }) {
  const [documentsForSession, setDocumentsForSession] = useState(null);
  const [isLoadingDocuments, setIsLoadingDocuments] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isDeletingSource, setIsDeletingSource] = useState(null);
  const requestId = useRef(0);

  useEffect(() => {
    requestId.current += 1;
  }, [sessionId]);

  const loadDocuments = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setIsLoadingDocuments(true);
    try {
      const result = await fetchRagDocuments(sessionId);
      if (requestId.current === currentRequest) setDocumentsForSession({ sessionId, documents: Array.isArray(result.documents) ? result.documents : [] });
    } catch (error) {
      setNotice({ severity: "error", message: error.message });
    } finally {
      if (requestId.current === currentRequest) setIsLoadingDocuments(false);
    }
  }, [setNotice, sessionId]);

  const upload = useCallback(async (file) => {
    setIsUploading(true);
    try {
      await uploadDocument(file, sessionId);
      await loadDocuments();
      setNotice({ severity: "success", message: `Document ${file.name} added.` });
    } finally { setIsUploading(false); }
  }, [loadDocuments, setNotice, sessionId]);

  const removeDocument = useCallback(async (source) => {
    setIsDeletingSource(source);
    try {
      await deleteRagDocument(source, sessionId);
      setDocumentsForSession((current) => current?.sessionId === sessionId ? { ...current, documents: current.documents.filter((item) => item.source !== source) } : current);
      setNotice({ severity: "success", message: "Document deleted." });
    } finally { setIsDeletingSource(null); }
  }, [setNotice, sessionId]);

  const documents = documentsForSession?.sessionId === sessionId ? documentsForSession.documents : [];
  return { documents, isLoadingDocuments, isUploading, isDeletingSource, loadDocuments, upload, removeDocument };
}
