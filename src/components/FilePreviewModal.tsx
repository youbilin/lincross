import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Download, Loader2, X } from 'lucide-react';
import type { ShareFileDTO } from '../../shared/types';
import { api } from '../lib/api';
import { formatBytes } from '../lib/format';

interface FilePreviewModalProps {
  file: ShareFileDTO;
  sessionToken: string;
  onClose: () => void;
}

export function FilePreviewModal({ file, sessionToken, onClose }: FilePreviewModalProps) {
  const inlineUrl = api.buildFileUrl(file.id, sessionToken, true);
  const downloadUrl = api.buildFileUrl(file.id, sessionToken, false);

  const mime = file.contentType.toLowerCase();
  const isImage = mime.startsWith('image/') && mime !== 'image/svg+xml';
  const isVideo = mime.startsWith('video/');
  const isAudio = mime.startsWith('audio/');
  const isPdf = mime === 'application/pdf';
  const isText = !isImage && !isVideo && !isAudio && !isPdf;

  const [textBody, setTextBody] = useState<string | null>(null);
  const [loadingText, setLoadingText] = useState(isText);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!isText) return;
    let active = true;
    setLoadingText(true);
    fetch(inlineUrl, { credentials: 'same-origin' })
      .then((res) => res.text())
      .then((txt) => {
        if (active) setTextBody(txt.slice(0, 500_000));
      })
      .catch(() => {
        if (active) setTextBody('无法加载文本预览，请直接下载查看。');
      })
      .finally(() => {
        if (active) setLoadingText(false);
      });
    return () => {
      active = false;
    };
  }, [inlineUrl, isText]);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="surface-card flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200/75 px-5 py-3.5 dark:border-white/10">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
              {file.filename}
            </h3>
            <p className="font-mono-num text-[11px] text-slate-400">
              {formatBytes(file.sizeBytes)} · {file.contentType}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <a
              href={downloadUrl}
              download={file.filename}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 dark:bg-sky-500 dark:text-slate-950"
            >
              <Download className="h-3.5 w-3.5" />
              <span>下载</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex min-h-[260px] flex-1 items-center justify-center overflow-auto bg-slate-50/70 p-4 dark:bg-black/30">
          {isImage && (
            <img
              src={inlineUrl}
              alt={file.filename}
              className="max-h-[72vh] max-w-full rounded-xl object-contain"
            />
          )}

          {isVideo && (
            <video
              src={inlineUrl}
              controls
              className="max-h-[72vh] max-w-full rounded-xl bg-black"
            />
          )}

          {isAudio && <audio src={inlineUrl} controls className="w-full max-w-md" />}

          {isPdf && (
            <iframe
              src={inlineUrl}
              title={file.filename}
              className="h-[72vh] w-full rounded-xl border border-slate-200 dark:border-white/10"
            />
          )}

          {isText &&
            (loadingText ? (
              <Loader2 className="h-6 w-6 animate-spin text-sky-500" />
            ) : (
              <pre className="font-mono-num max-h-[72vh] w-full overflow-auto whitespace-pre-wrap break-words rounded-2xl bg-white p-4 text-xs leading-relaxed text-slate-800 dark:bg-[#11151d] dark:text-slate-200">
                {textBody}
              </pre>
            ))}
        </div>
      </motion.div>
    </div>
  );
}
