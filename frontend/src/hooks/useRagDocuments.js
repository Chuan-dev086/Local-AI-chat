import { useCallback, useEffect, useState } from "react";
import {
  deleteRagDocument,
  fetchRagDocuments,
  uploadDocument,
} from "../api/chatApi";

export function useRagDocuments({ sessionId, setNotice }) {
  const [documents, setDocuments] = useState([]);
  const [isLoadingDocuments, setIsLoadingDocuments] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isDeletingSource, setIsDeletingSource] = useState(null);

  const loadDocuments = useCallback(async () => {
    setIsLoadingDocuments(true);
    try {
      if (!sessionId) { setDocuments([]); return; }
      const result = await fetchRagDocuments(sessionId);
      setDocuments(Array.isArray(result.documents) ? result.documents : []);
    } catch (error) {
      setNotice({ severity: "error", message: error.message });
    } finally {
      setIsLoadingDocuments(false);
    }
  }, [sessionId, setNotice]);

  const upload = useCallback(async (file) => {
    setIsUploading(true);
    try {
      await uploadDocument(file, sessionId);
      await loadDocuments();
      setNotice({ severity: "success", message: `Document ${file.name} added.` });
    } finally { setIsUploading(false); }
  }, [loadDocuments, sessionId, setNotice]);

  const removeDocument = useCallback(async (source) => {
    setIsDeletingSource(source);
    try {
      await deleteRagDocument(source, sessionId);
      setDocuments((current) => current.filter((item) => item.source !== source));
      setNotice({ severity: "success", message: "Document deleted." });
    } finally { setIsDeletingSource(null); }
  }, [sessionId, setNotice]);

  useEffect(() => { const timer = setTimeout(loadDocuments, 0); return () => clearTimeout(timer); }, [loadDocuments]);

  return { documents, isLoadingDocuments, isUploading, isDeletingSource, loadDocuments, upload, removeDocument };
}
