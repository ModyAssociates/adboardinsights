import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Pin,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import type {
  DeckIngestProgressEvent,
  Meeting,
  MeetingDocument,
  MeetingSlide
} from '../../../shared/types';
import { renderAndSavePdfSlideThumbnails } from '../utils/pdf-thumbnails';

interface SlideDeckPanelProps {
  meeting: Meeting;
  slides: MeetingSlide[];
  documents: MeetingDocument[];
  activeSlideNumber: number | null;
  slideAutoFollow: boolean;
  deckProgress: DeckIngestProgressEvent | null;
  onSetActiveSlide: (slideNumber: number | null) => Promise<void>;
  onSetAutoFollow: (enabled: boolean) => Promise<void>;
  onIngestFile: (
    filePath: string,
    kind: 'deck' | 'reference'
  ) => Promise<{
    slides: MeetingSlide[];
    document: MeetingDocument;
    llmUsed: boolean;
  } | null>;
  onDeleteDocument: (docId: string) => Promise<void>;
  onRefreshMeeting: () => Promise<void>;
}

export function SlideDeckPanel({
  meeting,
  slides,
  documents,
  activeSlideNumber,
  slideAutoFollow,
  deckProgress,
  onSetActiveSlide,
  onSetAutoFollow,
  onIngestFile,
  onDeleteDocument,
  onRefreshMeeting
}: SlideDeckPanelProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slideImgUrl, setSlideImgUrl] = useState<string | null>(null);
  const [zoomOpen, setZoomOpen] = useState(false);

  const sortedSlides = [...slides].sort((a, b) => a.slideNumber - b.slideNumber);
  const activeSlide =
    sortedSlides.find((s) => s.slideNumber === activeSlideNumber) ??
    sortedSlides[0] ??
    null;

  const isProgressActive =
    deckProgress &&
    deckProgress.meetingId === meeting.id &&
    deckProgress.stage !== 'completed' &&
    deckProgress.stage !== 'error';

  useEffect(() => {
    let cancelled = false;
    if (!activeSlide?.imagePath) {
      setSlideImgUrl(null);
      return;
    }
    void window.adboardApi
      .getSlideImageDataUrl(activeSlide.imagePath)
      .then((url) => {
        if (!cancelled) setSlideImgUrl(url);
      })
      .catch(() => {
        if (!cancelled) setSlideImgUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSlide?.id, activeSlide?.imagePath]);

  const handleUpload = async (kind: 'deck' | 'reference') => {
    setError(null);
    const picked = await window.adboardApi.pickDeckFile(kind);
    if (!picked) return;
    setBusy(true);
    try {
      const res = await onIngestFile(picked, kind);
      if (
        res &&
        kind === 'deck' &&
        res.document.fileType === 'pdf' &&
        res.slides.length > 0 &&
        res.slides.every((s) => !s.imagePath)
      ) {
        const rendered = await renderAndSavePdfSlideThumbnails(
          meeting.id,
          res.document.storedPath
        );
        if (rendered) {
          await onRefreshMeeting();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const currentIdx = activeSlide
    ? sortedSlides.findIndex((s) => s.slideNumber === activeSlide.slideNumber)
    : -1;
  const prevSlide = currentIdx > 0 ? sortedSlides[currentIdx - 1] : null;
  const nextSlide =
    currentIdx >= 0 && currentIdx + 1 < sortedSlides.length
      ? sortedSlides[currentIdx + 1]
      : null;

  const deckDoc = documents.find((d) => d.kind === 'deck');

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Upload & Progress Controls */}
      <div className="border-b border-slate-200 bg-white p-3 space-y-2">
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={busy || Boolean(isProgressActive)}
            onClick={() => void handleUpload('deck')}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-2 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {busy && isProgressActive ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            {deckDoc ? 'Replace Deck' : 'Upload Deck'}
          </button>
          <button
            type="button"
            disabled={busy || Boolean(isProgressActive)}
            onClick={() => void handleUpload('reference')}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <FileText className="h-3.5 w-3.5 text-indigo-600" />
            Add Paper / PDF
          </button>
        </div>

        {(busy || isProgressActive) && (
          <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-medium text-indigo-800">
              <span className="truncate">
                {deckProgress?.message || 'Processing document locally...'}
              </span>
              <span className="tabular-nums shrink-0 ml-2">
                {deckProgress?.percent ?? 15}%
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-indigo-200 overflow-hidden">
              <div
                className="h-full bg-indigo-600 transition-all duration-200"
                style={{ width: `${deckProgress?.percent ?? 20}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
            {error}
          </div>
        )}
      </div>

      {sortedSlides.length === 0 ? (
        <div className="flex-1 overflow-y-auto p-4 flex flex-col justify-between gap-4">
          <div className="flex-1 flex flex-col items-center justify-center p-4 text-center">
            <div className="h-11 w-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-3">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div className="text-xs font-semibold text-slate-900">
              No AdBoard Deck Loaded Yet
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500 leading-relaxed">
              Upload your PowerPoint (.pptx) or PDF slide deck before or during the session. The app extracts KOL names, clinical acronyms, charts, and automatically tracks which slide is being discussed live.
            </p>
          </div>

          {documents.length > 0 && (
            <div className="border-t border-slate-200 pt-3 space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Uploaded Documents ({documents.length})
              </div>
              {documents.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px]"
                >
                  <button
                    type="button"
                    onClick={() => void window.adboardApi.revealFileInFolder(doc.storedPath)}
                    className="min-w-0 text-left hover:underline text-slate-800 truncate mr-2 cursor-pointer"
                    title="Show file in Explorer / Finder"
                  >
                    <span className="font-medium">{doc.fileName}</span>
                    <span className="ml-1.5 text-[10px] text-slate-400">
                      · {doc.kind === 'deck' ? `${doc.pageCount} slides` : `${doc.pageCount} pages`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteDocument(doc.id)}
                    title="Remove document"
                    className="text-slate-300 hover:text-rose-600 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {/* Active Slide Bar */}
          {activeSlide && (
            <div className="rounded-xl border border-indigo-200/80 bg-white shadow-2xs overflow-hidden">
              <div className="flex items-center justify-between gap-1.5 border-b border-slate-100 bg-slate-50 px-3 py-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={!prevSlide}
                    onClick={() => prevSlide && void onSetActiveSlide(prevSlide.slideNumber)}
                    className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                    title="Previous slide"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="px-1.5 text-xs font-semibold text-slate-900 tabular-nums">
                    Slide {activeSlide.slideNumber} of {sortedSlides.length}
                  </span>
                  <button
                    type="button"
                    disabled={!nextSlide}
                    onClick={() => nextSlide && void onSetActiveSlide(nextSlide.slideNumber)}
                    className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                    title="Next slide"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void onSetAutoFollow(!slideAutoFollow)}
                  title={
                    slideAutoFollow
                      ? 'Automatically advances as KOLs discuss slides — click to pin manually'
                      : 'Pinned to this slide — click to resume automatic slide following'
                  }
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold border transition-colors ${
                    slideAutoFollow
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  {slideAutoFollow ? (
                    <>
                      <Compass className="h-3 w-3" />
                      Auto-Follow
                    </>
                  ) : (
                    <>
                      <Pin className="h-3 w-3" />
                      Pinned
                    </>
                  )}
                </button>
              </div>

              {slideImgUrl ? (
                <div className="relative bg-slate-900/5 border-b border-slate-100 group">
                  <img
                    src={slideImgUrl}
                    alt={`Slide ${activeSlide.slideNumber}`}
                    className="w-full max-h-48 object-contain mx-auto"
                  />
                  <button
                    type="button"
                    onClick={() => setZoomOpen(true)}
                    title="Enlarge slide preview"
                    className="absolute right-2 bottom-2 rounded-md bg-slate-900/75 px-2 py-1 text-[10px] font-medium text-white opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1"
                  >
                    <Maximize2 className="h-3 w-3" />
                    Zoom
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-3 py-2 text-[11px] text-slate-400">
                  <ImageIcon className="h-3.5 w-3.5" />
                  <span>Text &amp; data extracted (no image asset on this slide)</span>
                </div>
              )}

              <div className="p-3 space-y-2.5 text-xs">
                <div className="font-semibold text-slate-900 leading-snug">
                  {activeSlide.title}
                </div>

                {activeSlide.summary.summary && (
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    {activeSlide.summary.summary}
                  </p>
                )}

                {activeSlide.summary.dataMetrics.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-700">
                      Key Clinical Data
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {activeSlide.summary.dataMetrics.map((m, idx) => (
                        <span
                          key={idx}
                          className="rounded-md bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-medium text-indigo-800"
                        >
                          {m}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {activeSlide.summary.visualNotes && (
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-2 text-[11px] text-slate-700">
                    <span className="font-semibold text-slate-800">Visual / Chart: </span>
                    {activeSlide.summary.visualNotes}
                  </div>
                )}

                {activeSlide.summary.discussionQuestions.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      Discussion Questions
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-700">
                      {activeSlide.summary.discussionQuestions.map((q, idx) => (
                        <li key={idx}>{q}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {activeSlide.summary.keyTerms.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {activeSlide.summary.keyTerms.map((term) => (
                      <span
                        key={term}
                        className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
                      >
                        {term}
                      </span>
                    ))}
                  </div>
                )}

                {activeSlide.summary.notesText && (
                  <div className="rounded-lg bg-amber-50/70 border border-amber-200/80 p-2 text-[11px] text-amber-900">
                    <span className="font-semibold">Speaker Notes: </span>
                    {activeSlide.summary.notesText}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Slide Navigation List */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                All Slides ({sortedSlides.length})
              </span>
              <button
                type="button"
                onClick={() => void window.adboardApi.openMeetingFolder(meeting.id, 'deck')}
                className="inline-flex items-center gap-1 text-[10px] font-medium text-indigo-600 hover:underline"
              >
                <FolderOpen className="h-3 w-3" />
                Open Slides Folder
              </button>
            </div>
            <div className="space-y-1">
              {sortedSlides.map((s) => {
                const isActive = activeSlide?.slideNumber === s.slideNumber;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => void onSetActiveSlide(s.slideNumber)}
                    className={`w-full text-left rounded-lg border px-2.5 py-2 transition-colors cursor-pointer ${
                      isActive
                        ? 'border-indigo-400 bg-indigo-50/80 text-indigo-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold truncate">
                        <span className="text-indigo-600 mr-1.5 tabular-nums">
                          #{s.slideNumber}
                        </span>
                        {s.title}
                      </span>
                      {s.imagePath && (
                        <ImageIcon className="h-3 w-3 text-slate-400 shrink-0" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Uploaded Decks & Reference Docs */}
          {documents.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-slate-200">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 px-1 flex items-center gap-1.5">
                <FileText className="h-3 w-3" />
                Uploaded Files ({documents.length})
              </div>
              <div className="space-y-1">
                {documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => void window.adboardApi.revealFileInFolder(doc.storedPath)}
                      className="min-w-0 text-left hover:underline text-slate-800 truncate mr-2 cursor-pointer"
                      title="Show file in Explorer / Finder"
                    >
                      <span className="font-medium">{doc.fileName}</span>
                      <span className="ml-1.5 text-[10px] text-slate-400">
                        · {doc.kind === 'deck' ? `${doc.pageCount} slides` : `${doc.pageCount} pages`}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteDocument(doc.id)}
                      title="Remove document"
                      className="text-slate-300 hover:text-rose-600 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {zoomOpen && slideImgUrl && activeSlide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-6 backdrop-blur-xs"
          onClick={() => setZoomOpen(false)}
        >
          <div
            className="max-w-5xl w-full rounded-2xl bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
              <div className="text-xs font-semibold text-slate-900">
                Slide {activeSlide.slideNumber}: {activeSlide.title}
              </div>
              <button
                type="button"
                onClick={() => setZoomOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="bg-slate-900 flex items-center justify-center p-4 max-h-[80vh]">
              <img
                src={slideImgUrl}
                alt={`Slide ${activeSlide.slideNumber}`}
                className="max-h-[75vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
