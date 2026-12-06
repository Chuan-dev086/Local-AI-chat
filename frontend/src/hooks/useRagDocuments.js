import { useCallback, useState } from "react";
import {
  deleteRagDocument,
  fetchRagDocuments,
  uploadDocument,
} from "../api/chatApi";

export function useRagDocuments({ setNotice }) {
  const [documents, setDocuments] = useState([]);
  const [isLoadingDocuments, setIsLoadingDocuments] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isDeletingSource, setIsDeletingSource] = useState(null);

  const loadDocuments = useCallback(async () => {
    setIsLoadingDocuments(true);
    try {
      const result = await fetchRagDocuments();
      setDocuments(Array.isArray(result.documents) ? result.documents : []);
    } catch (error) {
      setNotice({ severity: "error", message: error.message });
    } finally {
      setIsLoadingDocuments(false);
    }
  }, [setNotice]);

  const upload = useCallback(async (file) => {
    setIsUploading(true);
    try {
      await uploadDocument(file);
      await loadDocuments();
      setNotice({ severity: "success", message: `Document ${file.name} added.` });
    } finally { setIsUploading(false); }
  }, [loadDocuments, setNotice]);

  const removeDocument = useCallback(async (source) => {
    setIsDeletingSource(source);
    try {
      await deleteRagDocument(source);
      setDocuments((current) => current.filter((item) => item.source !== source));
      setNotice({ severity: "success", message: "Document deleted." });
    } finally { setIsDeletingSource(null); }
  }, [setNotice]);

  return { documents, isLoadingDocuments, isUploading, isDeletingSource, loadDocuments, upload, removeDocument };
}
