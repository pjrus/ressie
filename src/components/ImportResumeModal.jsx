import { useRef, useState } from 'react';
import { importFullBackup, importResumeJSON, validateResumeJSON } from '../utils/storageManager';

const ImportResumeModal = ({ onClose, onImportSuccess }) => {
  const fileInputRef = useRef(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [parsedData, setParsedData] = useState(null);
  const [importType, setImportType] = useState('single'); // 'single' | 'backup'
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [importSuccess, setImportSuccess] = useState(false);

  const handleFileSelect = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setError('');
    setSelectedFile(file);
    setParsedData(null);

    try {
      const text = await file.text();
      const data = JSON.parse(text);

      // Detect full backup vs single resume export
      const type = Array.isArray(data?.resumes) ? 'backup' : 'single';
      const validation = validateResumeJSON(data, type);
      if (!validation.isValid) {
        setError(validation.errors[0]);
        setSelectedFile(null);
        return;
      }

      setImportType(type);
      setParsedData(data);
    } catch (err) {
      if (err instanceof SyntaxError) {
        setError('Could not read file. Make sure it is valid JSON.');
      } else {
        setError(`Error reading file: ${err.message}`);
      }
      setSelectedFile(null);
    }
  };

  const handleImport = async () => {
    if (!parsedData) return;

    setLoading(true);
    setError('');

    try {
      if (importType === 'backup') {
        const result = importFullBackup(parsedData);
        if (!result.success) {
          setError(result.message || 'Failed to import backup.');
          setLoading(false);
          return;
        }
        setImportSuccess(true);
        setTimeout(() => {
          onImportSuccess(null, `${result.importedCount} resumes`);
        }, 500);
        return;
      }

      const newId = importResumeJSON(parsedData);
      if (!newId) {
        setError('Failed to import resume. Please check the file format.');
        setLoading(false);
        return;
      }

      setImportSuccess(true);
      const resumeName = parsedData.metadata?.name || 'Imported Resume';

      setTimeout(() => {
        onImportSuccess(newId, resumeName);
      }, 500);
    } catch (err) {
      setError(`Import failed: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      onClose();
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose} onKeyDown={handleKeyDown}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-resume-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="import-resume-title">Import JSON</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="modal-content">
          <p className="modal-lead">
            Choose a single résumé or full backup <code>.json</code> file exported from Ressie.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            onChange={handleFileChange}
            className="sr-only"
          />

          <button
            type="button"
            className="import-file-section"
            onClick={handleFileSelect}
            disabled={loading || importSuccess}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            <span>{selectedFile ? 'Choose a different file' : 'Select a JSON file'}</span>
          </button>

          {selectedFile && !error && !importSuccess && (
            <div className="import-file-selected">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              <span>{selectedFile.name}</span>
            </div>
          )}

          {error && (
            <div className="import-error" role="alert">
              {error}
            </div>
          )}

          {importSuccess && (
            <div className="import-success" role="status">
              Imported successfully. Loading…
            </div>
          )}

          {parsedData && !error && !importSuccess && (
            <div className="import-preview-meta">
              {importType === 'backup' ? (
                <>
                  <strong>Full backup:</strong>{' '}
                  <span className="mono">{parsedData.resumes.length}</span>{' '}
                  résumé{parsedData.resumes.length === 1 ? '' : 's'}
                </>
              ) : (
                <>
                  <div>
                    <strong>Name:</strong> {parsedData.metadata?.name || 'Unnamed'}
                  </div>
                  <div>
                    <strong>Template:</strong> {parsedData.metadata?.template || 'Unknown'}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
            disabled={loading}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleImport}
            disabled={!parsedData || loading || importSuccess}
          >
            {loading ? 'Importing…' : 'Import'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ImportResumeModal;
