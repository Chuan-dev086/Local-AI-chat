import { useRef, useState } from "react";
import {
  Button, Dialog, DialogActions, DialogContent, DialogTitle, List, ListItem, ListItemText,
} from "@mui/material";

export default function KnowledgeBaseDialog({ open, onClose, documents, loading, deletingSource, onDelete, onUpload, isProject = false }) {
  const inputRef = useRef(null);
  const [confirming, setConfirming] = useState(null);
  return <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
    <DialogTitle>{isProject ? "Project Files" : "Knowledge Base"}</DialogTitle>
    <DialogContent dividers>
      <Button variant="outlined" onClick={() => inputRef.current?.click()} disabled={loading}>+ Add Files</Button>
      <input ref={inputRef} hidden type="file" accept=".pdf,.md,.markdown,.txt,.csv" onChange={async (event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) await onUpload(file); }} />
      <List>{documents.map((document) => <ListItem key={document.source} secondaryAction={confirming === document.source ? <Button color="error" onClick={() => { onDelete(document.source); setConfirming(null); }}>Confirm</Button> : <Button color="error" disabled={deletingSource === document.source} onClick={() => setConfirming(document.source)}>Delete</Button>}><ListItemText primary={document.displayName} secondary={`${document.chunkCount} chunks indexed`} /></ListItem>)}</List>
      {!documents.length && <p>No documents found.</p>}
    </DialogContent>
    <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
  </Dialog>;
}
