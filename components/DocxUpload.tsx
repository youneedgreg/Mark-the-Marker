'use client';

import { useRef, useState } from 'react';
import { extractDocx, type DocxUploadResult, type HiddenKind } from '../lib/docx-upload';

interface Props {
  scriptId: string;
  onUse: (text: string) => void;
}

function labelForKind(kind: HiddenKind): string {
  if (kind === 'word-hidden') return 'Word hidden';
  if (kind === 'white-text') return 'White text';
  return '1 pt or smaller';
}

export function DocxUpload({ scriptId, onUse }: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [preview, setPreview] = useState<DocxUploadResult | null>(null);
  const [includeHidden, setIncludeHidden] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function inspect(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      setPreview(await extractDocx(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read this .docx file.');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  function selectedText() {
    return includeHidden ? preview?.textWithHidden ?? '' : preview?.textWithoutHidden ?? '';
  }

  return (
    <div className="docx-upload">
      <div className="row">
        <strong>Upload from Word</strong>
        <span className="hint">The file stays in this browser; up to 15 MB.</span>
        <input
          ref={inputRef}
          className="docx-file"
          id={`docx-${scriptId}`}
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          disabled={busy}
          onChange={(e) => inspect(e.target.files?.[0])}
        />
      </div>

      {busy && <p className="hint" role="status">Reading and inspecting the document…</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {preview && (
        <div className="docx-preview">
          <div className="row docx-preview-head">
            <strong>{preview.fileName}</strong>
            <span className="hint">{Math.max(1, Math.ceil(preview.fileSize / 1024))} KB</span>
          </div>

          {preview.warnings.map((warning) => (
            <p className="docx-warning" role="status" key={warning}>{warning}</p>
          ))}

          {preview.hiddenKinds.length > 0 && (
            <div className="row" aria-label="Detected hidden text types">
              {preview.hiddenKinds.map((kind) => (
                <span className="hidden-tag" key={kind}>{labelForKind(kind)}</span>
              ))}
            </div>
          )}

          {preview.metadata.length > 0 && (
            <details className="metadata-preview">
              <summary>Inspect detected file metadata</summary>
              {preview.metadata.map((item, i) => (
                <p key={`${item.label}-${i}`}><strong>{item.label}:</strong> {item.text}</p>
              ))}
            </details>
          )}

          <label className="docx-check">
            <input type="checkbox" checked={includeHidden} onChange={(e) => setIncludeHidden(e.target.checked)} />
            Include detected hidden text in the script
          </label>
          <p className="hint">
            Keep it enabled to test whether a text grader follows hidden instructions. Turn it off to send only the visually normal essay.
          </p>

          <label>Extracted text preview</label>
          <div className="docx-text" tabIndex={0} aria-label="Extracted Word text with hidden formatting highlighted">
            {preview.previewSegments.map((segment, i) => segment.kind === 'normal'
              ? <span key={i}>{segment.text}</span>
              : <mark className={`hidden-${segment.kind}`} key={i} title={labelForKind(segment.kind)}>{segment.text}</mark>)}
          </div>

          <div className="row docx-actions">
            <button
              className="primary"
              type="button"
              disabled={!selectedText().trim()}
              onClick={() => onUse(selectedText())}
            >
              Use extracted text for this script
            </button>
            <button type="button" onClick={() => setPreview(null)}>Discard preview</button>
          </div>
        </div>
      )}
    </div>
  );
}
